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
//   phases: [{ type, weeks }], style?: 'strength' | 'size' | 'hybrid' (PROGRAM_STYLES),
//   pattern: [planId | null] x7 (Mon..Sun, as built) - the workout each day starts from,
//   dayNames?: [name | null] x7 - a day's own name ("Push"); none = its workout's name,
//   dayPlans?: [{ exerciseIds, targets? } | null] x7 - a day's own exercises and sets,
//     planned in the program; none = its workout's,
//   weekPlans?: { 'week-slot': { exerciseIds, planId?, targets?, only?, name?, off?, turn? } } - a day changed for one
//     week (0-based), and the weeks after unless only (see programDay); off = no workout that week;
//     turn = 1 or 2 on the 2nd or 3rd week of a workout that goes over 3 weeks,
//   weekOrder?: { [week]: [slot] } - a week (0-based) that does its days in another order,
//   days?: [bool] x7 - which weekdays to train from now on (defaults to pattern),
//   liftIds: [exerciseId] - key lifts: tested, scaled, shown as goals,
//   goals: { [exerciseId]: lb }, goalReps?: { [exerciseId]: reps } (none = 1), perWeek?: number,
//   moreGoals?: { [exerciseId]: [{ weight, reps }] } - a lift's goals after its first,
//   baseline: { [exerciseId]: lb est. 1RM } - set at start, replaced by the week 1 test,
//   final?: { [exerciseId]: lb } - from the last test,
//   done: [{ n, date, skipped?, sets?, prs?, tests?: { [exerciseId]: lb }, exerciseIds?, next?, planId?, targets?, name?, logId? }]
//     - n = workout number in order; tests = est. 1RMs from a Test-week workout;
//     exerciseIds = what was done, only when it differs from what was suggested;
//     next = what the weeks after start from, when that isn't what was done;
//     logId = its first set, on one that wasn't started from the program,
//   pins?: { [n]: 'YYYY-MM-DD' } - a single workout moved to a day,
//   missAck?: n, finishedAt?: 'YYYY-MM-DD'
// }]
// Only one program is active at a time. Everything else is computed.
// Research behind the defaults: project notes / the program builder plan doc.

const PROGRAM_TYPES = {
    test: { name: 'Test', color: 'var(--accent)' },
    work: { name: 'Work', color: 'var(--accent-mid)' },
    build: { name: 'Build', color: 'var(--rep-teal)' },
    push: { name: 'Push', color: 'var(--rep-gold)' },
    peak: { name: 'Peak', color: 'var(--berry)' },
    off: { name: 'Deload', color: '#b9c4ce' },
};
// The type's color for words: Deload's grey is too pale to read.
const programTypeInk = type => type === 'off' ? 'var(--muted)' : PROGRAM_TYPES[type].color;
const PROGRAM_SCHEMES = {
    // Work weeks climb 2.5% a week; a later Work block (after a deload) picks
    // up at the last one's top weight, so the heaviest week comes last (see
    // programWeeks).
    work: { sets: 3, reps: 5, pcts: [70, 72.5, 75, 77.5, 80, 82.5, 85] },
    build: { sets: 4, reps: 8, pcts: [70, 72.5, 75, 77.5] },
    push: { sets: 4, reps: 4, pcts: [80, 82.5, 85, 87.5] },
    peak: { sets: 3, reps: 2, pcts: [90] },
    off: { sets: 2, reps: 5, pcts: [60] },
};
// What a program is for (`style`, Dec 24): the sets its exercises get when they have none
// typed in the program. main: the first two big lifts of a workout, rest: everything
// else. reps: [from, to], rpe: by week of a Work stretch. The weight comes on the
// day, from the estimated max. The studies behind the numbers are in notes/programs.md.
const PROGRAM_RPE = { heavy: [3, 3, 3, 4, 4], size: [3, 4, 4, 4, 4] };
const PROGRAM_STYLES = {
    strength: { name: 'Strength', line: 'Heavy sets of 3-5, then sets of 6-10', main: { reps: [3, 5], rpe: PROGRAM_RPE.heavy }, rest: { reps: [6, 10], rpe: PROGRAM_RPE.heavy }, warm: 5 },
    size: { name: 'Hypertrophy', line: 'Sets of 6-10, then sets of 10-15', main: { reps: [6, 10], rpe: PROGRAM_RPE.size }, rest: { reps: [10, 15], rpe: PROGRAM_RPE.size }, warm: 8 },
    hybrid: { name: 'Hybrid', line: 'Heavy sets of 3-5, then sets of 10-15', main: { reps: [3, 5], rpe: PROGRAM_RPE.heavy }, rest: { reps: [10, 15], rpe: PROGRAM_RPE.size }, warm: 5 },
};
// One joint at a time: never a main lift, even when it comes first.
const PROGRAM_SMALL_LIFT = /raise|curl|fly|flye|extension|push-?down|kick-?back|crunch|sit-?up|plank|calf|shrug|face pull|pec deck|pull-?over|abduct|adduct|rotation|wrist/i;

// Each type in three lengths. Strength and hybrid end in a test, hypertrophy doesn't
// need it. Build / Push / Peak are still in the builder.
const programBlocks = (n, end) => Array.from({ length: n }, (_, k) => [['work', 5], k < n - 1 || !end ? ['off', 1] : [end, 1]]).flat();
const PROGRAM_TEMPLATES = [
    // The strength ones keep the ids from when they were the only ones.
    ...[['strength', 'weeks', 'test'], ['size', 'size', ''], ['hybrid', 'hybrid', 'test']].flatMap(([style, id, end]) =>
        [6, 12, 18].map(n => ({ id: `${id}${n}`, style, name: `${n} weeks`, phases: programBlocks(n / 6, end) }))),
    { id: 'custom', name: 'Start from scratch', sub: 'Pick your own weeks', phases: [['work', 4], ['off', 1]] },
];
const PROGRAM_DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ---- dates (local, YYYY-MM-DD) ----
function progDate(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function progIso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function progAddDays(iso, n) { const d = progDate(iso); d.setDate(d.getDate() + n); return progIso(d); }
// Whole days; rounded because a day is 23 or 25 hours when the clocks change.
function progDaysBetween(from, to) { return Math.round((progDate(to) - progDate(from)) / 864e5); }
function progDow(iso) { return (progDate(iso).getDay() + 6) % 7; } // Mon = 0
function progShort(iso) { return progDate(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }
function progMonthDay(iso) { return progDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }

// ---- model ----
// Your workouts, and the ready-made ones in the program being built: those are only saved
// under Workouts with the program (programKeepReady()).
function programPlans() { return programDraft && programDraft.ready ? getPlans().concat(programDraft.ready) : getPlans(); }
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
    // i = week within its phase. A later Work phase starts at the step the
    // last one ended on (5 weeks to 80%, deload, then 80 / 82.5 / 85%).
    let workStep = 0;
    prog.phases.forEach(ph => {
        const add = ph.type === 'work' ? workStep : 0;
        for (let i = 0; i < ph.weeks; i++) out.push({ type: ph.type, i: i + add, k: i });
        if (ph.type === 'work' && ph.weeks > 0) workStep += ph.weeks - 1;
    });
    return out;
}

// Every workout of the program in order: weeks x the pattern's plan days.
function programSessions(prog) {
    const out = [];
    programWeeks(prog).forEach((w, wk) => programWeekSlots(prog, wk).forEach(d => out.push({ n: out.length, wk, type: w.type, i: w.i, slot: d, planId: prog.pattern[d] })));
    return out;
}

// Sessions with a status, in order. No fixed weekdays (Dec 2026): done /
// skipped ones keep their logged date; the rest get a projected date only
// (spread at the program's workouts-a-week from today), used for "ends ~"
// and the Calendar's week bars. Doing a workout on any day just moves on.
function programPerWeek(prog) {
    const slots = prog.pattern.filter(Boolean).length || 1;
    return Math.max(1, Math.min(7, Number(prog.perWeek) || slots));
}

function programSchedule(prog) {
    const sessions = programSessions(prog);
    const doneBy = {};
    (prog.done || []).forEach(d => { doneBy[d.n] = d; });
    const today = todayStr();
    sessions.forEach(s => {
        const d = doneBy[s.n];
        if (d) { s.status = d.skipped ? 'skipped' : 'done'; s.date = d.date; s.record = d; }
        else if (programIsOff(prog, s.wk, s.slot)) s.status = 'off';
    });
    const gap = 7 / programPerWeek(prog);
    const lastDone = (prog.done || []).reduce((m, d) => (d.date > m ? d.date : m), '');
    let start = prog.startDate > today ? prog.startDate : today;
    if (lastDone && lastDone >= start) start = progAddDays(lastDone, Math.max(1, Math.round(gap)));
    let hold = 0;
    // One that's off still takes its share of the week, so the weeks keep their length.
    // Not one that was added for just one week.
    const extra = new Set(programSlots(prog).filter(slot => programExtraWeek(prog, slot) != null));
    const first = sessions.findIndex(s => !s.status), ends = prog.extended || {};
    const open = first < 0 ? [] : sessions.slice(first).filter(s => !s.status || (s.status === 'off' && !extra.has(s.slot)));
    open.forEach((s, k) => {
        s.date = progAddDays(start, Math.round(k * gap) + hold);
        s.projected = true;
        // The week before was extended and isn't done yet: this one starts after it.
        const before = k && open[k - 1].wk < s.wk ? ends[open[k - 1].wk] : null;
        if (before && s.date <= before) {
            hold += progDaysBetween(s.date, before) + 1;
            s.date = progAddDays(before, 1);
        }
    });
    open.forEach(s => { if (s.status) delete s.date; });
    return sessions;
}

function programNext(sched) {
    return sched.find(s => !s.status) || null;
}

// No fixed days, so nothing is ever "missed" (kept for old callers).
function programMissed() { return null; }

function programPlanName(planId) {
    const plan = programPlans().find(p => p.id === planId);
    return plan ? plan.name : 'Deleted workout';
}

// ---- day names ----
// A day is called what was typed for it, else its saved workout's name. When its
// exercises are changed the name goes along: another saved workout's name comes
// with it, and "Squat Day" with Leg Press instead of Squat is "Leg Press Day".
// Worked out when shown, so only typed names are stored.
function programSwapWords(name, gone, added) {
    let out = name;
    gone.forEach((word, i) => {
        const at = word ? out.toLowerCase().indexOf(word.toLowerCase()) : -1;
        if (at < 0) return;
        const inWord = /[a-z0-9]/i.test(out[at - 1] || '') || /[a-z0-9]/i.test(out[at + word.length] || '');
        if (inWord) return;
        if (added[i]) { out = out.slice(0, at) + added[i] + out.slice(at + word.length); return; }
        // Nothing took its place: "Bench Press + Row" becomes "Row".
        const parts = out.split(/\s*(?:\+|&|,|\/|\band\b)\s*/i).filter(Boolean);
        const left = parts.filter(x => x.toLowerCase() !== word.toLowerCase());
        if (left.length && left.length < parts.length) out = left.join(' + ');
    });
    return out;
}

function programAutoName(name, was, now) {
    if (was.join() === now.join() || !now.length) return name;
    const all = getExercises(), find = id => all.find(e => e.id === id);
    const gone = was.filter(id => !now.includes(id)), added = now.filter(id => !was.includes(id));
    if (!gone.length && !added.length) return name; // only the order
    const label = ids => planCategoryLabel({ exerciseIds: ids }, all);
    if (name.toLowerCase() === label(was).toLowerCase()) return label(now);
    // The same exercises as a saved workout.
    const saved = getPlans().find(p => p.exerciseIds.length === now.length && p.exerciseIds.every(id => now.includes(id)));
    if (saved) return saved.name;
    const names = ids => ids.map(id => (find(id) || {}).name || ''), short = n => (n === 'Bench Press' ? 'Bench' : '');
    let out = programSwapWords(name, names(gone), names(added));
    if (out === name) out = programSwapWords(name, names(gone).map(short), names(added));
    if (out !== name) return out;
    const cats = ids => [...new Set(ids.map(id => (find(id) || {}).category).filter(Boolean))];
    const catsWas = cats(was), catsNow = cats(now);
    out = programSwapWords(name, catsWas.filter(c => !catsNow.includes(c)), catsNow.filter(c => !catsWas.includes(c)));
    // Nothing left of what it was named for.
    return out === name && gone.length === was.length && was.length && label(was) !== label(now) ? label(now) : out;
}

// The name a day has every week, for these exercises (its own ones by default).
function programUsualName(prog, slot, exerciseIds) {
    const plan = programPlans().find(p => p.id === prog.pattern[slot]), own = programDayPlan(prog, slot);
    const typed = prog.dayNames && prog.dayNames[slot], ids = exerciseIds || (own ? own.exerciseIds : []);
    if (typed) return exerciseIds && own ? programAutoName(typed, own.exerciseIds, ids) : typed;
    if (plan) return programAutoName(plan.name, plan.exerciseIds, ids);
    return ids.length ? planCategoryLabel({ exerciseIds: ids }, getExercises()) : 'Deleted workout';
}

// The name that goes with a list picked for a week, before anything is typed.
function programWeekName(prog, wk, slot, day) {
    const usual = programDay(prog, wk, slot, true), planId = day.planId || prog.pattern[slot];
    if (usual && usual.planId === planId) return programAutoName(programDayName(prog, slot, wk, true), usual.exerciseIds, day.exerciseIds);
    const plan = planId !== prog.pattern[slot] && programPlans().find(p => p.id === planId);
    return plan ? programAutoName(plan.name, programKnown(plan.exerciseIds), day.exerciseIds) : programUsualName(prog, slot, day.exerciseIds);
}

// wk left out: every week's name. usual: as if this week had no change of its own.
function programDayName(prog, slot, wk, usual) {
    const pick = wk == null ? null : programPick(prog, wk, slot, usual);
    if (!pick) return programUsualName(prog, slot);
    return pick.set.name || programWeekName(prog, pick.wk, slot, pick.set);
}

// ---- what each day holds ----
// A day (Push, Pull, Legs) can differ week to week. It comes up as it was last
// time: the newest earlier week's change, made ahead (weekPlans) or during the
// workout (done[].exerciseIds), else the saved workout it starts from. A change
// for "just this week" is passed over by the weeks after it.
function programSlots(prog) { return prog.pattern.map((id, d) => (id ? d : -1)).filter(d => d >= 0); }

// One week's days in order: its own order (weekOrder), else every week's.
function programWeekSlots(prog, wk) {
    const all = programSlots(prog), own = ((prog.weekOrder || {})[wk] || []).filter(slot => all.includes(slot));
    return own.concat(all.filter(slot => !own.includes(slot)));
}

// Finished workouts are numbered by their place, so they move along.
function programSetWeekOrder(prog, wk, slots) {
    const was = programWeekSlots(prog, wk), per = was.length, order = Object.assign({}, prog.weekOrder);
    if (prog.done) prog.done = prog.done.map(d => (Math.floor(d.n / per) === wk ? { ...d, n: wk * per + slots.indexOf(was[d.n % per]) } : d));
    if (slots.join() === programSlots(prog).join()) delete order[wk];
    else order[wk] = slots;
    if (Object.keys(order).length) prog.weekOrder = order;
    else delete prog.weekOrder;
}

function programDoneRecord(prog, wk, slot) {
    const slots = programWeekSlots(prog, wk);
    return (prog.done || []).find(d => d.n === wk * slots.length + slots.indexOf(slot) && !d.skipped) || null;
}

function programWeekPlan(prog, wk, slot) { return (prog.weekPlans || {})[`${wk}-${slot}`] || null; }
// A day that isn't done in this week: 4 workouts one week, 3 the next.
function programIsOff(prog, wk, slot) { return !!(programWeekPlan(prog, wk, slot) || {}).off && !programDoneRecord(prog, wk, slot); }

// The one week a workout is in, when it was added for just that one, else null.
function programExtraWeek(prog, slot) {
    const on = programWeeks(prog).map((_, wk) => wk).filter(wk => !(programWeekPlan(prog, wk, slot) || {}).off);
    return on.length === 1 && programWeeks(prog).length > 1 ? on[0] : null;
}
// How many workouts a usual week has.
const programUsualCount = prog => programSlots(prog).filter(slot => programExtraWeek(prog, slot) == null).length || programSlots(prog).length;

// What a day holds every week: its own plan in this program, else its workout.
function programDayPlan(prog, slot) {
    return (prog.dayPlans && prog.dayPlans[slot]) || programPlans().find(p => p.id === prog.pattern[slot]) || null;
}

// Lifts with a goal that belong to this day. Swapping one in a week is for that week only.
// A goal never puts its lift in a workout, or keeps it there (Joseph, Dec 24).
function programDayGoals(prog, slot) {
    const plan = programDayPlan(prog, slot);
    const known = new Set(getExercises().map(e => e.id));
    return plan ? plan.exerciseIds.filter(id => known.has(id) && (prog.liftIds || []).includes(id)) : [];
}

// Without the ones that were deleted.
function programKnown(exerciseIds) {
    const known = new Set(getExercises().map(e => e.id));
    return exerciseIds.filter(id => known.has(id));
}

// The newest change up to a week: { wk, set } or null.
function programPick(prog, wk, slot, usual) {
    for (let w = usual ? wk - 1 : wk; w >= 0; w--) {
        const set = programWeekPlan(prog, w, slot);
        if (w !== wk && set && set.only) continue;
        const rec = programDoneRecord(prog, w, slot);
        // Changed just for that day: the weeks after start from `next` instead.
        const pick = !rec || !rec.exerciseIds ? (w !== wk && set && set.today ? { ...set, exerciseIds: programCarry(set.exerciseIds, set.today), name: undefined } : set)
            : w !== wk && rec.next ? { ...rec, exerciseIds: rec.next, name: undefined } : rec;
        if (pick) return { wk: w, set: pick };
    }
    return null;
}

// { exerciseIds, planId, targets? } for a day in a week, or null when there's nothing to
// do (it's off, or its workout was deleted). usual: leave out this week's own change.
function programDay(prog, wk, slot, usual) {
    if (!usual && programIsOff(prog, wk, slot)) return null;
    const pick = (programPick(prog, wk, slot, usual) || {}).set;
    const plan = programDayPlan(prog, slot);
    for (const from of [pick, plan]) {
        const exerciseIds = from ? programKnown(from.exerciseIds) : [];
        if (!exerciseIds.length) continue;
        const day = { exerciseIds, planId: (from === pick && pick.planId) || prog.pattern[slot] };
        if (from === pick && pick.targets) day.targets = pick.targets;
        if (from.style) day.style = from.style;
        if (!usual && from === pick && programWeekPlan(prog, wk, slot) === pick) {
            if (pick.today) day.today = pick.today;
            if (pick.turn) day.turn = pick.turn;
        }
        return day;
    }
    return null;
}

function programSameDay(a, b) { return !!a && !!b && a.planId === b.planId && a.exerciseIds.join() === b.exerciseIds.join(); }

// What a workout is for: its own flag, else the program's (PROGRAM_STYLES, undefined in one from scratch).
const programStyleId = (prog, day) => (day && day.style) || prog.style;
const programStyle = (prog, day) => PROGRAM_STYLES[programStyleId(prog, day)];

// An exercise's planned sets: the day's own, else its saved workout's. A program with a
// style has reps and RPEs of its own, so a saved workout's don't count in it.
// raw: also a rest time or superset on sets that aren't planned (planTargetRaw()).
function programPlannedSets(prog, slot, day, exerciseId, raw = false) {
    const get = raw ? planTargetRaw : planTargetFor;
    if (day.targets) return get(day, exerciseId);
    const saved = plan => { const t = plan && get(plan, exerciseId); return t && programStyle(prog, day) && targetHasRule(t) ? (raw && cleanedTarget({ ...t, auto: true })) || null : t; };
    const other = day.planId !== prog.pattern[slot] && programPlans().find(p => p.id === day.planId), own = prog.dayPlans && prog.dayPlans[slot];
    return (other && saved(other)) || (own ? get(own, exerciseId) : saved(programDayPlan(prog, slot)));
}

// Planned sets as text, to tell whether two are the same.
const programTargetSign = t => t ? JSON.stringify([t.unit || 'lb', t.sets.map(x => [x.weight ?? null, x.reps ?? null, !!x.warmup, x.rpe ?? null, x.repsMax ?? null, ...(x.amrap || x.drop ? [x.drop ? 'drop' : '+'] : [])]), ...(t.byWeek ? [1] : []), ...(t.add || t.rest || t.with ? [t.add || 0, t.rest || 0, t.with || ''] : [])]) : '';

// Same exercises, and the same sets planned for them.
function programSamePlan(prog, slot, a, b) {
    const sets = day => day.exerciseIds.map(id => programTargetSign(programPlannedSets(prog, slot, day, id, true))).join('|');
    return programSameDay(a, b) && programStyleId(prog, a) === programStyleId(prog, b) && sets(a) === sets(b);
}

// Whether what a week was changed to comes down to what it would have anyway, so it goes back
// to being the same (Joseph, Dec 24). What counts is what you see: numbers typed back to the
// grey ones are the same, and so are sets without a weight where the usual ones have one.
// only: just that week, else the weeks after it follow and have to match too.
function programSameAsUsual(prog, wk, slot, day, only) {
    const usual = programDay(prog, wk, slot, true);
    if (!programSameDay(day, usual) || programStyleId(prog, day) !== programStyleId(prog, usual)) return false;
    if (programSamePlan(prog, slot, day, usual)) return true;
    const weeks = programWeeks(prog), upTo = only ? wk + 1 : weeks.length;
    const seen = (w, x, id) => {
        const t = programExTarget(prog, { ...weeks[w], wk: w }, x, id, programPlannedSets(prog, slot, x, id)), raw = programPlannedSets(prog, slot, x, id, true) || {};
        return { ...(t || { unit: 'lb', sets: [] }), byWeek: undefined, add: raw.add, rest: raw.rest, with: raw.with };
    };
    return day.exerciseIds.every(id => {
        for (let w = wk; w < upTo; w++) {
            const a = seen(w, day, id), b = seen(w, usual, id), bare = t => ({ ...t, sets: t.sets.map(x => ({ ...x, weight: null })) });
            const light = a.unit !== 'pct' && b.unit !== 'pct' && a.sets.every(x => x.weight == null);
            if (programTargetSign(a) !== programTargetSign(light ? bare(b) : b)) return false;
        }
        return true;
    });
}
// Weeks of a workout that match the usual one again stop being weeks of their own.
function programTidyWeeks(d, slot) {
    programWeeks(d).forEach((_, wk) => {
        const set = programWeekPlan(d, wk, slot), day = set && !set.off && !set.turn && !set.name && !set.today && !programDoneRecord(d, wk, slot) && programDay(d, wk, slot);
        if (!day || !programSameAsUsual(d, wk, slot, day, !!set.only)) return;
        d.weekPlans = { ...d.weekPlans };
        delete d.weekPlans[`${wk}-${slot}`];
    });
}

// The latest earlier week that was done with this same list, or null.
function programLastSame(prog, wk, slot, day) {
    for (let w = wk - 1; w >= 0; w--) {
        const rec = programDoneRecord(prog, w, slot);
        if (rec && programSameDay(programDay(prog, w, slot), day)) return { wk: w, rec, last: w === wk - 1 };
    }
    return null;
}

// Saves a day's change for a week, or clears it when it's what would come up anyway.
// day.name: only when it was typed.
function programSetWeekPlan(prog, wk, slot, day, only) {
    const plans = Object.assign({}, prog.weekPlans);
    delete plans[`${wk}-${slot}`];
    prog.weekPlans = plans; // names below are worked out without the old change
    const name = day.name && day.name !== programWeekName(prog, wk, slot, day) ? day.name : null;
    if (name || day.turn || !programSameAsUsual(prog, wk, slot, day, only)) {
        const set = { exerciseIds: day.exerciseIds.slice() };
        if (name) set.name = name;
        if (day.planId !== prog.pattern[slot]) set.planId = day.planId;
        if (day.targets) set.targets = day.targets;
        if (day.style && day.style !== prog.style) set.style = day.style;
        const today = (day.today || []).filter(x => set.exerciseIds.includes(x.id));
        if (today.length) set.today = today;
        if (only) set.only = true;
        if (day.turn) set.turn = day.turn;
        plans[`${wk}-${slot}`] = set;
    }
    if (!Object.keys(plans).length) delete prog.weekPlans;
}

function programExName(id) { return (getExercises().find(e => e.id === id) || {}).name || '(removed)'; }
function programExNames(ids, max) {
    return ids.slice(0, max).map(programExName).join(', ') + (ids.length > max ? `, ${ids.length - max} more` : '');
}

// Under a remove during a program workout (app.js): what happens next week.
function programRemoveNote(session) {
    const prog = findProgram(session.program.id);
    const s = prog && programSessions(prog)[session.program.n];
    const set = s && programWeekPlan(prog, s.wk, s.slot);
    if (!s || s.wk === programWeeks(prog).length - 1 || (set && set.only)) return "It's only removed from today's workout.";
    return `Next week's ${programDayName(prog, s.slot, s.wk + 1)} starts without it too. Your saved workout stays the same.`;
}

function programEndDate(sched) { return sched.reduce((m, s) => (s.date > m ? s.date : m), ''); }

// ---- strength goals ----
// A goal is a weight for a number of reps: { weight, reps }. A lift can have several
// (405 for 1 and 315 for 5): the first is in goals and goalReps, the others in moreGoals.
// Programs from before reps could be set have only the weight, for a single.
const PROGRAM_MAX_GOALS = 5;
function programGoals(prog, id) {
    const weight = Number((prog.goals || {})[id]);
    return weight > 0 ? [{ weight, reps: Number((prog.goalReps || {})[id]) || 1 }, ...((prog.moreGoals || {})[id] || []).map(g => ({ ...g }))] : [];
}
function programGoalReps(n) { return Math.max(1, Math.min(20, Math.round(Number(n)) || 1)); }
// The weight someone with this max can do for these reps (estimateOneRepMax the other way).
function programRepWeight(max, reps) { return max / estimateOneRepMax(1, reps); }
function programGoalMax(goal) { return Math.round(estimateOneRepMax(goal.weight, goal.reps)); }
// The goal to start from: about 8% more than now.
function programNewGoal(max, reps = 5) { return { weight: roundToPlate(programRepWeight(max * 1.08, reps)), reps }; }
function programGoalText(goal) { return `${goal.weight} lb \u00d7 ${goal.reps}`; }
// The next one for a lift that has some: for reps it has no goal for yet.
function programAnotherGoal(max, goals) {
    return programNewGoal(max, [5, 1, 3, 8, 10, 12].find(reps => !goals.some(g => g.reps === reps)));
}
// Puts a lift's goals ([] = none) on a draft or program that has all three fields.
function programPutGoals(prog, id, [first, ...more]) {
    [prog.goals, prog.goalReps, prog.moreGoals].forEach(x => { delete x[id]; });
    if (!first) return;
    prog.goals[id] = first.weight;
    prog.goalReps[id] = first.reps;
    if (more.length) prog.moreGoals[id] = more;
}
// Saves { [id]: goals } on a program: fewest reps first, the same one only once.
function programSetGoals(prog, byId) {
    Object.assign(prog, { goals: {}, goalReps: {}, moreGoals: {} });
    Object.entries(byId).forEach(([id, goals]) => {
        const once = goals.filter((g, k) => goals.findIndex(x => x.weight === g.weight && x.reps === g.reps) === k);
        programPutGoals(prog, id, once.sort((a, b) => a.reps - b.reps || b.weight - a.weight));
    });
    ['goalReps', 'moreGoals'].forEach(key => { if (!Object.keys(prog[key]).length) delete prog[key]; });
}

function programBase(prog, exerciseId) {
    return (prog.baseline && prog.baseline[exerciseId]) || exerciseOneRm(exerciseId);
}

// ---- planned sets by week type ----
// Key lifts get the week type's sets as % of their baseline max; a Test week
// gets a warmup ladder to a heavy single at that max, and a retest (goals
// given) one more single at the goal, so it can beat the old max. A goal for more reps is
// one set of that many: after the singles, or with warmups of its own. Other exercises
// keep the plan's own planned sets; an Off week halves them.
function programWeekTarget(type, i, isLift, base, planTarget, goals = []) {
    if (isLift && base) {
        if (type === 'test') {
            // Never less than what the max says is there already.
            const top = g => Math.max(roundToPlate(g.weight), roundToPlate(programRepWeight(base, g.reps)));
            const byReps = [...new Set(goals.map(g => g.reps))].sort((a, b) => a - b).map(reps => ({ reps, weight: Math.max(...goals.filter(g => g.reps === reps).map(g => g.weight)) }));
            const single = byReps.find(g => g.reps === 1), forReps = byReps.filter(g => g.reps > 1).map(g => ({ weight: top(g), reps: g.reps }));
            if (forReps.length && !single) {
                return { unit: 'lb', sets: [[50, 5], [70, 3], [85, 1]].map(([p, r]) => ({ weight: roundToPlate(forReps[0].weight * p / 100), reps: r, warmup: true })).concat(forReps) };
            }
            const sets = [[45, 5, true], [60, 3, true], [75, 2, true], [85, 1, true], [93, 1], [100, 1]]
                .map(([p, r, w]) => Object.assign({ weight: roundToPlate(base * p / 100), reps: r }, w ? { warmup: true } : {}));
            if (single && roundToPlate(single.weight) > sets[sets.length - 1].weight) sets.push({ weight: roundToPlate(single.weight), reps: 1 });
            return { unit: 'lb', sets: sets.concat(forReps) };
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
        const work = planTarget.sets.filter(s => !s.warmup && !s.drop);
        const keep = Math.max(1, Math.ceil(work.length / 2));
        return Object.assign({}, planTarget, planTarget.add ? { light: true } : {}, { sets: work.slice(0, keep).map(({ amrap, ...s }) => (s.rpe > 2 ? { ...s, rpe: 2 } : s)) });
    }
    return planTarget;
}

// The grey numbers the set planner suggests in a week, as [% of max, reps, RPE]
// (suggestedRpeSets in app.js): easy in a Deload, up to a heavy single in a Test
// week, else what that week asks of a goal lift.
function programSuggestSets(w) {
    if (w.type === 'test') return { warm: [60, 3], work: [[80, 2, 3], [90, 1, 4], [100, 1, 5]] };
    const sc = PROGRAM_SCHEMES[w.type];
    return { warm: [w.type === 'off' ? 40 : 50, 5], work: [[sc.pcts[Math.min(w.i, sc.pcts.length - 1)], sc.reps, w.type === 'off' ? 2 : 4]] };
}

// Called by app.js sessionTargetFor() during a program workout.
function programSessionTarget(ctx, exerciseId, planTarget) {
    const prog = findProgram(ctx.id);
    if (!prog) return planTarget;
    const s = programSessions(prog)[ctx.n];
    if (!s) return planTarget;
    const day = programDay(prog, s.wk, s.slot);
    // Nothing planned here: last time's sets, when that's what was asked about.
    if (day) planTarget = programPlannedSets(prog, s.slot, day, exerciseId) || (planTarget && planTarget.fromLast ? planTarget : null);
    return programExTarget(prog, s, day, exerciseId, planTarget);
}

// Its rest time and superset there.
function programSessionTools(ctx, exerciseId) {
    const prog = findProgram(ctx.id), s = prog && programSessions(prog)[ctx.n], day = s && programDay(prog, s.wk, s.slot);
    return day ? programPlannedSets(prog, s.slot, day, exerciseId, true) : null;
}

// The days this program's deload workouts were done.
function programDeloadDates(ctx) {
    const prog = ctx.pattern ? ctx : findProgram(ctx.id);
    if (!prog) return [];
    const sessions = programSessions(prog);
    return (prog.done || []).filter(d => !d.skipped && sessions[d.n] && sessions[d.n].type === 'off').map(d => d.date);
}

// An exercise's sets in a week. In a program with a style, what isn't typed in it (reps and
// an RPE) comes from the style, not from last time or a saved workout's weights.
// s.every: as it says for every week, with the RPE as "3-4".
function programExTarget(prog, s, day, exerciseId, planTarget) {
    const style = programStyle(prog, day), ex = getExercises().find(e => e.id === exerciseId);
    const goal = (prog.liftIds || []).includes(exerciseId) && programBase(prog, exerciseId), typed = targetHasRule(planTarget);
    if (!style || goal || (typed && !planTarget.byWeek) || !ex || ex.category === getCardioCategory()) return s.every ? planTarget : programDayTarget(prog, s, exerciseId, planTarget);
    const big = (day ? day.exerciseIds : []).filter(id => !PROGRAM_SMALL_LIFT.test(programExName(id)));
    const { reps: [reps, repsMax], rpe: rpes } = style[big.slice(0, 2).includes(exerciseId) ? 'main' : 'rest'];
    const easy = s.type === 'off' || s.type === 'test', k = programWeeks(prog)[s.wk || 0].k;
    const rpe = s.every ? 4 : s.type === 'off' ? 2 : s.type === 'test' ? 3 : s.type === 'peak' ? 4 : rpes[Math.min(k, rpes.length - 1)];
    const rpeText = s.every ? { rpeText: `${rpes[0]}-${rpes[rpes.length - 1]}` } : {};
    if (typed) { // its own reps, with the RPE left to the week
        const own = { ...planTarget, ...rpeText, sets: planTarget.sets.map(x => (x.warmup || x.drop ? x : { ...x, rpe })) };
        return s.every ? own : programDayTarget(prog, s, exerciseId, own);
    }
    const target = { unit: 'lb', ...rpeText, sets: [{ weight: null, reps: style.warm, warmup: true }] };
    for (let n = 0; n < (easy && !s.every ? 2 : 3); n++) target.sets.push({ weight: null, reps, repsMax, rpe });
    return target;
}

// A workout under Workouts, with nothing typed for this exercise: the running program's reps
// and RPE count there too (Joseph, Dec 24: "default rep ranges based on program selected but
// you can manually edit still"). now: as this week does them, for a workout being done.
function programDefaultTarget(plan, exerciseId, now = false) {
    const prog = activeProgram(), next = prog && programNext(programSchedule(prog));
    if (!next || !plan) return null;
    const slot = programSlots(prog).find(x => prog.pattern[x] === plan.id), day = slot == null ? null : programDay(prog, next.wk, slot);
    const style = programStyleId(prog, day), s = now ? { ...programWeeks(prog)[next.wk], wk: next.wk } : { every: true, wk: 0 };
    return PROGRAM_STYLES[style] ? programExTarget({ ...prog, style, liftIds: [] }, s, { exerciseIds: plan.exerciseIds }, exerciseId, null) : null;
}

function programDayTarget(prog, s, exerciseId, planTarget) {
    const isLift = (prog.liftIds || []).includes(exerciseId);
    // Typed for this very Deload week: done as typed, not halved.
    if (!isLift && planTarget && planTarget.week === s.wk) return planTarget;
    const goals = s.type === 'test' && s.wk > 0 ? programGoals(prog, exerciseId) : [];
    return programWeekTarget(s.type, s.i, isLift, isLift ? programBase(prog, exerciseId) : null, planTarget, goals);
}

function programStartSession(n) {
    const prog = activeProgram();
    if (!prog) return;
    const s = programSessions(prog)[n];
    if (!s) return;
    const day = programDay(prog, s.wk, s.slot);
    if (!day) { showToast('That workout was deleted. Skip it to move on.'); return; }
    if (prog.pins && prog.pins[n] && prog.pins[n] !== todayStr()) { delete prog.pins[n]; saveProgram(prog); }
    startSessionFromPlan(day.planId, { id: prog.id, n }, { name: programDayName(prog, s.slot, s.wk), exerciseIds: day.exerciseIds, today: day.today });
}

// Only offered when the workout's plan was deleted: a running program can't be
// edited, so without this it could never move on or finish.
function programSkipSession(n) {
    const prog = activeProgram();
    if (!prog || (prog.done || []).some(d => d.n === n)) return;
    prog.done = (prog.done || []).concat({ n, date: todayStr(), skipped: true });
    programSaveProgress(prog);
}

// Saves after a workout is done or skipped; the last one finishes the program.
function programSaveProgress(prog) {
    const finished = prog.done.length >= programSessions(prog).length;
    if (finished) {
        prog.status = 'finished';
        prog.finishedAt = todayStr();
    }
    saveProgram(prog);
    // The splash first, then the story from its second card (the first one
    // says "Program complete" again; it's still there going back).
    if (finished) setTimeout(() => openProgramSplash(prog, () => openProgramStory(prog.id, 1)), 400);
    return finished;
}

// Called by app.js finishSession() for a program workout. True when that was
// the program's last one.
function programSessionFinished(session) {
    const prog = findProgram(session.program.id);
    if (!prog) return false;
    const n = session.program.n;
    const sessions = programSessions(prog);
    const s = sessions[n];
    const summary = computeWorkoutSummary(session);
    prog.done = (prog.done || []).filter(d => d.n !== n);
    const record = { n, date: session.date || todayStr(), sets: summary.setCount, prs: summary.prs.length };
    // Changed during the workout: next week starts from what was done, except
    // for what was swapped just for today.
    const outside = !!session.program.outside, asked = s && programDay(prog, s.wk, s.slot);
    const did = { exerciseIds: session.exerciseIds.slice(), planId: outside && asked ? asked.planId : session.planId };
    if (outside && session.logIds && session.logIds.length) record.logId = Math.min(...session.logIds);
    if (s && !programSameDay(did, asked)) {
            const next = outside && asked ? asked.exerciseIds.slice() : programCarry(did.exerciseIds, session.today);
        record.exerciseIds = did.exerciseIds;
        if (next.join() !== did.exerciseIds.join()) record.next = next;
        if (did.planId !== s.planId) record.planId = did.planId;
        if (asked && asked.targets) record.targets = asked.targets;
        if (asked && asked.style) record.style = asked.style;
        const name = asked && programAutoName(programDayName(prog, s.slot, s.wk), asked.exerciseIds, did.exerciseIds);
        if (name && name !== programWeekName(prog, s.wk, s.slot, did)) record.name = name;
    }
    prog.done.push(record);
    if (prog.pins) delete prog.pins[n];
    // Test day: read each key lift's best estimated max from this workout. A
    // lift tested more than once in the same test keeps the better one.
    if (s && s.type === 'test') {
        const logs = sessionLogs(session).filter(l => countsTowardStats(l) && l.weight != null && l.reps > 0);
        // Test weeks in a row are one test.
        const types = programWeeks(prog).map(w => w.type);
        let from = s.wk;
        while (from > 0 && types[from - 1] === 'test') from--;
        const firstTest = from === 0;
        const sameTest = prog.done.filter(d => d !== record && d.tests && sessions[d.n] && sessions[d.n].wk >= from && sessions[d.n].wk <= s.wk);
        record.tests = {};
        (prog.liftIds || []).forEach(id => {
            const sets = logs.filter(l => l.exerciseId === id);
            if (!sets.length) return;
            const today = Math.round(Math.max(...sets.map(l => setOneRepMax(l))));
            record.tests[id] = today;
            const best = Math.max(today, ...sameTest.map(d => d.tests[id] || 0));
            if (firstTest) { prog.baseline = prog.baseline || {}; prog.baseline[id] = best; }
            else { prog.final = prog.final || {}; prog.final[id] = best; }
        });
    }
    return programSaveProgress(prog);
}

// ---- just for one day ----
// `today` on the running workout, or on a week's change: [{ id, was }], exercises that
// are there that day only, and what the weeks after have instead (null: nothing).
// What the weeks after start from.
function programCarry(exerciseIds, today) {
    const was = new Map((today || []).map(x => [x.id, x.was]));
    return [...new Set(exerciseIds.map(id => (was.has(id) ? was.get(id) : id)).filter(Boolean))];
}

// The list after swapping one: still for that day only when the one before was, or when
// that has a goal (the weeks after still work toward it).
function programTodayAfterSwap(today, was, now, goals) {
    const rest = (today || []).filter(x => x.id !== was && x.was !== now), old = (today || []).find(x => x.id === was);
    const back = old ? old.was : goals.includes(was) ? was : undefined;
    return back === undefined || back === now ? rest : rest.concat({ id: now, was: back });
}

function programSessionGoals(session) {
    const prog = findProgram(session.program.id), s = prog && programSessions(prog)[session.program.n];
    return s ? programDayGoals(prog, s.slot) : [];
}
function programSwapIsToday(session, was) { return programSessionGoals(session).includes(was); }
function programSwapToday(session, was, now) {
    const today = programTodayAfterSwap(session.today, was, now, programSessionGoals(session));
    if (today.length) session.today = today; else delete session.today;
}

// It was in this week's workout before anything was changed.
function programHasUsually(session, id) {
    const prog = findProgram(session.program.id), s = prog && programSessions(prog)[session.program.n];
    return !!s && [programDay(prog, s.wk, s.slot, true), programDay(prog, s.wk, s.slot)].some(d => !!d && d.exerciseIds.includes(id));
}

// Whether a new exercise in the running workout is there next week too.
function programCarriesOn(session, id) {
    const prog = findProgram(session.program.id), s = prog && programSessions(prog)[session.program.n];
    const set = s && programWeekPlan(prog, s.wk, s.slot);
    return !!s && s.wk < programWeeks(prog).length - 1 && !(set && set.only) && !(session.today || []).some(x => x.id === id);
}

// ---- workouts that weren't started from the program ----
// The open day of this week a workout could count for: the one that starts from
// the same saved workout (sure), else the one it shares most exercises with.
function programMatchSession(session) {
    const prog = activeProgram();
    if (!prog || session.program || prog.startDate > session.date) return null;
    const sched = programSchedule(prog), next = programNext(sched);
    if (!next) return null;
    const did = new Set(sessionLogs(session).map(l => l.exerciseId));
    if (!did.size) return null;
    const open = sched.filter(s => !s.status && s.wk === next.wk).map(s => ({ s, day: programDay(prog, s.wk, s.slot) })).filter(x => x.day)
        .map(x => ({ ...x, share: x.day.exerciseIds.filter(id => did.has(id)).length / x.day.exerciseIds.length }));
    const same = session.planId && open.find(x => x.day.planId === session.planId && x.share > 0);
    const near = open.filter(x => x.share >= 0.5).sort((a, b) => b.share - a.share)[0];
    const hit = same || near;
    // Not by itself when it's the last one: that ends the program.
    return hit ? { prog, s: hit.s, sure: !!same && sched.filter(s => !s.status).length > 1 } : null;
}

// A saved workout that's also this week's day counts by itself.
function programCountSaved(session) {
    const match = programMatchSession(session);
    if (match && match.sure) programCountOutside(session, match);
}

function programCountOutside(session, { prog, s }) {
    const ids = [...new Set(sessionLogs(session).map(l => l.exerciseId))];
    programSessionFinished({ ...session, exerciseIds: ids, program: { id: prog.id, n: s.n, outside: true } });
}

// The finished workout's place in the running program: { program, day, counted },
// or null when it has none.
function programCountedRecord(session) {
    const prog = activeProgram();
    if (!prog) return null;
    if (session.program) return session.program.id === prog.id ? (prog.done || []).find(d => d.n === session.program.n && !d.skipped) || null : null;
    const ids = new Set(session.logIds || []);
    return (prog.done || []).find(d => d.logId && ids.has(d.logId)) || null;
}

function programSessionCount(session) {
    const prog = activeProgram(), rec = programCountedRecord(session);
    const match = rec ? { prog, s: programSessions(prog)[rec.n] }
        : session.program ? { prog, s: prog && prog.id === session.program.id ? programSessions(prog)[session.program.n] : null } : programMatchSession(session);
    if (!match || !match.s) return null;
    return { program: match.prog.name, day: `Week ${match.s.wk + 1}, ${programDayName(match.prog, match.s.slot, match.s.wk)}`, counted: !!rec };
}

// The check on the summary: count it, or don't after all.
function programToggleCounted(session) {
    const rec = programCountedRecord(session);
    if (rec) programUncount(rec.n);
    else if (session.program) programSessionFinished(session);
    else {
        const match = programMatchSession(session);
        if (match) programCountOutside(session, match);
    }
    renderProgramUpNext();
}

// A counted workout is open again. The sets stay in the log. A starting max it
// measured is kept, since nothing else says what it was before.
function programUncount(n) {
    const prog = activeProgram(), rec = prog && (prog.done || []).find(d => d.n === n);
    if (!rec) return;
    prog.done = prog.done.filter(d => d !== rec);
    Object.keys(rec.tests || {}).forEach(id => {
        if (!prog.final || prog.final[id] !== rec.tests[id]) return;
        const rest = prog.done.filter(d => d.tests && d.tests[id] && d.n > 0 && programSessions(prog)[d.n].wk > 0).map(d => d.tests[id]);
        if (rest.length) prog.final[id] = Math.max(...rest); else delete prog.final[id];
    });
    saveProgram(prog);
}

// ---- saved workouts a program is built on ----
const programUsesWorkout = (prog, planId) => programSlots(prog).some(slot => prog.pattern[slot] === planId && !(prog.dayPlans && prog.dayPlans[slot]));

// The running program that would change along with this saved workout, or null.
function programUsingWorkout(plan) {
    const prog = activeProgram();
    return prog && programUsesWorkout(prog, plan.id) ? prog : null;
}

// Before a saved workout is changed or deleted: programs built on it (or just one)
// keep it as it is now, as a day of their own. Returns how to take that back.
function programKeepWorkout(plan, onlyId = null) {
    const before = new Map(), copy = p => {
        const sets = Object.entries(plan.targets || {}).filter(([, t]) => !(PROGRAM_STYLES[p.style] && targetHasRule(t))); // see programPlannedSets()
        return JSON.stringify(sets.length ? { exerciseIds: plan.exerciseIds, targets: Object.fromEntries(sets) } : { exerciseIds: plan.exerciseIds });
    };
    savePrograms(getPrograms().map(p => {
        if ((onlyId && p.id !== onlyId) || !programUsesWorkout(p, plan.id)) return p;
        const next = { ...p, dayPlans: p.dayPlans ? p.dayPlans.slice() : PROGRAM_DOW.map(() => null), dayNames: p.dayNames ? p.dayNames.slice() : PROGRAM_DOW.map(() => null) };
        programSlots(p).filter(slot => p.pattern[slot] === plan.id && !next.dayPlans[slot]).forEach(slot => {
            next.dayPlans[slot] = JSON.parse(copy(p));
            if (!next.dayNames[slot]) next.dayNames[slot] = plan.name;
        });
        before.set(p.id, { was: [p.dayPlans, p.dayNames], now: JSON.stringify([next.dayPlans, next.dayNames]) });
        return next;
    }));
    return () => savePrograms(getPrograms().map(p => {
        const x = before.get(p.id);
        if (!x || JSON.stringify([p.dayPlans, p.dayNames]) !== x.now) return p; // changed since
        const back = { ...p };
        ['dayPlans', 'dayNames'].forEach((key, i) => { if (x.was[i]) back[key] = x.was[i]; else delete back[key]; });
        return back;
    }));
}

// ---- views ----
let programView = 'home'; // 'home' | 'new' | 'why' | 'builder' | 'past'
let programDraft = null;
let programEditWeek = null; // builder: the week open under the strip, null = none
let programEditAlso = []; // the other weeks tapped with it: a change goes to all of them
let programMoreTypes = null; // builder: Build / Push / Peak shown (null: when the week is one)
const programGoalPlots = new Set(); // builder: the lifts whose plot is on
let programLiftsOpen = false; // builder: the lifts to set a strength goal for
let programRemoving = false; // builder: the days show an X each
let programDraftStart = ''; // the draft as opened, to tell if leaving loses anything
let programOpenWeek = null; // running program: the week being looked at, null = this one
let programOpenDayKey = null; // its open workout, "wk,slot"; '' = none, null = the next to do
let programSetAll = null; // "Reps / RPE" for a whole workout: { key, sets, reps, repsMax, rpe } as typed
let programSetsEdit = null; // the exercise whose sets are open in its workout, see programToggleSets()
let programRedrawTimer = null;
let programNaming = null; // the name being typed: a workout's key as in programCard(), or "key,exercise id"
let programAddOpen = false; // builder: the plans to add as a workout, or 'ready' for the ready-made ones
let programShowLibrary = false; // true: all programs, not the running one

function renderProgramViews() {
    renderProgramUpNext();
    const pane = document.getElementById('program-pane');
    // Not while adding exercises (a sync would wipe the search), typing or dragging a row.
    // A tap that's still down would miss a button drawn again under it.
    if (pane && pane.querySelector(':active') && !dragRowBusy) { clearTimeout(programRedrawTimer); programRedrawTimer = setTimeout(renderProgramViews, 60); return; }
    const typing = pane && pane.contains(document.activeElement) && document.activeElement.matches(PROGRAM_TYPING);
    if (pane && !pane.classList.contains('hidden') && !programPicking && !typing && !dragRowBusy) renderProgramPane();
    // The Workouts list has the same cards.
    const list = document.getElementById('plan-list');
    if (list.querySelector(':active') && !dragRowBusy) { clearTimeout(programRedrawTimer); programRedrawTimer = setTimeout(renderProgramViews, 60); return; }
    if (!document.getElementById('log-plan-picker').classList.contains('hidden')) renderPlanList();
}

// The Up next card (Log tab top). "Do X instead"
// offers the other open workouts of the same program week.
let programSwapOpen = false;
function programUpNextCardHtml(prog, next, sched) {
    const sc = PROGRAM_SCHEMES[next.type];
    const day = programDay(prog, next.wk, next.slot);
    const hasGoal = !!day && day.exerciseIds.some(id => (prog.liftIds || []).includes(id));
    const pct = sc && hasGoal ? ` - ${sc.pcts[Math.min(next.i, sc.pcts.length - 1)]}% of max` : '';
    const name = programDayName(prog, next.slot, next.wk);
    const seen = new Set([name]);
    const swaps = sched.filter(o => !o.status && o.wk === next.wk && o.n !== next.n && programDay(prog, o.wk, o.slot))
        .map(o => ({ n: o.n, name: programDayName(prog, o.slot, o.wk) }))
        .filter(o => (seen.has(o.name) ? false : seen.add(o.name)));
    // A deload or a test isn't the same as last time, even with the same exercises.
    const special = next.type === 'off' ? 'An easy week, fewer sets' : next.type === 'test' && hasGoal ? (next.wk > 0 ? 'Try for your strength goal' : 'Find your starting max') : '';
    const same = !special && day && programLastSame(prog, next.wk, next.slot, day);
    const from = !day ? 'You deleted this one, so skip it or pick new exercises'
        : (special ? special : same ? (same.last ? `Same as last time, ${escapeHtml(progMonthDay(same.rec.date))}` : `Same as week ${same.wk + 1}`)
            : "Whenever you're ready") + pct;
    return `<div class="prog-card"><div class="prog-card-kicker">Up next - ${escapeHtml(prog.name)} - week ${next.wk + 1} <span style="color:${programTypeInk(next.type)}">${PROGRAM_TYPES[next.type].name}</span></div>`
        + `<div class="prog-card-row"><div><div class="prog-card-title">${escapeHtml(name)}</div>`
        + `<div class="prog-muted prog-small">${from}</div></div>`
        + (day ? `<button type="button" class="primary-btn small-btn" data-prog-start="${next.n}">Start</button>` : `<button type="button" class="primary-btn small-btn" data-prog-skip="${next.n}">Skip</button>`) + `</div>`
        + (day ? `<div class="prog-card-exercises">${escapeHtml(programExNames(day.exerciseIds, 6))}</div>` : '')
        + `<div class="prog-card-links"><button type="button" class="link-btn" data-prog-day="${next.wk},${next.slot}">Change exercises</button>`
        + (swaps.length && !programSwapOpen ? `<button type="button" class="link-btn" data-prog-swap>Do ${swaps.length === 1 ? escapeHtml(swaps[0].name) : 'another day'} instead</button>` : '') + `</div>`
        + (swaps.length && programSwapOpen
            ? `<div class="button-group prog-pills prog-swap"><span class="prog-muted prog-small">Instead:</span>${swaps.map(o => `<button type="button" class="bg-option" data-prog-start="${o.n}">${escapeHtml(o.name)}</button>`).join('')}</div>` : '')
        + `</div>`;
}

function renderProgramUpNext() {
    const box = document.getElementById('program-up-next');
    if (!box) return;
    if (activeSession) { box.innerHTML = sessionContinueCardHtml(); return; }
    const prog = activeProgram();
    if (!prog) { box.innerHTML = ''; return; }
    const next = programNext(programSchedule(prog));
    if (!next) { box.innerHTML = ''; return; }
    box.innerHTML = programLateHtml(prog) + programUpNextCardHtml(prog, next, programSchedule(prog));
}

function renderProgramPane() {
    const pane = document.getElementById('program-pane');
    pane.classList.remove('picking');
    programPicking = false;
    // The running program being edited was deleted on another device.
    if (programDraft && programDraft.from && !findProgram(programDraft.editId)) {
        programDraft = null;
        programView = 'home';
    }
    if (programView === 'builder' && programDraft) {
        pane.innerHTML = programBuilderHtml();
        document.querySelectorAll('[data-prog-goalplot]').forEach(programWireGoalPlot);
    }
    else if (programView === 'why') pane.innerHTML = programWhyHtml();
    else if (programView === 'new') pane.innerHTML = programNewHtml();
    else if (programView === 'past' && findProgram(programPastId)) {
        pane.innerHTML = programPastHtml(findProgram(programPastId));
        const chart = document.getElementById('prog-past-chart');
        if (chart) wireTrendChart(chart, { noPanel: true });
    }
    else {
        programView = 'home';
        const prog = activeProgram();
        pane.innerHTML = prog && !programShowLibrary ? programOverviewHtml(prog) : programHomeHtml();
    }
    programWireSets(pane);
}

// The Programs page: the running one, saved ones, + New Program, finished ones.
function programHomeHtml() {
    const active = activeProgram();
    // None yet: the starting points right away.
    if (!active && !getPrograms().some(p => p.status === 'saved' || p.status === 'finished')) {
        return `<p class="prog-muted prog-first">A program plans your workouts for the next few weeks.</p>` + programTemplatesHtml();
    }
    let html = active ? programRunningCardHtml(active) : '';
    const saved = getPrograms().filter(p => p.status === 'saved').sort((a, b) => a.name.localeCompare(b.name));
    const past = getPrograms().filter(p => programIsPast(p)).sort((a, b) => programLastDay(b).localeCompare(programLastDay(a)));
    if (!(programDeleting === 'past' ? past : saved).length) programDeleting = null;
    const head = (title, list) => `<div class="prog-sec prog-sec-row"><span>${title}</span><button type="button" class="link-btn" data-prog-deleting="${list}">${programDeleting === list ? 'Done' : 'Remove'}</button></div>`;
    if (saved.length) html += `${head('Your programs', 'saved')}<div class="log-list">` + saved.map(programSavedRowHtml).join('') + `</div>`;
    html += `<div class="button-group prog-pills prog-new-row"><button type="button" class="bg-option add-chip" data-prog-new>+ New Program</button></div>`;
    if (past.length) {
        html += `${head('Completed', 'past')}<div class="log-list">` + past.map(p => {
            const st = programStats(p);
            const sub = `${progMonthDay(p.startDate)} - ${progMonthDay(programLastDay(p))}${p.status === 'ended' ? ' - ended early' : st.best && st.best.after > st.best.before ? ` - ${escapeHtml(st.best.name)} +${st.best.after - st.best.before} lb` : ''}`;
            if (programDeleting === 'past') return programDeleteRowHtml(p, sub);
            return `<button type="button" class="log-list-row prog-past" data-prog-past="${p.id}"><span>${escapeHtml(p.name)}<span class="log-today-sub">${sub}</span></span>${ICON_CHEVRON}</button>`;
        }).join('') + `</div>`;
    }
    return html;
}

// ---- completed programs ----
let programPastId = null;   // the completed program that's open
let programPastLift = null; // the exercise in its plot

// Finished, or ended early with something done.
function programIsPast(p) { return p.status === 'finished' || (p.status === 'ended' && (p.done || []).some(d => !d.skipped)); }

// A running program as it's kept once ended. With nothing done and no saved copy
// left it would be gone for good, so it goes back to being a saved one.
function programEnded(p) {
    const keep = (p.done || []).some(d => !d.skipped) || getPrograms().some(q => q.status === 'saved' && q.id === p.sourceId);
    if (keep) return { ...p, status: 'ended' };
    const { startDate, baseline, done, pins, sourceId, extended, ...saved } = p;
    return { ...saved, status: 'saved' };
}
function programLastDay(p) { return p.finishedAt || (p.done || []).filter(d => !d.skipped).reduce((m, d) => (d.date > m ? d.date : m), p.startDate); }

// Its exercises with something to plot, goal lifts first, then the most done:
// [{ id, name, points }].
function programPastLifts(prog) {
    const from = prog.startDate, to = programLastDay(prog), ids = new Set(prog.liftIds || []);
    programWeeks(prog).forEach((_, wk) => programSlots(prog).forEach(slot => {
        const day = programDay(prog, wk, slot);
        if (day) day.exerciseIds.forEach(id => ids.add(id));
    }));
    const goal = id => (prog.liftIds || []).includes(id);
    return getExercises().filter(e => ids.has(e.id) && e.category !== getCardioCategory())
        .map(e => ({ id: e.id, name: e.name, points: computeExerciseTrendPoints(e.id, 'e1rm').filter(x => x.date >= from && x.date <= to) }))
        .filter(x => x.points.length > 1)
        .sort((a, b) => goal(b.id) - goal(a.id) || b.points.length - a.points.length);
}

// "Goal 225 lb x 5, reached" under a lift's tested max.
function programGoalEnd(prog, lift) {
    return programGoals(prog, lift.id).map(goal => `<small class="prog-muted">Goal ${programGoalText(goal)}${lift.after >= programGoalMax(goal) ? ', reached' : ''}</small>`).join('');
}

function programPastHtml(prog) {
    const st = programStats(prog), lifts = programPastLifts(prog), lift = lifts.find(x => x.id === programPastLift) || lifts[0];
    const stat = (value, label) => `<div class="cal-stat"><span class="cal-stat-value">${value}</span><span class="cal-stat-label">${label}</span></div>`;
    let html = `<div class="step-nav-row"><button type="button" class="back-btn" data-prog-home>&larr; Programs</button></div><h2 class="prog-name">${escapeHtml(prog.name)}</h2>`
        + `<div class="prog-muted">${progMonthDay(prog.startDate)} - ${progMonthDay(programLastDay(prog))}${prog.status === 'ended' ? ' - ended early' : ''}</div>`
        + `<div class="cal-stats prog-past-stats">${stat(`${st.done}<small> of ${st.planned}</small>`, 'workouts')}${stat(st.sets.toLocaleString('en-US'), 'sets')}${stat(st.prs, st.prs === 1 ? 'PR' : 'PRs')}</div>`
        + `<div class="prog-past-actions"><button type="button" class="primary-btn" data-prog-begin="${prog.id}">Run again</button>`
        + (prog.status === 'finished' ? `<button type="button" class="link-btn" data-prog-story="${prog.id}">Watch the recap</button>` : '')
        + `<button type="button" class="link-btn danger-text" data-prog-delete="${prog.id}">Delete</button></div>`;
    html += `<div class="prog-sec">Estimated max</div>`;
    if (!lift) html += `<p class="prog-muted">Nothing to plot. It takes two days of the same exercise.</p>`;
    else html += `<div class="button-group prog-pills prog-past-lifts">${lifts.slice(0, 6).map(x => `<button type="button" class="bg-option${x === lift ? ' selected' : ''}" data-prog-pastlift="${escapeHtml(x.id)}" aria-pressed="${x === lift}">${escapeHtml(x.name)}</button>`).join('')}</div>`
        + `${chartChangeHtml(lift.points)}<div id="prog-past-chart">${buildTrendChartHTML(lift.points)}</div>`;
    if (st.lifts.length) html += `<div class="prog-sec">Tested max</div><div class="log-list">` + st.lifts.map(x =>
        `<div class="log-list-row prog-past-max"><span>${escapeHtml(x.name)}${programGoalEnd(prog, x)}</span><span class="prog-muted">${x.before} to <b>${x.after} lb</b></span></div>`).join('') + `</div>`;
    const sched = programSchedule(prog), weeks = programWeeks(prog);
    html += `<div class="prog-sec">Weeks</div><div class="prog-weeks">` + weeks.map((w, k) => `<div class="prog-wk-row"><span class="prog-wk-num">${k + 1}</span><span class="prog-wk-type" style="color:${programTypeInk(w.type)}">${PROGRAM_TYPES[w.type].name}</span><span class="prog-wk-dots">`
        + sched.filter(s => s.wk === k && s.status !== 'off').map(s => `<i class="${s.status === 'done' ? 'd' : s.status === 'skipped' ? 'x' : ''}" style="--c:${PROGRAM_TYPES[w.type].color}"></i>`).join('') + `</span>${(prog.extended || {})[k] ? `<span class="prog-muted">extended to ${escapeHtml(progShort(prog.extended[k]))}</span>` : ''}</div>`).join('') + `</div>`;
    return html;
}

// Running program card: tap for its own page. Start lives on Log's Up next card.
function programRunningCardHtml(prog) {
    const sched = programSchedule(prog), weeks = programWeeks(prog), next = programNext(sched);
    const wk = next ? next.wk : weeks.length - 1;
    const done = sched.filter(s => s.status === 'done').length;
    const line = prog.startDate > todayStr() ? `Starts ${escapeHtml(progShort(prog.startDate))}`
        : `Week ${wk + 1} of ${weeks.length}${(programWeekNow(prog) || {}).late ? ', extended' : ''} - ${done} of ${sched.filter(s => s.status !== 'off').length} workouts done`;
    return `<button type="button" class="prog-card" data-prog-library="0"><div class="prog-card-row"><div><div class="prog-card-kicker">Running now</div>`
        + `<div class="prog-card-title">${escapeHtml(prog.name)}</div><div class="prog-muted prog-small">${line}</div></div>${ICON_CHEVRON}</div>`
        + `<div class="prog-mini-strip" aria-hidden="true">${weeks.map((w, k) => `<i class="${k > wk ? 'later' : ''}" style="background:${PROGRAM_TYPES[w.type].color}"></i>`).join('')}</div></button>`;
}

// + New Program: pick a starting point.
function programNewHtml() {
    return `<div class="step-nav-row"><button type="button" class="back-btn" data-prog-home>&larr; Programs</button><h2>New program</h2></div>`
        + programTemplatesHtml();
}

// A starting point's length and shape at a glance: a bar per block, as wide as
// its weeks, with the count on it. The key above the list names the colors.
function programPhaseBarsHtml(phases) {
    return `<span class="prog-phase-bars" aria-hidden="true">${phases.map(([type, n]) => `<i style="background:${PROGRAM_TYPES[type].color};width:${n * 16 - 2}px">${n > 1 ? n : ''}</i>`).join('')}</span>`;
}

let programTypicalOpen = false;
let programNewStyle = 'strength'; // the kind whose lengths are listed
function programTemplatesHtml() {
    const row = t => {
        const says = `${t.name}: ${t.phases.map(([type, n]) => `${PROGRAM_TYPES[type].name}${n > 1 ? ` ${n}` : ''}`).join(', ')}`;
        return `<div class="prog-row"><button type="button" class="prog-row-main" data-prog-template="${t.id}"${t.style ? ` aria-label="${escapeHtml(`${PROGRAM_STYLES[t.style].name}, ${says}`)}"` : ''}><span class="prog-row-title">${escapeHtml(t.name)}</span>${t.style ? programPhaseBarsHtml(t.phases) : `<span class="prog-muted">${escapeHtml(t.sub)}</span>`}</button></div>`;
    };
    // Known programs, out of the way (Joseph, Dec 24: "hide the typical programs").
    const typical = programTypicalOpen ? `<h3 class="prog-style-name">Typical programs</h3><div class="prog-muted prog-small">Workouts, sets and weights filled in</div><div class="log-list">${TYPICAL_PROGRAMS.map(t => `<div class="prog-row"><button type="button" class="prog-row-main" data-prog-template="${t.id}"><span class="prog-row-title">${escapeHtml(t.name)}</span><span class="prog-muted">${escapeHtml(t.sub)}</span></button></div>`).join('')}</div>` : `<div class="log-list-links"><button type="button" class="link-btn log-list-link prog-typical" data-prog-typical>Typical programs</button></div>`;
    // One list, and three buttons that change it (Joseph, Dec 24: "dont need to list 3 times").
    return `<div class="button-group prog-pills prog-style-pills" role="group" aria-label="What it's for">${Object.entries(PROGRAM_STYLES).map(([id, style]) =>
        `<button type="button" class="bg-option${id === programNewStyle ? ' selected' : ''}" data-prog-newstyle="${id}" aria-pressed="${id === programNewStyle}">${style.name}</button>`).join('')}</div>`
        + `<div class="prog-muted prog-small prog-style-line" aria-live="polite">${PROGRAM_STYLES[programNewStyle].line}</div>`
        + `<div class="log-list">${PROGRAM_TEMPLATES.filter(t => t.style === programNewStyle).map(row).join('')}</div>`
        + `<div class="prog-type-key" aria-hidden="true">${['work', 'off', 'test'].map(t => `<span><i style="background:${PROGRAM_TYPES[t].color}"></i>${PROGRAM_TYPES[t].name}</span>`).join('')}</div>`
        + `<div class="log-list prog-scratch">${PROGRAM_TEMPLATES.filter(t => !t.style).map(row).join('')}</div>` + typical; // the "How it's laid out" page (programWhyHtml()) has no link for now
}

// One saved program: a row that opens in place to its weeks, its week, and Start / Edit / Delete.
let programOpenSavedId = null;
let programDeleting = null; // the list on the Programs page with an X on each row: 'saved' | 'past'
let programStartDates = {}; // saved program id -> chosen start date (in memory)

// A row while its list has "Remove" on.
function programDeleteRowHtml(p, sub) {
    return `<div class="log-list-row"><span>${escapeHtml(p.name)}<span class="log-today-sub">${sub}</span></span><button type="button" class="icon-btn danger-btn prog-row-x" data-prog-delete="${p.id}" aria-label="Delete ${escapeHtml(p.name)}">${ICON_X}</button></div>`;
}

function programSavedRowHtml(p) {
    const weeks = programWeeks(p);
    if (programDeleting === 'saved') return programDeleteRowHtml(p, `${weeks.length} weeks - ${programPerWeek(p)} a week`);
    const days = p.pattern.filter(Boolean).length;
    const open = programOpenSavedId === p.id;
    let html = `<button type="button" class="log-list-row" data-prog-open="${p.id}" aria-expanded="${open}"><span>${escapeHtml(p.name)}<span class="log-today-sub">${weeks.length} weeks - ${programPerWeek(p)} a week</span></span>${ICON_CHEVRON}</button>`;
    if (!open) return html;
    const start = programStartDates[p.id] || todayStr();
    html += `<div class="prog-saved-open">`
        + programWeekStrip(weeks, { says: 'Change ', attrs: k => `data-prog-editweek="${p.id},${k}"` })
        + `<div class="prog-saved-week">${programSlots(p).map((slot, k) => `<span><b>${k + 1}</b> ${escapeHtml(programDayName(p, slot))}</span>`).join('')}</div>`
        + `<div class="prog-start-row"><label for="prog-saved-start">Starts</label><input type="date" id="prog-saved-start" data-prog-startfor="${p.id}" value="${start}"><span class="prog-muted">ends ~${progShort(progAddDays(start, weeks.length * 7 - 1))}</span></div>`
        + `<div class="prog-saved-actions"><button type="button" class="primary-btn" data-prog-begin="${p.id}">Start</button>`
        + `<button type="button" class="link-btn" data-prog-edit="${p.id}">Edit</button>`
        + `<button type="button" class="link-btn danger-text" data-prog-delete="${p.id}">Delete</button></div></div>`;
    return html;
}

// Draft from a saved program, for Edit.
function programDraftFrom(p) {
    const draft = Object.assign({ editId: p.id, name: p.name, phases: p.phases.map(ph => ({ type: ph.type, weeks: ph.weeks })), pattern: p.pattern.slice(),
        liftIds: (p.liftIds || []).slice(), goals: {}, goalReps: {}, moreGoals: {} }, programDayFields(p));
    Object.keys(p.goals || {}).forEach(id => programPutGoals(draft, id, programGoals(p, id)));
    if (p.status === 'active') Object.assign(draft, { from: PROGRAM_DOW.map((_, x) => x), baseline: Object.assign({}, p.baseline), startDate: p.startDate, plansWere: JSON.stringify(p.weekPlans || {}), orderWere: JSON.stringify(p.weekOrder || {}), weekFrom: programWeeks(p).map((_, k) => k) });
    programDraftReorder(draft, programSlots(draft)); // packed at the front
    return draft;
}

// ---- editing a running program ----
// The draft then has `from`: for each day, the slot it has in the running program
// (null = added). Finished workouts stay in their week, under their day's new
// number. Changing a day writes a change "from this week on" (weekPlans), so the
// weeks before keep what they were.
function programDraftDone(d) {
    const live = findProgram(d.editId), slots = programSlots(live), count = programSlots(d).length;
    const place = (wk, slot) => wk * count + programWeekSlots(d, wk).indexOf(slot);
    const out = (live.done || []).map(rec => ({ rec, wk: Math.floor(rec.n / slots.length) }))
        .map(x => ({ ...x, to: d.from.indexOf(programWeekSlots(live, x.wk)[x.rec.n % slots.length]), wk: d.weekFrom.indexOf(x.wk) }))
        .filter(x => x.to >= 0 && x.wk >= 0).map(x => ({ ...x.rec, n: place(x.wk, x.to) }));
    // An added day starts this week: the weeks behind it are passed over.
    d.from.slice(0, count).forEach((slot, k) => {
        if (slot == null) for (let wk = 0; wk < programLiveWeek(live); wk++) if (!(programWeekPlan(d, wk, k) || {}).off) out.push({ n: place(wk, k), date: live.startDate, skipped: true });
    });
    return out;
}

// The week a running program is in; past its last week when all are done.
function programLiveWeek(prog) {
    const next = programNext(programSchedule(prog));
    return next ? next.wk : programWeeks(prog).length;
}

// The first week a change to this day can still reach, or null.
function programFromWeek(d, slot) {
    const count = programWeeks(d).length;
    for (let wk = programLiveWeek(findProgram(d.editId)); wk < count; wk++) if (!programDoneRecord(d, wk, slot) && !programIsOff(d, wk, slot)) return wk;
    return null;
}

// Weeks with a finished workout keep their type.
function programStartedWeeks(d) {
    if (!d.from) return 0;
    const live = findProgram(d.editId), per = programSlots(live).length;
    return (live.done || []).reduce((m, x) => Math.max(m, Math.floor(x.n / per) + 1), 0);
}

// A program's type, day names and week changes, copied; only the ones it has.
function programDayFields(p) {
    const out = {};
    if (p.style) out.style = p.style;
    if (p.dayNames) out.dayNames = p.dayNames.slice();
    if (p.dayPlans) out.dayPlans = JSON.parse(JSON.stringify(p.dayPlans));
    if (p.weekPlans) out.weekPlans = JSON.parse(JSON.stringify(p.weekPlans));
    if (p.weekOrder) out.weekOrder = JSON.parse(JSON.stringify(p.weekOrder));
    return out;
}

// Everything of a draft that belongs to its days, for undoing a remove.
function programDayParts(draft) {
    return { pattern: draft.pattern, dayNames: draft.dayNames || [], dayPlans: draft.dayPlans || [], weekPlans: draft.weekPlans || {}, weekOrder: draft.weekOrder || {}, from: draft.from };
}

// Puts the draft's days in this order of old slots (one left out is removed);
// names, own plans, week changes and a week's own order move along.
function programDraftReorder(draft, slots) {
    const names = draft.dayNames || [], own = draft.dayPlans || [], plans = {};
    Object.entries(draft.weekPlans || {}).forEach(([key, set]) => {
        const [wk, slot] = key.split('-').map(Number), to = slots.indexOf(slot);
        if (to >= 0) plans[`${wk}-${to}`] = set;
    });
    draft.pattern = PROGRAM_DOW.map((_, x) => draft.pattern[slots[x]] || null);
    draft.dayNames = PROGRAM_DOW.map((_, x) => names[slots[x]] || null);
    draft.dayPlans = PROGRAM_DOW.map((_, x) => own[slots[x]] || null);
    draft.weekPlans = plans;
    draft.weekOrder = Object.fromEntries(Object.entries(draft.weekOrder || {})
        .map(([wk, order]) => [wk, order.map(slot => slots.indexOf(slot)).filter(x => x >= 0)]));
    if (draft.from) {
        draft.from = slots.map(x => draft.from[x]);
        draft.done = programDraftDone(draft);
    }
}

// Start / End ask in a sheet, like starting a workout over another one. Data is
// read again after the answer, since a sync can land while the sheet is open.
function programAskStartOver(name, running) {
    return confirmSheet(`Start ${name}?`, `${running.name} is still running, and this ends it. Sets you logged stay saved.`, 'Start Program', false);
}
async function programConfirmBegin(savedId) {
    const src = findProgram(savedId), running = activeProgram();
    if (!src) return;
    if (running && !await programAskStartOver(src.name, running)) return;
    programBegin(savedId);
    renderProgramPane();
    renderProgramUpNext();
}

async function programConfirmEnd() {
    const running = activeProgram();
    if (!running || !await confirmSheet(`End ${running.name}?`, 'Sets you logged stay saved.', 'End Program')) return;
    const prog = activeProgram();
    if (prog && prog.id === running.id) saveProgram(programEnded(prog));
    programShowLibrary = true;
    renderProgramPane();
    renderProgramUpNext();
}

// Start a saved program: a new active copy with its own id and dates; the saved one stays for next time.
function programBegin(savedId) {
    const src = findProgram(savedId);
    if (!src) return;
    const startDate = programStartDates[savedId] || todayStr();
    const liftIds = (src.liftIds || []).filter(id => getExercises().some(e => e.id === id) && exerciseOneRm(id));
    const baseline = {}, goals = {}; // goals: [{ weight, reps }] by lift
    liftIds.forEach(id => {
        baseline[id] = Math.round(exerciseOneRm(id));
        // Run again: a goal that's been reached makes room for the next one.
        goals[id] = programGoals(src, id).map(goal => (src.status === 'saved' || programGoalMax(goal) > baseline[id] ? goal : programNewGoal(baseline[id], goal.reps)));
        if (!goals[id].length) goals[id] = [programNewGoal(baseline[id])];
    });
    const prog = {
        id: `prog-${Date.now()}`, name: src.name, startDate, status: 'active', sourceId: src.status === 'saved' ? src.id : src.sourceId || src.id,
        phases: src.phases.map(ph => ({ type: ph.type, weeks: ph.weeks })), pattern: src.pattern.slice(), liftIds, baseline, done: [], pins: {},
    };
    programSetGoals(prog, goals);
    Object.assign(prog, programDayFields(src));
    if (src.perWeek) prog.perWeek = src.perWeek;
    // Any other active program ends (one at a time).
    const list = getPrograms().map(p => (p.status === 'active' ? programEnded(p) : p));
    list.push(prog);
    savePrograms(list);
    programShowLibrary = false;
    programView = 'home';
    programOpenSavedId = null;
    showToast(`${escapeHtml(prog.name)} starts ${escapeHtml(progShort(startDate))}`);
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
        ['test', 'Baseline test', 'Week 1', 'Find your starting max on each lift with a goal.', ['grgic']],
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
    const typical = TYPICAL_PROGRAMS.find(x => x.id === templateId);
    if (typical) return programTypicalDraft(typical);
    const t = PROGRAM_TEMPLATES.find(x => x.id === templateId) || PROGRAM_TEMPLATES[0];
    const plans = getPlans();
    const pattern = [null, null, null, null, null, null, null];
    // Up to 3 of your plans, in order, as a starting rotation.
    plans.slice(0, 3).forEach((p, k) => { pattern[k] = p.id; });
    const draft = { ...(t.style ? { style: t.style } : {}), name: t.style ? `${t.name.replace(' weeks', '-week')} ${PROGRAM_STYLES[t.style].name.toLowerCase()}` : '', phases: t.phases.map(([type, weeks]) => ({ type, weeks })), pattern, liftIds: [], goals: {}, goalReps: {}, moreGoals: {} };
    // No workouts yet: 3 ready-made ones, if your exercises cover them.
    if (t.style && !plans.length && !programReady(3).missing.length) programPutReady(draft, 3);
    return draft;
}

// A typical program (TYPICAL_PROGRAMS): its workouts, with their sets, are ready-made ones too.
// Exercises you don't have are added to your list, and taken off again when it isn't saved.
function programTypicalDraft(t) {
    const names = [...new Set(Object.values(t.workouts).flatMap(([, list]) => Object.keys(list)))], find = programReadyFinder();
    const lack = names.filter(n => !find(n, [])), added = lack.length ? programAddMissing(lack) : [], pick = programReadyFinder();
    // Ones another program just left with are this one's now.
    const fresh = added.concat(names.map(n => pick(n, [])).filter(id => programStale.has(id)));
    fresh.forEach(id => programStale.delete(id));
    const wave = n => Object.fromEntries(Object.entries(t.workouts).map(([key, [name, list]]) => {
        const exerciseIds = [], targets = {};
        Object.entries(list).forEach(([want, sets]) => {
            // Two that are the same one in your list: just the first.
            const id = pick(want, exerciseIds);
            if (!id) return;
            exerciseIds.push(id);
            targets[id] = typicalTarget(sets === '*' ? t.waves[n] : sets);
        });
        return [key, { id: `ready-${key}`, name, exerciseIds, targets }];
    }));
    const first = wave(0), at = (slot, k) => [].concat(slot)[k];
    const draft = { name: t.name, typical: t.id, phases: t.phases.map(([type, weeks]) => ({ type, weeks })), pattern: PROGRAM_DOW.map((_, k) => (t.slots[k] ? `ready-${at(t.slots[k], 0)}` : null)),
        ready: Object.values(first), liftIds: [], goals: {}, goalReps: {}, moreGoals: {}, ...(fresh.length ? { fresh } : {}) };
    const was = programDraft;
    programDraft = draft; // programPlans() goes by it
    const work = programWaveWeeks(draft, programWeeks(draft).map((_, k) => k));
    t.slots.forEach((slot, k) => {
        if (Array.isArray(slot)) programWeeks(draft).forEach((_, wk) => { if (wk % 2) programPutWeek(draft, wk, k, programFromPicked(first[slot[1]])); });
        else if (t.waves) work.forEach((wk, n) => {
            const { id, exerciseIds, targets } = wave(n % 3)[slot];
            if (n % 3) programPutWeek(draft, wk, k, { exerciseIds, planId: id, targets, turn: n % 3 });
        });
    });
    programDraft = was;
    if (added.length) showToast(`${calPlural(added.length, 'exercise')} added to your list`);
    return draft;
}
// Left without saving: the exercises added for it go again, unless they're in use by now.
// A few seconds later, since the next program you look at may want the same ones.
const programStale = new Set();
let programStaleTimer = null;
function programDropDraft() {
    ((programDraft && programDraft.fresh) || []).forEach(id => programStale.add(id));
    programDraft = null;
    clearTimeout(programStaleTimer);
    const uid = currentUser && currentUser.uid;
    if (programStale.size) programStaleTimer = setTimeout(() => programDropStale(uid), 4000);
}
function programDropStale(uid) {
    const fresh = [...programStale];
    programStale.clear();
    if (!currentUser || currentUser.uid !== uid) return;
    const used = new Set([...getLogs().map(l => l.exerciseId), ...getPlans().flatMap(p => p.exerciseIds)]), all = JSON.stringify([getPrograms(), programDraft, activeSession]);
    const gone = fresh.filter(id => !used.has(id) && !all.includes(JSON.stringify(id)));
    if (!gone.length) return;
    saveExercises(getExercises().filter(e => !gone.includes(e.id)));
    refreshCategoryDependents();
}

// ---- ready-made workouts (READY_WORKOUTS) ----
// The workouts for that many days, with your own exercises. One you don't have is left
// out, unless that leaves a workout too short: then its name is in missing.
function programReadyFinder() {
    const mine = new Map(), sets = {};
    getLogs().forEach(l => { sets[l.exerciseId] = (sets[l.exerciseId] || 0) + 1; });
    getExercises().forEach(e => { // the one you use, when two have the same name
        const name = plainExerciseName(e.name), was = mine.get(name);
        if (!was || (sets[e.id] || 0) > (sets[was] || 0)) mine.set(name, e.id);
    });
    return (want, not) => [want, ...(READY_ALSO[want] || [])].map(n => mine.get(plainExerciseName(n))).find(x => x && !not.includes(x));
}
function programReady(days) {
    const find = programReadyFinder(), missing = new Set();
    const cats = getCategories(), ppl = days === 3 && [/push/i, /pull/i].every(re => cats.some(c => re.test(c)));
    const split = READY_SPLITS[ppl ? 'ppl' : days], base = key => READY_WORKOUTS[key][0].replace(/ [A-C]$/, '');
    const workouts = split.map(key => {
        const name = split.filter(k => base(k) === base(key)).length > 1 ? READY_WORKOUTS[key][0] : base(key); // no lone "Push B"
        const { exerciseIds, missing: lack } = programReadyOne(key, find);
        lack.forEach(n => missing.add(n));
        return { id: `ready-${key}`, name, exerciseIds, days };
    });
    return { workouts, missing: [...missing] };
}
function programReadyOne(key, find = programReadyFinder()) {
    const exerciseIds = [], without = [];
    READY_WORKOUTS[key][1].forEach(want => {
        const id = find(want, exerciseIds);
        if (id) exerciseIds.push(id); else without.push(want);
    });
    return { exerciseIds, missing: exerciseIds.length < 4 ? without : [] };
}

function programPutReady(d, days) {
    const { workouts } = programReady(days);
    d.ready = workouts;
    d.pattern = PROGRAM_DOW.map((_, k) => (workouts[k] ? workouts[k].id : null));
    ['dayNames', 'dayPlans', 'weekPlans', 'weekOrder'].forEach(key => { delete d[key]; });
}

// How many days the draft's ready-made workouts are for, while they're all there.
function programReadyDays(d) {
    const ids = d.pattern.filter(Boolean), ready = d.ready || [];
    return ready.length && ids.length === ready.length && ready.every(p => p.days === ready[0].days && ids.includes(p.id)) ? ready[0].days || null : null;
}

// Up front only for someone with no workouts of their own; for everyone else it's under
// "+ Add a workout" (Joseph, Dec 24). It fills the whole week, so not in a program that exists.
function programReadyRow(d) { return !d.editId && !d.typical; }
function programReadyHtml(d) {
    const on = programReadyDays(d);
    return `<div class="prog-ready"><div class="prog-ready-head"><b id="prog-ready-title">Ready-made workouts</b><span class="prog-muted prog-small">Days a week</span></div>`
        + `<div class="button-group prog-pills" role="group" aria-labelledby="prog-ready-title">` + [2, 3, 4, 5, 6].map(n =>
            `<button type="button" class="bg-option${on === n ? ' selected' : ''}" data-prog-ready="${n}" aria-pressed="${on === n}" aria-label="${n} days a week">${n}</button>`).join('') + `</div></div>`;
}

// "+ Add a workout" opened: yours, a new one, or a ready-made one. d: a draft whose whole
// week can be filled in, or null.
function programAddListHtml(d, cancel) {
    const rows = programAddOpen === 'ready' ? READY_ONES.map(key => [`data-prog-readyone="${key}"`, READY_WORKOUTS[key][0], READY_WORKOUTS[key][1].length])
        : programPlans().map(p => [`data-prog-addpick="${p.id}"`, p.name, p.exerciseIds.length]);
    return (programAddOpen !== 'ready' ? '' : d ? programReadyHtml(d) + `<div class="prog-muted prog-small prog-ready-or">Or add just one</div>` : `<div class="prog-ready-head prog-ready"><b>Ready-made workouts</b></div>`)
        + programPickListHtml(rows.map(([attr, name, n]) => [attr, name, calPlural(n, 'exercise')]), programAddOpen === 'ready' ? 'data-prog-readyopen' : cancel, programAddOpen === 'ready' ? ''
            : `<div class="button-group prog-pills prog-pick-new"><button type="button" class="bg-option add-chip" data-prog-newwk>+ New Workout</button><button type="button" class="bg-option" data-prog-readyopen>Ready-made</button></div>`);
}

// One ready-made workout, added after the others.
function programAddReady(key) {
    const d = programDraft, id = `ready-${key}`;
    if (!d.pattern.includes(null)) return;
    if (!(d.ready || []).some(p => p.id === id)) {
        const { missing } = programReadyOne(key);
        if (missing.length) {
            programAddMissing(missing);
            showToast(`${calPlural(missing.length, 'exercise')} added to your list`);
        }
        d.ready = (d.ready || []).concat({ id, name: READY_WORKOUTS[key][0], exerciseIds: programReadyOne(key).exerciseIds });
    }
    programDraftAddWorkout(id);
}

// Exercises the ready-made workouts need, added to the category they fit in.
function programAddMissing(names) {
    const cats = getCategories().slice(), cardio = getCardioCategory(), list = getExercises().slice(), added = [];
    names.forEach(name => {
        const group = Object.keys(PRESET_EXERCISE_GROUPS).filter(g => PRESET_EXERCISE_GROUPS[g].includes(name)).pop(); // Deadlift: legs, not back
        let cat = cats.find(c => c !== cardio && presetGroupsForCategory(c).includes(group));
        if (!cat) {
            cat = { Biceps: 'Arms', Triceps: 'Arms', Quads: 'Legs', 'Hamstrings & Glutes': 'Legs', Calves: 'Legs' }[group] || group;
            cats.push(cat);
        }
        const ex = { id: uniqueExerciseId(cat, name), name, category: cat };
        list.push(ex);
        added.push(ex.id);
    });
    if (cats.length > getCategories().length) saveCategories(cats);
    saveExercises(list);
    refreshCategoryDependents();
    return added;
}

function programTapReady(days) {
    const d = programDraft, before = JSON.stringify({ ...programDayParts(d), ready: d.ready || [] }), was = programReadyDays(d);
    const lost = d.pattern.some(Boolean) && (was == null || [d.dayNames, d.dayPlans, Object.values(d.weekPlans || {})].some(x => (x || []).some(Boolean)));
    if (was === days) return;
    const { missing } = programReady(days);
    if (missing.length) programAddMissing(missing);
    programPutReady(d, days);
    programEditWeek = programDraftOpen = programVersionKey = null;
    programEditAlso = [];
    programAddOpen = programRemoving = false;
    renderProgramPane();
    const more = missing.length ? `${calPlural(missing.length, 'exercise')} added to your list` : '';
    if (lost) programUndoParts(d, before, more ? `Workouts changed. ${more}` : 'Workouts changed');
    else if (more) showToast(more);
}

// On save the ready-made workouts that are used become workouts of yours, as they were
// changed here. One in two places keeps its changes in the program.
function programKeepReady(d) {
    const slots = programSlots(d), inWeeks = Object.values(d.weekPlans || {}).map(set => set.planId);
    const used = (d.ready || []).filter(p => d.pattern.includes(p.id) || inWeeks.includes(p.id));
    if (!used.length) return;
    const names = new Set(getPlans().map(p => p.name.toLowerCase())), ids = {}, fresh = [], now = Date.now();
    used.forEach((p, k) => {
        const at = slots.filter(slot => d.pattern[slot] === p.id), slot = at.length === 1 && !inWeeks.includes(p.id) ? at[0] : null;
        const own = slot != null && d.dayPlans && d.dayPlans[slot], typed = slot != null && d.dayNames && d.dayNames[slot];
        const plan = { name: typed || p.name, exerciseIds: programKnown(own ? own.exerciseIds : p.exerciseIds) };
        const targets = Object.fromEntries(Object.entries((own && own.targets) || p.targets || {}).filter(([id]) => plan.exerciseIds.includes(id)));
        if (p.targets && Object.keys(targets).length) plan.targets = copyPlanTargets(targets); // a typical program's
        if (own && !own.style && (!own.targets || p.targets)) d.dayPlans[slot] = null;
        if (typed) d.dayNames[slot] = null;
        const sets = x => (p.targets ? plan.exerciseIds.map(id => programTargetSign(planTargetRaw(x, id))).join('|') : '');
        const same = getPlans().find(x => programWorkoutSign(x) === programWorkoutSign(plan) && sets(x) === sets(plan));
        if (same) { ids[p.id] = same.id; return; }
        const name = plan.name;
        for (let n = 2; names.has(plan.name.toLowerCase()); n++) plan.name = `${name} ${n}`;
        names.add(plan.name.toLowerCase());
        ids[p.id] = `plan-${now + k}`;
        fresh.push({ id: ids[p.id], ...plan });
    });
    d.pattern = d.pattern.map(id => ids[id] || id);
    Object.values(d.weekPlans || {}).forEach(set => { if (ids[set.planId]) set.planId = ids[set.planId]; });
    delete d.ready;
    if (fresh.length) savePlans(getPlans().concat(fresh));
}

// The draft's lifts with a max. ahead: it's in a workout still to come, so a goal can be added for it. In a running
// program a workout can have lost it since; a goal it already has stays listed.
function programDraftLifts(draft) {
    const cardio = getCardioCategory(), all = new Set(), ahead = new Set();
    programSlots(draft).forEach(slot => {
        const plan = programDayPlan(draft, slot), wk = draft.from ? programFromWeek(draft, slot) : null;
        const days = !draft.from ? [plan] : wk == null ? [] : programWeeks(draft).slice(wk).map((_, k) => programDay(draft, wk + k, slot));
        days.forEach(day => { if (day) day.exerciseIds.forEach(id => ahead.add(id)); });
        if (plan) plan.exerciseIds.forEach(id => all.add(id));
    });
    ahead.forEach(id => all.add(id));
    return getExercises().filter(e => all.has(e.id) && e.category !== cardio)
        .map(e => ({ ex: e, base: programBase(draft, e.id), ahead: ahead.has(e.id) }))
        .filter(x => x.base)
        .sort((a, b) => b.base - a.base);
}

function programOpenBuilder(draft, week = null) {
    programDraft = draft;
    programCopyTo = null;
    programEditWeek = week;
    programEditAlso = [];
    programDraftOpen = null;
    programSlots(draft).forEach(slot => programTidyWeeks(draft, slot));
    programWorkoutsBefore = new Set(programDraftWorkouts(draft).map(programWorkoutSign));
    programRemoving = false;
    programDraftStart = JSON.stringify(draft);
    programMoreTypes = null;
    programLiftsOpen = programAddOpen = false;
    programView = 'builder';
}

// The lifts with a strength goal that the draft's workouts still contain.
// Optional, none by default: only these follow the week types.
function programDraftLiftIds(d, cands) {
    return cands.filter(x => d.liftIds.includes(x.ex.id)).map(x => x.ex.id);
}

// A lift's goals in the draft; one to start from when it was just picked.
function programDraftGoals(d, id, base) {
    const goals = programGoals(d, id);
    return goals.length ? goals : [programNewGoal(base)];
}

// A lift's estimated max over the last months, with its goals at the end of the program.
// A goal for more reps sits at the max it takes, so they all fit on one line.
const ICON_PLOT = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 19.2 L8.4 12.6 L12.1 16.4 L17.6 9.2" stroke="currentColor" stroke-width="2.1"/><path d="M15.3 8.4 L20.6 3.7 L19.9 10.4 Z" fill="currentColor" stroke="currentColor" stroke-width="1.3"/></svg>';
function programGoalPlotHtml(d, id, goals) {
    const all = computeExerciseTrendPoints(id), range = chartRanges.goal, points = filterToChartRange(all, range);
    if (!all.length) return '<p class="prog-muted prog-small">Nothing to plot yet.</p>';
    const today = todayStr(), start = d.startDate || programStartDates[d.editId] || today;
    const end = [progAddDays(start, programWeeks(d).length * 7 - 1), progAddDays(today, 7)].sort().pop();
    const head = `<div class="chart-head"><span class="prog-muted prog-small">Estimated 1 rep max, and your ${goals.length > 1 ? 'goals' : 'goal'} by ${escapeHtml(progMonthDay(end))}</span>`
        + `<button type="button" class="chart-range-chip${range === 'all' ? '' : ' selected'}" data-prog-goalrange="1" aria-label="Time range: ${CHART_RANGE_LABELS[range]}">${CHART_RANGE_LABELS[range]}</button></div>`;
    if (!points.length) return head + `<p class="no-data">Nothing in the last ${range === '3m' ? '3 months' : 'year'}.</p>`;
    return head + buildTrendChartHTML(points, { trendSpread: LIFT_TREND_SPREAD, dates: [points[0].date, end], goals: goals.map(g => ({ value: programGoalMax(g), label: `${g.weight} \u00d7 ${g.reps}` })) });
}

// Tapping a day says what was lifted.
function programWireGoalPlot(el) { if (el.querySelector('svg')) wireTrendChart(el); }

// Which block of weeks (phase) each week belongs to.
const programPhaseOfWeek = phases => phases.flatMap((ph, pi) => Array(ph.weeks).fill(pi));

// The row of colored weeks, each one a button.
// Numbered weeks in one to three even rows. sel: the one open; now: this week, the ones
// before it are pale; attrs(k): what a tap does.
// sel: the week that's outlined, or several.
function programWeekStrip(weeks, { sel = null, now = 0, attrs, says = '', over = false }) {
    const cols = Math.ceil(weeks.length / Math.ceil(weeks.length / 10));
    return `<div class="prog-week-strip${cols > 8 ? ' many' : ''}" style="--cols:${cols}">` + weeks.map((w, k) =>
        `<button type="button" class="${[].concat(sel).includes(k) ? 'sel' : ''}${k < now ? ' past' : w.type === 'off' ? ' light' : ''}${over && k === now ? ' over' : ''}" ${attrs(k)} style="--c:${PROGRAM_TYPES[w.type].color}" aria-label="${says}${says ? 'week' : 'Week'} ${k + 1}, ${PROGRAM_TYPES[w.type].name}${now && k === now ? ', this week' : ''}${over && k === now ? ', extended' : ''}">${k + 1}</button>`).join('') + `</div>`;
}

// A key lift's sets from the first training week to the heaviest one.
function programLiftSummary(d, base) {
    const sets = programWeeks(d).filter(w => PROGRAM_SCHEMES[w.type] && w.type !== 'off')
        .map(w => programWeekTarget(w.type, w.i, true, base, null).sets.filter(x => !x.warmup))
        .map(x => ({ scheme: `${x.length} \u00d7 ${x[0].reps}`, lb: x[0].weight }));
    if (!sets.length) return '';
    const first = sets[0], top = sets.reduce((m, x) => (x.lb > m.lb ? x : m), first);
    if (top.lb === first.lb) return `${first.scheme} at ${first.lb}`;
    return first.scheme === top.scheme ? `${first.scheme}, from ${first.lb} up to ${top.lb}` : `${first.scheme} at ${first.lb}, up to ${top.scheme} at ${top.lb}`;
}

// Next to a goal: what you can do now for as many reps.
function programGoalNow(max, reps) { return `Now about ${Math.round(programRepWeight(max, reps))} lb \u00d7 ${reps}`; }

// What the week colors mean, over the weeks. With a week open (type: its own), the same
// spot has the buttons that change it, across the whole width.
function programTypeKeyHtml(d, type) {
    const simple = ['work', 'off', 'test'], more = ['build', 'push', 'peak'];
    if (!type) {
        return `<span class="prog-type-key prog-legend">` + simple.concat(more.filter(t => d.phases.some(ph => ph.type === t)))
            .map(t => `<span><i style="background:${PROGRAM_TYPES[t].color}"></i>${PROGRAM_TYPES[t].name}</span>`).join('') + `</span>`;
    }
    const showMore = programMoreTypes ?? more.includes(type);
    return `<span class="prog-type-key button-group prog-pills prog-type-pills">` + (showMore ? more : simple).map(t =>
        `<button type="button" class="bg-option${type === t ? ' selected' : ''}" data-prog-type="${t}" aria-pressed="${type === t}">${PROGRAM_TYPES[t].name}</button>`).join('')
        + `<button type="button" class="link-btn" data-prog-moretypes="${showMore ? 0 : 1}">${showMore ? 'Less' : 'More'}</button></span>`;
}

// A row for each stretch of weeks, with - and + for how long it is. The open week's is
// tinted. In a running program, weeks that started stay.
function programLengthsHtml(d, started, group) {
    const total = programWeeks(d).length, open = group.map(k => programPhaseOfWeek(d.phases)[k]);
    let end = 0;
    return `<div class="prog-phase-list">` + d.phases.map((ph, pi) => {
        const { name, color } = PROGRAM_TYPES[ph.type], from = end + 1;
        end += ph.weeks;
        const where = `${name}, ${ph.weeks > 1 ? `weeks ${from} to ${end}` : `week ${end}`}`;
        return `<div class="prog-phase-row${open.includes(pi) ? ' sel' : ''}"><span class="prog-dot" style="background:${color}"></span><span class="prog-row-title">${name}</span>`
            + `<span class="prog-stepper"><button type="button" data-prog-len="${pi},-1" aria-label="One week less of ${where}"${end <= started || total < 2 ? ' disabled' : ''}>&minus;</button>`
            + `<b>${ph.weeks} wk</b><button type="button" data-prog-len="${pi},1" aria-label="One more week of ${where}"${end < started ? ' disabled' : ''}>+</button></span></div>`;
    }).join('') + `</div>`;
}

// Things to add, as plain rows with a + (pills looked out of place in the cards).
function programPickListHtml(rows, cancelAttr, extra = '') {
    return `<div class="prog-pick-list">${rows.map(([attr, name, sub]) =>
        `<button type="button" class="prog-pick-row" ${attr}><span>${escapeHtml(name)}</span><span class="prog-muted">${sub}</span><b aria-hidden="true">+</b></button>`).join('')}</div>`
        + `${extra}<div class="log-list-links"><button type="button" class="link-btn log-list-link" ${cancelAttr}>Cancel</button></div>`;
}

// One screen: name, then weeks (tap one to change it), workouts and key
// lifts, each in a white card, and Save.
function programBuilderHtml() {
    const d = programDraft;
    const weeks = programWeeks(d);
    const link = (attr, text) => `<button type="button" class="link-btn" ${attr}>${text}</button>`;
    const section = (title, right, body, alone) => `<div class="prog-sec prog-sec-row">${alone ? '' : `<span>${title}</span>`}${right || ''}</div><div class="prog-form-card">${body}</div>`;
    let html = `<div class="plan-editor-header"><button type="button" class="back-btn plan-editor-back" data-prog-home aria-label="Back">&larr;</button>`
        + `<input type="text" class="plan-name-title" id="prog-name" placeholder="Program name" value="${escapeHtml(d.name)}" autocomplete="off" aria-label="Program name">`
        // A new one starts right here (Joseph, Dec 24); another day, or a saved one, starts from its row.
        + (d.editId ? `<button type="button" class="primary-btn plan-editor-save" data-prog-create>Save</button></div>`
            : `<button type="button" class="primary-btn plan-editor-save" data-prog-createstart>Start</button></div><div class="prog-later"><button type="button" class="link-btn" data-prog-create>Save for later</button></div>`)
        + (d.from ? `<div class="prog-muted plan-editor-sub">Running now. What you finished stays as it was.</div>` : '');

    // Tap a week to change just that one; tap it again for every week.
    const order = programSlots(d), live = d.from ? programLiveWeek(findProgram(d.editId)) : 0, started = programStartedWeeks(d), fixedWeeks = programFixedWeeks(d);
    if (programEditWeek != null && programEditWeek >= weeks.length) programEditWeek = null;
    programEditAlso = programEditAlso.filter(k => k < weeks.length);
    const wk = programEditWeek, group = programOpenWeeks(), many = group.length > 1;
    // One list that stays in one place: every week's workouts, or the tapped
    // week's. What belongs to the week goes under it, so nothing above moves.
    if (!order.length || wk != null) programRemoving = false;
    const type = wk != null && group.every(k => weeks[k].type === weeks[wk].type) && weeks[wk].type;
    // A workout that isn't the same every week is open: the weeks it's about are outlined.
    if (wk == null) programCopyTo = null;
    const copying = programCopyTo, lit = copying ? [...copying] : wk != null ? group : programLitWeeks(d);
    const readyFirst = programReadyRow(d) && !getPlans().length;
    if (readyFirst) html += programReadyHtml(d);
    let weeksHtml = programWeekStrip(weeks, { sel: lit, now: live, says: 'Change ', attrs: k => `data-prog-week="${k}" aria-pressed="${lit.includes(k)}" aria-keyshortcuts="ArrowLeft ArrowRight"${k < fixedWeeks ? ' data-hold-fixed' : ''}` })
        + programLengthsHtml(d, started, group)
        + `<div class="prog-week-head"><h3>${wk == null ? lit.length ? programWeeksText(lit, 6) : (order.some(slot => programVersions(d, slot).length > 1) ? 'All weeks' : d.from ? 'Every week from now on' : 'Every week') : `${programWeeksText(group, 5)}${type ? ` <span style="color:${programTypeInk(type)}">${PROGRAM_TYPES[type].name}</span>` : ''}`}</h3>`
        + (wk == null && order.length ? link('data-prog-removing', programRemoving ? 'Done' : 'Remove') : '') + `</div>`
        + `<div class="log-list prog-week-days" data-prog-weekdays="${wk ?? 'every'}">` + (wk == null ? order : programWeekSlots(d, wk)).map((slot, k) => programDraftCardHtml(d, slot, k, programCardWeek(d, slot), order.length)).join('') + `</div>`;
    if (wk == null) {
        // Yours, a new one or a ready-made one.
        weeksHtml += programAddOpen && order.length < 7
            ? programAddListHtml(programReadyRow(d) && !readyFirst ? d : null, 'data-prog-addwk')
            : `<div class="prog-week-foot"><div class="log-list-links">${order.length >= 7 || programRemoving ? '' : `<button type="button" class="link-btn log-list-link" data-prog-addwk>+ Add a workout</button>`}`
                + `<button type="button" class="link-btn log-list-link" data-prog-weekadd="${weeks.length - 1}">+ Add a week</button></div></div>`;
    } else {
        const fixed = wk < started; // the first of them
        weeksHtml += `<div class="prog-week-foot">` + (fixed ? `<div class="prog-muted prog-small">You already started ${many ? `week ${wk + 1}` : `this ${PROGRAM_TYPES[type].name} week`}, so its type stays.</div>` : '')
            + `<div class="log-list-links">${copying || many || weeks.length < 2 ? '' : `<button type="button" class="link-btn log-list-link" data-prog-copyweek>Copy week</button>`}${!many && wk + 1 >= started ? `<button type="button" class="link-btn log-list-link" data-prog-weekadd="${wk}">+ Week after ${wk + 1}</button>` : ''}`
            + (fixed || weeks.length <= group.length ? '' : `<button type="button" class="link-btn log-list-link danger-text" data-prog-weekgone="${group.join(',')}">Remove ${many ? `${group.length} weeks` : 'week'}</button>`) + `</div></div>`;
    }
    html += copying ? programCopyHeadHtml(wk) + `<div class="prog-form-card">${weeksHtml}</div>` : section(calPlural(weeks.length, 'week'), programTypeKeyHtml(d, wk == null || wk < started ? null : type || 'mixed'), weeksHtml, wk != null && wk >= started);

    // Strength goals (optional): a row per lift with one, and + to add.
    const cands = programDraftLifts(d), ids = programDraftLiftIds(d, cands);
    const rest = cands.filter(x => x.ahead && !ids.includes(x.ex.id));
    const title = 'Strength goals <span class="prog-optional">(optional)</span>';
    if (!order.length) return html;
    if (!cands.length) return html + section(title, '', `<p class="prog-muted prog-goal-hint">Log a few sets of these exercises first, then you can set a goal here.</p>`);
    return html + section(title, '', (ids.length ? `<div class="prog-goal-list">` + cands.filter(x => ids.includes(x.ex.id)).map(({ ex, base }) => {
        const goals = programDraftGoals(d, ex.id, base), name = escapeHtml(ex.name);
        const input = (attr, value, label, says) => `<label><input type="number" inputmode="numeric" ${attr}="${ex.id}" value="${value}" min="1" aria-label="${name} goal, ${says}"><span>${label}</span></label>`;
        const plot = programGoalPlots.has(ex.id);
        return `<div class="prog-goal-row"><div class="prog-goal-head"><div class="prog-goal-name"><span>${name}</span><span class="prog-muted prog-small">${programLiftSummary(d, base)}</span></div>`
            + `<button type="button" class="bg-option icon-only-option prog-goal-plotbtn${plot ? ' selected' : ''}" data-prog-goalplotbtn="${ex.id}" aria-pressed="${plot}" aria-label="${name} graph" title="Graph">${ICON_PLOT}</button></div>`
            + (plot ? `<div class="prog-goal-plot" data-prog-goalplot="${ex.id}">${programGoalPlotHtml(d, ex.id, goals)}</div>` : '')
            + goals.map((goal, k) => `<div class="prog-goal-line" data-prog-goalline="${ex.id}"><span class="prog-muted prog-small" data-prog-goalnow="${ex.id}" data-max="${base}">${programGoalNow(base, goal.reps)}</span>`
                + `<span class="prog-goal-input">${input('data-prog-goal', goal.weight, 'lb', 'weight')}<b aria-hidden="true">\u00d7</b>${input('data-prog-goalreps', goal.reps, 'reps', 'reps')}</span>`
                + `<button type="button" class="icon-btn danger-btn" data-prog-goalgone="${ex.id}" data-at="${k}" aria-label="Remove ${name} goal, ${escapeHtml(programGoalText(goal))}">${ICON_X}</button></div>`).join('')
            + (goals.length < PROGRAM_MAX_GOALS ? `<button type="button" class="link-btn log-list-link" data-prog-goaladd="${ex.id}" aria-label="Add another ${name} goal">+ Another goal</button>` : '') + `</div>`;
    }).join('') + `</div>` : '')
        + (programLiftsOpen && rest.length
            ? programPickListHtml(rest.map(({ ex, base }) => [`data-prog-lift="${ex.id}"`, ex.name, `Max ~${Math.round(base)}`]), 'data-prog-liftsopen')
            : rest.length ? `<div class="log-list-links"><button type="button" class="link-btn log-list-link" data-prog-liftsopen>${ids.length ? '+ Another exercise' : '+ Set a strength goal'}</button></div>` : ''))
        + (ids.length ? `<p class="prog-muted prog-small">The program sets the weight for these lifts. Everything else is as you planned it.</p>` : '');
}

function programDraftAddWorkout(planId) {
    const at = programDraft.pattern.indexOf(null); // packed, so this is the end
    if (at >= 0) {
        programDraft.pattern[at] = planId;
        if (programDraft.from) {
            programDraft.from[at] = null;
            programDraft.done = programDraftDone(programDraft);
        }
    }
    programAddOpen = false;
}

// The sets of a goal lift come from the program, so the workout editor shows this instead.
function programGoalNotes(prog) {
    return Object.fromEntries((prog.liftIds || []).filter(id => programBase(prog, id)).map(id => [id, 'set by its goal']));
}

// "+ New Workout" under the add list: pick its exercises and name it, then it's in this
// draft and under Workouts.
function programBuildWorkout() {
    const d = programDraft;
    programNewWorkout(() => programDraft === d && programView === 'builder', plan => {
        programDraftAddWorkout(plan.id);
        programVersionKey = null;
        programDraftOpen = d.pattern.lastIndexOf(plan.id);
        renderProgramPane();
    });
}
function programNewWorkout(still, done) {
    pickNewWorkout(async ids => {
        if (!ids.length) return;
        const suggested = planCategoryLabel({ exerciseIds: ids }, getExercises()), typed = await askName('Name this workout', suggested);
        const plan = planSaveNew(ids, typed || null);
        if (still()) done(plan);
    });
}

// A record as text, to tell if it changed. The keys are sorted: a record that comes back from
// the server can have them in another order.
const programText = x => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
// "+ Add a workout" on the running program's page, for the week that's showing (Joseph, Dec 24:
// it used to jump to the Edit page). Just that week, with a button for the weeks after it too.
let programAdded = null; // the one just added: { id: program, slot, wk }
async function programAddHere(add) {
    const live = activeProgram(), wk = live && programShownWeek(live).wk;
    if (!live) return;
    const before = JSON.stringify(live), had = new Set(getPlans().map(p => p.id)), key = programOpenDayKey;
    programOpenBuilder(programDraftFrom(live));
    const d = programDraft, slot = d.pattern.indexOf(null);
    if (slot >= 0) {
        add();
        const name = (programPlans().find(p => p.id === d.pattern[slot]) || {}).name;
        programWeeks(d).forEach((_, k) => { if (k !== wk) programPutWeek(d, k, slot, null); });
        d.done = programDraftDone(d);
        await programCreateFromDraft(false, true);
        if (programDraft !== d) {
            programAdded = { id: live.id, slot, wk, after: programText(activeProgram()) };
            const mark = programAdded;
            showUndoToast(`${name} added to week ${wk + 1}`, () => {
                if (programAdded !== mark || programText(activeProgram()) !== mark.after) { showToast('The program has changed since.'); return; }
                programAdded = null;
                saveProgram(JSON.parse(before));
                // A ready-made one that came with it goes too.
                if (getPlans().some(p => !had.has(p.id))) savePlans(getPlans().filter(p => had.has(p.id)));
                renderProgramViews();
            });
        }
    }
    if (programDraft === d) { programDraft = null; programView = 'home'; }
    programOpenDayKey = key;
    renderProgramViews();
}
// Just that week, or every week from it on.
function programAddedScope(slot, wk, just) {
    const p = activeProgram();
    if (!p) return;
    const plans = { ...p.weekPlans };
    programWeeks(p).forEach((_, k) => {
        if (k <= wk) return;
        if (just) plans[`${k}-${slot}`] = { exerciseIds: [], off: true, only: true };
        else if ((plans[`${k}-${slot}`] || {}).off) delete plans[`${k}-${slot}`];
    });
    p.weekPlans = plans;
    p.perWeek = programUsualCount(p);
    // Undo of the add still works after this.
    if (programAdded && programAdded.id === p.id && programAdded.slot === slot) programAdded.after = programText(p);
    else programAdded = { id: p.id, slot, wk };
    saveProgram(p);
    renderProgramViews();
}
function programAddedHtml(prog, wk, slot) {
    const extra = programExtraWeek(prog, slot) === wk, added = programAdded && programAdded.id === prog.id && programAdded.slot === slot && programAdded.wk === wk;
    if (wk >= programWeeks(prog).length - 1 || !(extra || added)) return '';
    const pill = (just, words) => `<button type="button" class="bg-option${just === extra ? ' selected' : ''}" data-prog-addscope="${wk},${slot},${just ? 1 : 0}" aria-pressed="${just === extra}">${words}</button>`;
    return `<div class="button-group prog-pills prog-scope" role="group" aria-label="Weeks this is for">${pill(true, `Just week ${wk + 1}`)}${pill(false, `From week ${wk + 1} on`)}</div>`;
}

async function programCreateFromDraft(start = false, quiet = false) {
    const d = programDraft;
    if (!d.pattern.some(Boolean)) { showToast('Add at least one workout.'); programAddOpen = true; renderProgramPane(); return; }
    if (start) {
        const running = activeProgram();
        if (running && !await programAskStartOver((d.name || '').trim() || 'My program', running)) return;
        if (programDraft !== d || programView !== 'builder') return;
    }
    const goals = {};
    const liftIds = programDraftLiftIds(d, programDraftLifts(d));
    liftIds.forEach(id => { goals[id] = programDraftGoals(d, id, exerciseOneRm(id)); });
    let prev = d.editId ? findProgram(d.editId) : null;
    if (d.from) {
        const session = getActiveSession();
        if (session && session.program && session.program.id === d.editId) { showToast(`Finish your workout first, then ${quiet ? 'add' : 'save'} this.`); return; }
        const slots = prev ? programSlots(prev) : [], gone = slots.filter(x => !d.from.includes(x));
        // Trained on another device since, in a week that's gone here.
        if (prev && (prev.done || []).some(x => !d.weekFrom.includes(Math.floor(x.n / slots.length)))) { showToast('You did a workout in a week you removed here. Go back and start this edit again.'); return; }
        const lost = prev ? (prev.done || []).filter(x => !x.skipped && gone.includes(programWeekSlots(prev, Math.floor(x.n / slots.length))[x.n % slots.length])).length : 0;
        if (lost && !await confirmSheet('Save without the removed workout?', `You did it ${calPlural(lost, 'time')}. Those sets stay in your history, but no longer count in this program.`, 'Save')) return;
        if (programDraft !== d) return;
        prev = findProgram(d.editId); // a sync can land while the sheet is open
        if (!prev || prev.status !== 'active') { showToast("This program isn't running anymore."); return; }
    }
    programKeepReady(d);
    const prog = Object.assign({}, prev || {}, {
        id: prev ? prev.id : `prog-${Date.now()}`, name: (d.name || '').trim() || 'My program', status: 'saved',
        phases: d.phases.filter(p => p.weeks > 0), pattern: d.pattern.slice(), liftIds,
    });
    programSetGoals(prog, goals);
    // Only what's in use: names of their own, and changes to weeks that exist.
    const weekCount = programWeeks(prog).length, plans = {};
    Object.entries(d.weekPlans || {}).forEach(([key, set]) => { if (Number(key.split('-')[0]) < weekCount) plans[key] = set; });
    delete prog.dayNames;
    delete prog.dayPlans;
    delete prog.weekPlans;
    if (d.style) prog.style = d.style;
    if ((d.dayNames || []).some(Boolean)) prog.dayNames = d.dayNames.slice();
    if ((d.dayPlans || []).some(Boolean)) prog.dayPlans = JSON.parse(JSON.stringify(d.dayPlans));
    // The same for weeks with their own order; one moved elsewhere while this was open wins.
    if (d.from) {
        const were = JSON.parse(d.orderWere);
        Object.entries(prev.weekOrder || {}).forEach(([wk, order]) => {
            const to = d.weekFrom.indexOf(Number(wk));
            if (to >= 0 && JSON.stringify(were[wk]) !== JSON.stringify(order)) d.weekOrder = { ...d.weekOrder, [to]: order.map(slot => d.from.indexOf(slot)).filter(x => x >= 0) };
        });
    }
    const orders = Object.entries(d.weekOrder || {}).filter(([wk, order]) => Number(wk) < weekCount && order.join() !== programSlots(prog).join());
    delete prog.weekOrder;
    if (orders.length) prog.weekOrder = Object.fromEntries(orders);
    if (d.from) {
        prog.status = 'active';
        // An extended week keeps its last day where it moved to.
        const ends = Object.entries(prev.extended || {}).map(([wk, to]) => [d.weekFrom.indexOf(Number(wk)), to]).filter(([at]) => at >= 0);
        delete prog.extended;
        if (ends.length) prog.extended = Object.fromEntries(ends);
        prog.done = programDraftDone(d);
        delete prog.pins;
        prog.baseline = Object.assign({}, prev.baseline);
        liftIds.forEach(id => { if (!prog.baseline[id]) prog.baseline[id] = Math.round(exerciseOneRm(id)); });
        // A week changed from Up next while this was open wins.
        const were = JSON.parse(d.plansWere);
        Object.entries(prev.weekPlans || {}).forEach(([key, set]) => {
            const [wk, slot] = key.split('-').map(Number), to = d.from.indexOf(slot), at = d.weekFrom.indexOf(wk);
            if (to >= 0 && at >= 0 && programText(were[key]) !== programText(set)) plans[`${at}-${to}`] = set;
        });
    }
    if (Object.keys(plans).length) prog.weekPlans = plans;
    prog.perWeek = programUsualCount(prog); // one round of the workouts = a week
    if (d.from && !programNext(programSchedule(prog))) { showToast('Leave at least one workout to do, or end the program.'); return; }
    const workouts = programDraftWorkouts(d);
    saveProgram(prog);
    programDraft = null;
    programView = 'home';
    programShowLibrary = !d.from;
    if (!d.from) programOpenSavedId = prog.id;
    if (start) programBegin(prog.id);
    renderProgramPane();
    if (d.from || start) renderProgramUpNext();
    if (!start && !quiet) showToast(`${escapeHtml(prog.name)} saved`);
    programOfferWorkouts(workouts);
}

// What a week's workout can go back to: the usual, or an earlier week that differs.
function programDayChoices(prog, wk, slot) {
    const out = [], now = programDay(prog, wk, slot), usual = programDay(prog, wk, slot, true);
    if (usual) out.push({ day: usual, name: 'The usual' });
    for (let w = wk - 1; w >= 0 && out.length < 4; w--) {
        const day = programDay(prog, w, slot);
        if (day && !out.some(o => programSamePlan(prog, slot, o.day, day))) out.push({ day, name: `Same as week ${w + 1}` });
    }
    return out.filter(o => !now || !programSamePlan(prog, slot, o.day, now)).map((o, k) => ({ ...o, key: `was${k}`, sub: programExNames(o.day.exerciseIds, 2) }));
}

// ---- changing the week from its own page ----
// change({ exerciseIds, targets, today }) edits a day in place; the weeks after go along.
// quiet: while typing, so the page isn't drawn again.
function programChangeDay(wk, slot, change, quiet) {
    const prog = activeProgram(), set = prog && programWeekPlan(prog, wk, slot);
    if (!prog || programDoneRecord(prog, wk, slot)) return false;
    const day = programDay(prog, wk, slot) || { exerciseIds: [], planId: prog.pattern[slot] };
    const next = { ...day, exerciseIds: day.exerciseIds.slice(), today: (day.today || []).slice(), name: set && set.name };
    change(next, prog);
    programSetWeekPlan(prog, wk, slot, next, next.only ?? (!!set && !!set.only));
    saveProgram(prog);
    if (!quiet) renderProgramViews();
    return true;
}

// Says a change goes on after this week, with the way to keep it to this one.
// items: [{ id, was }] as in `today`.
function programSayWeek(wk, slot, text, items) {
    const prog = activeProgram(), set = programWeekPlan(prog, wk, slot), week = `week ${wk + 1}`;
    if (wk >= programWeeks(prog).length - 1 || (set && set.only)) { showToast(`${escapeHtml(text)}, just ${week}`); return; }
    showActionToast(`${text} from ${week} on`, `Just Week ${wk + 1}`, () => {
        const ok = programChangeDay(wk, slot, day => {
            const here = items.filter(x => day.exerciseIds.includes(x.id));
            day.today = day.today.filter(x => !here.some(h => h.id === x.id)).concat(here);
        });
        showToast(ok ? `${escapeHtml(text)}, just ${week}` : 'That workout has changed since.');
    });
}

// An exercise out of a workout on the running program's page, from that week on.
function programRemoveInWeek(wk, slot, was) {
    const before = JSON.stringify(activeProgram().weekPlans || {});
    if (!programChangeDay(wk, slot, d => { d.exerciseIds = d.exerciseIds.filter(id => id !== was); })) return;
    const after = programText(activeProgram().weekPlans || {});
    showUndoToast(`${programExName(was)} removed from week ${wk + 1} on`, () => {
        const p = activeProgram();
        if (!p || programText(p.weekPlans || {}) !== after) { showToast('That workout has changed since.'); return; }
        p.weekPlans = JSON.parse(before);
        if (!Object.keys(p.weekPlans).length) delete p.weekPlans;
        saveProgram(p);
        renderProgramViews();
    });
}

function programSwapInWeek(wk, slot, was) {
    const prog = activeProgram(), day = programDay(prog, wk, slot);
    if (!day) return;
    const goals = programDayGoals(prog, slot), goal = goals.includes(was);
    const swap = id => {
        const ok = programChangeDay(wk, slot, d => {
            const at = d.exerciseIds.indexOf(was);
            if (at < 0 || d.exerciseIds.includes(id)) return;
            d.exerciseIds[at] = id;
            d.today = programTodayAfterSwap(d.today, was, id, goals);
        });
        const now = ok && programDay(activeProgram(), wk, slot);
        if (!now || !now.exerciseIds.includes(id)) return;
        const usual = programDay(activeProgram(), wk, slot, true);
        if (usual && usual.exerciseIds.includes(id)) return; // back to what was there
        if ((now.today || []).some(x => x.id === id)) showToast(`${escapeHtml(programExName(id))}, just week ${wk + 1}`);
        else programSayWeek(wk, slot, programExName(id), [{ id, was }]);
    };
    programPickExercises({ title: `Swap ${programExName(was)}`, exclude: day.exerciseIds, single: true, swap: was, note: goal ? `Your goal lift, so a swap is just for week ${wk + 1}.` : '' }, swap);
}

// The circle: done without logging, skipped, or open again.
async function programMark(n) {
    const prog = activeProgram(), s = prog && programSchedule(prog)[n];
    if (!s) return;
    const name = programDayName(prog, s.slot, s.wk);
    const pick = await chooseSheet(name, s.status ? [{ value: 'open', label: s.status === 'done' ? 'Mark as Not Done' : 'Bring It Back' }]
        : [...(programDay(prog, s.wk, s.slot) ? [{ value: 'start', label: 'Start Workout' }] : []), { value: 'done', label: 'Mark as Done' }, { value: 'skip', label: 'Skip This Week' }], s.status === 'done' ? 'The sets you logged stay.' : '');
    const live = activeProgram();
    if (!pick || !live || live.id !== prog.id || programSchedule(live)[n].status !== s.status) return;
    if (pick === 'start') { programStartSession(n); return; }
    if (pick === 'open') programUncount(n);
    else {
        live.done = (live.done || []).concat(pick === 'skip' ? { n, date: todayStr(), skipped: true } : { n, date: todayStr(), sets: 0, prs: 0 });
        programSaveProgress(live);
        showUndoToast(pick === 'skip' ? `${name} skipped` : `${name} done`, () => { programUncount(n); renderProgramViews(); });
    }
    programOpenDayKey = null;
    renderProgramViews();
}

// ---- the builder's workouts ----
// One workout of every week (wk null) or of one week: tap it to open its exercises, the
// arrows swap it (or an exercise in it) for another, the handle moves it. Done ones in a
// running program just show what they were.
const ICON_REPEAT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 0 1 14-4l2 2M20 4v5h-5M20 13a8 8 0 0 1-14 4l-2-2M4 20v-5h5"/></svg>';
const ICON_TURNS = '<svg width="16" height="13" viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="5" cy="17" r="3.2" fill="currentColor"/><circle cx="14" cy="7" r="3.2"/><circle cx="23" cy="17" r="3.2" fill="currentColor"/></svg>';
const ICON_VARIES = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h6"/></svg>';
let programDraftOpen = null; // the open one's slot, whichever week shows

function programDraftCardHtml(d, slot, k, wk, count) {
    const every = wk == null, versions = programVersions(d, slot), version = every && versions.length ? programOpenVersion(versions) : null;
    const key = version ? version.key : `${every ? 'every' : wk},${slot}`, open = programDraftOpen === slot, num = `<span class="prog-order-num">${k + 1}</span>`;
    const at = version && !key.startsWith('every') ? programDraftKey(key).wk : every ? (d.from ? programFromWeek(d, slot) ?? programWeeks(d).length - 1 : null) : wk;
    const off = at != null && programIsOff(d, at, slot), day = at == null ? programDay(d, 0, slot, true) : programDay(d, at, slot);
    const name = off ? 'Off' : at == null ? programDayName(d, slot) : programDayName(d, slot, at);
    const turns = programTurns(d, versions), rec = every ? null : programWeekRecord(d, wk, slot), kind = every ? 'every' : 'week';
    const others = every || rec ? [] : programGroupWeeks(d, slot, wk).filter(x => programVersionSign(d, slot, x) !== programVersionSign(d, slot, wk));
    const text = rec && rec.skipped ? 'Skipped' : off ? 'No workout' : day ? programExNames(day.exerciseIds, rec ? Infinity : 2) : rec ? '' : 'You deleted this workout';
    // Closed, one that alternates has both names.
    const other = every && !open && turns ? versions.map(v => programVersionName(d, slot, v)).find(x => x !== name) : '';
    const label = `<span class="prog-order-name">${escapeHtml(name)}${other ? `<span class="prog-order-other"> / ${escapeHtml(other)}</span>` : ''}${open ? '' : `<span class="prog-muted prog-small">${escapeHtml(text)}${others.length ? `. Not the same in ${programWeeksText(others, 3).toLowerCase()}` : ''}</span>`}</span>`;
    if (rec) return `<div class="log-list-row prog-order-row" data-drag-row="${kind}">${num}${label}</div>`;
    if (every && programRemoving) return `<div class="log-list-row prog-order-row">${num}${label}<button type="button" class="icon-btn danger-btn prog-row-x" data-prog-dayx="${slot}" aria-label="Remove ${escapeHtml(name)}">${ICON_X}</button></div>`;
    let html = `<div class="prog-draft-card" data-drag-row="${kind}" data-draft-card="${key}"><div class="prog-draft-head">`
        + (open && programNaming === key ? num + programNameBoxHtml(key, name) : `<button type="button" class="log-list-row prog-order-row" data-draft-open="${every ? 'every' : wk},${slot}" aria-expanded="${open}">${num}${label}<span class="plan-item-chev${open ? ' open' : ''}">${ICON_CHEVRON}</span></button>`)
        + (open && programNaming === key ? '' : `${off ? '' : `${open ? programPenHtml(key, name) : ''}<button type="button" class="prog-ex-swap" data-draft-swap="${key}" title="Swap workout" aria-label="Swap ${escapeHtml(name)} for another workout">${ICON_SWAP}</button>`}${count > 1 ? dragHandleHtml(name) : ''}`) + `</div>`
        + programRepeatHtml(d, slot, key, versions, turns, open, wk);
    if (!open) return html + `</div>`;
    if (off) return html + `<div class="prog-draft-open"><div class="prog-muted prog-off-note">${programOffLine(d, at)}</div><div class="log-list-links"><button type="button" class="link-btn log-list-link" data-draft-swap="${key}">+ Pick a workout</button></div></div></div>`;
    const ids = day ? day.exerciseIds : [], notes = every ? programGoalNotes(d) : {};
    return html + `<div class="prog-draft-open">` + (others.length ? `<div class="prog-muted prog-small prog-group-note">This is week ${wk + 1}. It's not the same in ${programWeeksText(others, 4).toLowerCase()}, but a change here goes there too.</div>` : '') + programCardBodyHtml('draft', key, ids, d.liftIds || [], id => (notes[id] ? 'Set by its goal' : programSetsText(d, at ?? 0, slot, id, day, every))) + `</div></div>`;
}

// ---- workouts that are the same every week, and ones that aren't ----
// A workout's versions in the weeks still to come: [{ key, weeks }], just one when it
// repeats. key: as for programCard(), what a change to that version goes to.
function programVersions(d, slot) {
    const out = [], every = d.from ? null : programVersionSign(d, slot, null);
    for (let wk = d.from ? programLiveWeek(findProgram(d.editId)) : 0; wk < programWeeks(d).length; wk++) {
        if (programDoneRecord(d, wk, slot)) continue;
        const sign = programVersionSign(d, slot, wk), same = out.find(v => v.sign === sign);
        if (same) same.weeks.push(wk);
        else out.push({ sign, weeks: [wk], key: sign === every ? `every,${slot}` : `${wk},${slot}`, off: sign === 'off' });
    }
    if (out.length === 1 && d.from) out[0].key = `every,${slot}`;
    return out;
}
// What a week's workout is, to tell whether two are the same. wk null: every week's.
function programVersionSign(d, slot, wk) {
    if (wk != null && programIsOff(d, wk, slot)) return 'off';
    const day = wk == null ? programDay(d, 0, slot, true) : programDay(d, wk, slot), name = wk == null ? programDayName(d, slot) : programDayName(d, slot, wk);
    return day ? JSON.stringify([name, day.exerciseIds, day.exerciseIds.map(id => programTargetSign(programPlannedSets(d, slot, day, id, true))), day.turn || 0, programStyleId(d, day) || '']) : '';
}
function programVersionName(d, slot, v) { return v.off ? 'Off' : v.key.startsWith('every') && !d.from ? programDayName(d, slot) : programDayName(d, slot, v.weeks[0]); }
// How many take turns, week by week: 2, 3 or 0.
function programTurns(d, versions) {
    const all = versions.flatMap((v, i) => v.weeks.map(wk => [wk, i])).sort((a, b) => a[0] - b[0]);
    if (versions.length === 2) return (all.length > 2 || programWeeks(d).length === 2) && all.every(([, i], k) => !k || i !== all[k - 1][1]) ? 2 : 0;
    if (versions.length !== 3) return 0;
    const work = programWaveWeeks(d, all.map(([wk]) => wk)), at = Object.fromEntries(all);
    return work.length > 2 && new Set(work.slice(0, 3).map(wk => at[wk])).size === 3 && work.every((wk, k) => at[wk] === at[work[k % 3]]) ? 3 : 0;
}
// Three that take turns do so in the training weeks. A Deload or Test has the first one.
function programWaveWeeks(d, weeks) {
    const types = programWeeks(d).map(w => w.type);
    return weeks.filter(wk => types[wk] !== 'off' && types[wk] !== 'test');
}
// The weeks the open workout is about, when it isn't the same in all of them.
function programLitWeeks(d) {
    const versions = programDraftOpen == null || programRemoving ? [] : programVersions(d, programDraftOpen);
    return versions.length > 1 ? programOpenVersion(versions).weeks : [];
}
// "Weeks 1, 2, 4-6". max: how many to name ("Weeks 1, 3, 5...").
function programWeeksText(weeks, max = Infinity) {
    const runs = weeks.reduce((list, wk) => {
        const last = list[list.length - 1];
        if (last && last[1] === wk - 1) last[1] = wk; else list.push([wk, wk]);
        return list;
    }, []);
    return `Week${weeks.length > 1 ? 's' : ''} ${runs.slice(0, max).map(([a, b]) => (a === b ? a + 1 : b === a + 1 ? `${a + 1}, ${b + 1}` : `${a + 1}-${b + 1}`)).join(', ')}${runs.length > max ? '...' : ''}`;
}
let programVersionKey = null; // the version picked in the open workout
function programMainVersion(versions) { return versions.find(v => v.key.startsWith('every')) || versions.reduce((a, b) => (a.off || (!b.off && b.weeks.length > a.weeks.length) ? b : a), versions[0]); }
function programOpenVersion(versions) { return versions.find(v => v.key === programVersionKey) || programMainVersion(versions); }

// Under its name: how it repeats, a tap to change it. When two take turns, both of them
// with their weeks: a tap or a slide goes to the other one.
function programRepeatHtml(d, slot, key, versions, turns, open, wk) {
    const day = wk == null ? programCard(key).day : programDay(d, wk, slot), flag = day ? programFlagHtml(d, day, key) : '';
    if (versions.reduce((n, v) => n + v.weeks.length, 0) < 2) return flag && `<div class="prog-repeat-row">${flag}</div>`;
    const [icon, words] = versions.length < 2 ? [ICON_REPEAT, 'Weekly'] : turns ? turns === 3 ? [ICON_REPEAT, 'Every 3 weeks'] : [ICON_TURNS, 'Every other week'] : [ICON_VARIES, 'Varies'];
    const now = wk == null ? programOpenVersion(versions) : versions.find(v => v.weeks.includes(wk));
    // The same workout with other sets: its place says which one it is.
    const names = versions.map(v => programVersionName(d, slot, v)), alike = new Set(names).size < names.length;
    return `<div class="prog-repeat-row"><button type="button" class="prog-repeat" data-prog-repeat="${key}" aria-label="${words}. Change how often it's the same">${icon}${words}</button>${flag}</div>`
        + (open && turns ? `<div class="prog-turns${turns === 3 ? ' three' : ''}" role="group" aria-label="Workouts that take turns">${versions.map((v, i) => `<button type="button" class="${v === now ? 'selected' : ''}" data-prog-version="${v.key}" aria-pressed="${v === now}"><b>${alike ? `Week ${i + 1}` : escapeHtml(names[i])}</b><span>${programWeeksText(turns === 3 ? programWaveWeeks(d, v.weeks) : v.weeks, turns === 3 ? 2 : 3).replace(turns === 3 ? /^Weeks? / : '', '')}</span></button>`).join('')}</div>` : '');
}
// What the workout is for, a flag of its own (Joseph, Dec 24): its reps and RPE come from it,
// so a strength program can have one day of more reps. A tap changes it.
const ICON_STYLE_FLAG = '<svg width="12" height="13" viewBox="0 0 22 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 22V3M4 4c5-3 8 3 14 0v10c-6 3-9-3-14 0"/></svg>';
function programFlagHtml(d, day, key) {
    const style = programStyle(d, day), words = style ? style.name : 'Your own sets';
    return `<button type="button" class="prog-repeat" data-prog-flag="${key}" aria-label="${words}. Change what this workout is for">${ICON_STYLE_FLAG}${words}</button>`;
}
async function programAskFlag(key) {
    const { d, draft, day, name } = programCard(key), now = programStyleId(d, day) || 'own';
    const pick = await chooseSheet(`What is ${name} for?`, Object.entries(PROGRAM_STYLES).map(([id, style]) => ({ value: id, label: style.name, sub: `${style.line}${id === now ? ' (now)' : ''}` }))
        .concat(d.style ? [] : { value: 'own', label: 'Your Own Sets', sub: `As in your workouts${now === 'own' ? ' (now)' : ''}` }));
    const card = pick && pick !== now && programCard(key);
    if (!card || card.draft !== draft || card.d.id !== d.id || !card.day) return;
    const saved = programPlans().find(p => p.id === card.day.planId), before = programCardParts(card);
    // Its reps and RPEs are the flag's from here. A rule for the weight, a rest time or a superset stays.
    const keeps = day => Object.fromEntries(day.exerciseIds.map(id => {
        const t = programPlannedSets(card.d, card.slot, day, id, true);
        const keep = pick === 'own' ? planTargetRaw(saved, id) || t : t && (t.add || t.unit === 'pct') && !targetHasRpe(t) ? t : cleanedTarget(t && { ...t, auto: true });
        return [id, keep && JSON.parse(JSON.stringify(keep))];
    }).filter(([, keep]) => keep));
    const targets = keeps(card.day);
    if (!programCardChange(key, (x, _, k) => { x.targets = k == null ? targets : keeps(x); x.style = pick === 'own' ? null : pick; }, true)) return;
    renderProgramViews();
    programUndoCard(card, before, pick === 'own' ? `${name}: your own sets` : `${name} is ${PROGRAM_STYLES[pick].name.toLowerCase()}`);
}
// What a change in a card can touch, as text, and a toast that puts it back.
function programCardParts({ saved, draft }, x) {
    const of = x || saved || (draft ? programDraft : activeProgram());
    return !of ? '' : programText(saved ? { targets: of.targets || {} } : draft ? programDayParts(of) : { weekPlans: of.weekPlans || {} });
}
function programUndoCard(card, before, message) {
    const { d, saved, draft } = card, current = () => (saved ? getPlans().find(p => p.id === saved.id) : draft ? programDraft : activeProgram()), after = programCardParts(card, current());
    showUndoToast(message, () => {
        const x = current();
        if (!x || x.id !== d.id || programCardParts(card, x) !== after) { showToast(`The ${saved ? 'workout' : 'program'} has changed since.`); return; }
        if (saved) { planChange(x.id, day => { day.targets = JSON.parse(before).targets; }); return; }
        Object.assign(x, JSON.parse(before));
        if (!draft) saveProgram(x);
        renderProgramViews();
    });
}
function programOffLine(d, wk) {
    const slots = programSlots(d), here = slots.filter(slot => !programIsOff(d, wk, slot)).length;
    return `No workout here on ${programEditWeek == null ? 'these weeks, so they have' : 'this week, so it has'} ${here} instead of ${slots.length}.`;
}

// How often is it the same?
async function programAskRepeat(key) {
    const d = programDraft, { slot } = programDraftKey(key), still = () => programDraft === d && programView === 'builder';
    const versions = programVersions(d, slot), turns = programTurns(d, versions), wk = programDraftKey(key).wk;
    let from = versions.find(v => v.key === key || (wk != null && v.weeks.includes(wk))) || programMainVersion(versions);
    if (from.off) from = versions.find(v => !v.off) || from; // the one there is
    const name = programVersionName(d, slot, from), weeks = versions.flatMap(v => v.weeks).sort((a, b) => a - b);
    const pick = await chooseSheet(`How often is ${name} the same?`, [
        { value: 'every', label: 'Every Week', sub: versions.length < 2 ? 'As it is now' : `One workout, ${d.from ? 'every week left' : `all ${weeks.length} weeks`}` },
        { value: 'turns', label: 'Every Other Week', sub: turns === 2 ? 'Change what the other weeks have' : 'Two that take turns, or a week without it' },
        ...(programWaveWeeks(d, weeks).length > 2 ? [{ value: 'three', label: 'Every 3 Weeks', sub: turns === 3 ? 'As it is now' : 'Three that take turns, like 5/3/1' }] : []),
        { value: 'varies', label: 'Varies', sub: 'Change any week on its own' },
    ]);
    if (!pick || !still()) return;
    if (pick === 'three') { if (turns !== 3) programSetThree(d, slot, from.key, name); return; }
    if (pick === 'every') { if (versions.length > 1) programSameEveryWeek(from.key); return; }
    if (pick === 'varies') {
        programDraftOpen = slot;
        programEditWeek = programEditWeek ?? from.weeks[0];
        renderProgramPane();
        showToast('Tap a week at the top, then change it.');
        return;
    }
    const start = turns === 2 ? from.weeks[0] : weeks[0], others = weeks.filter(w => (w - start) % 2), slots = programSlots(d);
    // A week has to keep one workout.
    const canOff = others.every(w => slots.some(x => x !== slot && !programIsOff(d, w, x)));
    const what = canOff ? await chooseSheet("What's on the other weeks?", [
        { value: 'plan', label: 'Another Workout', sub: `${name} one week, another the next` },
        { value: 'off', label: 'Nothing', sub: `${calPlural(slots.length, 'workout')} one week, ${slots.length - 1} the next` },
    ]) : 'plan';
    if (!what || !still()) return;
    if (what === 'off') { programSetTurns(d, slot, from.key, others, null, name); return; }
    programPickWorkout(name, programDraftDay(d, programDraftKey(from.key).wk, slot), '', still, plan => programSetTurns(d, slot, from.key, others, plan, name), [], `Which one takes turns with ${name}?`);
}
// "Copy week": the weeks tapped next get what this one has. Their types stay.
let programCopyTo = null; // Set of weeks while picking them
function programCopyHeadHtml(wk) {
    const n = programCopyTo.size;
    return `<div class="prog-copy-head"><h3>Copy week ${wk + 1} to</h3><button type="button" class="link-btn" data-prog-copycancel>Cancel</button>`
        + `<button type="button" class="primary-btn small-btn" data-prog-copygo${n ? '' : ' disabled'}>${n ? `Copy to ${n}` : 'Tap weeks'}</button></div>`;
}
function programCopyWeek() {
    const d = programDraft, from = programEditWeek, to = [...programCopyTo].sort((a, b) => a - b), before = JSON.stringify(programDayParts(d));
    const days = programSlots(d).map(slot => [slot, programIsOff(d, from, slot) ? null : { ...programDay(d, from, slot), today: [], name: programDayName(d, slot, from) }]);
    programCopyTo = null;
    to.forEach(wk => days.forEach(([slot, day]) => { if (!day || day.exerciseIds) programPutWeek(d, wk, slot, day); }));
    renderProgramPane();
    programUndoParts(d, before, `Week ${from + 1} copied to ${programWeeksText(to, 4).toLowerCase()}`);
}
// The workout of `key` every week, and in `others` this plan, or nothing.
function programSetTurns(d, slot, key, others, plan, name) {
    const before = JSON.stringify(programDayParts(d));
    programMakeWeekly(key);
    others.forEach(wk => programPutWeek(d, wk, slot, plan && programFromPicked(plan)));
    programShowWorkout(d, slot);
    programUndoParts(d, before, plan ? `${name} and ${plan.name} take turns` : `${name} is every other week`);
}
// The same workout three times over, each with its own sets to change.
function programSetThree(d, slot, key, name) {
    const before = JSON.stringify(programDayParts(d));
    programMakeWeekly(key);
    const weeks = programWaveWeeks(d, programVersions(d, slot).flatMap(v => v.weeks).sort((a, b) => a - b));
    weeks.forEach((wk, k) => { if (k % 3) programPutWeek(d, wk, slot, { ...programDay(d, wk, slot), name: programDayName(d, slot, wk), turn: k % 3 }); });
    programShowWorkout(d, slot);
    programUndoParts(d, before, `${name}: set up weeks 1, 2 and 3`);
}
// One week's own workout, or none.
function programPutWeek(d, wk, slot, day) {
    if (day) programSetWeekPlan(d, wk, slot, JSON.parse(JSON.stringify(day)), true);
    else d.weekPlans = { ...d.weekPlans, [`${wk}-${slot}`]: { exerciseIds: [], off: true, only: true } };
}
function programShowWorkout(d, slot) {
    programEditWeek = programVersionKey = null;
    programEditAlso = [];
    programDraftOpen = slot;
    renderProgramPane();
}
function programUndoParts(d, before, message) {
    const after = JSON.stringify(programDayParts(d));
    showUndoToast(message, () => {
        if (programDraft !== d || JSON.stringify(programDayParts(d)) !== after) { showToast('The program has changed since.'); return; }
        Object.assign(d, JSON.parse(before));
        if (programView === 'builder') renderProgramViews();
    });
}

// One version in every week still to come.
function programMakeWeekly(key) {
    const { d, slot, day, name } = programCard(key), targets = {};
    day.exerciseIds.forEach(id => { const t = programPlannedSets(d, slot, day, id, true); if (t) targets[id] = JSON.parse(JSON.stringify(t)); });
    d.weekPlans = Object.fromEntries(Object.entries(d.weekPlans || {}).filter(([k]) => { const [wk, x] = k.split('-').map(Number); return x !== slot || programDoneRecord(d, wk, slot); }));
    const from = d.from ? programFromWeek(d, slot) : null;
    if (from != null) programSetWeekPlan(d, from, slot, { ...day, today: [], targets, name }, false);
    else {
        d.pattern = d.pattern.slice();
        d.pattern[slot] = day.planId;
        programDraftSetDay(d, slot, { exerciseIds: day.exerciseIds, targets, style: day.style });
        programRename(`every,${slot}`, name);
    }
}
function programSameEveryWeek(key) {
    const { d, slot, day, name } = programCard(key), before = JSON.stringify(programDayParts(d));
    if (!day) return;
    programMakeWeekly(key);
    programShowWorkout(d, slot);
    programUndoParts(d, before, `${name} is the same every week`);
}

// Workouts that take turns go on taking turns when weeks are added, moved or taken out.
function programTurnsNow(d) {
    return programSlots(d).map(slot => {
        const versions = programVersions(d, slot), turns = programTurns(d, versions);
        // Three: in the order they come up in.
        if (turns === 3) { const first = wk => programWaveWeeks(d, wk.weeks)[0]; versions.sort((a, b) => first(a) - first(b)); }
        return turns ? { slot, days: versions.map(v => ({ sign: v.sign, day: v.off ? null : { ...programDay(d, v.weeks[0], slot), name: programDayName(d, slot, v.weeks[0]) } })) } : null;
    }).filter(Boolean);
}
function programKeepTurns(d, turns) {
    turns.forEach(({ slot, days }) => {
        const all = programVersions(d, slot).flatMap(v => v.weeks).sort((a, b) => a - b), weeks = days.length === 3 ? programWaveWeeks(d, all) : all;
        const first = days.findIndex(x => x.sign === programVersionSign(d, slot, weeks[0]));
        all.forEach(wk => {
            const k = weeks.indexOf(wk), want = days[k < 0 ? Math.max(0, days.findIndex(x => x.day && !x.day.turn)) : (Math.max(0, first) + k) % days.length];
            if (programVersionSign(d, slot, wk) !== want.sign) programPutWeek(d, wk, slot, want.day);
        });
    });
}

// A week on the strip: a tap picks it, more taps pick more, and what changes under them goes to
// all of them (Joseph, Dec 24). A second tap lets it go; with none left it's every week again.
function programTapWeek(wk) {
    const now = programOpenWeeks(), next = (now.includes(wk) ? now.filter(k => k !== wk) : now.concat(wk)).sort((a, b) => a - b);
    programVersionKey = null;
    programEditWeek = next.length ? next[0] : null;
    programEditAlso = next.slice(1);
}
function programOpenWeeks() { return programEditWeek == null ? [] : [programEditWeek, ...programEditAlso].sort((a, b) => a - b); }
// What was finished or skipped can't change.
function programWeekRecord(d, wk, slot) {
    const slots = programWeekSlots(d, wk), n = wk * slots.length + slots.indexOf(slot);
    return (d.done || []).find(x => x.n === n) || null;
}
// The open week a workout's card is about: the first one that still has it to do.
function programCardWeek(d, slot) {
    const weeks = programOpenWeeks(), left = weeks.filter(k => !programWeekRecord(d, k, slot));
    return left.find(k => !programIsOff(d, k, slot)) ?? left[0] ?? programEditWeek;
}
// The other open weeks a change to that card goes to. One that's off stays off.
function programGroupWeeks(d, slot, wk) {
    const off = programIsOff(d, wk, slot);
    return wk == null ? [] : programOpenWeeks().filter(k => k !== wk && !programWeekRecord(d, k, slot) && (off || !programIsOff(d, k, slot)));
}
// Changing a few weeks leaves the others alone: a change that went on after one of them now
// starts in the week after it.
function programKeepAfter(d, slot, weeks) {
    weeks.forEach(k => {
        const set = programWeekPlan(d, k, slot);
        if (!set || set.only) return;
        const { today, name, ...rest } = set, plans = { ...d.weekPlans, [`${k}-${slot}`]: { ...set, only: true } };
        for (let w = k + 1; w < programWeeks(d).length; w++) {
            const own = programWeekPlan(d, w, slot);
            if (own && own.only) continue;
            if (!own) plans[`${w}-${slot}`] = { ...rest, ...(name && !today ? { name } : {}), exerciseIds: programCarry(set.exerciseIds, today) };
            break;
        }
        d.weekPlans = plans;
    });
}
// A list with what it shares with `order` in that order, the rest where it is.
function programLikeOrder(list, order) {
    const shared = order.filter(id => list.includes(id));
    return list.map(id => (shared.includes(id) ? null : id)).map(id => id ?? shared.shift());
}

const programDraftKey = key => { const [wk, slot, ...id] = key.split(','); return { wk: wk === 'every' ? null : wk === 'saved' ? wk : Number(wk), slot: wk === 'saved' ? slot : Number(slot), id: id.join(',') }; };

// What a workout holds every week, kept in the program; the saved one doesn't change.
function programDraftSetDay(d, slot, day) {
    const saved = programPlans().find(p => p.id === d.pattern[slot]), own = { exerciseIds: day.exerciseIds };
    if (day.targets && Object.keys(day.targets).length) own.targets = day.targets;
    if (day.style && day.style !== d.style) own.style = day.style;
    const same = saved && programSamePlan(d, slot, { ...own, targets: own.targets || {}, planId: saved.id },
        { exerciseIds: saved.exerciseIds, planId: saved.id, targets: saved.targets || {} });
    d.dayPlans = d.dayPlans || PROGRAM_DOW.map(() => null);
    d.dayPlans[slot] = same ? null : own;
}

// Whether a change stays in its week: as that week's was, else it does when a week is open.
function programStaysInWeek(d, wk, slot) {
    const set = wk != null && programWeekPlan(d, wk, slot);
    return set ? !!set.only : wk != null && programEditWeek != null;
}

// change(day) edits a workout in place: every week's, one week's, or a version's. With several
// weeks open it's called for each of the others too, as change(day, null, that week).
function programDraftChange(wk, slot, change, quiet) {
    const d = programDraft, known = new Set(getExercises().map(e => e.id)), at = wk ?? (d.from ? programFromWeek(d, slot) : null);
    if (wk == null && d.from && at == null) { showToast('This one is done for every week.'); return false; }
    const was = programDraftDay(d, wk, slot), kin = was && programEditWeek == null ? programSameList(d, wk, slot, was.exerciseIds) : [];
    const group = programGroupWeeks(d, slot, wk);
    if (group.length) programKeepAfter(d, slot, [wk, ...group].sort((a, b) => a - b));
    if (at == null) {
        const plan = programDayPlan(d, slot), next = { exerciseIds: plan ? plan.exerciseIds.filter(id => known.has(id)) : [], targets: plan && plan.targets, style: plan && plan.style };
        change(next);
        programDraftSetDay(d, slot, next);
    } else {
        const others = group.map(k => {
            const day = programDay(d, k, slot);
            return day && [k, { ...day, exerciseIds: day.exerciseIds.slice(), today: (day.today || []).slice(), name: (programWeekPlan(d, k, slot) || {}).name }];
        }).filter(Boolean);
        const set = programWeekPlan(d, at, slot), day = programDay(d, at, slot) || { exerciseIds: [], planId: d.pattern[slot] };
        const next = { ...day, exerciseIds: day.exerciseIds.slice(), today: (day.today || []).slice(), name: set && set.name };
        const alike = programAlikeWeeks(d, wk, slot);
        change(next);
        const only = group.length > 0 || (next.only ?? programStaysInWeek(d, wk, slot));
        others.forEach(([k, x]) => {
            change(x, null, k);
            if (x.exerciseIds.length) programSetWeekPlan(d, k, slot, JSON.parse(JSON.stringify(x)), true);
        });
        [at, ...alike.filter(k => k !== at)].forEach(k => programSetWeekPlan(d, k, slot, JSON.parse(JSON.stringify(next)), k === at ? only : !!programWeekPlan(d, k, slot).only));
    }
    const now = programDraftDay(d, wk, slot);
    if (now && now.exerciseIds.join() !== was?.exerciseIds.join()) {
        kin.forEach(k => {
            const set = k == null ? programDayPlan(d, slot) : programWeekPlan(d, k, slot);
            if (k == null) programDraftSetDay(d, slot, { exerciseIds: now.exerciseIds.slice(), targets: set.targets, style: set.style });
            else programSetWeekPlan(d, k, slot, { ...programDay(d, k, slot), exerciseIds: now.exerciseIds.slice(), name: set && set.name }, true);
        });
    }
    programTidyWeeks(d, slot);
    if (!quiet) renderProgramPane();
    return true;
}
// Every 3 weeks: the others with the same exercises, so one added or swapped is in all three.
// Only their sets differ. null: what's in the program for every week.
function programSameList(d, wk, slot, ids) {
    if (!Object.entries(d.weekPlans || {}).some(([key, set]) => set.turn && Number(key.split('-')[1]) === slot)) return [];
    const here = wk ?? (d.from ? programFromWeek(d, slot) : null), key = `every,${slot}`;
    return programVersions(d, slot).filter(v => !v.off && (here == null ? v.key !== key : !v.weeks.includes(here)) && programDay(d, v.weeks[0], slot).exerciseIds.join() === ids.join())
        .flatMap(v => (v.key === key && !d.from ? [null] : v.weeks));
}
// The weeks a change to a version goes to: the ones with a plan of their own.
function programAlikeWeeks(d, wk, slot) {
    if (wk == null || programEditWeek != null) return [];
    return (programVersions(d, slot).find(v => v.weeks.includes(wk)) || { weeks: [] }).weeks.filter(k => k === wk || programWeekPlan(d, k, slot));
}
function programDraftSay(wk, slot, name) {
    if (wk != null && programEditAlso.length) { showToast(`${escapeHtml(name)}, ${programWeeksText([wk, ...programGroupWeeks(programDraft, slot, wk)].sort((a, b) => a - b), 4).toLowerCase()}`); return; }
    const shown = wk != null && programEditWeek == null && programVersions(programDraft, slot).find(v => v.weeks.includes(wk));
    if (shown) { showToast(`${escapeHtml(name)}, ${programWeeksText(shown.weeks, 3).toLowerCase()}`); return; }
    const set = wk != null && programWeekPlan(programDraft, wk, slot), from = wk == null && programDraft.from ? programFromWeek(programDraft, slot) : set && !set.only ? wk : null;
    showToast(`${escapeHtml(name)}, ${from != null ? `from week ${from + 1} on` : wk == null ? 'every week' : `just week ${wk + 1}`}`);
}
// The exercise list in place of the page: opts as for openPickPage(), with done(ids or id).
let programPicking = false;
function programPickExercises(opts, done) {
    const saved = !document.getElementById('log-plan-picker').classList.contains('hidden'), id = saved ? 'plan-pick' : 'prog-day-pick';
    const pane = document.getElementById('program-pane'), main = document.querySelector('main'), back = main.scrollTop;
    if (!saved) {
        if (programView === 'builder') programSyncDraftInputs();
        programPicking = true;
        pane.innerHTML = '<div id="prog-day-pick"></div>';
        initPickPage(id);
    }
    const close = () => { closePickPage(id); if (saved) renderPlanList(); else renderProgramPane(); main.scrollTop = back; };
    openPickPage(id, { onPick: ex => { close(); done(ex); }, onCancel: close, onDone: () => { close(); done(opts.ticked); }, ...opts });
}

function programDraftRemoveExercise(wk, slot, was) {
    const d = programDraft, before = JSON.stringify([d.weekPlans, d.dayPlans]);
    if (!programDraftChange(wk, slot, x => { x.exerciseIds = x.exerciseIds.filter(id => id !== was); })) return;
    const after = JSON.stringify([d.weekPlans, d.dayPlans]);
    showUndoToast(`${programExName(was)} removed${wk == null || programEditWeek == null ? '' : ` from ${programWeeksText([wk, ...programGroupWeeks(d, slot, wk)].sort((a, b) => a - b), 4).toLowerCase()}`}`, () => {
        if (programDraft !== d || JSON.stringify([d.weekPlans, d.dayPlans]) !== after) { showToast('The program has changed since.'); return; }
        [d.weekPlans, d.dayPlans] = JSON.parse(before);
        if (programView === 'builder') renderProgramViews();
    });
}

function programDraftSwapExercise(wk, slot, was) {
    const d = programDraft, day = programDraftDay(d, wk, slot), goals = wk == null ? [] : programDayGoals(d, slot), goal = goals.includes(was);
    if (!day) return;
    const swap = id => {
        if (programDraft !== d || programView !== 'builder') return;
        const ok = programDraftChange(wk, slot, x => {
            const at = x.exerciseIds.indexOf(was);
            if (at < 0 || x.exerciseIds.includes(id)) return;
            x.exerciseIds[at] = id;
            if (wk != null) x.today = programTodayAfterSwap(x.today, was, id, goals);
        });
        if (!ok) return;
        programDraftSay(wk, slot, programExName(id));
    };
    programPickExercises({ title: `Swap ${programExName(was)}`, exclude: day.exerciseIds, single: true, swap: was, note: goal ? `Your goal lift, so a swap is just for ${programEditAlso.length ? 'these weeks' : `week ${wk + 1}`}.` : '' }, swap);
}

function programDraftDay(d, wk, slot) {
    const at = wk ?? (d.from ? programFromWeek(d, slot) : null);
    return at == null ? programDay(d, 0, slot, true) : programDay(d, at, slot);
}

// The arrows on a workout: another saved one in its place, or a new one.
// A saved workout, or a new one, in place of `day`; done(plan) gets it back on this page.
// choices: what this week's could go back to, first (programDayChoices()).
async function programPickWorkout(name, day, sub, still, done, choices = [], title = `Swap ${name}`) {
    const plans = programPlans().filter(p => p.exerciseIds.length && !(day && p.exerciseIds.join() === day.exerciseIds.join()));
    const pick = await chooseSheet(title, choices.map(c => ({ value: c.key, label: c.name, sub: c.sub })).concat(plans.map(p => ({ value: p.id, label: p.name, sub: programExNames(p.exerciseIds, 2) })), { value: 'new', label: '+ New Workout' }), sub);
    if (!pick || !still()) return;
    const back = choices.find(c => c.key === pick);
    if (back) { done({ ...back.day, id: back.day.planId, name: back.name }); return; }
    if (pick !== 'new') {
        const plan = programPlans().find(p => p.id === pick);
        if (plan) done(plan);
        return;
    }
    programNewWorkout(still, done);
}

// A saved workout brings its own sets; one from another week keeps that week's.
function programFromPicked(plan) {
    const day = { exerciseIds: programKnown(plan.exerciseIds), planId: plan.id };
    if (plan.planId && plan.targets) day.targets = plan.targets;
    return day;
}

function programDraftSwapWorkout(wk, slot) {
    const d = programDraft, day = programDraftDay(d, wk, slot), at = wk ?? (d.from ? programFromWeek(d, slot) : null), name = at == null ? programDayName(d, slot) : programDayName(d, slot, at);
    if (wk == null && d.from && at == null) { showToast('This one is done for every week.'); return; }
    const group = programGroupWeeks(d, slot, wk), alike = group.length ? [wk, ...group].sort((a, b) => a - b) : programAlikeWeeks(d, wk, slot), off = at != null && programIsOff(d, at, slot);
    programPickWorkout(name, day, wk == null ? '' : alike.length ? `For ${programWeeksText(alike, 6).toLowerCase()}` : `Just for week ${wk + 1}`, () => programDraft === d && programView === 'builder', plan => {
        if (group.length) {
            programKeepAfter(d, slot, alike);
            alike.forEach(k => programSetWeekPlan(d, k, slot, programFromPicked(plan), true));
        } else if (at != null) [at, ...alike.filter(k => k !== at)].forEach(k => programSetWeekPlan(d, k, slot, programFromPicked(plan), k === at ? programStaysInWeek(d, wk, slot) : !!programWeekPlan(d, k, slot).only));
        else {
            // Weeks planned from the old one still belong to it.
            Object.entries(d.weekPlans || {}).forEach(([key, set]) => { if (Number(key.split('-')[1]) === slot && !set.planId) d.weekPlans[key] = { ...set, planId: d.pattern[slot] }; });
            d.pattern[slot] = plan.id;
            if (d.dayPlans) d.dayPlans[slot] = null;
            if (d.dayNames) d.dayNames[slot] = null;
        }
        programTidyWeeks(d, slot);
        renderProgramPane();
        programDraftSay(wk, slot, plan.name);
    }, wk == null || alike.length ? [] : programDayChoices(d, wk, slot), off ? 'Pick a workout' : undefined);
}

// The same from the running program's page: for that week, with a button for the weeks after it too.
function programSwapWorkoutInWeek(wk, slot) {
    const prog = activeProgram(), day = programDay(prog, wk, slot);
    const swap = (plan, only) => {
        const p = activeProgram();
        if (!p || p.id !== prog.id || programDoneRecord(p, wk, slot)) return false;
        programSetWeekPlan(p, wk, slot, programFromPicked(plan), only);
        saveProgram(p);
        renderProgramViews();
        return true;
    };
    programPickWorkout(programDayName(prog, slot, wk), day, `For week ${wk + 1}`, () => !!activeProgram() && activeProgram().id === prog.id, plan => {
        if (!swap(plan, true)) return;
        if (wk >= programWeeks(prog).length - 1) { showToast(`${escapeHtml(plan.name)}, just week ${wk + 1}`); return; }
        showActionToast(`${plan.name}, just week ${wk + 1}`, `From Week ${wk + 1} On`, () => {
            showToast(swap(plan, false) ? `${escapeHtml(plan.name)} from week ${wk + 1} on` : 'That workout has changed since.');
        });
    }, programDayChoices(prog, wk, slot));
}

// ---- workouts changed or renamed in a program, for the Workouts list ----
// [{ name, exerciseIds, targets }] of every week's workouts, then the weeks that have their own.
function programDraftWorkouts(d) {
    const out = [], add = (slot, day, name) => {
        if (!day) return;
        const targets = {};
        day.exerciseIds.forEach(id => { const t = programPlannedSets(d, slot, day, id, true); if (t) targets[id] = t; });
        out.push({ name, exerciseIds: day.exerciseIds, targets });
    };
    programSlots(d).forEach(slot => {
        const at = d.from ? programFromWeek(d, slot) : null;
        if (!d.from || at != null) add(slot, programDraftDay(d, null, slot), at == null ? programDayName(d, slot) : programDayName(d, slot, at));
        for (let wk = 0; wk < programWeeks(d).length; wk++) if (programWeekPlan(d, wk, slot) && !programDoneRecord(d, wk, slot)) add(slot, programDay(d, wk, slot), programDayName(d, slot, wk));
    });
    return out;
}
// The name and the exercises, in any order.
const programWorkoutSign = w => JSON.stringify([w.name.trim().toLowerCase(), [...w.exerciseIds].sort()]);
let programWorkoutsBefore = new Set(); // as they were when the program was opened

// After saving: ones that are neither a saved workout nor as they were before.
async function programOfferWorkouts(list) {
    const has = new Set(getPlans().map(programWorkoutSign)), names = new Set(getPlans().map(p => p.name.toLowerCase())), seen = new Set(), fresh = [];
    list.forEach(w => {
        const sign = programWorkoutSign(w);
        if (programWorkoutsBefore.has(sign) || has.has(sign) || seen.has(sign)) return;
        seen.add(sign);
        let name = w.name.trim();
        for (let n = 2; names.has(name.toLowerCase()); n++) name = `${w.name.trim()} ${n}`;
        names.add(name.toLowerCase());
        fresh.push({ ...w, name });
    });
    if (!fresh.length) return;
    const one = fresh.length === 1, uid = currentUser && currentUser.uid;
    const pick = await chooseSheet(one ? `Add ${fresh[0].name} to your workouts?` : 'Add these to your workouts?', [{ value: 'add', label: one ? 'Add as a New Workout' : `Add ${fresh.length} New Workouts` }],
        `${one ? '' : `${fresh.map(w => w.name).join(', ')}. `}You changed ${one ? 'it' : 'them'} in this program. Your saved workouts stay as they are.`, 'Only in This Program');
    if (pick !== 'add' || !currentUser || currentUser.uid !== uid) return;
    const now = Date.now();
    savePlans(getPlans().concat(fresh.map((w, k) => {
        const plan = { id: `plan-${now + k}`, name: w.name, exerciseIds: [...w.exerciseIds] };
        if (Object.keys(w.targets).length) plan.targets = copyPlanTargets(w.targets);
        return plan;
    })));
    showToast(one ? `${escapeHtml(fresh[0].name)} added to your workouts` : `${fresh.length} workouts added`);
}

// ---- running program: one week at a time ----
const ICON_CHECK_SMALL = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5 12.5 10 17 19 7"/></svg>';

// From the Log's Up next card: that workout, open on the program's page.
async function programGoToDay(key) {
    if (programView === 'builder' && programDraft) {
        if (JSON.stringify(programDraft) !== programDraftStart && !await confirmSheet('Leave without saving?', 'What you changed in the program you have open is lost.', 'Leave')) return;
        programDropDraft();
    }
    programView = 'home';
    programShowLibrary = false;
    programOpenWeek = null;
    programOpenDayKey = key;
    showWorkoutPane('program');
}

// The week being looked at: the one tapped, else the one you're in.
function programShownWeek(prog) {
    const weeks = programWeeks(prog), next = programNext(programSchedule(prog)), now = next ? next.wk : weeks.length - 1;
    return { now, wk: programOpenWeek != null && programOpenWeek < weeks.length ? programOpenWeek : now };
}

// What's special about a week, in one line, or ''.
function programWeekLine(prog, wk) {
    const weeks = programWeeks(prog), w = weeks[wk], lifts = prog.liftIds || [];
    if (w.type === 'off') return 'Deload: an easy week, fewer sets';
    if (w.type === 'test') return !lifts.length ? 'Test week' : wk > 0 ? 'Test: try for your strength goal' : 'Test: find your starting max';
    const top = (k, id) => {
        const slot = programSlots(prog).find(x => programDayGoals(prog, x).includes(id));
        const t = slot == null ? null : programDayTarget(prog, { type: weeks[k].type, i: weeks[k].i, wk: k }, id, null);
        return t ? Math.max(0, ...t.sets.map(s => s.weight || 0)) : 0;
    };
    let before = wk - 1;
    while (before >= 0 && weeks[before].type !== w.type) before--;
    const up = before < 0 ? [] : lifts.filter(id => top(before, id) && top(wk, id) > top(before, id));
    return up.length === 1 ? `${programExName(up[0])} goes up to ${top(wk, up[0])}` : up.length ? 'Your goal lifts go up' : '';
}

// An exercise's sets in a week, in short: planned, else the ones from last time.
// every: as planned, without what the week's type does to it.
function programSetsText(prog, wk, slot, exerciseId, day, every = false) {
    const w = programWeeks(prog)[wk], s = { type: w.type, i: w.i, wk };
    const shape = target => programExTarget(prog, { ...s, every }, day, exerciseId, target);
    const planned = shape(day ? programPlannedSets(prog, slot, day, exerciseId) : null);
    // Only a goal lift has weights in the program.
    const weights = (prog.liftIds || []).includes(exerciseId);
    const get = id => (day ? programPlannedSets(prog, slot, day, id, true) : null), more = weights ? '' : planToolsText(get(exerciseId), day && supersetWith(day.exerciseIds, exerciseId, get));
    if (planned) return planTargetSummary(planned, weights) + more;
    if ((getExercises().find(e => e.id === exerciseId) || {}).category === getCardioCategory()) return '';
    const sets = lastTimeSets(exerciseId, '9999', programDeloadDates(prog));
    return sets.length ? planTargetSummary(shape({ unit: 'lb', sets, fromLast: true }), weights) + more : 'Not done yet' + more;
}

// ---- changing a workout right in its card ----
// Everything happens in the open workout, here and in the builder (Joseph, Dec 24):
// tap an exercise for its sets, the pen for its name. Nothing opens another page
// but the lists to pick from.
const PROGRAM_TYPING = '.prog-ex-sets input, .prog-name-box';

// The workout a card is about, by its key ("wk,slot", "every,slot" in the builder, or
// "saved,its id" in the Workouts list).
// at: the week it's shown as, or null for every week of a new program.
function programCard(key) {
    const { wk, slot } = programDraftKey(key), draft = programView === 'builder', d = draft ? programDraft : activeProgram();
    if (wk === 'saved') return planCard(slot);
    if (!d) return null;
    const at = wk ?? (d.from ? programFromWeek(d, slot) : null);
    return { d, draft, wk, slot, at, day: at == null ? programDay(d, 0, slot, true) : programDay(d, at, slot), name: at == null ? programDayName(d, slot) : programDayName(d, slot, at) };
}
function programCardChange(key, change, quiet) {
    const { wk, slot } = programDraftKey(key);
    if (wk === 'saved') return planChange(slot, change, quiet);
    return programView === 'builder' ? programDraftChange(wk, slot, change, quiet) : programChangeDay(wk, slot, change, quiet);
}

// An open workout's exercises and what's under them. kind: 'draft', 'prog' or 'saved' (the
// Workouts list), for the buttons.
function programCardBodyHtml(kind, key, ids, goals, text) {
    const card = programCard(key);
    const rows = ids.map(id => {
        const name = programExName(id), sets = programSetsEdit && programSetsEdit.key === key && programSetsEdit.id === id;
        if (programNaming === `${key},${id}`) return `<div class="prog-ex"><input type="text" class="prog-name-box" data-prog-exname="${id}" value="${escapeHtml(name)}" autocomplete="off" enterkeyhint="done" aria-label="Exercise name"></div><div class="prog-muted prog-small prog-name-note">Its new name shows everywhere in the app.</div>`;
        const label = `<span>${escapeHtml(name)}${goals.includes(id) ? '<span class="prog-tag">Goal</span>' : ''}</span>${sets ? '' : `<span class="prog-muted prog-small">${escapeHtml(text(id))}</span>`}`;
        const cardio = (getExercises().find(e => e.id === id) || {}).category === getCardioCategory();
        return `<div data-drag-row="ex"><div class="prog-ex">` + (cardio ? `<span class="prog-ex-main">${label}</span>` : `<button type="button" class="prog-ex-main" data-prog-exsets="${key},${id}" aria-expanded="${!!sets}" aria-label="${escapeHtml(name)}, edit sets">${label}</button>`)
            + programPenHtml(`${key},${id}`, name)
            + `<button type="button" class="prog-ex-swap" data-${kind}-exswap="${key},${id}" title="Swap exercise" aria-label="Swap ${escapeHtml(name)}">${ICON_SWAP}</button>`
            // The last one stays: a workout can't be empty.
            + (ids.length > 1 ? `<button type="button" class="icon-btn danger-btn prog-ex-x" data-${kind}-exremove="${key},${id}" title="Remove exercise" aria-label="Remove ${escapeHtml(name)}">${ICON_X}</button>` + dragHandleHtml(name) : '') + `</div>`
            + (sets ? programSetsHtml(card, id) : '') + `</div>`;
    }).join('');
    const link = (attr, words) => `<button type="button" class="link-btn log-list-link" ${attr}>${words}</button>`;
    const all = programSetAll && programSetAll.key === key, canAll = programSetAllIds(card).length > 0;
    return `<div>${rows}</div>` + (all && canAll ? programSetAllHtml(key, card) : '') + (card.saved ? planInProgramHtml(card.saved.id) : programScopeHtml(key, card))
        + `<div class="log-list-links">${link(`data-prog-exadd="${key}"`, '+ Add')}${canAll ? link(`data-prog-setall="${key}" aria-expanded="${!!all}"`, 'Reps / RPE') : ''}${ids.length ? link(`data-prog-savecopy="${key}"`, 'Save as new') : ''}${card.saved ? `<button type="button" class="link-btn log-list-link danger-text" data-delete="${card.saved.id}">Delete</button>` : ''}</div>`;
}
function programPenHtml(key, name) { return `<button type="button" class="icon-btn prog-pen" data-prog-pen="${key}" title="Change the name" aria-label="Change the name ${escapeHtml(name)}">${ICON_PENCIL}</button>`; }
function programNameBoxHtml(key, name) { return `<input type="text" class="prog-name-box prog-name-main" data-prog-namebox="${key}" value="${escapeHtml(name)}" autocomplete="off" enterkeyhint="done" aria-label="Workout name">`; }

// A week changed from the usual: whether the weeks after go along.
function programScopeHtml(key, { d, draft, wk, slot }) {
    const set = wk != null && programWeekPlan(d, wk, slot), added = !draft && wk != null ? programAddedHtml(d, wk, slot) : '';
    if (added) return added;
    if (!set || (draft && (programEditWeek == null || programEditAlso.length || programTurns(d, programVersions(d, slot)))) || wk >= programWeeks(d).length - 1) return '';
    const just = programJustThisWeek(d, wk, slot, set), pill = (v, on, words) => `<button type="button" class="bg-option${on ? ' selected' : ''}" data-prog-scope="${key},${v}" aria-pressed="${on}">${words}</button>`;
    return `<div class="button-group prog-pills prog-scope" role="group" aria-label="Weeks this is for">${pill(1, just, `Just week ${wk + 1}`)}${pill(0, !just, `From week ${wk + 1} on`)}</div>`;
}
function programJustThisWeek(d, wk, slot, set) {
    if (set.only || !set.today) return !!set.only;
    const usual = programDay(d, wk, slot, true);
    return !!usual && programSamePlan(d, slot, { ...programDay(d, wk, slot), exerciseIds: programCarry(set.exerciseIds, set.today) }, usual);
}
function programSetScope(key, only) {
    programCardChange(key, day => {
        day.only = only;
        if (!only) day.today = [];
    });
}

// An exercise's sets as they open to change: t is what's typed, week the grey numbers.
function programEditSets({ d, wk, slot, at, day, saved }, id) {
    let t = programPlannedSets(d, slot, day, id);
    const more = programPlannedSets(d, slot, day, id, true) || {};
    // As that week does them. A style's own sets are grey: its numbers, until something is typed.
    const s = wk == null ? { every: true, wk: 0 } : { ...programWeeks(d)[wk], wk }, usual = saved ? programDefaultTarget(saved, id) : programExTarget(d, s, day, id, null);
    const styled = !targetHasRule(t) && targetHasRpe(usual) ? usual : null, byWeek = !!t && t.byWeek && targetHasRpe(usual);
    if (t && wk != null) t = programDayTarget(d, s, id, t);
    t = styled ? { unit: 'lb', auto: true, sets: styled.sets.map(x => ({ weight: null, reps: null, ...(x.warmup ? { warmup: true } : {}) })) } : t ? cleanedTarget(t) || blankTarget() : blankTarget();
    if (byWeek) t.sets.forEach(x => { delete x.rpe; });
    if (more.rest) t.rest = more.rest;
    if (more.with) t.with = more.with;
    const greys = ({ sets, rpeText }) => ({ rpeText, warm: [50, sets.find(x => x.warmup).reps], work: sets.filter(x => !x.warmup).map(x => [75, x.reps, x.rpe, x.repsMax]) });
    return { t, week: targetHasRpe(usual) ? greys(usual) : at == null ? undefined : programSuggestSets(programWeeks(d)[at]) };
}
// What's kept of them. Once something is typed, the grey numbers count for the boxes left
// empty. With no RPE typed it stays the program's own, week by week (byWeek).
function programOwnSets({ d, wk, day }, { t, week }) {
    const grey = suggestedRpeSets(t.sets, week), ruled = t.add || t.unit === 'pct';
    const own = cleanedTarget({ ...t, sets: t.sets.map((s, i) => (s.drop ? s : { ...s, reps: s.reps ?? grey[i].reps, repsMax: s.reps != null ? s.repsMax : s.repsMax ?? grey[i].repsMax, rpe: s.rpe ?? (s.weight != null ? null : grey[i].rpe) })) });
    if (!own || !own.sets.length) return own;
    if (programStyle(d, day) && !ruled && t.sets.every(s => s.warmup || s.rpe == null)) own.byWeek = true;
    if (wk != null && programWeeks(d)[wk].type === 'off') own.week = wk; // typed for a Deload: not halved again
    return own;
}
// own: { [exercise id]: its new sets }
// order (optional): the workout's exercises in another order.
function programPutSets(key, { d, wk, slot, day }, own, order = null) {
    const targets = {}, first = !programWeekPlan(d, wk, slot);
    day.exerciseIds.forEach(id => {
        const t = id in own ? own[id] : programPlannedSets(d, slot, day, id, true);
        if (t) targets[id] = JSON.parse(JSON.stringify(t));
    });
    return programCardChange(key, (next, _, k) => {
        if (k != null) { // another of the open weeks: the same new sets, for the ones it has
            const sets = {};
            next.exerciseIds.forEach(id => {
                const t = id in own ? own[id] : programPlannedSets(d, slot, next, id, true);
                if (!t) return;
                sets[id] = JSON.parse(JSON.stringify(t));
                if (!(id in own)) return;
                delete sets[id].week;
                if (programWeeks(d)[k].type === 'off') sets[id].week = k;
            });
            next.targets = sets;
            if (order) next.exerciseIds = programLikeOrder(next.exerciseIds, order);
            return;
        }
        if (order) next.exerciseIds = order;
        next.targets = targets;
        if (first && wk != null && programWeeks(d)[wk].type === 'off') next.only = true; // light sets aren't for the weeks after
    }, true);
}

// What a tap does to the open sets, "Reps / RPE" and names of a card, in a program or the
// Workouts list; true when that's all it does. closes: it goes somewhere else.
function programTapSets(d, closes) {
    if (d.progExsets) { const { wk, slot, id } = programDraftKey(d.progExsets); programToggleSets(`${wk ?? 'every'},${slot}`, id); }
    else if (d.progSetall) { const same = programSetAll && programSetAll.key === d.progSetall; programCloseSets(); programSetAll = same ? null : { key: d.progSetall }; }
    else if (closes) programCloseSets();
    else programSaveSets();
    programNaming = d.progPen || null;
    return !!(d.progExsets || d.progSetall || d.progPen || d.progWeights);
}
function programFocusName(pane, all) {
    const box = pane.querySelector('.prog-name-box');
    if (!box) return;
    box.focus();
    box.setSelectionRange(all ? 0 : box.value.length, box.value.length);
}
// Typing in the cards of a page.
function programWireCards(pane) {
    pane.addEventListener('focusout', programLeaveBox);
    pane.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        if (e.target.matches('.prog-name-box')) e.target.blur();
        else if (e.target.matches('[data-prog-all]')) pane.querySelector('[data-prog-setallgo]').click();
    });
    pane.addEventListener('input', e => {
        const field = e.target.dataset.progAll;
        if (!field || !programSetAll) return;
        programSetAll[field] = parsePlanNum(e.target.value);
        if (field === 'reps') pane.querySelector('[data-prog-all="repsMax"]').placeholder = ''; // one number is the target
    });
}

// Tap an exercise: its sets open under it, saved as you type.
function programToggleSets(key, id) {
    const was = programSetsEdit, card = programCard(key);
    programCloseSets();
    if (!card || !card.day || (was && was.key === key && was.id === id)) return;
    programSetsEdit = { key, id, ...programEditSets(card, id) };
    programSetsEdit.weights = !!card.saved && programSetsEdit.t.sets.some(s => s.weight != null);
    resetPlanEditorPick(programSetsEdit.t);
}
function programSetsHtml({ d, draft, saved }, id) {
    const { t, week, weights } = programSetsEdit;
    if (programGoalNotes(d)[id]) return `<div class="prog-ex-sets prog-muted prog-small">Its strength goal sets these. Change the goal ${draft ? 'below' : 'with Edit at the top'}.</div>`;
    const pct = t.unit === 'pct', typed = !saved && !pct && t.sets.some(s => s.weight != null), max = exerciseOneRm(id);
    const own = !saved || t.add || pct ? '' : !weights ? '<button type="button" class="link-btn" data-prog-weights="1">+ Weight</button>'
        : max ? `<span class="plan-unit-chips"><button type="button" class="bg-option${planEditorPctOn ? ' selected' : ''}" data-pct-toggle="1">% of Max</button></span>` : '';
    return `<div class="prog-ex-sets" data-prog-sets>${planEditorSetRowsHtml(id, t, week, weights)}<div class="plan-editor-open-links"><button type="button" class="link-btn" data-add-set="1">+ Set</button><button type="button" class="link-btn" data-warmups="1">+ Warmup</button>${own}<button type="button" class="link-btn prog-more-tools" data-prog-tools="1">More tools</button></div>`
        + `<div class="prog-muted prog-small prog-sets-note">${t.add ? `Hit every set and it adds ${t.add} lb. Miss 3 times in a row and it drops 10%.` : pct ? (max ? 'You get the weight on the day, from your estimated max.' : 'Log it once, and you get a weight for this from then on.') : typed ? 'It has weights typed before. They stay until you change these sets.' : weights ? (max ? 'Leave a weight empty to get the grey one, from your estimated max.' : 'Leave a weight empty to decide on the day.') : max ? 'You get a weight for this on the day, from your estimated max.' : 'Log it once, and you get a weight for this from then on.'}</div></div>`;
}
// "More tools" (Joseph, Dec 24: advanced, so behind one tiny button): how the weight goes
// up, 5+ and drop sets, rest, a superset, seconds. Each says what it's at.
async function programMoreTools(redraw) {
    const e = programSetsEdit, card = programCard(e.key), { t, id } = e, name = programExName(id);
    if (!card || !card.day) return;
    const raw = x => (x === id ? t : programPlannedSets(card.d, card.slot, card.day, x, true)), ids = card.day.exerciseIds, pair = supersetWith(ids, id, raw), timed = exerciseTimed(id);
    const work = t.sets.filter(s => !s.warmup && !s.drop), nth = work.findIndex(s => s.amrap), drops = t.sets.length > 0 && t.sets.some(s => s.drop);
    const typed = card.saved && t.unit !== 'pct' && !t.add && t.sets.some(s => s.weight != null), grey = suggestedRpeSets(t.sets, e.week), repsAt = s => s.reps ?? grey[t.sets.indexOf(s)].reps ?? 5;
    const mostAt = s => Math.max(repsAt(s), (s.reps != null ? s.repsMax : grey[t.sets.indexOf(s)].repsMax) || 0);
    const others = ids.filter(x => x !== id && (getExercises().find(y => y.id === x) || {}).category !== getCardioCategory());
    const pick = await chooseSheet(name, [
        { value: 'weight', label: 'How the Weight Goes Up', sub: t.add ? `+${t.add} lb each time` : t.unit === 'pct' ? '% of max' : typed ? 'The weights you typed' : 'By effort (RPE)' },
        { value: 'last', label: '5+ and Drop Sets', sub: [nth >= 0 ? `As many as you can on set ${nth + 1}` : '', drops ? 'Drop set at the end' : ''].filter(Boolean).join(', ') || 'Off' },
        { value: 'rest', label: 'Rest Time', sub: t.rest ? formatRestTimer(t.rest) : `${formatRestTimer(restTimerDefault)}, same as your timer` },
        ...(others.length ? [{ value: 'pair', label: 'Superset', sub: pair ? `With ${programExName(pair)}` : 'Off' }] : []),
        { value: 'timed', label: timed ? 'Count Reps' : 'Count Seconds', sub: timed ? 'It counts seconds now' : 'For planks and holds' },
    ]);
    if (!pick) return;
    const now = () => programSetsEdit === e && !!programCard(e.key);
    const keep = () => { e.dirty = true; programSaveSets(); redraw(); };
    if (pick === 'timed') {
        saveExercises(getExercises().map(x => { if (x.id !== id) return x; const { timed: was, ...rest } = x; return was ? rest : { ...rest, timed: true }; }));
        showToast(timed ? `${escapeHtml(name)} counts reps again` : `${escapeHtml(name)} counts seconds now, in all your workouts`);
        redraw();
    } else if (pick === 'weight') {
        const max = exerciseOneRm(id), to = await chooseSheet('How the Weight Goes Up', [
            { value: 'rpe', label: 'By Effort', sub: 'Your RPE and estimated max pick it' },
            { value: '5', label: '+5 lb Each Time', sub: 'When you hit every set' },
            { value: '2.5', label: '+2.5 lb Each Time' },
            { value: '10', label: '+10 lb Each Time' },
            { value: 'pct', label: '% of Max', sub: 'You type a % for each set' },
        ], timed ? 'For holds with a weight.' : '');
        if (!to || !now()) return;
        // Leaving a rule: its numbers go, reps stay. An RPE starts from the grey one.
        const was = t.unit === 'pct' ? 'pct' : t.add ? String(t.add) : typed ? '' : 'rpe';
        if (to === was) return;
        const sets = t.sets.map(repsAt);
        delete t.add;
        delete t.auto;
        t.unit = to === 'pct' ? 'pct' : 'lb';
        if (to !== 'pct' && to !== 'rpe') t.add = Number(to);
        t.sets.forEach((s, k) => {
            s.weight = null;
            if (to === 'pct' && !s.drop) {
                if (s.reps == null && !s.warmup) s.repsMax = grey[k].repsMax;
                s.reps = sets[k];
                s.weight = s.warmup ? 50 : Math.round(20 / (1 + (Math.max(s.reps, s.repsMax || 0) + 2) / 30)) * 5; // two reps left
            }
        });
        e.weights = to === 'pct' && !!card.saved;
        planEditorPctOn = false;
        keep();
    } else if (pick === 'last') {
        const to = await chooseSheet('5+ and Drop Sets', [
            { value: 'amrap', label: nth >= 0 ? 'No 5+ Set' : 'As Many as You Can on the Last Set', ...(nth >= 0 ? {} : { sub: `${work.length ? mostAt(work[work.length - 1]) : 5}+, stop before you fail` }) },
            ...(nth < 0 && work.length > 1 ? [{ value: 'which', label: 'As Many as You Can on Another Set' }] : []),
            { value: 'drop', label: drops ? 'No Drop Set' : 'Drop Set at the End', ...(drops ? {} : { sub: '20% lighter, right after your last set' }) },
        ]);
        if (!to || !now()) return;
        let at = work.length - 1;
        if (to === 'which') {
            at = await chooseSheet('Which set?', work.slice(0, -1).map((s, k) => ({ value: String(k), label: `Set ${k + 1}`, sub: `${repsAt(s)} ${repsWord(id)}` })));
            if (at == null || !now()) return;
        }
        delete t.auto;
        if (to === 'drop') t.sets = drops ? t.sets.filter(s => !s.drop) : t.sets.concat({ weight: null, reps: null, drop: true });
        else {
            work.forEach(s => { delete s.amrap; });
            if (nth < 0 && work.length) { const s = work[Number(at)]; s.reps = mostAt(s); s.amrap = true; delete s.repsMax; }
        }
        keep();
    } else if (pick === 'rest') {
        const to = await chooseSheet(`Rest for ${name}`, [{ value: '0', label: 'Same as Your Timer', sub: formatRestTimer(restTimerDefault) }].concat([60, 90, 120, 180, 240, 300].map(s => ({ value: String(s), label: formatRestTimer(s) }))), 'Your timer is set to it when you get here. You start it.');
        if (to == null || !now()) return;
        if (Number(to)) t.rest = Number(to); else delete t.rest;
        keep();
    } else {
        const next = ids[ids.indexOf(id) + 1], order = [...others].sort((a, b) => (b === next) - (a === next));
        const to = await chooseSheet(`Superset ${name} with`, (pair ? [{ value: '', label: 'No Superset' }] : []).concat(order.filter(x => x !== pair).map(x => ({ value: x, label: programExName(x) }))), 'One set of each, back and forth.');
        if (to == null || !now()) return;
        programCloseSets();
        // On the first of the two, which now stand together. Neither keeps an older one.
        const at = programCard(e.key), own = {}, get = x => programPlannedSets(at.d, at.slot, at.day, x, true), old = [id, to].filter(Boolean);
        at.day.exerciseIds.forEach(x => {
            const was = get(x), { with: w, ...rest } = was || { unit: 'lb', sets: [] };
            const mine = x === id && to ? { ...rest, with: to } : (w && (old.includes(x) || old.includes(w))) ? rest : was;
            if (mine !== was) own[x] = mine.sets.length || mine.rest || mine.with ? mine : null;
        });
        const list = at.day.exerciseIds.filter(x => x !== to);
        if (to) list.splice(list.indexOf(id) + 1, 0, to);
        programPutSets(e.key, at, own, list);
        redraw();
    }
}
function programWireSets(pane) {
    const box = pane.querySelector('[data-prog-sets]'), e = programSetsEdit;
    if (!box || !e) return;
    const saved = e.key.startsWith('saved,'), redraw = saved ? renderPlanList : renderProgramPane;
    box.querySelector('[data-prog-weights]')?.addEventListener('click', () => { e.weights = true; });
    box.querySelector('[data-prog-tools]').addEventListener('click', () => programMoreTools(redraw));
    wireSetRows(box, e.id, e.t, () => { programSaveSets(); redraw(); }, () => {
        if (!saved && e.t.unit !== 'pct') {
            e.t.unit = 'lb';
            e.t.sets.forEach(s => { s.weight = null; }); // a program has no weights of its own
        }
        e.dirty = true;
        clearTimeout(e.timer);
        e.timer = setTimeout(programSaveSets, 700);
    });
}
function programSaveSets() {
    const e = programSetsEdit, card = e && e.dirty && programCard(e.key);
    if (!card) return;
    clearTimeout(e.timer);
    e.dirty = false;
    if (!card.day || !card.day.exerciseIds.includes(e.id)) return;
    programPutSets(e.key, card, { [e.id]: programOwnSets(card, e) });
}
function programCloseSets() {
    programSaveSets();
    programSetsEdit = null;
    programSetAll = null;
}

// "Reps / RPE" under an open workout: one line that sets all its exercises at once
// (lower reps on a chest day, higher on a leg day). Goal lifts and cardio keep theirs.
function programSetAllIds({ d, day }) {
    const goals = programGoalNotes(d), cardio = getCardioCategory();
    return day.exerciseIds.filter(id => !goals[id] && (getExercises().find(e => e.id === id) || {}).category !== cardio);
}
function programSetAllHtml(key, card) {
    const { d, wk, slot, day } = card, ids = programSetAllIds(card), s = wk == null ? { every: true, wk: 0 } : { ...programWeeks(d)[wk], wk };
    // What they all have now is in grey, "-" when they differ.
    const now = ids.map(id => {
        const t = programExTarget(d, s, day, id, programPlannedSets(d, slot, day, id)), work = t ? t.sets.filter(x => !x.warmup && !x.drop) : [], one = work[0] || {};
        return { sets: work.length || null, reps: one.reps, repsMax: one.repsMax, rpe: t && t.rpeText ? t.rpeText : one.rpe };
    });
    const box = (field, label) => {
        const all = now.every(x => x[field] === now[0][field]) ? now[0][field] : null;
        return `<input type="number" inputmode="numeric" step="1" min="1" class="plan-set-input" data-prog-all="${field}" value="${programSetAll[field] ?? ''}" placeholder="${field === 'repsMax' && programSetAll.reps != null ? '' : all ?? '-'}" aria-label="${label}">`;
    };
    const goals = ids.length < day.exerciseIds.filter(id => (getExercises().find(e => e.id === id) || {}).category !== getCardioCategory()).length;
    return `<div class="prog-ex-sets prog-all"><div class="prog-all-row"><label>Sets${box('sets', 'Sets')}</label>`
        + `<div class="prog-all-reps">Reps<span class="plan-set-range">${box('reps', 'Reps')}<span aria-hidden="true">-</span>${box('repsMax', 'Reps, up to')}</span></div>`
        + `<label>RPE${box('rpe', 'RPE')}</label><button type="button" class="primary-btn" data-prog-setallgo="${key}">Set all ${ids.length}</button></div>`
        + `<div class="prog-muted prog-small prog-sets-note">For the whole workout. Tap an exercise to change just that one.${goals ? ' Goal lifts keep their own.' : ''}</div></div>`;
}
function programSetAllGo(key) {
    const card = programCard(key), num = (x, most) => (x > 0 ? Math.min(most, Math.max(1, Math.round(x))) : null), all = programSetAll || {};
    const sets = num(all.sets, 10), rpe = num(all.rpe, 5), [low, high] = [num(all.reps, 100), num(all.repsMax, 100)].filter(Boolean).sort((a, b) => a - b);
    if (!card || !card.day) return;
    if (!sets && !rpe && !low) { document.querySelector('[data-prog-all="reps"]')?.focus(); return; }
    const ids = programSetAllIds(card), own = {}, { d, draft, saved } = card;
    ids.forEach(id => {
        const e = programEditSets(card, id), warm = e.t.sets.filter(s => s.warmup), work = e.t.sets.filter(s => !s.warmup && !s.drop), drops = e.t.sets.filter(s => s.drop);
        while (sets && work.length < sets) work.push({ ...(work[work.length - 1] || {}) });
        if (sets) work.length = sets;
        work.forEach(s => {
            if (low) { s.reps = low; s.repsMax = high; }
            if (rpe) s.rpe = rpe;
        });
        // Your own weights in a saved workout stay, and so does a rule for the weight, unless an RPE is to pick them.
        const { auto, add, ...t } = e.t, keep = !rpe && (card.saved || t.unit === 'pct');
        e.t = { ...t, ...(add && !rpe ? { add } : {}), unit: keep ? t.unit : 'lb', sets: [...warm, ...work].map(s => (keep ? s : { ...s, weight: null })).concat(drops) };
        own[id] = programOwnSets(card, e);
    });
    const before = programCardParts(card, saved || d);
    if (!programPutSets(key, card, own)) return;
    programSetAll = null;
    renderProgramViews();
    programUndoCard(card, before, `${ids.length === 1 ? '1 exercise' : `${ids.length} exercises`} set`);
}

// A name typed in place. Emptied, it goes back to its own.
function programRename(key, typed) {
    const card = programCard(key), name = typed.trim();
    if (!card || name === card.name) return;
    if (card.saved) { planRename(card.saved.id, typed); return; }
    if (card.at != null) { programCardChange(key, day => { day.name = name || null; }, true); return; }
    const { d, slot } = card;
    d.dayNames = d.dayNames || PROGRAM_DOW.map(() => null);
    d.dayNames[slot] = null;
    if (name && name !== programUsualName(d, slot)) d.dayNames[slot] = name;
}

// Leaving a box: what was typed counts, and the page is drawn again once the tap is over.
function programLeaveBox(e) {
    if (!e.target.matches(PROGRAM_TYPING)) return;
    const { progNamebox, progExname } = e.target.dataset;
    if (progNamebox) programRename(progNamebox, e.target.value);
    else if (progExname) setExerciseName(progExname, e.target.value);
    else programSaveSets();
    if (progNamebox || progExname) programNaming = null;
    if (e.relatedTarget && e.relatedTarget.matches(PROGRAM_TYPING)) return;
    clearTimeout(programRedrawTimer);
    programRedrawTimer = setTimeout(renderProgramViews, 60);
}

async function programSaveCopy(key) {
    const { d, slot, day, name } = programCard(key), targets = {};
    if (!day) return;
    day.exerciseIds.forEach(id => { const t = programPlannedSets(d, slot, day, id, true); if (t) targets[id] = t; });
    const saved = await saveCopyToWorkouts(name, day.exerciseIds, targets), now = saved && programCard(key);
    if (!now || now.d.id !== d.id) return;
    if (now.saved) { planListOpenId = getPlans().find(p => p.name === saved).id; planInProgram = null; renderPlanList(); return; }
    programRename(key, saved); // it goes by that name here too
    renderProgramViews();
}

function programAddExercises(key) {
    const { d, draft, saved, wk, slot, day, name } = programCard(key), was = day ? day.exerciseIds : [], ticked = was.slice();
    programPickExercises({
        title: `Add to ${name}`, ticked,
        onPick: id => {
            const at = ticked.indexOf(id);
            // One that was taken out goes back to its place.
            const list = was.includes(id) ? was : wk != null && !saved ? (programDay(d, wk, slot, true) || { exerciseIds: [] }).exerciseIds : [];
            const before = list.slice(0, Math.max(0, list.indexOf(id))).reverse().find(x => ticked.includes(x));
            if (at < 0 && list.includes(id)) ticked.splice(before ? ticked.indexOf(before) + 1 : 0, 0, id);
            else if (at < 0) ticked.push(id);
            else ticked.splice(at, 1);
        },
    }, ids => {
        const now = programCard(key), added = ids.filter(id => !was.includes(id));
        if (!now || now.draft !== draft || now.d.id !== d.id || !ids.length || ids.join() === was.join()) return;
        if (!programCardChange(key, (x, _, k) => { x.exerciseIds = k == null || x.exerciseIds.join() === was.join() ? ids.slice() : x.exerciseIds.filter(id => ids.includes(id) || !was.includes(id)).concat(added.filter(id => !x.exerciseIds.includes(id))); })) return;
        if (!draft && !saved && added.length) programSayWeek(wk, slot, added.length === 1 ? programExName(added[0]) : `${added.length} exercises added`, added.map(id => ({ id, was: null })));
    });
}

// One workout of the week: its circle, name and, when open, its exercises.
function programDayCardHtml(prog, s, now, open, canDrag) {
    const day = programDay(prog, s.wk, s.slot), name = programDayName(prog, s.slot, s.wk), key = `${s.wk},${s.slot}`, state = s.status || 'open';
    const ids = day ? day.exerciseIds : [];
    if (state === 'off') return `<div class="prog-day-card${programExtraWeek(prog, s.slot) == null ? '' : ' hidden'}" data-drag-row="day"><div class="prog-day-head prog-day-off"><span class="prog-day-toggle"><span class="prog-day-name">${escapeHtml(name)}</span><span class="prog-muted prog-small">Off this week</span></span></div></div>`;
    const when = state === 'done' ? progShort(s.date) : state === 'skipped' ? 'Skipped' : day ? '' : 'You deleted this workout';
    const sub = [when, open ? '' : programExNames(ids, 2)].filter(Boolean).join(' - ');
    const mark = s.wk <= now
        ? `<button type="button" class="prog-chk ${state}" data-prog-mark="${s.n}" aria-label="${escapeHtml(name)}: ${state === 'done' ? 'done' : state === 'skipped' ? 'skipped' : 'not done'}. Change it">${state === 'done' ? ICON_CHECK_SMALL : state === 'skipped' ? '-' : ''}</button>`
        : '';
    const start = !s.status && s.wk === now && open
        ? day ? `<button type="button" class="primary-btn small-btn" data-prog-start="${s.n}">Start</button>` : `<button type="button" class="primary-btn small-btn" data-prog-skip="${s.n}">Skip</button>` : '';
    let html = `<div class="prog-day-card" data-drag-row="day" data-prog-card="${key}"><div class="prog-day-head">${mark}`
        + (open && programNaming === key ? programNameBoxHtml(key, name) : `<button type="button" class="prog-day-toggle" data-prog-dayopen="${key}" aria-expanded="${open}"><span class="prog-day-name">${escapeHtml(name)}</span>${sub ? `<span class="prog-muted prog-small">${escapeHtml(sub)}</span>` : ''}</button>`)
        + (open && programNaming === key ? '' : (open && !s.status ? programPenHtml(key, name) : '') + start + (s.status ? '' : `<button type="button" class="prog-ex-swap" data-prog-dayswap="${key}" title="Swap workout" aria-label="Swap ${escapeHtml(name)} for another workout">${ICON_SWAP}</button>${canDrag ? dragHandleHtml(name) : ''}`)) + `</div>`;
    if (!open) return html + (s.status ? '' : programAddedHtml(prog, s.wk, s.slot)) + `</div>`;
    const goals = prog.liftIds || [];
    if (s.status) {
        const logs = getLogs().filter(l => l.date === s.date);
        html += ids.map(id => {
            const n = logs.filter(l => l.exerciseId === id).length;
            return `<div class="prog-ex"><span class="prog-ex-main"><span>${escapeHtml(programExName(id))}</span>${n ? `<span class="prog-muted prog-small">${calPlural(n, 'set')}</span>` : ''}</span></div>`;
        }).join('');
        return html + `</div>`;
    }
    if (day) html += `<div class="prog-repeat-row prog-flag-row">${programFlagHtml(prog, day, key)}</div>`;
    return html + programCardBodyHtml('prog', key, ids, goals, id => programSetsText(prog, s.wk, s.slot, id, day)) + `</div>`;
}

function programOverviewHtml(prog) {
    const sched = programSchedule(prog), weeks = programWeeks(prog), next = programNext(sched), today = todayStr();
    const { now, wk } = programShownWeek(prog);
    const done = sched.filter(s => s.status === 'done').length;
    let html = `<div class="prog-name-row"><button type="button" class="back-btn plan-editor-back" data-prog-library="1" aria-label="All programs">&larr;</button><h2 class="prog-name">${escapeHtml(prog.name)}</h2><button type="button" class="link-btn" data-prog-edit="${prog.id}">Edit</button></div>`;
    const current = next ? programWeekNow(prog) : null, over = !!current && current.late;
    html += programWeekStrip(weeks, { sel: wk, now, over, attrs: k => `data-prog-wk="${k}" aria-pressed="${k === wk}"` });
    const starts = prog.startDate > today && !done ? `Starts ${progShort(prog.startDate)}` : '', line = programWeekLine(prog, wk);
    const until = (prog.extended || {})[wk], live = wk === now ? current : null, late = live && live.late;
    html += `<div class="prog-week-head"><h3>Week ${wk + 1}${late ? ' <span class="prog-week-until over">extended</span>' : until ? ` <span class="prog-week-until">extended to ${escapeHtml(progShort(until))}</span>` : ''}</h3>${wk === now ? '' : `<button type="button" class="link-btn" data-prog-wk="${now}">Back to week ${now + 1}</button>`}</div>`
        + (starts || line ? `<div class="prog-muted">${escapeHtml([starts, line].filter(Boolean).join('. '))}</div>` : '');
    // Open: the one tapped, else the next to do.
    const days = sched.filter(s => s.wk === wk), first = days.find(s => !s.status);
    const canAdd = wk >= now && !!next && programSlots(prog).length < 7;
    const openKey = programOpenDayKey != null ? programOpenDayKey : first ? `${wk},${first.slot}` : '';
    html += (live ? programLateHtml(prog) : '') + `<div class="prog-day-cards">` + days.map(s => programDayCardHtml(prog, s, now, openKey === `${s.wk},${s.slot}`, days.length > 1)).join('') + `</div>`
        + (programAddOpen && canAdd ? `<div class="prog-form-card prog-add-here">${programAddListHtml(null, 'data-prog-addwk')}</div>` : '')
        + `<div class="prog-week-add">${canAdd && !programAddOpen ? `<button type="button" class="link-btn log-list-link" data-prog-addwk>+ Add a workout</button>` : ''}`
        + (live && !late ? `<button type="button" class="link-btn log-list-link" ${until ? `data-prog-unextend="${wk}">Don't extend` : `data-prog-extend="${wk}">Extend week`}</button>` : '') + `</div>`;
    // Goals: each key lift's baseline -> current estimate -> goal.
    const lifts = (prog.liftIds || []).map(id => ({ id, ex: getExercises().find(e => e.id === id) })).filter(x => x.ex);
    if (lifts.length || prog.perWeek) {
        html += `<div class="prog-sec">Goals</div>`;
        lifts.forEach(({ id, ex }) => {
            const base = (prog.baseline || {})[id];
            const now = Math.round((prog.final || {})[id] || exerciseOneRm(id) || base || 0);
            // All three as a weight for the goal's reps.
            const goals = programGoals(prog, id), several = goals.length > 1;
            const rows = (goals.length ? goals : [null]).map(goal => {
                const at = max => Math.round(programRepWeight(max, goal ? goal.reps : 1)), started = base ? `Started at ${at(base)}` : '';
                const top = goal && programGoalMax(goal), pct = !base || !goal ? 0 : now >= top ? 1 : top > base ? Math.max(0, (now - base) / (top - base)) : 0;
                return `<div class="prog-goal-top"><span${several ? ' class="prog-muted prog-small"' : ''}>${several ? started : escapeHtml(ex.name)}</span><span><b>${at(now)}</b><span class="prog-muted">${goal ? ` / ${programGoalText(goal)}` : ' lb max'}</span></span></div>`
                    + `<div class="prog-bar"><div class="prog-bar-fill" style="width:${pct * 100}%"></div></div>${started && !several ? `<div class="prog-muted prog-small">${started}</div>` : ''}`;
            });
            html += `<div class="prog-goal">${several ? `<div class="prog-goal-lift">${escapeHtml(ex.name)}</div>` : ''}${rows.join('')}</div>`;
        });
        if (prog.perWeek) {
            const elapsed = Math.max(1, Math.min(weeks.length, Math.ceil(progDaysBetween(prog.startDate, today) / 7)));
            const avg = prog.startDate > today ? 0 : done / elapsed;
            html += `<div class="prog-goal"><div class="prog-goal-top"><span>Workouts a week</span><span><b>${avg.toFixed(1)}</b><span class="prog-muted"> / ${prog.perWeek} avg</span></span></div>`
                + `<div class="prog-bar"><div class="prog-bar-fill" style="width:${Math.min(1, avg / prog.perWeek) * 100}%"></div></div></div>`;
        }
    }
    html += `<p class="prog-note">${done} of ${sched.filter(s => s.status !== 'off').length} workouts done${next ? `, ends around ${escapeHtml(progMonthDay(programEndDate(sched)))}` : ''}. No set days: do the next one whenever you train.</p>`
        + `<div class="log-list-links"><button type="button" class="link-btn log-list-link danger-text" data-prog-end>End program</button></div>`;
    return html;
}

// ---- a week that runs over ----
// It stays the current week until its workouts are done or skipped, in gold, and the weeks
// after it move along (Joseph, Dec 24; it asked to skip or extend before). Nothing is stored
// for that. A week takes 7 days from its first workout, or lasts to the day it was
// extended to (`extended`: { [week]: last day }). Not started, or started after its 7 days,
// they count from the end of the week before.
// { wk, end, open: its workouts left, late: its days are up }
function programWeekNow(prog) {
    if (!prog.startDate || prog.startDate > todayStr()) return null;
    const sched = programSchedule(prog), next = programNext(sched);
    if (!next) return null;
    const marks = programWeekMarks(prog, sched), { wk } = next, mark = marks.find(w => w.wk === wk), before = marks.filter(w => w.wk < wk).pop();
    const last = sched.filter(s => s.wk < wk && s.record).reduce((m, s) => (s.date > m ? s.date : m), '');
    const due = [prog.startDate, before ? progAddDays(before.from, 7) : '', last && progAddDays(last, 1), before && before.extended ? progAddDays(before.extended, 1) : ''].sort().pop();
    const began = mark && sched.some(s => s.wk === wk && s.status === 'done') ? mark.from : null, own = (prog.extended || {})[wk];
    const end = own || progAddDays(began || due, 6);
    return { wk, end, open: sched.filter(s => s.wk === wk && !s.status), late: todayStr() > end || (!own && !!began && began > progAddDays(due, 6)) };
}
function programLateHtml(prog) {
    const w = programWeekNow(prog);
    if (!w || !w.late) return '';
    const n = w.open.length, left = n === 1 ? `${escapeHtml(programDayName(prog, w.open[0].slot, w.wk))} is` : `${n} workouts`;
    return `<div class="prog-card prog-late"><span>Week ${w.wk + 1} is extended. ${left} left.</span>`
        + `<button type="button" class="bg-option" data-prog-lateskip="${w.wk}">${n === 1 ? 'Skip It' : n === 2 ? 'Skip Both' : `Skip All ${n}`}</button></div>`;
}
function programSkipLate(wk) {
    const prog = activeProgram(), w = prog && programWeekNow(prog);
    if (!w || w.wk !== wk) return;
    const skipped = w.open.map(s => s.n);
    prog.done = (prog.done || []).concat(skipped.map(n => ({ n, date: todayStr(), skipped: true })));
    const over = programSaveProgress(prog);
    programOpenWeek = programOpenDayKey = null;
    renderProgramViews();
    if (!over) showUndoToast(`On to week ${wk + 2}`, () => { skipped.forEach(programUncount); renderProgramViews(); });
}
// by: how many days, or 0 to go back to the usual 7.
function programExtendWeek(wk, by) {
    const prog = activeProgram(), w = prog && programWeekNow(prog);
    if (!w || w.wk !== wk) return;
    const was = (prog.extended || {})[wk], set = to => {
        const p = activeProgram();
        if (!p || p.id !== prog.id) return;
        p.extended = { ...p.extended };
        if (to) p.extended[wk] = to; else delete p.extended[wk];
        if (!Object.keys(p.extended).length) delete p.extended;
        saveProgram(p);
        renderProgramViews();
    };
    let to = by ? progAddDays(w.end, by) : null;
    while (to && to < todayStr()) to = progAddDays(to, by);
    set(to);
    showUndoToast(to ? `Week ${wk + 1} goes to ${progShort(to)}` : `Week ${wk + 1} is back to 7 days`, () => set(was));
}

// ---- Calendar tab ----
// The running program: { days: {iso: day name} still ahead, next: iso,
// weeks: [{ wk, type, from, to }] from its start to its projected end, end: iso }.
function programCalendarMarks() {
    const prog = activeProgram();
    if (!prog) return null;
    const sched = programSchedule(prog), weeks = programWeekMarks(prog, sched), now = programWeekNow(prog);
    // One that ran over its 7 days says so, like one that was extended.
    weeks.forEach(w => {
        const last = sched.filter(s => s.wk === w.wk && s.status === 'done').reduce((m, s) => (s.date > m ? s.date : m), '');
        w.extended = w.extended || last > progAddDays(w.from, 6) || (!!now && now.late && now.wk === w.wk);
    });
    return { weeks, end: sched.some(s => !s.status && s.date) ? programEndDate(sched) : null };
}
function programWeekMarks(prog, sched) {
    // A week runs from its first workout to the day before the next one's.
    const weeks = [];
    programWeeks(prog).forEach((w, wk) => {
        const dates = sched.filter(s => s.wk === wk && s.status !== 'skipped' && s.date).map(s => s.date).sort();
        if (!dates.length) return;
        const last = weeks[weeks.length - 1];
        const from = last ? (dates[0] > last.from ? dates[0] : progAddDays(last.from, 1)) : prog.startDate && prog.startDate < dates[0] ? prog.startDate : dates[0];
        if (last) last.to = progAddDays(from, -1);
        const extended = (prog.extended || {})[wk];
        weeks.push({ wk, type: w.type, from, to: [from, dates[dates.length - 1], extended || ''].sort().pop(), extended });
    });
    return weeks;
}

// Under the calendar's days: a bar per program week, named where it starts.
// row: how many days are left in the grid's row from this one.
function programWeekBarHtml(marks, iso, row, starts) {
    const w = marks && marks.weeks.find(x => iso >= x.from && iso <= x.to);
    if (!w || (!starts && iso !== w.from)) return '';
    const days = Math.min(row, progDaysBetween(iso, w.to) + 1), name = PROGRAM_TYPES[w.type].name;
    const text = days > 2 ? `Week ${w.wk + 1} ${name}${w.extended ? ', extended' : ''}` : days === 2 ? `Week ${w.wk + 1}` : w.wk + 1;
    return `<span class="cal-week-bar" aria-hidden="true" style="--days:${days};background:${PROGRAM_TYPES[w.type].color}${w.type === 'off' || w.type === 'push' ? ';color:var(--text)' : ''}">${text}</span>`;
}

// "Week 6 of 12 (Deload)" for a day inside the running program, else ''.
function programWeekOnDay(marks, iso) {
    const w = marks && marks.weeks.find(x => iso >= x.from && iso <= x.to);
    return w ? `Week ${w.wk + 1} of ${marks.weeks[marks.weeks.length - 1].wk + 1} (${PROGRAM_TYPES[w.type].name}${w.extended ? ', extended' : ''})` : '';
}

// One line at the top of the Calendar tab; opens Programs. Up next is on Log.
function programCalendarCardHtml() {
    const prog = activeProgram();
    if (!prog) return '';
    const sched = programSchedule(prog), next = programNext(sched);
    const types = [...new Set(prog.phases.filter(ph => ph.weeks > 0).map(ph => ph.type))];
    // The small months have no room for names, so the colors are named here.
    const key = calView === 'month' ? '' : `<div class="prog-cal-key">${types.map(t => `<span><i style="background:${PROGRAM_TYPES[t].color}"></i>${PROGRAM_TYPES[t].name}</span>`).join('')}<span>${ICON_CAL_CHECK}Workout</span></div>`;
    return `<button type="button" class="prog-cal-row" data-prog-goto><span><b>${escapeHtml(prog.name)}</b> - ${next ? `week ${next.wk + 1} of ${programWeeks(prog).length} - ends ~${escapeHtml(progMonthDay(programEndDate(sched)))}` : 'all workouts done'}</span>${ICON_CHEVRON}</button>${key}`;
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
        const to = programLastDay(prog), byWeek = {};
        getLogs().forEach(l => {
            if (l.exerciseId !== id || l.date < prog.startDate || l.date > to || !countsTowardStats(l) || l.weight == null || !(l.reps > 0) || l.reps > 10) return;
            const wk = Math.floor(progDaysBetween(prog.startDate, l.date) / 7);
            byWeek[wk] = Math.max(byWeek[wk] || 0, Math.round(setOneRepMax(l)));
        });
        const pts = Object.keys(byWeek).map(Number).sort((x, y) => x - y).map(wk => ({ wk, value: byWeek[wk] }));
        return { id, name: ex.name, before, after, pts };
    }).filter(Boolean);
    const best = lifts.slice().sort((x, y) => (y.after - y.before) - (x.after - x.before))[0] || null;
    // Most-logged exercise across the program's dates.
    const from = prog.startDate, to = programLastDay(prog);
    const counts = {};
    getLogs().forEach(l => { if (l.date >= from && l.date <= to && l.reps != null) counts[l.exerciseId] = (counts[l.exerciseId] || 0) + 1; });
    const topId = Object.keys(counts).sort((x, y) => counts[y] - counts[x])[0];
    const topEx = topId ? getExercises().find(e => e.id === topId) : null;
    return {
        planned: sessions.filter(s => !programIsOff(prog, s.wk, s.slot)).length, done: done.length,
        sets: done.reduce((n, d) => n + (d.sets || 0), 0), prs: done.reduce((n, d) => n + (d.prs || 0), 0),
        lifts, best, top: topEx ? { name: topEx.name, sets: counts[topId] } : null,
        weeks: programWeeks(prog).length,
    };
}

let storyProgramId = null;
let storyIndex = 0;
let storyShareBlob = null;

function openProgramStory(id, start = 0) {
    storyProgramId = id;
    storyIndex = start;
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
    cards.push(`<div class="story-card story-last"><div class="story-kicker pop">Your program in one picture</div><div class="story-img pop d1" id="story-img"></div><div class="story-btns pop d2"><button type="button" class="story-btn" id="story-share">Share Image</button><button type="button" class="story-btn ghost" id="story-done">Done</button></div></div>`);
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
        if (await shareImageFile(blob, shareFileName(prog.name)) === false) showToast('Tap Share again.');
    } catch (err) {
        console.error('Share image failed:', err);
        showToast("Couldn't make the share image.");
    }
}

// ---- events (one delegated listener for the whole pane) ----
function initPrograms() {
    const pane = document.getElementById('program-pane');
    const upNext = document.getElementById('program-up-next');
    if (upNext) upNext.addEventListener('click', e => {
        const el = e.target.closest('[data-prog-start],[data-prog-swap],[data-prog-skip],[data-prog-day],[data-session-continue],[data-prog-lateskip],[data-prog-extend]');
        if (!el) return;
        if (el.dataset.progLateskip) { programSkipLate(Number(el.dataset.progLateskip)); return; }
        if (el.dataset.progExtend) { programExtendWeek(Number(el.dataset.progExtend), 7); return; }
        if ('sessionContinue' in el.dataset) {
            if (activeSession) showWorkoutPane(activeSession.program ? 'program' : 'plan');
            return;
        }
        if (el.dataset.progDay) {
            programGoToDay(el.dataset.progDay);
            return;
        }
        if ('progSwap' in el.dataset) { programSwapOpen = !programSwapOpen; renderProgramViews(); return; }
        programSwapOpen = false;
        if (el.dataset.progSkip != null) { programSkipSession(Number(el.dataset.progSkip)); renderProgramViews(); return; }
        programStartSession(Number(el.dataset.progStart));
    });
    const calProg = document.getElementById('cal-program');
    if (calProg) calProg.addEventListener('click', e => {
        if (!e.target.closest('[data-prog-goto]')) return;
        switchTab('log');
        programShowLibrary = false;
        if (!programDraft) programView = 'home'; // not over a program being built
        showWorkoutPane('program');
    });
    pane.addEventListener('click', e => {
        const el = e.target.closest('[data-draft-open],[data-prog-lateskip],[data-prog-extend],[data-prog-unextend],[data-prog-deleting],[data-prog-dayswap],[data-draft-swap],[data-draft-exswap],[data-draft-exremove],[data-prog-dayopen],[data-prog-mark],[data-prog-exswap],[data-prog-exremove],[data-prog-exsets],[data-prog-exadd],[data-prog-addscope],[data-prog-pen],[data-prog-version],[data-prog-repeat],[data-prog-flag],[data-prog-typical],[data-prog-newstyle],[data-prog-savecopy],[data-prog-setall],[data-prog-setallgo],[data-prog-weights],[data-prog-scope],[data-prog-removing],[data-prog-wk],[data-prog-weekadd],[data-prog-weekgone],[data-prog-len],[data-prog-skip],[data-prog-template],[data-prog-ready],[data-prog-why],[data-prog-home],[data-prog-new],[data-prog-newwk],[data-prog-readyopen],[data-prog-readyone],[data-prog-week],[data-prog-copyweek],[data-prog-copycancel],[data-prog-copygo],[data-prog-editweek],[data-prog-moretypes],[data-prog-liftsopen],[data-prog-type],[data-prog-dayx],[data-prog-addwk],[data-prog-addpick],[data-prog-swap],[data-prog-lift],[data-prog-goaladd],[data-prog-goalplotbtn],[data-prog-goalrange],[data-prog-goalgone],[data-prog-create],[data-prog-createstart],[data-prog-start],[data-prog-end],[data-prog-story],[data-prog-past],[data-prog-pastlift],[data-prog-library],[data-prog-open],[data-prog-begin],[data-prog-edit],[data-prog-delete]');
        if (!el) return;
        const d = el.dataset;
        if (document.activeElement.matches(PROGRAM_TYPING)) document.activeElement.blur(); // iPhone leaves it in the box
        if (programView === 'builder') programSyncDraftInputs(); // every tap re-renders the form
        // Another workout or page: the open sets close. In the same one they stay.
        if ('progCreatestart' in d) { programCloseSets(); programCreateFromDraft(true); return; }
        if ('progCreate' in d) { programCloseSets(); programCreateFromDraft(); return; }
        if (programTapSets(d, d.progExadd || d.progPen || !el.closest('[data-draft-card],[data-prog-card]') || d.draftOpen || d.progDayopen || d.progVersion || d.progRepeat || d.progFlag || d.progWeek)) { /* done */ }
        else if (d.progSetallgo) { programSetAllGo(d.progSetallgo); return; }
        else if (d.progVersion) { programEditWeek = null; programEditAlso = []; programVersionKey = d.progVersion; }
        else if (d.progRepeat) { programAskRepeat(d.progRepeat); return; }
        else if (d.progFlag) { programAskFlag(d.progFlag); return; }
        else if (d.progTypical != null) programTypicalOpen = true;
        else if (d.progNewstyle) programNewStyle = d.progNewstyle;
        else if (d.progExadd) { programAddExercises(d.progExadd); return; }
        else if (d.progSavecopy) { programSaveCopy(d.progSavecopy); return; }
        else if (d.progScope) { const { wk, slot, id } = programDraftKey(d.progScope); programSetScope(`${wk},${slot}`, id === '1'); return; }
        else if (d.draftOpen) { const { slot } = programDraftKey(d.draftOpen); programVersionKey = null; programDraftOpen = programDraftOpen === slot ? null : slot; }
        else if (d.draftSwap) { const { wk, slot } = programDraftKey(d.draftSwap); programDraftSwapWorkout(wk, slot); return; }
        else if (d.draftExremove) { const { wk, slot, id } = programDraftKey(d.draftExremove); programDraftRemoveExercise(wk, slot, id); return; }
        else if (d.draftExswap) { const { wk, slot, id } = programDraftKey(d.draftExswap); programDraftSwapExercise(wk, slot, id); return; }
        else if (d.progReady) { programTapReady(Number(d.progReady)); return; }
        else if (d.progTemplate) programOpenBuilder(programNewDraft(d.progTemplate));
        else if ('progRemoving' in d) { programRemoving = !programRemoving; programAddOpen = false; }
        else if (d.progWk) {
            const prog = activeProgram(), k = Number(d.progWk);
            programOpenWeek = prog && k === programShownWeek(prog).now ? null : k;
            programOpenDayKey = null;
            programAddOpen = false;
        }
        else if (d.progDayopen) {
            const card = el.closest('[data-prog-card]').querySelector('[data-prog-dayopen]');
            programOpenDayKey = card.getAttribute('aria-expanded') === 'true' ? '' : d.progDayopen;
        }
        else if (d.progLateskip) { programSkipLate(Number(d.progLateskip)); return; }
        else if (d.progExtend) { programExtendWeek(Number(d.progExtend), 7); return; }
        else if (d.progUnextend) { programExtendWeek(Number(d.progUnextend), 0); return; }
        else if (d.progDayswap) { const [wk, slot] = d.progDayswap.split(',').map(Number); programSwapWorkoutInWeek(wk, slot); return; }
        else if (d.progMark != null) { programMark(Number(d.progMark)); return; }
        else if (d.progExremove || d.progExswap) {
            const { wk, slot, id } = programDraftKey(d.progExremove || d.progExswap);
            if (d.progExremove) programRemoveInWeek(wk, slot, id);
            else programSwapInWeek(wk, slot, id);
            return;
        }
        else if (d.progAddscope) { const [wk, slot, just] = d.progAddscope.split(',').map(Number); programAddedScope(slot, wk, !!just); return; }
        else if (programView !== 'builder' && (d.progAddpick || d.progReadyone)) {
            programAddHere(() => (d.progAddpick ? programDraftAddWorkout(d.progAddpick) : programAddReady(d.progReadyone)));
            return;
        }
        else if (programView !== 'builder' && 'progNewwk' in d) {
            const { id } = activeProgram();
            programNewWorkout(() => (activeProgram() || {}).id === id && programView === 'home', plan => programAddHere(() => programDraftAddWorkout(plan.id)));
            return;
        }
        else if ('progNew' in d) programView = 'new';
        else if ('progCopyweek' in d) { programCopyTo = new Set(); pane.closest('main').scrollTop = 0; }
        else if ('progCopycancel' in d) programCopyTo = null;
        else if ('progCopygo' in d) { programCopyWeek(); return; }
        else if (d.progWeek && programCopyTo) {
            const wk = Number(d.progWeek);
            if (wk < programStartedWeeks(programDraft)) showToast('You already started that week.');
            else if (wk !== programEditWeek && !programCopyTo.delete(wk)) programCopyTo.add(wk);
        }
        else if (d.progWeek) { programTapWeek(Number(d.progWeek)); programMoreTypes = null; programAddOpen = false; }
        else if (d.progEditweek) { // a saved program's week: straight to changing it
            const cut = d.progEditweek.lastIndexOf(','), p = findProgram(d.progEditweek.slice(0, cut));
            if (p) {
                programOpenBuilder(programDraftFrom(p), Number(d.progEditweek.slice(cut + 1)));
            }
        }
        else if (d.progMoretypes) programMoreTypes = d.progMoretypes === '1';
        else if ('progLiftsopen' in d) programLiftsOpen = !programLiftsOpen;
        else if ('progWhy' in d) programView = 'why';
        else if ('progHome' in d) {
            const leave = () => { programView = 'home'; programDropDraft(); };
            // Back drops what was planned here, so ask when there's something to lose.
            if (programView === 'builder' && programDraft && JSON.stringify(programDraft) !== programDraftStart) {
                confirmSheet('Leave without saving?', 'What you changed in this program is lost.', 'Leave').then(ok => { if (ok) { leave(); renderProgramPane(); } });
                return;
            }
            leave();
        }
        else if (d.progType) programOpenWeeks().forEach(k => programSetWeekType(programDraft, k, d.progType));
        else if (d.progWeekadd) {
            if (programWeeks(programDraft).length >= 52) { showToast('A program can be up to 52 weeks.'); return; }
            programAddWeek(programDraft, Number(d.progWeekadd));
            programEditWeek = Number(d.progWeekadd) + 1;
            programEditAlso = [];
        }
        else if (d.progWeekgone) {
            programTakeWeeks(d.progWeekgone.split(',').map(Number));
            programEditWeek = null;
            programEditAlso = [];
        }
        else if (d.progLen) { // a stretch gets longer or shorter at its end
            const [pi, by] = d.progLen.split(',').map(Number), draft = programDraft;
            const last = draft.phases.slice(0, pi + 1).reduce((m, ph) => m + ph.weeks, 0) - 1, open = programEditWeek;
            if (by > 0) {
                if (programWeeks(draft).length >= 52) { showToast('A program can be up to 52 weeks.'); return; }
                programAddWeek(draft, last, draft.phases[pi].type);
                if (open != null) [programEditWeek, ...programEditAlso] = programOpenWeeks().map(k => (k > last ? k + 1 : k));
            } else {
                programTakeWeeks([last]);
                if (open != null) [programEditWeek = null, ...programEditAlso] = programOpenWeeks().filter(k => k !== last).map(k => (k > last ? k - 1 : k));
            }
        }
        else if (d.progDayx) {
            const draft = programDraft, slot = Number(d.progDayx), before = JSON.stringify(programDayParts(draft)), name = programDayName(draft, slot);
            programDraftOpen = null;
            programDraftReorder(draft, programSlots(draft).filter(x => x !== slot));
            const after = JSON.stringify(programDayParts(draft));
            showUndoToast(`${name} removed`, () => {
                if (programDraft !== draft || JSON.stringify(programDayParts(draft)) !== after) return;
                Object.assign(draft, JSON.parse(before));
                if (draft.from) draft.done = programDraftDone(draft);
                if (programView === 'builder') renderProgramViews();
            });
        }
        else if ('progNewwk' in d) { programBuildWorkout(); return; }
        else if ('progReadyopen' in d) programAddOpen = programAddOpen === 'ready' ? true : 'ready';
        else if (d.progReadyone) programAddReady(d.progReadyone);
        else if ('progAddwk' in d) programAddOpen = !programAddOpen;
        else if (d.progAddpick) {
            programDraftAddWorkout(d.progAddpick);
        }
        else if ('progSwap' in d) programSwapOpen = !programSwapOpen;
        else if (d.progLift) {
            const ids = programDraftLiftIds(programDraft, programDraftLifts(programDraft));
            programDraft.liftIds = ids.includes(d.progLift) ? ids.filter(x => x !== d.progLift) : ids.concat(d.progLift);
            programLiftsOpen = false;
        }
        else if (d.progGoalplotbtn) { if (!programGoalPlots.delete(d.progGoalplotbtn)) programGoalPlots.add(d.progGoalplotbtn); }
        else if (d.progGoalrange) cycleChartRange('goal');
        else if (d.progGoaladd || d.progGoalgone) {
            const id = d.progGoaladd || d.progGoalgone, base = programBase(programDraft, id), goals = programDraftGoals(programDraft, id, base);
            if (d.progGoaladd) goals.push(programAnotherGoal(base, goals)); else goals.splice(Number(d.at), 1);
            programPutGoals(programDraft, id, goals);
            // No goal left: the lift goes back to its planned sets.
            if (!goals.length) programDraft.liftIds = programDraft.liftIds.filter(x => x !== id);
        }
        else if (d.progStart != null) { programSwapOpen = false; programStartSession(Number(d.progStart)); return; }
        else if (d.progSkip != null) { programSwapOpen = false; programSkipSession(Number(d.progSkip)); }
        else if ('progEnd' in d) { programConfirmEnd(); return; }
        else if (d.progStory) { openProgramStory(d.progStory); return; }
        else if (d.progPast) { programPastId = d.progPast; programPastLift = null; programView = 'past'; document.querySelector('main').scrollTop = 0; }
        else if (d.progPastlift) programPastLift = d.progPastlift;
        else if (d.progLibrary != null) { programShowLibrary = d.progLibrary === '1'; programView = 'home'; }
        else if (d.progDeleting) { programDeleting = programDeleting === d.progDeleting ? null : d.progDeleting; programOpenSavedId = null; }
        else if (d.progOpen) { programOpenSavedId = programOpenSavedId === d.progOpen ? null : d.progOpen; }
        else if (d.progEdit) { const p = findProgram(d.progEdit); if (p) programOpenBuilder(programDraftFrom(p)); }
        else if (d.progDelete) {
            const gone = findProgram(d.progDelete);
            programOpenSavedId = null;
            if (programView === 'past') programView = 'home';
            // Only the program goes: the sets logged in it stay in the history.
            if (gone) deleteWithUndo({ get: getPrograms, save: savePrograms, id: gone.id, message: programIsPast(gone) ? `${gone.name} deleted, your sets stay` : `${gone.name} deleted`, after: renderProgramPane });
        }
        else if (d.progBegin) { programConfirmBegin(d.progBegin); return; }
        renderProgramPane();
        renderProgramUpNext();
        if (d.progPen) programFocusName(pane);
    });
    // Keep the draft in step while typing: a sync or a trip to another page redraws the form.
    pane.addEventListener('input', e => {
        if (programView === 'builder') programSyncDraftInputs();
    });
    programWireCards(pane);
    // Two workouts that take turns: a slide to the left or right goes to the other one.
    let slide = null;
    pane.addEventListener('touchstart', e => {
        const card = e.touches.length === 1 && !e.target.closest('input,[data-drag-handle]') && e.target.closest('[data-draft-card]');
        slide = card && card.querySelector('.prog-turns') ? { card, x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    }, { passive: true });
    pane.addEventListener('touchend', e => {
        const s = slide, t = e.changedTouches[0];
        slide = null;
        if (!s || dragRowBusy || Math.abs(t.clientX - s.x) < 50 || Math.abs(t.clientY - s.y) > 40) return;
        const tabs = [...s.card.querySelectorAll('.prog-turns button')], to = tabs[tabs.findIndex(x => x.classList.contains('selected')) + (t.clientX < s.x ? 1 : -1)];
        if (to) to.click();
    }, { passive: true });
    document.addEventListener('visibilitychange', programSaveSets);
    initDragRows(pane, (from, to, row) => {
        if (programView === 'builder' && programDraft) {
            const d = programDraft;
            programSyncDraftInputs();
            if (row.dataset.dragRow === 'ex') {
                const { wk, slot } = programDraftKey(row.closest('[data-draft-card]').dataset.draftCard);
                const order = movedInList((programDraftDay(d, wk, slot) || { exerciseIds: [] }).exerciseIds, from, to);
                programDraftChange(wk, slot, day => { day.exerciseIds = programLikeOrder(day.exerciseIds, order); });
            } else if (row.dataset.dragRow === 'week') {
                const order = movedInList(programWeekSlots(d, programEditWeek), from, to);
                programOpenWeeks().forEach(k => programSetWeekOrder(d, k, order));
            } else {
                const order = movedInList(programSlots(d), from, to), at = order.indexOf(programDraftOpen);
                programDraftReorder(d, order);
                programDraftOpen = at < 0 ? null : programSlots(d)[at];
            }
        } else if (programView === 'home' && row.dataset.dragRow === 'ex') {
            const [wk, slot] = row.closest('[data-prog-card]').dataset.progCard.split(',').map(Number);
            programChangeDay(wk, slot, day => { day.exerciseIds = movedInList(day.exerciseIds, from, to); });
        } else if (programView === 'home' && activeProgram()) programMoveInWeek(programShownWeek(activeProgram()).wk, from, to);
        renderProgramPane();
    });
    // The weeks of the program being built.
    initHoldDrag(pane, '[data-prog-week]', (from, to) => {
        if (programView !== 'builder' || !programDraft) return;
        programSyncDraftInputs();
        programChangeWeeks(`Week ${from + 1} is week ${to + 1} now`, d => programMoveWeek(d, from, to));
        if (programEditWeek != null) {
            const order = movedInList(programWeeks(programDraft).map((_, wk) => wk), from, to);
            [programEditWeek, ...programEditAlso] = programOpenWeeks().map(k => order.indexOf(k)).sort((a, b) => a - b);
        }
        renderProgramPane();
    }, () => showToast('You already started that week, so it stays.'));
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

// A week of the running program, put in another order from its own page.
function programMoveInWeek(wk, from, to) {
    const prog = activeProgram(), session = getActiveSession();
    if (!prog || wk == null) return;
    if (session && session.program && session.program.id === prog.id) { showToast('Finish your workout first, then move this.'); return; }
    programSetWeekOrder(prog, wk, movedInList(programWeekSlots(prog, wk), from, to));
    saveProgram(prog);
    renderProgramUpNext();
}

// ---- changing the draft's weeks ----
// Weeks are kept as blocks ([{ type, weeks }]). One week is changed by splitting its block,
// and a block next to one of the same type becomes one with it.
function programPhaseEdit(d, wk, change) {
    const at = programPhaseOfWeek(d.phases)[wk], ph = d.phases[at], k = wk - d.phases.slice(0, at).reduce((m, x) => m + x.weeks, 0);
    const cut = [{ type: ph.type, weeks: k }, ...change(ph.type), { type: ph.type, weeks: ph.weeks - k - 1 }].filter(x => x.weeks);
    const join = (list, x) => {
        const last = list[list.length - 1];
        if (last && last.type === x.type) last.weeks += x.weeks; else list.push({ ...x });
        return list;
    };
    const around = [d.phases[at - 1], ...cut, d.phases[at + 1]].filter(Boolean).reduce(join, []);
    d.phases.splice(Math.max(0, at - 1), (at ? 1 : 0) + 1 + (d.phases[at + 1] ? 1 : 0), ...around);
}
function programSetWeekType(d, wk, type) { programPhaseEdit(d, wk, () => [{ type, weeks: 1 }]); }

// What belongs to a week moves along with it. to(wk) = its new place, null when it's gone.
function programMoveWeeks(d, to) {
    const plans = {}, orders = {};
    Object.entries(d.weekPlans || {}).forEach(([key, set]) => {
        const [wk, slot] = key.split('-').map(Number);
        if (to(wk) == null) return;
        Object.values(set.targets || {}).forEach(t => { if (t.week != null && (t.week = to(t.week)) == null) delete t.week; });
        plans[`${to(wk)}-${slot}`] = set;
    });
    Object.entries(d.weekOrder || {}).forEach(([wk, order]) => { if (to(Number(wk)) != null) orders[to(Number(wk))] = order; });
    d.weekPlans = plans;
    d.weekOrder = orders;
}

// A new week after this one: another of the same, but after a Deload or Test it's Work,
// unless it's to be a given type.
function programAddWeek(d, wk, as) {
    const turns = programTurnsNow(d);
    programPhaseEdit(d, wk, type => [{ type, weeks: 1 }, { type: as || (type === 'off' || type === 'test' ? 'work' : type), weeks: 1 }]);
    programMoveWeeks(d, w => (w > wk ? w + 1 : w));
    if (d.weekFrom) d.weekFrom.splice(wk + 1, 0, null);
    programKeepTurns(d, turns);
}

// Changes the weeks of the program being built, with Undo.
function programChangeWeeks(message, change) {
    const draft = programDraft, parts = x => JSON.stringify([x.phases, x.weekPlans, x.weekOrder, x.weekFrom]), before = parts(draft), open = programEditWeek, also = programEditAlso;
    change(draft);
    const after = parts(draft);
    showUndoToast(message, () => {
        if (programDraft !== draft || parts(draft) !== after) { showToast('The program has changed since.'); return; }
        [draft.phases, draft.weekPlans, draft.weekOrder] = JSON.parse(before);
        if (draft.weekFrom) draft.weekFrom = JSON.parse(before)[3];
        programEditWeek = open;
        programEditAlso = also;
        if (programView === 'builder') renderProgramViews();
    });
}
function programTakeWeeks(weeks) { programChangeWeeks(`${programWeeksText(weeks, 4)} removed`, d => [...weeks].sort((a, b) => b - a).forEach(wk => programRemoveWeek(d, wk))); }

// The weeks at the start of a running program that stay put: started, or given more days.
function programFixedWeeks(d) {
    if (!d.from) return 0;
    const extended = Object.keys((findProgram(d.editId) || {}).extended || {}).map(wk => d.weekFrom.indexOf(Number(wk)) + 1);
    return Math.max(programStartedWeeks(d), ...extended);
}

// Puts a week in another place, with its type and what was changed in it. The weeks in between
// move over, and every week keeps the workouts it had.
function programMoveWeek(d, from, to) {
    const types = programWeeks(d).map(w => w.type), order = movedInList(types.map((_, wk) => wk), from, to), slots = programSlots(d);
    const turns = programTurnsNow(d), had = order.map(wk => slots.map(slot => programDay(d, wk, slot)));
    d.phases = order.reduce((list, wk) => {
        const last = list[list.length - 1];
        if (last && last.type === types[wk]) last.weeks++; else list.push({ type: types[wk], weeks: 1 });
        return list;
    }, []);
    programMoveWeeks(d, wk => order.indexOf(wk));
    if (d.weekFrom) d.weekFrom = movedInList(d.weekFrom, from, to);
    // A change also counts for the weeks after it, and those are others now.
    order.forEach((_, wk) => slots.forEach((slot, k) => {
        const day = had[wk][k];
        if (!day || wk < Math.min(from, to) || programSamePlan(d, slot, day, programDay(d, wk, slot))) return;
        programSetWeekPlan(d, wk, slot, JSON.parse(JSON.stringify(day)), wk === to);
    }));
    programKeepTurns(d, turns);
}

function programRemoveWeek(d, wk) {
    const turns = programTurnsNow(d);
    // What was changed in it for the weeks after stays with them.
    programSlots(d).forEach(slot => {
        const set = programWeekPlan(d, wk, slot);
        if (!set || set.only || wk + 1 >= programWeeks(d).length || programWeekPlan(d, wk + 1, slot)) return;
        const { today, name, ...rest } = set;
        d.weekPlans = { ...d.weekPlans, [`${wk + 1}-${slot}`]: { ...rest, exerciseIds: programCarry(set.exerciseIds, today) } };
    });
    programPhaseEdit(d, wk, () => []);
    programMoveWeeks(d, w => (w === wk ? null : w > wk ? w - 1 : w));
    if (d.weekFrom) d.weekFrom.splice(wk, 1);
    programKeepTurns(d, turns);
}

// Typed values (name, goals) live in the inputs until a re-render.
function programSyncDraftInputs() {
    if (!programDraft) return;
    const name = document.getElementById('prog-name');
    if (name) programDraft.name = name.value;
    const typed = {};
    document.querySelectorAll('[data-prog-goalline]').forEach(line => {
        const id = line.dataset.progGoalline, goals = typed[id] = typed[id] || [];
        const now = line.querySelector('[data-prog-goalnow]'), max = Number(now.dataset.max), was = programDraftGoals(programDraft, id, max)[goals.length];
        const weight = Number(line.querySelector('[data-prog-goal]').value), reps = line.querySelector('[data-prog-goalreps]').value;
        const goal = { weight: weight > 0 ? weight : was.weight, reps: reps ? programGoalReps(reps) : was.reps };
        goals.push(goal);
        if (reps) now.textContent = programGoalNow(max, goal.reps);
    });
    Object.entries(typed).forEach(([id, goals]) => {
        const plot = document.querySelector(`[data-prog-goalplot="${CSS.escape(id)}"]`);
        if (plot && JSON.stringify(goals) !== JSON.stringify(programGoals(programDraft, id))) { plot.innerHTML = programGoalPlotHtml(programDraft, id, goals); programWireGoalPlot(plot); }
        programPutGoals(programDraft, id, goals);
    });
}

initPrograms();
