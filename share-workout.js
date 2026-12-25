// Sending a saved workout to someone (Dec 25, 2026). The whole workout is in the link
// itself, after the #: nothing is uploaded, there's no record of it anywhere, and what
// comes after a # never reaches the website's server. Whoever opens it sees the workout,
// signed in or not, and saves a copy of their own. See notes/share-workout.md.
//
// #w=<base64url of JSON>1, the last character being the version: { n: name, e: [exercise] }.
// An exercise is { n: name, c: category } and, only when there: k: 1 cardio, t: 1 counts
// seconds, r: rest seconds, w: superset with (its place in the list), a: +lb each time,
// p: 1 when s has % of max, s: sets as [how many alike, kind, reps, top of a range, RPE, %].
// Planned weights in lb are the sender's own, so they're left out.
const SHARED_KINDS = ['', 'warmup', 'amrap', 'drop'];
const SHARED_VERSION = '1';
const SHARED_MAX = { name: 60, exercises: 40, sets: 30, text: 20000 };

let sharedWorkout = null; // the one that's open: { name, exercises: [{ name, category, cardio, timed, target, withAt }] }

// ---- making the link ----

function sharedSets(t) {
    const sets = [];
    t.sets.forEach(s => {
        const kind = Math.max(0, SHARED_KINDS.findIndex(k => k && s[k])); // none of them: a regular set
        const one = [kind, s.reps ?? 0, s.repsMax ?? 0, s.rpe ?? 0, t.unit === 'pct' ? s.weight ?? 0 : 0];
        while (one.length > 1 && !one[one.length - 1]) one.pop();
        const last = sets[sets.length - 1];
        if (last && JSON.stringify(last.slice(1)) === JSON.stringify(one)) last[0]++;
        else sets.push([1, ...one]);
    });
    return sets;
}

function sharedWorkoutLink(plan) {
    const all = getExercises(), ids = programKnown(plan.exerciseIds);
    const e = ids.map(id => {
        const ex = all.find(x => x.id === id), t = planTargetRaw(plan, id), out = { n: ex.name, c: ex.category };
        if (ex.category === getCardioCategory()) out.k = 1;
        if (ex.timed) out.t = 1;
        if (!t) return out;
        if (t.rest) out.r = t.rest;
        if (ids.includes(t.with)) out.w = ids.indexOf(t.with);
        if (t.add) out.a = t.add;
        if (t.unit === 'pct') out.p = 1;
        if (t.sets.length) out.s = sharedSets(t);
        return out;
    });
    const bytes = new TextEncoder().encode(JSON.stringify({ n: plan.name, e }));
    const code = btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `${document.querySelector('meta[property="og:url"]').content}#w=${code}${SHARED_VERSION}`;
}

async function shareWorkout(id) {
    const plan = getPlans().find(p => p.id === id);
    if (!plan || !programKnown(plan.exerciseIds).length) return;
    const url = sharedWorkoutLink(plan);
    if (navigator.share) {
        try {
            await navigator.share({ title: plan.name, text: `${plan.name} - a workout from Koala Mode`, url });
            return;
        } catch (err) {
            if (err.name === 'AbortError') return;
            console.warn('Share failed, copying the link instead:', err);
        }
    }
    try {
        await navigator.clipboard.writeText(url);
        showToast('Link copied');
    } catch (err) {
        openDialog({ title: 'Copy this link', input: url, max: SHARED_MAX.text, action: 'Done', cancel: null });
    }
}

// ---- reading one ----
// Anyone can type a link, so nothing in it is trusted: whatever isn't the right kind or
// size is dropped, and a link that makes no sense gives null.

function readSharedWorkout(text) {
    const code = String(text).slice(0, SHARED_MAX.text).match(/#w=([\w-]+)/);
    if (!code || !code[1].endsWith(SHARED_VERSION)) return null;
    let data;
    try {
        const bytes = Uint8Array.from(atob(code[1].slice(0, -1).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch (err) {
        return null;
    }
    const words = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, SHARED_MAX.name) : '');
    const number = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
    const whole = (v, min, max) => (Number.isInteger(v) ? number(v, min, max) : null);
    if (!data || !words(data.n) || !Array.isArray(data.e) || data.e.length > SHARED_MAX.exercises) return null;
    const exercises = data.e.map(x => {
        if (!x || !words(x.n) || !words(x.c)) return null;
        const pct = x.p === 1, add = pct ? null : number(x.a, 0.5, 100), rest = whole(x.r, 1, 3600), sets = [];
        (Array.isArray(x.s) ? x.s : []).forEach(s => {
            if (!Array.isArray(s)) return;
            const kind = SHARED_KINDS[s[1]] || '', reps = whole(s[2], 1, 9999), top = whole(s[3], 1, 9999), rpe = whole(s[4], 1, 5), weight = pct ? number(s[5], 1, 200) : null;
            const set = kind === 'drop' ? { weight: null, reps: null } : { weight, reps, ...(top > reps && reps ? { repsMax: top } : {}), ...(rpe ? { rpe } : {}) };
            if (kind) set[kind] = true;
            for (let n = whole(s[0], 1, SHARED_MAX.sets) || 0; n > 0 && sets.length < SHARED_MAX.sets; n--) sets.push({ ...set });
        });
        const target = sets.length || rest ? cleanedTarget({ unit: pct ? 'pct' : 'lb', ...(add ? { add } : {}), ...(rest ? { rest } : {}), sets }) : null;
        return { name: words(x.n), category: words(x.c), cardio: x.k === 1, timed: x.t === 1, target, withAt: whole(x.w, 0, data.e.length - 1) };
    });
    if (!exercises.length || exercises.includes(null)) return null;
    return { name: words(data.n), exercises };
}

// ---- the page it opens on ----

// The same exercise in your list, by name; the one in the same category if there are two.
function sharedMatch(ex, list = getExercises()) {
    const plain = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const same = list.filter(e => plain(e.name) === plain(ex.name) && (e.category === getCardioCategory()) === ex.cardio);
    return same.find(e => plain(e.category) === plain(ex.category)) || same[0] || null;
}

function openSharedWorkout(shared) {
    sharedWorkout = shared;
    renderSharedWorkout();
    document.getElementById('shared-workout').focus({ preventScroll: true });
}

function renderSharedWorkout() {
    const box = document.getElementById('shared-workout'), { name, exercises } = sharedWorkout;
    let fresh = 0;
    const rows = exercises.map((ex, i) => {
        const isNew = !!currentUser && !sharedMatch(ex), t = ex.target;
        if (isNew) fresh++;
        const partner = exercises[ex.withAt] || exercises.find(x => x.withAt === i);
        const sub = [t && t.sets.length ? planTargetSummary(t) : '', planToolsText(t, null), partner && partner !== ex ? `, superset with ${partner.name}` : ''].join('').replace(/^, /, '');
        return `<div class="shared-ex"><span>${escapeHtml(ex.name)}${isNew ? '<span class="prog-tag">New</span>' : ''}</span>${sub ? `<span class="prog-muted prog-small">${escapeHtml(sub)}</span>` : ''}</div>`;
    }).join('');
    // The Home Screen app on an iPhone has its own sign-in, and links never open in it.
    const inBrowser = !currentUser && /iPhone/.test(navigator.userAgent) && !navigator.standalone;
    box.innerHTML = `<div class="shared-page"><button type="button" class="shared-close" data-shared-close>${currentUser ? 'Cancel' : 'Not Now'}</button>`
        + `<h2 id="shared-title">${escapeHtml(name)}</h2><p class="prog-muted">${calPlural(exercises.length, 'exercise')}, shared with you</p>`
        + `<div class="shared-list">${rows}</div>`
        + (fresh ? `<p class="prog-muted prog-small">${fresh === 1 ? 'The new one goes' : 'New ones go'} into your exercises too.</p>` : '')
        + (inBrowser ? `<p class="prog-muted prog-small">Have Koala Mode on your Home Screen? <button type="button" class="link-btn" data-shared-copy>Copy the link</button>, then paste it there: Workouts, + New.</p>` : '')
        + `</div><div class="shared-bar"><button type="button" class="primary-btn" data-shared-save>${currentUser ? 'Save to My Workouts' : 'Sign In to Save It'}</button></div>`;
    box.classList.remove('hidden');
}

function closeSharedWorkout() {
    sharedWorkout = null;
    document.getElementById('shared-workout').classList.add('hidden');
    if (/^#w=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
}

// Its exercises become yours: the ones you have by that name, new ones for the rest.
function saveSharedWorkout() {
    const { name, exercises } = sharedWorkout, cats = getCategories().slice(), list = getExercises().slice(), cardio = getCardioCategory();
    const had = list.length, hadCats = cats.length, targets = {};
    const ids = exercises.map(ex => {
        const own = sharedMatch(ex, list);
        if (own) return own.id;
        let category = ex.cardio ? cardio : cats.find(c => c !== cardio && c.toLowerCase() === ex.category.toLowerCase());
        if (!category) {
            // Named like yours, "Legs" for "Leg Day", before making another category.
            const known = Object.keys(PRESET_EXERCISE_GROUPS).filter(g => PRESET_EXERCISE_GROUPS[g].includes(ex.name)).pop(); // as programAddMissing()
            const groups = ex.cardio ? [] : known ? [known] : presetGroupsForCategory(ex.category);
            category = cats.find(c => c !== cardio && presetGroupsForCategory(c).some(g => groups.includes(g))) || (ex.category === cardio ? `${ex.category} 2` : ex.category);
        }
        if (!cats.includes(category)) cats.push(category);
        const base = uniqueExerciseId(category, ex.name);
        let id = base;
        for (let n = 2; list.some(e => e.id === id); n++) id = `${base}-${n}`;
        list.push({ id, name: ex.name, category, ...(ex.timed ? { timed: true } : {}) });
        return id;
    });
    exercises.forEach((ex, i) => {
        // Seconds for one of you and reps for the other: those sets make no sense here.
        const alike = !!(list.find(e => e.id === ids[i]) || {}).timed === ex.timed, partner = ids[ex.withAt];
        const t = ex.target && (alike ? ex.target : { unit: 'lb', sets: [], ...(ex.target.rest ? { rest: ex.target.rest } : {}) });
        const pair = partner && partner !== ids[i] ? { with: partner } : {};
        if (!targets[ids[i]] && ((t && (t.sets.length || t.rest)) || pair.with)) targets[ids[i]] = { unit: 'lb', sets: [], ...t, ...pair };
    });
    const plans = getPlans(), taken = x => plans.some(p => p.name.toLowerCase() === x.toLowerCase());
    let free = name;
    for (let n = 2; taken(free); n++) free = `${name} ${n}`;
    const plan = { id: `plan-${Date.now()}`, name: free, exerciseIds: [...new Set(ids)], ...(Object.keys(targets).length ? { targets } : {}) };

    // For someone new this is their setup: the wizard goes, and its tour with it.
    setupWizardShown = false;
    if (cats.length > hadCats) saveCategories(cats);
    if (list.length > had) saveExercises(list);
    savePlans([...plans, plan]);
    closeSharedWorkout();
    planFilterFavorites = false;
    planFilterCategories.clear();
    planListOpenId = plan.id;
    renderEverything();
    refreshCategoryDependents();
    switchTab('log');
    if (!activeSession) showWorkoutPane('plan'); // a workout under way stays where it is
    showToast(`${escapeHtml(free)} saved to your workouts`);
}

// Called by app.js once it's known who is signed in (and their data is there), or that nobody is.
function sharedWorkoutFromAddress() {
    if (!/^#w=/.test(location.hash)) return;
    const shared = readSharedWorkout(location.hash);
    if (shared) { openSharedWorkout(shared); return; }
    closeSharedWorkout();
    showAlert("Can't open this workout", 'Part of the link is missing. Ask for it to be sent again.');
}

// "+ New" > Paste a Shared Link: the way in for the Home Screen app, where links don't open.
async function pasteSharedWorkout() {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch (err) { /* not allowed: paste it by hand */ }
    let shared = readSharedWorkout(text);
    if (!shared) {
        text = await openDialog({ title: 'Paste the link', input: '', max: SHARED_MAX.text, action: 'Open' });
        if (!text) return;
        shared = readSharedWorkout(text);
    }
    if (shared) openSharedWorkout(shared);
    else showAlert("That's not a workout link", 'Copy the whole message with the link, then try again.');
}

document.getElementById('shared-workout').addEventListener('click', e => {
    const d = (e.target.closest('button') || { dataset: {} }).dataset;
    if ('sharedClose' in d) closeSharedWorkout();
    else if ('sharedCopy' in d) navigator.clipboard.writeText(location.href).then(() => showToast('Link copied'), () => showToast("Couldn't copy it. Copy the address at the top instead."));
    else if ('sharedSave' in d && currentUser) saveSharedWorkout();
    // The address keeps the workout, so it opens again after signing in.
    else if ('sharedSave' in d) document.getElementById('shared-workout').classList.add('hidden');
});
// Tapped with the app already open in this tab. While it's still loading, it's opened after.
window.addEventListener('hashchange', () => {
    if (document.getElementById('boot-screen').classList.contains('hidden')) sharedWorkoutFromAddress();
});
