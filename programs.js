// ============ PROGRAMS (multi-week training blocks) ============
// Loaded after app.js and uses its helpers (getPlans, getPrograms,
// savePrograms, startSessionFromPlan, exerciseOneRm, roundToPlate, ...).
//
// A program is a run of weeks on top of the user's saved plans. Each week has
// a type (Test / Work / Build / Push / Peak / Off = Deload) and the same weekly pattern of
// plans repeats underneath. The week type reshapes the planned sets of the
// program's key lifts (% of the baseline max), so a plan is written once and
// its weights climb week to week. Workouts run IN ORDER, not pinned to dates:
// a missed day slides the rest instead of leaving a hole.
//
// Stored under the 'programs' key: [{
//   id, name, startDate: 'YYYY-MM-DD', status: 'active' | 'finished' | 'ended',
//   phases: [{ type, weeks }],
//   pattern: [planId | null] x7 (Mon..Sun, as built),
//   days?: [bool] x7 - which weekdays to train from now on (defaults to pattern),
//   liftIds: [exerciseId] - key lifts: tested, scaled, shown as goals,
//   goals: { [exerciseId]: lb }, perWeek?: number,
//   baseline: { [exerciseId]: lb est. 1RM } - set at start, replaced by the week 1 test,
//   final?: { [exerciseId]: lb } - from the last test,
//   done: [{ n, date, skipped?, sets?, prs? }] - n = workout number in order,
//   pins?: { [n]: 'YYYY-MM-DD' } - a single workout moved to a day,
//   missAck?: n, finishedAt?: 'YYYY-MM-DD'
// }]
// Only one program is active at a time. Everything else is computed.
// Research behind the defaults: project notes / the program builder plan doc.

const PROGRAM_TYPES = {
    test: { name: 'Test', color: 'var(--accent)', desc: 'Baseline or retest your maxes' },
    work: { name: 'Work', color: 'var(--accent-mid)', desc: '~75-85% of max, 4 \u00d7 5, +2.5% a week' },
    build: { name: 'Build', color: 'var(--rep-teal)', desc: '~70-77% of max, 4 \u00d7 8, +2.5% a week' },
    push: { name: 'Push', color: 'var(--rep-gold)', desc: '~80-87% of max, 4 \u00d7 4' },
    peak: { name: 'Peak', color: 'var(--berry)', desc: '~90%, singles and doubles' },
    off: { name: 'Deload', color: '#b9c4ce', desc: 'Deload: ~60%, half the sets' },
};
const PROGRAM_SCHEMES = {
    // Work weeks climb 2.5% a week; each later Work block (after a deload)
    // starts one step above where the last one started (see programWeeks).
    work: { sets: 4, reps: 5, pcts: [75, 77.5, 80, 82.5, 85] },
    build: { sets: 4, reps: 8, pcts: [70, 72.5, 75, 77.5] },
    push: { sets: 4, reps: 4, pcts: [80, 82.5, 85, 87.5] },
    peak: { sets: 3, reps: 2, pcts: [90] },
    off: { sets: 2, reps: 5, pcts: [60] },
};
// Simple ones first (Dec 2026): steady Work weeks with a deload and a test,
// instead of a Build / Push / Peak cycle. The cycles stay below them.
const PROGRAM_TEMPLATES = [
    { id: 'simple10', name: '10-week simple', sub: 'Work 5, Deload, Work 3, Test', phases: [['work', 5], ['off', 1], ['work', 3], ['test', 1]] },
    { id: 'testwork', name: 'Test to test', sub: 'Test, Work 6, Test, Deload', phases: [['test', 1], ['work', 6], ['test', 1], ['off', 1]] },
    { id: 'strength12', name: '12-week strength', sub: 'Test, Build 4, Deload, Push 4, Peak, Test', phases: [['test', 1], ['build', 4], ['off', 1], ['push', 4], ['peak', 1], ['test', 1]] },
    { id: 'block8', name: '8-week strength block', sub: 'Test, Build 3, Deload, Push 2, Test', phases: [['test', 1], ['build', 3], ['off', 1], ['push', 2], ['test', 1]] },
    { id: 'custom', name: 'Start from scratch', sub: 'Pick your own phases', phases: [['work', 4], ['off', 1]] },
];
const PROGRAM_DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ---- dates (local, YYYY-MM-DD) ----
function progDate(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function progIso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function progAddDays(iso, n) { const d = progDate(iso); d.setDate(d.getDate() + n); return progIso(d); }
function progDow(iso) { return (progDate(iso).getDay() + 6) % 7; } // Mon = 0
function progShort(iso) { return progDate(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }
function progMonthDay(iso) { return progDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }

// ---- model ----
function activeProgram() { return getPrograms().find(p => p.status === 'active') || null; }
function findProgram(id) { return getPrograms().find(p => p.id === id) || null; }

function saveProgram(prog) {
    const list = getPrograms().slice();
    const i = list.findIndex(p => p.id === prog.id);
    if (i >= 0) list[i] = prog; else list.push(prog);
    savePrograms(list);
}

function programWeeks(prog) {
    const out = [];
    // i = week within its phase. For Work, each earlier Work phase adds one
    // step, so a second block after a deload starts a little heavier.
    let workBlocks = 0;
    prog.phases.forEach(ph => {
        const add = ph.type === 'work' ? workBlocks : 0;
        for (let i = 0; i < ph.weeks; i++) out.push({ type: ph.type, i: i + add });
        if (ph.type === 'work') workBlocks++;
    });
    return out;
}

function programTrainDays(prog) {
    const days = Array.isArray(prog.days) && prog.days.some(Boolean) ? prog.days : prog.pattern.map(Boolean);
    return days.some(Boolean) ? days : [true, true, true, true, true, true, true];
}

// Every workout of the program in order: weeks x the pattern's plan days.
function programSessions(prog) {
    const slots = [];
    prog.pattern.forEach((planId, d) => { if (planId) slots.push(d); });
    const out = [];
    programWeeks(prog).forEach((w, wk) => slots.forEach(d => out.push({ n: out.length, wk, type: w.type, i: w.i, slot: d, planId: prog.pattern[d] })));
    return out;
}

// Sessions with a date and status: done / skipped at their logged date,
// the rest placed in order on training days from today (or the start date),
// around any single moved workouts (pins).
function programSchedule(prog) {
    const sessions = programSessions(prog);
    const doneBy = {};
    (prog.done || []).forEach(d => { doneBy[d.n] = d; });
    const today = todayStr();
    const taken = new Set();
    sessions.forEach(s => {
        const d = doneBy[s.n];
        if (d) { s.status = d.skipped ? 'skipped' : 'done'; s.date = d.date; s.record = d; if (d.date >= today) taken.add(d.date); }
    });
    const pending = sessions.filter(s => !s.status);
    const pins = prog.pins || {};
    pending.forEach(s => { if (pins[s.n] && pins[s.n] >= today) { s.date = pins[s.n]; s.pinned = true; taken.add(s.date); } });
    const days = programTrainDays(prog);
    let cur = prog.startDate > today ? prog.startDate : today;
    pending.forEach(s => {
        if (s.pinned) return;
        let guard = 0;
        while ((!days[progDow(cur)] || taken.has(cur)) && guard++ < 400) cur = progAddDays(cur, 1);
        s.date = cur;
        cur = progAddDays(cur, 1);
    });
    return sessions;
}

function programNext(sched) {
    return sched.filter(s => !s.status).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.n - b.n))[0] || null;
}

// The next workout would have been due before today: offer Do it today / Skip.
function programMissed(prog, sched) {
    const next = sched.find(s => !s.status);
    if (!next || prog.missAck === next.n) return null;
    const lastDone = (prog.done || []).reduce((m, d) => (d.date > m ? d.date : m), '');
    const days = programTrainDays(prog);
    let due = lastDone ? progAddDays(lastDone, 1) : prog.startDate;
    let guard = 0;
    while (!days[progDow(due)] && guard++ < 14) due = progAddDays(due, 1);
    return due < todayStr() ? { session: next, due } : null;
}

function programPlanName(planId) {
    const plan = getPlans().find(p => p.id === planId);
    return plan ? plan.name : 'Deleted plan';
}

function programEndDate(sched) { return sched.reduce((m, s) => (s.date > m ? s.date : m), ''); }

function programBase(prog, exerciseId) {
    return (prog.baseline && prog.baseline[exerciseId]) || exerciseOneRm(exerciseId);
}

// ---- planned sets by week type ----
// Key lifts get the week type's sets as % of their baseline max; a Test week
// gets a warmup ladder to a heavy single. Other exercises keep the plan's
// own planned sets; an Off week halves them.
function programWeekTarget(type, i, isLift, base, planTarget) {
    if (isLift && base) {
        if (type === 'test') {
            return { unit: 'lb', sets: [[45, 5, true], [60, 3, true], [75, 2, true], [85, 1, true], [93, 1], [100, 1]]
                .map(([p, r, w]) => Object.assign({ weight: roundToPlate(base * p / 100), reps: r }, w ? { warmup: true } : {})) };
        }
        const sc = PROGRAM_SCHEMES[type];
        if (sc) {
            const pct = sc.pcts[Math.min(i, sc.pcts.length - 1)];
            const sets = type === 'off' ? [] : [{ weight: roundToPlate(base * 0.5), reps: 5, warmup: true }];
            for (let k = 0; k < sc.sets; k++) sets.push({ weight: roundToPlate(base * pct / 100), reps: sc.reps });
            return { unit: 'lb', sets };
        }
    }
    if (planTarget && type === 'off') {
        const work = planTarget.sets.filter(s => !s.warmup);
        const keep = Math.max(1, Math.ceil(work.length / 2));
        return Object.assign({}, planTarget, { sets: work.slice(0, keep) });
    }
    return planTarget;
}

// Called by app.js sessionTargetFor() during a program workout.
function programSessionTarget(ctx, exerciseId, planTarget) {
    const prog = findProgram(ctx.id);
    if (!prog) return planTarget;
    const s = programSessions(prog)[ctx.n];
    if (!s) return planTarget;
    const isLift = (prog.liftIds || []).includes(exerciseId);
    return programWeekTarget(s.type, s.i, isLift, isLift ? programBase(prog, exerciseId) : null, planTarget);
}

function programStartSession(n) {
    const prog = activeProgram();
    if (!prog) return;
    const s = programSessions(prog)[n];
    if (!s) return;
    const plan = getPlans().find(p => p.id === s.planId);
    if (!plan) { showToast('That day\u2019s plan was deleted. Edit the program\u2019s week to pick another.'); return; }
    if (prog.pins && prog.pins[n] && prog.pins[n] !== todayStr()) { delete prog.pins[n]; saveProgram(prog); }
    startSessionFromPlan(plan.id, { id: prog.id, n });
}

// Called by app.js finishSession() for a program workout.
function programSessionFinished(session) {
    const prog = findProgram(session.program.id);
    if (!prog) return;
    const n = session.program.n;
    const s = programSessions(prog)[n];
    const summary = computeWorkoutSummary(session);
    prog.done = (prog.done || []).filter(d => d.n !== n);
    prog.done.push({ n, date: session.date || todayStr(), sets: summary.setCount, prs: summary.prs.length });
    if (prog.pins) delete prog.pins[n];
    // Test day: read each key lift's best estimated max from this workout.
    if (s && s.type === 'test') {
        const logs = sessionLogs(session).filter(l => countsTowardStats(l) && l.weight != null && l.reps > 0);
        const firstTest = s.wk === 0;
        (prog.liftIds || []).forEach(id => {
            const sets = logs.filter(l => l.exerciseId === id);
            if (!sets.length) return;
            const best = Math.round(Math.max(...sets.map(l => estimateOneRepMax(l.weight, l.reps))));
            if (firstTest) { prog.baseline = prog.baseline || {}; prog.baseline[id] = best; }
            else { prog.final = prog.final || {}; prog.final[id] = best; }
        });
    }
    const total = programSessions(prog).length;
    if (prog.done.length >= total) {
        prog.status = 'finished';
        prog.finishedAt = todayStr();
        saveProgram(prog);
        setTimeout(() => openProgramStory(prog.id), 400);
        return;
    }
    saveProgram(prog);
}

// ---- views ----
let programView = 'home'; // 'home' | 'why' | 'builder' | 'days'
let programDraft = null;
let programBuilderStep = 1;
let programSelPhase = 0;
let programOpenDay = -1;
let programPreviewType = 'work';
let programSelDate = null;
let programEndArmed = false;
let programShowLibrary = false; // true: show the program list even while one is running

function renderProgramViews() {
    renderProgramUpNext();
    const pane = document.getElementById('program-pane');
    if (pane && !pane.classList.contains('hidden')) renderProgramPane();
}

function renderProgramUpNext() {
    const box = document.getElementById('program-up-next');
    if (!box) return;
    const prog = activeProgram();
    const session = getActiveSession();
    if (!prog || (session && session.program)) { box.innerHTML = ''; return; }
    const next = programNext(programSchedule(prog));
    if (!next) { box.innerHTML = ''; return; }
    const when = next.date === todayStr() ? 'Today' : progShort(next.date);
    box.innerHTML = `<div class="prog-next prog-next-log"><div class="prog-next-text"><div class="prog-muted">${escapeHtml(prog.name)} - week ${next.wk + 1} ${PROGRAM_TYPES[next.type].name} - ${escapeHtml(when)}</div>`
        + `<div class="prog-next-name">Up next: ${escapeHtml(programPlanName(next.planId))}</div></div>`
        + `<button type="button" class="primary-btn small-btn" id="prog-upnext-start">Start</button></div>`;
    document.getElementById('prog-upnext-start').addEventListener('click', () => programStartSession(next.n));
}

function renderProgramPane() {
    const pane = document.getElementById('program-pane');
    if (programView === 'builder' && programDraft) pane.innerHTML = programBuilderHtml();
    else if (programView === 'why') pane.innerHTML = programWhyHtml();
    else if (programView === 'days' && activeProgram()) pane.innerHTML = programDaysHtml(activeProgram());
    else {
        programView = 'home';
        const prog = activeProgram();
        pane.innerHTML = prog && !programShowLibrary ? programOverviewHtml(prog) : programHomeHtml();
    }
}

function programHomeHtml() {
    const plans = getPlans();
    const active = activeProgram();
    let html = active ? `<div class="step-nav-row"><button type="button" class="back-btn" data-prog-library="0">&larr; ${escapeHtml(active.name)}</button></div>` : '';
    const saved = getPrograms().filter(p => p.status === 'saved').sort((a, b) => a.name.localeCompare(b.name));
    if (saved.length) html += `<div class="prog-sec">Your programs</div><div class="log-list">` + saved.map(programSavedRowHtml).join('') + `</div>`;
    html += `<div class="prog-sec">Build a program</div>`;
    if (!plans.length) {
        html += `<p class="log-empty-hint">Programs are built from your saved plans. Make a plan or two under Plan Workout first, like Push, Pull and Legs.</p>`;
    } else {
        html += `<div class="log-list">` + PROGRAM_TEMPLATES.map(t =>
            `<div class="prog-row"><button type="button" class="prog-row-main" data-prog-template="${t.id}"><span class="prog-row-title">${escapeHtml(t.name)}</span><span class="prog-muted">${escapeHtml(t.sub)}</span></button>`
            + `</div>`).join('') + `</div>`;
    }
    const past = getPrograms().filter(p => p.status === 'finished').sort((a, b) => (b.finishedAt || '').localeCompare(a.finishedAt || ''));
    if (past.length) {
        html += `<div class="prog-sec">Finished</div><div class="log-list">` + past.map(p => {
            const st = programStats(p);
            return `<button type="button" class="log-list-row prog-past" data-prog-story="${p.id}"><span>${escapeHtml(p.name)}<span class="log-today-sub">${progMonthDay(p.startDate)} - ${progMonthDay(p.finishedAt || p.startDate)}${st.best && st.best.after > st.best.before ? ` - ${escapeHtml(st.best.name)} +${st.best.after - st.best.before} lb` : ''}</span></span>${ICON_CHEVRON}</button>`;
        }).join('') + `</div>`;
    }
    html += `<button type="button" class="prog-how" data-prog-why><span class="prog-info" aria-hidden="true">i</span><span>A program is a run of weeks on top of your plans. Each week type sets the weights for your key lifts, so a plan is written once and climbs week to week. <u>How it's laid out</u></span></button>`;
    return html;
}

// One saved program: a row that opens in place to its weeks, its week, and Start / Edit / Delete.
let programOpenSavedId = null;
let programStartDates = {}; // saved program id -> chosen start date (in memory)
let programArmed = null;    // 'delete:<id>' or 'start:<id>' while waiting for the second tap

function programSavedRowHtml(p) {
    const weeks = programWeeks(p);
    const days = p.pattern.filter(Boolean).length;
    const open = programOpenSavedId === p.id;
    let html = `<button type="button" class="log-list-row" data-prog-open="${p.id}"><span>${escapeHtml(p.name)}<span class="log-today-sub">${weeks.length} weeks - ${days} day${days === 1 ? '' : 's'} a week</span></span>${ICON_CHEVRON}</button>`;
    if (!open) return html;
    const start = programStartDates[p.id] || todayStr();
    const active = activeProgram();
    const startArmed = programArmed === `start:${p.id}`;
    html += `<div class="prog-saved-open">`
        + `<div class="prog-strip">${weeks.map((w, k) => `<span style="background:${PROGRAM_TYPES[w.type].color}" title="Week ${k + 1}, ${PROGRAM_TYPES[w.type].name}">${PROGRAM_TYPES[w.type].name[0]}</span>`).join('')}</div>`
        + `<div class="prog-saved-week">${PROGRAM_DOW.map((dn, k) => p.pattern[k] ? `<span><b>${dn}</b> ${escapeHtml(programPlanName(p.pattern[k]))}</span>` : '').join('')}</div>`
        + `<div class="prog-start-row"><label for="prog-saved-start">Starts</label><input type="date" id="prog-saved-start" data-prog-startfor="${p.id}" value="${start}"><span class="prog-muted">ends ${progShort(progAddDays(start, weeks.length * 7 - 1))}</span></div>`
        + `<div class="prog-saved-actions"><button type="button" class="primary-btn" data-prog-begin="${p.id}">${startArmed ? `Tap again - ends ${escapeHtml(active ? active.name : 'current')}` : 'Start'}</button>`
        + `<button type="button" class="link-btn" data-prog-edit="${p.id}">Edit</button>`
        + `<button type="button" class="link-btn danger-text" data-prog-delete="${p.id}">${programArmed === `delete:${p.id}` ? 'Tap again to delete' : 'Delete'}</button></div></div>`;
    return html;
}

// Draft from a saved program, for Edit.
function programDraftFrom(p) {
    return { editId: p.id, name: p.name, phases: p.phases.map(ph => ({ type: ph.type, weeks: ph.weeks })), pattern: p.pattern.slice(),
        liftIds: (p.liftIds || []).slice(), goals: Object.assign({}, p.goals), perWeek: p.perWeek ?? null };
}

// Start a saved program: a new active copy with its own id and dates; the saved one stays for next time.
function programBegin(savedId) {
    const src = findProgram(savedId);
    if (!src) return;
    const startDate = programStartDates[savedId] || todayStr();
    const liftIds = (src.liftIds || []).filter(id => getExercises().some(e => e.id === id) && exerciseOneRm(id));
    const baseline = {}, goals = {};
    liftIds.forEach(id => {
        baseline[id] = Math.round(exerciseOneRm(id));
        goals[id] = Number((src.goals || {})[id]) || roundToPlate(baseline[id] * 1.08);
    });
    const prog = {
        id: `prog-${Date.now()}`, name: src.name, startDate, status: 'active', sourceId: src.id,
        phases: src.phases.map(ph => ({ type: ph.type, weeks: ph.weeks })), pattern: src.pattern.slice(), liftIds, goals, baseline, done: [], pins: {},
    };
    if (src.perWeek) prog.perWeek = src.perWeek;
    // Any other active program ends (one at a time).
    const list = getPrograms().map(p => (p.status === 'active' ? Object.assign({}, p, { status: 'ended' }) : p));
    list.push(prog);
    savePrograms(list);
    programShowLibrary = false;
    programOpenSavedId = null;
    showToast(`${escapeHtml(prog.name)} starts ${escapeHtml(progShort(startDate))}.`);
}

// How the templates are laid out, step by step, with the studies behind each step.
// Kept short on purpose: what each step is, and links to the sources.
function programWhyHtml() {
    const src = {
        grgic: ['Grgic 2020', 'https://pubmed.ncbi.nlm.nih.gov/32681399/'],
        acsm: ['ACSM 2009', 'https://pubmed.ncbi.nlm.nih.gov/19204579/'],
        williams: ['Williams 2017', 'https://pubmed.ncbi.nlm.nih.gov/28497285/'],
        moesgaard: ['Moesgaard 2022', 'https://pubmed.ncbi.nlm.nih.gov/35044672/'],
        bell: ['Bell 2023', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10511399/'],
        schoenfeld: ['Schoenfeld 2016', 'https://pubmed.ncbi.nlm.nih.gov/27102172/'],
    };
    const steps = [
        ['test', 'Baseline test', 'Week 1', 'Find your starting max on each key lift.', ['grgic']],
        ['work', 'Work', '3-6 weeks', 'The simple way: steady sets of 5, a little heavier each week.', ['acsm', 'williams']],
        ['build', 'Or Build', '3-4 weeks', 'Moderate weight, more reps, a little heavier each week.', ['acsm', 'williams']],
        ['off', 'Deload', '1 week', 'Lighter weight and fewer sets.', ['bell']],
        ['push', 'Push', '2-4 weeks', 'Heavier weight, fewer reps.', ['acsm', 'moesgaard']],
        ['peak', 'Peak', '1 week', 'Singles and doubles near your max.', ['acsm']],
        ['test', 'Test', 'Last week', 'Same test as week 1, to see what changed.', ['grgic']],
    ];
    const links = keys => keys.map(k => `<a class="prog-ref" href="${src[k][1]}" target="_blank" rel="noopener">${src[k][0]}</a>`).join('');
    return `<div class="step-nav-row"><button type="button" class="back-btn" data-prog-home>&larr; Programs</button><h2>How it's laid out</h2></div>`
        + `<div class="prog-how-list">` + steps.map(([t, h, when, line, keys]) =>
            `<div class="prog-how-step"><i style="background:${PROGRAM_TYPES[t].color}"></i><div><div class="prog-how-head"><b>${h}</b><span class="prog-muted">${when}</span></div><p>${line}</p><div class="prog-refs">${links(keys)}</div></div></div>`).join('')
        + `<div class="prog-how-step"><i class="prog-how-week"></i><div><div class="prog-how-head"><b>Each week</b></div><p>Each muscle about twice a week.</p><div class="prog-refs">${links(['schoenfeld'])}</div></div></div>`
        + `</div>`;
}

// ---- builder ----
function programNewDraft(templateId) {
    const t = PROGRAM_TEMPLATES.find(x => x.id === templateId) || PROGRAM_TEMPLATES[0];
    const plans = getPlans();
    const pattern = [null, null, null, null, null, null, null];
    // Spread up to 4 plans over Mon / Wed / Fri / Sat as a starting week.
    [0, 2, 4, 5].forEach((d, k) => { if (plans[k]) pattern[d] = plans[k].id; });
    return { name: t.id === 'custom' ? '' : t.name, phases: t.phases.map(([type, weeks]) => ({ type, weeks })), pattern, liftIds: null, goals: {}, perWeek: null };
}

function programDraftLifts(draft) {
    const cardio = getCardioCategory();
    const ids = new Set();
    draft.pattern.forEach(pid => { const plan = getPlans().find(p => p.id === pid); if (plan) plan.exerciseIds.forEach(id => ids.add(id)); });
    return getExercises().filter(e => ids.has(e.id) && e.category !== cardio)
        .map(e => ({ ex: e, base: exerciseOneRm(e.id) }))
        .filter(x => x.base)
        .sort((a, b) => b.base - a.base);
}

function programBuilderHtml() {
    const d = programDraft;
    const dots = `<div class="setup-dots prog-dots">${[1, 2, 3].map(k => `<i class="${k === programBuilderStep ? 'on' : ''}"></i>`).join('')}</div>`;
    if (programBuilderStep === 1) {
        const weeks = programWeeks(d);
        let phaseOfWeek = [];
        d.phases.forEach((ph, pi) => { for (let k = 0; k < ph.weeks; k++) phaseOfWeek.push(pi); });
        const sel = d.phases[programSelPhase];
        return `<div class="plan-editor-header"><button type="button" class="back-btn plan-editor-back" data-prog-home aria-label="Back">&larr;</button>`
            + `<input type="text" class="plan-name-title" id="prog-name" placeholder="Program name" value="${escapeHtml(d.name)}" autocomplete="off" aria-label="Program name">`
            + `<button type="button" class="primary-btn plan-editor-save" data-prog-step="2">Next</button></div>${dots}`
            + `<div class="prog-sec">Phases</div>`
            + `<div class="prog-muted prog-label">${weeks.length} weeks. You pick a start date when you start it.</div>`
            + `<div class="prog-strip">${weeks.map((w, k) => `<button type="button" class="${phaseOfWeek[k] === programSelPhase ? 'sel' : ''}" style="background:${PROGRAM_TYPES[w.type].color}" data-prog-phase="${phaseOfWeek[k]}" aria-label="Week ${k + 1}, ${PROGRAM_TYPES[w.type].name}">${PROGRAM_TYPES[w.type].name[0]}</button>`).join('')}</div>`
            + `<div class="prog-strip-nums">${weeks.map((w, k) => `<span>${k + 1}</span>`).join('')}</div>`
            + `<div class="prog-phase-list">` + d.phases.map((ph, pi) =>
                `<div class="prog-phase-row${pi === programSelPhase ? ' sel' : ''}"><button type="button" class="prog-phase-main" data-prog-phase="${pi}"><span class="prog-dot" style="background:${PROGRAM_TYPES[ph.type].color}"></span><span><span class="prog-row-title">${PROGRAM_TYPES[ph.type].name}</span><span class="prog-muted">${PROGRAM_TYPES[ph.type].desc}</span></span></button>`
                + `<span class="prog-stepper"><button type="button" data-prog-weeks="${pi},-1" aria-label="Fewer weeks">-</button><b>${ph.weeks} wk</b><button type="button" data-prog-weeks="${pi},1" aria-label="More weeks">+</button></span></div>`).join('') + `</div>`
            + (sel ? `<div class="prog-muted prog-label">Week type for the highlighted phase</div><div class="button-group prog-pills">${Object.keys(PROGRAM_TYPES).map(t => `<button type="button" class="bg-option${sel.type === t ? ' selected' : ''}" data-prog-type="${t}">${PROGRAM_TYPES[t].name}</button>`).join('')}</div>` : '')
            + `<div class="log-list-links"><button type="button" class="link-btn log-list-link" data-prog-addphase>Add phase</button></div>`;
    }
    if (programBuilderStep === 2) {
        const plans = getPlans();
        const firstPlan = d.pattern.find(Boolean);
        let preview = '';
        if (firstPlan) {
            const plan = plans.find(p => p.id === firstPlan);
            const lifts = new Set(programDraftLifts(d).slice(0, 4).map(x => x.ex.id));
            const rows = plan ? plan.exerciseIds.map(id => {
                const ex = getExercises().find(e => e.id === id);
                const t = programWeekTarget(programPreviewType, 0, lifts.has(id), lifts.has(id) ? exerciseOneRm(id) : null, planTargetFor(plan, id));
                return `<div class="prog-ex"><span>${escapeHtml(ex ? ex.name : 'Deleted exercise')}</span><span class="prog-muted">${escapeHtml(planTargetSummary(t) || 'as planned')}</span></div>`;
            }).join('') : '';
            preview = `<div class="prog-sec">${escapeHtml(plan ? plan.name : '')} by week type</div>`
                + `<div class="button-group prog-pills">${['work', 'build', 'push', 'peak', 'off', 'test'].map(t => `<button type="button" class="bg-option${programPreviewType === t ? ' selected' : ''}" data-prog-preview="${t}">${PROGRAM_TYPES[t].name}</button>`).join('')}</div>`
                + `<div class="prog-panel">${rows}</div>`;
        }
        return `<div class="plan-editor-header"><button type="button" class="back-btn plan-editor-back" data-prog-step="1" aria-label="Back">&larr;</button><h2 class="prog-title">Your week</h2>`
            + `<button type="button" class="primary-btn plan-editor-save" data-prog-step="3">Next</button></div>${dots}`
            + `<p class="prog-muted">Repeats every week. Tap a day to pick one of your plans.</p>`
            + `<div class="log-list">` + PROGRAM_DOW.map((dn, k) => {
                const pid = d.pattern[k];
                return `<button type="button" class="log-list-row" data-prog-day="${k}"><span><b class="prog-dow">${dn}</b><span class="${pid ? '' : 'prog-muted'}">${pid ? escapeHtml(programPlanName(pid)) : 'Rest'}</span></span>${ICON_CHEVRON}</button>`
                    + (programOpenDay === k ? `<div class="button-group prog-pills prog-day-pills">${plans.map(p => `<button type="button" class="bg-option${pid === p.id ? ' selected' : ''}" data-prog-pick="${k}|${p.id}">${escapeHtml(p.name)}</button>`).join('')}<button type="button" class="bg-option${pid ? '' : ' selected'}" data-prog-pick="${k}|">Rest</button></div>` : '');
            }).join('') + `</div>` + preview
            + `<p class="prog-note">Key lifts follow the week type as % of your max; other exercises keep the plan's own sets (halved in a Deload week).</p>`;
    }
    // step 3: lifts + goals
    const cands = programDraftLifts(d);
    if (d.liftIds == null) d.liftIds = cands.slice(0, 4).map(x => x.ex.id);
    const perWeek = d.perWeek ?? d.pattern.filter(Boolean).length;
    return `<div class="plan-editor-header"><button type="button" class="back-btn plan-editor-back" data-prog-step="2" aria-label="Back">&larr;</button><h2 class="prog-title">Key lifts and goals</h2></div>${dots}`
        + (cands.length ? `<p class="prog-muted">Key lifts are tested in week 1 and the last week, and their weights follow the week type.</p>`
            + `<div class="prog-goal-list">` + cands.map(({ ex, base }) => {
                const on = d.liftIds.includes(ex.id);
                const goal = d.goals[ex.id] ?? roundToPlate(base * 1.08);
                return `<div class="prog-goal-row"><button type="button" class="prog-check${on ? ' on' : ''}" data-prog-lift="${ex.id}" aria-pressed="${on}" aria-label="${escapeHtml(ex.name)} as a key lift"></button>`
                    + `<span class="prog-goal-name"><span>${escapeHtml(ex.name)}</span><span class="prog-muted">Max now ~${Math.round(base)}</span></span>`
                    + (on ? `<label class="prog-goal-input"><span class="prog-muted">Goal</span><input type="number" inputmode="numeric" data-prog-goal="${ex.id}" value="${goal}" aria-label="${escapeHtml(ex.name)} goal"></label>` : '') + `</div>`;
            }).join('') + `</div>`
            : `<p class="log-empty-hint">No key lifts yet: the plans you picked have no exercises with logged weights. You can still run the program; weights follow your plans.</p>`)
        + `<div class="prog-goal-row"><span class="prog-goal-name"><span>Workouts a week</span><span class="prog-muted">Goal</span></span><label class="prog-goal-input"><input type="number" inputmode="numeric" id="prog-perweek" value="${perWeek}" aria-label="Workouts a week goal"></label></div>`
        + `<button type="button" class="primary-btn prog-wide" data-prog-create>Save program</button>`;
}

function programCreateFromDraft() {
    const d = programDraft;
    if (!d.pattern.some(Boolean)) { showToast('Pick a plan for at least one day.'); programBuilderStep = 2; renderProgramPane(); return; }
    const goals = {};
    const liftIds = (d.liftIds || []).filter(id => exerciseOneRm(id));
    liftIds.forEach(id => { goals[id] = Number(d.goals[id]) || roundToPlate(exerciseOneRm(id) * 1.08); });
    const prev = d.editId ? findProgram(d.editId) : null;
    const prog = Object.assign({}, prev || {}, {
        id: prev ? prev.id : `prog-${Date.now()}`, name: (d.name || '').trim() || 'My program', status: 'saved',
        phases: d.phases.filter(p => p.weeks > 0), pattern: d.pattern.slice(), liftIds, goals,
    });
    const per = Number(d.perWeek ?? d.pattern.filter(Boolean).length);
    if (per > 0) prog.perWeek = per; else delete prog.perWeek;
    saveProgram(prog);
    programDraft = null;
    programView = 'home';
    programOpenSavedId = prog.id;
    renderProgramPane();
    showToast(`${escapeHtml(prog.name)} saved.`);
}

// ---- running program ----
function programOverviewHtml(prog) {
    const sched = programSchedule(prog);
    const weeks = programWeeks(prog);
    const next = programNext(sched);
    const missed = programMissed(prog, sched);
    const done = sched.filter(s => s.status === 'done').length;
    const end = programEndDate(sched);
    const today = todayStr();
    let html = '';
    if (missed) {
        html += `<div class="prog-banner"><b>You missed ${escapeHtml(progDate(missed.due).toLocaleDateString('en-US', { weekday: 'long' }))}'s ${escapeHtml(programPlanName(missed.session.planId))}</b>`
            + `<div class="prog-muted">Week ${missed.session.wk + 1} - ${PROGRAM_TYPES[missed.session.type].name}</div>`
            + `<div class="button-group prog-pills"><button type="button" class="bg-option selected" data-prog-miss="today">Do it today</button><button type="button" class="bg-option" data-prog-miss="skip">Skip it</button></div></div>`;
    }
    const wkNow = next ? next.wk : weeks.length - 1;
    html += `<h2 class="prog-name">${escapeHtml(prog.name)}</h2>`
        + `<div class="prog-muted">${prog.startDate > today ? `Starts ${escapeHtml(progShort(prog.startDate))}` : `Week ${wkNow + 1} of ${weeks.length} - <span style="color:${PROGRAM_TYPES[weeks[wkNow].type].color};font-weight:600">${PROGRAM_TYPES[weeks[wkNow].type].name}</span>`} - ${done} of ${sched.length} workouts done - ends ${escapeHtml(progShort(end))}</div>`;
    if (next) {
        const sc = PROGRAM_SCHEMES[next.type];
        html += `<div class="prog-next"><div class="prog-next-text"><div class="prog-muted">Up next - ${next.date === today ? 'Today' : escapeHtml(progShort(next.date))}</div>`
            + `<div class="prog-next-name">${escapeHtml(programPlanName(next.planId))}</div>`
            + `<div class="prog-muted">Week ${next.wk + 1} ${PROGRAM_TYPES[next.type].name}${sc ? ` - ${sc.pcts[Math.min(next.i, sc.pcts.length - 1)]}% of max` : ''}</div></div>`
            + `<button type="button" class="primary-btn" data-prog-start="${next.n}">Start</button></div>`;
    }
    // Goals: each key lift's baseline -> current estimate -> goal.
    const lifts = (prog.liftIds || []).map(id => ({ id, ex: getExercises().find(e => e.id === id) })).filter(x => x.ex);
    if (lifts.length || prog.perWeek) {
        html += `<div class="prog-sec">Goals</div>`;
        lifts.forEach(({ id, ex }) => {
            const base = (prog.baseline || {})[id];
            const now = Math.round((prog.final || {})[id] || exerciseOneRm(id) || base || 0);
            const goal = (prog.goals || {})[id];
            const pct = base && goal && goal > base ? Math.max(0, Math.min(1, (now - base) / (goal - base))) : 0;
            html += `<div class="prog-goal"><div class="prog-goal-top"><span>${escapeHtml(ex.name)} max</span><span><b>${now}</b>${goal ? `<span class="prog-muted"> / ${goal}</span>` : ''}</span></div>`
                + `<div class="prog-bar"><div class="prog-bar-fill" style="width:${pct * 100}%"></div></div>${base ? `<div class="prog-muted prog-small">Baseline ${base}</div>` : ''}</div>`;
        });
        if (prog.perWeek) {
            const elapsed = Math.max(1, Math.min(weeks.length, Math.ceil((progDate(today) - progDate(prog.startDate)) / 864e5 / 7)));
            const avg = prog.startDate > today ? 0 : done / elapsed;
            html += `<div class="prog-goal"><div class="prog-goal-top"><span>Workouts a week</span><span><b>${avg.toFixed(1)}</b><span class="prog-muted"> / ${prog.perWeek} avg</span></span></div>`
                + `<div class="prog-bar"><div class="prog-bar-fill" style="width:${Math.min(1, avg / prog.perWeek) * 100}%"></div></div></div>`;
        }
    }
    // Schedule grid: calendar weeks from the start's Monday to the end.
    const gridStart = progAddDays(prog.startDate, -progDow(prog.startDate));
    const rows = Math.max(weeks.length, Math.ceil((progDate(end) - progDate(gridStart)) / 864e5 / 7 + 0.01));
    const byDate = {};
    sched.forEach(s => { if (s.date) byDate[s.date] = s; });
    let grid = '<span></span>' + PROGRAM_DOW.map(d => `<span class="prog-grid-h">${d[0]}</span>`).join('');
    for (let r = 0; r < rows; r++) {
        const w = weeks[r];
        grid += `<span class="prog-grid-wk"><i style="background:${w ? PROGRAM_TYPES[w.type].color : 'transparent'}"></i>${r + 1}</span>`;
        for (let c = 0; c < 7; c++) {
            const iso = progAddDays(gridStart, r * 7 + c);
            const s = byDate[iso];
            let cls = 'prog-cell', style = '', inner = '';
            if (s) {
                cls += ' w';
                style = `background:${PROGRAM_TYPES[s.type].color}`;
                if (s.status === 'done') inner = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 12.5 10 17 19 7"/></svg>';
                else if (s.status === 'skipped') { cls += ' skip'; inner = '-'; }
                else if (iso > today) cls += ' future';
            }
            if (iso === today) cls += ' today';
            if (iso === programSelDate) cls += ' sel';
            grid += `<button type="button" class="${cls}" style="${style}" data-prog-cell="${iso}" aria-label="${escapeHtml(progShort(iso))}${s ? `, ${escapeHtml(programPlanName(s.planId))}` : ''}">${inner}</button>`;
        }
    }
    html += `<div class="prog-sec prog-sec-row"><span>Schedule</span><button type="button" class="link-btn" data-prog-days>Change workout days</button></div>`
        + `<div class="prog-grid">${grid}</div>` + programDayPanelHtml(prog, sched)
        + `<div class="prog-legend">${Object.keys(PROGRAM_TYPES).map(t => `<span><i style="background:${PROGRAM_TYPES[t].color}"></i>${PROGRAM_TYPES[t].name}</span>`).join('')}</div>`
        + `<p class="prog-note">Tap a day to see it, or to move just that workout. Workouts run in order, so a missed day slides the rest instead of leaving a hole.</p>`
        + `<div class="log-list-links"><button type="button" class="link-btn log-list-link" data-prog-library="1">Your programs</button><button type="button" class="link-btn log-list-link danger-text" data-prog-end>${programEndArmed ? 'Tap again to end the program' : 'End program'}</button></div>`;
    return html;
}

function programDayPanelHtml(prog, sched) {
    if (!programSelDate) return '';
    const iso = programSelDate;
    const s = sched.find(x => x.date === iso);
    let html = `<div class="prog-panel"><b>${escapeHtml(progShort(iso))}</b> <span class="prog-muted">`;
    if (!s) return html + `- Rest</span></div>`;
    html += `- ${escapeHtml(programPlanName(s.planId))} - week ${s.wk + 1} ${PROGRAM_TYPES[s.type].name}${s.status === 'done' ? ' - done' : s.status === 'skipped' ? ' - skipped' : ''}</span>`;
    const plan = getPlans().find(p => p.id === s.planId);
    if (plan) {
        html += plan.exerciseIds.map(id => {
            const ex = getExercises().find(e => e.id === id);
            const isLift = (prog.liftIds || []).includes(id);
            const t = programWeekTarget(s.type, s.i, isLift, isLift ? programBase(prog, id) : null, planTargetFor(plan, id));
            return `<div class="prog-ex"><span>${escapeHtml(ex ? ex.name : 'Deleted exercise')}</span><span class="prog-muted">${escapeHtml(planTargetSummary(t) || 'as planned')}</span></div>`;
        }).join('');
    }
    if (!s.status) {
        const taken = new Set(sched.filter(o => o !== s && o.date).map(o => o.date));
        const opts = [];
        for (let k = 0; k < 10 && opts.length < 5; k++) {
            const d = progAddDays(todayStr(), k);
            if (d !== iso && !taken.has(d)) opts.push(d);
        }
        html += `<div class="prog-move"><div class="prog-muted">Move this workout to</div><div class="button-group prog-pills">`
            + opts.map(d => `<button type="button" class="bg-option" data-prog-move="${s.n}|${d}">${progDate(d).toLocaleDateString('en-US', { weekday: 'short' })} ${progDate(d).getDate()}</button>`).join('')
            + `</div><div class="prog-muted prog-small">Just this one. The rest of the program stays put.</div></div>`;
    }
    return html + `</div>`;
}

function programDaysHtml(prog) {
    const days = programTrainDays(prog);
    const sched = programSchedule(prog);
    const today = todayStr();
    const weekDates = PROGRAM_DOW.map((_, k) => progAddDays(today, (k - progDow(today) + 7) % 7));
    const order = prog.pattern.filter(Boolean).map(programPlanName);
    return `<div class="step-nav-row"><button type="button" class="back-btn" data-prog-home>&larr; Program</button><h2>Workout days</h2></div>`
        + `<p class="prog-muted">From this week on. Past weeks stay as logged.</p>`
        + `<div class="log-list">` + PROGRAM_DOW.map((dn, k) => {
            const s = sched.find(x => !x.status && x.date === weekDates[k]);
            return `<button type="button" class="log-list-row prog-day-toggle" data-prog-dayon="${k}" aria-pressed="${days[k]}"><span><b class="prog-dow">${dn}</b><span class="${days[k] ? '' : 'prog-muted'}">${days[k] ? (s ? escapeHtml(programPlanName(s.planId)) : 'Workout') : 'Rest'}</span>${days[k] && s ? `<span class="log-today-sub">${escapeHtml(progShort(s.date))} - week ${s.wk + 1} ${PROGRAM_TYPES[s.type].name}</span>` : ''}</span><span class="prog-toggle${days[k] ? ' on' : ''}" aria-hidden="true"></span></button>`;
        }).join('') + `</div>`
        + `<div class="prog-panel"><b>${days.filter(Boolean).length} days a week</b> <span class="prog-muted">- program ends ${escapeHtml(progShort(programEndDate(sched)))}</span>`
        + `<div class="prog-muted prog-small">Workouts keep their order (${escapeHtml(order.join(', '))}) and land on the days that are on. Fewer days stretches the program; more finishes it sooner.</div></div>`
        + `<button type="button" class="primary-btn prog-wide" data-prog-home>Done</button>`;
}

// ---- stats + finish story ----
function programStats(prog) {
    const sessions = programSessions(prog);
    const done = (prog.done || []).filter(d => !d.skipped);
    const lifts = (prog.liftIds || []).map(id => {
        const ex = getExercises().find(e => e.id === id);
        const before = (prog.baseline || {})[id];
        const after = (prog.final || {})[id];
        if (!ex || !before || !after) return null;
        // Best est. 1RM per program week, for the story's mini plots (per day is too jumpy).
        const to = prog.finishedAt || todayStr(), byWeek = {};
        getLogs().forEach(l => {
            if (l.exerciseId !== id || l.date < prog.startDate || l.date > to || !countsTowardStats(l) || l.weight == null || !(l.reps > 0) || l.reps > 10) return;
            const wk = Math.floor((progDate(l.date) - progDate(prog.startDate)) / 864e5 / 7);
            byWeek[wk] = Math.max(byWeek[wk] || 0, Math.round(estimateOneRepMax(l.weight, l.reps)));
        });
        const pts = Object.keys(byWeek).map(Number).sort((x, y) => x - y).map(wk => ({ wk, value: byWeek[wk] }));
        return { id, name: ex.name, before, after, pts };
    }).filter(Boolean);
    const best = lifts.slice().sort((x, y) => (y.after - y.before) - (x.after - x.before))[0] || null;
    // Most-logged exercise across the program's dates.
    const from = prog.startDate, to = prog.finishedAt || todayStr();
    const counts = {};
    getLogs().forEach(l => { if (l.date >= from && l.date <= to && l.reps != null) counts[l.exerciseId] = (counts[l.exerciseId] || 0) + 1; });
    const topId = Object.keys(counts).sort((x, y) => counts[y] - counts[x])[0];
    const topEx = topId ? getExercises().find(e => e.id === topId) : null;
    return {
        planned: sessions.length, done: done.length,
        sets: done.reduce((n, d) => n + (d.sets || 0), 0), prs: done.reduce((n, d) => n + (d.prs || 0), 0),
        lifts, best, top: topEx ? { name: topEx.name, sets: counts[topId] } : null,
        weeks: programWeeks(prog).length,
    };
}

let storyProgramId = null;
let storyIndex = 0;
let storyShareBlob = null;

function openProgramStory(id) {
    storyProgramId = id;
    storyIndex = 0;
    storyShareBlob = null;
    renderProgramStory();
    document.getElementById('program-story').classList.remove('hidden');
}

function closeProgramStory() {
    document.getElementById('program-story').classList.add('hidden');
    document.getElementById('program-story').innerHTML = '';
    storyProgramId = null;
}

// Mini e1RM plot for one lift: white line on navy, first and last point marked.
function programSparkSvg(l) {
    const pts = l.pts.length >= 2 ? l.pts : [{ wk: 0, value: l.before }, { wk: 1, value: l.after }];
    const W = 300, H = 64, P = 6;
    const vals = pts.map(p => p.value), lo = Math.min(...vals), hi = Math.max(...vals), span = Math.max(1, hi - lo);
    const w0 = pts[0].wk, w1 = pts[pts.length - 1].wk;
    const xy = pts.map(p => [P + (W - 2 * P) * ((p.wk - w0) / Math.max(1, w1 - w0)), H - P - (H - 2 * P) * ((p.value - lo) / span)]);
    const d = xy.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
    const area = `${d}L${xy[xy.length - 1][0].toFixed(1)},${H}L${xy[0][0].toFixed(1)},${H}Z`;
    const [fx, fy] = xy[0], [lx, ly] = xy[xy.length - 1];
    return `<svg class="story-spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${area}" fill="rgba(255,255,255,0.10)"/><path class="story-spark-line" d="${d}" fill="none" stroke="#fff" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" pathLength="1"/>`
        + `<circle cx="${fx}" cy="${fy}" r="4" fill="rgba(255,255,255,0.55)"/><circle cx="${lx}" cy="${ly}" r="6" fill="#fff"/></svg>`;
}

function programStoryCards(prog, st) {
    const cards = [];
    const dates = `${progMonthDay(prog.startDate)} - ${progMonthDay(prog.finishedAt || todayStr())}`;
    const koala = shareKoalaSvg(!!document.querySelector('.xmas-deco')).replace('width="256" height="256"', 'class="story-koala"');
    // 1. Done: workouts, sets, PRs.
    cards.push(`<div class="story-card"><div class="story-blob sb1"></div><div class="story-blob sb2"></div>${koala}<div class="story-kicker pop">Program complete</div><div class="story-huge pop d1">${st.weeks} weeks.<br>Done.</div><div class="story-lede pop d2">${escapeHtml(prog.name)} - ${escapeHtml(dates)}</div>`
        + `<div class="story-statrow pop d2"><div><b><span data-count="${st.done}">${st.done}</span><small>/${st.planned}</small></b><span>workouts</span></div><div><b data-count="${st.sets}">${st.sets.toLocaleString()}</b><span>sets</span></div><div><b data-count="${st.prs}">${st.prs}</b><span>PRs</span></div></div>`
        + `<div class="story-hint">Tap to see your program</div></div>`);
    // 2. Stronger: each key lift's plot and new max.
    if (st.lifts.length) {
        const bestId = st.best && st.best.after > st.best.before ? st.best.id : null;
        cards.push(`<div class="story-card story-card-top"><div class="story-blob sb5"></div><div class="story-kicker pop">Your new maxes</div><div class="story-lifts">`
            + st.lifts.slice(0, 4).map((l, k) => {
                const g = l.after - l.before;
                return `<div class="story-lift pop" style="animation-delay:${150 + k * 180}ms"><div class="story-lift-head"><span class="story-max-name">${escapeHtml(l.name)}${l.id === bestId ? ` <em class="story-jump">Biggest jump</em>` : ''}</span><span class="story-lift-num"><b data-count="${l.after}" data-from="${l.before}">${l.after}</b><small>lb</small>${g ? `<em>${g > 0 ? '+' : ''}${g}</em>` : ''}</span></div>${programSparkSvg(l)}</div>`;
            }).join('')
            + `</div><div class="story-foot pop d3">Estimated 1 rep max, week 1 to the retest.</div></div>`);
    }
    cards.push(`<div class="story-card story-last"><div class="story-kicker pop">Your program in one picture</div><div class="story-img pop d1" id="story-img"></div><div class="story-btns pop d2"><button type="button" class="story-btn" id="story-share">Share image</button><button type="button" class="story-btn ghost" id="story-done">Done</button></div></div>`);
    return cards;
}

function renderProgramStory() {
    const prog = findProgram(storyProgramId);
    const box = document.getElementById('program-story');
    if (!prog) { closeProgramStory(); return; }
    const st = programStats(prog);
    const cards = programStoryCards(prog, st);
    storyIndex = Math.max(0, Math.min(cards.length - 1, storyIndex));
    const last = storyIndex === cards.length - 1;
    box.innerHTML = `<div class="story-bars-top">${cards.map((_, k) => `<i class="${k < storyIndex ? 'full' : k === storyIndex ? 'now' : ''}"></i>`).join('')}</div>`
        + `<button type="button" class="story-close" aria-label="Close">&times;</button>`
        + cards[storyIndex]
        + `<button type="button" class="story-tap story-tap-l" aria-label="Previous"></button>`
        + (last ? '' : `<button type="button" class="story-tap story-tap-r" aria-label="Next"></button>`);
    box.querySelector('.story-close').addEventListener('click', closeProgramStory);
    box.querySelector('.story-tap-l').addEventListener('click', () => { storyIndex--; renderProgramStory(); });
    const r = box.querySelector('.story-tap-r');
    if (r) r.addEventListener('click', () => { storyIndex++; renderProgramStory(); });
    if (last) {
        document.getElementById('story-done').addEventListener('click', closeProgramStory);
        document.getElementById('story-share').addEventListener('click', () => shareProgramImage(prog));
        buildProgramShareBlob(prog, st).then(blob => {
            storyShareBlob = blob;
            const holder = document.getElementById('story-img');
            if (holder && blob) holder.innerHTML = `<img src="${URL.createObjectURL(blob)}" alt="Program summary image">`;
        }).catch(err => console.error('Program image failed:', err));
    }
    // Count-ups, unless reduced motion is on.
    if (!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        box.querySelectorAll('[data-count]').forEach(el => {
            const target = Number(el.dataset.count), from = Number(el.dataset.from || 0), dec = Number(el.dataset.dec || 0), t0 = performance.now();
            const step = now => {
                const k = Math.min(1, (now - t0) / 1100), v = from + (target - from) * (1 - Math.pow(1 - k, 3));
                el.textContent = dec ? v.toFixed(dec) : Math.round(v).toLocaleString();
                if (k < 1) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
        });
    }
}

// 1080x1920 navy image in the same family as the workout share image.
async function buildProgramShareBlob(prog, st) {
    const seasonal = !!document.querySelector('.xmas-deco');
    const canvas = document.createElement('canvas');
    canvas.width = SHARE_W;
    canvas.height = SHARE_H;
    const ctx = canvas.getContext('2d');
    const NAVY = '#1e3a64', PALE = '#a8b9d3', BERRY = '#c8364b', GOLD = '#e09a1a', TEAL = '#3aa6a0';
    const PAD = 84, W = SHARE_W;
    ctx.fillStyle = NAVY;
    ctx.fillRect(0, 0, W, SHARE_H);
    [[BERRY, 980, 120, 260], [TEAL, 40, 240, 110], [GOLD, 20, 1915, 120]].forEach(([c, x, y, r]) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    [[90, 185, 8], [905, 445, 6], [210, 455, 5], [604, 125, 5], [66, 785, 6], [1024, 905, 5], [140, 1600, 4], [990, 1750, 5]]
        .forEach(([x, y, r]) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); });
    const koala = await loadSvgImage(shareKoalaSvg(seasonal));
    ctx.drawImage(koala, W / 2 - 130, 120, 260, 260);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALE;
    ctx.font = `700 34px ${SHARE_FONT}`;
    drawSpacedText(ctx, 'PROGRAM COMPLETE', W / 2, 450, 6);
    ctx.fillStyle = '#fff';
    fitFont(ctx, prog.name, 800, 96, W - 2 * PAD, 48);
    ctx.fillText(clipText(ctx, prog.name, W - 2 * PAD), W / 2, 570);
    ctx.fillStyle = PALE;
    ctx.font = `400 40px ${SHARE_FONT}`;
    ctx.fillText(`${st.weeks} weeks  -  ${progMonthDay(prog.startDate)} - ${progMonthDay(prog.finishedAt || todayStr())}`, W / 2, 640);
    let y = 700;
    const jump = st.best && st.best.after > st.best.before ? st.best : null;
    if (jump) {
        const big = `+${jump.after - jump.before} lb`;
        ctx.fillStyle = '#fff';
        fitFont(ctx, big, 900, 240, W - 2 * PAD, 120);
        ctx.fillText(big, W / 2, 900);
        ctx.fillStyle = PALE;
        ctx.font = `700 40px ${SHARE_FONT}`;
        drawSpacedText(ctx, clipText(ctx, `ON YOUR ${jump.name.toUpperCase()}`, W - 2 * PAD - 120), W / 2, 970, 8);
        y = 1110;
    } else {
        y = 880;
    }
    [[`${st.done}/${st.planned}`, 'WORKOUTS'], [st.sets.toLocaleString(), 'SETS'], [String(st.prs), st.prs === 1 ? 'PR' : 'PRS']].forEach(([v, l], k) => {
        const x = W * (k + 0.5) / 3;
        ctx.fillStyle = '#fff';
        fitFont(ctx, v, 800, 96, W / 3 - 40, 48);
        ctx.fillText(v, x, y);
        ctx.fillStyle = PALE;
        ctx.font = `500 32px ${SHARE_FONT}`;
        drawSpacedText(ctx, l, x, y + 55, 4);
    });
    // Your new maxes: each key lift's new max, gain and weekly best e1RM line.
    if (st.lifts.length) {
        const rows = st.lifts.slice(0, 4);
        const top = y + 140, rh = Math.min(190, (SHARE_H - 110 - top - 30) / rows.length);
        ctx.textAlign = 'center';
        ctx.fillStyle = PALE;
        ctx.font = `700 32px ${SHARE_FONT}`;
        drawSpacedText(ctx, 'YOUR NEW MAXES', W / 2, top, 6);
        rows.forEach((l, k) => {
            const ry = top + 30 + k * rh, gain = l.after - l.before;
            ctx.textAlign = 'right';
            let x = W - PAD;
            if (gain) {
                ctx.font = `800 34px ${SHARE_FONT}`;
                const gt = `${gain > 0 ? '+' : ''}${gain}`, gw = ctx.measureText(gt).width + 36;
                ctx.fillStyle = TEAL;
                roundRectPath(ctx, x - gw, ry + 14, gw, 52, 26);
                ctx.fill();
                ctx.fillStyle = '#0f2a2a';
                ctx.textAlign = 'center';
                ctx.fillText(gt, x - gw / 2, ry + 52);
                x -= gw + 18;
            }
            ctx.textAlign = 'right';
            ctx.fillStyle = PALE;
            ctx.font = `700 30px ${SHARE_FONT}`;
            ctx.fillText('lb', x, ry + 58);
            x -= ctx.measureText('lb').width + 8;
            ctx.fillStyle = '#fff';
            ctx.font = `900 64px ${SHARE_FONT}`;
            ctx.fillText(String(l.after), x, ry + 60);
            x -= ctx.measureText(String(l.after)).width + 24;
            ctx.textAlign = 'left';
            ctx.fillStyle = '#e8eef6';
            ctx.font = `700 36px ${SHARE_FONT}`;
            ctx.fillText(clipText(ctx, l.name, x - PAD), PAD, ry + 56);
            // Line: weekly best e1RM (or week 1 -> retest when there's too little data).
            const pts = l.pts.length >= 2 ? l.pts : [{ wk: 0, value: l.before }, { wk: 1, value: l.after }];
            const vals = pts.map(p => p.value), lo = Math.min(...vals), span = Math.max(1, Math.max(...vals) - lo);
            const w0 = pts[0].wk, w1 = pts[pts.length - 1].wk, gy = ry + 80, gh = rh - 100;
            const xy = pts.map(p => [PAD + (W - 2 * PAD) * ((p.wk - w0) / Math.max(1, w1 - w0)), gy + gh - gh * ((p.value - lo) / span)]);
            ctx.beginPath();
            xy.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
            ctx.lineTo(xy[xy.length - 1][0], gy + gh + 6);
            ctx.lineTo(xy[0][0], gy + gh + 6);
            ctx.closePath();
            ctx.fillStyle = 'rgba(255,255,255,0.10)';
            ctx.fill();
            ctx.beginPath();
            xy.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 6;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.stroke();
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(xy[xy.length - 1][0], xy[xy.length - 1][1], 11, 0, Math.PI * 2);
            ctx.fill();
        });
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = PALE;
    ctx.font = `500 34px ${SHARE_FONT}`;
    drawSpacedText(ctx, 'KOALA MODE', W / 2, SHARE_H - 70, 6);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

async function shareProgramImage(prog) {
    try {
        const blob = storyShareBlob || await buildProgramShareBlob(prog, programStats(prog));
        const slug = prog.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'program';
        const file = new File([blob], `koala-mode-${slug}.png`, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === 'AbortError') return; }
        }
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
        console.error('Share image failed:', err);
        showToast('Could not make the share image');
    }
}

// ---- events (one delegated listener for the whole pane) ----
function initPrograms() {
    const pane = document.getElementById('program-pane');
    pane.addEventListener('click', e => {
        const el = e.target.closest('[data-prog-template],[data-prog-why],[data-prog-home],[data-prog-step],[data-prog-phase],[data-prog-weeks],[data-prog-type],[data-prog-addphase],[data-prog-day],[data-prog-pick],[data-prog-preview],[data-prog-lift],[data-prog-create],[data-prog-start],[data-prog-miss],[data-prog-cell],[data-prog-move],[data-prog-days],[data-prog-dayon],[data-prog-end],[data-prog-story],[data-prog-library],[data-prog-open],[data-prog-begin],[data-prog-edit],[data-prog-delete]');
        if (!el) return;
        const d = el.dataset;
        if (!('progEnd' in d)) programEndArmed = false;
        const armed = programArmed;
        if (!d.progBegin && !d.progDelete) programArmed = null;
        if (d.progTemplate) { programDraft = programNewDraft(d.progTemplate); programBuilderStep = 1; programSelPhase = 0; programOpenDay = -1; programView = 'builder'; }
        else if ('progWhy' in d) programView = 'why';
        else if ('progHome' in d) { programView = 'home'; programDraft = null; }
        else if (d.progStep) { programSyncDraftInputs(); programBuilderStep = Number(d.progStep); }
        else if (d.progWeeks) {
            const [pi, delta] = d.progWeeks.split(',').map(Number);
            const ph = programDraft.phases[pi];
            ph.weeks = Math.max(0, Math.min(12, ph.weeks + delta));
            if (!ph.weeks && programDraft.phases.length > 1) { programDraft.phases.splice(pi, 1); programSelPhase = Math.min(programSelPhase, programDraft.phases.length - 1); }
            else if (!ph.weeks) ph.weeks = 1;
        }
        else if (d.progPhase != null && programView === 'builder') programSelPhase = Number(d.progPhase);
        else if (d.progType) programDraft.phases[programSelPhase].type = d.progType;
        else if ('progAddphase' in d) { programDraft.phases.push({ type: 'work', weeks: 2 }); programSelPhase = programDraft.phases.length - 1; }
        else if (d.progDay != null) programOpenDay = programOpenDay === Number(d.progDay) ? -1 : Number(d.progDay);
        else if (d.progPick != null) { const [k, id] = d.progPick.split('|'); programDraft.pattern[Number(k)] = id || null; programOpenDay = -1; programDraft.liftIds = null; }
        else if (d.progPreview) programPreviewType = d.progPreview;
        else if (d.progLift) {
            programSyncDraftInputs();
            const ids = programDraft.liftIds || [];
            programDraft.liftIds = ids.includes(d.progLift) ? ids.filter(x => x !== d.progLift) : ids.concat(d.progLift);
        }
        else if ('progCreate' in d) { programSyncDraftInputs(); programCreateFromDraft(); return; }
        else if (d.progStart != null) { programStartSession(Number(d.progStart)); return; }
        else if (d.progMiss) {
            const prog = activeProgram();
            const missed = prog && programMissed(prog, programSchedule(prog));
            if (missed) {
                if (d.progMiss === 'skip') { prog.done = (prog.done || []).concat({ n: missed.session.n, date: missed.due, skipped: true }); showToast('Skipped. The rest stays on its days.'); }
                else { prog.pins = Object.assign({}, prog.pins, { [missed.session.n]: todayStr() }); prog.missAck = missed.session.n; showToast('Moved to today. The rest slide back one workout.'); }
                saveProgram(prog);
            }
        }
        else if (d.progCell) programSelDate = programSelDate === d.progCell ? null : d.progCell;
        else if (d.progMove) {
            const [n, iso] = d.progMove.split('|');
            const prog = activeProgram();
            prog.pins = Object.assign({}, prog.pins, { [n]: iso });
            saveProgram(prog);
            programSelDate = iso;
            showToast('Moved. Nothing else changed.');
        }
        else if ('progDays' in d) programView = 'days';
        else if (d.progDayon != null) {
            const prog = activeProgram();
            const days = programTrainDays(prog).slice();
            const k = Number(d.progDayon);
            if (days[k] && days.filter(Boolean).length <= 1) return;
            days[k] = !days[k];
            prog.days = days;
            saveProgram(prog);
        }
        else if ('progEnd' in d) {
            if (!programEndArmed) programEndArmed = true;
            else { const prog = activeProgram(); if (prog) { prog.status = 'ended'; saveProgram(prog); } programEndArmed = false; programSelDate = null; }
        }
        else if (d.progStory) { openProgramStory(d.progStory); return; }
        else if (d.progLibrary != null) { programShowLibrary = d.progLibrary === '1'; programView = 'home'; }
        else if (d.progOpen) { programOpenSavedId = programOpenSavedId === d.progOpen ? null : d.progOpen; programArmed = null; }
        else if (d.progEdit) { const p = findProgram(d.progEdit); if (p) { programDraft = programDraftFrom(p); programBuilderStep = 1; programSelPhase = 0; programOpenDay = -1; programView = 'builder'; } }
        else if (d.progDelete) {
            if (armed !== `delete:${d.progDelete}`) programArmed = `delete:${d.progDelete}`;
            else { savePrograms(getPrograms().filter(p => p.id !== d.progDelete)); programArmed = null; programOpenSavedId = null; }
        }
        else if (d.progBegin) {
            // With a program already running, starting another takes a second tap.
            if (activeProgram() && armed !== `start:${d.progBegin}`) programArmed = `start:${d.progBegin}`;
            else { programArmed = null; programBegin(d.progBegin); }
        }
        renderProgramPane();
        renderProgramUpNext();
    });
    pane.addEventListener('change', e => {
        if (e.target.dataset.progStartfor && e.target.value) { programStartDates[e.target.dataset.progStartfor] = e.target.value; renderProgramPane(); }
    });
    // Keyboard: Escape closes the story, arrows step through it.
    document.addEventListener('keydown', e => {
        if (!storyProgramId) return;
        if (e.key === 'Escape') closeProgramStory();
        else if (e.key === 'ArrowRight') { storyIndex++; renderProgramStory(); }
        else if (e.key === 'ArrowLeft') { storyIndex--; renderProgramStory(); }
    });
}

// Typed values (name, goals) live in the inputs until a re-render.
function programSyncDraftInputs() {
    if (!programDraft) return;
    const name = document.getElementById('prog-name');
    if (name) programDraft.name = name.value;
    document.querySelectorAll('[data-prog-goal]').forEach(inp => { if (inp.value) programDraft.goals[inp.dataset.progGoal] = Number(inp.value); });
    const per = document.getElementById('prog-perweek');
    if (per && per.value) programDraft.perWeek = Number(per.value);
}

initPrograms();
