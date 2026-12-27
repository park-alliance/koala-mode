// ============ STORAGE (Firestore-backed, synced per signed-in user) ============
// get*/save* keep the exact same synchronous shape the rest of the app already
// relies on: cloudData is an in-memory cache kept current by onSnapshot
// listeners, and save*() updates the cache immediately (optimistic) then
// writes through to Firestore in the background.

const DATA_KEYS = ['categories', 'exercises', 'logs', 'bodyweight', 'nutrition', 'reviews', 'reviewQuestions', 'plans', 'activeSession', 'cardioCategory', 'nutritionGoals', 'profile', 'programs', 'recipes', 'foods'];
const DEFAULT_REVIEW_QUESTIONS = [
    { id: 'activity', label: 'Activity level', options: ['Not Active', 'Light', 'Moderate', 'High'] },
    { id: 'workout', label: 'Workout', options: ['Rest', 'Bad', 'Average', 'Good'] },
    { id: 'water', label: 'Water intake', options: ['Low', 'Okay', 'Good', 'Great'] },
];
// calorieTarget is a manually-set daily base goal. The Today strip adds
// today's live estimated exercise burn (computeTodayExerciseCalories()) on
// top of it for the actual remaining-calories budget. protein/fat/carbs are
// plain g targets.
const DEFAULT_NUTRITION_GOALS = { calorieTarget: 2200, protein: 150, fat: 70, carbs: 200 };
// sex/heightIn (inches, matching the app's lb convention for weight) feed
// computeMaintenanceCalories() - collected once in the first-run setup
// wizard, editable afterward via the maintenance-estimate label itself
// (see initMaintenanceProfileEdit()) since existing users never see the
// wizard again once they have categories.
const DEFAULT_PROFILE = { sex: null, heightIn: null };
const DATA_DEFAULTS = {
    categories: [],
    exercises: [],
    logs: [],
    bodyweight: [],
    nutrition: [],
    reviews: [],
    reviewQuestions: DEFAULT_REVIEW_QUESTIONS,
    plans: [],
    activeSession: null,
    cardioCategory: 'Cardio',
    nutritionGoals: DEFAULT_NUTRITION_GOALS,
    profile: DEFAULT_PROFILE,
    programs: [],
    recipes: [],
    foods: [],
};

// A fresh copy each time: callers push into these arrays, which must never
// change the defaults (the next account signed in would see them).
function dataDefault(key) { return JSON.parse(JSON.stringify(DATA_DEFAULTS[key])); }

let currentUser = null;
let cloudData = JSON.parse(JSON.stringify(DATA_DEFAULTS));
let dataUnsubscribers = [];

function userDoc(key) {
    return db.collection('users').doc(currentUser.uid).collection('appData').doc(key);
}

// Lists saved as "these items were added / removed" rather than as the whole
// list, so two devices (or a phone that was offline) can't wipe out each
// other's entries. true = the order matters. A changed item lands at the end of
// the saved list, so for these the doc also gets `order`: the ids (or category
// names) in the order to show them. Everything else is always a whole-doc
// overwrite.
const MERGED_LISTS = { logs: false, bodyweight: false, nutrition: false, categories: true, exercises: true, plans: true, programs: true, recipes: false, foods: false };

// The items of each merged list as last loaded, synced or written: what a
// save is compared with. Kept as text because callers change items in place.
const syncedItems = {};
const syncedOrder = {}; // the `order` saved with it, or null
// Every version of an item this device has saved since it opened, by
// `key/id`. A sync can briefly show the list as it was a moment ago, so a
// delete or edit takes out all versions of the item, not just the one shown.
const savedVersions = new Map();

// Same text for the same item, whatever order its fields are in.
function itemText(v) {
    if (Array.isArray(v)) return `[${v.map(itemText).join(',')}]`;
    if (v && typeof v === 'object') {
        return `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${itemText(v[k])}`).join(',')}}`;
    }
    return JSON.stringify(v ?? null);
}

// itemText(), remembered per item: a long history is compared on every save. An
// item changed in place since is noticed and read again.
const knownTexts = new WeakMap(); // item -> { copy, text }
function savedText(item) {
    if (!item || typeof item !== 'object') return itemText(item);
    const known = knownTexts.get(item);
    if (known) {
        const keys = Object.keys(item);
        if (keys.length === known.size && keys.every(k => item[k] === known.copy[k] && (typeof item[k] !== 'object' || item[k] === null))) return known.text;
    }
    const text = itemText(item);
    knownTexts.set(item, { copy: { ...item }, size: Object.keys(item).length, text });
    return text;
}

const itemKey = item => (item && typeof item === 'object' ? item.id : item);

// The items in their saved order; any not in it (added on another device) go last.
function inOrder(items, order) {
    if (!Array.isArray(order)) return items;
    const place = new Map(order.map((k, i) => [k, i]));
    const at = item => place.get(itemKey(item)) ?? order.length;
    return [...items].sort((a, b) => at(a) - at(b));
}

// Takes in a doc as saved ({ value, order? }, or null when there is none).
function takeSynced(key, data) {
    let value = data ? data.value : dataDefault(key);
    if (key in MERGED_LISTS) {
        const order = (data && data.order) || null;
        if (Array.isArray(value)) value = withoutCopies(value);
        syncedItems[key] = Array.isArray(value) ? value.map(itemText) : null;
        syncedOrder[key] = order;
        if (MERGED_LISTS[key] && Array.isArray(value)) value = inOrder(oneOfEach(key, value), order);
    }
    cloudData[key] = value;
}

// Leaves out exact copies (same id and every field the same). One is left when a
// set edited on two devices is then made the same again, and arrayUnion /
// arrayRemove can't tell copies apart, so each save sent the whole list and
// could wipe out sets logged on the other device. Items with no id all stay.
function withoutCopies(items) {
    const texts = items.map(savedText);
    if (new Set(texts).size === texts.length) return items;
    const seen = new Set();
    return items.filter((item, i) => itemKey(item) == null || (!seen.has(texts[i]) && seen.add(texts[i])));
}

// The same item changed on two devices at once is saved as both versions. Show
// the one that arrived last; the next save clears the other out. Not done for
// logs and the like, where old sets may share an id and must all stay.
function oneOfEach(key, items) {
    const last = new Map(items.map((item, i) => [itemKey(item), i]));
    const list = items.filter((item, i) => itemKey(item) == null || last.get(itemKey(item)) === i);
    if (key !== 'programs') return list;
    // Two devices can each start a program: only the newest stays active.
    const started = p => Number(String(p.id).split('-')[1]) || 0;
    const active = list.filter(p => p.status === 'active').sort((a, b) => started(b) - started(a));
    return list.map(p => (active.indexOf(p) > 0 ? { ...p, status: 'ended' } : p));
}

// What changed in a merged list since the last sync: { added, removed }
// (texts) and `order` when that has to be saved too, or null when the list has
// to be written whole.
function listChanges(key, before, after) {
    const had = new Set(before), has = new Set(after);
    // Two identical items can't be told apart by arrayUnion / arrayRemove.
    if (had.size !== before.length || has.size !== after.length) return null;
    const added = after.filter(t => !had.has(t));
    const removed = before.filter(t => !has.has(t));
    let order = null;
    if (MERGED_LISTS[key]) {
        const saved = before.filter(t => has.has(t)).concat(added).map(t => JSON.parse(t));
        const shown = inOrder(saved, syncedOrder[key]).map(itemText);
        if (shown.some((t, i) => t !== after[i])) order = after.map(t => itemKey(JSON.parse(t)));
    }
    return { added, removed, order };
}

// ---- Lists too long for one doc ----
// A Firestore doc holds 1 MiB, about 8,000 sets. When one is nearly full the list
// carries on in `logs-2`, `logs-3`... up to `logs-15` (its "parts"; `logs` is
// part 1). The rest of the app only ever sees one joined list. Old items never
// move by themselves. How it works and why: notes/storage-plan.md.
const SPLIT_LISTS = ['logs', 'nutrition'];
const MAX_PARTS = 15; // about 90,000 sets; also in firestore.rules
// If this is ever turned off, parts that exist are still read and saved to, but no
// new one is made. Never go back to a version from before parts (Dec 23, 2026).
let startNewParts = true;
// Bytes, counted with 32 extra per item (Google may add that to each one).
// startAt leaves room in a part for sets still waiting on an offline phone.
const PART_SIZES = { prepareAt: 800000, startAt: 900000, editUpTo: 1000000 };

// key -> Map(part number -> { items, texts, bytes, ready, stale }). texts: the
// items as saved. ready: the server has this doc, so a set sent there can't be
// refused for a missing rule. stale: changed here, so read it again next sync.
const listParts = {};

function partDoc(key, n) { return userDoc(n === 1 ? key : `${key}-${n}`); }
function partNumber(key, docId) {
    if (docId === key) return 1;
    const n = Number(docId.slice(key.length + 1));
    return docId.startsWith(`${key}-`) && n >= 2 && n <= MAX_PARTS && docId === `${key}-${n}` ? n : 0;
}
// One listener for all parts, so a set moving between two is never seen twice.
// Names sort as text, so -10 to -15 come before -2 and fall inside this range too.
function partsQuery(key) {
    const name = firebase.firestore.FieldPath.documentId();
    return db.collection('users').doc(currentUser.uid).collection('appData')
        .where(name, '>=', key).where(name, '<=', `${key}-9`);
}

const itemBytes = item => storedBytes(item) + 32;
function partBytes(part) {
    if (part.bytes == null) part.bytes = part.items.reduce((n, item) => n + itemBytes(item), 0);
    return part.bytes;
}

// Takes in the parts as saved, and joins them into the one list the app uses.
function takeSyncedParts(key, snap) {
    const before = listParts[key] || new Map();
    const changed = new Set(snap.docChanges().map(c => c.doc.id));
    const parts = new Map();
    snap.docs.forEach(doc => {
        const n = partNumber(key, doc.id);
        if (!n) return;
        const old = before.get(n);
        const ready = n === 1 || !!(old && old.ready) || !doc.metadata.hasPendingWrites;
        if (old && !old.stale && !changed.has(doc.id)) { parts.set(n, { ...old, ready }); return; }
        const value = doc.data().value;
        const items = Array.isArray(value) ? value : [];
        parts.set(n, { items, texts: items.map(savedText), bytes: null, ready, stale: false });
    });
    // The phone's own copy not having a part doesn't mean it's gone.
    if (snap.metadata.fromCache) before.forEach((old, n) => { if (!parts.has(n)) parts.set(n, old); });
    listParts[key] = new Map([...parts].sort((a, b) => a[0] - b[0]));

    const list = [], seen = new Set();
    listParts[key].forEach(part => part.items.forEach((item, i) => {
        if (itemKey(item) != null) { // exact copies once, see withoutCopies()
            if (seen.has(part.texts[i])) return;
            seen.add(part.texts[i]);
        }
        list.push(item);
    }));
    cloudData[key] = list;
}

// Makes the next part's doc ahead of time, while online. Sets only go there once
// the server has it: until then (no signal, or its rule isn't published) they
// stay in the part before, which still has room. Never writes `value`, so two
// devices doing this at once can't clear each other's sets.
const preparingPart = {}; // key -> the promise of one being made
function prepareNextPart(key, force = false) {
    if (!preparingPart[key]) {
        const making = makeNextPart(key, force).finally(() => { if (preparingPart[key] === making) delete preparingPart[key]; });
        preparingPart[key] = making;
    }
    return preparingPart[key];
}
async function makeNextPart(key, force) {
    const parts = listParts[key];
    if (!startNewParts || !parts || !parts.size) return false;
    const last = Math.max(...parts.keys());
    if (last >= MAX_PARTS) return false;
    if (!force && partBytes(parts.get(last)) < PART_SIZES.prepareAt) return false;
    const user = currentUser;
    try {
        await partDoc(key, last + 1).set({ part: last + 1 }, { merge: true });
        if (currentUser !== user || !listParts[key]) return false;
        const made = listParts[key].get(last + 1) || { items: [], texts: [], bytes: 0, stale: true };
        listParts[key].set(last + 1, { ...made, ready: true });
        return true;
    } catch (err) {
        console.warn(`Couldn't make ${key}-${last + 1}:`, err.code);
        return false;
    }
}

// Where new items go: the last part in use, or the next one when that is full
// enough. With nowhere better they stay in the last one.
// size(n): a part's bytes, with the items placed so far.
function choosePart(parts, placed, size, bytes) {
    const usable = [...parts.keys()].filter(n => parts.get(n).ready || parts.get(n).texts.length);
    let at = Math.max(1, ...usable.filter(n => parts.get(n).texts.length || placed.has(n)));
    const fits = n => size(n) + bytes <= PART_SIZES.startAt;
    if (!fits(at)) at = usable.find(n => n > at && fits(n)) ?? at;
    if (size(at) + bytes > PART_SIZES.editUpTo) at = usable.find(fits) ?? at; // room made by deletes
    return at;
}

// What saving this list means for each part: Map(part number -> { remove, add,
// whole }), all texts. Every text that's gone is taken out of every part that has
// it, and every new one goes into exactly one, so nothing is lost or doubled
// wherever it lands.
function partChanges(key, value) {
    const parts = listParts[key];
    const plan = new Map();
    const change = n => { if (!plan.has(n)) plan.set(n, { remove: new Set(), add: [], whole: false }); return plan.get(n); };
    const list = withoutCopies(value), texts = list.map(savedText);
    const want = new Map(), have = new Map();
    texts.forEach(t => want.set(t, (want.get(t) || 0) + 1));
    parts.forEach(part => part.texts.forEach(t => have.set(t, (have.get(t) || 0) + 1)));

    const homes = new Map(); // id -> parts its old versions are taken out of
    parts.forEach((part, n) => part.texts.forEach(t => {
        if (want.has(t) || change(n).remove.has(t)) return;
        change(n).remove.add(t);
        const id = itemKey(JSON.parse(t));
        if (id != null) homes.set(id, [...(homes.get(id) || []), n]);
    }));
    const added = [];
    const counted = new Set();
    list.forEach((item, i) => {
        const t = texts[i], count = want.get(t), had = have.get(t) || 0;
        if (itemKey(item) != null) { if (!had) added.push({ t, item }); return; }
        if (counted.has(t)) return;
        counted.add(t);
        // Items with no id: arrayUnion / arrayRemove can't count identical ones,
        // so a part where their number changes is written whole.
        for (let i = had; i < count; i++) added.push({ t, item, whole: count > 1 });
        let extra = had - count;
        [...parts.keys()].reverse().forEach(n => {
            const here = parts.get(n).texts.filter(x => x === t).length;
            const drop = Math.max(0, Math.min(extra, here));
            if (!drop) return;
            extra -= drop;
            const c = change(n);
            c.whole = true;
            c.drop = new Map([...(c.drop || []), [t, drop]]);
        });
    });

    const several = parts.size > 1;
    const placed = new Map(); // part number -> bytes added
    const size = n => { // only worked out for the parts that are looked at
        const out = plan.has(n) ? plan.get(n) : { remove: [] };
        if (out.out == null) { out.out = 0; out.remove.forEach(t => { out.out += itemBytes(JSON.parse(t)); }); }
        return partBytes(parts.get(n)) - out.out + (placed.get(n) || 0);
    };
    added.forEach(({ t, item, whole }) => {
        let n = 1;
        if (several) {
            const bytes = itemBytes(item);
            const home = (homes.get(itemKey(item)) || []).shift(); // an edit stays where it was
            n = home && size(home) + bytes <= PART_SIZES.editUpTo ? home : choosePart(parts, placed, size, bytes);
            placed.set(n, (placed.get(n) || 0) + bytes);
        }
        const c = change(n);
        c.add.push(t);
        if (whole) c.whole = true;
    });

    // Older versions of these items that this device saved, see savedVersions.
    plan.forEach((c, n) => [...c.remove, ...c.add].forEach(t => {
        const id = itemKey(JSON.parse(t));
        const versions = id != null && savedVersions.get(`${key}/${id}`);
        if (versions) versions.forEach((at, old) => { if (!want.has(old)) change(at).remove.add(old); });
    }));
    return { plan, size };
}

function saveParts(key, value) {
    if (!listParts[key]) listParts[key] = new Map();
    const parts = listParts[key];
    if (!parts.has(1)) parts.set(1, { items: [], texts: [], bytes: null, ready: true, stale: true });
    const { plan } = partChanges(key, value);
    if (!plan.size) return null;
    const { arrayUnion, arrayRemove } = firebase.firestore.FieldValue;
    const batch = db.batch();
    plan.forEach((c, n) => {
        const ref = partDoc(key, n), part = parts.get(n) || { texts: [], ready: false };
        const drop = new Map(c.drop || []);
        const next = part.texts.filter(t => {
            if (c.remove.has(t)) return false;
            if (!drop.get(t)) return true;
            drop.set(t, drop.get(t) - 1);
            return false;
        }).concat(c.add);
        if (c.whole) batch.set(ref, { value: next.map(t => JSON.parse(t)) }, { merge: true });
        else {
            if (c.remove.size) batch.set(ref, { value: arrayRemove(...[...c.remove].map(t => JSON.parse(t))) }, { merge: true });
            if (c.add.length) batch.set(ref, { value: arrayUnion(...c.add.map(t => JSON.parse(t))) }, { merge: true });
        }
        c.add.forEach(t => {
            const id = itemKey(JSON.parse(t));
            if (id == null) return;
            const versions = savedVersions.get(`${key}/${id}`) || new Map();
            savedVersions.set(`${key}/${id}`, versions.set(t, n));
        });
        parts.set(n, { ...part, items: next.map(t => JSON.parse(t)), texts: next, bytes: null, stale: true });
    });
    return batch.commit();
}

// Can these be added without a part going over its limit?
function partsHaveRoom(key, extra) {
    const { plan, size } = partChanges(key, [...cloudData[key], ...extra]);
    if (listParts[key].size === 1) {
        if (!startNewParts) return storedBytes(cloudData[key]) + storedBytes(extra) <= DOC_LIMIT_BYTES * 0.95;
        return partBytes(listParts[key].get(1)) + extra.reduce((n, item) => n + itemBytes(item), 0) <= PART_SIZES.editUpTo;
    }
    return [...plan].every(([n, c]) => !c.add.length || size(n) <= PART_SIZES.editUpTo);
}

// For an import: makes as many new parts as it needs first. Says 'ok', 'full', or
// 'signal' when the server can't be reached in time: a phone can think it's
// online when it isn't, and Firestore would wait for as long as that lasts.
let roomTimeoutMs = 15000;
async function makeRoomFor(key, extra) {
    const late = new Promise(resolve => setTimeout(() => resolve('late'), roomTimeoutMs));
    let backedUp = false;
    while (!partsHaveRoom(key, extra)) {
        if (!startNewParts || Math.max(...listParts[key].keys()) >= MAX_PARTS) return 'full';
        if (navigator.onLine === false) return 'signal';
        if (!backedUp) {
            backedUp = true; // tried once; an import goes on without it
            if (await Promise.race([keepBackup(key, true), late]) === 'late') return 'signal';
            if (!listParts[key]) return 'full'; // signed out meanwhile
        }
        const waiting = !!preparingPart[key]; // one already on its way may have been for something else
        const made = await Promise.race([prepareNextPart(key, true), late]);
        if (made === 'late') return 'signal';
        if (!listParts[key]) return 'full'; // signed out meanwhile
        if (!made && !waiting) return 'full';
    }
    return 'ok';
}

// ---- The automatic backup ----
// Before a list carries on in its second doc, the account is copied to
// `backup-<doc>`, and afterwards every set is checked against that copy. What it
// found is only written down in the `backup` doc, for whoever runs the app; people
// see something only when sets are missing. How it works: notes/storage-plan.md.
let backups = null; // what the `backup` doc says, once read: { counts, logs?, nutrition? }
let backupsStale = false;
const backingUp = {}; // key -> the promise of one being made
const backupFailedAt = {};
const BACKUP_RETRY_MS = 10 * 60 * 1000;
let backupWaitMs = 10000; // one that takes longer goes on, and is looked at again after the next sync
const lookingAfter = new Set(); // lists being looked at now
const lookAgain = new Set(); // and those that changed meanwhile
const checkedHere = new Set(); // lists checked since the app was opened
const lastSaved = {}; // key -> the list as this device last saved it, once in parts

function backupDoc(uid, id) {
    return db.collection('users').doc(uid).collection('appData').doc(id ? `backup-${id}` : 'backup');
}
const setsMoved = key => [...listParts[key]].some(([n, part]) => n > 1 && part.texts.length);

// On opening and after each sync from the server. An ordinary account stops at the first line.
async function lookAfterParts(key) {
    const sizes = [...listParts[key].values()].map(partBytes); // the next doc may be there already, still empty
    if (!startNewParts || (!setsMoved(key) && !sizes.some(bytes => bytes >= PART_SIZES.prepareAt))) return;
    if (setsMoved(key)) prepareNextPart(key); // only the first new doc waits for the backup
    if (lookingAfter.has(key)) { lookAgain.add(key); return; }
    lookingAfter.add(key);
    const user = currentUser;
    try {
        await db.waitForPendingWrites(); // the copy is made from what the server has
        if (currentUser !== user || !listParts[key]) return;
        // With no backup the next doc waits, but never so long that logging stops.
        const kept = await Promise.race([keepBackup(key), new Promise(resolve => setTimeout(() => resolve(false), backupWaitMs))]);
        if (currentUser !== user || !listParts[key]) return;
        if (kept || sizes.some(bytes => bytes >= PART_SIZES.editUpTo)) await prepareNextPart(key);
        if (kept && currentUser === user && listParts[key] && setsMoved(key)) await checkAgainstBackup(key);
    } catch (err) {
        console.warn(`Couldn't look after ${key}:`, err.code || err);
    } finally {
        lookingAfter.delete(key);
        if (lookAgain.delete(key) && listParts[key]) lookAfterParts(key);
    }
}

// Is there a backup from before this list went on in a second doc? Makes one if
// not, and a fresh one each day until then. now: don't wait after a failed try.
async function keepBackup(key, now = false) {
    const user = currentUser;
    try {
        if (!backups || backupsStale) {
            const snap = await backupDoc(user.uid).get({ source: 'server' });
            if (currentUser !== user) return false;
            backups = (snap.exists && snap.data().value) || {};
            backupsStale = false;
        }
    } catch (err) { return !!(backups && backups[key]); }
    const have = backups[key];
    if (have && (have.day === todayStr() || have.checks || setsMoved(key))) return true;
    if (!now && Date.now() - (backupFailedAt[key] || -Infinity) < BACKUP_RETRY_MS) return !!have;
    if (!backingUp[key]) {
        const making = backUp(key).finally(() => { if (backingUp[key] === making) delete backingUp[key]; });
        backingUp[key] = making;
    }
    return (await backingUp[key]) || !!have;
}

// Copies from what the server holds, not from this device. Transactions only work
// online and never wait in the queue, so an old copy can't arrive later on.
async function backUp(key, tries = 3) {
    const user = currentUser, info = backupDoc(user.uid);
    const source = id => db.collection('users').doc(user.uid).collection('appData').doc(id);
    const partIds = k => [...listParts[k].keys()].map(n => (n === 1 ? k : `${k}-${n}`));
    // Checked already, or another device was first.
    const done = info => info[key] && (info[key].checks || info[key].day === todayStr());
    try {
        // The other long list is left alone once it has a backup of its own.
        const lists = SPLIT_LISTS.filter(k => k === key || !backups[k]);
        for (const id of lists.flatMap(partIds)) { // one at a time: each can be 1 MB
            await db.runTransaction(async t => {
                const [was, doc] = await Promise.all([t.get(info), t.get(source(id))]);
                const items = doc.exists && doc.data().value;
                const before = (was.exists && was.data().value) || {};
                if (!Array.isArray(items) || done(before)) return;
                if (items.length < ((before.counts || {})[id] || 0)) return; // never a shorter one over a longer one
                t.set(backupDoc(user.uid, id), { value: items });
                t.set(info, { value: { counts: { [id]: items.length } } }, { merge: true });
            });
            if (currentUser !== user) return false;
        }
        const rest = DATA_KEYS.filter(k => !SPLIT_LISTS.includes(k) && k !== 'activeSession');
        const saved = await db.runTransaction(async t => {
            const [was, ...docs] = await Promise.all([info, ...rest.map(source)].map(ref => t.get(ref)));
            const before = (was.exists && was.data().value) || {};
            if (done(before)) return before;
            docs.forEach((doc, i) => { if (doc.exists) t.set(backupDoc(user.uid, rest[i]), doc.data()); });
            const docIds = partIds(key).filter(id => (before.counts || {})[id]);
            const made = { day: todayStr(), at: new Date().toISOString(), docs: docIds, items: docIds.reduce((n, id) => n + before.counts[id], 0) };
            t.set(info, { value: { [key]: made } }, { merge: true });
            return { ...before, [key]: made };
        });
        if (currentUser !== user) return false;
        backups = { ...saved, ...backups, counts: saved.counts, [key]: saved[key] }; // the other list may be further on
        return true;
    } catch (err) {
        console.warn(`Couldn't back up ${key}:`, err.code || err);
        if (currentUser !== user) return false;
        // Two devices at once: Firestore turns one down. By then the other may have made it.
        if (tries > 1 && ['already-exists', 'aborted', 'failed-precondition'].includes(err.code)) {
            await new Promise(resolve => setTimeout(resolve, 300 + Math.random() * 700));
            return currentUser === user ? backUp(key, tries - 1) : false;
        }
        backupFailedAt[key] = Date.now();
        backupsStale = true; // another device may have just made it: ask again
        return false;
    }
}

// The items of one list that aren't in another. An edited set still has its id,
// so it counts as there. Old sets can share an id: then the number has to match.
function itemsNotIn(items, list) {
    const name = item => itemKey(item) ?? savedText(item);
    const count = new Map(), texts = new Set(list.map(savedText)), groups = new Map();
    withoutCopies(list).forEach(item => count.set(name(item), (count.get(name(item)) || 0) + 1));
    withoutCopies(items).forEach(item => groups.set(name(item), [...(groups.get(name(item)) || []), item]));
    return [...groups].flatMap(([id, same]) => {
        const gone = same.length - (count.get(id) || 0);
        if (gone <= 0) return [];
        return (itemKey(same[0]) == null ? same : same.filter(item => !texts.has(savedText(item)))).slice(0, gone);
    });
}

// Reads all parts and the backup in a transaction: those reads always come from the
// server. A plain get() can answer from the open listener, which may be behind.
async function compareWithBackup(key) {
    const uid = currentUser.uid, have = backups[key], mine = lastSaved[key] || [];
    const partRefs = Array.from({ length: MAX_PARTS }, (_, i) => partDoc(key, i + 1));
    const read = (t, refs) => Promise.all(refs.map(async ref => { const d = await t.get(ref); return (d.exists && d.data().value) || []; }));
    const [saved, kept] = await db.runTransaction(async t =>
        [(await read(t, partRefs)).flat(), (await read(t, have.docs.map(id => backupDoc(uid, id)))).flat()]);
    const newer = [...(have.lost || []), ...mine];
    const lost = itemsNotIn(newer, [...saved, ...kept]); // logged after the backup, so only known here
    const once = withoutCopies(saved);
    return { total: once.length, doubled: saved.length - once.length, lost, missing: [...itemsNotIn(kept, saved), ...lost] };
}

function writeCheck(key, result) {
    const uid = currentUser.uid;
    backups = { ...backups, [key]: { ...backups[key], ...result } };
    return backupDoc(uid).set({ value: { [key]: result } }, { merge: true });
}

const itemWord = key => (key === 'logs' ? 'set' : 'food entry');

// Right after the first sets went into the second doc, and once more the next time
// the app is opened. Sets that are missing are never put back without asking.
async function checkAgainstBackup(key) {
    const have = backups[key], user = currentUser;
    if (checkedHere.has(key) || (have.checks >= 2 && !have.missing)) return;
    checkedHere.add(key);
    try {
        await db.waitForPendingWrites();
        let found = await compareWithBackup(key);
        if (found.missing.length) { // something may have been on its way
            await new Promise(resolve => setTimeout(resolve, 3000));
            if (currentUser !== user) return;
            await db.waitForPendingWrites();
            found = await compareWithBackup(key);
        }
        if (currentUser !== user) return;
        const { total, doubled, missing, lost } = found;
        await writeCheck(key, {
            checks: (have.checks || 0) + 1, checkedAt: new Date().toISOString(), total, doubled, missing: missing.length, lost,
            result: missing.length ? `${plural(missing.length, itemWord(key))} missing` : `All ${plural(total, itemWord(key))} are there`,
        });
        if (missing.length && currentUser === user) {
            showActionToast(`${plural(missing.length, itemWord(key))} may be missing.`, 'Look', () => askAboutMissing(key, missing.length), 15000);
        }
    } catch (err) {
        checkedHere.delete(key);
        throw err;
    }
}

async function askAboutMissing(key, count) {
    const user = currentUser, one = count === 1;
    const choice = await chooseSheet(`${plural(count, itemWord(key))} may be missing`, [
        { value: 'back', label: one ? 'Put it back' : 'Put them back' },
        { value: 'deleted', label: one ? 'I deleted it' : 'I deleted them' },
    ], `${one ? 'It is' : 'They are'} in your backup but not in your ${key === 'logs' ? 'workout history' : 'food log'}. Nothing else changes.`, 'Not now');
    if (!choice || currentUser !== user) return;
    try {
        if (choice === 'deleted') {
            await writeCheck(key, { checks: 2, missing: 0, lost: [], leftOut: count, result: `${plural(count, itemWord(key))} left out: deleted on purpose` });
            return;
        }
        const { missing } = await compareWithBackup(key);
        const room = missing.length ? await makeRoomFor(key, missing) : 'ok';
        if (currentUser !== user) return;
        if (room !== 'ok') throw new Error(room);
        if (missing.length) (key === 'logs' ? saveLogs : saveNutrition)([...cloudData[key], ...missing]);
        renderEverything();
        showToast(`${plural(missing.length, itemWord(key))} put back`);
        checkedHere.delete(key);
        await checkAgainstBackup(key);
    } catch (err) {
        console.warn(`Couldn't put back ${key}:`, err.code || err);
        if (currentUser === user) showAlert("Couldn't do that yet", 'Your backup is still there. Open the app again when you have signal.');
    }
}

function syncWrite(key, value) {
    if (SPLIT_LISTS.includes(key) && Array.isArray(value)) {
        const saving = saveParts(key, value);
        if (listParts[key].size > 1) lastSaved[key] = [...value];
        if (saving) reportFailedSave(key, saving);
        return;
    }
    const ref = userDoc(key);
    const before = syncedItems[key];
    let changes = null;
    if (key in MERGED_LISTS && Array.isArray(value)) {
        const after = withoutCopies(value).map(itemText);
        changes = before ? listChanges(key, before, after) : null;
        syncedItems[key] = after;
        if (!changes) syncedOrder[key] = null;
        else if (changes.order) syncedOrder[key] = changes.order;
    }
    let saving;
    if (changes) {
        const { arrayUnion, arrayRemove } = firebase.firestore.FieldValue;
        if (!changes.added.length && !changes.removed.length && !changes.order) return;
        const added = changes.added.map(t => JSON.parse(t));
        const removed = new Set(changes.removed);
        const now = new Set(syncedItems[key]);
        const versionsOf = item => (item && item.id != null && savedVersions.get(`${key}/${item.id}`)) || [];
        [...changes.removed.map(t => JSON.parse(t)), ...added].forEach(item =>
            versionsOf(item).forEach(t => { if (!now.has(t)) removed.add(t); }));
        added.forEach((item, i) => {
            if (item && item.id != null) savedVersions.set(`${key}/${item.id}`, new Set([...versionsOf(item), changes.added[i]]));
        });
        const batch = db.batch();
        if (removed.size) batch.set(ref, { value: arrayRemove(...[...removed].map(t => JSON.parse(t))) }, { merge: true });
        if (added.length) batch.set(ref, { value: arrayUnion(...added) }, { merge: true });
        if (changes.order) batch.set(ref, { order: changes.order }, { merge: true });
        saving = batch.commit();
    } else {
        saving = ref.set({ value });
    }
    reportFailedSave(key, saving);
}

function reportFailedSave(key, saving) {
    saving.catch(err => {
        console.error(`Failed to save ${key}:`, err);
        showToast(saveErrorText(key, err), 8000);
    });
}

// Offline saves wait in a queue and don't end up here; these were turned down.
// Firestore holds 1 MiB per doc; the log carries on in another one before that.
function saveErrorText(key, err) {
    if (err && (err.code === 'invalid-argument' || err.code === 'resource-exhausted') && docIsNearlyFull(key)) {
        return `Not saved. Your ${key === 'logs' ? 'workout history' : 'saved data'} has reached its size limit, so export it in Tools > Data and get in touch through Help and support.`;
    }
    return "Couldn't save that. Reload the app and try again.";
}

const DOC_LIMIT_BYTES = 1048576;
const textEncoder = new TextEncoder();
// Firestore's own size rules: text + 1, numbers 8, true / false / null 1, field names + 1.
function storedBytes(v) {
    if (v === null || v === undefined || typeof v === 'boolean') return 1;
    if (typeof v === 'number') return 8;
    if (typeof v === 'string') return textEncoder.encode(v).length + 1;
    if (Array.isArray(v)) return v.reduce((n, x) => n + storedBytes(x), 0);
    return Object.keys(v).reduce((n, k) => n + k.length + 1 + storedBytes(v[k]), 0);
}
function docIsNearlyFull(key) {
    const lists = listParts[key] ? [...listParts[key].values()].map(p => p.items) : [cloudData[key]];
    return lists.some(list => storedBytes(list) > DOC_LIMIT_BYTES * 0.95);
}

// Takes HTML (not text) so callers can include an inline icon (e.g. the PR
// toast's trophy) - callers passing dynamic values must escapeHtml() them.
let toastTimeout = null;
function showToast(html, ms = 4000) {
    const toast = document.getElementById('toast');
    toast.innerHTML = html;
    toast.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toast.classList.add('hidden'), ms);
}

// Toast with one button, for the less likely choice after something was done.
function showActionToast(message, label, onTap, ms = 6000) {
    const uid = currentUser && currentUser.uid;
    showToast(`${escapeHtml(message)} <button type="button" class="toast-undo-btn">${escapeHtml(label)}</button>`, ms);
    document.querySelector('#toast .toast-undo-btn').addEventListener('click', () => {
        document.getElementById('toast').classList.add('hidden');
        if (currentUser && currentUser.uid === uid) onTap();
    });
}

// Toast with an Undo button: deletes happen right away, iPhone style,
// instead of asking first. message is plain text. Undo is ignored if a
// different account has signed in since.
function showUndoToast(message, onUndo, ms = 6000) {
    showActionToast(message, 'Undo', onUndo, ms);
}

// Removes the item with this id (or several, with ids) from a stored list
// and offers Undo, which puts them back in their old places in the list as
// it is by then (so anything logged in between is kept).
function deleteWithUndo({ get, save, id, ids = [id], message, after }) {
    const gone = new Set(ids.map(String));
    const removed = get().map((item, index) => ({ item, index })).filter(r => gone.has(String(r.item.id)));
    if (!removed.length) return;
    save(get().filter(x => !gone.has(String(x.id))));
    after();
    showUndoToast(message, () => {
        const current = [...get()];
        const have = new Set(current.map(x => String(x.id)));
        const missing = removed.filter(r => !have.has(String(r.item.id)));
        if (!missing.length) return;
        missing.forEach(r => current.splice(Math.min(r.index, current.length), 0, r.item));
        save(current);
        after();
    });
}

// ============ DRAG TO REORDER ============
// Rows with a three-line handle at the right. The page still scrolls anywhere
// but on the handle. The list isn't touched during the drag: the row follows
// the finger, the others make room, and letting go calls onMove once.
let dragRowBusy = false; // a sync doesn't redraw a list while one of its rows is held

function dragHandleHtml(name) {
    return `<button type="button" class="drag-handle" data-drag-handle title="Drag to reorder" aria-label="Move ${escapeHtml(name)}. Drag, or press the up and down arrow keys.">${ICON_DRAG}</button>`;
}

// container stays put when its rows are redrawn. Rows carry data-drag-row and
// are next to each other in one parent. onMove(from, to, row) saves the new order
// and redraws.
function initDragRows(container, onMove) {
    const scroller = document.querySelector('main');
    const rowsOf = row => [...row.parentElement.querySelectorAll(':scope > [data-drag-row]')];
    let drag = null;

    // Where the held row would land, and the others moved out of its way.
    const place = () => {
        const { rows, from, tops, heights, y0, scroll0 } = drag;
        const dy = drag.y - y0 + scroller.scrollTop - scroll0;
        const last = rows.length - 1;
        const low = tops[0] - tops[from], high = tops[last] + heights[last] - tops[from] - heights[from];
        const shift = Math.max(low, Math.min(high, dy));
        const top = tops[from] + shift, bottom = top + heights[from];
        let to = from;
        rows.forEach((_, i) => {
            const mid = tops[i] + heights[i] / 2;
            if (i < from && top < mid) to = Math.min(to, i);
            if (i > from && bottom > mid) to = i;
        });
        drag.to = to;
        rows.forEach((row, i) => {
            if (i === from) row.style.transform = `translateY(${shift}px)`;
            else row.style.transform = i > from && i <= to ? `translateY(${-heights[from]}px)` : i < from && i >= to ? `translateY(${heights[from]}px)` : '';
        });
    };

    // Near the top or bottom edge the page scrolls along.
    const autoScroll = now => {
        if (!drag || drag.done) return;
        const box = scroller.getBoundingClientRect(), edge = 70;
        const over = Math.max(-1.5, Math.min(1.5, drag.y < box.top + edge ? (drag.y - box.top - edge) / edge : drag.y > box.bottom - edge ? (drag.y - box.bottom + edge) / edge : 0));
        if (over && drag.moved) {
            scroller.scrollTop += over * 0.5 * Math.min(40, now - drag.time);
            place();
        }
        drag.time = now;
        drag.frame = requestAnimationFrame(autoScroll);
    };

    const finish = drop => {
        if (!drag || drag.done) return;
        const { rows, from, tops, heights, handle, pointerId } = drag;
        const to = drop ? drag.to : from, row = rows[from];
        drag.done = true;
        cancelAnimationFrame(drag.frame);
        if (pointerId !== null && handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
        const end = () => {
            rows.forEach(r => { r.style.transform = ''; r.classList.remove('drag-held'); });
            row.parentElement?.classList.remove('drag-list');
            document.documentElement.classList.remove('dragging-row');
            drag = null;
            dragRowBusy = false;
            if (to !== from && row.isConnected) onMove(from, to, row);
        };
        // Let it settle into its place first.
        const rest = to > from ? tops[to] + heights[to] - heights[from] - tops[from] : tops[to] - tops[from];
        if (!drag.moved || matchMedia('(prefers-reduced-motion: reduce)').matches) { end(); return; }
        if (to === from) rows.forEach(r => { r.style.transform = ''; });
        row.classList.add('drag-settling');
        row.style.transform = `translateY(${rest}px)`;
        setTimeout(() => { row.classList.remove('drag-settling'); end(); }, 140);
    };

    const grab = (handle, y, pointerId) => {
        const row = handle.closest('[data-drag-row]'), rows = rowsOf(row);
        if (rows.length < 2) return false;
        if (document.activeElement && document.activeElement.matches('input')) document.activeElement.blur(); // puts the keyboard away
        const boxes = rows.map(r => r.getBoundingClientRect());
        drag = {
            handle, rows, from: rows.indexOf(row), to: rows.indexOf(row), tops: boxes.map(b => b.top), heights: boxes.map(b => b.height),
            y0: y, y, scroll0: scroller.scrollTop, pointerId, moved: false, time: performance.now(),
        };
        dragRowBusy = true;
        row.parentElement.classList.add('drag-list');
        row.classList.add('drag-held');
        document.documentElement.classList.add('dragging-row');
        drag.frame = requestAnimationFrame(autoScroll);
        return true;
    };
    const moveTo = y => {
        drag.y = y;
        if (Math.abs(drag.y - drag.y0) > 3) drag.moved = true;
        if (drag.moved) place();
    };

    // A finger uses touch events: they always stay with the handle, and
    // preventDefault keeps the page still. iPhone Safari can lose pointer events
    // that start on something inside the handle (WebKit bug 203364).
    container.addEventListener('touchstart', e => {
        const handle = e.target.closest('[data-drag-handle]');
        // Not cancelable: the page is still scrolling from a flick.
        if (!handle || dragRowBusy || e.touches.length !== 1 || !e.cancelable) return;
        const touch = e.changedTouches[0];
        if (!grab(handle, touch.clientY, null)) return;
        e.preventDefault();
        const mine = ev => [...ev.changedTouches].find(t => t.identifier === touch.identifier);
        const stop = new AbortController(), on = { passive: false, signal: stop.signal };
        handle.addEventListener('touchmove', ev => {
            if (ev.cancelable) ev.preventDefault();
            const t = mine(ev);
            if (t && drag && !drag.done) moveTo(t.clientY);
        }, on);
        ['touchend', 'touchcancel'].forEach(type => handle.addEventListener(type, ev => {
            if (!mine(ev)) return;
            stop.abort();
            finish(type === 'touchend');
        }, on));
    }, { passive: false });

    // A mouse or pen uses pointer events.
    container.addEventListener('pointerdown', e => {
        const handle = e.target.closest('[data-drag-handle]');
        if (!handle || dragRowBusy || e.pointerType === 'touch' || !e.isPrimary || e.button !== 0) return;
        if (grab(handle, e.clientY, e.pointerId)) handle.setPointerCapture(e.pointerId);
    });
    container.addEventListener('pointermove', e => { if (drag && !drag.done && e.pointerId === drag.pointerId) moveTo(e.clientY); });
    container.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.pointerId) finish(true); });
    ['pointercancel', 'lostpointercapture'].forEach(type => container.addEventListener(type, e => { if (drag && e.pointerId === drag.pointerId) finish(false); }));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && drag) finish(false); });

    container.addEventListener('keydown', e => {
        const handle = e.target.closest('[data-drag-handle]');
        const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        if (!handle || !step || dragRowBusy) return;
        e.preventDefault();
        const row = handle.closest('[data-drag-row]'), rows = rowsOf(row), from = rows.indexOf(row), to = from + step;
        if (to < 0 || to >= rows.length) return;
        // A row can hold a list of its own: stay among rows of the same kind.
        const kind = row.dataset.dragRow;
        const handles = () => [...container.querySelectorAll('[data-drag-handle]')].filter(h => h.closest('[data-drag-row]').dataset.dragRow === kind);
        const list = handles().indexOf(handle);
        onMove(from, to, row);
        const next = handles()[list + step];
        if (next) {
            next.focus({ preventScroll: true });
            next.closest('[data-drag-row]').scrollIntoView({ block: 'nearest' });
        }
        const live = document.getElementById('drag-live');
        live.textContent = '';
        setTimeout(() => { live.textContent = `Moved to place ${to + 1} of ${rows.length}`; }, 300);
    });
}

// Blocks in a grid that are dragged as they are, with no handle. A finger holds one for a
// moment first, or moves sideways right away; up or down still scrolls the page. A quick tap stays a
// tap. Blocks with data-hold-fixed stay where they are, and nothing goes before them.
// onMove(from, to) saves the new order and redraws; onFixed says why one doesn't move.
const HOLD_DRAG_MS = 140; // 220 felt a moment too long
function initHoldDrag(container, selector, onMove, onFixed) {
    let press = null; // a finger or button is down: { item, id, x0, y0, timer }
    let drag = null;
    let skipClick = false;

    const place = (x, y) => {
        const { items, boxes, from, first, x0, y0 } = drag, own = boxes[from], last = boxes.length - 1;
        const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
        const dx = clamp(x - x0, boxes[0].left - own.left, Math.max(...boxes.map(b => b.left)) - own.left);
        const dy = clamp(y - y0, boxes[0].top - own.top, boxes[last].top - own.top);
        // The nearest place it may have.
        const far = b => Math.hypot(b.left - own.left - dx, b.top - own.top - dy);
        let to = from;
        boxes.forEach((b, i) => { if (i >= first && far(b) < far(boxes[to])) to = i; });
        drag.to = to;
        items.forEach((item, i) => {
            const at = i > from && i <= to ? i - 1 : i < from && i >= to ? i + 1 : i;
            item.style.transform = i === from ? `translate(${dx}px, ${dy}px) scale(1.08)` : at === i ? '' : `translate(${boxes[at].left - boxes[i].left}px, ${boxes[at].top - boxes[i].top}px)`;
        });
    };
    const start = () => {
        clearTimeout(press.timer);
        const { item, x0, y0 } = press;
        const items = item.isConnected && !dragRowBusy ? [...item.parentElement.querySelectorAll(selector)] : [];
        if (items.length < 2) { press = null; return; }
        if ('holdFixed' in item.dataset) { press = null; skipClick = true; onFixed(); return; }
        if (document.activeElement && document.activeElement.matches('input')) document.activeElement.blur(); // puts the keyboard away
        const from = items.indexOf(item);
        drag = { items, from, to: from, x0, y0, moved: false, first: items.filter(x => 'holdFixed' in x.dataset).length, boxes: items.map(x => x.getBoundingClientRect()) };
        dragRowBusy = true;
        item.parentElement.classList.add('hold-list');
        item.classList.add('hold-held');
        document.documentElement.classList.add('dragging-row');
        place(x0, y0);
    };
    const moveTo = (x, y) => {
        if (Math.hypot(x - drag.x0, y - drag.y0) > 4) drag.moved = true;
        place(x, y);
    };
    const finish = drop => {
        const { items, boxes, from, moved } = drag, to = drop ? drag.to : from, item = items[from], held = drag;
        press = null;
        const end = () => {
            items.forEach(x => { x.style.transform = ''; });
            item.classList.remove('hold-held', 'hold-settling');
            item.parentElement?.classList.remove('hold-list');
            document.documentElement.classList.remove('dragging-row');
            if (drag === held) drag = null;
            dragRowBusy = false;
            if (to !== from && item.isConnected) onMove(from, to);
        };
        held.done = true;
        if (!moved || matchMedia('(prefers-reduced-motion: reduce)').matches) { end(); return; }
        if (to === from) items.forEach(x => { x.style.transform = ''; });
        item.classList.add('hold-settling');
        item.style.transform = `translate(${boxes[to].left - boxes[from].left}px, ${boxes[to].top - boxes[from].top}px)`;
        setTimeout(end, 140);
    };
    const drop = () => { clearTimeout(press && press.timer); press = null; };

    // A finger. These listeners are always there: iPhone Safari only lets a touchmove stop the
    // page from scrolling when its listener was there before the finger came down.
    const passive = { passive: false };
    const mine = e => press && [...e.changedTouches].find(t => t.identifier === press.id);
    container.addEventListener('touchstart', e => {
        const item = e.target.closest(selector);
        if (press && !drag) drop(); // a second finger: not a hold
        if (!item || press || drag || dragRowBusy || e.touches.length !== 1) return;
        const t = e.changedTouches[0];
        skipClick = false;
        press = { item, id: t.identifier, x0: t.clientX, y0: t.clientY, timer: 'holdFixed' in item.dataset ? 0 : setTimeout(start, HOLD_DRAG_MS) };
    }, { passive: true });
    container.addEventListener('touchmove', e => {
        const t = mine(e);
        if (!t) return;
        if (!drag) {
            const dx = Math.abs(t.clientX - press.x0), dy = Math.abs(t.clientY - press.y0);
            if (dx < 5 && dy < 5) return;
            if (dy >= dx || !e.cancelable) { drop(); return; } // scrolling the page
            start();
            if (!drag) return;
        }
        if (drag.done) return;
        if (e.cancelable) e.preventDefault();
        moveTo(t.clientX, t.clientY);
    }, passive);
    container.addEventListener('touchend', e => {
        if (!mine(e)) return;
        if (!drag) { drop(); return; }
        if (e.cancelable) e.preventDefault(); // no click after a drag
        const { item } = press, tap = !drag.moved;
        finish(true);
        if (tap) item.click(); // held, but not moved: a slow tap
    }, passive);
    container.addEventListener('touchcancel', e => {
        if (!mine(e)) return;
        if (drag) finish(false); else drop();
    });
    // Android's own menu for a long press.
    container.addEventListener('contextmenu', e => { if ((press || drag) && e.target.closest(selector)) e.preventDefault(); });

    // A mouse or pen drags right away.
    container.addEventListener('pointerdown', e => {
        const item = e.target.closest(selector);
        if (e.pointerType === 'touch') return;
        skipClick = false;
        if (!item || press || drag || dragRowBusy || !e.isPrimary || e.button !== 0) return;
        press = { item, id: e.pointerId, x0: e.clientX, y0: e.clientY, mouse: true };
    });
    document.addEventListener('pointermove', e => {
        if (!press || !press.mouse || e.pointerId !== press.id) return;
        if (!drag) {
            if (Math.hypot(e.clientX - press.x0, e.clientY - press.y0) < 5) return;
            start();
            if (!drag) return;
        }
        if (!drag.done) moveTo(e.clientX, e.clientY);
    });
    ['pointerup', 'pointercancel'].forEach(type => document.addEventListener(type, e => {
        if (!press || !press.mouse || e.pointerId !== press.id) return;
        if (!drag) { press = null; return; }
        skipClick = true;
        finish(type === 'pointerup');
    }));
    container.addEventListener('click', e => {
        if (!skipClick || !e.target.closest(selector)) return;
        skipClick = false;
        e.preventDefault();
        e.stopImmediatePropagation();
    }, true);

    // Left and right arrow keys move the one in focus.
    container.addEventListener('keydown', e => {
        const item = e.target.closest(selector), step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        if (!item || !step || drag) return;
        e.preventDefault();
        const all = () => [...container.querySelectorAll(selector)], from = all().indexOf(item), into = all()[from + step];
        if (!into) return;
        if ('holdFixed' in item.dataset || 'holdFixed' in into.dataset) { onFixed(); return; }
        onMove(from, from + step);
        all()[from + step]?.focus({ preventScroll: true });
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && drag && !drag.done) finish(false); });
}

// The list with one item moved to another place.
function movedInList(list, from, to) {
    const out = [...list];
    out.splice(to, 0, ...out.splice(from, 1));
    return out;
}

// ============ FOCUS RING ============
// Lists drawn again after a tap put the focus back on the tapped row, for
// VoiceOver and keyboards. Safari doesn't focus a button on a tap, so it takes
// that for keyboard use and draws its blue ring until a text box has been used.
// The ring is only for keys: a tap or click turns it off, a key brings it back.
document.addEventListener('pointerdown', () => document.documentElement.classList.add('by-touch'), true);
document.addEventListener('keydown', () => document.documentElement.classList.remove('by-touch'), true);

// ============ LEAVING A TEXT BOX ============
// A tap anywhere outside the text box you're in puts the keyboard away and saves
// what the box saves on leaving. iPhones only do that for a tap on something that
// can be tapped, so empty space and plain text left you stuck in the box.
const TEXT_BOX = 'textarea, input:not([type="checkbox"], [type="radio"], [type="date"], [type="file"], [type="button"], [type="submit"])';
const TAPPABLE = 'button, a, label, select, input, textarea, [role="button"]';
let tapOutside = null; // { box, x, y } from finger down until the tap is over

document.addEventListener('pointerdown', e => {
    const box = document.activeElement;
    const inBox = !box?.matches(TEXT_BOX) || box.contains(e.target) || [...box.labels].some(l => l.contains(e.target));
    tapOutside = e.isPrimary && !inBox ? { box, x: e.clientX, y: e.clientY } : null;
}, true);
document.addEventListener('pointercancel', () => { tapOutside = null; }, true); // it was a scroll
document.addEventListener('pointerup', e => {
    if (!tapOutside) return;
    const { box, x, y } = tapOutside;
    if (Math.hypot(e.clientX - x, e.clientY - y) > 10) { tapOutside = null; return; }
    // Leaving the box can redraw the page, so a button gets its tap first (below).
    if (e.target.closest(TAPPABLE) || getComputedStyle(e.target).cursor === 'pointer') return;
    tapOutside = null;
    box.blur();
}, true);
document.addEventListener('click', () => {
    if (!tapOutside) return;
    const { box } = tapOutside;
    tapOutside = null;
    // A button that puts you back in the box on purpose (the x in a search) wins.
    let wanted = false;
    box.focus = options => { wanted = true; HTMLElement.prototype.focus.call(box, options); };
    setTimeout(() => {
        delete box.focus;
        if (!wanted && document.activeElement === box) box.blur();
    });
}, true);

// The small x at the end of a search box. It shows once something is typed.
document.addEventListener('click', e => {
    const x = e.target.closest('.clear-text');
    if (!x) return;
    const input = x.parentElement.querySelector('input');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
});

// ============ DIALOGS (iPhone style) ============
// In-app versions of alert() / confirm() / prompt(). Two looks, like iOS:
// a centered alert (a message, or a name field) and an action sheet that
// slides up from the bottom to confirm something that can't be undone.
// Promise-based; opened synchronously so iOS shows the keyboard for a
// name field. Resolves null on Cancel. A sheet can offer several choices
// instead of one action: [{ value, label, sub, danger }], resolves the value.
let closeOpenDialog = null;
function openDialog({ sheet = false, title, message = '', action, danger = false, cancel = 'Cancel', input = null, max = 60, choices = null }) {
    if (closeOpenDialog) closeOpenDialog(null);
    return new Promise(resolve => {
        const returnFocus = document.activeElement;
        const el = document.createElement('div');
        el.className = `ios-dialog ${sheet ? 'ios-sheet' : 'ios-alert'}${input !== null ? ' has-input' : ''}`;
        const cancelBtn = cancel ? `<button type="button" class="ios-dialog-btn ios-dialog-cancel">${escapeHtml(cancel)}</button>` : '';
        const actionBtn = choices
            ? choices.map(c => `<button type="button" class="ios-dialog-btn ios-dialog-action${c.danger ? ' danger' : ''}" data-choice="${escapeHtml(c.value)}">${escapeHtml(c.label)}${c.sub ? `<span class="ios-dialog-sub">${escapeHtml(c.sub)}</span>` : ''}</button>`).join('')
            : `<button type="submit" class="ios-dialog-btn ios-dialog-action${danger ? ' danger' : ''}">${escapeHtml(action)}</button>`;
        el.innerHTML = `<form class="ios-dialog-box" role="${sheet ? 'dialog' : 'alertdialog'}" aria-modal="true" aria-labelledby="ios-dialog-title" novalidate>
            <div class="ios-dialog-main">
                <div class="ios-dialog-text"><h3 id="ios-dialog-title">${escapeHtml(title)}</h3>${message ? `<p>${escapeHtml(message)}</p>` : ''}${input !== null ? `<input type="text" maxlength="${max}" autocomplete="off" aria-labelledby="ios-dialog-title" value="${escapeHtml(input)}">` : ''}</div>
                ${sheet ? actionBtn : `<div class="ios-dialog-btns">${cancelBtn}${actionBtn}</div>`}
            </div>
            ${sheet ? cancelBtn : ''}
        </form>`;
        const field = el.querySelector('input');
        const close = value => {
            closeOpenDialog = null;
            el.remove();
            document.removeEventListener('keydown', onKey, true);
            if (returnFocus && returnFocus.isConnected && returnFocus.tagName === 'BUTTON') returnFocus.focus({ preventScroll: true });
            resolve(value);
        };
        const onKey = e => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); return; }
            if (e.key !== 'Tab') return;
            const stops = [...el.querySelectorAll('input, button')];
            const at = stops.indexOf(document.activeElement);
            e.preventDefault();
            stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
        };
        el.querySelector('form').addEventListener('submit', e => {
            e.preventDefault();
            if (field && !field.value.trim()) { field.focus(); return; }
            close(field ? field.value.trim() : true);
        });
        if (cancel) el.querySelector('.ios-dialog-cancel').addEventListener('click', () => close(null));
        el.querySelectorAll('[data-choice]').forEach(btn => btn.addEventListener('click', () => close(btn.dataset.choice)));
        // Tapping outside closes a sheet but not an alert, as on iOS.
        if (sheet) el.addEventListener('click', e => { if (e.target === el) close(null); });
        document.addEventListener('keydown', onKey, true);
        closeOpenDialog = close;
        document.body.appendChild(el);
        if (field) { field.focus(); field.select(); }
        else el.querySelector(sheet ? '.ios-dialog-cancel' : '.ios-dialog-action').focus({ preventScroll: true });
    });
}
const showAlert = (title, message) => openDialog({ title, message, action: 'OK', cancel: null });
const askName = (title, value = '', action = 'Save') => openDialog({ title, input: value, action });
const chooseSheet = (title, choices, message = '', cancel = 'Cancel') => openDialog({ sheet: true, title, message, choices, cancel });
const confirmSheet = (title, message, action, danger = true) => openDialog({ sheet: true, title, message, action, danger });

// A form field that still needs a value: shake it, focus it, say why.
function flagField(id, message) {
    const field = document.getElementById(id);
    showToast(escapeHtml(message));
    if (!field) return;
    field.classList.remove('field-shake');
    void field.offsetWidth; // restart the animation on a second try
    field.classList.add('field-shake');
    field.addEventListener('animationend', () => field.classList.remove('field-shake'), { once: true });
    field.focus();
}

async function ensureSeeded() {
    const seededRef = userDoc('seeded');
    const snap = await seededRef.get();
    if (snap.exists) return;

    // Safety net: if this account already has data but somehow lost its
    // "seeded" marker, just restore the marker - never overwrite real data
    // with empty defaults.
    const existing = await Promise.all(['categories', 'exercises', 'logs'].map(k => userDoc(k).get()));
    if (existing.some(d => d.exists)) {
        await seededRef.set({ value: true });
        return;
    }

    // Every new account starts empty; the first-run setup wizard fills in
    // categories/exercises. (A spreadsheet import of the owner's original
    // history used to live in data-seed.js - removed so it isn't public.)
    const batch = db.batch();
    batch.set(userDoc('categories'), { value: [] });
    batch.set(userDoc('exercises'), { value: [] });
    batch.set(userDoc('logs'), { value: [] });
    batch.set(userDoc('bodyweight'), { value: [] });
    batch.set(userDoc('nutrition'), { value: [] });
    batch.set(userDoc('reviews'), { value: [] });
    batch.set(userDoc('reviewQuestions'), { value: DEFAULT_REVIEW_QUESTIONS });
    batch.set(userDoc('plans'), { value: [] });
    batch.set(userDoc('cardioCategory'), { value: 'Cardio' });
    batch.set(userDoc('nutritionGoals'), { value: DEFAULT_NUTRITION_GOALS });
    batch.set(userDoc('profile'), { value: DEFAULT_PROFILE });
    batch.set(seededRef, { value: true });
    await batch.commit();
}

async function initialLoadAndSync() {
    const user = currentUser;
    const docs = await Promise.all(DATA_KEYS.map(key => (SPLIT_LISTS.includes(key) ? loadParts(key) : loadDoc(key))));
    if (currentUser !== user) return; // signed out while loading
    DATA_KEYS.forEach((key, i) => (SPLIT_LISTS.includes(key) ? takeSyncedParts : takeSynced)(key, docs[i]));
    renderEverything();
    renderReviewFormFields();
    resumeSessionIfAny();

    dataUnsubscribers = DATA_KEYS.map(key => (SPLIT_LISTS.includes(key)
        ? partsQuery(key).onSnapshot(snap => {
            takeSyncedParts(key, snap);
            if (!snap.metadata.fromCache) {
                noteMissingDoc(key, !listParts[key].has(1));
                lookAfterParts(key);
            }
            renderEverything();
        })
        : userDoc(key).onSnapshot(snap => {
            takeSynced(key, snap.exists ? snap.data() : null);
            if (!snap.metadata.fromCache) noteMissingDoc(key, !snap.exists);
            if (key === 'activeSession') followRemoteSession();
            renderEverything();
        })
    ));
    // The listeners stay quiet when nothing changed since the lists were loaded.
    SPLIT_LISTS.forEach(key => lookAfterParts(key));
}

// Offline, Firestore can't say whether a doc doesn't exist or just isn't on
// this device, so it fails. Some docs are only made on first use (programs,
// activeSession), so the ones the server said don't exist are remembered here
// and read as their default; anything else missing still stops the app from
// opening, since it would look empty and could be saved over real data.
function missingDocsKey() { return `koala-mode-missing-${currentUser.uid}`; }
function missingDocs() {
    try { return JSON.parse(localStorage.getItem(missingDocsKey())) || []; } catch (e) { return []; }
}
function noteMissingDoc(key, missing) {
    const list = missingDocs();
    if (list.includes(key) === missing) return;
    try {
        localStorage.setItem(missingDocsKey(), JSON.stringify(missing ? [...list, key] : list.filter(k => k !== key)));
    } catch (e) { /* storage unavailable: opening offline may not work, nothing is lost */ }
}
// Added to the app later: a phone that updated and was then opened with no
// signal has never asked the server for it. Reads as its default; safe since
// it's a merged list, so saving only adds to whatever the server has.
const LATER_DOCS = ['recipes', 'foods'];
async function loadDoc(key) {
    let snap;
    try {
        snap = await userDoc(key).get();
    } catch (err) {
        if (err.code === 'unavailable' && currentUser && (missingDocs().includes(key) || LATER_DOCS.includes(key))) return null;
        throw err;
    }
    if (currentUser && !snap.metadata.fromCache) noteMissingDoc(key, !snap.exists);
    return snap.exists ? snap.data() : null;
}

// The same for a list with parts. Asking for a range never fails offline, it
// just finds nothing, so the first part has to be there (or known not to exist).
async function loadParts(key) {
    const snap = await partsQuery(key).get();
    if (!currentUser) return snap;
    const missing = !snap.docs.some(d => d.id === key);
    if (!snap.metadata.fromCache) noteMissingDoc(key, missing);
    else if (missing && !missingDocs().includes(key)) throw Object.assign(new Error(`${key} isn't on this device`), { code: 'unavailable' });
    return snap;
}

function stopSync() {
    dataUnsubscribers.forEach(unsub => unsub());
    dataUnsubscribers = [];
    cloudData = JSON.parse(JSON.stringify(DATA_DEFAULTS));
    Object.keys(syncedItems).forEach(key => delete syncedItems[key]);
    Object.keys(syncedOrder).forEach(key => delete syncedOrder[key]);
    [listParts, preparingPart, backingUp, backupFailedAt, lastSaved].forEach(o => Object.keys(o).forEach(key => delete o[key]));
    backups = null;
    lookingAfter.clear();
    lookAgain.clear();
    checkedHere.clear();
    savedVersions.clear();
    sessionSaves = [];
}

// Renamed or removed on one device while another put an exercise in it: the
// category still shows, so that exercise can be found.
function getCategories() {
    const list = cloudData.categories;
    const lost = new Set(cloudData.exercises.map(e => e.category).filter(c => c && !list.includes(c)));
    return lost.size ? [...list, ...lost] : list;
}
function saveCategories(v) { cloudData.categories = v; syncWrite('categories', v); }

function getExercises() { return cloudData.exercises; }
// Display order for any exercise list: A to Z, case-insensitive, with
// numbers compared as numbers. Sorting happens at render time only - the
// stored array keeps its insertion order.
function byExerciseName(a, b) {
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
}
// Starred ones first, each part A to Z. `favorite: true` is only there when on.
function byFavoriteThenName(a, b) { return !!b.favorite - !!a.favorite || byExerciseName(a, b); }
function exerciseStarHtml(ex) {
    const on = ex.favorite === true;
    return `<button type="button" class="ex-star${on ? ' fav-on' : ''}" data-ex-star="${escapeHtml(ex.id)}" aria-pressed="${on}" aria-label="Keep ${escapeHtml(ex.name)} at the top">${ICON_STAR}</button>`;
}
function toggleFavoriteExercise(id) {
    saveExercises(getExercises().map(e => {
        if (e.id !== id) return e;
        const { favorite, ...rest } = e;
        return favorite ? rest : { ...rest, favorite: true };
    }));
}
function saveExercises(v) { cloudData.exercises = v; syncWrite('exercises', v); }

function getLogs() { return cloudData.logs; }
function saveLogs(v) { cloudData.logs = v; syncWrite('logs', v); syncLogFinish(); }

function getBodyweight() { return cloudData.bodyweight; }
function saveBodyweight(v) { cloudData.bodyweight = v; syncWrite('bodyweight', v); }

function getNutrition() { return cloudData.nutrition; }
function saveNutrition(v) { cloudData.nutrition = v; syncWrite('nutrition', v); }

function getRecipes() { return cloudData.recipes || []; }
function saveRecipes(v) { cloudData.recipes = v; syncWrite('recipes', v); }

function getFoods() { return cloudData.foods || []; }
function saveFoods(v) { cloudData.foods = v; syncWrite('foods', v); }

function getNutritionGoals() { return cloudData.nutritionGoals; }
function saveNutritionGoals(v) { cloudData.nutritionGoals = v; syncWrite('nutritionGoals', v); }

function getProfile() { return cloudData.profile; }
function saveProfile(v) { cloudData.profile = v; syncWrite('profile', v); }

function getReviews() { return cloudData.reviews; }
function saveReviews(v) { cloudData.reviews = v; syncWrite('reviews', v); }

function getReviewQuestions() { return cloudData.reviewQuestions; }
function saveReviewQuestions(v) { cloudData.reviewQuestions = v; syncWrite('reviewQuestions', v); }

function getPlans() { return cloudData.plans; }
function savePlans(v) { cloudData.plans = v; syncWrite('plans', v); }

// Multi-week programs (programs.js): [{ id, name, startDate, phases, pattern, ... }].
// New accounts have no doc for this key; it reads as [] until the first program.
function getPrograms() { return cloudData.programs || []; }
function savePrograms(v) { cloudData.programs = v; syncWrite('programs', v); }

function getActiveSession() { return cloudData.activeSession; }
// Each save comes back from Firestore a moment later. These are the ones still
// to come back (as text), so an older one isn't taken for another device's change.
let sessionSaves = [];
function saveActiveSession(v) {
    cloudData.activeSession = v;
    const text = itemText(v ?? null);
    if (sessionSaves[sessionSaves.length - 1] !== text) sessionSaves.push(text);
    syncWrite('activeSession', v);
}

// The category currently treated as "cardio" (its exercises get the cardio
// log form instead of weight/reps). Tracked by a pointer rather than a
// hardcoded name so renaming that category doesn't silently break detection -
// see renameCategory(), which keeps this pointer in sync on rename.
function getCardioCategory() { return cloudData.cardioCategory; }
function saveCardioCategory(v) { cloudData.cardioCategory = v; syncWrite('cardioCategory', v); }

// ============ HELPERS ============

function slugify(text) {
    return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function uniqueExerciseId(category, name) {
    const base = `${slugify(category)}__${slugify(name)}`;
    const existingIds = new Set(getExercises().map(e => e.id));
    if (!existingIds.has(base)) return base;
    let n = 2;
    while (existingIds.has(`${base}-${n}`)) n++;
    return `${base}-${n}`;
}

// Never hands out an id twice, even after the newest set is deleted: Undo
// puts that set back by id, so a set logged in between can't have taken it.
// Based on the clock (ids were 1, 2, 3... before), so two devices logging at
// the same time don't pick the same one either.
let highestLogId = 0;
function nextLogId() {
    highestLogId = getLogs().reduce((max, l) => Math.max(max, l.id), Math.max(highestLogId, Date.now() - 1)) + 1;
    return highestLogId;
}

function todayStr() {
    const d = new Date();
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
}

// First date (YYYY-MM-DD) inside a chart range, or null for All.
function chartRangeStart(range) {
    if (range === 'all') return null;
    const d = new Date(todayStr() + 'T00:00:00');
    if (range === '1y') d.setFullYear(d.getFullYear() - 1);
    else d.setMonth(d.getMonth() - 3);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function filterToChartRange(items, range) {
    const start = chartRangeStart(range);
    return start ? items.filter(x => x.date >= start) : items;
}

function cycleChartRange(key) {
    chartRanges[key] = CHART_RANGES[(CHART_RANGES.indexOf(chartRanges[key]) + 1) % CHART_RANGES.length];
}

function formatDate(iso) {
    const [y, m, d] = iso.split('-');
    return `${m}/${d}/${y}`;
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML.replace(/"/g, '&quot;'); // also used inside value="..." and data-..="..."
}

// Shared row-action icons (pencil = rename, x = delete) - flat outline
// style matching the gear/timer icons.
const ICON_PENCIL = '<svg width="14" height="14" viewBox="3 2 18 20.5" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g stroke="currentColor" stroke-width="1.8"><path d="M4.6 19.4 L5.4 15.7 L16.9 3.6 C17.9 2.6 19.5 3.9 18.6 5.1 L7.2 17.8 Z"/><path d="M5.4 15.7 C6.3 16.2 6.9 16.9 7.2 17.8"/><path d="M15.6 5 C16.5 5.4 17.1 6 17.5 6.6"/><path d="M9.2 21.1 C10.1 20.4 10.7 21.5 11.6 20.8 C12.5 20.2 13.1 21.3 14.6 20.9" stroke-width="1.4"/></g></svg>';
const ICON_X = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
const ICON_PLUS_ROW = '<svg class="log-list-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const ICON_DRAG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>';
const ICON_SWAP = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5h15M15.5 5l3.7 3.5L15.5 12"/><path d="M20 15.5H5M8.5 12L4.8 15.5 8.5 19"/></svg>';
const ICON_CHEVRON = '<svg class="log-list-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>';
const ICON_GEAR = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g stroke="currentColor" stroke-width="1.7"><path d="M17.74 9.71 L21.66 10.04 L22.00 14.03 L17.57 14.23 L17.81 14.49 L20.34 17.53 L17.41 20.16 L14.49 17.79 L14.22 17.55 L14.00 21.85 L10.05 21.60 L9.77 17.58 L9.54 17.74 L6.29 20.61 L3.80 17.44 L6.39 14.41 L6.07 14.37 L1.79 14.07 L2.05 9.98 L6.22 9.69 L5.90 9.38 L3.85 6.59 L6.28 3.37 L9.57 6.35 L9.76 6.38 L10.05 2.36 L13.98 2.23 L14.42 5.94 L14.40 6.42 L17.61 3.53 L20.50 6.37 L17.71 9.55Z"/><ellipse cx="12.1" cy="11.9" rx="3.1" ry="2.8"/></g></svg>';
// Favorite plan star - outline when off; filled via CSS (.fav-on) when on.
const ICON_PLUS = '<svg class="log-list-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const ICON_STAR = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
const ICON_TROPHY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8"></path><path d="M12 17v4"></path><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"></path><path d="M7 4H4a1 1 0 0 0-1 1v1a3 3 0 0 0 3 3h1"></path><path d="M17 4h3a1 1 0 0 1 1 1v1a3 3 0 0 1-3 3h-1"></path></svg>';

// ============ TREND CHARTS (shared by exercise history and bodyweight) ============
// Plain inline SVG, no chart library - point counts here are at most in the low
// hundreds (a single exercise's full history), so this renders instantly.

// Round grid steps for a value range: 1 / 2 / 2.5 / 5 x a power of ten,
// aiming for 3-4 lines ("230, 240, 250, 260" instead of "234, 244, 253").
function niceChartScale(min, max) {
    let span = max - min;
    if (span === 0) span = Math.max(Math.abs(max) * 0.04, 1);
    const raw = span / 3;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(st => st >= raw);
    let lo = Math.floor(min / step) * step;
    let hi = Math.ceil(max / step) * step;
    if (hi === lo) { lo -= step; hi += step; }
    const ticks = [];
    for (let v = lo; v <= hi + step / 1000; v += step) ticks.push(+v.toFixed(6));
    return { lo, hi, step, ticks };
}

// opts.trendSpread: draw each point as a small pale dot and a navy line
// through the average of the days on both sides, near ones counting most (a
// bell curve this many days wide), so one odd day bends the line instead of
// putting a spike in it. Points carry .trend once this runs (used by
// chartChangeHtml()). With no spread it's the average of the trailing N days
// instead: the numbers over the Weight chart, where recent days should count.
function addTrendValues(points, days, spread = 0) {
    const dayNum = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
    // Points are oldest first, one per day, so the window just slides along.
    const nums = points.map(p => dayNum(p.date));
    if (spread) {
        points.forEach((p, i) => {
            let sum = 0, total = 0;
            points.forEach((q, j) => {
                const w = Math.exp(-0.5 * ((nums[j] - nums[i]) / spread) ** 2);
                sum += w * q.value;
                total += w;
            });
            p.trend = sum / total;
        });
        return points;
    }
    let from = 0, sum = 0;
    points.forEach((p, i) => {
        sum += p.value;
        while (nums[from] <= nums[i] - days) sum -= points[from++].value;
        p.trend = sum / (i - from + 1);
    });
    return points;
}

// SVG path through [x, y] points as a curve instead of straight pieces. It
// never swings above or below the points on either side (monotone cubic, the
// Fritsch-Carlson slopes), so it can't invent a peak.
function smoothPath(pts) {
    const n = pts.length;
    const at = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`;
    if (n < 3) return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${at(x, y)}`).join('');
    const slope = [];
    for (let i = 0; i < n - 1; i++) slope.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
    const tan = pts.map((p, i) => {
        if (i === 0) return slope[0];
        if (i === n - 1) return slope[n - 2];
        const a = slope[i - 1], b = slope[i];
        if (a * b <= 0) return 0;
        const before = p[0] - pts[i - 1][0], after = pts[i + 1][0] - p[0];
        return 3 * (before + after) / ((2 * after + before) / a + (after + 2 * before) / b);
    });
    let d = `M${at(...pts[0])}`;
    for (let i = 0; i < n - 1; i++) {
        const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], third = (x1 - x0) / 3;
        d += `C${at(x0 + third, y0 + tan[i] * third)} ${at(x1 - third, y1 - tan[i + 1] * third)} ${at(x1, y1)}`;
    }
    return d;
}

// "Oct 12", with the year when it isn't this year.
function chartSinceDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const opts = { month: 'short', day: 'numeric' };
    if (y !== new Date().getFullYear()) opts.year = 'numeric';
    return new Date(y, m - 1, d).toLocaleDateString('en-US', opts);
}

// "▲ 19 lb since Oct 12" above a chart: last minus first value in the
// range shown (the trend line's, when there is one).
function chartChangeHtml(points, unit = 'lb') {
    if (points.length < 2) return '';
    const key = points[0].trend != null ? 'trend' : 'value';
    const diff = points[points.length - 1][key] - points[0][key];
    const rounded = Math.abs(diff) >= 10 || unit === 'cal' ? Math.round(Math.abs(diff)) : Math.round(Math.abs(diff) * 10) / 10;
    const since = chartSinceDate(points[0].date);
    const arrow = rounded === 0 ? '' : `<span class="chart-change-arrow">${diff > 0 ? '▲' : '▼'}</span>`;
    return `<div class="chart-change">${rounded === 0 ? 'No change' : `${arrow}<b>${rounded} ${unit}</b>`} since ${since}</div>`;
}

// Days, for the exercise charts' trendSpread.
const LIFT_TREND_SPREAD = 21;
// The same for the Weight and Nutrition charts, which move faster.
const BODY_TREND_SPREAD = 5;

// opts.dates [first, last]: the days the chart runs over, when that isn't just
// its own points. The Weight and Nutrition charts share one pair, so the same
// day sits at the same place in both, with a faint line down at each date label.
// opts.goals [{ value, label }]: where to get to by the last day of opts.dates, each
// a dashed line from the trend's end to a ring, with its label.
function buildTrendChartHTML(points, opts = {}) {
    // viewBox roughly matches the on-phone width, so 11px labels render at
    // about 11px instead of being shrunk to ~6px.
    const width = 360, height = 230;
    const padding = { top: 20, right: 20, bottom: 24, left: 38 };
    const innerW = width - padding.left - padding.right;
    const innerH = height - padding.top - padding.bottom;

    const trend = !!opts.trendSpread;
    // opts.quietTrend: the dots stay the strong mark (Heaviest, Most reps)
    // and the trend line goes light grey behind them.
    const quiet = trend && !!opts.quietTrend;
    const paleDots = trend && !quiet;
    if (trend) addTrendValues(points, null, opts.trendSpread);
    const goals = opts.goals || [];
    const values = [...points, ...goals].map(p => p.value);
    if (opts.goalLine) values.push(opts.goalLine); // a goal per day, straight across
    const { lo: scaleMin, hi: scaleMax, step, ticks } = niceChartScale(Math.min(...values), Math.max(...values));

    // x is spaced by real calendar time, not by point index, so a 3-week
    // gap looks like a gap instead of the same distance as back-to-back days.
    const dayNum = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
    const days = points.map(p => dayNum(p.date));
    const [firstDate, lastDate] = opts.dates || [points[0].date, points[points.length - 1].date];
    const firstDay = dayNum(firstDate), lastDay = dayNum(lastDate), spanDays = lastDay - firstDay;
    const xForDay = n => padding.left + (spanDays === 0 ? innerW / 2 : ((n - firstDay) / spanDays) * innerW);
    const xFor = i => xForDay(days[i]);
    const yFor = v => padding.top + innerH - ((v - scaleMin) / (scaleMax - scaleMin)) * innerH;

    const linePoints = points.map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.value).toFixed(1)}`).join(' ');

    // Grid lines on round numbers.
    const decimals = [0, 1, 2].find(n => Math.abs(step * 10 ** n - Math.round(step * 10 ** n)) < 1e-6) ?? 2;
    let gridHtml = '';
    ticks.forEach(v => {
        const y = yFor(v);
        gridHtml += `<line x1="${padding.left}" y1="${y.toFixed(1)}" x2="${width - padding.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1"/>`;
        gridHtml += `<text x="${padding.left - 6}" y="${(y + 3).toFixed(1)}" font-size="11" fill="var(--muted)" text-anchor="end">${v.toFixed(decimals)}</text>`;
    });

    // Date labels: month names at each month start over a long range
    // ("Nov  Dec"), otherwise "Dec 6" at the first and last points plus
    // whichever sits closest to the middle if it isn't crowding either end.
    let xLabelsHtml = '';
    const dateLine = x => {
        if (opts.dates) gridHtml += `<line x1="${x.toFixed(1)}" y1="${padding.top}" x2="${x.toFixed(1)}" y2="${height - padding.bottom}" stroke="var(--border)" stroke-width="1"/>`;
    };
    const shortDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
    if (spanDays >= 50) {
        const [fy, fm] = firstDate.split('-').map(Number);
        // Over about 8 months the names would run into each other, so label
        // every 2nd / 3rd / 6th month, or just January.
        const monthPx = innerW * 30.4 / spanDays;
        const every = [1, 2, 3, 6].find(n => n * monthPx >= 40) || 12;
        const yearEvery = Math.max(1, Math.ceil(40 / (12 * monthPx)));
        for (let y = fy, m = fm + 1; ; m++) {
            if (m > 12) { m = 1; y++; }
            const n = Date.UTC(y, m - 1, 1) / 86400000;
            if (n > lastDay) break;
            if ((m - 1) % every || (every === 12 && y % yearEvery)) continue;
            const x = Math.min(xForDay(n), width - (m === 1 ? 25 : 12));
            dateLine(xForDay(n));
            const label = new Date(y, m - 1, 1).toLocaleDateString('en-US', m === 1 ? { month: 'short', year: 'numeric' } : { month: 'short' });
            xLabelsHtml += `<text x="${x.toFixed(1)}" y="${height - 6}" font-size="11" fill="var(--muted)" text-anchor="middle">${label}</text>`;
        }
    } else if (opts.dates) {
        const iso = n => new Date(n * 86400000).toISOString().slice(0, 10);
        const marks = [...new Set([firstDay, Math.round((firstDay + lastDay) / 2), lastDay])];
        // One day apart, the middle is one of the ends.
        marks.forEach(n => {
            const anchor = spanDays === 0 || (n !== firstDay && n !== lastDay) ? 'middle' : n === firstDay ? 'start' : 'end';
            dateLine(xForDay(n));
            xLabelsHtml += `<text x="${xForDay(n).toFixed(1)}" y="${height - 6}" font-size="11" fill="var(--muted)" text-anchor="${anchor}">${shortDate(iso(n))}</text>`;
        });
    } else {
        const labelIdxs = [0];
        if (points.length > 2 && spanDays > 0) {
            let mid = 1;
            points.forEach((p, i) => {
                if (Math.abs(days[i] - firstDay - spanDays / 2) < Math.abs(days[mid] - firstDay - spanDays / 2)) mid = i;
            });
            const frac = (days[mid] - firstDay) / spanDays;
            if (frac > 0.25 && frac < 0.75) labelIdxs.push(mid);
        }
        if (points.length > 1 && spanDays > 0) labelIdxs.push(points.length - 1);
        labelIdxs.forEach((i, k) => {
            const anchor = labelIdxs.length > 1 && k === 0 ? 'start' : (k === labelIdxs.length - 1 && k > 0 ? 'end' : 'middle');
            xLabelsHtml += `<text x="${xFor(i).toFixed(1)}" y="${height - 6}" font-size="11" fill="var(--muted)" text-anchor="${anchor}">${shortDate(points[i].date)}</text>`;
        });
    }

    // Heaviest points carry a rep band - color them like the All sets plot
    // and add the same legend; the line goes light so the dots read first.
    const banded = points.some(p => p.band != null);
    let dotsHtml = '';
    let lastLabelX = -Infinity; // skip a label that would overlap the previous one
    points.forEach((p, i) => {
        const x = xFor(i), y = yFor(p.value);
        // Tiny rep-count labels ("x3") above points, only while they have
        // room (Heaviest / Most reps; Est. 1RM sets none).
        const showSub = p.sublabel && points.length <= 20 && x - lastLabelX >= 16;
        // Tapping a point writes its repLabel ("255 × 3") over it, in place of
        // the tiny one (wireTrendChart() draws it).
        const tapLabel = p.repLabel ? ` data-rep-date="${escapeHtml(p.date)}" data-rep-label="${escapeHtml(p.repLabel)}"` : '';
        dotsHtml += `<circle class="trend-point" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${paleDots ? 3.2 : 4}" fill="${p.band != null ? REP_BAND_COLORS[p.band] : (paleDots ? 'var(--accent-light)' : 'var(--accent)')}" stroke="${paleDots ? 'none' : '#fff'}" stroke-width="1.5" data-x-pct="${(x / width * 100).toFixed(2)}" data-y-pct="${(y / height * 100).toFixed(2)}" data-label="${escapeHtml(p.label)}" data-date="${escapeHtml(p.date)}"${tapLabel}></circle>`;
        if (showSub) {
            lastLabelX = x;
            dotsHtml += `<text data-sub-date="${escapeHtml(p.date)}" x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" font-size="8" fill="var(--muted)" text-anchor="middle">${escapeHtml(p.sublabel)}</text>`;
        }
    });

    // The trend line sits over the pale dots (pointer-events off so the
    // dots stay tappable), ending in a solid dot at the latest value.
    let trendLineHtml = '';
    if (trend) {
        const tp = smoothPath(points.map((p, i) => [xFor(i), yFor(p.trend)]));
        const last = points.length - 1;
        trendLineHtml = quiet
            ? `<path pointer-events="none" d="${tp}" fill="none" stroke="var(--muted)" stroke-opacity="0.45" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`
            : `<g pointer-events="none"><path d="${tp}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`
              + `<circle cx="${xFor(last).toFixed(1)}" cy="${yFor(points[last].trend).toFixed(1)}" r="4.5" fill="var(--accent)" stroke="var(--bg)" stroke-width="2"/></g>`;
    }

    if (opts.goalLine) {
        const y = yFor(opts.goalLine).toFixed(1);
        gridHtml += `<line class="trend-goal-line" x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="4 4"/>`;
        trendLineHtml += `<text class="trend-goal-name" x="${padding.left + 2}" y="${y - 5}">Goal</text>`;
    }

    // Goals that end up at about the same height share one label.
    let goalsHtml = '', goalLabels = [];
    [...goals].sort((a, b) => b.value - a.value).forEach(g => {
        const last = points.length - 1, x = xForDay(lastDay), y = yFor(g.value);
        goalsHtml += `<path d="M${xFor(last).toFixed(1)},${yFor(trend ? points[last].trend : points[last].value).toFixed(1)}L${x.toFixed(1)},${y.toFixed(1)}" stroke="var(--accent)" stroke-width="1.8" stroke-dasharray="4 4" stroke-linecap="round"/>`
            + `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="var(--card-bg)" stroke="var(--accent)" stroke-width="2"/>`;
        const near = goalLabels[goalLabels.length - 1];
        if (near && y - near.y < 14) near.labels.push(g.label); else goalLabels.push({ y, labels: [g.label] });
    });
    // The lowest of several goes under its ring, clear of the line to the next one up.
    goalsHtml += goalLabels.map((l, i) => `<text class="trend-goal-label" x="${width - 4}" y="${(i && i === goalLabels.length - 1 ? l.y + 17 : l.y - 9).toFixed(1)}" text-anchor="end">${escapeHtml(l.labels.join(', '))}</text>`).join('');

    return `
        <div class="trend-chart-wrap">
            <svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
                ${gridHtml}
                ${goalsHtml}
                ${trend ? '' : `<polyline points="${linePoints}" fill="none" stroke="${banded ? 'var(--accent-light)' : 'var(--accent)'}" stroke-opacity="${banded ? 0.6 : 1}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`}
                ${quiet ? trendLineHtml : ''}
                ${dotsHtml}
                ${trend && !quiet ? trendLineHtml : ''}
                ${xLabelsHtml}
            </svg>
            <div class="trend-tooltip"></div>
        </div>${banded ? allSetsLegendHtml() : ''}`;
}

// opts.tooltipHtml(date) - if given, returns HTML for the tooltip instead of
// the plain label (used by the tap-to-manage charts below to show a
// per-entry delete button). opts.onTooltipClick(event, tooltipEl) - if
// given, wired as a click handler on the tooltip itself, for the delete
// button clicks tooltipHtml renders. opts.sideLabels - the tapped day's labels
// go beside its dots, not over them. opts.onPick(date, x) - if given, told
// which day is open, or null when it closes. Returns show(date, x), which marks
// a day in this chart without opening it (null clears it).
function wireTrendChart(containerEl, opts = {}) {
    const tooltip = containerEl.querySelector('.trend-tooltip');
    const svg = containerEl.querySelector('svg');
    // The tapped day's detail opens as a panel UNDER the chart (never on
    // top of the data), and a faint vertical guide marks the tapped day.
    const vb = svg.viewBox.baseVal;
    const guide = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    guide.setAttribute('class', 'trend-guide');
    // Stop above the date labels along the bottom.
    guide.setAttribute('y1', '8');
    guide.setAttribute('y2', String(vb.height - 22));
    svg.insertBefore(guide, svg.firstChild);
    let openDate = null;
    // "295 × 3" by the tapped day's dots in the chart itself - any mark
    // carrying data-rep-date / data-rep-label (every All sets dot, Heaviest
    // points, weigh-ins, food days).
    const clearRepLabels = () => {
        svg.querySelectorAll('.tap-rep-label').forEach(t => t.remove());
        svg.querySelectorAll('[data-sub-date]').forEach(t => t.removeAttribute('visibility'));
    };
    const showRepLabels = date => {
        clearRepLabels();
        svg.querySelectorAll('[data-sub-date]').forEach(t => {
            if (t.dataset.subDate === date) t.setAttribute('visibility', 'hidden');
        });
        // Same-height dots (several sets at one weight, fanned out sideways)
        // share one label - "185 × 10, 10, 8" - instead of stacking on top.
        const rows = new Map();
        svg.querySelectorAll('[data-rep-date]').forEach(m => {
            if (m.dataset.repDate !== date) return;
            const cy = m.getAttribute('cy');
            if (!rows.has(cy)) rows.set(cy, { y: parseFloat(cy), xs: [], labels: [], r: parseFloat(m.getAttribute('r') || 4) });
            const row = rows.get(cy);
            row.xs.push(parseFloat(m.getAttribute('cx')));
            row.labels.push(m.dataset.repLabel);
        });
        const list = [...rows.values()].sort((a, b) => a.y - b.y);
        const add = (row, x, y, anchor) => {
            const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            t.setAttribute('class', 'tap-rep-label');
            t.setAttribute('x', x.toFixed(1));
            t.setAttribute('y', y.toFixed(1));
            t.setAttribute('text-anchor', anchor);
            t.textContent = row.labels.map((l, i) => i === 0 ? l : l.replace(/^.*\u00d7 /, '')).join(', ');
            svg.appendChild(t);
            // Never past the chart's edge.
            const box = t.getBBox();
            const over = Math.max(0, box.x + box.width - (vb.width - 2)) || Math.min(0, box.x - 2);
            if (over) t.setAttribute('x', (x - over).toFixed(1));
        };
        if (!opts.sideLabels) {
            list.forEach(row => add(row, (Math.min(...row.xs) + Math.max(...row.xs)) / 2, row.y - row.r - 3, 'middle'));
            return;
        }
        // A dot per set: labels go beside the dots, on the roomier side, and
        // close weights (275 and 280) push each other apart to stay readable.
        if (!list.length) return;
        const line = 12, top = 12, bottom = vb.height - 28;
        list.forEach((row, i) => { row.at = Math.max(row.y, i ? list[i - 1].at + line : top); });
        for (let i = list.length - 1, max = bottom; i >= 0; i--, max -= line) {
            if (list[i].at <= max) max = list[i].at;
            list[i].at = max;
        }
        const xs = list.flatMap(row => row.xs), r = list[0].r;
        const right = (Math.min(...xs) + Math.max(...xs)) / 2 < vb.width / 2;
        const x = right ? Math.max(...xs) + r + 4 : Math.min(...xs) - r - 4;
        list.forEach(row => add(row, x, row.at + 3.5, right ? 'start' : 'end'));
    };
    // opts.onDelete(date) - if given, a small x sits next to the tapped
    // dot's label and deletes that day's entry (the weight chart, whose
    // tap has no panel to hold a delete button).
    let delBtn = null;
    if (opts.onDelete) {
        delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'trend-point-delete hidden';
        delBtn.setAttribute('aria-label', 'Delete this entry');
        delBtn.innerHTML = ICON_X;
        delBtn.addEventListener('click', e => {
            e.stopPropagation();
            const date = openDate;
            hide();
            if (date) opts.onDelete(date);
        });
        containerEl.querySelector('.trend-chart-wrap').appendChild(delBtn);
    }
    const placeDelete = pt => {
        if (!delBtn) return;
        // Right of the weight label (left of it near the right edge),
        // vertically centered on it.
        const label = svg.querySelector('.tap-rep-label');
        const box = label ? label.getBBox() : { x: +pt.getAttribute('cx') - 4, y: +pt.getAttribute('cy') - 4, width: 8, height: 8 };
        const scale = svg.getBoundingClientRect().width / vb.width;
        const half = 13; // half the 26px button
        let left = (box.x + box.width) * scale + 2;
        if (left + 2 * half > svg.getBoundingClientRect().width) left = box.x * scale - 2 - 2 * half;
        delBtn.style.left = `${left}px`;
        delBtn.style.top = `${(box.y + box.height / 2) * scale - half}px`;
        delBtn.classList.remove('hidden');
    };
    const clear = () => {
        tooltip.classList.remove('visible');
        guide.classList.remove('visible');
        clearRepLabels();
        if (delBtn) delBtn.classList.add('hidden');
        openDate = null;
    };
    const mark = (date, x) => {
        guide.setAttribute('x1', x);
        guide.setAttribute('x2', x);
        guide.classList.add('visible');
        showRepLabels(date);
    };
    const hide = () => {
        clear();
        if (opts.onPick) opts.onPick(null);
    };
    containerEl.querySelectorAll('.trend-point').forEach(pt => {
        pt.addEventListener('click', e => {
            e.stopPropagation();
            if (openDate === pt.dataset.date) { hide(); return; } // tap again to close
            openDate = pt.dataset.date;
            if (!opts.noPanel) tooltip.innerHTML = opts.tooltipHtml ? opts.tooltipHtml(pt.dataset.date, pt.dataset.label) : escapeHtml(pt.dataset.label);
            const x = (parseFloat(pt.dataset.xPct) / 100 * vb.width).toFixed(1);
            mark(pt.dataset.date, x);
            if (!opts.noPanel) tooltip.classList.add('visible');
            placeDelete(pt);
            if (opts.onPick) opts.onPick(pt.dataset.date, x);
        });
    });
    svg.addEventListener('click', hide);
    // The day panel's own plot: tap a set for its weight, reps and RPE.
    tooltip.addEventListener('click', e => {
        const hit = e.target.closest('.mini-set-hit');
        if (hit) toggleMiniSetTag(hit);
    });
    if (opts.onTooltipClick) {
        tooltip.addEventListener('click', e => opts.onTooltipClick(e, tooltip));
    }
    return (date, x) => {
        clear();
        if (date) mark(date, x);
    };
}

// ============ EXERCISE HISTORY: METRICS, PLOTS, WEIGHT FILTER ============
// The plot used to show only the heaviest set per day, so 150 x 1 hid
// 149 x 20. It now has a few metrics (matching what apps like Hevy/Strong
// chart): estimated 1RM (default - credits high-rep sets), heaviest
// weight - each computed per day from that day's non-failed sets (most
// reps / volume were tried and dropped as not useful). An "Only <weight>"
// checkbox narrows both the plot and the set list to whatever weight is
// currently typed in the log form's weight field.

// Epley formula. Rough above ~10 reps, like every 1RM formula, but it
// ranks sets sensibly, which is what the plot needs.
function estimateOneRepMax(weight, reps) {
    if (weight == null || reps == null || reps <= 0) return null;
    if (reps === 1) return weight;
    return weight * (1 + reps / 30);
}

// Reps left in the tank at each RPE, on the app's 1-5 scale: 5 = nothing left,
// 4 = 1 or 2 more, 3 = about 3, 2 = 4 or more (counted as 4, since guesses that
// far from failure are loose). RPE 1 is a warmup, so it adds nothing.
const RPE_REPS_LEFT = { 5: 0, 4: 1.5, 3: 3, 2: 4 };
// Added reps stop here: the formula runs high past about 10-12.
const RPE_MAX_REPS = 12;

// A logged set's estimated 1RM. Reps you had left count as if you'd done
// them: 185 x 5 at RPE 3 is read as 185 x 8. No RPE (every set from before
// Dec 2026, and the old Warmup / Working / Max tags) = the plain formula.
function setOneRepMax(l, maxReps = RPE_MAX_REPS) {
    const left = RPE_REPS_LEFT[setRpe(l)] || 0;
    if (!left || !(l.reps > 0)) return estimateOneRepMax(l.weight, l.reps);
    return estimateOneRepMax(l.weight, Math.max(l.reps, Math.min(l.reps + left, maxReps)));
}

const HISTORY_METRICS = {
    e1rm: { label: 'Est. 1RM', caption: 'Estimated 1 rep max' },
    heaviest: { label: 'Heaviest', caption: 'Heaviest set from workout' },
    sets: { label: 'All sets', caption: 'Every set: bigger dot = more reps' },
};
// Bodyweight exercises (no weight logged) have nothing to estimate or
// weigh, so reps is their only line.
const BODYWEIGHT_HISTORY_METRICS = {
    reps: { label: 'Most reps', caption: 'Most reps in one set each day' },
};

let historyView = 'list';       // 'list' | 'plot' - kept across exercises
// Chart time range: one chip that cycles All -> 1Y -> 3M -> All. One state for
// the exercise plot, one the Weight and Nutrition charts share and one for the
// strength goal graphs, in memory only.
const CHART_RANGES = ['all', '1y', '3m'];
const CHART_RANGE_LABELS = { all: 'All', '1y': '1Y', '3m': '3M' };
const chartRanges = { exercise: 'all', body: 'all', goal: 'all' };
let historyMetric = 'e1rm';
let historyWeightSel = [];      // weight chips currently selected as the filter (any of them matches) - reset per exercise
let historyExerciseId = null;
let editingLogId = null;
// The history day opened for editing (its sets shown one per row with a
// pencil); every other day is a compact row per weight. Reset per exercise.
let historyOpenDate = null;

function exerciseUsesWeight(exerciseId) {
    return getLogs().some(l => l.exerciseId === exerciseId && l.weight != null);
}

function setText(l) {
    return l.weight != null ? `${l.weight} x ${l.reps ?? '?'}${exerciseTimed(l.exerciseId) ? ' sec' : ''}` : `${l.reps ?? '?'} ${repsWord(l.exerciseId)}`;
}

// What a tapped dot says: "295 × 3".
function setDotText(l) {
    return setText(l).replace(' x ', ' \u00d7 ');
}

// weightFilter: null for all sets, or an array of weights - a set matches
// if its weight is any of them.
function matchesWeightFilter(l, weightFilter) {
    return weightFilter == null || weightFilter.includes(l.weight);
}

// Heaviest is a flat line when only one weight is in play.
function isSingleWeightFilter(weightFilter) {
    return weightFilter != null && weightFilter.length === 1;
}

function weightFilterCaption(weightFilter) {
    return weightFilter == null ? '' : ` at ${weightFilter.slice().sort((a, b) => a - b).join(', ')} lb`;
}

// How hard a set felt: optional `rpe` on a log entry, a whole number 1-5
// (absent = not marked). RPE 1 is warmup territory: plotted like any set,
// but it never counts toward PRs or the recent-best 1RM.
const RPE_OPTIONS = [1, 2, 3, 4, 5];
const RPE_WARMUP = 1;
function setRpe(l) {
    return RPE_OPTIONS.includes(l.rpe) ? l.rpe : null;
}

// The tag RPE replaced (Dec 2026): `effort` = 'warmup', 'working' or 'max'.
// The log form no longer writes it, but older sets keep it as logged (never
// converted to a number), and the spreadsheet import still marks warmups.
const EFFORT_OPTIONS = ['warmup', 'working', 'max'];
const EFFORT_LABELS = { warmup: 'Warmup', working: 'Working', max: 'Max' };
function setEffort(l) {
    return EFFORT_OPTIONS.includes(l.effort) ? l.effort : null;
}
function countsTowardStats(l) { // PRs + recent-best 1RM
    return !l.failed && !isWarmupSet(l);
}
function isWarmupSet(l) {
    return setRpe(l) === RPE_WARMUP || setEffort(l) === 'warmup';
}
function effortBadgeHtml(l) {
    const rpe = setRpe(l);
    if (rpe) return `<span class="effort-badge effort-rpe-${rpe}">RPE ${rpe}</span>`;
    const effort = setEffort(l);
    return effort ? `<span class="effort-badge effort-${effort}">${EFFORT_LABELS[effort]}</span>` : '';
}

function computeExerciseTrendPoints(exerciseId, metric = 'e1rm', weightFilter = null) {
    const usesWeight = exerciseUsesWeight(exerciseId);
    if (!usesWeight && (metric === 'e1rm' || metric === 'heaviest')) metric = 'reps';
    const logs = getLogs().filter(l => l.exerciseId === exerciseId && !l.failed && l.reps != null
        && matchesWeightFilter(l, weightFilter));

    const byDate = {};
    logs.forEach(l => (byDate[l.date] = byDate[l.date] || []).push(l));

    return Object.keys(byDate).sort().map(date => {
        const sets = byDate[date];
        let value, best, label, sublabel = null, band = null, repLabel = null;
        // Est. 1RM ignores sets above 10 reps when the day has any lower-rep
        // set, since high-rep sets inflate the estimate (149 x 20 -> 248)
        // and would hide a real heavy single like 225 x 1. Warmups are left out
        // first, or an 8-rep warmup would stand in for two hard sets of 12.
        const work = sets.filter(l => !isWarmupSet(l));
        const from = metric === 'e1rm' && work.length ? work : sets;
        const pool = metric === 'e1rm' && from.some(l => l.reps <= 10) ? from.filter(l => l.reps <= 10) : from;
        const score = l => metric === 'e1rm' ? (setOneRepMax(l) ?? -1)
            : metric === 'heaviest' ? (l.weight ?? -1) * 10000 + l.reps   // ties broken by reps
            : l.reps * 10000 + (l.weight ?? 0);                          // ties broken by weight
        best = pool.reduce((a, b) => (score(b) > score(a) ? b : a));
        if (metric === 'e1rm') {
            value = setOneRepMax(best);
            if (value == null) return null;
            label = `${formatHistoryDate(date)}: ${setText(best)}${setRpe(best) ? `, RPE ${setRpe(best)}` : ''} (est. 1RM ${Math.round(value)})`;
            // No rep labels on the Est. 1RM line, not even on tap - it's one
            // estimate per day, not a set.
        } else if (metric === 'heaviest') {
            if (best.weight == null) return null;
            value = best.weight;
            label = `${formatHistoryDate(date)}: ${setText(best)}`;
            sublabel = `x${best.reps}`;
            repLabel = setDotText(best);
            band = repBand(best.reps);
        } else {
            value = best.reps;
            label = `${formatHistoryDate(date)}: ${setText(best)}`;
            sublabel = best.weight != null ? `${best.weight}` : null;
        }
        return { date, value, label, sublabel, band, repLabel };
    }).filter(Boolean);
}

function computeBodyweightTrendPoints() {
    const byDate = {};
    getBodyweight().forEach(e => {
        if (!byDate[e.date] || e.weight > byDate[e.date].weight) byDate[e.date] = e;
    });
    return Object.keys(byDate).sort().map(date => {
        const e = byDate[date];
        // repLabel: tapping a day writes its weight over the dot (no panel).
        return { date, value: e.weight, label: `${formatHistoryDate(date)}: ${e.weight} lb${e.comment ? ' - ' + e.comment : ''}`, repLabel: String(e.weight) };
    });
}

// ============ SHARED EXERCISE PICKER ============
// Search shared by the Log page and the pick page below.

const EXERCISE_SEARCH_HTML = () => `<div class="add-ex-search" role="search"><span class="add-ex-search-icon">${ICON_SEARCH}</span><input type="search" class="picker-search" placeholder="Search exercises" autocomplete="off" autocorrect="off" maxlength="60" enterkeyhint="search" aria-label="Search exercises"><button type="button" class="clear-text" aria-label="Clear search"><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#9aa5b0"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg></button></div>`;

// Whether an exercise name has every typed word (lowercase). "pushups" finds
// "Push-ups" and "tbar" finds "T-Bar Row": spaces and hyphens don't count once
// four letters are typed.
const squashName = text => text.toLowerCase().replace(/[\s\-\u2010-\u2015'\u2019.]+/g, '');
function nameHasWords(name, words) {
    const plain = name.toLowerCase(), squashed = squashName(name);
    return words.every(w => plain.includes(w) || (squashName(w).length >= 4 && squashed.includes(squashName(w))));
}

// Your exercises matching every typed word, the given category's first;
// null when nothing is typed.
function searchExercises(query, exercises, category) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    const hits = exercises.filter(e => nameHasWords(e.name, words));
    return [...hits.filter(e => e.category === category), ...hits.filter(e => e.category !== category)];
}

function wireExerciseSearch(container, onInput) {
    const input = container.querySelector('.picker-search');
    input.addEventListener('input', () => onInput(input.value));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    return input;
}

// "+ Add "Zercher Squat"", when none of your exercises match a search.
function addSearchedHtml(query) {
    return `<button type="button" class="add-ex-create add-searched">${ICON_ADD_CIRCLE}<span>Add "<b>${escapeHtml(tidyExerciseName(query))}</b>"</span></button>`;
}

// Asks for the category unless one is picked, then adds it and calls done(id).
// With something like it in the library, that page opens instead, so half a
// name doesn't become an exercise.
async function addSearchedExercise(query, category, done) {
    const name = tidyExerciseName(query), cats = getCategories();
    if (!name) return;
    const cat = category || (cats.length === 1 ? cats[0] : await chooseSheet(`Add ${name} to`, cats.map(c => ({ value: c, label: c }))));
    if (!cat || !getCategories().includes(cat)) return;
    const words = name.toLowerCase().split(' ');
    if (allPresetExerciseNames().some(n => nameHasWords(n, words))) {
        openAddExercisePage(cat, { query: name, single: true, onDone: ids => done(ids[0]) });
        return;
    }
    const exercises = getExercises(), id = uniqueExerciseId(cat, name);
    exercises.push({ id, name, category: cat });
    saveExercises(exercises);
    refreshCategoryDependents();
    showToast(`Added ${escapeHtml(name)} to ${escapeHtml(cat)}`, 2500);
    done(id);
}

// A page for picking exercises over the view it was opened from (Dec 2026):
// "Cancel | title | Done" bar, search, then a pill per category over that category's
// exercises, with a + circle. It opens on the category the workout is mostly about, with
// what isn't in it yet first (Joseph, Dec 24). Used by + Add / Swap during a workout
// (one tap picks and closes) and by the workout builder (tick as many as you
// like, then Done). The view gets .picking, which hides everything else in it.
// opts: { title, exclude: ids to leave out, ticked: ids shown ticked (a tap
// takes them off again) and brings the Done button, single, swap: the exercise to
// replace, so what's most like it comes first, note: a line under the search, onPick(id),
// onCancel, onDone }.
const pickPages = {}; // panel id -> opts, plus the category showing

function pickStartCategory({ swap, ticked, exclude }) {
    const cats = getCategories(), all = getExercises(), of = id => (all.find(e => e.id === id) || {}).category, count = {};
    if (swap && cats.includes(of(swap))) return of(swap);
    (ticked || exclude || []).forEach(id => { count[of(id)] = (count[of(id)] || 0) + 1; });
    return cats.reduce((best, c) => ((count[c] || 0) > (count[best] || 0) ? c : best), cats[0]);
}

function openPickPage(panelId, opts) {
    const panel = document.getElementById(panelId);
    // had: in the workout from the start. One ticked now stays where it is on the page.
    pickPages[panelId] = { ...opts, category: pickStartCategory(opts), had: (opts.ticked || []).slice(), like: opts.swap ? likelySwaps(opts.swap, opts.exclude).map(e => e.id) : [] };
    panel.innerHTML = `<div class="add-ex-nav"><button type="button" class="add-ex-navbtn pick-cancel">Cancel</button><h2>${escapeHtml(opts.title)}</h2>`
        + `${opts.ticked ? '<button type="button" class="add-ex-navbtn add-ex-done pick-done"></button>' : ''}</div>`
        + EXERCISE_SEARCH_HTML() + (opts.note ? `<p class="prog-muted prog-small pick-note">${escapeHtml(opts.note)}</p>` : '') + `<div class="pick-list"></div>`;
    wireExerciseSearch(panel, () => renderPickPage(panelId));
    renderPickPage(panelId);
    panel.classList.remove('hidden');
    panel.parentElement.classList.add('picking');
    document.querySelector('main').scrollTop = 0;
}

function closePickPage(panelId) {
    const panel = document.getElementById(panelId);
    delete pickPages[panelId];
    panel.classList.add('hidden');
    panel.parentElement.classList.remove('picking');
}

function renderPickPage(panelId) {
    const page = pickPages[panelId];
    const panel = document.getElementById(panelId);
    const categories = getCategories();
    if (!categories.includes(page.category)) page.category = pickStartCategory(page);
    const exercises = getExercises().filter(e => !(page.exclude || []).includes(e.id)).sort(byFavoriteThenName);
    const hits = searchExercises(panel.querySelector('.picker-search').value, exercises, page.category);
    const last = new Map();
    getLogs().forEach(l => { if (l.date > (last.get(l.exerciseId) || '')) last.set(l.exerciseId, l.date); });
    const own = exercises.filter(e => e.category === page.category), anyDone = own.some(e => last.has(e.id));
    const when = ex => (hits || page.had.includes(ex.id) ? '' : last.has(ex.id) ? lastDoneText(ex.id, last.get(ex.id)) : anyDone ? 'Not done yet' : '');
    const row = ex => {
        const on = !!page.ticked && page.ticked.includes(ex.id), sub = when(ex);
        return `<div class="ex-star-row">${exerciseStarHtml(ex)}<button type="button" class="add-ex-row" data-id="${ex.id}"${page.ticked ? ` aria-pressed="${on}"` : ''}><span>${escapeHtml(ex.name)}${hits && ex.category !== page.category ? `<span class="plan-category-label">${escapeHtml(ex.category)}</span>` : ''}${sub ? `<span class="log-today-sub">${escapeHtml(sub)}</span>` : ''}</span>${on ? ICON_ADDED_CIRCLE : ICON_ADD_CIRCLE}</button></div>`;
    };
    let html;
    if (hits) {
        const query = panel.querySelector('.picker-search').value;
        // Found, but it's already in the workout.
        const mine = !hits.length && searchExercises(query, getExercises(), null).length;
        html = hits.map(row).join('') || (mine ? '<p class="no-data">Already in this workout.</p>' : `<p class="no-data">No matches.</p>${addSearchedHtml(query)}`);
    } else {
        const first = page.swap ? page.like.map(id => own.find(e => e.id === id)).filter(Boolean) : own.filter(e => !page.had.includes(e.id));
        const rest = own.filter(e => !first.includes(e)), list = (title, exs) => (exs.length ? (first.length && rest.length ? `<div class="prog-muted prog-small pick-group">${title}</div>` : '') + exs.map(row).join('') : '');
        html = `<div class="button-group prog-pills pick-cats" role="group" aria-label="Category">${categories.map(cat => `<button type="button" class="bg-option${cat === page.category ? ' selected' : ''}" data-cat="${escapeHtml(cat)}" aria-pressed="${cat === page.category}">${escapeHtml(cat)}</button>`).join('')}</div>`
            + (list(page.swap ? 'Most like it' : 'Not in this workout yet', first) + list(page.swap ? `The rest of ${escapeHtml(page.category)}` : 'Already in it', rest) || '<p class="no-data">Nothing left to add here.</p>')
            + `<div class="button-group prog-pills prog-pick-new"><button type="button" class="bg-option add-chip pick-new">+ New Exercise</button></div>`;
    }
    panel.querySelector('.pick-list').innerHTML = html;
    if (page.ticked) panel.querySelector('.pick-done').textContent = page.ticked.length ? `Done (${page.ticked.length})` : 'Done';
}

// The list is drawn again after a star, so the focus goes back to it.
function refocusStar(list, id) {
    const star = [...list.querySelectorAll('[data-ex-star]')].find(b => b.dataset.exStar === id);
    if (star) star.focus({ preventScroll: true });
}

function initPickPage(panelId) {
    const panel = document.getElementById(panelId);
    panel.addEventListener('click', e => {
        const btn = e.target.closest('button');
        const page = pickPages[panelId];
        if (!btn || !page) return;
        const pick = id => {
            page.onPick(id);
            if (pickPages[panelId]) renderPickPage(panelId);
        };
        if (btn.classList.contains('pick-cancel')) page.onCancel();
        else if (btn.classList.contains('pick-done')) page.onDone();
        else if (btn.dataset.exStar) { toggleFavoriteExercise(btn.dataset.exStar); renderPickPage(panelId); refocusStar(panel, btn.dataset.exStar); }
        else if (btn.dataset.id) pick(btn.dataset.id);
        else if (btn.classList.contains('add-searched')) {
            const search = panel.querySelector('.picker-search');
            // Asks where it goes, unless you picked the category yourself.
            addSearchedExercise(search.value, page.chosen ? page.category : null, id => {
                if (pickPages[panelId] !== page) return;
                search.value = '';
                pick(id);
            });
        }
        else if (btn.classList.contains('pick-new')) {
            openAddExercisePage(page.category, {
                query: panel.querySelector('.picker-search').value, single: page.single,
                onDone: ids => {
                    ids.forEach(id => page.onPick(id));
                    if (pickPages[panelId]) renderPickPage(panelId);
                },
            });
        } else if (btn.dataset.cat != null) {
            page.category = btn.dataset.cat;
            page.chosen = true;
            renderPickPage(panelId);
            [...panel.querySelectorAll('[data-cat]')].find(b => b.dataset.cat === page.category).focus({ preventScroll: true });
        }
    });
}

// ============ CALENDAR TAB ============
// Three views, switched by underline sub-tabs like the other tabs:
// - Month: a Sunday-first grid; every day with anything logged gets a
//   tiny green check - just "worked out or not". (Shading by set count was
//   tried first and dropped: set counts aren't comparable across workout
//   types.) The program's weeks are bands of color. Under it: a pill per category (pick one and only its
//   days keep the check), then the month's workouts, newest first. A row opens
//   in place to that day's sets. Tap a day in the grid and it takes the list's
//   place, with "Log a workout" on an empty past day. Either way an exercise
//   name opens its set log on that day.
// - 3 Months / Year: small month grids (3 side by side; the year as 4 rows
//   of 3, like a phone calendar's year view), the same bands and checks; tap
//   one to open it in Month view. Both end with how many days hit each category.
// Chevrons (or a swipe) move by the view's span. Nothing is stored -
// computed from the logs on each render.

const CAL_WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const CAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CAL_VIEW_SPAN = { month: 1, quarter: 3, year: 12 };
let calView = 'month';     // 'month' | 'quarter' | 'year'
let calMonth = null;       // 'YYYY-MM' anchor; null = this month. Quarter shows it and the 2 months before; year shows its year.
let calSelectedDate = null;
let calOpenRow = null;     // the list row that is open, as its date
let calCategory = null;    // Month view's pill; null = All
let calListScroll = 0;     // where the list was before a day opened

// date -> { logs } for every day with anything logged.
function calDaySummaries() {
    const days = {};
    getLogs().forEach(l => {
        if (!l.date) return;
        (days[l.date] || (days[l.date] = { logs: [] })).logs.push(l);
    });
    return days;
}

function calShiftMonth(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function calIso(y, m, d) {
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const CAL_WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
function calDayTitle(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const wd = CAL_WEEKDAY.format(new Date(y, m - 1, d));
    return `${wd}, ${CAL_MONTHS[m - 1].slice(0, 3)} ${d}${y !== new Date().getFullYear() ? `, ${y}` : ''}`;
}

function calPlural(n, word) {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// The months a view covers, as 'YYYY-MM' strings, oldest first.
function calViewMonths() {
    const anchor = calMonth || todayStr().slice(0, 7);
    if (calView === 'month') return [anchor];
    if (calView === 'quarter') return [-2, -1, 0].map(d => calShiftMonth(anchor, d));
    const y = anchor.slice(0, 4);
    return CAL_MONTHS.map((_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
}

function calRangeLabel(months) {
    const [y0, m0] = months[0].split('-').map(Number);
    const [y1, m1] = months[months.length - 1].split('-').map(Number);
    const thisYear = new Date().getFullYear();
    if (calView === 'year') return String(y0);
    // Short month names next to a year: the arrows have to fit on the row too.
    if (calView === 'month') return y0 === thisYear ? CAL_MONTHS[m0 - 1] : `${CAL_MONTHS[m0 - 1].slice(0, 3)} ${y0}`;
    const a = CAL_MONTHS[m0 - 1].slice(0, 3), b = CAL_MONTHS[m1 - 1].slice(0, 3);
    return `${a} - ${b}${y0 === y1 && y1 === thisYear ? '' : ` ${y1}`}`;
}

function renderCalendar() {
    // Every save redraws the app; opening the tab draws this one (switchTab()).
    if (!document.getElementById('tab-calendar').classList.contains('active')) return;
    const days = calDaySummaries();
    const months = calViewMonths();
    const thisMonth = todayStr().slice(0, 7);
    if (calCategory && !getCategories().includes(calCategory)) calCategory = null; // renamed or deleted
    document.querySelectorAll('#cal-view-tabs .bg-option').forEach(b => b.classList.toggle('selected', b.dataset.calView === calView));
    document.getElementById('cal-month-label').textContent = calRangeLabel(months);
    document.getElementById('cal-today').classList.toggle('hidden', months.includes(thisMonth));

    document.getElementById('cal-program').innerHTML = typeof programCalendarCardHtml === 'function' ? programCalendarCardHtml() : '';
    const isMonth = calView === 'month';
    if (!isMonth) calSelectedDate = null;
    const grid = document.getElementById('cal-grid');
    const multi = document.getElementById('cal-multi');
    grid.classList.toggle('hidden', !isMonth);
    multi.className = `cal-multi cal-multi-${calView}${isMonth ? ' hidden' : ''}`;
    if (isMonth) {
        grid.innerHTML = calMonthGridHtml(months[0], days);
        grid.classList.toggle('cal-has-weeks', !!grid.querySelector('.cal-week-bar'));
    } else {
        multi.innerHTML = months.map(ym => calMiniMonthHtml(ym, days)).join('');
    }
    // Under the month: the tapped day, or the list of workouts.
    renderCalendarDayPanel(days);
    const summary = document.getElementById('cal-summary');
    const pills = summary.querySelector('.cal-pills');
    const pillScroll = pills ? pills.scrollLeft : 0;
    summary.classList.toggle('cal-summary-month', isMonth);
    summary.innerHTML = !isMonth ? calSummaryHtml(months, days) : calSelectedDate ? '' : calMonthListHtml(months[0], days);
    const newPills = summary.querySelector('.cal-pills');
    if (newPills) newPills.scrollLeft = pillScroll;
}

// The categories trained in one day's logs, main one first: most sets wins
// (warmups only count if there's nothing else), ties go to what was logged
// first, cardio goes last. It follows each exercise's category today, since
// sets don't store a workout name.
function calDayCategories(logs, exById) {
    const work = logs.filter(l => !isWarmupSet(l));
    const counts = {};
    (work.length ? work : logs).forEach(l => {
        const cat = exById[l.exerciseId]?.category;
        if (cat) counts[cat] = (counts[cat] || 0) + 1;
    });
    const cardio = getCardioCategory();
    return Object.keys(counts).sort((a, b) => (a === cardio) - (b === cardio) || counts[b] - counts[a]);
}

function calExercisesById() {
    return Object.fromEntries(getExercises().map(e => [e.id, e]));
}

const ICON_CAL_CHECK = '<svg class="cal-check" width="10" height="10" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13l6 6L21 5" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_FLAG = '<svg class="cal-flag" width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 22V3" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M6 3h13l-3.6 5 3.6 5H6z" fill="currentColor"/></svg>';

function calMonthGridHtml(ym, days) {
    const today = todayStr();
    const [y, m] = ym.split('-').map(Number);
    const firstDow = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const exById = calExercisesById();
    // Running program (programs.js): a bar under each of its weeks and a flag on
    // the projected last day. No single day is marked as planned: days are flexible.
    const prog = typeof programCalendarMarks === 'function' ? programCalendarMarks() : null;
    let html = CAL_WEEKDAYS.map(d => `<div class="cal-weekday">${d}</div>`).join('');
    for (let i = 0; i < firstDow; i++) html += '<div class="cal-cell cal-blank"></div>';
    for (let d = 1; d <= daysInMonth; d++) {
        const iso = calIso(y, m, d);
        const info = days[iso];
        const cats = info ? calDayCategories(info.logs, exById) : [];
        const cls = ['cal-cell'];
        // With a pill picked, only that category's days keep their check mark.
        const worked = info && (!calCategory || cats.includes(calCategory));
        if (worked) cls.push('cal-worked');
        if (iso === today) cls.push('cal-today');
        if (iso === calSelectedDate) cls.push('cal-selected');
        if (iso > today) cls.push('cal-future');
        const dow = (firstDow + d - 1) % 7, week = prog ? programWeekOnDay(prog, iso) : '', tint = prog && prog.weeks.find(x => iso >= x.from && iso <= x.to);
        if (tint) cls.push('cal-program-day');
        const label = (info ? `${calDayTitle(iso)}: ${cats.join(', ') || 'workout'}` : calDayTitle(iso))
            + (week ? `, ${week}` : '') + (prog && prog.end === iso ? ', projected finish' : '');
        const bar = prog ? programWeekBarHtml(prog, iso, Math.min(7 - dow, daysInMonth - d + 1), d === 1 || dow === 0) : '';
        html += `<button type="button" class="${cls.join(' ')}" data-date="${iso}"${tint ? ` style="--c:${PROGRAM_TYPES[tint.type].color}"` : ''} aria-label="${escapeHtml(label)}"><span class="cal-day-num">${d}</span>${prog && prog.end === iso ? ICON_FLAG : ''}${worked ? ICON_CAL_CHECK : ''}${bar}</button>`;
    }
    return html;
}

// A list row and, when it's open, that day's exercises under it.
function calRowHtml(d, inner, days, exById) {
    const open = calOpenRow === d;
    return `<button type="button" class="cal-row${open ? ' cal-row-open' : ''}" data-cal-day="${d}" aria-expanded="${open}">${inner}${ICON_CHEVRON}</button>`
        + (open ? `<div class="cal-row-body">${calDayExercisesHtml(days[d].logs, exById)}</div>` : '');
}

// Under the month grid: a pill per category ever trained with its days this
// month, then the month's workouts, newest first. A row opens in place.
function calMonthListHtml(ym, days) {
    const all = Object.keys(days).sort();
    if (!all.length) return '<p class="cal-rest">Your workouts show up here once you log a set.</p>';
    const exById = calExercisesById();
    const dayCats = {};
    all.forEach(d => { dayCats[d] = calDayCategories(days[d].logs, exById); });
    const inMonth = all.filter(d => d.startsWith(`${ym}-`));
    const monthName = CAL_MONTHS[Number(ym.slice(5)) - 1];
    const isPast = ym < todayStr().slice(0, 7);
    const cats = getCategories().filter(c => all.some(d => dayCats[d].includes(c)));
    const pill = (cat, label, count) => `<button type="button" class="cal-pill${calCategory === cat ? ' selected' : ''}" data-cal-cat="${escapeHtml(cat || '')}" aria-pressed="${calCategory === cat}"${count ? ` aria-label="${escapeHtml(label)}, ${calPlural(count, 'workout')}"` : ''}>${escapeHtml(label)}${count ? `<span class="cal-pill-count">${count}</span>` : ''}</button>`;
    let html = inMonth.length ? '' : `<div class="cal-list-head">No workouts in ${monthName}${isPast ? '' : ' yet'}</div>`;
    if (cats.length > 1) {
        html += `<div class="cal-pills" role="group" aria-label="Kind of workout">${pill(null, 'All', 0)}`
            + cats.map(c => pill(c, c, inMonth.filter(d => dayCats[d].includes(c)).length)).join('') + '</div>';
    }

    const matches = d => !calCategory || dayCats[d].includes(calCategory);
    const shown = inMonth.filter(matches).reverse();
    if (!shown.length) {
        if (inMonth.length) html += `<p class="cal-rest cal-none">No ${escapeHtml(calCategory)} in ${monthName}${isPast ? '' : ' yet'}.</p>`;
        // "When did I last do legs?" still has an answer early in a month.
        const last = isPast ? null : all.filter(matches).pop();
        if (last) html += calRowHtml(last, `<span class="cal-row-main"><span class="cal-row-title">${escapeHtml(calCategory || 'Last workout')}</span><span class="cal-row-sub">Last: ${escapeHtml(calDayTitle(last))}</span></span>`, days, exById);
        return html;
    }

    // PRs only for the exercises on screen, each checked once.
    const prIds = new Set();
    new Set(shown.flatMap(d => days[d].logs.map(l => l.exerciseId))).forEach(id => computeExercisePRIds(id).forEach(x => prIds.add(x)));
    return html + shown.map(d => {
        const logs = days[d].logs.slice().sort((a, b) => (a.id || 0) - (b.id || 0));
        const [main, ...rest] = dayCats[d];
        const names = [...new Set(logs.map(l => l.exerciseId))].map(id => exById[id] ? exById[id].name : 'Deleted exercise');
        const prs = new Set(logs.filter(l => prIds.has(l.id)).map(l => l.exerciseId)).size;
        return calRowHtml(d, `<span class="cal-row-date"><b>${Number(d.slice(8))}</b>${escapeHtml(calDayTitle(d).split(',')[0])}</span>`
            + `<span class="cal-row-main"><span class="cal-row-title">${escapeHtml(main || 'Workout')}${rest.length ? `<span class="cal-row-extra"> + ${escapeHtml(rest.join(', '))}</span>` : ''}</span><span class="cal-row-sub">${escapeHtml(names.join(', '))}</span></span>`
            + (prs ? `<span class="cal-row-prs" role="img" aria-label="${calPlural(prs, 'PR')}">${ICON_TROPHY}${prs}</span>` : ''), days, exById);
    }).join('');
}

// A small month for the 3 Months / Year views: its name, then a grid of days
// (no numbers): the program's weeks as bands of color, a green check on workout
// days. The whole thing is one button that opens
// that month in Month view.
function calMiniMonthHtml(ym, days) {
    const today = todayStr();
    const [y, m] = ym.split('-').map(Number);
    const firstDow = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const prog = typeof programCalendarMarks === 'function' ? programCalendarMarks() : null;
    let count = 0, cells = '';
    for (let i = 0; i < firstDow; i++) cells += '<span></span>';
    for (let d = 1; d <= daysInMonth; d++) {
        const iso = calIso(y, m, d);
        const cls = [];
        if (days[iso]) count++;
        if (iso === today) cls.push('t');
        if (iso > today) cls.push('f');
        const week = prog ? prog.weeks.find(x => iso >= x.from && iso <= x.to) : null;
        if (week) cls.push('p');
        if (prog && prog.end === iso) cls.push('e');
        cells += `<span class="${cls.join(' ')}"${week ? ` style="--c:${PROGRAM_TYPES[week.type].color}"` : ''}>${days[iso] ? ICON_CAL_CHECK : ''}</span>`;
    }
    const isThisMonth = ym === today.slice(0, 7);
    return `<button type="button" class="cal-mini" data-month="${ym}" aria-label="${CAL_MONTHS[m - 1]} ${y}: ${calPlural(count, 'workout')}">
        <span class="cal-mini-head"><span class="cal-mini-name${isThisMonth ? ' current' : ''}">${CAL_MONTHS[m - 1].slice(0, 3)}</span></span>
        <span class="cal-mini-grid">${cells}</span></button>`;
}

// Under 3 Months / Year: the days that included each category, most first.
function calSummaryHtml(months, days) {
    const exById = calExercisesById(), catDays = {};
    Object.keys(days).filter(d => months.includes(d.slice(0, 7)) && d <= todayStr()).forEach(d => {
        calDayCategories(days[d].logs, exById).forEach(c => { catDays[c] = (catDays[c] || 0) + 1; });
    });
    const cats = Object.entries(catDays).sort((a, b) => b[1] - a[1]);
    return cats.length ? `<div class="cal-cats">${cats.map(([c, n]) => `<span class="cal-cat"><span class="cal-cat-name">${escapeHtml(c)}</span> ${n}</span>`).join('')}</div>` : '';
}

// One line per exercise in the day panel, back-to-back sets at the same
// weight grouped: "185 x 10, 10 · 205 x 6, 5" (bodyweight: "12, 10 reps").
// A mini plot per exercise was tried first and made the panel very long.
function calSetsLine(logs) {
    const groups = [];
    logs.forEach(l => {
        const last = groups[groups.length - 1];
        if (last && last.weight === l.weight) last.reps.push(l.reps ?? '?');
        else groups.push({ weight: l.weight, reps: [l.reps ?? '?'] });
    });
    const timed = logs.length > 0 && exerciseTimed(logs[0].exerciseId);
    return groups.map(g => g.weight != null ? `${formatLb(g.weight)} x ${g.reps.join(', ')}${timed ? ' sec' : ''}` : `${g.reps.join(', ')} ${timed ? 'sec' : 'reps'}`).join(' · ');
}

// One exercise's sets as lines (calendar day panel, workout summary): cardio
// as "30 min · 2 mi", lifts grouped by calSetsLine(), failed sets apart.
function calExerciseLinesHtml(logs, isCardio) {
    if (isCardio) {
        return logs.map(l => {
            const parts = [];
            if (l.totalTime) parts.push(`${l.totalTime} min`);
            if (l.distance) parts.push(`${l.distance} mi`);
            return `<div class="cal-ex-line">${escapeHtml(parts.join(' · ') || 'Logged')}</div>`;
        }).join('');
    }
    let html = '';
    const done = logs.filter(l => !l.failed);
    if (done.length) html += `<div class="cal-ex-line">${escapeHtml(calSetsLine(done))}</div>`;
    const failed = logs.filter(l => l.failed);
    if (failed.length) html += `<div class="cal-ex-line cal-ex-failed">Failed: ${escapeHtml(failed.map(setText).join(', '))}</div>`;
    return html;
}

// A day's exercises and their sets (an open list row, or the tapped day).
function calDayExercisesHtml(dayLogs, exById) {
    let html = '';
    const cardio = getCardioCategory();
    // Exercises in the order they were first logged that day.
    const byEx = new Map();
    dayLogs.slice().sort((a, b) => (a.id || 0) - (b.id || 0)).forEach(l => {
        if (!byEx.has(l.exerciseId)) byEx.set(l.exerciseId, []);
        byEx.get(l.exerciseId).push(l);
    });
    byEx.forEach((exLogs, exId) => {
        const ex = exById[exId];
        const isCardio = !!ex && ex.category === cardio;
        const logs = exLogs.slice().sort((a, b) => (a.set || 0) - (b.set || 0));
        html += `<div class="cal-ex">`
            + `<button type="button" class="cal-ex-name" data-id="${escapeHtml(String(exId))}"${ex ? '' : ' disabled'}>${escapeHtml(ex ? ex.name : 'Deleted exercise')}<span class="cal-ex-sets">${isCardio ? '' : calPlural(logs.length, 'set')}</span></button>`
            + calExerciseLinesHtml(logs, isCardio) + `</div>`;
    });
    return html;
}

// The tapped day, under the grid in place of the list. Its x (or tapping
// the day again) goes back to the list.
function renderCalendarDayPanel(days = calDaySummaries()) {
    const panel = document.getElementById('cal-day-panel');
    panel.classList.toggle('visible', !!calSelectedDate);
    if (!calSelectedDate) { panel.innerHTML = ''; return; }
    const date = calSelectedDate;
    const info = days[date];
    const exById = calExercisesById();
    const cats = info ? calDayCategories(info.logs, exById) : [];
    let html = `<div class="cal-day-head"><h3>${escapeHtml(calDayTitle(date))}${cats.length ? ` - ${escapeHtml(cats.join(' + '))}` : ''}</h3>`
        + `<button type="button" class="icon-btn cal-day-close" title="Back to the list" aria-label="Back to the list">${ICON_X}</button></div>`;
    if (!info) {
        const today = todayStr();
        const prog = typeof programCalendarMarks === 'function' ? programCalendarMarks() : null;
        const week = prog ? programWeekOnDay(prog, date) : '';
        if (week) html += `<p class="cal-rest cal-day-week">${week}${prog.end === date ? ' - projected finish' : ''}</p>`;
        if (date <= today) html += `<p class="cal-rest">${date === today ? 'Nothing logged yet' : 'Rest day'}</p>`;
        if (date <= today) html += '<button type="button" class="link-btn cal-log-link">Log a workout</button>';
        panel.innerHTML = html;
        return;
    }
    panel.innerHTML = html + calDayExercisesHtml(info.logs, exById);
}

// A list row opens or closes where it is. One at a time, and the tapped row
// stays put when the one above it closes.
function calToggleRow(row) {
    const main = document.querySelector('main'), date = row.dataset.calDay;
    const top = row.getBoundingClientRect().top;
    calOpenRow = calOpenRow === date ? null : date;
    renderCalendar();
    const now = document.querySelector(`#cal-summary [data-cal-day="${date}"]`);
    if (now) main.scrollTop += now.getBoundingClientRect().top - top;
}

// Open a day under the grid, or null to go back to the list where it was.
function calOpenDay(date) {
    const main = document.querySelector('main');
    if (date && !calSelectedDate) calListScroll = main.scrollTop;
    if (date) calMonth = date.slice(0, 7) === todayStr().slice(0, 7) ? null : date.slice(0, 7);
    calSelectedDate = date;
    renderCalendar();
    main.scrollTop = date ? 0 : calListScroll;
}

// ---- Log a workout for a past day ----
// Calendar > an empty past day > "Log a workout" opens the Log page with that
// day filled in for every exercise opened there; the set log's date chip shows
// it. So does opening an exercise from a past day that has sets. Leaving the
// Log page goes back to today. In memory only.
let logForDate = null;

function startLogForDate(date) {
    switchTab('log');
    showWorkoutPane('log');
    logForDate = date < todayStr() ? date : null; // after the two above, which clear it
    renderLogCategoryStep(); // the set counts are that day's
    document.querySelector('main').scrollTop = 0;
}

function initCalendarTab() {
    const grid = document.getElementById('cal-grid');
    const go = delta => {
        calMonth = calShiftMonth(calMonth || todayStr().slice(0, 7), delta * CAL_VIEW_SPAN[calView]);
        calSelectedDate = calOpenRow = null;
        renderCalendar();
        document.querySelector('main').scrollTop = 0;
    };
    document.getElementById('cal-prev').addEventListener('click', () => go(-1));
    document.getElementById('cal-next').addEventListener('click', () => go(1));
    document.getElementById('cal-view-tabs').addEventListener('click', e => {
        const btn = e.target.closest('[data-cal-view]');
        if (!btn || btn.dataset.calView === calView) return;
        calView = btn.dataset.calView;
        renderCalendar();
    });
    // A small month opens that month in Month view.
    document.getElementById('cal-multi').addEventListener('click', e => {
        const btn = e.target.closest('[data-month]');
        if (!btn) return;
        calMonth = btn.dataset.month;
        calView = 'month';
        calSelectedDate = calOpenRow = null;
        renderCalendar();
        document.querySelector('main').scrollTop = 0;
    });
    document.getElementById('cal-today').addEventListener('click', () => {
        calMonth = null;
        calSelectedDate = calOpenRow = null;
        renderCalendar();
        document.querySelector('main').scrollTop = 0;
    });
    // Pills pick a category; a row opens its day.
    document.getElementById('cal-summary').addEventListener('click', e => {
        const pill = e.target.closest('[data-cal-cat]');
        const row = e.target.closest('[data-cal-day]');
        if (pill) {
            calCategory = pill.dataset.calCat || null;
            renderCalendar();
        } else if (row) calToggleRow(row);
        else openSetLog(e, calOpenRow);
    });
    grid.addEventListener('click', e => {
        const cell = e.target.closest('.cal-cell[data-date]');
        if (!cell) return;
        // A future day has nothing to show, except what the finish flag means.
        if (cell.dataset.date > todayStr() && !cell.querySelector('.cal-flag')) return;
        calOpenDay(calSelectedDate === cell.dataset.date ? null : cell.dataset.date); // tap again to close
    });
    // Swipe left/right on the grid to change month.
    let startX = null, startY = null;
    const swipeArea = document.getElementById('cal-swipe');
    swipeArea.addEventListener('touchstart', e => { startX = e.touches[0].clientX; startY = e.touches[0].clientY; }, { passive: true });
    swipeArea.addEventListener('touchend', e => {
        if (startX == null) return;
        const dx = e.changedTouches[0].clientX - startX, dy = e.changedTouches[0].clientY - startY;
        startX = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
    });
    // Exercise name in the day panel or an open row -> that exercise's set log.
    const openSetLog = (e, date) => {
        const btn = e.target.closest('.cal-ex-name[data-id]');
        if (!btn || !date) return;
        const exercise = getExercises().find(x => String(x.id) === btn.dataset.id);
        if (!exercise) return;
        switchTab('log');
        showWorkoutPane('log');
        logOpenCategory = exercise.category;
        // The next exercise opened from here goes on that day too.
        logForDate = date < todayStr() ? date : null;
        renderLogCategoryStep();
        selectLogExercise(exercise.id, date);
        document.querySelector('main').scrollTop = 0;
    };
    document.getElementById('cal-day-panel').addEventListener('click', e => {
        if (e.target.closest('.cal-day-close')) { calOpenDay(null); return; }
        if (e.target.closest('.cal-log-link')) { startLogForDate(calSelectedDate); return; }
        openSetLog(e, calSelectedDate);
    });
}

// ============ TABS ============

function initTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
}

// All tabs share one scroller (main), so each remembers its own place.
const tabScroll = {};

function switchTab(tab) {
    const main = document.querySelector('main');
    const from = document.querySelector('.tab-btn.active')?.dataset.tab;
    if (from) tabScroll[from] = main.scrollTop;
    if (tab !== from) logForDate = null;
    document.querySelectorAll('.tab-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.tab === tab);
        if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
    });
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tab}`));
    if (tab !== from) main.scrollTop = tabScroll[tab] || 0;
    moveCornerTimer(tab);
    // Tools reads live log data - refresh it on open (keeps typed weight/reps).
    if (tab === 'tools' && activeTool === 'onerm') renderOneRmTool();
    if (tab === 'calendar') renderCalendar(); // picks up a new day after midnight
    if (tab === 'body' && tab !== from) openFoodTab();
}

// ============ LOG TAB ============

let logOpenCategory = null; // the category open in place on the Log page, or null
let logCurrentExerciseId = null;

function addCategoryFromPrompt(name) {
    if (!name) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const categories = getCategories();
    if (categories.some(c => c.toLowerCase() === trimmed.toLowerCase())) {
        showAlert('Name already used', 'You already have a category with that name.');
        return;
    }
    categories.push(trimmed);
    saveCategories(categories);
    renderCategoryManager();
    refreshCategoryDependents();
}

// "New" under a Log list: the New / Edit links swap for a name field with
// Add / Cancel right there (replaced a prompt() pop-up). Enter adds,
// Escape cancels; adding re-renders the list, which brings the links back.
function showInlineNewField(linksEl, placeholder, onAdd, buttonLabel = 'Add', initialValue = '') {
    linksEl.classList.add('hidden');
    const row = document.createElement('form');
    row.className = 'log-new-row';
    row.innerHTML = `<input type="text" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(initialValue)}" maxlength="60" autocomplete="off">`
        + `<button type="submit" class="primary-btn">${escapeHtml(buttonLabel)}</button>`
        + `<button type="button" class="link-btn log-new-cancel">Cancel</button>`;
    linksEl.after(row);
    const input = row.querySelector('input');
    const close = () => { row.remove(); linksEl.classList.remove('hidden'); };
    row.addEventListener('submit', e => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) { input.focus(); return; }
        close();
        onAdd(name);
    });
    row.querySelector('.log-new-cancel').addEventListener('click', close);
    input.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    // Tapped away with nothing typed: same as Cancel. (Add with no name comes back to the box.)
    input.addEventListener('blur', () => setTimeout(() => {
        if (row.isConnected && !input.value.trim() && document.activeElement !== input) close();
    }, 200));
    input.focus();
}

// "New" under a category's exercise list opens its own Add Exercise page
// (#log-step-add), laid out like an iOS add-from-a-list screen: a
// "Cancel | Add to Legs | Done" bar, a rounded search bar, round grey
// muscle-group pills, then the preset library (PRESET_EXERCISE_GROUPS,
// exercise-presets.js) under uppercase group headers, each row with a
// navy + circle. Tapping + adds the exercise right away and turns the
// circle into a check (tap the check to take it back). Typing searches the
// whole library (the category's own groups first) with a 'Create "..."'
// row under the matches for anything not in it. Done keeps what was
// added; Cancel takes back everything added on this visit (only exercises
// with no logged sets). Replaced a name field with preset rows under it.
// Previewed against a search bar on the category page itself and a
// pop-up sheet with tick-then-Add (project files, previews/add-exercise).
const ICON_SEARCH = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><line x1="15.5" y1="15.5" x2="20" y2="20"/></svg>';
const ICON_ADD_CIRCLE = '<span class="add-ex-circle" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg></span>';
const ICON_ADDED_CIRCLE = '<span class="add-ex-circle added" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 12.5 10 17 19 7"/></svg></span>';

// Page state; only meaningful while #log-step-add is showing.
let addExCategory = null;
let addExGroup = null;     // selected pill: null = the category's own groups, 'All', or a group name
let addExAdded = new Map(); // name (lowercase) -> exercise id, added on this visit

let addExPicker = null; // set when an exercise picker opened the page: { single, onDone }
let addExFrom = [];     // ids of the views to show again on close

// picker (optional): query prefills the search. From an exercise picker,
// single finishes on the first add, onDone gets the added ids.
function openAddExercisePage(category, picker = null) {
    addExPicker = picker;
    addExFrom = ['log-step-category', 'log-session-view', 'log-step-detail', 'log-plan-picker', 'program-pane']
        .filter(id => !document.getElementById(id).classList.contains('hidden'));
    addExCategory = category;
    addExAdded = new Map();
    const own = presetGroupsForCategory(category, category === getCardioCategory());
    addExGroup = own.length ? null : 'All';
    document.getElementById('add-ex-title').textContent = `Add to ${category}`;
    const input = document.getElementById('add-ex-search');
    input.value = picker && picker.query ? picker.query.trim() : '';
    addExFrom.forEach(id => document.getElementById(id).classList.add('hidden'));
    document.getElementById('log-step-add').classList.remove('hidden');
    document.querySelector('main').scrollTop = 0;
    renderAddExerciseResults();
}

function closeAddExercisePage(undo) {
    if (undo && addExAdded.size) {
        const ids = new Set(addExAdded.values());
        const logged = new Set(getLogs().map(l => l.exerciseId));
        const drop = [...ids].filter(id => !logged.has(id));
        if (drop.length) {
            saveExercises(getExercises().filter(e => !drop.includes(e.id)));
            refreshCategoryDependents();
        }
    }
    const added = undo ? [] : [...addExAdded.values()];
    const picker = addExPicker;
    addExAdded = new Map();
    addExPicker = null;
    document.getElementById('log-step-add').classList.add('hidden');
    addExFrom.forEach(id => document.getElementById(id).classList.remove('hidden'));
    if (picker && picker.onDone && added.length) picker.onDone(added);
}

// "hatfield squat" -> "Hatfield Squat"; anything with a capital is kept as typed.
function tidyExerciseName(name) {
    const t = name.trim().replace(/\s+/g, ' ');
    return t === t.toLowerCase() ? t.replace(/(^|\s)(\S)/g, (m, s, c) => s + c.toUpperCase()) : t;
}

function addExerciseFromAddPage(name) {
    const key = name.toLowerCase();
    if (addExAdded.has(key)) return;
    const exercises = getExercises();
    if (exercises.some(e => e.category === addExCategory && e.name.toLowerCase() === key)) return;
    const id = uniqueExerciseId(addExCategory, name);
    exercises.push({ id, name, category: addExCategory });
    saveExercises(exercises);
    addExAdded.set(key, id);
    refreshCategoryDependents();
}

// Tapping a check takes that add back (only if nothing was logged to it).
function removeExerciseFromAddPage(name) {
    const key = name.toLowerCase();
    const id = addExAdded.get(key);
    if (!id) return;
    addExAdded.delete(key);
    if (getLogs().some(l => l.exerciseId === id)) return;
    saveExercises(getExercises().filter(e => e.id !== id));
    refreshCategoryDependents();
}

function renderAddExerciseResults() {
    const category = addExCategory;
    const query = document.getElementById('add-ex-search').value;
    const q = query.trim().toLowerCase();
    const own = presetGroupsForCategory(category, category === getCardioCategory());
    const allGroups = [...own, ...Object.keys(PRESET_EXERCISE_GROUPS).filter(g => !own.includes(g))];
    // Already in the category (from before this visit) = left out.
    const have = new Set(getExercises().filter(e => e.category === category).map(e => e.name.toLowerCase()));
    addExAdded.forEach((_, k) => have.delete(k));

    const pillsEl = document.getElementById('add-ex-pills');
    pillsEl.classList.toggle('hidden', !!q);
    if (!q) {
        const pills = [...(own.length ? [[null, category]] : []), ['All', 'All'], ...allGroups.map(g => [g, g])];
        pillsEl.innerHTML = pills.map(([val, label]) =>
            `<button type="button" class="bg-option add-ex-pill${val === addExGroup ? ' selected' : ''}" data-group="${escapeHtml(val ?? '')}">${escapeHtml(label)}</button>`
        ).join('');
    }

    const row = name => {
        const added = addExAdded.has(name.toLowerCase());
        let label = escapeHtml(name);
        if (q) {
            // Bold the first typed word where it appears, like iOS search.
            const w = q.split(/\s+/)[0];
            const i = name.toLowerCase().indexOf(w);
            if (i >= 0) label = escapeHtml(name.slice(0, i)) + '<b>' + escapeHtml(name.slice(i, i + w.length)) + '</b>' + escapeHtml(name.slice(i + w.length));
        }
        return `<button type="button" class="add-ex-row${added ? ' is-added' : ''}" data-name="${escapeHtml(name)}" aria-label="${added ? 'Remove' : 'Add'} ${escapeHtml(name)}"><span>${label}</span>${added ? ICON_ADDED_CIRCLE : ICON_ADD_CIRCLE}</button>`;
    };
    const section = (g, names) => names.length
        ? `<div class="add-ex-section">${escapeHtml(g)}</div><div class="add-ex-list">${names.map(row).join('')}</div>` : '';

    let html = '';
    if (q) {
        let note = '', create = '';
        const words = q.split(/\s+/);
        const shown = new Set();
        const sections = allGroups.map(g => {
            const names = PRESET_EXERCISE_GROUPS[g].filter(n => {
                const l = n.toLowerCase();
                if (shown.has(l) || have.has(l) || !nameHasWords(n, words)) return false;
                shown.add(l);
                return true;
            });
            return section(g, names);
        }).join('');
        const name = tidyExerciseName(query);
        const lower = name.toLowerCase();
        const inLibrary = allPresetExerciseNames().some(n => n.toLowerCase() === lower);
        if (have.has(lower)) {
            note = `<div class="add-ex-note">${escapeHtml(name)} is already in ${escapeHtml(category)}.</div>`;
        } else if (addExAdded.has(lower) && !inLibrary) {
            create = `<div class="add-ex-create is-added">${ICON_ADDED_CIRCLE}<span>Added "<b>${escapeHtml(name)}</b>"</span></div>`;
        } else if (!inLibrary) {
            create = `<button type="button" class="add-ex-create" data-create="${escapeHtml(name)}">${ICON_ADD_CIRCLE}<span>Create "<b>${escapeHtml(name)}</b>"</span></button>`;
        }
        // Library matches first, so a half-typed name doesn't get created by mistake.
        html = note + (sections ? sections + create
            : create + `<div class="add-ex-note">No matches in the exercise library.${inLibrary || have.has(lower) ? '' : '<br>Tap Create to add it as your own.'}</div>`);
    } else {
        const groups = addExGroup === null ? own : addExGroup === 'All' ? allGroups : [addExGroup];
        const shown = new Set();
        html = groups.map(g => section(g, PRESET_EXERCISE_GROUPS[g].filter(n => {
            const l = n.toLowerCase();
            if (shown.has(l) || have.has(l)) return false;
            shown.add(l);
            return true;
        }))).join('');
        if (!html) html = `<div class="add-ex-note">Everything here is already in ${escapeHtml(category)}.</div>`;
    }
    document.getElementById('add-ex-results').innerHTML = html;
}

function initAddExercisePage() {
    const input = document.getElementById('add-ex-search');
    document.querySelector('#add-ex-form .add-ex-search-icon').innerHTML = ICON_SEARCH;
    input.addEventListener('input', renderAddExerciseResults);
    document.getElementById('add-ex-form').addEventListener('submit', e => {
        e.preventDefault();
        // Return on the keyboard = Create, when the library has nothing like it.
        const create = document.querySelector('#add-ex-results .add-ex-create[data-create]');
        if (create && !document.querySelector('#add-ex-results .add-ex-row')) create.click();
        else input.blur();
    });
    document.getElementById('add-ex-pills').addEventListener('click', e => {
        const pill = e.target.closest('.add-ex-pill');
        if (!pill) return;
        addExGroup = pill.dataset.group || null;
        renderAddExerciseResults();
    });
    document.getElementById('add-ex-results').addEventListener('click', e => {
        const create = e.target.closest('.add-ex-create[data-create]');
        if (create) {
            const name = create.dataset.create;
            addExerciseFromAddPage(name);
            showToast(`Added ${escapeHtml(name)}`, 2000);
            if (addExPicker && addExPicker.single) { closeAddExercisePage(false); return; }
            input.value = '';
            renderAddExerciseResults();
            return;
        }
        const row = e.target.closest('.add-ex-row');
        if (!row) return;
        if (row.classList.contains('is-added')) removeExerciseFromAddPage(row.dataset.name);
        else addExerciseFromAddPage(row.dataset.name);
        if (addExPicker && addExPicker.single && addExAdded.size) { closeAddExercisePage(false); return; }
        renderAddExerciseResults();
    });
    document.getElementById('add-ex-cancel').addEventListener('click', () => closeAddExercisePage(true));
    document.getElementById('add-ex-done').addEventListener('click', () => closeAddExercisePage(false));
}

function syncLogCategoryGridVisibility() {
    const panelOpen = !document.getElementById('exercise-manager-panel').classList.contains('hidden');
    document.getElementById('log-category-list').classList.toggle('hidden', panelOpen);
}

// The Log page (Dec 2026): a search box over every exercise, then the
// categories as plain rows that open in place, one at a time, to their
// exercises. An exercise done today shows its set count. "New" / "Edit"
// under the rows are for whatever is open: that category's exercises, or
// the categories when none is. Replaced a second page per category.
// Redraws only what is under the search box, so a save coming back from the
// server doesn't take away what is being typed.
function renderLogCategoryStep() {
    const container = document.getElementById('log-category-list');
    const categories = getCategories();
    if (categories.length === 0) {
        // "Start empty" from the setup wizard (or every category deleted).
        container.innerHTML = `<p class="log-empty-hint">Make a category for each kind of workout, like Push or Legs, then add exercises to it.</p>`
            + `<div class="log-list-links"><button type="button" class="link-btn log-list-link" id="log-add-category-btn">New category</button></div>`;
        return;
    }
    if (logOpenCategory && !categories.includes(logOpenCategory)) logOpenCategory = null;
    if (!document.getElementById('log-list-body')) {
        container.innerHTML = `<div class="log-search-row">${EXERCISE_SEARCH_HTML()}<button type="button" class="link-btn session-finish-link log-finish hidden">Finish</button></div><div id="log-list-body"></div>`;
        wireExerciseSearch(container, renderLogListBody);
    }
    renderLogListBody();
    syncLogFinish();
    syncLogCategoryGridVisibility();
}

// Every sync redraws the lists. The button someone is on keeps the focus, or
// a keyboard or screen reader would start over at the top of the page.
function redrawKeepingFocus(container, html) {
    const nameOf = btn => JSON.stringify([btn.id, { ...btn.dataset }, btn.getAttribute('aria-label'), btn.closest('[data-plan-row]')?.dataset.planRow]);
    const focused = container.contains(document.activeElement) && document.activeElement.matches('button') ? nameOf(document.activeElement) : null;
    container.innerHTML = html;
    if (focused) [...container.querySelectorAll('button')].find(btn => nameOf(btn) === focused)?.focus({ preventScroll: true });
}

function renderLogListBody() {
    const body = document.getElementById('log-list-body');
    if (!body) return;
    const categories = getCategories();
    const exercises = [...getExercises()].sort(byFavoriteThenName);
    const query = document.querySelector('#log-category-list .picker-search').value;
    const setsDone = new Map();
    directWorkoutLogs(logForDate || todayStr()).forEach(l => setsDone.set(l.exerciseId, (setsDone.get(l.exerciseId) || 0) + 1));
    const exRow = (ex, showCat) => {
        const n = setsDone.get(ex.id);
        const count = !n ? '' : `<span class="log-list-count">${ex.category === getCardioCategory() ? 'Done' : `${n} set${n === 1 ? '' : 's'}`}</span>`;
        return `<div class="ex-star-row">${exerciseStarHtml(ex)}<button type="button" class="log-list-row" data-id="${ex.id}"><span class="log-list-name">${escapeHtml(ex.name)}${showCat ? `<span class="plan-category-label">${escapeHtml(ex.category)}</span>` : ''}</span>${count}${ICON_CHEVRON}</button></div>`;
    };
    const links = (add, edit) => `<div class="log-list-links"><button type="button" class="link-btn log-list-link" id="${add}">New</button>`
        + `<button type="button" class="link-btn log-list-link" id="${edit}">Edit</button></div>`;

    const hits = searchExercises(query, exercises, logOpenCategory);
    let html;
    if (hits) {
        html = `<div class="log-list">${hits.map(ex => exRow(ex, true)).join('')}</div>`;
        if (!hits.length) html += `<p class="no-data">No matches.</p>` + addSearchedHtml(query);
        else if (logOpenCategory) html += `<div class="log-list-links"><button type="button" class="link-btn log-list-link" id="log-add-exercise-btn">New in ${escapeHtml(logOpenCategory)}</button></div>`;
    } else {
        html = `<div class="log-list">` + categories.map(cat => {
            const open = cat === logOpenCategory;
            const row = `<button type="button" class="log-list-row log-cat-row" data-cat="${escapeHtml(cat)}" aria-expanded="${open}"><span class="log-list-name">${escapeHtml(cat)}</span>${ICON_CHEVRON}</button>`;
            if (!open) return row;
            return row + `<div class="log-cat-open">${exercises.filter(ex => ex.category === cat).map(ex => exRow(ex)).join('')}${links('log-add-exercise-btn', 'log-edit-exercises-btn')}</div>`;
        }).join('') + `</div>` + (logOpenCategory ? '' : links('log-add-category-btn', 'log-edit-categories-btn'));
    }
    redrawKeepingFocus(body, html + todaysWorkoutRowHtml());
}

let logListScroll = 0; // where the Log page was when an exercise was opened from it

function initLogList() {
    const main = document.querySelector('main');
    document.getElementById('log-category-list').addEventListener('click', e => {
        const btn = e.target.closest('button');
        if (!btn) return;
        if (btn.dataset.exStar) {
            toggleFavoriteExercise(btn.dataset.exStar);
            renderLogListBody();
            refocusStar(document.getElementById('log-list-body'), btn.dataset.exStar);
        } else if (btn.dataset.cat) {
            // The one that was open closes, so keep the tapped row under the finger.
            const cat = btn.dataset.cat;
            const top = btn.getBoundingClientRect().top;
            logOpenCategory = logOpenCategory === cat ? null : cat;
            renderLogListBody();
            const row = [...document.querySelectorAll('#log-list-body [data-cat]')].find(b => b.dataset.cat === cat);
            main.scrollTop += row.getBoundingClientRect().top - top;
            row.focus({ preventScroll: true });
        } else if (btn.dataset.id) {
            logListScroll = main.scrollTop;
            selectLogExercise(btn.dataset.id);
            main.scrollTop = 0;
        } else if (btn.classList.contains('add-searched')) {
            addSearchedExercise(document.querySelector('#log-category-list .picker-search').value, logOpenCategory, id => {
                logListScroll = main.scrollTop;
                selectLogExercise(id);
                main.scrollTop = 0;
            });
        } else if (btn.id === 'log-today-workout') {
            openDirectWorkoutSummary();
        } else if (btn.id === 'log-add-category-btn') {
            showInlineNewField(btn.parentElement, 'Category name', name => addCategoryFromPrompt(name));
        } else if (btn.id === 'log-edit-categories-btn') {
            // Rename / delete categories; the panel's own "Done" link closes it.
            document.getElementById('exercise-manager-panel').classList.remove('hidden');
            syncLogCategoryGridVisibility();
        } else if (btn.id === 'log-add-exercise-btn') {
            openAddExercisePage(logOpenCategory, { query: document.querySelector('#log-category-list .picker-search').value });
        } else if (btn.id === 'log-edit-exercises-btn') {
            openExerciseManager(logOpenCategory);
        }
    });
    document.getElementById('log-back-to-exercise').addEventListener('click', () => {
        document.getElementById('log-step-detail').classList.add('hidden');
        document.getElementById('log-step-category').classList.remove('hidden');
        renderLogCategoryStep();
        main.scrollTop = logListScroll;
    });
    document.getElementById('log-back-to-category').addEventListener('click', () => {
        document.getElementById('log-step-exercise').classList.add('hidden');
        document.getElementById('log-step-category').classList.remove('hidden');
        main.scrollTop = logListScroll;
    });
}

// Shown under the category list once anything has been logged today
// outside a planned workout; opens that workout's summary.
function todaysWorkoutRowHtml() {
    const logs = directWorkoutLogs();
    if (!logs.length) return '';
    const exCount = new Set(logs.map(l => l.exerciseId)).size;
    return `<div class="log-list log-today-list"><button type="button" class="log-list-row" id="log-today-workout">`
        + `<span>Today<span class="log-today-sub">${exCount} exercise${exCount === 1 ? '' : 's'}, ${logs.length} set${logs.length === 1 ? '' : 's'}</span></span>${ICON_CHEVRON}</button></div>`;
}

// "Edit" under an open category: rename, move or delete its exercises.
let managedCategory = null;
function openExerciseManager(category) {
    managedCategory = category;
    logListScroll = document.querySelector('main').scrollTop;
    document.getElementById('log-step-category').classList.add('hidden');
    document.getElementById('log-step-exercise').classList.remove('hidden');
    renderExerciseListManagerPanel(category);
    document.querySelector('main').scrollTop = 0;
}

function renderExerciseListManagerPanel(category) {
    document.getElementById('log-exercise-category-title').textContent = category;
    const panel = document.getElementById('exercise-list-manager-panel');
    const exercises = getExercises().filter(e => e.category === category).sort(byExerciseName);
    const otherCategories = getCategories().filter(c => c !== category);
    const rowsHtml = exercises.map(ex => `
        <div class="exercise-row">
            <span>${escapeHtml(ex.name)}</span>
            <span class="exercise-row-actions">
                <button class="icon-btn rename-ex-btn" data-id="${ex.id}" title="Rename" aria-label="Rename">${ICON_PENCIL}</button>
                <select class="move-ex-select" data-id="${ex.id}" aria-label="Move ${escapeHtml(ex.name)} to another category">
                    <option value="">Move to...</option>
                    ${otherCategories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
                </select>
                <button class="icon-btn danger-btn delete-ex-btn" data-id="${ex.id}" title="Delete" aria-label="Delete">${ICON_X}</button>
            </span>
        </div>`).join('') || '<p class="no-data">No exercises yet.</p>';

    panel.innerHTML = `<div class="button-group prog-pills gear-add-row"><button type="button" class="bg-option add-chip" id="add-exercise-btn">+ New Exercise</button></div>${rowsHtml}`;

    document.getElementById('add-exercise-btn').addEventListener('click', async () => {
        const name = await askName('New exercise', '', 'Add');
        if (name) addExercise(category, name);
    });
    panel.querySelectorAll('.rename-ex-btn').forEach(btn => {
        btn.addEventListener('click', () => renameExercise(btn.dataset.id));
    });
    panel.querySelectorAll('.delete-ex-btn').forEach(btn => {
        btn.addEventListener('click', () => deleteExercise(btn.dataset.id));
    });
    panel.querySelectorAll('.move-ex-select').forEach(select => {
        select.addEventListener('change', () => {
            if (select.value) moveExercise(select.dataset.id, select.value);
        });
    });
}

// The set log is showing as part of the planned workout, not opened straight
// from the Log page while a workout waits under Workouts / Programs.
function detailInSession() {
    return !!activeSession && !document.getElementById('log-session-view').classList.contains('hidden');
}

function populateDetailView(exerciseId, date = null) {
    logCurrentExerciseId = exerciseId;
    const exercise = getExercises().find(e => e.id === exerciseId);
    // In a planned workout the session's own exercise heading replaces the nav row.
    const inSession = detailInSession();
    document.getElementById('log-step-detail').classList.toggle('in-session', inSession);
    document.getElementById('log-detail-exercise-name').textContent = exercise ? exercise.name : '(exercise removed)';

    document.getElementById('log-reps-word').textContent = exerciseTimed(exerciseId) ? 'Seconds' : 'Reps';
    setRestTimerOwn(inSession ? (sessionToolsFor(exerciseId) || {}).rest : null);

    const isCardio = exercise && exercise.category === getCardioCategory();
    document.getElementById('session-next-up').classList.add('hidden');
    resetLogSetButton();
    document.getElementById('log-set-form').classList.toggle('hidden', isCardio);
    document.getElementById('log-cardio-form').classList.toggle('hidden', !isCardio);

    if (isCardio) {
        resetCardioForm(date);
        document.getElementById('cardio-date-row').classList.toggle('hidden', inSession);
        renderCardioHistory(exerciseId);
    } else {
        const dateForToday = inSession ? activeSession.date : (date || logForDate || todayStr());
        document.getElementById('log-date-row').classList.toggle('hidden', inSession);
        setDateValue('log-date', dateForToday);

        const mostRecentLog = mostRecentLoggedWeight(exerciseId);
        document.getElementById('log-weight').value = mostRecentLog ? mostRecentLog.weight : '';
        setLogRepsSuggestion(null);
        collapseLogComment();
        setLogFailed(false);
        setLogRpe(null);
        updateLogSetNumberUI(nextSetNumberForToday(exerciseId, dateForToday));
        fillLogFormForSet(exerciseId);
        logFormTouched = false;
        renderLogHistory(exerciseId);
    }

    syncSessionFinishRow();
    syncLogFinish();

    // No list/plot toggle until there's a set to show (renderHistoryControls
    // hides it too, but this runs after it).
    const hasLogs = getLogs().some(l => l.exerciseId === exerciseId);
    document.getElementById('log-history-controls').classList.toggle('hidden', isCardio || !hasLogs);
    if (isCardio) {
        document.getElementById('log-history-list').classList.remove('hidden');
        document.getElementById('log-history-chart').classList.add('hidden');
        // Left over from the last lifting exercise.
        document.getElementById('log-history-common-chips').classList.add('hidden');
        document.getElementById('log-history-metrics').classList.add('hidden');
    }
}

// date (optional): the day to log to, when opened from a past day in the Calendar.
function selectLogExercise(exerciseId, date = null) {
    document.getElementById('log-step-category').classList.add('hidden');
    document.getElementById('log-step-detail').classList.remove('hidden');
    document.getElementById('log-back-to-exercise').classList.remove('hidden');
    document.getElementById('log-session-view').classList.add('hidden');
    populateDetailView(exerciseId, date);
    const ex = getExercises().find(e => e.id === exerciseId);
    if (ex && ex.category !== getCardioCategory() && typeof tourMaybeSetLog === 'function') tourMaybeSetLog();
}

function nextSetNumberForToday(exerciseId, date) {
    const logs = getLogs().filter(l => l.exerciseId === exerciseId && l.date === date);
    const maxSet = logs.reduce((max, l) => Math.max(max, l.set || 0), 0);
    return maxSet + 1;
}

// Most recent by workout date (then set number), not by log id - a backdated
// entry gets a higher id than same-day entries logged earlier, which would
// otherwise make prefill pick a stale/wrong weight.
function mostRecentLoggedWeight(exerciseId) {
    const logs = getLogs()
        .filter(l => l.exerciseId === exerciseId && l.weight != null)
        .sort((a, b) => b.date.localeCompare(a.date) || (b.set || 0) - (a.set || 0));
    return logs[0] || null;
}

// ============ PERSONAL RECORDS ============
// A set counts as a PR if it beats the heaviest weight ever logged for that
// exercise, or matches a previously-used weight with more reps than were
// ever logged at that exact weight before - evaluated in (date, set)
// order against only earlier sets, so history reflects what was actually a
// PR at the time it was logged rather than being judged against later sets.
function computeExercisePRIds(exerciseId) {
    // Failed sets (l.failed) are logged and shown but never count as a PR,
    // and don't raise the bar that later sets are judged against.
    const sets = getLogs()
        .filter(l => l.exerciseId === exerciseId && l.weight != null && l.reps != null && countsTowardStats(l))
        .sort((a, b) => a.date.localeCompare(b.date) || (a.set || 0) - (b.set || 0));

    const prIds = new Set();
    let maxWeightSoFar = null;
    const maxRepsAtWeight = {};

    sets.forEach(s => {
        if (maxWeightSoFar !== null) {
            const isWeightPR = s.weight > maxWeightSoFar;
            const priorBestReps = maxRepsAtWeight[s.weight];
            const isRepPR = priorBestReps !== undefined && s.reps > priorBestReps;
            if (isWeightPR || isRepPR) prIds.add(s.id);
        }
        if (maxWeightSoFar === null || s.weight > maxWeightSoFar) maxWeightSoFar = s.weight;
        maxRepsAtWeight[s.weight] = Math.max(maxRepsAtWeight[s.weight] || 0, s.reps);
    });

    return prIds;
}

// Replays the Log Set button's radiating-lines burst (#pr-burst, styled in
// style.css) by removing then re-adding .active - forces a reflow in
// between so the CSS animation restarts even if triggered twice in a row.
// A quick "pop" on Log Set so you can tell the set saved, even with the
// keypad covering History: the button bounces and reads "Logged" with a
// check for a moment. The width is pinned so the row doesn't shift.
let logSetPopTimeout = null;
function popLogSetButton() {
    const btn = document.querySelector('#log-set-form .log-set-btn');
    if (!btn) return;
    if (!btn.dataset.label) btn.dataset.label = btn.innerHTML;
    clearTimeout(logSetPopTimeout);
    btn.style.minWidth = `${btn.getBoundingClientRect().width}px`;
    btn.innerHTML = `${LOG_SET_CHECK}Logged`;
    btn.classList.remove('popped');
    void btn.offsetWidth;
    btn.classList.add('popped');
    logSetPopTimeout = setTimeout(resetLogSetButton, 900);
}

function resetLogSetButton() {
    clearTimeout(logSetPopTimeout);
    const btn = document.querySelector('#log-set-form .log-set-btn');
    if (!btn || !btn.dataset.label) return;
    btn.innerHTML = btn.dataset.label;
    btn.classList.remove('popped');
    btn.style.minWidth = '';
}

const LOG_SET_CHECK = '<svg class="log-set-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5 12.5 10 17 19 7"/></svg>';

function triggerPRBurst() {
    const burst = document.getElementById('pr-burst');
    burst.classList.remove('active');
    void burst.offsetWidth;
    burst.classList.add('active');
    // Left on, it would play again each time the set log is shown.
    clearTimeout(prBurstTimeout);
    prBurstTimeout = setTimeout(() => burst.classList.remove('active'), 1500);
}
let prBurstTimeout = null;

// "% of 1RM" chips under the set-log weight field: 60/70/80/90/100% of the
// exercise's recent best estimated 1RM (same source as the Tools 1RM tab,
// recentBestOneRmSet()), rounded to 5 lb. Tap one to fill the weight field.
// Hidden for exercises with no weighted sets.
function renderLogPercentRow(exerciseId) {
    const row = document.getElementById('log-percent-row');
    const best = exerciseId ? recentBestOneRmSet(exerciseId) : null;
    const oneRm = best ? setOneRepMax(best) : null;
    if (!oneRm) { row.classList.add('hidden'); row.innerHTML = ''; return; }
    const typed = parseFloat(document.getElementById('log-weight').value);
    // Same percents as the Tools 1RM table (ONERM_PERCENTS), lightest first
    // so they run the same way as the RPE row (1 to 5).
    // Row label on the left ("% of Max", lined up with "Attributes" below),
    // then ".6 - 180lb", ".7 - 210lb" ... pills.
    row.innerHTML = `<span class="log-row-label">% of Max</span><div class="log-percent-items">` +
        PERCENT_CHIPS.map(p => {
            const w = Math.round(oneRm * p / 100 / 5) * 5;
            return `<button type="button" class="log-percent-chip${typed === w ? ' selected' : ''}" data-weight="${w}" data-pct="${p}"><span class="log-percent-pct">${p === 100 ? '1' : '.' + p / 10}<span class="log-percent-sep"> - </span></span>${w}<span class="log-percent-unit">lb</span></button>`;
        }).join('') + `</div>`;
    row.classList.remove('hidden');
    if (window.syncLogChipWidths) window.syncLogChipWidths();
}

// typing: a digit was typed in the weight box. That changes the list and the
// chart only through the weight chips, so they stay as they are otherwise.
let historyShown = '';
function renderLogHistory(exerciseId, typing = false) {
    if (historyExerciseId !== exerciseId) {
        historyExerciseId = exerciseId;
        editingLogId = null;
        historyOpenDate = null;
        historyWeightSel = [];
    }
    const usesWeight = exerciseUsesWeight(exerciseId);
    const metrics = usesWeight ? HISTORY_METRICS : BODYWEIGHT_HISTORY_METRICS;
    const weightOptions = usesWeight ? historyWeightOptions(exerciseId) : [];
    const commonOptions = usesWeight ? historyCommonWeightOptions(exerciseId, weightOptions) : [];
    // Drop any selected weight whose chip is no longer shown (the chips
    // follow the weight field, so they can change under the selection).
    const shownWeights = new Set([...weightOptions, ...commonOptions].map(o => o.weight));
    historyWeightSel = historyWeightSel.filter(w => shownWeights.has(w));
    const weightFilter = historyWeightSel.length ? historyWeightSel : null;
    // Heaviest is a flat line at one fixed weight, so Est. 1RM takes over.
    if (!metrics[historyMetric] || (isSingleWeightFilter(weightFilter) && historyMetric === 'heaviest')) {
        historyMetric = usesWeight ? 'e1rm' : 'reps';
    }

    renderHistoryControls(exerciseId, usesWeight, metrics, weightFilter, weightOptions, commonOptions);
    const shown = `${historyWeightSel}|${historyMetric}`;
    if (!typing || shown !== historyShown) {
        renderHistorySetList(exerciseId, weightFilter);
        renderHistoryChart(exerciseId, metrics, weightFilter);
    }
    historyShown = shown;
    renderLogPercentRow(exerciseId); // measures the page, so after the list

    const isPlot = historyView === 'plot';
    document.getElementById('log-history-list').classList.toggle('hidden', isPlot);
    document.getElementById('log-history-chart').classList.toggle('hidden', !isPlot);
    const metricChips = document.getElementById('log-history-metrics');
    metricChips.classList.toggle('hidden', !isPlot || metricChips.children.length < 2);
    // The range only applies to the plot, so its chip shows in plot view only.
    document.getElementById('log-history-range').classList.toggle('hidden', !isPlot);
    syncChartRangeChip('exercise', 'log-history-range');
}

// Three weight-filter chips: the weight typed in the log form, plus the
// nearest logged weight below and above it. "Nearest" prefers weights with
// at least 2 sets logged (a lone set is a thin basis for comparison) and
// falls back to any logged weight. Returns [{ weight, count }] low to high.
function historyWeightOptions(exerciseId) {
    const typed = parseFloat(document.getElementById('log-weight').value);
    if (!(typed > 0)) return [];
    const counts = {};
    getLogs().forEach(l => {
        if (l.exerciseId === exerciseId && l.weight != null) counts[l.weight] = (counts[l.weight] || 0) + 1;
    });
    const weights = Object.keys(counts).map(Number);
    const nearest = (pick, cmp) => {
        const pool = weights.filter(cmp);
        const solid = pool.filter(w => counts[w] >= 2);
        const from = solid.length ? solid : pool;
        return from.length ? pick(...from) : null;
    };
    const below = nearest(Math.max, w => w < typed);
    const above = nearest(Math.min, w => w > typed);
    return [below, typed, above].filter(w => w != null).map(w => ({ weight: w, count: counts[w] || 0 }));
}

// The exercise's most-logged weights (by set count), shown as a second chip
// row under the typed-weight chips so the usual working weights are one tap
// away even when the weight field holds something else. Skips weights the
// first row already shows. Up to 3, returned low to high.
function historyCommonWeightOptions(exerciseId, shownOptions) {
    const counts = {};
    getLogs().forEach(l => {
        if (l.exerciseId === exerciseId && l.weight != null && l.weight !== '') counts[l.weight] = (counts[l.weight] || 0) + 1;
    });
    const shown = new Set(shownOptions.map(o => o.weight));
    return Object.keys(counts).map(Number)
        .filter(w => !shown.has(w))
        .sort((a, b) => counts[b] - counts[a] || b - a)
        .slice(0, 3)
        .sort((a, b) => a - b)
        .map(w => ({ weight: w, count: counts[w] }));
}

function weightChipHtml(o, weightFilter) {
    const selected = weightFilter != null && weightFilter.includes(o.weight);
    return `<button type="button" class="bg-option weight-chip${selected ? ' selected' : ''}" data-weight="${o.weight}" aria-label="${o.weight} lb, ${plural(o.count, 'set')}" aria-pressed="${selected}">${o.weight}<span class="weight-chip-count">${o.count}</span></button>`;
}

function renderHistoryControls(exerciseId, usesWeight, metrics, weightFilter, weightOptions, commonOptions = []) {
    const logs = getLogs().filter(l => l.exerciseId === exerciseId);
    const controls = document.getElementById('log-history-controls');
    controls.classList.toggle('hidden', logs.length === 0);

    document.querySelectorAll('#log-history-toggle .bg-option').forEach(b =>
        b.classList.toggle('selected', b.dataset.view === historyView));

    // One "Weights" row: the weights around whatever is typed in the weight
    // field (so it updates live as you change it) plus the most-logged
    // weights, merged, de-duplicated and sorted light to heavy. Used to be
    // two rows ("Similar weights" / "Most logged"). Tap to filter, again to
    // clear; several can be on at once.
    document.getElementById('log-history-weight-chips').classList.add('hidden');
    const merged = [...weightOptions, ...commonOptions.filter(c => !weightOptions.some(o => o.weight === c.weight))]
        .sort((a, b) => a.weight - b.weight);
    const row = document.getElementById('log-history-common-chips');
    row.classList.toggle('hidden', logs.length === 0 || merged.length === 0);
    row.innerHTML = merged.map(o => weightChipHtml(o, weightFilter)).join('');

    const metricKeys = Object.keys(metrics).filter(k => !(k === 'heaviest' && isSingleWeightFilter(weightFilter)));
    document.getElementById('log-history-metrics').innerHTML = metricKeys.map(k =>
        `<button type="button" class="bg-option${k === historyMetric ? ' selected' : ''}" data-metric="${k}">${metrics[k].label}</button>`).join('');
}

function historySetRowHtml(l, prIds) {
    if (l.id === editingLogId) {
        // Same pieces as the log form: weight/reps fields, then RPE +
        // Failed as toggle chips (plus the old Warmup / Working / Max tag if
        // the set has one, kept unless it's tapped off or an RPE is picked), the note, and Delete / Cancel / Save.
        const rpeNow = setRpe(l);
        const oldEffort = rpeNow ? null : setEffort(l);
        return `<div class="history-set history-set-editing" data-id="${l.id}">
            <div class="history-edit-fields">
                <label>Weight (lb)<input type="number" class="history-edit-input" data-field="weight" step="0.5" inputmode="decimal" value="${l.weight ?? ''}"></label>
                <label>Reps<input type="number" class="history-edit-input" data-field="reps" step="1" inputmode="numeric" value="${l.reps ?? ''}"></label>
            </div>
            <div class="history-edit-chips">
                <span class="history-edit-rpe-label">RPE</span>
                ${RPE_OPTIONS.map(n => `<button type="button" class="history-edit-chip${rpeNow === n ? ' selected' : ''}" data-rpe="${n}" aria-label="RPE ${n}">${n}</button>`).join('')}
                <button type="button" class="history-edit-chip history-edit-failed-chip${l.failed ? ' selected' : ''}" data-failed="1">Failed</button>
                ${oldEffort ? `<span class="history-edit-old-effort">Old tag <button type="button" class="history-edit-chip selected" data-effort="${oldEffort}">${EFFORT_LABELS[oldEffort]}</button></span>` : ''}
            </div>
            <input type="text" class="history-edit-note" data-field="comment" placeholder="Note (optional)" value="${escapeHtml(l.comment || '')}">
            <div class="history-edit-actions">
                <button type="button" class="link-btn history-edit-delete" data-id="${l.id}">Delete set</button>
                <span class="history-edit-actions-right">
                    <button type="button" class="link-btn history-edit-cancel">Cancel</button>
                    <button type="button" class="primary-btn history-edit-save">Save</button>
                </span>
            </div>
        </div>`;
    }
    const parts = [];
    if (l.weight !== null && l.weight !== undefined && l.weight !== '') parts.push(`${l.weight} lb`);
    if (l.reps !== null && l.reps !== undefined && l.reps !== '') parts.push(`${l.reps} ${repsWord(l.exerciseId)}`);
    const main = parts.length ? parts.join(' × ') : '';
    const comment = l.comment ? ` <span class="card-sub">${escapeHtml(l.comment)}</span>` : '';
    const prBadge = prIds.has(l.id) ? `<span class="pr-badge" title="Personal record">${ICON_TROPHY}</span>` : '';
    const failedBadge = l.failed ? '<span class="failed-badge">Failed</span>' : '';
    const effortBadge = effortBadgeHtml(l);
    return `<div class="history-set${l.failed || isWarmupSet(l) ? ' failed-set' : ''}">
        <span>Set ${l.set || '-'}: ${main}${effortBadge}${failedBadge}${prBadge}${comment}</span>
        <span class="history-set-actions">
            <button class="icon-btn history-edit-btn" data-id="${l.id}" title="Edit" aria-label="Edit set ${l.set || ''}">${ICON_PENCIL}</button>
            <button class="icon-btn danger-btn history-delete-btn" data-id="${l.id}" title="Delete" aria-label="Delete set ${l.set || ''}">${ICON_X}</button>
        </span>
    </div>`;
}

// The day being logged (today, or a workout's own day past midnight) always
// shows its sets one per row, ready to fix.
const liveHistoryDate = () => (detailInSession() ? activeSession.date : todayStr());

function renderHistorySetList(exerciseId, weightFilter = historyWeightSel.length ? historyWeightSel : null) {
    const container = document.getElementById('log-history-list');
    const all = getLogs().filter(l => l.exerciseId === exerciseId);
    if (all.length === 0) {
        container.innerHTML = '<p class="no-data">Your sets show up here. After a few, the chart and % of Max fill in.</p>';
        return;
    }
    const logs = all
        .filter(l => matchesWeightFilter(l, weightFilter))
        .sort((a, b) => (b.date).localeCompare(a.date) || (b.set || 0) - (a.set || 0));

    const prIds = computeExercisePRIds(exerciseId);
    const byDate = {};
    logs.forEach(l => (byDate[l.date] = byDate[l.date] || []).push(l));

    let html = '';
    Object.keys(byDate).sort().reverse().forEach(date => {
        const sets = byDate[date].slice().sort((a, b) => (a.set || 0) - (b.set || 0));
        const live = date === liveHistoryDate();
        const open = live || date === historyOpenDate;
        html += `<div class="history-day${open ? ' open' : ''}">` + (live
            ? `<div class="history-day-head"><span class="history-day-date">${historyColumnDate(date)}</span></div>`
            : `<button type="button" class="history-day-head" data-date="${date}" aria-expanded="${open}">
                <span class="history-day-date">${historyColumnDate(date)}</span>
                <span class="history-day-sub"${open ? '' : ' role="img" aria-label="Edit"'}>${open ? 'Done' : ICON_PENCIL}</span>
            </button>`) + '<div class="history-day-sets">';
        if (open) {
            // Newest set first, each with its pencil and x.
            sets.slice().reverse().forEach(l => { html += historySetRowHtml(l, prIds); });
            // The whole day at once - not while a weight filter hides some of it.
            const dayTotal = all.filter(l => l.date === date).length;
            if (!live && dayTotal > 1 && dayTotal === sets.length) {
                html += `<button type="button" class="link-btn history-day-delete" data-date="${date}">Delete all ${dayTotal} sets</button>`;
            }
        } else {
            html += historyWeightRowsHtml(sets, prIds);
        }
        html += `</div></div>`;
    });
    container.innerHTML = html;
}

// "Thu, Dec 17" (plus the year when it isn't this year). The formatters are
// made once: one per date took most of the time a long chart needed to draw.
const HISTORY_DATE = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const HISTORY_DATE_YEAR = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
function formatHistoryDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return (y === new Date().getFullYear() ? HISTORY_DATE : HISTORY_DATE_YEAR).format(new Date(y, m - 1, d));
}

// The history list's date column: "08/04/26". Always two
// digits, so the left edge and the slashes line up down the list.
function historyColumnDate(iso) {
    const [y, m, d] = iso.split('-');
    return `${m}/${d}/${y.slice(-2)}`;
}

// A day's sets as one row per weight, in set order: back-to-back sets at
// the same weight (and same warmup / failed state) share a row -
// "205 × 5, 5". Warmups and failed sets get their tag, PRs a trophy after
// the rep count, notes follow in small text. Tap the day to edit or delete sets.
function historyWeightRowsHtml(sets, prIds) {
    const rows = [];
    sets.forEach(l => {
        // '' or the warmup tag (an old "Warmup" and a new "RPE 1" don't share a row).
        const warm = isWarmupSet(l) ? effortBadgeHtml(l) : '';
        const last = rows[rows.length - 1];
        if (last && last.weight === (l.weight ?? null) && last.warm === warm && last.failed === !!l.failed) last.sets.push(l);
        else rows.push({ weight: l.weight ?? null, warm, failed: !!l.failed, sets: [l] });
    });
    const timed = sets.length > 0 && exerciseTimed(sets[0].exerciseId);
    return rows.map(r => {
        const reps = r.sets.map(l => `${l.reps ?? '?'}${prIds.has(l.id) ? `<span class="pr-badge" title="Personal record">${ICON_TROPHY}</span>` : ''}`).join(', ');
        const weight = r.weight != null && r.weight !== '' ? `<span class="history-w">${formatLb(Number(r.weight))}</span><span>× ${reps}${timed ? ' sec' : ''}</span>` : `<span>${reps} ${timed ? 'sec' : 'reps'}</span>`;
        const tag = r.warm ? r.warm : r.failed ? '<span class="failed-badge">Failed</span>' : '';
        const notes = r.sets.filter(l => l.comment).map(l => `<span class="card-sub">${escapeHtml(l.comment)}</span>`).join(' ');
        return `<div class="history-wrow">${weight}${tag}${notes}</div>`;
    }).join('');
}

// Every non-failed set grouped by day (failed sets stay off every plot), for the "All sets"
// plots - the line charts keep one value per day, these show the whole
// workout. Returns [{ date, sets }] oldest first, sets in set order.
function computeExerciseDaySets(exerciseId, weightFilter = null) {
    const byDate = {};
    getLogs()
        .filter(l => l.exerciseId === exerciseId && !l.failed && l.weight != null && l.reps != null && matchesWeightFilter(l, weightFilter))
        .forEach(l => (byDate[l.date] = byDate[l.date] || []).push(l));
    return Object.keys(byDate).sort().map(date => ({
        date,
        sets: byDate[date].sort((a, b) => (a.set || 0) - (b.set || 0)),
    }));
}

function daySetsLabel(day) {
    return `${formatHistoryDate(day.date)}: ` + day.sets.map(l => `${l.weight} \u00d7 ${l.reps}`).join(', ');
}

// "All sets" plot: same size, padding, calendar-date x spacing and grid as
// buildTrendChartHTML(), but a dot per set (y = weight, area grows with
// reps) instead of one value per day. A lightest-to-
// heaviest range bar per day was tried and dropped as harder to read
// reps from. Each day gets a tall
// invisible .trend-point column so tapping anywhere near it shows the
// day's sets via the existing wireTrendChart() tooltip.
// Rep bands for the All sets plot: 1 / 2-4 / 5-10 / 11+. Each band is its
// own hue - berry, gold, navy, teal - so they tell apart at a glance; every
// dot is the same size. Size-by-reps was too subtle, three shades of navy
// read as one color, and a 3-band version and shapes per band were
// previewed and not picked.
const REP_BANDS = ['1', '2-4', '5-10', '11+'];
const REP_BAND_COLORS = ['var(--berry)', 'var(--rep-gold)', 'var(--accent)', 'var(--rep-teal)'];
function repBand(reps) {
    return reps <= 1 ? 0 : reps <= 4 ? 1 : reps <= 10 ? 2 : 3;
}

// Mini plot of one day's sets for the tap-a-day panel under the exercise
// charts: x = set order, y = weight, dot color = rep band, rep count above
// each dot - a plain scatter, no connecting line.
function buildDaySetsMiniPlot(sets, weightFilter = null) {
    const width = 320, height = 112;
    const pad = { top: 18, right: 14, bottom: 18, left: 34 };
    const innerW = width - pad.left - pad.right, innerH = height - pad.top - pad.bottom;
    const ws = sets.map(l => l.weight);
    const minW = Math.min(...ws), maxW = Math.max(...ws);
    const xFor = i => pad.left + (sets.length === 1 ? innerW / 2 : (i / (sets.length - 1)) * innerW);
    const yFor = w => maxW === minW ? pad.top + innerH / 2 : pad.top + innerH - ((w - minW) / (maxW - minW)) * innerH;
    let svg = '';
    [...new Set([maxW, minW])].forEach(w => {
        const y = yFor(w).toFixed(1);
        svg += `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="var(--border)" stroke-width="1"/>`;
        svg += `<text x="${pad.left - 6}" y="${(+y + 3.5).toFixed(1)}" font-size="10" fill="var(--muted)" text-anchor="end">${formatLb(w)}</text>`;
    });
    sets.forEach((l, i) => {
        const x = xFor(i).toFixed(1), y = yFor(l.weight).toFixed(1);
        // Sets outside the weight filter still show (the day in full), faded.
        const dim = !matchesWeightFilter(l, weightFilter);
        svg += `<g${dim ? ' opacity="0.35"' : ''}><circle cx="${x}" cy="${y}" r="5" fill="${REP_BAND_COLORS[repBand(l.reps)]}" stroke="#fff" stroke-width="1.2"/>`;
        svg += `<text x="${x}" y="${(+y - 9).toFixed(1)}" font-size="10" fill="var(--text)" text-anchor="middle">x${l.reps}</text></g>`;
        svg += `<text x="${x}" y="${height - 4}" font-size="9" fill="var(--muted)" text-anchor="middle">${i + 1}</text>`;
    });
    // Tap a set for "295 × 3, RPE 4". The tap areas split the plot into one column per
    // set, and the tag sits under the dot, or over its rep count when the dot
    // is too low for that.
    const colW = sets.length === 1 ? innerW : innerW / (sets.length - 1);
    let hits = '';
    sets.forEach((l, i) => {
        const x = xFor(i), y = yFor(l.weight);
        const rpe = setRpe(l), effort = setEffort(l);
        const text = setDotText(l) + (rpe ? `, RPE ${rpe}` : effort ? `, ${EFFORT_LABELS[effort]}` : '');
        const w = text.length * 6 + 14, h = 17;
        const left = Math.max(2, Math.min(width - w - 2, x - w / 2));
        const top = y + 9 + h <= height - pad.bottom + 4 ? y + 9 : y - 21 - h;
        svg += `<g class="mini-set-tag" data-set-i="${i}"><rect x="${left.toFixed(1)}" y="${top.toFixed(1)}" width="${w}" height="${h}" rx="${h / 2}"/>`
            + `<text x="${(left + w / 2).toFixed(1)}" y="${(top + 12.2).toFixed(1)}" text-anchor="middle">${text}</text></g>`;
        const from = Math.max(0, x - colW / 2), to = Math.min(width, x + colW / 2);
        hits += `<rect class="mini-set-hit" data-set-i="${i}" x="${from.toFixed(1)}" y="0" width="${(to - from).toFixed(1)}" height="${height}" fill="transparent"/>`;
    });
    svg += hits;
    return `<svg class="day-mini-plot" viewBox="0 0 ${width} ${height}">${svg}</svg>`;
}

// One set's tag at a time; tapping the same set again hides it.
function toggleMiniSetTag(hit) {
    hit.closest('svg').querySelectorAll('.mini-set-tag').forEach(tag =>
        tag.classList.toggle('visible', tag.dataset.setI === hit.dataset.setI && !tag.classList.contains('visible')));
}

// Panel body for a tapped day on an exercise chart: date, an optional
// summary line (e.g. the day's est. 1RM), then the mini plot.
// `day` is the unfiltered day; sets outside weightFilter are drawn faded.
function daySetsPanelHtml(day, summary = '', weightFilter = null) {
    return `<div class="tooltip-date-label">${escapeHtml(formatHistoryDate(day.date))}${summary ? ` <span class="tooltip-summary">${escapeHtml(summary)}</span>` : ''}</div>
        ${buildDaySetsMiniPlot(day.sets, weightFilter)}`;
}

// Legend under the All sets plot: one colored dot per rep band.
function allSetsLegendHtml() {
    return `<div class="all-sets-legend"><span class="all-sets-legend-title">Reps</span>${REP_BANDS.map((lbl, b) =>
        `<span class="all-sets-legend-item"><svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="4.5" fill="${REP_BAND_COLORS[b]}"/></svg>${lbl}</span>`).join('')}</div>`;
}

function buildAllSetsChartHTML(days) {
    const width = 360, height = 250;
    const padding = { top: 14, right: 20, bottom: 24, left: 34 };
    const innerW = width - padding.left - padding.right;
    const innerH = height - padding.top - padding.bottom;

    const weights = days.flatMap(d => d.sets.map(l => l.weight));
    const minW = Math.min(...weights), maxW = Math.max(...weights);
    const range = maxW - minW || 10;
    const scaleMin = minW - range * 0.08, scaleMax = maxW + range * 0.08;

    const dayNum = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
    const nums = days.map(d => dayNum(d.date));
    const first = nums[0], span = nums[nums.length - 1] - first;
    const xFor = i => padding.left + (span === 0 ? innerW / 2 : ((nums[i] - first) / span) * innerW);
    const yFor = w => padding.top + innerH - ((w - scaleMin) / (scaleMax - scaleMin)) * innerH;
    // Spacing between neighbouring days, so marks shrink when days crowd.
    const gap = days.length > 1 ? innerW / Math.max(days.length - 1, 1) : innerW;

    let grid = '';
    [maxW, (minW + maxW) / 2, minW].forEach(v => {
        const y = yFor(v);
        grid += `<line x1="${padding.left}" y1="${y.toFixed(1)}" x2="${width - padding.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1"/>`;
        grid += `<text x="${padding.left - 6}" y="${(y + 3).toFixed(1)}" font-size="11" fill="var(--muted)" text-anchor="end">${Math.round(v)}</text>`;
    });
    const labelIdxs = [...new Set([0, Math.round((days.length - 1) / 2), days.length - 1])];
    let xLabels = '';
    labelIdxs.forEach(i => {
        const [, m, d] = days[i].date.split('-');
        xLabels += `<text x="${xFor(i).toFixed(1)}" y="${height - 6}" font-size="11" fill="var(--muted)" text-anchor="middle">${m}/${d}</text>`;
    });

    // Alternate days get a faint shaded column so each day's cluster of
    // dots reads as one group. Every column is the same width, centered on
    // its day (as wide as the closest pair of days allows, capped), so
    // uneven gaps between days - e.g. after a weight filter - don't make
    // some columns huge and others slivers.
    let minDx = Infinity;
    for (let i = 1; i < days.length; i++) minDx = Math.min(minDx, xFor(i) - xFor(i - 1));
    const bandW = Math.max(4, Math.min(22, minDx === Infinity ? 22 : minDx));
    let bands = '';
    days.forEach((day, i) => {
        if (i % 2 === 1) return;
        const left = Math.max(padding.left, xFor(i) - bandW / 2);
        const right = Math.min(width - padding.right, xFor(i) + bandW / 2);
        bands += `<rect x="${left.toFixed(1)}" y="${padding.top}" width="${Math.max(0, right - left).toFixed(1)}" height="${innerH}" fill="var(--track)" fill-opacity="0.7"/>`;
    });

    let marks = '', hits = '';
    days.forEach((day, i) => {
        const x = xFor(i);
        const rMax = Math.max(3, Math.min(9, gap * 0.45));
        // Sets at the same weight on the same day fan out sideways
        // instead of hiding behind each other.
        const seen = {};
        day.sets.forEach(l => {
            const k = seen[l.weight] = (seen[l.weight] || 0) + 1;
            // 0, +o, -o, +2o, -2o, ...
            const dx = (k % 2 === 0 ? 1 : -1) * Math.floor(k / 2) * Math.min(4, rMax * 0.6);
            const cx = (x + dx).toFixed(1), cy = yFor(l.weight).toFixed(1);
            const b = repBand(l.reps);
            const r = Math.max(2.5, Math.min(4.5, rMax * 0.55));
            marks += `<circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="${REP_BAND_COLORS[b]}" stroke="var(--bg)" stroke-width="0.8" data-rep-date="${escapeHtml(day.date)}" data-rep-label="${escapeHtml(setDotText(l))}"/>`;
        });
        const hitW = Math.max(8, Math.min(30, gap));
        const yTop = yFor(Math.max(...day.sets.map(l => l.weight)));
        hits += `<rect class="trend-point all-sets-hit" x="${(x - hitW / 2).toFixed(1)}" y="${padding.top}" width="${hitW.toFixed(1)}" height="${innerH}" fill="transparent" data-x-pct="${(x / width * 100).toFixed(2)}" data-y-pct="${(yTop / height * 100).toFixed(2)}" data-label="${escapeHtml(daySetsLabel(day))}" data-date="${escapeHtml(day.date)}"></rect>`;
    });

    return `
        <div class="trend-chart-wrap">
            <svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
                ${bands}${grid}${marks}${hits}${xLabels}
            </svg>
            <div class="trend-tooltip"></div>
        </div>${allSetsLegendHtml()}`;
}

function renderAllSetsChart(chartEl, exerciseId, metrics, weightFilter) {
    const days = filterToChartRange(computeExerciseDaySets(exerciseId, weightFilter), chartRanges.exercise);
    const caption = ''; // no caption: the selected Plot chip already says what's charted
    if (days.length === 0) {
        chartEl.innerHTML = caption + '<p class="no-data">Nothing to plot yet.</p>';
        return;
    }
    chartEl.innerHTML = caption + buildAllSetsChartHTML(days);
    // Panel shows the whole day (every weight), with filtered-out sets faded.
    const byDate = Object.fromEntries(computeExerciseDaySets(exerciseId).map(d => [d.date, d]));
    wireTrendChart(chartEl, {
        tooltipHtml: date => daySetsPanelHtml(byDate[date], '', weightFilter),
        sideLabels: true,
    });
}

function renderHistoryChart(exerciseId, metrics, weightFilter = null) {
    const chartEl = document.getElementById('log-history-chart');
    if (historyView !== 'plot') { chartEl.innerHTML = ''; return; }
    if (historyMetric === 'sets') {
        renderAllSetsChart(chartEl, exerciseId, metrics, weightFilter);
        return;
    }
    const points = filterToChartRange(computeExerciseTrendPoints(exerciseId, historyMetric, weightFilter), chartRanges.exercise);
    const caption = ''; // no caption: the selected Plot chip already says what's charted
    if (points.length === 0) {
        const inAll = chartRanges.exercise !== 'all' && computeExerciseTrendPoints(exerciseId, historyMetric, weightFilter).length;
        chartEl.innerHTML = caption + `<p class="no-data">${inAll ? `Nothing in the last ${chartRanges.exercise === '3m' ? '3 months' : 'year'}.` : 'Nothing to plot yet.'}</p>`;
        return;
    }
    // Every line chart gets a trend line spread over the weeks around each day
    // (about once-a-week lifts, so 7 days would just retrace the dots); Heaviest keeps its
    // rep-band dot colors under it. All sets is a scatter, no trend.
    const chartHtml = buildTrendChartHTML(points, { trendSpread: LIFT_TREND_SPREAD, quietTrend: historyMetric !== 'e1rm' });
    chartEl.innerHTML = caption + chartChangeHtml(points, historyMetric === 'reps' ? 'reps' : 'lb') + chartHtml;
    const byDate = Object.fromEntries(computeExerciseDaySets(exerciseId).map(d => [d.date, d]));
    wireTrendChart(chartEl, {
        // Summary = the point's own label minus its "Dec 9: " date prefix.
        tooltipHtml: (date, label) => byDate[date]
            ? daySetsPanelHtml(byDate[date], (label || '').replace(/^[^:]*:\s*/, ''), weightFilter)
            : escapeHtml(label || ''),
    });
}

function saveHistoryEdit(row) {
    const id = parseInt(row.dataset.id, 10);
    const field = f => row.querySelector(`[data-field="${f}"]`);
    const weightVal = field('weight').value;
    const repsVal = field('reps').value;
    if (repsVal === '') {
        showToast('Enter your reps.');
        field('reps').focus();
        return;
    }
    const logs = getLogs();
    const entry = logs.find(l => l.id === id);
    if (!entry) return;
    entry.weight = weightVal !== '' ? parseFloat(weightVal) : null;
    entry.reps = parseFloat(repsVal);
    entry.comment = field('comment').value.trim() || null;
    if (row.querySelector('.history-edit-failed-chip.selected')) entry.failed = true;
    else delete entry.failed;
    const effortChip = row.querySelector('.history-edit-chip.selected[data-effort]');
    if (effortChip) entry.effort = effortChip.dataset.effort;
    else delete entry.effort;
    const rpeChip = row.querySelector('.history-edit-chip.selected[data-rpe]');
    if (rpeChip) entry.rpe = parseInt(rpeChip.dataset.rpe, 10);
    else delete entry.rpe;
    saveLogs(logs);
    editingLogId = null;
    renderLogHistory(logCurrentExerciseId);
}

// Delegated once - the list/controls are re-rendered on every change.
function initLogHistoryControls() {
    document.getElementById('log-history-range').addEventListener('click', () => {
        cycleChartRange('exercise');
        renderLogHistory(logCurrentExerciseId);
    });
    ['bodyweight-range', 'nutrition-range'].forEach(id => document.getElementById(id).addEventListener('click', () => {
        cycleChartRange('body');
        renderBodyCharts();
    }));
    document.querySelectorAll('#log-history-toggle .bg-option').forEach(btn => {
        btn.addEventListener('click', () => {
            historyView = btn.dataset.view;
            renderLogHistory(logCurrentExerciseId);
        });
    });
    ['log-history-weight-chips', 'log-history-common-chips'].forEach(id =>
        document.getElementById(id).addEventListener('click', e => {
            const btn = e.target.closest('[data-weight]');
            if (!btn) return;
            const w = parseFloat(btn.dataset.weight);
            historyWeightSel = historyWeightSel.includes(w) ? historyWeightSel.filter(x => x !== w) : [...historyWeightSel, w];
            renderLogHistory(logCurrentExerciseId);
        }));
    document.getElementById('log-percent-row').addEventListener('click', e => {
        const btn = e.target.closest('[data-weight]');
        if (!btn) return;
        const input = document.getElementById('log-weight');
        if (btn.classList.contains('selected')) {
            // Tapped again: uncheck - clear the weight and suggested reps it filled.
            input.value = '';
            setLogRepsSuggestion(null);
        } else {
            input.value = btn.dataset.weight;
            // Reps suggestion: what you should get at that % (1 at 100%), in grey.
            setLogRepsSuggestion(presetRepsForPercent(parseInt(btn.dataset.pct, 10)));
        }
        input.dispatchEvent(new Event('input'));
    });
    // Keep the weight chips in step with the weight being typed.
    document.getElementById('log-weight').addEventListener('input', () => {
        if (logCurrentExerciseId && !document.getElementById('log-history-controls').classList.contains('hidden')) {
            renderLogHistory(logCurrentExerciseId, true);
        }
    });
    document.getElementById('log-history-metrics').addEventListener('click', e => {
        const btn = e.target.closest('[data-metric]');
        if (!btn) return;
        historyMetric = btn.dataset.metric;
        renderLogHistory(logCurrentExerciseId);
    });
    const list = document.getElementById('log-history-list');
    list.addEventListener('click', e => {
        // Cardio history wires its own delete buttons.
        const exercise = getExercises().find(x => x.id === logCurrentExerciseId);
        if (exercise && exercise.category === getCardioCategory()) return;
        const del = e.target.closest('.history-edit-delete, .history-delete-btn');
        if (del) { deleteLogEntries([parseInt(del.dataset.id, 10)], 'Set deleted'); return; }
        const delDay = e.target.closest('.history-day-delete');
        if (delDay) {
            const ids = getLogs().filter(l => l.exerciseId === logCurrentExerciseId && l.date === delDay.dataset.date).map(l => l.id);
            deleteLogEntries(ids, `${ids.length} sets deleted`);
            return;
        }
        const chip = e.target.closest('.history-edit-chip');
        if (chip) {
            // RPE chips (and an old effort tag): one at a time, tap again to
            // uncheck. Failed: on/off.
            if (chip.dataset.rpe || chip.dataset.effort) {
                const on = !chip.classList.contains('selected');
                const chips = chip.closest('.history-edit-chips');
                chips.querySelectorAll('[data-rpe], [data-effort]').forEach(c => c.classList.remove('selected'));
                chip.classList.toggle('selected', on);
            } else chip.classList.toggle('selected');
            return;
        }
        // The date line opens and closes a day; a closed day's sets open it too.
        const day = e.target.closest('.history-day-head[data-date]') || e.target.closest('.history-day:not(.open)')?.querySelector('.history-day-head');
        if (day) {
            historyOpenDate = historyOpenDate === day.dataset.date ? null : day.dataset.date;
            editingLogId = null;
            renderHistorySetList(logCurrentExerciseId);
            return;
        }
        const edit = e.target.closest('.history-edit-btn');
        if (edit) { editingLogId = parseInt(edit.dataset.id, 10); renderHistorySetList(logCurrentExerciseId); return; }
        const row = e.target.closest('.history-set-editing');
        if (!row) return;
        if (e.target.closest('.history-edit-cancel')) { editingLogId = null; renderHistorySetList(logCurrentExerciseId); }
        else if (e.target.closest('.history-edit-save')) saveHistoryEdit(row);
    });
    list.addEventListener('focusin', e => { if (e.target.matches('.history-edit-input')) e.target.select(); });
    list.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        const row = e.target.closest('.history-set-editing');
        if (row) { e.preventDefault(); saveHistoryEdit(row); }
    });
}

// Undo can be tapped after moving to another exercise, so this redraws
// whichever history is showing now.
function refreshOpenExerciseHistory() {
    const exercise = getExercises().find(e => e.id === logCurrentExerciseId);
    if (!exercise) return;
    if (exercise.category === getCardioCategory()) renderCardioHistory(exercise.id);
    else renderLogHistory(exercise.id);
}

function deleteLogEntries(ids, message) {
    editingLogId = null;
    const nextSet = () => nextSetNumberForToday(logCurrentExerciseId, document.getElementById('log-date').value);
    let before = nextSet();
    deleteWithUndo({
        get: getLogs, save: saveLogs, ids, message,
        after: () => {
            refreshOpenExerciseHistory();
            // Keep "Set N" in step, unless it was changed by hand.
            const now = nextSet();
            if (parseInt(document.getElementById('log-set-number').value, 10) === before) {
                updateLogSetNumberUI(now);
                refillLogForm();
            }
            before = now;
            // A planned workout counts logged sets on its pills and heading.
            if (activeSession) renderSessionStrip();
        },
    });
}

// The set number auto-advances, so it's shown as plain text ("Set 3");
// tapping it swaps in a small number input for the rare manual change.
// (Replaced a 1-4 chip row + pencil.)
function updateLogSetNumberUI(n) {
    const input = document.getElementById('log-set-number');
    input.value = n;
    input.classList.add('hidden');
    const label = document.getElementById('log-set-label');
    label.textContent = `Set ${n}`;
    label.classList.remove('hidden');
}

function initLogSetPicker() {
    const input = document.getElementById('log-set-number');
    const label = document.getElementById('log-set-label');
    label.addEventListener('click', () => {
        label.classList.add('hidden');
        input.classList.remove('hidden');
        input.focus();
        input.select();
    });
    const commit = () => {
        const old = parseInt(label.textContent.replace(/\D/g, ''), 10) || 1;
        const n = parseInt(input.value, 10);
        updateLogSetNumberUI(n >= 1 ? n : old);
        if (n >= 1 && n !== old) refillLogForm();
    };
    input.addEventListener('change', commit);
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
}

// Whether the set log has something of your own in it since it was last filled
// in. Until then, moving to another set number or day fills it in again.
let logFormTouched = false;
function refillLogForm() {
    if (logFormTouched || !logCurrentExerciseId) return;
    const recent = mostRecentLoggedWeight(logCurrentExerciseId);
    document.getElementById('log-weight').value = recent ? recent.weight : '';
    setLogRepsSuggestion(null);
    fillLogFormForSet(logCurrentExerciseId);
    renderLogHistory(logCurrentExerciseId, true); // the chips follow the weight
}

// A slip in the date picker would put a set on a day the Calendar can't open.
function keepDateUpToToday(input) {
    if (!input.value || input.value <= todayStr()) return;
    setDateValue(input.id, todayStr());
    showToast('Pick today or an earlier day.');
}

// The Note chip stays visible and toggles: tap it again to close the
// note field and drop what was typed (backs out of an accidental tap).
function collapseLogComment() {
    document.getElementById('log-comment').value = '';
    document.getElementById('log-comment').classList.add('hidden');
    const toggle = document.getElementById('log-comment-toggle');
    toggle.classList.remove('active');
    toggle.textContent = '+ Note';
}

function expandLogComment(focus) {
    const comment = document.getElementById('log-comment');
    comment.classList.remove('hidden');
    const toggle = document.getElementById('log-comment-toggle');
    toggle.classList.add('active');
    toggle.textContent = 'Note \u00d7';
    if (focus) comment.focus();
}

// Failed-set toggle: per set, never carried over to the next set. Turning
// it on also opens the note field, since a failed set usually wants a
// reason ("lost lockout", "grip gave out").
let logSetFailed = false;

function setLogFailed(on) {
    logSetFailed = on;
    const btn = document.getElementById('log-failed-toggle');
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.textContent = 'Failed';
    // The grey reps are what was planned or done last time, not what a failed
    // set got, so they go and come back with the chip.
    const reps = document.getElementById('log-reps');
    if (on && reps.value === '' && reps.dataset.suggested) {
        logFailedHidReps = reps.dataset.suggested;
        setLogRepsSuggestion(null);
    } else if (!on && logFailedHidReps && reps.value === '') setLogRepsSuggestion(logFailedHidReps);
    if (!on) logFailedHidReps = null;
    const comment = document.getElementById('log-comment');
    comment.placeholder = on ? 'What happened? (optional)' : 'Note (optional)';
    if (on && comment.classList.contains('hidden')) {
        expandLogComment(false);
        logNoteOpenedByFailed = true;
    } else if (!on && logNoteOpenedByFailed && !comment.value.trim()) {
        // Tapped Failed by accident: turning it off also closes the empty
        // note field it opened.
        collapseLogComment();
    }
    if (!on) logNoteOpenedByFailed = false;
}
let logNoteOpenedByFailed = false;
let logFailedHidReps = null;

// RPE row (1-5, optional - tap again to uncheck). Per set like Failed, cleared after
// each logged set, so a forgotten 1 can't silently drop sets from PRs.
let logSetRpe = null;

// Reps suggested by a % of Max preset (or a Tools 1RM row) show as grey
// placeholder text, not a typed value; logging with the field empty uses
// the suggestion. Typing a number overrides it.
function setLogRepsSuggestion(reps) {
    const input = document.getElementById('log-reps');
    input.value = '';
    if (reps == null) {
        input.placeholder = repsWord(logCurrentExerciseId);
        delete input.dataset.suggested;
    } else {
        input.placeholder = String(reps);
        input.dataset.suggested = String(reps);
    }
}

function setLogRpe(rpe) {
    logSetRpe = rpe;
    document.querySelectorAll('#log-rpe-row .log-rpe-chip').forEach(b => {
        const on = parseInt(b.dataset.rpe, 10) === rpe;
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
}

function initLogFailedToggle() {
    document.getElementById('log-failed-toggle').addEventListener('click', () => setLogFailed(!logSetFailed));
    // RPE and % of Max are two rows of five same-size chips. Three chips
    // span the Attributes chips (Set N left edge to Failed right edge),
    // which change width with the date label, and all five shrink only as
    // far as needed to fit (narrow phones).
    const attrChips = document.querySelector('.log-attr-chips');
    const logActions = document.querySelector('.log-actions');
    const CHIP_GAP = 5;
    const CHIP_MIN = 68; // px, before shrinking to fit
    const syncLogChipWidths = () => {
        const a = attrChips.getBoundingClientRect();
        if (a.width <= 0) return;
        const avail = logActions.getBoundingClientRect().right - a.left;
        // In a planned workout the date chip is hidden, so the Attributes
        // row gets narrow - never let that squeeze these chips.
        const span = Math.max(a.width, 3 * CHIP_MIN + 2 * CHIP_GAP);
        const chipW = Math.min((span - 2 * CHIP_GAP) / 3, (avail - 4 * CHIP_GAP) / 5);
        document.querySelectorAll('.log-actions .log-percent-items, .log-actions .log-rpe-items').forEach(el => {
            el.style.width = `${5 * chipW + 4 * CHIP_GAP}px`;
        });
    };
    window.syncLogChipWidths = syncLogChipWidths; // re-run after the % row re-renders
    if (window.ResizeObserver) {
        const ro = new ResizeObserver(syncLogChipWidths);
        ro.observe(attrChips);
        ro.observe(logActions);
    }
    document.getElementById('log-rpe-row').addEventListener('click', e => {
        const chip = e.target.closest('.log-rpe-chip');
        if (!chip) return;
        const rpe = parseInt(chip.dataset.rpe, 10);
        // Tapping the selected chip again unchecks it (no RPE marked).
        setLogRpe(rpe === logSetRpe ? null : rpe);
        logFormTouched = true;
    });
}

function initLogCommentToggle() {
    document.getElementById('log-comment-toggle').addEventListener('click', () => {
        if (document.getElementById('log-comment').classList.contains('hidden')) expandLogComment(true);
        else { collapseLogComment(); logNoteOpenedByFailed = false; }
    });
}

function initLogTab() {
    initLogHistoryControls();
    document.getElementById('log-date').addEventListener('change', e => {
        keepDateUpToToday(e.target);
        if (!logCurrentExerciseId) return;
        updateLogSetNumberUI(nextSetNumberForToday(logCurrentExerciseId, e.target.value));
        refillLogForm();
    });
    ['log-weight', 'log-reps'].forEach(id => {
        const input = document.getElementById(id);
        input.addEventListener('input', () => { logFormTouched = true; });
        input.addEventListener('focus', () => input.select()); // typing replaces what was filled in
    });
    initLogSetPicker();
    initLogCommentToggle();
    initLogFailedToggle();
    initAddExercisePage();
    initLogList();

    let lastSetAt = -Infinity;
    document.getElementById('log-set-form').addEventListener('submit', e => {
        e.preventDefault();
        // The second tap of a double tap would log the numbers just filled in
        // for the next set.
        if (!logFormTouched && performance.now() - lastSetAt < 500) return;
        const date = document.getElementById('log-date').value;
        const weightVal = document.getElementById('log-weight').value;
        const repsInput = document.getElementById('log-reps');
        const repsVal = repsInput.value !== '' ? repsInput.value : (repsInput.dataset.suggested ?? '');
        const setVal = document.getElementById('log-set-number').value;
        const comment = document.getElementById('log-comment').value.trim();

        if (!date) { showToast('Choose a date first.'); return; }
        if (repsVal === '') {
            flagField('log-reps', logSetFailed ? 'Enter how many reps you got (0 is fine).' : 'Enter your reps.');
            return;
        }

        const logs = getLogs();
        const newEntry = {
            id: nextLogId(),
            date,
            exerciseId: logCurrentExerciseId,
            set: setVal ? parseInt(setVal, 10) : nextSetNumberForToday(logCurrentExerciseId, date),
            weight: weightVal ? parseFloat(weightVal) : null,
            reps: repsVal ? parseFloat(repsVal) : null,
            comment: comment || null,
        };
        // Only stored when true, so existing sets (no field) read as not failed.
        if (logSetFailed) newEntry.failed = true;
        if (logSetRpe) newEntry.rpe = logSetRpe;
        logs.push(newEntry);
        saveLogs(logs);
        lastSetAt = performance.now();
        logFormTouched = false;
        noteSessionLog(newEntry); // before the next set is filled in, which goes by it
        popLogSetButton();

        if (computeExercisePRIds(logCurrentExerciseId).has(newEntry.id)) {
            showToast(`${ICON_TROPHY} New PR - ${newEntry.weight} lb × ${newEntry.reps} ${repsWord(logCurrentExerciseId)}`);
            triggerPRBurst();
        }

        const nextSet = (setVal ? parseInt(setVal, 10) : nextSetNumberForToday(logCurrentExerciseId, date)) + 1;
        // The next set fills in from the plan or last time; otherwise weight
        // and reps carry over, so nothing is re-typed.
        collapseLogComment();
        setLogFailed(false);
        setLogRpe(null);
        updateLogSetNumberUI(nextSet);
        fillLogFormForSet(logCurrentExerciseId);

        renderLogHistory(logCurrentExerciseId);

        if (detailInSession() && activeSession.exerciseIds[activeSession.currentIndex] === logCurrentExerciseId) {
            // The exercise checks itself off once all its sets (planned, last
            // time's, or 3 for a new one) are logged; with none (cardio), any does.
            const target = sessionTargetFor(logCurrentExerciseId);
            const allPlannedDone = target && sessionSetsDone(logCurrentExerciseId) >= target.sets.length;
            if (!target || allPlannedDone) setSessionDone(activeSession.currentIndex, true);
            saveActiveSession(activeSession);
            // A superset: the other one's next set, back and forth until both are done.
            const pair = supersetWith(activeSession.exerciseIds, logCurrentExerciseId, sessionToolsFor), at = pair ? activeSession.exerciseIds.indexOf(pair) : -1;
            if (at >= 0 && !activeSession.completed[at] && sessionSetsLeft(pair) !== 0) { jumpToSessionIndex(at); return; }
            renderSessionStrip();
            if (allPlannedDone) renderSessionNextUp();
        }
    });
}

// ============ CARDIO LOGGING ============

const CARDIO_ZONES = ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4', 'Zone 5'];

// The cardio form is laid out like the set log (Dec 2026, previews/streamline
// 6): time and distance, zone pills, then small chips (date, + Note,
// Intervals) beside Log Cardio. One zone for the whole session is one tap,
// saved as a segment with no time. "Intervals" swaps the pills for rows of
// minutes + zone. It was a stack of full-width boxes with a zone dropdown.
const zonePillsHtml = zone => CARDIO_ZONES.map((z, i) =>
    `<button type="button" class="log-rpe-chip${z === zone ? ' selected' : ''}" data-zone="${z}" aria-label="${z}" aria-pressed="${z === zone}">${i + 1}</button>`).join('');

const pickedZone = el => el.querySelector('.selected')?.dataset.zone || null;

function addCardioSegmentRow(zone = null) {
    const row = document.createElement('div');
    row.className = 'segment-row';
    row.innerHTML = `<input type="number" step="0.5" min="0" inputmode="decimal" class="segment-time" aria-label="Minutes"><span class="segment-min">min</span>`
        + `<div class="cardio-zones" role="group" aria-label="Zone">${zonePillsHtml(zone)}</div>`
        + `<button type="button" class="icon-btn danger-btn segment-remove" title="Remove" aria-label="Remove interval">${ICON_X}</button>`;
    document.getElementById('cardio-segments-list').appendChild(row);
    return row;
}

const cardioIntervalsOn = () => document.getElementById('cardio-intervals-toggle').classList.contains('active');

function setCardioIntervals(on) {
    const zones = document.getElementById('cardio-zones');
    const list = document.getElementById('cardio-segments-list');
    const toggle = document.getElementById('cardio-intervals-toggle');
    if (on && !list.children.length) {
        addCardioSegmentRow(pickedZone(zones));
        addCardioSegmentRow();
    }
    toggle.classList.toggle('active', on);
    toggle.setAttribute('aria-pressed', on);
    zones.classList.toggle('hidden', on);
    document.getElementById('cardio-intervals').classList.toggle('hidden', !on);
    suggestCardioTime();
}

// With intervals, the total is their sum unless you type one: shown in grey.
function suggestCardioTime() {
    const input = document.getElementById('cardio-total-time');
    const times = cardioIntervalsOn() ? [...document.querySelectorAll('.segment-time')].map(i => parseFloat(i.value)).filter(n => n > 0) : [];
    const sum = Math.round(times.reduce((a, b) => a + b, 0) * 100) / 100;
    input.placeholder = sum || 'min';
    if (sum) input.dataset.suggested = sum;
    else delete input.dataset.suggested;
}

function setCardioNote(on, focus = false) {
    const note = document.getElementById('cardio-comment');
    const toggle = document.getElementById('cardio-note-toggle');
    if (!on) note.value = '';
    note.classList.toggle('hidden', !on);
    toggle.classList.toggle('active', on);
    toggle.textContent = on ? 'Note \u00d7' : '+ Note';
    if (on && focus) note.focus();
}

function resetCardioForm(date = null) {
    setDateValue('cardio-date', detailInSession() ? activeSession.date : (date || logForDate || todayStr()));
    document.getElementById('cardio-total-time').value = '';
    document.getElementById('cardio-distance').value = '';
    document.getElementById('cardio-zones').innerHTML = zonePillsHtml(null);
    document.getElementById('cardio-segments-list').innerHTML = '';
    setCardioNote(false);
    setCardioIntervals(false);
}

// Cardio history: same two columns as the lifting history - the
// date, then one grey row per session ("25 min · 3.1 mi · Zone 3")
// with a small x to delete it (Undo in the toast). Zones without a time
// read just "Zone 2" (was "?m @ Zone 2").
function cardioZonesText(l) {
    return (l.segments || []).map(sg => {
        const zone = sg.zone || '';
        const time = sg.time != null && sg.time !== '' ? `${sg.time} min` : '';
        return zone && time ? `${time} ${zone}` : (zone || time);
    }).filter(Boolean).join(', ');
}

function cardioEntryText(l) {
    const parts = [];
    if (l.totalTime) parts.push(`${l.totalTime} min`);
    if (l.distance) parts.push(`${l.distance} mi`);
    parts.push(cardioZonesText(l));
    return parts.filter(Boolean).join(' · ') || 'Logged';
}

function renderCardioHistory(exerciseId) {
    const container = document.getElementById('log-history-list');
    const logs = getLogs().filter(l => l.exerciseId === exerciseId);
    if (logs.length === 0) {
        container.innerHTML = '<p class="no-data">Your sessions show up here.</p>';
        return;
    }

    const byDate = {};
    logs.forEach(l => (byDate[l.date] = byDate[l.date] || []).push(l));

    let html = '';
    Object.keys(byDate).sort().reverse().forEach(date => {
        html += `<div class="history-day cardio-day"><div class="history-day-head"><span class="history-day-date">${historyColumnDate(date)}</span></div><div class="history-day-sets">`;
        byDate[date].forEach(l => {
            const comment = l.comment ? ` <span class="card-sub">${escapeHtml(l.comment)}</span>` : '';
            html += `<div class="history-wrow cardio-row">
                <span>${escapeHtml(cardioEntryText(l))}${comment}</span>
                <button class="icon-btn danger-btn cardio-del" data-id="${l.id}" title="Delete" aria-label="Delete">${ICON_X}</button>
            </div>`;
        });
        html += `</div></div>`;
    });

    container.innerHTML = html;
    container.querySelectorAll('.cardio-del').forEach(btn => {
        btn.addEventListener('click', () => {
            deleteWithUndo({
                get: getLogs, save: saveLogs, id: btn.dataset.id, message: 'Entry deleted',
                after: refreshOpenExerciseHistory,
            });
        });
    });
}

function initCardioForm() {
    document.getElementById('cardio-date').addEventListener('change', e => keepDateUpToToday(e.target));
    document.getElementById('cardio-add-segment-btn').addEventListener('click', () => addCardioSegmentRow().querySelector('.segment-time').focus());
    document.getElementById('cardio-intervals-toggle').addEventListener('click', () => setCardioIntervals(!cardioIntervalsOn()));
    document.getElementById('cardio-note-toggle').addEventListener('click', () =>
        setCardioNote(document.getElementById('cardio-comment').classList.contains('hidden'), true));
    document.getElementById('cardio-segments-list').addEventListener('input', suggestCardioTime);
    document.getElementById('log-cardio-form').addEventListener('click', e => {
        const remove = e.target.closest('.segment-remove');
        if (remove) {
            remove.closest('.segment-row').remove();
            suggestCardioTime();
            return;
        }
        // One zone at a time, tap it again to uncheck.
        const zone = e.target.closest('[data-zone]');
        if (zone) zone.parentElement.innerHTML = zonePillsHtml(zone.classList.contains('selected') ? null : zone.dataset.zone);
    });

    document.getElementById('log-cardio-form').addEventListener('submit', e => {
        e.preventDefault();
        const date = document.getElementById('cardio-date').value;
        const timeInput = document.getElementById('cardio-total-time');
        const totalTimeVal = timeInput.value || timeInput.dataset.suggested || '';
        const distanceVal = document.getElementById('cardio-distance').value;
        const commentVal = document.getElementById('cardio-comment').value.trim();

        if (!date) { showToast('Choose a date first.'); return; }

        const segments = [];
        if (cardioIntervalsOn()) {
            document.querySelectorAll('#cardio-segments-list .segment-row').forEach(row => {
                const t = row.querySelector('.segment-time').value;
                const z = pickedZone(row);
                if (t || z) segments.push({ time: t ? parseFloat(t) : null, zone: z });
            });
        } else {
            const zone = pickedZone(document.getElementById('cardio-zones'));
            if (zone) segments.push({ time: null, zone });
        }

        if (!totalTimeVal && !distanceVal && !segments.length && !commentVal) {
            flagField('cardio-total-time', 'Enter a time or distance.');
            return;
        }

        const logs = getLogs();
        const newEntry = {
            id: nextLogId(),
            date,
            exerciseId: logCurrentExerciseId,
            totalTime: totalTimeVal ? parseFloat(totalTimeVal) : null,
            distance: distanceVal ? parseFloat(distanceVal) : null,
            segments,
            comment: commentVal || null,
        };
        logs.push(newEntry);
        saveLogs(logs);
        noteSessionLog(newEntry);

        resetCardioForm(date); // stays on the day just logged, like the set log
        renderCardioHistory(logCurrentExerciseId);

        if (detailInSession() && activeSession.exerciseIds[activeSession.currentIndex] === logCurrentExerciseId) {
            setSessionDone(activeSession.currentIndex, true);
            saveActiveSession(activeSession);
            renderSessionStrip();
        }
    });
}

// ============ PLANNED WORKOUT SESSION (LOG TAB) ============

let activeSession = null;
let sessionPickerMode = null; // 'swap' | 'add'

function renderLogPlanPickerList() {
    renderPlanFilterChips();
    renderPlanList();
}

// program (optional) = { id, n } from programs.js: which program day this
// workout is, so finishing it marks that day done and its planned sets
// follow the program's week type. day (with it) = { name, exerciseIds }: that
// day's own name and exercises, which can differ from the saved workout's.
async function startSessionFromPlan(planId, program, day) {
    const plan = day || getPlans().find(p => p.id === planId);
    if (!plan || plan.exerciseIds.length === 0) {
        showAlert('No exercises yet', 'Edit this workout and add an exercise before starting it.');
        return;
    }
    if (activeSession) {
        const running = activeSession;
        const ok = await confirmSheet(`Start ${plan.name}?`, `${running.planName} is still in progress, and this ends it. Sets you logged stay saved.`, 'Start Workout', false);
        if (!ok || activeSession !== running) return;
    }
    logForDate = null;
    activeSession = { planId, planName: plan.name, exerciseIds: [...plan.exerciseIds], completed: plan.exerciseIds.map(() => false), currentIndex: 0, date: todayStr(), startedAt: Date.now(), logIds: [] };
    if (program) activeSession.program = program;
    if (plan.today) activeSession.today = plan.today;
    takeLoggedSets(activeSession.exerciseIds);
    saveActiveSession(activeSession);
    enterSessionMode();
}

// Sets of these exercises already logged in the workout you're doing now (on the
// Log tab, or before leaving this one and starting it again) are part of it too.
function takeLoggedSets(exerciseIds) {
    if (!Array.isArray(activeSession.logIds) || activeSession.date !== todayStr()) return;
    const finished = finishedSetIds();
    const sets = currentWorkoutLogs().filter(l => l.date === activeSession.date && exerciseIds.includes(l.exerciseId) && !finished.has(l.id));
    if (!sets.length) return;
    activeSession.logIds.push(...sets.map(l => l.id));
    activeSession.startedAt = Math.min(activeSession.startedAt, sets[0].id);
    activeSession.exerciseIds.forEach((id, idx) => {
        if (exerciseIds.includes(id) && sessionSetsLeft(id) === 0) setSessionDone(idx, true);
    });
    const open = activeSession.completed.indexOf(false);
    if (activeSession.completed[activeSession.currentIndex] && open >= 0) activeSession.currentIndex = open;
}

// A workout left open from an earlier day with nothing logged yet becomes
// today's, so its first sets don't land on the old date.
function moveUntouchedSessionToToday() {
    if (!activeSession || !(activeSession.date < todayStr()) || sessionLogs(activeSession).length) return;
    activeSession.date = todayStr();
    activeSession.startedAt = Date.now();
    delete activeSession.completedAt;
    saveActiveSession(activeSession);
}

// Exercises deleted while the workout was open leave it.
function dropDeletedFromSession() {
    const known = new Set(getExercises().map(e => e.id));
    const keep = activeSession.exerciseIds.map(id => known.has(id));
    if (keep.every(Boolean) || !keep.some(Boolean)) return;
    const current = activeSession.exerciseIds[activeSession.currentIndex];
    ['exerciseIds', 'completed', 'completedAt'].forEach(key => {
        if (activeSession[key]) activeSession[key] = activeSession[key].filter((_, i) => keep[i]);
    });
    activeSession.currentIndex = Math.max(0, activeSession.exerciseIds.indexOf(current));
    saveActiveSession(activeSession);
}

function enterSessionMode() {
    moveUntouchedSessionToToday();
    dropDeletedFromSession();
    setWorkoutSubtab(activeSession.program ? 'program' : 'plan');
    document.getElementById('program-pane').classList.add('hidden');
    document.getElementById('log-plan-picker').classList.add('hidden');
    document.getElementById('log-step-category').classList.add('hidden');
    document.getElementById('log-step-exercise').classList.add('hidden');
    document.getElementById('log-step-add').classList.add('hidden');
    document.getElementById('log-back-to-exercise').classList.add('hidden');
    document.getElementById('log-session-summary').classList.add('hidden');

    document.getElementById('log-session-view').classList.remove('hidden');
    closeSessionPicker();

    renderSessionStrip();
    populateDetailView(activeSession.exerciseIds[activeSession.currentIndex]);
}

function exitSessionMode() {
    activeSession = null;
    saveActiveSession(null);
    showWorkoutPane('log');
}

// ============ WORKOUT SUMMARY (ON FINISH) ============
// activeSession.startedAt (ms) and .logIds (ids of sets logged during the
// session) are optional: a session started before they existed has
// neither, so its sets fall back to "that day's sets of the plan's
// exercises" and it shows no duration. Nothing about the summary is
// stored - it's computed from logs when Finish is tapped.

function noteSessionLog(entry) {
    if (!activeSession || !activeSession.exerciseIds.includes(entry.exerciseId)) return;
    if (entry.date !== activeSession.date) return; // backdated from the Log page
    if (!Array.isArray(activeSession.logIds)) return; // older session: date fallback covers it
    activeSession.logIds.push(entry.id);
    saveActiveSession(activeSession);
}

function sessionLogs(session) {
    const logs = getLogs();
    if (Array.isArray(session.logIds)) {
        const ids = new Set(session.logIds);
        return logs.filter(l => ids.has(l.id)); // deleted sets drop out on their own
    }
    return logs.filter(l => l.date === session.date && session.exerciseIds.includes(l.exerciseId));
}

// "48 min", "1 h 05 min". Over 5 hours means the session was left open
// (e.g. overnight), so no duration is shown rather than a silly one.
function formatWorkoutDuration(ms) {
    if (!(ms > 0) || ms > 5 * 3600 * 1000) return null;
    const mins = Math.max(1, Math.round(ms / 60000));
    return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min`;
}

function computeWorkoutSummary(session) {
    const logs = sessionLogs(session);
    const cardio = getCardioCategory();
    const exById = Object.fromEntries(getExercises().map(e => [e.id, e]));
    const order = [];
    const byEx = {};
    logs.slice().sort((a, b) => (a.id || 0) - (b.id || 0)).forEach(l => {
        if (!byEx[l.exerciseId]) { byEx[l.exerciseId] = []; order.push(l.exerciseId); }
        byEx[l.exerciseId].push(l);
    });
    const exercises = order.map(id => {
        const ex = exById[id];
        const sets = byEx[id].slice().sort((a, b) => (a.set || 0) - (b.set || 0));
        const isCardio = !!ex && ex.category === cardio;
        const prIds = isCardio ? new Set() : computeExercisePRIds(id);
        return { id, ex, sets, isCardio, prs: sets.filter(l => prIds.has(l.id)) };
    });
    // No "lb lifted" volume stat - it was tried and dropped.
    const lifts = logs.filter(l => l.reps != null);
    const ms = session.startedAt ? Date.now() - session.startedAt : 0;
    const duration = formatWorkoutDuration(ms);
    return {
        duration,
        minutes: duration ? Math.max(1, Math.round(ms / 60000)) : null,
        setCount: lifts.length,
        exercises,
        prs: exercises.flatMap(e => e.prs),
    };
}

function renderWorkoutSummary(session) {
    const s = computeWorkoutSummary(session);
    const stat = (value, label) => `<div class="cal-stat"><span class="cal-stat-value">${value}</span><span class="cal-stat-label">${label}</span></div>`;
    let html = `<div class="summary-kicker">Workout complete</div>`
        + `<h2 class="summary-title">${escapeHtml(session.planName || 'Workout')}</h2>`
        + `<div class="summary-date">${escapeHtml(calDayTitle(session.date || todayStr()))}</div>`;
    html += `<div class="summary-stats">`
        + (s.duration ? stat(s.duration, 'time') : '')
        + stat(s.setCount, s.setCount === 1 ? 'set' : 'sets')
        + stat(s.prs.length, s.prs.length === 1 ? 'PR' : 'PRs')
        + `</div>`;
    html += summaryCardsHtml(session, s);
    if (s.prs.length) {
        // One row per exercise, even when it had several PR sets.
        html += `<div class="summary-prs">` + s.exercises.filter(e => e.prs.length).map(e =>
            `<div class="summary-pr"><span class="summary-pr-icon">${ICON_TROPHY}</span><span class="summary-pr-name">${escapeHtml(e.ex ? e.ex.name : 'Deleted exercise')}</span><span class="summary-pr-set">${escapeHtml(e.prs.map(setText).join(', '))}</span></div>`
        ).join('') + `</div>`;
    }
    if (s.exercises.length) {
        html += `<div class="summary-exercises">` + s.exercises.map(e => {
            const lifts = e.sets.filter(l => !l.failed).length;
            return `<div class="cal-ex"><div class="summary-ex-name">${escapeHtml(e.ex ? e.ex.name : 'Deleted exercise')}`
                + (e.isCardio ? '' : `<span class="cal-ex-sets">${lifts} set${lifts === 1 ? '' : 's'}</span>`) + `</div>`
                + calExerciseLinesHtml(e.sets, e.isCardio) + `</div>`;
        }).join('') + `</div>`;
    } else {
        html += `<p class="cal-rest">No sets logged in this workout.</p>`;
    }
    document.getElementById('session-summary-body').innerHTML = html;
    lastShareSummary = { session, summary: s };
    document.getElementById('session-summary-share').classList.toggle('hidden', !s.exercises.length);
    const save = document.getElementById('summary-save-plan-btn');
    if (save) save.addEventListener('click', async () => {
        if (await saveCopyToWorkouts(session.planName, summaryExerciseIds(s), {})) renderWorkoutSummary(session);
    });
    const count = document.getElementById('summary-count-btn');
    if (count) count.addEventListener('click', () => { programToggleCounted(session); renderWorkoutSummary(session); });
}

const summaryExerciseIds = s => s.exercises.filter(e => e.ex).map(e => e.id);

// Under the numbers: keep a workout logged on the Log tab as a new one (in the order
// it was done), and whether it counts for the running program.
function summaryCardsHtml(session, s) {
    const ids = summaryExerciseIds(s);
    const card = (title, sub, right) => `<div class="prog-card summary-card"><div class="prog-card-row"><div><div class="summary-card-title">${escapeHtml(title)}</div><div class="prog-muted prog-small">${escapeHtml(sub)}</div></div>${right}</div></div>`;
    let html = '';
    if (session.direct && ids.length) {
        // Already there: exactly these exercises in this order. Nothing extra stored.
        const saved = getPlans().find(p => p.exerciseIds.join() === ids.join());
        html += saved ? `<p class="summary-saved">Saved to Workouts as "${escapeHtml(saved.name)}"</p>`
            : '<button type="button" class="bg-option summary-save-new" id="summary-save-plan-btn">Save as a New Workout</button>';
    }
    const match = typeof programSessionCount === 'function' ? programSessionCount(session) : null;
    if (match) html += card(`${match.counted ? 'Counts' : 'Count it'} for ${match.program}`, match.day,
        `<button type="button" class="summary-count" id="summary-count-btn" role="switch" aria-checked="${match.counted}" aria-label="Count it for ${escapeHtml(match.program)}">${match.counted ? SESSION_PILL_CHECK : ''}</button>`);
    return html;
}

// ============ SHARE IMAGE HELPERS ============
// Used by the splash (splash.js) and the program picture (programs.js):
// 1080x1920 pictures handed to the share sheet, where iPhone offers Save
// Image, Messages, Instagram... Only the file is shared - adding a title or
// text can hide "Save Image" on iOS. Nothing is stored.

let lastShareSummary = null;

const SHARE_W = 1080;
const SHARE_H = 1920;
const SHARE_FONT = '-apple-system, "SF Pro Display", system-ui, "Helvetica Neue", Arial, sans-serif';

function shareKoalaSvg(withCap) {
    const cap = withCap
        ? '<path d="M18 28C19 15 30 7 42 9C50 10.5 55 16 56 23L46 28Z" fill="#c8364b"/><rect x="15.5" y="25" width="33" height="7" rx="3.5" fill="#fff" stroke="#dfe6eb" stroke-width="0.6"/><circle cx="56" cy="24" r="4" fill="#fff" stroke="#dfe6eb" stroke-width="0.6"/>'
        : '';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 64 64"><circle cx="13" cy="34" r="11" fill="#aab4bd"/><circle cx="51" cy="34" r="11" fill="#aab4bd"/><circle cx="13" cy="34" r="6" fill="#e6ebef"/><circle cx="51" cy="34" r="6" fill="#e6ebef"/><ellipse cx="32" cy="40" rx="17" ry="15.5" fill="#aab4bd"/><circle cx="26" cy="38" r="1.8" fill="#26303a"/><circle cx="38" cy="38" r="1.8" fill="#26303a"/><rect x="26.5" y="42" width="11" height="8" rx="4" fill="#26303a"/>' + cap + '</svg>';
}

function loadSvgImage(svg) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
}

// The PR set to show for an exercise: the heaviest, then most reps.
function sharePrSet(e) {
    return e.prs.slice().sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
}

// Shrinks the font until text fits maxWidth; returns the size used.
function fitFont(ctx, text, weight, size, maxWidth, min = 24) {
    while (size > min) {
        ctx.font = `${weight} ${size}px ${SHARE_FONT}`;
        if (ctx.measureText(text).width <= maxWidth) break;
        size -= 2;
    }
    ctx.font = `${weight} ${size}px ${SHARE_FONT}`;
    return size;
}

// Cuts text with "..." to fit maxWidth in the current font.
function clipText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(t + '...').width > maxWidth) t = t.slice(0, -1);
    return t.trimEnd() + '...';
}

function drawSpacedText(ctx, text, x, y, spacing, align = 'center') {
    // letter-spaced uppercase labels ("WORKOUT COMPLETE")
    const chars = [...text];
    const width = chars.reduce((w, c) => w + ctx.measureText(c).width, 0) + spacing * (chars.length - 1);
    let cx = align === 'center' ? x - width / 2 : x;
    const prev = ctx.textAlign;
    ctx.textAlign = 'left';
    chars.forEach(c => { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + spacing; });
    ctx.textAlign = prev;
    return width;
}

function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function shareFileName(name, date = '') {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `koala-mode-${[slug || 'workout', date].filter(Boolean).join('-')}.png`;
}

// Hands a picture to the share sheet, or downloads it where files can't be shared.
// false: the phone wants a fresh tap first.
async function shareImageFile(blob, name) {
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({ files: [file] }); // file only: keeps "Save Image" on iOS
            return;
        } catch (err) {
            if (err.name === 'AbortError') return;
            if (err.name === 'NotAllowedError') return false; // too long after the tap: the caller asks for another
            console.warn('Share failed, falling back to download:', err);
        }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Sets logged today straight from the Log tab, i.e. not part of the
// planned workout in progress (if any). Sets from a planned workout that
// was already finished today can't be told apart and are included.
function directWorkoutLogs(date = todayStr()) {
    const inSession = new Set(activeSession ? sessionLogs(activeSession).map(l => l.id) : []);
    return getLogs().filter(l => l.date === date && !inSession.has(l.id));
}

// The workout being logged straight from the Log tab: sets less than 4 hours
// apart, up to now. A longer break starts a new workout, so a morning and an
// evening one stay apart, and one that runs past midnight stays whole. A set's
// id is when it was logged; sets typed in for another day don't belong to it.
const WORKOUT_GAP_MS = 4 * 3600 * 1000;

function currentWorkoutLogs() {
    const inSession = new Set(activeSession ? sessionLogs(activeSession).map(l => l.id) : []);
    const loggedOn = l => { const d = new Date(l.id); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
    const sets = [];
    let after = Date.now();
    for (const l of [...getLogs()].sort((a, b) => b.id - a.id)) {
        if (after - l.id >= WORKOUT_GAP_MS) break;
        if (inSession.has(l.id) || l.date !== loggedOn(l)) continue;
        sets.unshift(l);
        after = l.id;
    }
    return sets;
}

// Sets that were already finished, so the Log tab stops offering Finish. On
// this phone only: at worst the button shows once more.
const FINISHED_SETS_KEY = 'koala-mode-finished-sets';

function finishedSetIds() {
    try { return new Set(JSON.parse(localStorage.getItem(FINISHED_SETS_KEY)).ids); } catch (e) { return new Set(); }
}

function markSetsFinished(logs) {
    const recent = [...finishedSetIds()].filter(id => Date.now() - id < 24 * 3600 * 1000);
    try { localStorage.setItem(FINISHED_SETS_KEY, JSON.stringify({ ids: [...recent, ...logs.map(l => l.id)] })); } catch (e) { /* private mode */ }
}

// Finish, top right of the Log list and of an exercise opened from it. Stays
// from the first set until it's tapped, and comes back with the next set. A
// planned workout has its own.
function syncLogFinish() {
    const done = finishedSetIds();
    const show = !activeSession && currentWorkoutLogs().some(l => !done.has(l.id));
    document.querySelectorAll('.log-finish').forEach(b => b.classList.toggle('hidden', !show));
}

// The summary for sets logged without a plan: the "Today" row on the Log tab
// shows the whole day, and stays for the rest of it.
function openDirectWorkoutSummary(sets = directWorkoutLogs()) {
    const logs = sets.slice().sort((a, b) => (a.id || 0) - (b.id || 0));
    if (!logs.length) return;
    const exerciseIds = [...new Set(logs.map(l => l.exerciseId))];
    const label = planCategoryLabel({ exerciseIds }, getExercises());
    const session = { direct: true, planName: label === 'Uncategorized' ? 'Workout' : label, date: logs[0].date, exerciseIds, logIds: logs.map(l => l.id) };
    summaryReturnPane = 'log';
    ['log-step-category', 'log-step-exercise', 'log-step-detail'].forEach(id => document.getElementById(id).classList.add('hidden'));
    renderWorkoutSummary(session);
    document.getElementById('log-session-summary').classList.remove('hidden');
    document.querySelector('main').scrollTop = 0;
}

// Finish on the Log tab: the same share screen as a planned workout.
function finishDirectWorkout() {
    const logs = currentWorkoutLogs();
    if (!logs.length) { syncLogFinish(); return; } // left open for hours
    markSetsFinished(logs);
    openDirectWorkoutSummary(logs);
    openWorkoutSplash(lastShareSummary.session, lastShareSummary.summary);
}

let summaryReturnPane = 'plan';

// Finish: show the summary in place of the session, then end the session.
function finishSession() {
    const session = activeSession;
    markSetsFinished(sessionLogs(session));
    activeSession = null;
    saveActiveSession(null);
    summaryReturnPane = 'plan';
    ['log-session-view', 'log-step-detail', 'log-plan-picker'].forEach(id => document.getElementById(id).classList.add('hidden'));
    let programDone = false;
    if (session.program && typeof programSessionFinished === 'function') {
        summaryReturnPane = 'program';
        programDone = programSessionFinished(session);
    } else if (typeof programCountSaved === 'function') programCountSaved(session);
    renderWorkoutSummary(session);
    document.getElementById('log-session-summary').classList.remove('hidden');
    document.querySelector('main').scrollTop = 0;
    // The last workout of a program gets the program's own splash instead.
    if (!programDone && lastShareSummary.summary.exercises.length) openWorkoutSplash(session, lastShareSummary.summary);
}

// ============ WORKOUT TAB SUB-PAGES ============
// "Log" and "Workouts" (called plans in the code and stored data) are the Workout tab's two sub-pages
// (#workout-subtabs, same segmented control as Tools and Weight & Nutrition).
// They're never open together: switching to one closes whatever step of the
// other was showing. Log is the default. An active planned workout
// lives under Workouts and survives a trip to Log - it's
// only ended by Exit/Finish.

function setWorkoutSubtab(pane) {
    document.querySelectorAll('#workout-subtabs .bg-option').forEach(b =>
        b.classList.toggle('selected', b.dataset.pane === pane));
}

function showWorkoutPane(pane) {
    setWorkoutSubtab(pane);
    setRestTimerOwn(null);
    logForDate = null;
    ['log-step-category', 'log-step-exercise', 'log-step-add', 'log-step-detail', 'log-plan-picker', 'log-session-view', 'log-session-summary', 'program-pane']
        .forEach(id => document.getElementById(id).classList.add('hidden'));
    if (pane === 'log') {
        document.getElementById('log-step-category').classList.remove('hidden');
        const search = document.querySelector('#log-category-list .picker-search');
        if (search) search.value = '';
        renderLogCategoryStep();
        if (typeof renderProgramUpNext === 'function') renderProgramUpNext(); // or the workout under way
    } else if (pane === 'program' && activeSession && activeSession.program) {
        enterSessionMode();
    } else if (pane === 'program') {
        document.getElementById('program-pane').classList.remove('hidden');
        if (typeof renderProgramPane === 'function') renderProgramPane();
    } else if (activeSession && !activeSession.program) {
        enterSessionMode();
    } else {
        document.getElementById('log-plan-picker').classList.remove('hidden');
        renderLogPlanPickerList();
    }
}


const SESSION_GEAR_ICON = ICON_GEAR;

// Exercise times in a planned workout (Dec 2026). activeSession gets an
// optional completedAt (ms per exercise, null when not done) next to
// completed; a session from before it has none and shows no times. An
// exercise's time runs from the previous check-off (or the start) to its
// own, so checking off Bench then Overhead Press reads "18 min", "11 min".
function setSessionDone(idx, done) {
    const wasDone = !!activeSession.completed[idx];
    activeSession.completed[idx] = done;
    if (!activeSession.startedAt) return;
    const at = activeSession.completedAt || (activeSession.completedAt = activeSession.exerciseIds.map(() => null));
    if (done && !wasDone) at[idx] = Date.now();
    if (!done) at[idx] = null;
}

function sessionExerciseMinutes(idx) {
    const at = activeSession.completedAt;
    const start = activeSession.startedAt;
    if (!start || !at || at[idx] == null) return null;
    const t = at[idx];
    const prev = at.reduce((m, v) => (v != null && v < t && v > m ? v : m), start);
    return { ex: Math.max(1, Math.round((t - prev) / 60000)), total: Math.max(1, Math.round((t - start) / 60000)) };
}

// Minutes so far, at the right of the one-line header ("8 min"). Worked
// out whenever the session re-renders (each set, each check-off), not a
// ticking clock. Over 5 hours (left open) shows nothing.
function renderSessionStartedLine() {
    const el = document.getElementById('log-session-started');
    if (!el) return;
    const start = activeSession && activeSession.startedAt;
    const mins = start ? Math.round((Date.now() - start) / 60000) : null;
    const show = mins != null && mins >= 0 && mins <= 300;
    // Left open from an earlier day: say which day its sets are saved to.
    const oldDay = !show && !!activeSession && activeSession.date !== todayStr();
    el.classList.toggle('hidden', !show && !oldDay);
    if (show) el.textContent = `${Math.max(1, mins)} min`;
    else if (oldDay) el.textContent = friendlyDateLabel(activeSession.date);
}

const SESSION_PILL_CHECK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5 12.5 10 17 19 7"/></svg>';

// Planned workout (Dec 2026, "take 2"): the exercises are round pills in
// one row that scrolls sideways (same size whatever their state) (done = navy with a check and its sets, minutes for cardio,
// current = navy ring, others "2/4" sets), with "+ Add" at the end. Tapping another pill moves on; one
// left with sets to go is done too, and keeps its "2/4". Under them the current exercise
// gets its own heading: name, gear (Swap / Add / Remove), and its plan + "set 3 of 4" with dots. Replaced a
// hairline list with a checkbox and gear per row.
function renderSessionStrip() {
    const container = document.getElementById('log-session-strip');
    const exercises = getExercises();
    container.innerHTML = activeSession.exerciseIds.map((id, idx) => {
        const ex = exercises.find(e => e.id === id);
        const name = ex ? ex.name : '(removed)';
        const isCurrent = idx === activeSession.currentIndex;
        const isDone = !!activeSession.completed[idx];
        const target = sessionTargetFor(id);
        const done = sessionSetsDone(id);
        const count = target ? `${Math.min(done, target.sets.length)}/${target.sets.length}` : (done ? String(done) : '');
        const mins = isDone && ex && ex.category === getCardioCategory() ? sessionExerciseMinutes(idx) : null;
        const cls = `session-ex-pill${isCurrent ? ' current' : ''}${isDone ? ' done' : ''}`;
        return `<button type="button" class="${cls}" data-idx="${idx}">${isDone ? SESSION_PILL_CHECK : ''}<span>${escapeHtml(name)}</span>${mins ? `<small class="session-ex-time">${mins.ex} min</small>` : (count ? `<small>${count}</small>` : '')}</button>`;
    }).join('') + '<button type="button" class="session-ex-pill session-add-pill" id="session-add-btn">+ Add</button>';

    // Tapping another exercise = moving on (no checkbox to tick).
    container.querySelectorAll('.session-ex-pill[data-idx]').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.dataset.idx, 10);
            if (idx === activeSession.currentIndex) return;
            checkOffMovedOnFrom(idx);
            jumpToSessionIndex(idx);
        });
    });
    document.getElementById('session-add-btn').addEventListener('click', () => openSessionPicker('add'));
    // One row that scrolls sideways: keep the current exercise in view.
    const cur = container.querySelector('.session-ex-pill.current');
    if (cur) {
        const left = cur.offsetLeft - container.offsetLeft;
        if (left < container.scrollLeft || left + cur.offsetWidth > container.scrollLeft + container.clientWidth) {
            container.scrollLeft = Math.max(0, left - 16);
        }
    }

    renderSessionExerciseHead();

    document.getElementById('log-session-title').textContent = activeSession.planName;
    renderSessionStartedLine();

    syncSessionFinishRow();
}

// "Finish Workout" under the set form once every exercise is checked off, so
// it never moves the boxes above it. "Next up" has its own.
function syncSessionFinishRow() {
    const show = detailInSession() && activeSession.completed.every(c => c)
        && document.getElementById('session-next-up').classList.contains('hidden');
    document.getElementById('session-finish-row').classList.toggle('hidden', !show);
}

// Moving on to another exercise skips the sets that are left: one logged set is
// enough to be done (Dec 27, Joseph's ask). A superset is left as a pair, and
// going between its two leaves both open.
function checkOffMovedOnFrom(nextIdx) {
    const { exerciseIds, currentIndex } = activeSession;
    const pair = supersetWith(exerciseIds, exerciseIds[currentIndex], sessionToolsFor);
    const pairIdx = pair ? exerciseIds.indexOf(pair) : -1;
    if (nextIdx === pairIdx) { checkOffCurrentIfLogged(); return; }
    [currentIndex, pairIdx].forEach(i => {
        if (i >= 0 && !activeSession.completed[i] && sessionSetsDone(exerciseIds[i])) setSessionDone(i, true);
    });
}

// Without moving on (Finish, which can still be cancelled): only with all its sets in.
function checkOffCurrentIfLogged() {
    const idx = activeSession.currentIndex;
    if (!activeSession.completed[idx] && sessionSetsLeft(activeSession.exerciseIds[idx]) === 0) setSessionDone(idx, true);
}

function renderSessionExerciseHead() {
    const head = document.getElementById('session-ex-head');
    const idx = activeSession.currentIndex;
    const id = activeSession.exerciseIds[idx];
    const ex = getExercises().find(e => e.id === id);
    const isDone = !!activeSession.completed[idx];
    const target = sessionTargetFor(id);
    const done = sessionSetsDone(id);
    let sub = '';
    if (target) {
        const n = target.sets.length;
        const where = done >= n ? `${n} of ${n} sets` : `set ${done + 1} of ${n}`;
        const dots = `<span class="session-set-dots" aria-hidden="true">${target.sets.map((st, i) => `<i class="${i < done ? 'done' : ''}${st.warmup ? ' warm' : ''}"></i>`).join('')}</span>`;
        sub = `${escapeHtml(planTargetSummary(target))} · ${where}${dots}`;
    } else if (done) {
        sub = `${done} set${done === 1 ? '' : 's'} logged`;
    }
    const pair = supersetWith(activeSession.exerciseIds, id, sessionToolsFor);
    if (pair) sub += `<span class="session-ex-pair">Superset with ${escapeHtml((getExercises().find(e => e.id === pair) || {}).name || '')}</span>`;
    head.innerHTML = `
        <div class="session-ex-head-row">
            <h2>${escapeHtml(ex ? ex.name : '(exercise removed)')}</h2>
            <button type="button" class="session-row-gear" id="session-current-swap" title="Swap exercise" aria-label="Swap ${escapeHtml(ex ? ex.name : 'this exercise')}">${ICON_SWAP}</button>
            <button type="button" class="session-row-gear" id="session-current-gear" title="Exercise options" aria-label="Exercise options">${SESSION_GEAR_ICON}</button>
        </div>
        ${sub ? `<div class="session-ex-sub">${sub}</div>` : ''}`;

    document.getElementById('session-current-swap').addEventListener('click', swapCurrentExercise);
    document.getElementById('session-current-gear').addEventListener('click', async () => {
        const session = activeSession;
        const pick = await chooseSheet(ex ? ex.name : 'Removed exercise', [
            { value: 'add', label: 'Add Exercise' },
            { value: 'remove', label: 'Remove Exercise', danger: true },
        ]);
        if (!pick || activeSession !== session || !detailInSession()) return;
        if (pick === 'remove') removeCurrentFromSession();
        else openSessionPicker(pick);
    });
}

// The sets of an exercise's last day before this date, as { weight, reps,
// warmup? }: what each set is filled in from (Dec 2026). A failed set only
// gives its weight. skip (optional): dates that don't count.
function lastTimeSets(exerciseId, date, skip = []) {
    const logs = getLogs().filter(l => l.exerciseId === exerciseId && l.date < date && l.reps != null && !skip.includes(l.date));
    const day = logs.reduce((max, l) => (l.date > max ? l.date : max), '');
    return logs.filter(l => l.date === day).sort((a, b) => (a.set || 0) - (b.set || 0)).map(l => {
        const set = { weight: l.weight ?? null, reps: l.failed ? null : l.reps };
        if (isWarmupSet(l)) set.warmup = true;
        return set;
    });
}

// Planned sets during a workout. Targets are read live from the plan (not
// copied into the session). An exercise with none planned (or swapped or
// added mid-workout) aims for the sets you did last time (fromLast), and one
// never done before for NEW_EXERCISE_SETS blank ones (firstTime). Sets done = that exercise's sets logged in
// this workout; the Set N counter goes on from an earlier one the same day.
const NEW_EXERCISE_SETS = 3;
function sessionTargetFor(exerciseId) {
    const ex = activeSession && getExercises().find(e => e.id === exerciseId);
    if (!activeSession || (ex && ex.category === getCardioCategory())) return null;
    const plan = activeSession.planId ? getPlans().find(p => p.id === activeSession.planId) : null, planned = planTargetFor(plan, exerciseId);
    // A program day: the week type (Build / Push / Off / Test...) reshapes it.
    const inProgram = activeSession.program && typeof programSessionTarget === 'function';
    // Any other workout while a program runs: its reps, where you typed none.
    const target = inProgram ? programSessionTarget(activeSession.program, exerciseId, planned)
        : planned || (plan ? programDefaultTarget({ ...plan, exerciseIds: activeSession.exerciseIds }, exerciseId, true) : null);
    if (target) return target;
    // A deload is lighter on purpose, so it isn't what to repeat next.
    const sets = lastTimeSets(exerciseId, activeSession.date, inProgram ? programDeloadDates(activeSession.program) : []);
    if (!sets.length && !ex) return null; // deleted from the list
    const last = sets.length ? { unit: 'lb', sets, fromLast: true }
        : { unit: 'lb', sets: Array.from({ length: NEW_EXERCISE_SETS }, () => ({ weight: null, reps: null })), fromLast: true, firstTime: true };
    return inProgram ? programSessionTarget(activeSession.program, exerciseId, last) : last;
}

// Its rest time and superset, also when no sets are planned.
function sessionToolsFor(exerciseId) {
    if (!activeSession) return null;
    if (activeSession.program && typeof programSessionTools === 'function') return programSessionTools(activeSession.program, exerciseId);
    return activeSession.planId ? planTargetRaw(getPlans().find(p => p.id === activeSession.planId), exerciseId) : null;
}

// Only this workout's own sets, so a second one the same day starts fresh.
function sessionSetsDone(exerciseId) {
    return sessionLogs(activeSession).filter(l => l.exerciseId === exerciseId && l.date === activeSession.date).length;
}

// Sets still to do; null when nothing says how many (cardio)
// and none is logged yet.
function sessionSetsLeft(exerciseId) {
    const target = sessionTargetFor(exerciseId), done = sessionSetsDone(exerciseId);
    if (!target) return done ? 0 : null;
    return Math.max(0, target.sets.length - done);
}

// Last time's set for each of these planned sets, warmup to warmup and the 2nd
// working set to the 2nd working set; undefined where there was none.
function matchLastSets(sets, last) {
    const left = { true: last.filter(s => s.warmup), false: last.filter(s => !s.warmup) };
    return sets.map(s => left[!!s.warmup].shift());
}

// Fills the log form for the current Set N: from the planned set in a
// workout, otherwise from the same set last time (a plan's blanks too, warmup
// to warmup). Weight goes in as a value, reps as the grey suggestion, and RPE
// 1 is marked for a warmup. Go heavier or lighter than last time and the form
// keeps your numbers instead; past the last set it carries over as always.
function fillLogFormForSet(exerciseId) {
    const inSession = detailInSession();
    const date = inSession ? activeSession.date : document.getElementById('log-date').value;
    let n = parseInt(document.getElementById('log-set-number').value, 10) || 1;
    // Set 5 of the day is set 1 here when 4 of them were an earlier workout's.
    if (inSession) {
        const mine = new Set(sessionLogs(activeSession).map(l => l.id));
        n -= getLogs().filter(l => l.exerciseId === exerciseId && l.date === date && !mine.has(l.id)).length;
        n = Math.max(1, n);
    }
    const target = inSession ? sessionTargetFor(exerciseId) : null;
    const plan = target && !target.fromLast ? target : null;
    const planned = plan ? plan.sets[n - 1] : null;
    if (plan && !planned) return;

    const last = target && target.fromLast && !target.firstTime ? target.sets : lastTimeSets(exerciseId, date);
    const matched = plan ? matchLastSets(plan.sets, last) : last;
    const lastFor = k => matched[k - 1];
    let from = lastFor(n);
    const setNumber = parseInt(document.getElementById('log-set-number').value, 10) || 1;
    const before = getLogs().filter(l => l.exerciseId === exerciseId && l.date === date && (l.set || 0) < setNumber)
        .sort((a, b) => (a.set || 0) - (b.set || 0)).pop();
    const beforeLast = lastFor(n - 1);
    const plannedWeight = planned ? resolvePlannedWeight(plan, planned, exerciseId) : null;
    if (plannedWeight == null && from && before && beforeLast) {
        // Coming off a warmup, only a weight past the working one counts as your own.
        const ownWeight = beforeLast.warmup && !from.warmup ? before.weight > from.weight : (before.weight ?? null) !== beforeLast.weight;
        if (ownWeight) from = undefined;
    }

    const weight = document.getElementById('log-weight');
    if (plannedWeight != null) weight.value = plannedWeight;
    else if (from) weight.value = from.weight ?? '';
    else if (planned && planned.warmup) weight.value = ''; // no warmup last time: not the working weight
    if (planned && planned.reps != null) setLogRepsSuggestion(planReps(planned));
    else if (from) setLogRepsSuggestion(from.reps);
    setLogRpe((planned || from || {}).warmup ? RPE_WARMUP : null);
}

function jumpToSessionIndex(idx) {
    if (idx < 0 || idx >= activeSession.exerciseIds.length) return;
    activeSession.currentIndex = idx;
    saveActiveSession(activeSession);
    renderSessionStrip();
    populateDetailView(activeSession.exerciseIds[idx]);
}

// "Next up": once every planned set of the current exercise is logged, the
// set form gives way to "<Exercise> done" and a big "Next: <name>" button
// (first unchecked exercise after this one, wrapping around), or "Finish
// Workout" when everything is checked. "Log another set" brings the form
// back for a bonus set.
function nextUndoneSessionIndex() {
    const n = activeSession.exerciseIds.length;
    for (let k = 1; k < n; k++) {
        const idx = (activeSession.currentIndex + k) % n;
        if (!activeSession.completed[idx]) return idx;
    }
    return -1;
}

function renderSessionNextUp() {
    const curId = activeSession.exerciseIds[activeSession.currentIndex];
    const exById = Object.fromEntries(getExercises().map(e => [e.id, e]));
    const target = sessionTargetFor(curId);
    document.getElementById('session-next-done-name').textContent = `${exById[curId]?.name || 'Exercise'} done`;
    document.getElementById('session-next-done-summary').textContent = target ? planTargetSummary(target) : '';
    const nextIdx = nextUndoneSessionIndex();
    const btn = document.getElementById('session-next-btn');
    const planLine = document.getElementById('session-next-plan');
    if (nextIdx >= 0) {
        const nextId = activeSession.exerciseIds[nextIdx];
        btn.innerHTML = `Next: ${escapeHtml(exById[nextId]?.name || '(removed)')} ${ICON_ARROW_RIGHT}`;
        btn.dataset.idx = nextIdx;
        const nextTarget = sessionTargetFor(nextId);
        planLine.textContent = nextTarget ? `${planTargetSummary(nextTarget)}${nextTarget.firstTime ? '' : nextTarget.fromLast ? ' last time' : ' planned'}` : '';
    } else {
        btn.textContent = 'Finish Workout';
        btn.dataset.idx = '-1';
        planLine.textContent = '';
    }
    document.getElementById('log-set-form').classList.add('hidden');
    document.getElementById('session-next-up').classList.remove('hidden');
    syncSessionFinishRow();
}

function hideSessionNextUp() {
    document.getElementById('session-next-up').classList.add('hidden');
    document.getElementById('log-set-form').classList.remove('hidden');
    syncSessionFinishRow();
}

// Moving on from the current exercise (Next up, or ticking its checkbox):
// checks it off and opens the next unchecked one, or just checks it off
// when it was the last, so Finish Workout shows.
function moveOnFromSessionExercise(nextIdx) {
    if (!activeSession) return;
    // Moving on checks the finished exercise off, even if it was unchecked by hand.
    setSessionDone(activeSession.currentIndex, true);
    if (nextIdx >= 0) {
        jumpToSessionIndex(nextIdx);
        document.querySelector('main').scrollTop = 0;
    } else {
        saveActiveSession(activeSession);
        renderSessionStrip();
    }
}

const ICON_ARROW_RIGHT = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="13 6 19 12 13 18"/></svg>';

function initSessionNextUp() {
    document.getElementById('session-next-btn').addEventListener('click', e => {
        if (!activeSession) return;
        const idx = parseInt(e.currentTarget.dataset.idx, 10);
        moveOnFromSessionExercise(idx);
        if (idx < 0) finishSession();
    });
    document.getElementById('session-next-another').addEventListener('click', hideSessionNextUp);
}

// ---- swapping ----
// What an exercise is likely swapped for: your own from the same category, the same
// movement first, then done lately and starred. [{ id, name, sub }]
function likelySwaps(exerciseId, exclude = []) {
    const all = getExercises(), was = all.find(e => e.id === exerciseId);
    if (!was) return [];
    const move = exerciseMove(was.name), last = new Map();
    getLogs().forEach(l => { if (l.date > (last.get(l.exerciseId) || '')) last.set(l.exerciseId, l.date); });
    const recent = progAddDays(todayStr(), -90);
    const score = e => (move && exerciseMove(e.name) === move ? 8 : 0) + (last.has(e.id) ? 4 : 0) + (last.get(e.id) >= recent ? 2 : 0) + (e.favorite ? 1 : 0);
    return all.filter(e => e.id !== exerciseId && !exclude.includes(e.id) && e.category === was.category)
        .sort((a, b) => score(b) - score(a) || (last.get(b.id) || '').localeCompare(last.get(a.id) || '') || byExerciseName(a, b)).slice(0, 4)
        .map(e => ({ id: e.id, name: e.name, sub: last.has(e.id) ? lastDoneText(e.id, last.get(e.id)) : 'Not done yet' }));
}

// "Last 50 x 8, Nov 20": the best set of its last day.
function lastDoneText(exerciseId, date) {
    const sets = getLogs().filter(l => l.exerciseId === exerciseId && l.date === date && countsTowardStats(l) && l.reps > 0);
    const top = sets.reduce((m, l) => (!m || (l.weight || 0) > (m.weight || 0) ? l : m), null);
    const day = progMonthDay(date);
    return top ? `Last ${top.weight ? `${top.weight} \u00d7 ${top.reps}` : exerciseTimed(exerciseId) ? `${top.reps} sec` : calPlural(top.reps, 'rep')}, ${day}` : `Last done ${day}`;
}

function swapCurrentExercise() { openSessionPicker('swap'); }

// Under a change to the running workout: how long it lasts. In a program it carries
// on to the weeks after unless you say otherwise; a saved workout stays as it is.
function sayHowLong(session, was, now) {
    const name = programExName(now);
    if (!session.program) { showToast(`${escapeHtml(name)}, just for today`); return; }
    if (programHasUsually(session, now)) return; // back to what was there
    if (!programCarriesOn(session, now)) { showToast(`${escapeHtml(name)}, just for today`); return; }
    showActionToast(`${name} from now on`, 'Just Today', () => {
        // Only while it's still there: this workout, open or just finished.
        if (activeSession !== session || !session.exerciseIds.includes(now)) { showToast('That workout has changed since.'); return; }
        session.today = (session.today || []).filter(x => x.id !== now).concat({ id: now, was });
        saveActiveSession(session);
        showToast(`${escapeHtml(name)}, just for today`);
    });
}

// + Add / Swap during a workout: the pick page over the workout. It used to
// open between the pills and the set form.
function openSessionPicker(mode) {
    const current = getExercises().find(e => e.id === activeSession.exerciseIds[activeSession.currentIndex]);
    sessionPickerMode = mode;
    openPickPage('session-picker-panel', {
        title: mode === 'swap' ? `Swap ${current ? current.name : 'exercise'}` : 'Add exercise',
        exclude: activeSession.exerciseIds,
        single: mode === 'swap',
        swap: mode === 'swap' && current ? current.id : null,
        note: mode === 'swap' && current && activeSession.program && programSwapIsToday(activeSession, current.id) ? 'Your goal lift, so this is just for today.' : '',
        onPick: onSessionPickerPick,
        onCancel: closeSessionPicker,
    });
    document.getElementById('log-step-detail').classList.add('hidden');
}

function closeSessionPicker() {
    closePickPage('session-picker-panel');
    document.getElementById('log-step-detail').classList.remove('hidden');
}

function onSessionPickerPick(exerciseId) {
    const added = sessionPickerMode === 'add';
    let swapped = null;
    if (added) {
        activeSession.exerciseIds.push(exerciseId);
        activeSession.completed.push(false);
        if (activeSession.completedAt) activeSession.completedAt.push(null);
        takeLoggedSets([exerciseId]);
    } else {
        const was = activeSession.exerciseIds[activeSession.currentIndex];
        activeSession.exerciseIds[activeSession.currentIndex] = exerciseId;
        setSessionDone(activeSession.currentIndex, false);
        const here = activeSession.currentIndex;
        takeLoggedSets([exerciseId]);
        activeSession.currentIndex = here;
        if (activeSession.program) programSwapToday(activeSession, was, exerciseId);
        swapped = was;
    }
    saveActiveSession(activeSession);
    closeSessionPicker();
    renderSessionStrip();
    populateDetailView(activeSession.exerciseIds[activeSession.currentIndex]);
    if (added) {
        // It goes to the end of the row: show it there.
        const strip = document.getElementById('log-session-strip');
        strip.scrollLeft = strip.scrollWidth;
    }
    sayHowLong(activeSession, swapped, exerciseId);
}

async function removeCurrentFromSession() {
    const session = activeSession;
    const index = session.currentIndex;
    if (activeSession.exerciseIds.length <= 1) {
        const ok = await confirmSheet('End this workout?', 'This is its only exercise, so removing it ends the workout. Sets you logged stay saved.', 'Remove and End Workout');
        if (!ok || activeSession !== session) return;
        exitSessionMode();
        return;
    }
    const name = (getExercises().find(e => e.id === session.exerciseIds[index]) || {}).name || 'this exercise';
    const note = session.program && typeof programRemoveNote === 'function' ? programRemoveNote(session)
        : "It's only removed from today's workout. Your saved workout stays the same.";
    const ok = await confirmSheet(`Remove ${name}?`, note, 'Remove Exercise');
    if (!ok || activeSession !== session || session.currentIndex !== index) return;
    activeSession.exerciseIds.splice(activeSession.currentIndex, 1);
    activeSession.completed.splice(activeSession.currentIndex, 1);
    if (activeSession.completedAt) activeSession.completedAt.splice(activeSession.currentIndex, 1);
    if (activeSession.currentIndex >= activeSession.exerciseIds.length) {
        activeSession.currentIndex = activeSession.exerciseIds.length - 1;
    }
    saveActiveSession(activeSession);
    renderSessionStrip();
    populateDetailView(activeSession.exerciseIds[activeSession.currentIndex]);
}

// Rows that scroll sideways swipe on a phone but do nothing for a plain
// mouse, so let a mouse drag them. A real drag doesn't also tap a pill.
function initMouseDragScroll(el) {
    let startX = null, startLeft = 0, dragged = false;
    el.addEventListener('pointerdown', e => {
        dragged = false;
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        startX = e.clientX;
        startLeft = el.scrollLeft;
    });
    window.addEventListener('pointermove', e => {
        if (startX === null) return;
        const dx = e.clientX - startX;
        if (Math.abs(dx) > 5) dragged = true;
        if (dragged) el.scrollLeft = startLeft - dx;
    });
    ['pointerup', 'pointercancel'].forEach(type => window.addEventListener(type, () => { startX = null; }));
    el.addEventListener('click', e => {
        if (!dragged) return;
        dragged = false;
        e.preventDefault();
        e.stopPropagation();
    }, true);
}

// "Lateral Raise and Tricep Pushdown aren't done.", or '' when each has a set.
function sessionLeftText(session) {
    const left = session.exerciseIds.filter((id, i) => !session.completed[i] && !sessionSetsDone(id));
    if (!left.length) return '';
    if (left.length > 2) return `${left.length} of ${session.exerciseIds.length} exercises aren't done.`;
    const names = left.map(id => (getExercises().find(e => e.id === id) || {}).name || 'One exercise');
    return `${names.join(' and ')} ${left.length === 1 ? "isn't" : "aren't"} done.`;
}

// Finish with nothing logged. A program only counts it when you say so.
async function finishEmptySession() {
    const session = activeSession;
    const pick = await chooseSheet('Nothing logged yet', (session.program ? [{ value: 'count', label: 'Count It Anyway' }] : [])
        .concat({ value: 'end', label: session.program ? 'End Without Counting It' : 'End Workout', danger: true }), '', 'Keep Going');
    if (!pick || activeSession !== session) return;
    if (pick === 'count') finishSession(); else exitSessionMode();
}

// The back arrow. Nothing ends without saying so: Finish Later keeps the workout
// going, with a card for it on the Log tab.
async function leaveSession() {
    const session = activeSession;
    if (!session) return;
    const any = sessionLogs(session).length > 0, inProgram = !!session.program, choices = [];
    if (any) choices.push({ value: 'finish', label: inProgram ? 'Finish and Count It' : 'Finish Workout' });
    choices.push({ value: 'later', label: 'Finish Later' });
    if (!any || inProgram) choices.push({ value: 'end', label: any ? 'End Without Counting It' : 'End Workout', danger: true });
    const pick = await chooseSheet(`Leave ${session.planName}?`, choices, any ? sessionLeftText(session) || 'All done.' : 'Nothing logged yet.');
    if (!pick || activeSession !== session) return;
    if (pick === 'finish') finishSession();
    else if (pick === 'later') showWorkoutPane('log');
    else exitSessionMode();
}

// The workout under way, at the top of the Log tab.
function sessionContinueCardHtml() {
    const session = activeSession, at = session.completed[session.currentIndex] ? session.completed.indexOf(false) : session.currentIndex;
    const mins = Math.round((Date.now() - session.startedAt) / 60000);
    const since = mins >= 0 && mins <= 300 ? `${Math.max(1, mins)} min so far` : session.date !== todayStr() ? friendlyDateLabel(session.date) : 'Still open';
    let next = 'Every exercise is done';
    if (at >= 0) {
        const id = session.exerciseIds[at], target = sessionTargetFor(id), set = target && target.sets[sessionSetsDone(id)];
        const lb = set ? resolvePlannedWeight(target, set, id) : null;
        next = `Next: ${(getExercises().find(e => e.id === id) || {}).name || 'next exercise'}${set && set.reps ? `, ${lb != null ? `${lb} \u00d7 ${planRepsText(set)}` : `${planRepsText(set)} ${repsWord(id)}`}` : ''}`;
    }
    return `<div class="prog-card"><div class="prog-card-row"><div><div class="prog-card-title">${escapeHtml(session.planName || 'Workout')}</div>`
        + `<div class="prog-muted prog-small">${escapeHtml(since)}</div><div class="prog-muted prog-small">${escapeHtml(next)}</div></div>`
        + `<button type="button" class="primary-btn small-btn" data-session-continue>Continue</button></div></div>`;
}

function initSessionControls() {
    initMouseDragScroll(document.getElementById('log-session-strip'));
    initMouseDragScroll(document.getElementById('add-ex-pills'));

    document.querySelectorAll('#workout-subtabs .bg-option').forEach(btn => {
        btn.addEventListener('click', () => showWorkoutPane(btn.dataset.pane));
    });

    document.getElementById('log-session-exit').addEventListener('click', leaveSession);

    document.getElementById('session-finish-btn').addEventListener('click', finishSession);
    document.getElementById('tab-log').addEventListener('click', e => {
        if (e.target.closest('.log-finish')) finishDirectWorkout();
    });
    document.getElementById('session-summary-done').addEventListener('click', () => showWorkoutPane(summaryReturnPane));
    document.getElementById('session-summary-share').addEventListener('click', () => {
        if (lastShareSummary) openWorkoutSplash(lastShareSummary.session, lastShareSummary.summary);
    });

    // Finish any time; asks first when some exercises have no sets, or none do.
    document.getElementById('session-finish-link').addEventListener('click', async () => {
        if (!activeSession) return;
        checkOffCurrentIfLogged();
        saveActiveSession(activeSession);
        const session = activeSession;
        if (!sessionLogs(session).length) { finishEmptySession(); return; }
        const left = sessionLeftText(session);
        if (left && (!await confirmSheet('Finish this workout?', `${left} Sets you logged stay saved.`, 'Finish Workout', false) || activeSession !== session)) return;
        finishSession();
    });
    initSessionNextUp();
    initPickPage('session-picker-panel');
}

// A saved session, with what older ones lack filled in; null when there's none to show.
function readSavedSession() {
    const saved = getActiveSession();
    if (!saved || !Array.isArray(saved.exerciseIds) || !saved.exerciseIds.length) return null;
    if (!Array.isArray(saved.completed)) saved.completed = saved.exerciseIds.map(() => false);
    if (!saved.date) saved.date = todayStr();
    saved.currentIndex = Math.min(Math.max(saved.currentIndex || 0, 0), saved.exerciseIds.length - 1);
    return saved;
}

function resumeSessionIfAny() {
    activeSession = readSavedSession();
    if (activeSession) enterSessionMode();
    else showWorkoutPane('log');
}

// The workout in progress was changed on another device: follow it, so a
// workout finished there doesn't come back to life from this one. Our own
// saves land here too, but then nothing differs.
function followRemoteSession() {
    const text = itemText(getActiveSession() ?? null);
    const own = sessionSaves.lastIndexOf(text);
    sessionSaves = own < 0 ? [] : sessionSaves.slice(own + 1);
    if (sessionSaves.length) {
        // An earlier save of our own, with a newer one on its way: keep the newer.
        cloudData.activeSession = activeSession;
        return;
    }
    if (text === itemText(activeSession ?? null)) return;
    const had = activeSession;
    const wasShowing = !document.getElementById('log-session-view').classList.contains('hidden');
    const openExercise = had ? had.exerciseIds[had.currentIndex] : null;
    activeSession = readSavedSession();
    if (!wasShowing) return;
    if (!activeSession) {
        showWorkoutPane(had && had.program ? 'program' : 'plan');
        showToast('Workout ended on another device');
        return;
    }
    renderSessionStrip();
    // Leave the set form alone while it's still on the same exercise.
    const nowOpen = activeSession.exerciseIds[activeSession.currentIndex];
    if (nowOpen !== openExercise) populateDetailView(nowOpen);
}

// ============ PLAN WORKOUT TAB ============

// ---- Planned sets (optional targets per exercise) ----
// plan.targets = { [exerciseId]: { unit: 'lb' | 'pct', sets: [{ weight, reps, repsMax?, rpe?, warmup? }] } }
// Optional: plans saved before this existed (or exercises with nothing
// planned) have no entry and behave exactly as before - the log form just
// pre-fills from the last logged weight. `weight` is lb, or % of the
// exercise's recent best estimated 1RM when unit is 'pct' (so the plan moves
// up as you get stronger). `warmup: true` is only stored when on. A plan
// can't hold the same exercise twice (the picker hides added ones), so the
// exercise id is a safe key.
// A set can say how hard it should be instead of a weight: `rpe`, 1-5 as in the log
// (Dec 2026), and its reps can be a range: `reps` to `repsMax`. Its weight is worked
// out when the workout is done. In a program that's the usual way.
// From "More tools" (Dec 24), each only there when used: `add` (lb more every time the
// sets are all hit, addedWeight()) or unit 'pct' instead of an RPE; on a set `amrap` (as
// many as you can, "5+") or `drop` (a drop set, no reps); `rest` (seconds, for the rest
// timer) and `with` (the exercise it's a superset with, on the first of the two).
function planTargetFor(plan, exerciseId) {
    const t = planTargetRaw(plan, exerciseId);
    return t && t.sets.length ? t : null;
}
// With a rest time or superset on sets that aren't planned ("same as last time"): `sets` is empty.
function planTargetRaw(plan, exerciseId) {
    const t = plan && plan.targets ? plan.targets[exerciseId] : null;
    return t && Array.isArray(t.sets) && (t.sets.length || t.rest || t.with) ? t : null;
}

function exerciseOneRm(exerciseId) {
    const best = recentBestOneRmSet(exerciseId);
    return best && !exerciseTimed(exerciseId) ? setOneRepMax(best) : null;
}
// Holds (planks, hangs): its reps are seconds, everywhere in the app ("More tools").
function exerciseTimed(id) { return !!(getExercises().find(e => e.id === id) || {}).timed; }
const repsWord = id => (exerciseTimed(id) ? 'sec' : 'reps');

// lb for a planned set: fixed weight as-is, % of Max resolved against the
// current recent-best 1RM. null = nothing planned / no 1RM yet.
function resolvePlannedWeight(target, set, exerciseId) {
    if (!set) return null;
    if (set.drop) {
        const base = target.sets.slice(0, target.sets.indexOf(set)).filter(s => !s.drop).pop();
        const from = todaysWeight(exerciseId) ?? resolvePlannedWeight(target, base, exerciseId);
        return from ? roundToPlate(from * 0.8) || null : null;
    }
    if (target.add) return addedWeight(target, set, exerciseId);
    if (set.weight == null || set.weight === '') return recommendedWeight(target, set, exerciseId);
    if (target.unit !== 'pct') return set.weight;
    const oneRm = exerciseOneRm(exerciseId);
    return oneRm ? roundToPlate(oneRm * set.weight / 100) : null;
}

// A range counts as its middle: 8-12 is a weight and a suggestion for 10.
const planReps = s => (s.repsMax > s.reps ? Math.round((s.reps + s.repsMax) / 2) : s.reps);
const planRepsText = s => (s.drop ? 'drop' : s.amrap ? `${s.reps ?? '-'}+` : s.repsMax > s.reps ? `${s.reps}-${s.repsMax}` : `${s.reps ?? '-'}`);
const targetHasRpe = t => !!t && t.sets.some(s => s.rpe != null);
// Says how heavy by itself: an RPE, or a rule for the weight.
const targetHasRule = t => targetHasRpe(t) || (!!t && (!!t.add || t.unit === 'pct'));
// For reps at an RPE: what your max says you could do for the reps plus the ones left
// over (10 at RPE 3 is a weight you could do 13 times). Warmups before such sets climb
// from half your max. null without a max yet.
function recommendedWeight(target, set, exerciseId) {
    const oneRm = targetHasRpe(target) ? exerciseOneRm(exerciseId) : null;
    if (!oneRm) return null;
    if (set.rpe != null && set.reps > 0) {
        // Sets as long as the planned ones count in full here, or 12 reps of 8-12 would
        // come back lighter than you just did instead of heavier.
        const left = RPE_REPS_LEFT[set.rpe] ?? 5, top = Math.max(set.reps, set.repsMax || 0), maxReps = Math.max(RPE_MAX_REPS, top + left);
        const max = setOneRepMax(recentBestOneRmSet(exerciseId, Math.max(10, top), maxReps), maxReps);
        return roundToPlate(max / estimateOneRepMax(1, planReps(set) + left)) || null;
    }
    if (!set.warmup) return null;
    const warm = target.sets.filter(s => s.warmup), at = warm.indexOf(set);
    return roundToPlate(oneRm * (0.5 + (warm.length > 1 ? 0.2 * at / (warm.length - 1) : 0))) || null;
}

// The heaviest working set of an exercise so far in the workout under way.
function todaysWeight(exerciseId) {
    if (!activeSession) return null;
    return sessionLogs(activeSession).filter(l => l.exerciseId === exerciseId && l.date === activeSession.date && !isWarmupSet(l) && l.weight > 0)
        .reduce((m, l) => Math.max(m, l.weight), 0) || null;
}
// "+5 lb each time": last time's weight, and more when every set was hit (the top of a
// range counts). Missed 3 times in a row at one weight: 10% off. "Last time" is a day at
// about these reps, so a light day of the same exercise is a line of its own. Deloads
// don't count, and take 15% off. The first time it goes by your max, on the easy side.
function addedWeight(target, set, exerciseId) {
    if (set.warmup) {
        const warm = target.sets.filter(s => s.warmup), at = warm.indexOf(set), work = addedWeight(target, target.sets.find(s => !s.warmup && !s.drop) || {}, exerciseId);
        return work ? roundToPlate(work * (0.5 + (warm.length > 1 ? 0.25 * at / (warm.length - 1) : 0))) || null : null;
    }
    const now = todaysWeight(exerciseId);
    if (now) return now; // heavier or lighter today: the rest of the sets go along
    const work = target.sets.filter(s => !s.warmup && !s.drop), low = Math.min(...work.map(s => s.reps || 1)), high = Math.max(...work.map(s => Math.max(s.reps || 1, s.repsMax || 0)));
    const easy = new Set(getPrograms().flatMap(p => (typeof programDeloadDates === 'function' ? programDeloadDates(p) : []))), days = new Map();
    getLogs().forEach(l => {
        if (l.exerciseId !== exerciseId || isWarmupSet(l) || !(l.weight > 0) || easy.has(l.date) || (activeSession && l.date >= activeSession.date)) return;
        days.set(l.date, (days.get(l.date) || []).concat(l));
    });
    const times = [...days].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([, logs]) => {
        const sets = logs.sort((a, b) => (a.set || 0) - (b.set || 0)).slice(0, work.length), reps = sets.map(l => l.reps || 0).sort((a, b) => a - b), weight = Math.max(...sets.map(l => l.weight));
        return { weight, usual: reps[Math.floor(reps.length / 2)], hit: sets.length === work.length && sets.every((l, i) => !l.failed && l.weight === weight && l.reps >= Math.max(work[i].reps || 1, work[i].repsMax || 0)) };
    }).filter(x => x.usual >= low * 0.6 && (x.usual <= high * 1.5 || work.every(s => s.amrap)));
    let weight;
    if (!times.length) weight = recommendedWeight({ unit: 'lb', sets: [{ reps: low, rpe: 2 }] }, { reps: low, rpe: 2 }, exerciseId);
    else if (times[0].hit) weight = times[0].weight + target.add;
    else weight = times.length > 2 && times.slice(0, 3).every(x => !x.hit && x.weight === times[0].weight) ? roundToPlate(times[0].weight * 0.9) : times[0].weight;
    return weight ? (target.light ? roundToPlate(weight * 0.85) : weight) : null;
}

function plannedWeightLabel(target, w) {
    return target.unit === 'pct' ? `${w}%` : `${w}`;
}

// Short summary for a plan row: "2w + 3 x 5 @ 225", "3 x 6 @ 75%",
// "3 sets", or "225x5, 235x3, 245x1" when the working sets differ. weights: false
// leaves them out (a program has none, only "3 x 10 @ RPE 3").
function planTargetSummary(target, weights = true) {
    if (!target) return '';
    const warm = target.sets.filter(s => s.warmup);
    const work = target.sets.filter(s => !s.warmup && !s.drop), drops = target.sets.filter(s => s.drop).length;
    const parts = [];
    if (warm.length) parts.push(`${warm.length}w`);
    if (target.unit === 'pct') weights = true;
    if (work.length) {
        const all = key => work.every(s => (s[key] ?? null) === (work[0][key] ?? null)), { weight, reps, rpe } = work[0];
        const effort = target.rpeText || rpe;
        const lb = weights && work.some(s => s.weight != null), hard = targetHasRpe(target) && !lb;
        // "3 x 5+": the last one is as many as you can.
        const plus = work.slice(0, -1).every(s => !s.amrap) && work[work.length - 1].amrap, top = plus ? work[work.length - 1] : work[0];
        if (all('reps') && all('repsMax') && (plus || all('amrap')) && (!lb || all('weight')) && (!hard || all('rpe'))) {
            let str = reps != null ? `${work.length} \u00d7 ${planRepsText(top)}` : `${work.length} sets`;
            if (lb) str += ` @ ${plannedWeightLabel(target, weight)}`;
            else if (hard) str += ` @ RPE ${effort}`;
            parts.push(str);
        } else {
            const each = work.map(s => (lb ? `${s.weight != null ? plannedWeightLabel(target, s.weight) : '-'}\u00d7${planRepsText(s)}` : `${planRepsText(s)}${hard && !all('rpe') ? ` @ ${s.rpe ?? '-'}` : ''}`));
            const list = each.length > 4 ? `${each.slice(0, 3).join(', ')}, +${each.length - 3} more` : each.join(', ');
            parts.push(lb ? list : hard ? (all('rpe') ? `${list} @ RPE ${rpe}` : `RPE: ${list}`) : `${list} reps`);
        }
    }
    return parts.join(' + ') + (drops ? `, ${drops > 1 ? `${drops} drop sets` : 'drop set'}` : '');
}
// What "More tools" added, after the sets on an exercise's row; '' for most.
function planToolsText(t, pair) {
    if (!t) return '';
    return [t.add ? `, +${t.add} lb` : '', t.rest ? `, rest ${formatRestTimer(t.rest)}` : '', pair ? `, superset with ${programExName(pair)}` : ''].join('');
}
// The other one of a superset, or null. tools(id): that exercise's planTargetRaw().
function supersetWith(ids, id, tools) {
    const mine = tools(id);
    if (mine && ids.includes(mine.with)) return mine.with;
    return ids.find(x => x !== id && (tools(x) || {}).with === id) || null;
}

function planTotalSets(plan) {
    return plan.exerciseIds.reduce((n, id) => {
        const t = planTargetFor(plan, id);
        return n + (t ? t.sets.filter(s => !s.warmup).length : 0);
    }, 0);
}

// Plan list: one flat list of plain rows (star, name, category label). Tap a
// row to open it in place, one at a time, and change it right there: the same card
// as a workout in a program (programCardBodyHtml(), Joseph, Dec 24). It's saved as
// you go, there's no page for editing. Start is on every row.
let planListOpenId = null;

// Workouts aren't tied to a saved one in the log, so: the last day with most of its
// exercises (not just one of two). '' = never.
function planLastDone(plan) {
    const ids = new Set(plan.exerciseIds), days = new Map();
    getLogs().forEach(l => { if (ids.has(l.exerciseId)) days.set(l.date, (days.get(l.date) || new Set()).add(l.exerciseId)); });
    return [...days].reduce((m, [date, done]) => (date > m && done.size / ids.size > 0.5 ? date : m), '');
}

// The last days you trained, one for each different set of exercises, newest first:
// [{ date, ids }], ids in the order they were done.
function pastWorkoutDays(max) {
    const known = new Set(getExercises().map(e => e.id)), days = new Map(), seen = new Set(), out = [];
    [...getLogs()].sort((a, b) => a.id - b.id).forEach(l => {
        if (!known.has(l.exerciseId)) return;
        if (!days.has(l.date)) days.set(l.date, []);
        if (!days.get(l.date).includes(l.exerciseId)) days.get(l.date).push(l.exerciseId);
    });
    [...days].sort((a, b) => b[0].localeCompare(a[0])).forEach(([date, ids]) => {
        const key = [...ids].sort().join();
        if (out.length < max && !seen.has(key)) { seen.add(key); out.push({ date, ids }); }
    });
    return out;
}

// "Use a day you already did": rows that start a new workout from one.
let pastDaysAll = false;
function pastDaysHtml() {
    const days = pastWorkoutDays(pastDaysAll ? 12 : 4);
    if (!days.length) return '';
    const shown = pastDaysAll ? days : days.slice(0, 3);
    return `<div class="prog-sec">Use a day you already did</div><div class="prog-form-card past-days">` + shown.map(d =>
        `<button type="button" class="prog-choice" data-past-day="${d.date}"><span class="prog-choice-text"><span>${escapeHtml(/day$/.test(friendlyDateLabel(d.date)) ? friendlyDateLabel(d.date) : progShort(d.date))}</span><span class="prog-muted prog-small">${escapeHtml(programExNames(d.ids, 2))}</span></span>${ICON_CHEVRON}</button>`).join('')
        + (days.length > shown.length ? '<button type="button" class="prog-choice past-more" data-past-more>More days</button>' : '') + `</div>`;
}

function onPastDayClick(e, redraw) {
    const btn = e.target.closest('[data-past-day],[data-past-more]');
    if (!btn) return;
    if (!btn.dataset.pastDay) { pastDaysAll = true; redraw(); return; }
    const day = pastWorkoutDays(12).find(d => d.date === btn.dataset.pastDay);
    if (day) planAdd(day.ids);
}

function planCardHtml(p, exercises, categoryLabel = '', canDrag = false) {
    const fav = isFavoritePlan(p);
    const open = planListOpenId === p.id;
    const star = `<button type="button" class="icon-btn plan-fav-btn${fav ? ' fav-on' : ''}" data-fav="${p.id}" title="${fav ? 'Remove from favorites' : 'Add to favorites'}" aria-label="${fav ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${fav}">${ICON_STAR}</button>`;
    // The categories, unless the name says so already, and when it was last done.
    const last = planLastDone(p);
    const sub = [p.name.toLowerCase().includes(categoryLabel.toLowerCase().replace(/s$/, '')) ? '' : categoryLabel, last ? `Last done ${friendlyDateLabel(last).replace(/^(Today|Yesterday)$/, d => d.toLowerCase())}` : calPlural(p.exerciseIds.length, 'exercise')]
        .filter(Boolean).join(' - ');
    const key = `saved,${p.id}`, naming = open && programNaming === key;
    let body = '';
    if (open) {
        const text = id => {
            const t = planTargetFor(p, id);
            const more = planToolsText(planTargetRaw(p, id), supersetWith(programKnown(p.exerciseIds), id, x => planTargetRaw(p, x)));
            if (t) return planTargetSummary(t) + more;
            if ((exercises.find(e => e.id === id) || {}).category === getCardioCategory()) return '';
            const usual = programDefaultTarget(p, id);
            if (usual) return planTargetSummary(usual) + more;
            return (lastTimeSets(id, '9999').length ? 'Same as last time' : 'Not done yet') + more;
        };
        body = `<div class="prog-draft-open">${programCardBodyHtml('saved', key, programKnown(p.exerciseIds), [], text)}</div>`;
    }
    return `
    <div class="plan-item${open ? ' open' : ''}" data-drag-row="workout" data-plan-row="${p.id}">
        <div class="plan-item-head">
            ${star}
            ${naming ? programNameBoxHtml(key, p.name) : `<button type="button" class="plan-item-toggle" data-toggle="${p.id}" aria-expanded="${open}">
                <span class="plan-item-name${open ? ' open' : ''}">${escapeHtml(p.name)}<span class="plan-item-sub">${escapeHtml(sub)}</span></span>
                <span class="plan-item-chev${open ? ' open' : ''}">${ICON_CHEVRON}</span>
            </button>${open ? programPenHtml(key, p.name) + `<button type="button" class="icon-btn prog-pen" data-plan-share="${p.id}" title="Share" aria-label="Share ${escapeHtml(p.name)}">${ICON_SHARE}</button>` : ''}
            <button type="button" class="plan-start-link" data-start="${p.id}" aria-label="Start ${escapeHtml(p.name)}">Start</button>${canDrag ? dragHandleHtml(p.name) : ''}`}
        </div>${body}
    </div>`;
}

// Taps in the list. The open workout's own (exercises, sets, names) work as in a program.
function onPlanListClick(e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    const d = btn.dataset, container = document.getElementById('plan-list');
    if (d.pastDay || 'pastMore' in d) { onPastDayClick(e, renderPlanList); return; }
    if (document.activeElement.matches(PROGRAM_TYPING)) document.activeElement.blur(); // iPhone leaves it in the box
    const id = d.toggle || d.start || d.delete;
    if (!programTapSets(d, !!id || !btn.closest('.plan-item.open') || !!d.progExadd || !!d.progPen)) {
        if ('firstWorkout' in d) { planPickNew(); return; }
        if (d.fav) { toggleFavoritePlan(d.fav); return; }
        if (d.toggle) { planListOpenId = planListOpenId === id ? null : id; planInProgram = null; }
        else if (d.start) { switchTab('log'); startSessionFromPlan(id); return; }
        else if (d.delete) { deletePlan(id); return; }
        else if (d.planShare) { shareWorkout(d.planShare); return; }
        else if (d.progSetallgo) { programSetAllGo(d.progSetallgo); return; }
        else if (d.progExadd) { programAddExercises(d.progExadd); return; }
        else if (d.progSavecopy) { programSaveCopy(d.progSavecopy); return; }
        else if (d.savedExremove || d.savedExswap) {
            const { slot, id: ex } = programDraftKey(d.savedExremove || d.savedExswap);
            if (d.savedExremove) planRemoveExercise(slot, ex); else planSwapExercise(slot, ex);
            return;
        }
        else if (d.planScope) { planSetInProgram(d.planScope === 'both'); return; }
        else if (!d.progPen) return;
    }
    renderPlanList();
    if (d.progPen) programFocusName(container);
}

function deletePlan(id) {
    const plan = getPlans().find(p => p.id === id);
    if (!plan) return;
    // Programs built on it keep their own copy, so they go on as they were.
    const undoCopies = programKeepWorkout(plan);
    deleteWithUndo({
        get: getPlans, save: savePlans, id: plan.id, message: `${plan.name} deleted`,
        after: () => {
            if (getPlans().some(p => p.id === plan.id)) undoCopies();
            renderPlanList();
        },
    });
}

// ---- changing a saved workout ----
// The running program built on the workout that was just changed changes along, until
// "Just this workout" is picked under it: { id, progId, name, before, undo }.
let planInProgram = null;

// The card for a saved workout, as programCard() has it: a program of one day.
function planCard(id) {
    const saved = getPlans().find(p => p.id === id);
    if (!saved) return null;
    return { saved, d: { id, pattern: [id], liftIds: [], phases: [] }, wk: null, slot: 0, at: null, day: { exerciseIds: programKnown(saved.exerciseIds), planId: id, targets: saved.targets || {} }, name: saved.name };
}
// change(day) edits its exercises and sets.
function planChange(id, change, quiet) {
    const was = getPlans().find(p => p.id === id);
    if (!was) return false;
    const day = { exerciseIds: programKnown(was.exerciseIds), targets: { ...was.targets } };
    change(day);
    const next = { ...was, exerciseIds: day.exerciseIds };
    const targets = Object.fromEntries(Object.entries(day.targets).filter(([ex]) => day.exerciseIds.includes(ex)));
    if (Object.keys(targets).length) next.targets = targets; else delete next.targets;
    const prog = programUsingWorkout(was);
    if (prog && !(planInProgram && planInProgram.id === id)) planInProgram = { id, progId: prog.id, name: prog.name, before: was, undo: null };
    savePlans(getPlans().map(p => (p.id === id ? next : p)));
    if (!quiet) renderPlanList();
    return true;
}
function planRename(id, typed) {
    const name = typed.trim();
    if (name) savePlans(getPlans().map(p => (p.id === id ? { ...p, name } : p)));
}

function planInProgramHtml(id) {
    const x = planInProgram;
    if (!x || x.id !== id || (activeProgram() || {}).id !== x.progId) return '';
    const pill = (v, on, words) => `<button type="button" class="bg-option${on ? ' selected' : ''}" data-plan-scope="${v}" aria-pressed="${on}">${words}</button>`;
    return `<div class="button-group prog-pills prog-scope" role="group" aria-label="Where this counts">${pill('both', !x.undo, `In ${escapeHtml(x.name)} too`)}${pill('here', !!x.undo, 'Just this workout')}</div>`;
}
function planSetInProgram(both) {
    const x = planInProgram;
    if (!x || both === !x.undo) return;
    if (both) x.undo();
    x.undo = both ? null : programKeepWorkout(x.before, x.progId);
    renderPlanList();
}

function planRemoveExercise(id, ex) {
    const before = getPlans().find(p => p.id === id), sets = before && planTargetFor(before, ex);
    if (!planChange(id, day => { day.exerciseIds = day.exerciseIds.filter(x => x !== ex); })) return;
    showUndoToast(`${programExName(ex)} removed`, () => {
        planChange(id, day => {
            if (day.exerciseIds.includes(ex)) return;
            day.exerciseIds.splice(Math.min(before.exerciseIds.indexOf(ex), day.exerciseIds.length), 0, ex);
            if (sets) day.targets[ex] = sets;
        });
    });
}
function planSwapExercise(id, was) {
    const plan = getPlans().find(p => p.id === id);
    if (plan) programPickExercises({ title: `Swap ${programExName(was)}`, exclude: plan.exerciseIds, single: true, swap: was }, now => planChange(id, day => {
        const at = day.exerciseIds.indexOf(was);
        if (at >= 0 && !day.exerciseIds.includes(now)) day.exerciseIds[at] = now;
    }));
}

// ---- a new workout ----
// Tick its exercises, and it's saved, named after them. Returns the workout.
function planSaveNew(ids, name) {
    if (!ids.length) return null;
    const plans = getPlans(), label = name || planCategoryLabel({ exerciseIds: ids }, getExercises()), used = x => plans.some(p => p.name.toLowerCase() === x.toLowerCase());
    let free = label;
    for (let n = 2; !name && used(free); n++) free = `${label} ${n}`;
    const plan = { id: `plan-${Date.now()}`, name: free, exerciseIds: [...ids] };
    savePlans([...plans, plan]);
    return plan;
}
// In the list it opens with its name ready to type.
function planAdd(ids) {
    const plan = planSaveNew(ids), container = document.getElementById('plan-list');
    if (!plan) return;
    programCloseSets();
    planFilterFavorites = false;
    planFilterCategories.clear();
    planListOpenId = plan.id;
    programNaming = `saved,${plan.id}`;
    renderPlanFilterChips();
    renderPlanList();
    programFocusName(container, true);
}
function pickNewWorkout(done) {
    const ticked = [];
    programPickExercises({
        title: 'New workout', ticked,
        onPick: id => {
            const at = ticked.indexOf(id);
            if (at < 0) ticked.push(id); else ticked.splice(at, 1);
        },
    }, done);
}
function planPickNew() { pickNewWorkout(planAdd); }
// "+ New": from scratch, from a day you already did, or from a link someone sent.
async function planNew() {
    const days = getPlans().length ? pastWorkoutDays(3) : [];
    const pick = await chooseSheet('New workout', [{ value: 'pick', label: 'Pick Exercises' }]
        .concat(days.map(d => ({ value: d.date, label: `Copy ${friendlyDateLabel(d.date)}`, sub: programExNames(d.ids, 2) })), { value: 'link', label: 'Paste a Shared Link' }));
    if (pick === 'pick') planPickNew();
    else if (pick === 'link') pasteSharedWorkout();
    else if (pick) planAdd(days.find(d => d.date === pick).ids);
}

// A plan has no stored category - its group label is derived live from the
// categories of the exercises actually in it (in the order they were added),
// e.g. a plan with a Bench Press and a Lateral Raise groups under "Push", one
// mixing Push and Legs exercises groups under "Push + Legs". This can't go
// stale the way a manually-picked tag could.
function planCategoryLabel(plan, exercises) {
    const cats = [];
    plan.exerciseIds.forEach(id => {
        const ex = exercises.find(e => e.id === id);
        if (ex && !cats.includes(ex.category)) cats.push(ex.category);
    });
    return cats.length ? cats.join(' + ') : 'Uncategorized';
}

// Favorite plans: an optional `favorite: true` on the plan object, only
// present when on, so plans saved before this existed read as not favorite.
function isFavoritePlan(plan) {
    return plan.favorite === true;
}

function toggleFavoritePlan(planId) {
    // savePlans deletes whatever is left out, so write back the full array.
    const plans = getPlans().map(p => {
        if (p.id !== planId) return p;
        const next = { ...p };
        if (isFavoritePlan(p)) delete next.favorite;
        else {
            next.favorite = true;
            // Once you've put them in your own order, a new star goes to the top of it.
            if (p.place != null) next.place = Math.min(...getPlans().map(x => x.place ?? 0)) - 1;
        }
        return next;
    });
    savePlans(plans);
    renderPlanList();
}

// "Favorites" chip in the plan toolbar. ANDed with the category chips:
// Favorites + Push = favorite plans that include a Push exercise.
let planFilterFavorites = false;

// Live filter for the plan picker: which categories are toggled on. Empty
// set means no filter - show everything. A plan matches if any of its
// exercises belong to a selected category (OR, not AND).
let planFilterCategories = new Set();

function planMatchesFilter(plan, exercises) {
    if (planFilterFavorites && !isFavoritePlan(plan)) return false;
    if (planFilterCategories.size === 0) return true;
    return plan.exerciseIds.some(id => {
        const ex = exercises.find(e => e.id === id);
        return ex && planFilterCategories.has(ex.category);
    });
}

function renderPlanFilterChips() {
    const container = document.getElementById('plan-filter-chips');
    const categories = getCategories();
    // Drop any selected filter for a category that no longer exists (renamed/deleted).
    [...planFilterCategories].forEach(cat => {
        if (!categories.includes(cat)) planFilterCategories.delete(cat);
    });
    const favChip = `<button type="button" class="bg-option fav-chip${planFilterFavorites ? ' selected' : ''}" data-fav-filter="1">${ICON_STAR}Favorites</button>`;
    container.innerHTML = favChip + categories.map(cat =>
        `<button type="button" class="bg-option${planFilterCategories.has(cat) ? ' selected' : ''}" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
    ).join('');
    container.querySelector('[data-fav-filter]').addEventListener('click', () => {
        planFilterFavorites = !planFilterFavorites;
        renderPlanFilterChips();
        renderPlanList();
    });
    container.querySelectorAll('.bg-option[data-cat]').forEach(btn => {
        btn.addEventListener('click', () => {
            const cat = btn.dataset.cat;
            if (planFilterCategories.has(cat)) planFilterCategories.delete(cat);
            else planFilterCategories.add(cat);
            renderPlanFilterChips();
            renderPlanList();
        });
    });
}

// Filters show once there's more than one plan to choose between. Clears any
// filter left on so it can't hide a plan unseen.
const PLAN_FILTER_MIN = 2;
function syncPlanFilterVisibility() {
    const show = getPlans().length >= PLAN_FILTER_MIN;
    document.getElementById('plan-filter-chips').classList.toggle('hidden', !show);
    if (!show && (planFilterFavorites || planFilterCategories.size)) {
        planFilterFavorites = false;
        planFilterCategories.clear();
        renderPlanFilterChips();
    }
}

function renderPlanList() {
    const container = document.getElementById('plan-list');
    const allPlans = getPlans();
    const exercises = getExercises();
    syncPlanFilterVisibility();
    if (allPlans.length === 0) {
        container.innerHTML = `<div class="plan-empty"><h2>Build your first workout</h2><p class="prog-muted">Save it once, then start it with one tap.</p><button type="button" class="primary-btn" data-first-workout>Pick Exercises</button></div>${pastDaysHtml()}`;
        return;
    }

    const plans = allPlans.filter(p => planMatchesFilter(p, exercises));
    if (plans.length === 0) {
        container.innerHTML = planFilterFavorites && planFilterCategories.size === 0
            ? '<p class="no-data">No favorites yet. Tap the star on a workout.</p>'
            : '<p class="no-data">No workouts match the selected filter.</p>';
        return;
    }

    // Typing in it goes on: it's drawn again once the box is left.
    if (dragRowBusy || (container.contains(document.activeElement) && document.activeElement.matches(PROGRAM_TYPING))) return;
    redrawKeepingFocus(container, plansInOrder(plans, exercises).map(p => planCardHtml(p, exercises, planCategoryLabel(p, exercises), plans.length > 1)).join(''));
    programWireSets(container);
}

// One flat list - no group headers. Each plan's category label ("Push", "Push +
// Legs") sits right after its name instead. Once one has been dragged they're in
// your order (`place`), new ones last; until then favorites come first, then by
// label and name so same-category plans stay together.
function plansInOrder(plans, exercises) {
    const labelOf = new Map(plans.map(p => [p.id, planCategoryLabel(p, exercises)]));
    return [...plans].sort((a, b) =>
        ((a.place ?? Infinity) === (b.place ?? Infinity) ? 0 : (a.place ?? Infinity) - (b.place ?? Infinity)) ||
        (isFavoritePlan(b) - isFavoritePlan(a)) ||
        labelOf.get(a.id).localeCompare(labelOf.get(b.id)) || a.name.localeCompare(b.name));
}

// With a filter on, the ones shown trade places and the rest stay put.
function movePlan(from, to) {
    const exercises = getExercises(), all = plansInOrder(getPlans(), exercises);
    const shown = all.filter(p => planMatchesFilter(p, exercises)), moved = movedInList(shown, from, to);
    const order = all.map(p => (shown.includes(p) ? moved.shift() : p).id);
    savePlans(getPlans().map(p => ({ ...p, place: order.indexOf(p.id) })));
}

function parsePlanNum(v) {
    if (v === '' || v == null) return null;
    const n = parseFloat(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
}

// An exercise with no numbers of its own does the same sets as last time.
// Opening it starts from 1 blank warmup + 3 blank working sets with suggested
// numbers in grey, marked auto until something is changed: an auto one isn't
// saved, so just looking doesn't pin anything.
function blankTarget() {
    const blank = () => ({ weight: null, reps: null });
    return { unit: 'lb', sets: [{ ...blank(), warmup: true }, blank(), blank(), blank()], auto: true };
}

// The grey numbers in the set rows: week = what the program's week asks for
// (programSuggestSets()); without one, a regular set.
const PLAN_SUGGEST_REGULAR = { warm: [50, 5], work: [[75, 5, 4]] }; // [% of max, reps, RPE]
// Converting lb <-> % of Max (now only used to open old % plans in lb)
// converts the typed weights through the
// exercise's recent best 1RM when there is one; otherwise they're cleared.
function setEditorTargetUnit(exerciseId, unit, t) {
    if (t.unit === unit) return;
    const oneRm = exerciseOneRm(exerciseId);
    t.sets.forEach(s => {
        if (s.weight == null) return;
        if (!oneRm) { s.weight = null; return; }
        s.weight = unit === 'pct' ? Math.round(s.weight / oneRm * 100) : roundToPlate(oneRm * s.weight / 100);
    });
    t.unit = unit;
}

// "+ Warmup": one more. Its weight comes later, half your max and up.
function addEditorWarmups(t) {
    t.sets.splice(t.sets.filter(s => s.warmup).length, 0, { weight: null, reps: null, warmup: true });
    t.sets.sort((a, b) => !!b.warmup - !!a.warmup);
    delete t.auto;
}

// "% Max" chip on the open exercise: shows the set log's % of Max chips
// under the sets. Tap a set, then a chip: it fills that set's weight
// (rounded to 5 lb) and estimated reps (8 for a warmup), then moves on to
// the next set, so ".6, .8, .8, .8" plans 1 warmup + 3 working sets.
// The chips only help pick a weight - sets are still stored in lb. An
// lb / % of Max switch came first and was dropped. Not persisted.
let planEditorPctOn = false;
let planEditorPickIdx = null;
let planEditorLastPct = null;

// Opening another exercise picks its first set with no weight yet.
function resetPlanEditorPick(t) {
    planEditorLastPct = null;
    if (!t || !t.sets.length) { planEditorPickIdx = null; return; }
    const firstBlank = t.sets.findIndex(s => s.weight == null);
    planEditorPickIdx = firstBlank >= 0 ? firstBlank : 0;
}

// % of the recent-best 1RM a planned set works out to, for the grey hint.
function plannedSetPercent(t, s, oneRm) {
    if (!oneRm || s.weight == null) return '';
    if (t.unit === 'pct') return `${s.weight}%`;
    // A weight that matches a chip reads as that chip's %, not the
    // 5 lb-rounded ratio (65 of an 80 max is the ".8" chip, not 81%).
    const chip = ONERM_PERCENTS.find(p => roundToPlate(oneRm * p / 100) === s.weight);
    return `${chip ?? Math.round(s.weight / oneRm * 100)}%`;
}

function suggestedRpeSets(sets, week) {
    const { warm, work } = week || PLAN_SUGGEST_REGULAR;
    let n = 0;
    return sets.map(s => {
        const [, reps, rpe, repsMax] = s.warmup ? warm : work[Math.min(n++, work.length - 1)];
        return s.warmup ? { reps } : { reps, rpe, repsMax };
    });
}

// Reps and an RPE for each set. weights: a saved workout can have your own weight too
// ("+ Weight"); left empty it's the one in grey, worked out from the RPE.
function planEditorSetRowsHtml(exerciseId, t, week, weights = false) {
    const pct = t.unit === 'pct', ruled = pct || !!t.add, own = weights;
    weights = (weights && !t.add) || pct;
    const oneRm = exerciseOneRm(exerciseId);
    const chips = weights && !pct && planEditorPctOn && !!oneRm;
    const grey = suggestedRpeSets(t.sets, week);
    if (weights && !pct) {
        const filled = { sets: t.sets.map((s, i) => ({ ...grey[i], ...Object.fromEntries(Object.entries(s).filter(([, v]) => v != null)), weight: null })) };
        const last = oneRm ? [] : matchLastSets(t.sets, lastTimeSets(exerciseId, '9999'));
        filled.sets.forEach((s, i) => { grey[i].weight = recommendedWeight(filled, s, exerciseId) ?? last[i]?.weight; });
    }
    let workNum = 0;
    const rows = t.sets.map((s, i) => {
        const label = s.warmup ? '<span class="plan-set-wtag">W</span>' : String(++workNum);
        let hint = '';
        if (pct && own) {
            const lb = resolvePlannedWeight(t, s, exerciseId);
            hint = lb != null ? `${lb} lb` : '';
        } else if (chips) {
            hint = plannedSetPercent(t, s, oneRm);
        }
        const box = (field, step) => `<input type="number" inputmode="${field.startsWith('reps') ? 'numeric' : 'decimal'}" step="${step}" class="plan-set-input" data-field="${field}" data-i="${i}" value="${s[field] ?? ''}" placeholder="${field === 'repsMax' && s.reps != null ? '' : field === 'rpe' && s.weight != null ? '-' : (field === 'rpe' && week?.rpeText) || (grey[i]?.[field] ?? (field === 'repsMax' ? '' : '-'))}" aria-label="Set ${i + 1} ${{ weight: 'weight', reps: 'reps', repsMax: 'reps, up to', rpe: 'RPE' }[field]}">`;
        const remove = `<button type="button" class="icon-btn danger-btn plan-set-remove" data-rm="${i}" title="Remove set" aria-label="Remove set">${ICON_X}</button>`;
        if (s.drop) return `<div class="plan-set-row plan-set-drop" data-pick="${i}"><span class="plan-set-label">${label}</span><span class="prog-muted prog-small">Drop set, as many as you can</span>${remove}</div>`;
        return `
        <div class="plan-set-row${chips && planEditorPickIdx === i ? ' picked' : ''}" data-pick="${i}">
            <button type="button" class="plan-set-label" data-warm="${i}" title="Tap to switch warmup / working" aria-label="Set ${i + 1}, ${s.warmup ? 'warmup' : 'working'}">${label}</button>
            ${weights ? box('weight', 'any') : ''}${s.warmup ? box('reps', '1') : `<span class="plan-set-range">${box('reps', '1')}<span aria-hidden="true">${s.amrap ? '+' : '-'}</span>${s.amrap ? '' : box('repsMax', '1')}</span>`}${ruled ? '' : s.warmup ? '<span></span>' : box('rpe', '1')}
            <span class="plan-set-lb">${hint}</span>
            ${remove}
        </div>`;
    }).join('');
    let chipRow = '';
    if (chips) {
        const picked = planEditorPickIdx != null ? t.sets[planEditorPickIdx] : null;
        chipRow = `<div class="plan-pct-chips">` + PERCENT_CHIPS.map(p => {
            const w = roundToPlate(oneRm * p / 100);
            const val = pct ? p : w;
            const sel = picked && picked.weight != null ? picked.weight === val : planEditorLastPct === p;
            return `<button type="button" class="log-percent-chip${sel ? ' selected' : ''}" data-pct="${p}"><span class="log-percent-pct">${p === 100 ? '1' : '.' + p / 10}<span class="log-percent-sep"> - </span></span>${w}</button>`;
        }).join('') + `</div>`;
    }
    return `
        <div class="plan-set-grid rpe-grid${weights ? ' with-weights' : ''}${chips || (pct && own) ? ' with-pct' : ''}${ruled ? ' no-rpe' : ''}">
            <div class="plan-set-row plan-set-headrow"><span class="plan-set-head"></span>${weights ? `<span class="plan-set-head">${pct ? '% of Max' : 'lb'}</span>` : ''}<span class="plan-set-head">${exerciseTimed(exerciseId) ? 'Seconds' : 'Reps'}</span>${ruled ? '' : '<span class="plan-set-head">RPE</span>'}<span></span><span></span></div>
            ${rows}
        </div>${chipRow}`;
}

// The boxes and buttons of planEditorSetRowsHtml().
// changed: called after each change to t. redraw: after one that changes the rows.
function wireSetRows(container, openId, t, redrawRows, changed = () => {}) {
    const redraw = () => { changed(); redrawRows(); };
    const pctToggle = container.querySelector('[data-pct-toggle]');
    if (pctToggle) pctToggle.addEventListener('click', () => {
        planEditorPctOn = !planEditorPctOn;
        if (planEditorPctOn) resetPlanEditorPick(t);
        redrawRows();
    });
    // Picking a set for the % chips: tap its row, or focus one of its boxes
    // (no re-render then, so the keyboard stays up).
    const pickRow = i => {
        planEditorPickIdx = i;
        container.querySelectorAll('.plan-set-row[data-pick]').forEach(r => r.classList.toggle('picked', parseInt(r.dataset.pick, 10) === i));
    };
    if (planEditorPctOn) {
        container.querySelectorAll('.plan-set-row[data-pick]').forEach(row => {
            row.addEventListener('click', e => {
                if (e.target.closest('button, input')) return;
                pickRow(parseInt(row.dataset.pick, 10));
            });
            row.querySelectorAll('input').forEach(inp => inp.addEventListener('focus', () => pickRow(parseInt(row.dataset.pick, 10))));
        });
    }
    container.querySelectorAll('.plan-pct-chips [data-pct]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (planEditorPickIdx == null || !t.sets[planEditorPickIdx]) return;
            const p = parseInt(btn.dataset.pct, 10);
            const s = t.sets[planEditorPickIdx];
            const oneRm = exerciseOneRm(openId);
            delete t.auto;
            s.weight = t.unit === 'pct' ? p : roundToPlate(oneRm * p / 100);
            s.reps = s.warmup ? 8 : presetRepsForPercent(p);
            planEditorLastPct = p;
            planEditorPickIdx = planEditorPickIdx + 1 < t.sets.length ? planEditorPickIdx + 1 : null;
            redraw();
        });
    });
    // Typing updates the state in place without a re-render, so the
    // keyboard stays up while moving between fields. The % of Max lb hint
    // is refreshed directly.
    const refreshHint = j => {
        const h = container.querySelectorAll('.plan-set-row[data-pick] .plan-set-lb')[j];
        if (!h || !h.offsetParent) return; // a program doesn't show it
        if (t.unit === 'pct') {
            const lb = resolvePlannedWeight(t, t.sets[j], openId);
            h.textContent = lb != null ? `${lb} lb` : '';
        } else if (planEditorPctOn) {
            h.textContent = plannedSetPercent(t, t.sets[j], exerciseOneRm(openId));
        }
    };
    // One number typed is the target, not the start of the grey range.
    const noGreyMax = j => { const el = container.querySelector(`.plan-set-input[data-field="repsMax"][data-i="${j}"]`); if (el) el.placeholder = ''; };
    container.querySelectorAll('.plan-set-input').forEach(input => {
        input.addEventListener('input', () => {
            const i = parseInt(input.dataset.i, 10);
            const s = t.sets[i];
            if (!s) return;
            const field = input.dataset.field;
            const prev = s[field];
            delete t.auto;
            s[field] = parsePlanNum(input.value);
            // Straight sets edit together: later working sets that still
            // match this set's old value (blank included) follow along.
            // One typed differently stops following.
            if (!s.warmup) {
                t.sets.forEach((other, j) => {
                    if (j <= i || other.warmup || other[field] !== prev) return;
                    other[field] = s[field];
                    const el = container.querySelector(`.plan-set-input[data-field="${field}"][data-i="${j}"]`);
                    if (el) el.value = s[field] ?? '';
                    if (field === 'reps') noGreyMax(j);
                    if (field === 'weight') refreshHint(j);
                });
            }
            if (input.dataset.field === 'weight') refreshHint(i);
            if (field === 'reps') noGreyMax(i);
            changed();
        });
    });
    container.querySelectorAll('[data-warm]').forEach(btn => {
        btn.addEventListener('click', () => {
            const s = t.sets[parseInt(btn.dataset.warm, 10)];
            delete t.auto;
            if (s.warmup) delete s.warmup; else s.warmup = true;
            redraw();
        });
    });
    container.querySelectorAll('[data-rm]').forEach(btn => {
        btn.addEventListener('click', () => {
            const i = parseInt(btn.dataset.rm, 10);
            t.sets.splice(i, 1);
            delete t.auto;
            if (planEditorPickIdx != null) {
                if (planEditorPickIdx > i) planEditorPickIdx--;
                if (planEditorPickIdx >= t.sets.length) planEditorPickIdx = null;
            }
            redraw();
        });
    });
    container.querySelector('[data-add-set]')?.addEventListener('click', () => {
        delete t.auto;
        // Copies the last set (as a working set) - the next one is usually the same.
        const lastSet = t.sets.filter(s => !s.drop).pop();
        t.sets.push(lastSet ? { weight: lastSet.weight, reps: lastSet.reps, ...(lastSet.rpe != null ? { rpe: lastSet.rpe } : {}), ...(lastSet.repsMax != null ? { repsMax: lastSet.repsMax } : {}) } : { weight: null, reps: null });
        if (planEditorPctOn) planEditorPickIdx = t.sets.length - 1;
        redraw();
    });
    container.querySelector('[data-warmups]')?.addEventListener('click', () => {
        addEditorWarmups(t);
        redraw();
    });
}

// Sets as they're saved; null when none are typed.
function cleanedTarget(t) {
    if (!t) return null;
    const more = { ...(t.rest ? { rest: t.rest } : {}), ...(t.with ? { with: t.with } : {}) };
    if (!t.sets.length || t.auto) return t.rest || t.with ? { unit: 'lb', sets: [], ...more } : null;
    const ruled = t.add || t.unit === 'pct';
    return {
        unit: t.unit === 'pct' ? 'pct' : 'lb',
        ...(t.add && t.unit !== 'pct' ? { add: t.add } : {}),
        ...more,
        sets: t.sets.map(s => {
            if (s.drop) return { weight: null, reps: null, drop: true };
            const set = { weight: s.weight ?? null, reps: s.reps ?? null };
            if (s.warmup) set.warmup = true;
            else if (s.amrap) set.amrap = true;
            if (!s.warmup && !ruled && s.rpe != null) set.rpe = Math.min(5, Math.max(1, Math.round(s.rpe)));
            if (s.reps != null && s.repsMax > s.reps && !s.amrap) set.repsMax = s.repsMax;
            return set;
        }),
    };
}

// A program week's planned sets as a saved workout keeps them: without the week they were typed for.
const copyPlanTargets = targets => JSON.parse(JSON.stringify(targets, (key, v) => (key === 'week' ? undefined : v)));

// "Save to my workouts" on a program's day: a copy under Workouts, with a name
// of its own. Returns the name, or null when cancelled.
async function saveCopyToWorkouts(name, exerciseIds, targets) {
    for (let typed = name; ;) {
        typed = await askName('Save to my workouts', typed);
        if (!typed) return null;
        const plans = getPlans();
        if (plans.some(p => p.name.toLowerCase() === typed.toLowerCase())) {
            await showAlert('Name already used', `You already have a workout called ${typed}. Give this one another name.`);
            continue;
        }
        const plan = { id: `plan-${Date.now()}`, name: typed, exerciseIds: [...exerciseIds] };
        if (Object.keys(targets).length) plan.targets = copyPlanTargets(targets);
        plans.push(plan);
        savePlans(plans);
        showToast(`${escapeHtml(typed)} saved to your workouts`);
        return typed;
    }
}

function initPlanTab() {
    initDragRows(document.getElementById('plan-list'), (from, to, row) => {
        if (row.dataset.dragRow === 'workout') movePlan(from, to);
        else {
            planChange(row.closest('[data-plan-row]').dataset.planRow, day => { day.exerciseIds = movedInList(day.exerciseIds, from, to); }, true);
        }
        renderPlanList();
    });
    document.getElementById('new-plan-btn').addEventListener('click', planNew);
    const list = document.getElementById('plan-list');
    list.addEventListener('click', onPlanListClick);
    programWireCards(list);
    initPickPage('plan-pick');
}

// ============ CATEGORY MANAGER (gear panel on the Log tab) ============

function renderCategoryManager() {
    const categories = getCategories();
    syncSetupWizardVisibility();
    // Nothing to rename/delete with zero categories: close the Edit panel so
    // the empty-state hint in the category list shows instead.
    if (categories.length === 0) document.getElementById('exercise-manager-panel').classList.add('hidden');
    syncLogCategoryGridVisibility();
    if (categories.length === 0) return;

    const container = document.getElementById('category-manager-list');
    const exercises = getExercises();
    const addCategoryBtnHtml = `<div class="button-group prog-pills gear-add-row"><button type="button" class="bg-option add-chip" id="add-category-btn">+ New Category</button></div>`;

    // Category settings is just rename/delete for the category itself now -
    // moving/renaming/deleting individual exercises lives in that category's
    // own exercise-list gear panel instead (renderExerciseListManagerPanel).
    container.innerHTML = addCategoryBtnHtml + categories.map(cat => {
        const exCount = exercises.filter(e => e.category === cat).length;
        return `
        <div class="exercise-row">
            <span>${escapeHtml(cat)} (${exCount})</span>
            <span class="exercise-row-actions">
                <button class="icon-btn rename-cat-btn" data-cat="${escapeHtml(cat)}" title="Rename" aria-label="Rename">${ICON_PENCIL}</button>
                <button class="icon-btn danger-btn delete-cat-btn" data-cat="${escapeHtml(cat)}" title="Delete" aria-label="Delete">${ICON_X}</button>
            </span>
        </div>`;
    }).join('');

    document.getElementById('add-category-btn').addEventListener('click', async () => {
        addCategoryFromPrompt(await askName('New category', '', 'Add'));
    });
    container.querySelectorAll('.rename-cat-btn').forEach(btn => {
        btn.addEventListener('click', () => renameCategory(btn.dataset.cat));
    });
    container.querySelectorAll('.delete-cat-btn').forEach(btn => {
        btn.addEventListener('click', () => deleteCategory(btn.dataset.cat));
    });
}

function addExercise(category, name) {
    if (!name) return;
    const exercises = getExercises();
    if (exercises.some(e => e.category === category && e.name.toLowerCase() === name.toLowerCase())) {
        showAlert('Name already used', 'This category already has an exercise with that name.');
        return;
    }
    exercises.push({ id: uniqueExerciseId(category, name), name, category });
    saveExercises(exercises);
    renderCategoryManager();
    refreshCategoryDependents();
}

async function deleteExercise(id) {
    const exercise = getExercises().find(e => e.id === id);
    if (!exercise) return;
    const logCount = getLogs().filter(l => l.exerciseId === id).length;
    // Its history goes too, so this one asks first.
    if (logCount > 0) {
        const sets = `${logCount} logged ${logCount === 1 ? 'set' : 'sets'}`;
        if (!await confirmSheet(`Delete ${exercise.name}?`, `This also deletes its ${sets}. You can't undo this.`, 'Delete Exercise')) return;
    }

    // Read again: a sync may have landed while the sheet was open.
    const index = getExercises().findIndex(e => e.id === id);
    if (index < 0) return;
    const plansWithIt = getPlans().filter(p => p.exerciseIds.includes(id));
    saveExercises(getExercises().filter(e => e.id !== id));
    if (logCount > 0) saveLogs(getLogs().filter(l => l.exerciseId !== id));
    savePlans(getPlans().map(p => ({ ...p, exerciseIds: p.exerciseIds.filter(exId => exId !== id) })));
    renderCategoryManager();
    refreshCategoryDependents();
    if (logCount > 0) return;

    showUndoToast(`${exercise.name} deleted`, () => {
        const current = [...getExercises()];
        if (current.some(e => e.id === id)) return;
        current.splice(Math.min(index, current.length), 0, exercise);
        saveExercises(current);
        savePlans(getPlans().map(p => {
            const old = plansWithIt.find(o => o.id === p.id);
            if (!old || p.exerciseIds.includes(id)) return p;
            const exerciseIds = [...p.exerciseIds];
            exerciseIds.splice(old.exerciseIds.indexOf(id), 0, id);
            return { ...p, exerciseIds };
        }));
        renderCategoryManager();
        refreshCategoryDependents();
    });
}

async function renameExercise(id) {
    const before = getExercises().find(e => e.id === id);
    if (before) setExerciseName(id, await askName('Rename exercise', before.name));
}
function setExerciseName(id, typed) {
    const name = (typed || '').trim(), exercises = getExercises(), exercise = exercises.find(e => e.id === id);
    if (!name || !exercise || name === exercise.name) return;
    if (exercises.some(e => e.category === exercise.category && e.id !== id && e.name.toLowerCase() === name.toLowerCase())) {
        showAlert('Name already used', 'This category already has an exercise with that name.');
        return;
    }

    // Only the display name changes; id stays the same, so all logged history stays linked.
    exercise.name = name;
    saveExercises(exercises);
    renderCategoryManager();
    refreshCategoryDependents();
}

function moveExercise(id, newCategory) {
    const exercises = getExercises();
    const exercise = exercises.find(e => e.id === id);
    if (!exercise) return;

    if (exercises.some(e => e.category === newCategory && e.id !== id && e.name.toLowerCase() === exercise.name.toLowerCase())) {
        showAlert('Already there', `${newCategory} already has an exercise named ${exercise.name}.`);
        return;
    }

    // Only the category field changes; logs reference the exercise id, not its category, so history is untouched.
    exercise.category = newCategory;
    saveExercises(exercises);
    renderCategoryManager();
    refreshCategoryDependents();
}

async function renameCategory(oldName) {
    const trimmed = await askName('Rename category', oldName);
    if (!trimmed || trimmed === oldName) return;
    const categories = getCategories();
    if (!categories.includes(oldName)) return;
    if (categories.some(c => c !== oldName && c.toLowerCase() === trimmed.toLowerCase())) {
        showAlert('Name already used', 'You already have a category with that name.');
        return;
    }

    saveCategories(categories.map(c => c === oldName ? trimmed : c));
    saveExercises(getExercises().map(e => e.category === oldName ? { ...e, category: trimmed } : e));
    if (oldName === getCardioCategory()) saveCardioCategory(trimmed);

    renderCategoryManager();
    refreshCategoryDependents();
}

function deleteCategory(cat) {
    const hasExercises = getExercises().some(e => e.category === cat);
    if (hasExercises) {
        showAlert(`${cat} isn't empty`, 'Move or delete its exercises first, then delete the category.');
        return;
    }
    const index = getCategories().indexOf(cat);
    if (index < 0) return;
    saveCategories(getCategories().filter(c => c !== cat));
    renderCategoryManager();
    refreshCategoryDependents();
    showUndoToast(`${cat} deleted`, () => {
        const current = [...getCategories()];
        if (current.some(c => c.toLowerCase() === cat.toLowerCase())) return;
        current.splice(Math.min(index, current.length), 0, cat);
        saveCategories(current);
        renderCategoryManager();
        refreshCategoryDependents();
    });
}

function refreshCategoryDependents() {
    renderLogCategoryStep();
    if (managedCategory) renderExerciseListManagerPanel(managedCategory);
    renderPlanFilterChips();
    renderPlanList();
}

function initExerciseManagerPanels() {
    document.getElementById('exercise-manager-gear-btn').addEventListener('click', () => {
        document.getElementById('exercise-manager-panel').classList.toggle('hidden');
        syncLogCategoryGridVisibility();
    });

    initSetupWizard();
    initAboutYou();
}

// ============ FIRST-RUN SETUP WIZARD ============
// Shown only while a user has zero categories. Reference data below is
// static and shared by everyone - it costs nothing per-user, since it's
// never written to Firestore.

const SHARED_SETUP_LEGS_ANTERIOR = ['Hack Squat', 'Incline Hack Squat', 'Decline Hack Squat', 'Quad Extension Machine', 'Bulgarian Split Squat'];
const SHARED_SETUP_LEGS_POSTERIOR = ['Hamstring Machine', 'Hip Thrust', 'Single Leg RDL', 'Single Leg Cable Kickback', 'Calf Raise'];

// One Legs category (it used to also add Legs (Anterior) and Legs
// (Posterior), which repeated the same exercises three times). Deadlift
// lives here only, not also under Pull / Back.
const SHARED_SETUP_LEGS = {
    'Legs': ['Squat', 'Deadlift', 'Leg Press', 'Lunges', ...SHARED_SETUP_LEGS_ANTERIOR, ...SHARED_SETUP_LEGS_POSTERIOR],
};

const SHARED_SETUP_CORE_CARDIO = {
    'Core': ['Crunches', 'Leg Raises (Flat)', 'Leg Raises (Hanging)', 'Cable Crunch'],
    'Cardio': ['Run', 'Walk', 'Rowing Machine', 'Stairmaster', 'Assault Bike', 'Swimming'],
};

const SETUP_TEMPLATES = {
    ppl: {
        categories: {
            'Push': ['Bench Press', 'Overhead Press', 'Incline Bench Press', 'Dumbbell Press', 'Chest Fly', 'Push-ups', 'Cable Crossover', 'Tricep Pushdown', 'Overhead Tricep Extension', 'Lateral Raise', 'Front Raise'],
            'Pull': ['Pull-ups', 'Barbell Row', 'Lat Pulldown', 'Seated Cable Row', 'Bicep Curl', 'Hammer Curl', 'Preacher Curl', 'Face Pulls', 'Shrugs'],
            ...SHARED_SETUP_LEGS,
            ...SHARED_SETUP_CORE_CARDIO,
        },
    },
    muscle: {
        categories: {
            'Chest': ['Bench Press', 'Incline Bench Press', 'Dumbbell Press', 'Chest Fly', 'Push-ups', 'Cable Crossover'],
            'Back': ['Pull-ups', 'Lat Pulldown', 'Barbell Row', 'Seated Cable Row'],
            'Shoulders': ['Overhead Press', 'Lateral Raise', 'Front Raise', 'Face Pulls', 'Shrugs'],
            'Arms': ['Bicep Curl', 'Hammer Curl', 'Tricep Pushdown', 'Overhead Tricep Extension', 'Preacher Curl'],
            ...SHARED_SETUP_LEGS,
            ...SHARED_SETUP_CORE_CARDIO,
        },
    },
};

// Wizard state lives in memory only until Done - nothing is written until
// then (except "About you", saved as each field changes). setupSkipped is
// "Start empty": per page load, so a reload with still no categories shows
// the wizard again.
let setupSkipped = false;
let setupWizardShown = false;
let setupStep = 'split'; // 'split' | 'exercises' | 'category' | 'about'
let setupLists = {};     // { [category]: [names shown on its page] }
let setupChecked = {};   // { [category]: Set of checked names }
let setupMoreOpen = {};  // { [category]: true once "More exercises" was tapped }
let setupOpenCat = null;

function isSetupWizardActive() {
    return getCategories().length === 0 && !setupSkipped;
}

// Called from renderCategoryManager() on every render. Only resets the
// wizard when it first appears, so a snapshot re-render mid-setup (e.g.
// after a profile field saves) doesn't throw the user back to step 1.
function syncSetupWizardVisibility() {
    const active = isSetupWizardActive();
    document.getElementById('tab-log').classList.toggle('setup-mode', active);
    document.getElementById('setup-wizard').classList.toggle('hidden', !active);
    if (active && !setupWizardShown) {
        setupStep = 'split';
        renderSetupWizard();
    }
    // Wizard just finished with categories made: first-time tour (tour.js).
    if (setupWizardShown && !active && getCategories().length && typeof tourAfterSetup === 'function') tourAfterSetup();
    setupWizardShown = active;
}

function setupCategoryNames() {
    return Object.keys(setupLists);
}

function startSetupTemplate(templateKey) {
    const cats = SETUP_TEMPLATES[templateKey].categories;
    setupLists = {};
    setupChecked = {};
    setupMoreOpen = {};
    Object.entries(cats).forEach(([cat, list]) => {
        setupLists[cat] = [...list];
        setupChecked[cat] = new Set(list);
    });
    setupStep = 'exercises';
    renderSetupWizard();
}

// Presets from exercise-presets.js for this category that aren't already
// in its starting list - shown unchecked under "More exercises".
function setupExtraPresets(cat) {
    const groups = presetGroupsForCategory(cat, cat === 'Cardio');
    const have = new Set(setupLists[cat].map(n => n.toLowerCase()));
    const extras = [];
    groups.forEach(g => (PRESET_EXERCISE_GROUPS[g] || []).forEach(n => {
        if (!have.has(n.toLowerCase()) && !extras.includes(n)) extras.push(n);
    }));
    return extras.sort((x, y) => x.localeCompare(y, undefined, { sensitivity: 'base', numeric: true }));
}

function setupCheckRowHtml(cat, name) {
    const on = setupChecked[cat].has(name);
    return `<button type="button" class="add-ex-row setup-check-row" data-name="${escapeHtml(name)}" aria-pressed="${on}"><span>${escapeHtml(name)}</span>${on ? ICON_ADDED_CIRCLE : '<span class="add-ex-circle setup-circle-off" aria-hidden="true"></span>'}</button>`;
}

function renderSetupWizard() {
    const steps = ['split', 'exercises', 'category', 'about'];
    steps.forEach(st => document.getElementById(`setup-step-${st}`).classList.toggle('hidden', st !== setupStep));
    // Dots: split = 1, exercises / a category's page = 2, about = 3.
    const dot = { split: 0, exercises: 1, category: 1, about: 2 }[setupStep];
    document.getElementById('setup-dots').classList.toggle('hidden', setupStep === 'category');
    document.querySelectorAll('#setup-dots i').forEach((d, i) => d.classList.toggle('on', i === dot));
    document.querySelector('main').scrollTop = 0;

    if (setupStep === 'exercises') {
        document.getElementById('setup-category-rows').innerHTML = setupCategoryNames().map(cat => {
            const n = setupChecked[cat].size;
            return `<button type="button" class="setup-row" data-cat="${escapeHtml(cat)}"><span class="setup-row-title">${escapeHtml(cat)}</span><span class="setup-row-count">${plural(n, 'exercise')}${ICON_CHEVRON}</span></button>`;
        }).join('');
    }
    if (setupStep === 'category') {
        const cat = setupOpenCat;
        document.getElementById('setup-category-title').textContent = cat;
        const names = [...setupLists[cat]].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: 'base', numeric: true }));
        let html = names.map(n => setupCheckRowHtml(cat, n)).join('');
        const extras = setupExtraPresets(cat);
        if (setupMoreOpen[cat]) {
            if (extras.length) html += `<div class="add-ex-section">More</div>` + extras.map(n => setupCheckRowHtml(cat, n)).join('');
        } else if (extras.length) {
            html += `<button type="button" class="add-ex-create setup-more-btn">${ICON_ADD_CIRCLE}<span>More exercises</span></button>`;
        }
        document.getElementById('setup-category-list').innerHTML = html;
    }
}

function confirmSetupWizard() {
    const categoriesToAdd = setupCategoryNames().filter(cat => setupChecked[cat].size > 0);
    const exercisesToAdd = [];
    categoriesToAdd.forEach(cat => {
        // Starting list order first, then any "More" picks.
        const ordered = [...setupLists[cat], ...setupExtraPresets(cat)].filter(n => setupChecked[cat].has(n));
        ordered.forEach(name => exercisesToAdd.push({ id: `${slugify(cat)}__${slugify(name)}`, name, category: cat }));
    });

    // Optional bodyweight from "About you" becomes today's weigh-in, so the
    // calorie goal can be seeded from it (computeMaintenanceCalories()).
    const weight = parseFloat(document.getElementById('setup-profile-weight').value);
    if (weight > 0) {
        const entries = getBodyweight();
        entries.push({ id: Date.now(), date: todayStr(), weight, comment: null });
        saveBodyweight(entries);
    }

    if (!categoriesToAdd.length) setupSkipped = true;
    saveCategories(categoriesToAdd);
    saveExercises(exercisesToAdd);
    renderCategoryManager();
    refreshCategoryDependents();
    syncLogCategoryGridVisibility();
}

// Sex/height feed computeMaintenanceCalories() on the Weight & Nutrition tab
// - asked on the wizard's optional last step (ids start with "setup-profile")
// and on Tools > Data > About you ("about"); saved as each field changes.
function initProfileFields(prefix) {
    document.querySelectorAll(`#${prefix}-sex-picker .bg-option`).forEach(btn => {
        btn.addEventListener('click', () => {
            const wasOn = btn.classList.contains('selected');
            showPickedSex(prefix, wasOn ? null : btn.dataset.sex);
            saveAboutYou({ sex: wasOn ? null : btn.dataset.sex });
        });
    });
    const saveHeight = () => {
        const ft = document.getElementById(`${prefix}-height-ft`).value;
        const inches = document.getElementById(`${prefix}-height-in`).value;
        saveAboutYou({ heightIn: (ft || inches) ? feetInchesToTotalInches(ft, inches) : null });
    };
    document.getElementById(`${prefix}-height-ft`).addEventListener('blur', saveHeight);
    document.getElementById(`${prefix}-height-in`).addEventListener('blur', saveHeight);
}

function showPickedSex(prefix, sex) {
    document.querySelectorAll(`#${prefix}-sex-picker .bg-option`).forEach(b => {
        b.classList.toggle('selected', b.dataset.sex === sex);
        b.setAttribute('aria-pressed', b.dataset.sex === sex);
    });
}

// Goals that are still the app's own estimate follow the change; numbers
// typed by hand stay.
function saveAboutYou(changes) {
    const old = getProfile();
    const profile = { ...old, ...changes };
    if ((profile.sex ?? null) === (old.sex ?? null) && (profile.heightIn ?? null) === (old.heightIn ?? null)) return;
    saveProfile(profile);
    const goals = getNutritionGoals();
    const calories = goals.estimated ? computeMaintenanceCalories() : null;
    if (calories == null || calories === goals.calorieTarget) return;
    saveNutritionGoals({ ...goals, ...estimatedGoals(calories) });
    showToast(`Calorie goal is now ${calories.toLocaleString()}`);
}

function initSetupWizard() {
    const go = step => { setupStep = step; renderSetupWizard(); };
    document.querySelectorAll('#setup-step-split .setup-chev').forEach(el => { el.outerHTML = ICON_CHEVRON; });
    document.querySelectorAll('.setup-template-btn').forEach(btn => {
        btn.addEventListener('click', () => startSetupTemplate(btn.dataset.template));
    });
    document.getElementById('setup-skip-btn').addEventListener('click', () => {
        setupSkipped = true;
        renderCategoryManager();
        syncLogCategoryGridVisibility();
        renderLogCategoryStep();
    });
    document.getElementById('setup-back-btn').addEventListener('click', () => go('split'));
    document.getElementById('setup-next-btn').addEventListener('click', () => {
        if (!setupCategoryNames().some(cat => setupChecked[cat].size > 0)) {
            showToast('Pick at least one exercise, or go Back and choose Start empty.');
            return;
        }
        go('about');
    });
    document.getElementById('setup-category-rows').addEventListener('click', e => {
        const row = e.target.closest('.setup-row[data-cat]');
        if (!row) return;
        setupOpenCat = row.dataset.cat;
        go('category');
    });
    document.getElementById('setup-category-back').addEventListener('click', () => go('exercises'));
    document.getElementById('setup-category-list').addEventListener('click', e => {
        if (e.target.closest('.setup-more-btn')) {
            setupMoreOpen[setupOpenCat] = true;
            renderSetupWizard();
            return;
        }
        const row = e.target.closest('.setup-check-row');
        if (!row) return;
        const set = setupChecked[setupOpenCat];
        const name = row.dataset.name;
        if (set.has(name)) set.delete(name); else set.add(name);
        const scroll = document.querySelector('main').scrollTop;
        renderSetupWizard();
        document.querySelector('main').scrollTop = scroll;
    });
    document.getElementById('setup-about-back').addEventListener('click', () => go('exercises'));
    document.getElementById('setup-done-btn').addEventListener('click', () => {
        document.activeElement?.blur?.(); // saves a height still being typed
        confirmSetupWizard();
    });
    initProfileFields('setup-profile');
}

// ============ WEIGHT & NUTRITION TAB ============
// Log/History are a sub-tab pair within this tab (#body-view-toggle), not
// separate top-level tabs - Log is one day at a time (nutrition.js), History
// is chart-only (no list view) with tap-a-point-to-manage instead, since with
// per-meal nutrition entries a flat list gets long fast.

function initBodyViewToggle() {
    const toggle = document.getElementById('body-view-toggle');
    toggle.querySelectorAll('.bg-option').forEach(btn => {
        btn.addEventListener('click', () => {
            toggle.querySelectorAll('.bg-option').forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            const isHistory = btn.dataset.view === 'history';
            document.getElementById('body-log-view').classList.toggle('hidden', isHistory);
            document.getElementById('body-history-view').classList.toggle('hidden', !isHistory);
            if (isHistory) {
                renderBodyCharts();
            }
        });
    });
}

function initNutritionMetric() {
    document.getElementById('nutrition-metric').addEventListener('click', e => {
        const btn = e.target.closest('[data-metric]');
        if (!btn) return;
        nutritionMetric = btn.dataset.metric;
        // A number never logged has no chart: don't let the page jump up.
        const chart = document.getElementById('nutrition-chart');
        chart.style.minHeight = `${chart.offsetHeight}px`;
        document.querySelectorAll('#nutrition-metric [data-metric]').forEach(b => {
            b.classList.toggle('selected', b === btn);
            b.setAttribute('aria-pressed', b === btn);
        });
        renderBodyCharts();
    });
}

function isBodyHistoryVisible() {
    return !document.getElementById('body-history-view').classList.contains('hidden');
}

// Tooltip content/actions for the tap-a-point charts below. Reuses the
// existing trend-chart tooltip (buildTrendChartHTML/wireTrendChart, shared
// with per-exercise trend charts) rather than a separate popover component.
function tooltipDeleteRowHtml(label, id) {
    return `
        <div class="tooltip-row">
            <span>${escapeHtml(label)}</span>
            <button type="button" class="tooltip-delete-btn" data-id="${id}" aria-label="Delete ${escapeHtml(label)}">${ICON_X}</button>
        </div>`;
}

// Range chips are static buttons (#log-history-range, #bodyweight-range,
// #nutrition-range); this just updates the label and selected state.
function syncChartRangeChip(key, id) {
    const btn = document.getElementById(id);
    btn.textContent = CHART_RANGE_LABELS[chartRanges[key]];
    btn.setAttribute('aria-label', `Time range: ${CHART_RANGE_LABELS[chartRanges[key]]}`);
    btn.classList.toggle('selected', chartRanges[key] !== 'all');
}

// The Weight and Nutrition charts, always drawn together: one time range and the
// same first and last day, so they line up. Tapping a day in one marks it in both.
const showBodyChartDay = {}; // each chart's show(), from wireTrendChart()
function renderBodyCharts() {
    const weights = computeBodyweightTrendPoints(), calories = computeNutritionTrendPoints(nutritionMetric);
    const shown = [...filterToChartRange(weights, chartRanges.body), ...filterToChartRange(calories, chartRanges.body)].map(p => p.date).sort();
    const dates = [shown[0], shown[shown.length - 1]];
    ['bodyweight-range', 'nutrition-range'].forEach(id => syncChartRangeChip('body', id));
    renderEnergyBalance();
    delete showBodyChartDay.weight;
    delete showBodyChartDay.nutrition;
    renderBodyweightChart(weights, dates);
    renderNutritionChart(calories, dates);
}

function renderBodyweightChart(all, dates) {
    const chartEl = document.getElementById('bodyweight-chart');
    const points = filterToChartRange(all, chartRanges.body);
    document.getElementById('bodyweight-range').classList.toggle('hidden', all.length === 0);
    if (all.length === 0) {
        chartEl.innerHTML = '<p class="no-data">No weigh-ins yet.</p>';
        return;
    }
    if (points.length === 0) {
        chartEl.innerHTML = '<p class="no-data">No weigh-ins in this range.</p>';
        return;
    }
    // A smooth trend line over the daily weigh-ins (water swings a pound or two
    // day to day), with the 7-day average big above it and how that moved this
    // week / over the range shown.
    const chartHtml = buildTrendChartHTML(points, { trendSpread: BODY_TREND_SPREAD, dates });
    chartEl.innerHTML = bodyweightHeadlineHtml(points) + chartHtml;
    // Tapping a day just labels its dot with the weight - no detail panel -
    // plus a small x beside the label to delete that weigh-in, with Undo.
    showBodyChartDay.weight = wireTrendChart(chartEl, { noPanel: true, onDelete: deleteBodyweightOnDate, onPick: (date, x) => showBodyChartDay.nutrition?.(date, x) });
}

function bodyweightHeadlineHtml(shown) {
    const points = addTrendValues(shown.map(p => ({ ...p })), 7);
    const last = points[points.length - 1];
    const dayNum = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
    // Trend a week before the latest point (the nearest point at or before it).
    // After a break in weigh-ins there is none: that change isn't "this week".
    const weekAgo = points.filter(p => dayNum(p.date) <= dayNum(last.date) - 7 && dayNum(p.date) >= dayNum(last.date) - 10).pop();
    const change = (diff, label) => {
        const r = Math.round(Math.abs(diff) * 10) / 10;
        return r === 0 ? `no change ${label}` : `<span class="chart-change-arrow">${diff > 0 ? '▲' : '▼'}</span><b>${r} lb</b> ${label}`;
    };
    const parts = [];
    if (weekAgo) parts.push(change(last.trend - weekAgo.trend, 'this week'));
    if (points.length > 1 && points[0] !== weekAgo) {
        parts.push(change(last.trend - points[0].trend, `since ${chartSinceDate(points[0].date)}`));
    }
    return `<div class="chart-headline">
        <div class="chart-headline-label">Trend weight</div>
        <div class="chart-headline-value">${(Math.round(last.trend * 10) / 10).toFixed(1)}<small>lb</small></div>
        ${parts.length ? `<div class="chart-change">${parts.join(' · ')}</div>` : ''}
    </div>`;
}

// Deletes the weigh-in the chart shows for a date (the heaviest, if there
// are several - same pick as computeBodyweightTrendPoints) and offers Undo
// in the toast, so a mis-tap doesn't lose it.
function deleteBodyweightOnDate(date) {
    const before = getBodyweight();
    let entry = null;
    before.forEach(e => { if (e.date === date && (!entry || e.weight > entry.weight)) entry = e; });
    if (!entry) return;
    saveBodyweight(before.filter(e => e !== entry));
    renderBodyCharts();
    showUndoToast(`Deleted ${entry.weight} lb`, () => {
        const current = getBodyweight();
        if (!current.some(e => e.id === entry.id)) saveBodyweight([...current, entry]);
        if (isBodyHistoryVisible()) renderBodyCharts();
    });
}

// What the Nutrition chart shows: calories, protein, fat or carbs.
let nutritionMetric = 'calories';
const nutritionUnit = key => (key === 'calories' ? ' cal' : 'g');
const nutritionGoalFor = key => getNutritionGoals()[key === 'calories' ? 'calorieTarget' : key];

function computeNutritionTrendPoints(key) {
    const byDate = {};
    getNutrition().forEach(e => {
        (byDate[e.date] = byDate[e.date] || []).push(e);
    });
    // Today isn't over, so it would pull the line down, unless it was logged as
    // a whole day or there is nothing else.
    const today = todayStr();
    const start = chartRangeStart(chartRanges.body) || '';
    if (byDate[today] && byDate[today].every(e => e.meal) && Object.keys(byDate).some(d => d !== today && d >= start)) delete byDate[today];
    // A day with only macros entered has no calories to plot; it isn't a 0.
    // Nor is a day's protein known when much of the food (a fifth of the calories)
    // was logged without it.
    const calories = list => list.reduce((sum, e) => sum + (e.calories || 0), 0);
    const known = list => list.some(e => e[key] != null) && (key === 'calories' || calories(list.filter(e => e[key] == null)) <= calories(list) / 5);
    return Object.keys(byDate).filter(date => known(byDate[date])).sort().map(date => {
        const entries = byDate[date];
        const total = Math.round(entries.reduce((sum, e) => sum + (e[key] || 0), 0));
        return { date, value: total, label: `${formatHistoryDate(date)}: ${total}${nutritionUnit(key)}`, repLabel: String(total), entries };
    });
}

const isoDayNum = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
const middleOf = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

// Days with less than half the usual calories of late: only partly logged, so
// they're dots on the chart but not in an average.
function partlyLoggedDates() {
    const recent = computeNutritionTrendPoints('calories').slice(-28);
    const usual = middleOf(recent.map(p => p.value));
    return new Set(recent.filter(p => p.value < usual / 2).map(p => p.date));
}

// "2180 cal" over the chart: the average of the last seven days, and how far
// that is from the goal. An old week says which one it was.
function nutritionHeadlineHtml(shown) {
    const partly = partlyLoggedDates();
    const full = shown.filter(p => !partly.has(p.date));
    const last = addTrendValues((full.length ? full : shown).map(p => ({ ...p })), 7).pop();
    const old = isoDayNum(todayStr()) - isoDayNum(last.date) > 7;
    const average = Math.round(last.trend), goal = nutritionGoalFor(nutritionMetric), unit = nutritionUnit(nutritionMetric);
    const off = Math.round(average - goal);
    return `<div class="chart-headline nutrition-headline">
        <div class="chart-headline-label">${old ? `Average, week to ${formatHistoryDate(last.date)}` : '7-day average'}</div>
        <div class="chart-headline-value">${average}<small>${unit.trim()}</small></div>
        ${goal > 0 && !old ? `<div class="chart-change">${off ? `<b>${Math.abs(off)}${unit}</b> ${off > 0 ? 'over' : 'under'} your goal of ${goal}` : 'Right on your goal'}</div>` : ''}
    </div>`;
}

// Food and weight together over the last four weeks: { eaten, perWeek, holds },
// or null when there's too little to say it by, or the answer can't be right
// (dinners only logged). perWeek is from a straight line through the weigh-ins,
// and a pound is about 3500 calories.
function energyBalance() {
    const now = isoDayNum(todayStr()), partly = partlyLoggedDates();
    const days = computeNutritionTrendPoints('calories').filter(p => isoDayNum(p.date) >= now - 28 && isoDayNum(p.date) < now && !partly.has(p.date));
    if (days.length < 14) return null;
    const from = isoDayNum(days[0].date), to = isoDayNum(days[days.length - 1].date) + 1;
    if (days.length < (to - from) * 0.7) return null;
    let weights = computeBodyweightTrendPoints().filter(p => isoDayNum(p.date) >= from && isoDayNum(p.date) <= to);
    const usual = middleOf(weights.map(p => p.value));
    weights = weights.filter(p => Math.abs(p.value - usual) <= usual * 0.05); // 18 for 180
    if (weights.length < 6) return null;
    const x = weights.map(p => isoDayNum(p.date)), y = weights.map(p => p.value);
    if (x[x.length - 1] - x[0] < 14) return null;
    const mean = list => list.reduce((s, v) => s + v, 0) / list.length;
    const mx = mean(x), my = mean(y), spread = x.reduce((s, v) => s + (v - mx) ** 2, 0);
    const slope = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / spread;
    // How far off the line could be: water weight swings more than a few weigh-ins can settle.
    const error = Math.sqrt(x.reduce((s, v, i) => s + (y[i] - my - slope * (v - mx)) ** 2, 0) / (x.length - 2) / spread);
    if (error * 3500 > 150) return null;
    const eaten = mean(days.map(p => p.value)), holds = eaten - slope * 3500, guess = computeMaintenanceCalories();
    if (guess ? Math.abs(holds - guess) > guess * 0.35 : holds < 1300 || holds > 5000) return null;
    return { eaten, perWeek: slope * 7, holds };
}

function renderEnergyBalance() {
    const el = document.getElementById('nutrition-balance'), b = energyBalance();
    el.classList.toggle('hidden', !b);
    if (!b) return;
    const lb = Math.round(Math.abs(b.perWeek) * 10) / 10, near = (v, to) => Math.round(v / to) * to;
    el.innerHTML = `From what you logged in the last 4 weeks: about <b>${near(b.eaten, 10)} cal</b> a day, and ${lb < 0.1 ? 'your weight held' : `you ${b.perWeek < 0 ? 'lost' : 'gained'} <b>${lb} lb</b> a week. Holding your weight takes about <b>${near(b.holds, 100)}</b> a day`}.`;
}

function renderNutritionChart(all, dates) {
    const chartEl = document.getElementById('nutrition-chart');
    const points = filterToChartRange(all, chartRanges.body);
    document.getElementById('nutrition-range').classList.toggle('hidden', all.length === 0);
    if (all.length === 0) {
        chartEl.innerHTML = getNutrition().length ? `<p class="no-data">${nutritionMetric === 'calories' ? 'No calories logged yet.' : `No days yet with ${nutritionMetric} on most foods.`}</p>` : '<p class="no-data">No nutrition entries yet.</p>';
        return;
    }
    if (points.length === 0) {
        chartEl.innerHTML = '<p class="no-data">No entries in this range.</p>';
        return;
    }
    // A smooth trend line over the daily totals.
    const goal = nutritionGoalFor(nutritionMetric);
    chartEl.innerHTML = nutritionHeadlineHtml(points) + buildTrendChartHTML(points, { trendSpread: BODY_TREND_SPREAD, dates, goalLine: goal > 0 ? goal : null });
    const pointByDate = Object.fromEntries(points.map(p => [p.date, p]));
    showBodyChartDay.nutrition = wireTrendChart(chartEl, {
        onPick: (date, x) => showBodyChartDay.weight?.(date, x),
        tooltipHtml: date => {
            const point = pointByDate[date];
            if (!point) return '';
            const rows = point.entries.map(e =>
                tooltipDeleteRowHtml(`${e.name || e.meal || 'Day Total'}${e[nutritionMetric] != null ? `: ${Math.round(e[nutritionMetric])}${nutritionUnit(nutritionMetric)}` : ''}`, e.id)
            ).join('');
            return `<div class="tooltip-date-label">${escapeHtml(formatHistoryDate(date))}</div>${rows}`;
        },
        onTooltipClick: (e, tooltipEl) => {
            const btn = e.target.closest('.tooltip-delete-btn');
            if (!btn) return;
            e.stopPropagation();
            tooltipEl.classList.remove('visible');
            deleteWithUndo({
                get: getNutrition, save: saveNutrition, id: btn.dataset.id, message: 'Entry deleted',
                after: () => {
                    if (isBodyHistoryVisible()) renderBodyCharts();
                    renderFoodDay();
                },
            });
        },
    });
}

// ============ NUTRITION TARGETS (the bars on the day page) ============

// Height is entered as feet+inches (the natural US unit for a person's
// height) but stored as a single total-inches number - simplest to do math
// with, and avoids a two-field shape rippling through the data model.
function feetInchesToTotalInches(ft, inches) {
    return (parseFloat(ft) || 0) * 12 + (parseFloat(inches) || 0);
}

// Mifflin-St Jeor BMR x1.2 (light daily activity). Not shown as its own
// metric (that read as a confusing mini-dashboard) - used once, quietly, to
// give a new user a smarter starting calorieTarget than a flat default (see
// renderNutritionToday's auto-baseline check below). Age isn't collected -
// the wizard only asks sex/height to keep first-run setup short - so this
// assumes a fixed age; the estimate is inherently rough either way.
const MAINTENANCE_ASSUMED_AGE = 30;
const MAINTENANCE_ACTIVITY_MULTIPLIER = 1.2;

function latestBodyweightLb() {
    const entries = getBodyweight().slice().sort((a, b) => b.date.localeCompare(a.date));
    return entries[0] ? entries[0].weight : null;
}

function computeMaintenanceCalories() {
    const { sex, heightIn } = getProfile();
    const weightLb = latestBodyweightLb();
    if (!sex || !heightIn || !weightLb) return null;

    const weightKg = weightLb * 0.453592;
    const heightCm = heightIn * 2.54;
    const bmr = 10 * weightKg + 6.25 * heightCm - 5 * MAINTENANCE_ASSUMED_AGE + (sex === 'male' ? 5 : -161);
    return Math.round(bmr * MAINTENANCE_ACTIVITY_MULTIPLIER);
}

// The starting protein, fat and carbs in the same proportions, scaled so they
// add up to the calorie goal. `estimated` lasts until a goal is typed by hand.
function estimatedGoals(calories) {
    const { protein, fat, carbs } = DEFAULT_NUTRITION_GOALS;
    const scale = calories / (protein * 4 + fat * 9 + carbs * 4);
    return {
        calorieTarget: calories, protein: Math.round(protein * scale), fat: Math.round(fat * scale),
        carbs: Math.round(carbs * scale), estimated: true,
    };
}

let editingGoalKey = null;
// Guards the one-time calorieTarget auto-baseline (below) against redundant
// Firestore writes if renderNutritionToday fires again before the write's
// onSnapshot echo lands - harmless either way since the write is idempotent,
// this just avoids the extra round trip.
let calorieTargetAutoBaselined = false;

// One target bar (Dec 2026): a thin dark tick marks the goal. Under it the
// bar fills toward the tick; past it the bar fills to the tick and the
// extra runs on in a paler navy, so "over" no longer looks like "exactly
// on target". The right side leads with "44g left" / "12g over".
function nutritionGoalBarHtml(key, label, consumed, goal, editableValue, unit) {
    const over = goal > 0 && consumed > goal;
    const scale = Math.max(consumed, goal);
    const tickPct = scale > 0 ? (goal / scale) * 100 : 100;
    const fillPct = goal > 0 ? (over ? tickPct : (consumed / goal) * 100) : 0;
    const diff = Math.round(Math.abs(goal - consumed));
    const lead = goal > 0 ? `<b>${diff}${unit} ${over ? 'over' : 'left'}</b> · ` : '';
    const rightHtml = editingGoalKey === key
        ? `<input type="number" class="nutrition-goal-edit-input" id="nutrition-goal-edit-input" data-key="${key}" value="${editableValue}" inputmode="numeric" step="1" min="0">`
        : `<span class="nutrition-goal-numbers">${lead}${Math.round(consumed)} / ${goal}${unit}</span>`;
    return `
        <div class="nutrition-goal-row" data-key="${key}">
            <div class="nutrition-goal-label"><span>${escapeHtml(label)}</span>${rightHtml}</div>
            <div class="nutrition-goal-track">
                <div class="nutrition-goal-fill" style="width:${fillPct.toFixed(1)}%"></div>
                ${over ? `<div class="nutrition-goal-extra" style="left:${tickPct.toFixed(1)}%"></div>` : ''}
                ${goal > 0 ? `<div class="nutrition-goal-tick" style="left:${tickPct.toFixed(1)}%"></div>` : ''}
            </div>
        </div>`;
}

function renderNutritionToday() {
    // A goal is being typed in: a background refresh (the last save syncing)
    // would close the box mid-edit. Saving the goal redraws the rows anyway.
    if (editingGoalKey && document.getElementById('nutrition-goal-edit-input')?.dataset.key === editingGoalKey) return;
    let goals = getNutritionGoals();
    const day = shownFoodDay();
    const foods = getNutrition().filter(e => e.date === day);
    const sum = key => foods.reduce((s, e) => s + (e[key] || 0), 0);
    const consumed = { calories: sum('calories'), protein: sum('protein'), fat: sum('fat'), carbs: sum('carbs') };

    // One-time upgrade from the generic default to a profile-based estimate,
    // the first time one becomes computable (sex/height set + a weight
    // logged) for someone who's never touched the target themselves.
    let calorieTarget = goals.calorieTarget;
    if (!calorieTargetAutoBaselined && !goals.calorieTargetSet && calorieTarget === DEFAULT_NUTRITION_GOALS.calorieTarget) {
        const maintenance = computeMaintenanceCalories();
        if (maintenance != null) {
            calorieTargetAutoBaselined = true;
            calorieTarget = maintenance;
            const macrosUntouched = ['protein', 'fat', 'carbs'].every(k => goals[k] === DEFAULT_NUTRITION_GOALS[k]);
            goals = { ...goals, ...(macrosUntouched ? estimatedGoals(maintenance) : { calorieTarget: maintenance }) };
            saveNutritionGoals(goals);
        }
    }

    document.getElementById('nutrition-today-bars').innerHTML = `
        ${nutritionGoalBarHtml('calorieTarget', 'Calories', consumed.calories, calorieTarget, calorieTarget, '')}
        ${nutritionGoalBarHtml('protein', 'Protein', consumed.protein, goals.protein, goals.protein, 'g')}
        ${nutritionGoalBarHtml('fat', 'Fat', consumed.fat, goals.fat, goals.fat, 'g')}
        ${nutritionGoalBarHtml('carbs', 'Carbs', consumed.carbs, goals.carbs, goals.carbs, 'g')}
        ${goals.estimated ? '<p class="goal-estimate-note">A starting guess from your height and weight. Tap a number to change it.</p>' : ''}
    `;

    if (editingGoalKey) {
        const input = document.getElementById('nutrition-goal-edit-input');
        input.focus();
        input.select();
    }
}

function commitNutritionGoalEdit(key, rawValue) {
    const typed = parseFloat(rawValue);
    // Emptied or negative: keep the goal as it was.
    if (!(typed >= 0)) {
        if (editingGoalKey === key) { editingGoalKey = null; renderNutritionToday(); }
        return;
    }
    const old = getNutritionGoals();
    // Opened and left as it was: still the estimate.
    if (old.estimated && typed === old[key]) {
        if (editingGoalKey === key) { editingGoalKey = null; renderNutritionToday(); }
        return;
    }
    const { estimated, ...goals } = { ...old, [key]: typed };
    // Typed by hand (even if it's the default 2200): never replace it with an estimate.
    if (key === 'calorieTarget') goals.calorieTargetSet = true;
    saveNutritionGoals(goals);
    if (editingGoalKey === key) {
        editingGoalKey = null;
        renderNutritionToday();
    }
}

// Tap any target row (calories/protein/fat/carbs) to edit that value inline
// - replaces the old single gear-panel-with-4-inputs approach.
function initNutritionGoalsInlineEdit() {
    const container = document.getElementById('nutrition-today-bars');
    // Tapping another row while one is being edited: hold off the blur, which
    // would redraw the rows mid-tap and swallow it. The click saves instead.
    container.addEventListener('mousedown', e => {
        if (editingGoalKey && e.target.closest('.nutrition-goal-row') && !e.target.closest('.nutrition-goal-edit-input')) e.preventDefault();
    });
    container.addEventListener('click', e => {
        if (e.target.closest('.nutrition-goal-edit-input')) return;

        const row = e.target.closest('.nutrition-goal-row');
        if (!row || editingGoalKey === row.dataset.key) return;
        if (editingGoalKey) document.getElementById('nutrition-goal-edit-input')?.blur();
        editingGoalKey = row.dataset.key;
        renderNutritionToday();
    });
    container.addEventListener('keydown', e => {
        if (e.target.classList.contains('nutrition-goal-edit-input') && e.key === 'Enter') e.target.blur();
    });
    // blur doesn't bubble, but a capture-phase listener on an ancestor still
    // sees it fire on the way down to the target.
    container.addEventListener('blur', e => {
        if (e.target.classList.contains('nutrition-goal-edit-input')) commitNutritionGoalEdit(e.target.dataset.key, e.target.value);
    }, true);
}

// The forms on the Log side (day page, Add Food, recipes) are in nutrition.js.
function initBodyTab() {
    initBodyViewToggle();
    initNutritionMetric();
    initNutritionGoalsInlineEdit();
    initFoodPages();
}

// ============ REVIEW TAB ============

// Shared with the question manager: derives a 1-4 (worst-best) level from
// where an answer sits in its question's ordered option list, so the grid's
// color-coding works for any custom question without per-question logic.
function levelForOptionIndex(index, total) {
    if (total <= 1) return 4;
    return Math.floor((index / (total - 1)) * 3) + 1;
}

function answerLevel(question, value) {
    const idx = question.options.indexOf(value);
    if (idx < 0) return 1;
    return levelForOptionIndex(idx, question.options.length);
}

// Reviews saved before the customizable-questions system used fixed fields
// instead of an `answers` map - adapt those on the fly rather than migrating.
function reviewEntryAnswers(r) {
    if (r.answers) return r.answers;
    return {
        calories: r.calories,
        protein: r.protein,
        activity: r.activity,
        workout: r.workedOut ? (r.quality || 'Good') : 'No',
    };
}

function renderReviewFormFields() {
    const questions = getReviewQuestions();
    const container = document.getElementById('review-questions-fields');
    // Every row shares the same grid-template-columns (maxOptions wide) and
    // each question's own options are pushed to the rightmost columns via
    // grid-column offsets - so options line up worst-to-best in the same
    // columns across every question regardless of how many options each one
    // has, and the best answer is always the rightmost column: a good day
    // is just tapping straight down that column.
    const maxOptions = questions.reduce((max, q) => Math.max(max, q.options.length), 0);
    container.innerHTML = questions.map(q => {
        const colOffset = maxOptions - q.options.length;
        return `
        <div class="form-row">
            <label>${escapeHtml(q.label)}</label>
            <div class="button-group review-q-group" data-qid="${q.id}" style="grid-template-columns: repeat(${maxOptions}, 1fr);">
                ${q.options.map((opt, i) => `<button type="button" class="bg-option" data-val="${escapeHtml(opt)}" style="grid-column: ${colOffset + i + 1}">${escapeHtml(opt)}</button>`).join('')}
            </div>
        </div>
    `;
    }).join('');
    container.querySelectorAll('.review-q-group').forEach(group => {
        group.querySelectorAll('.bg-option').forEach(btn => {
            btn.addEventListener('click', () => {
                group.querySelectorAll('.bg-option').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                group.dataset.value = btn.dataset.val;
            });
        });
    });
}

function resetReviewForm() {
    setDateValue('review-date', todayStr());
    document.getElementById('review-note').value = '';
    renderReviewFormFields();
}

let showReviewComments = false;

function refreshReviewView() {
    document.getElementById('review-stats').textContent = computeReviewStatsText();
    renderReviewGrid();
}

function computeReviewStatsText() {
    const questions = getReviewQuestions();
    const entries = getReviews().slice().sort((a, b) => b.date.localeCompare(a.date));
    if (entries.length === 0 || questions.length === 0) return '';

    const last7 = entries.slice(0, 7);
    const parts = questions.map(q => {
        const best = q.options[q.options.length - 1];
        const count = last7.filter(r => reviewEntryAnswers(r)[q.id] === best).length;
        return `${q.label} ${count}/${last7.length}`;
    });

    return `Last ${last7.length}: ` + parts.join(', ');
}

function renderReviewGrid() {
    const container = document.getElementById('review-grid');
    const questions = getReviewQuestions();
    const entries = getReviews().slice().sort((a, b) => b.date.localeCompare(a.date));
    if (entries.length === 0 || questions.length === 0) {
        container.innerHTML = '<p class="no-data">No daily reviews yet.</p>';
        return;
    }

    const glyphs = { 1: 'x', 2: '-', 3: 'o', 4: '✓' };
    const cell = level => `<span class="habit-cell level-${level}">${glyphs[level]}</span>`;

    const rows = entries.map(r => {
        const answers = reviewEntryAnswers(r);
        const cells = questions.map(q => `<td>${cell(answerLevel(q, answers[q.id]))}</td>`).join('');
        const noteCell = showReviewComments ? `<td class="review-note-cell">${r.note ? escapeHtml(r.note) : ''}</td>` : '';
        return `<tr><td>${formatDate(r.date)}</td>${cells}${noteCell}<td><button class="icon-btn danger-btn" data-id="${r.id}" title="Delete" aria-label="Delete">${ICON_X}</button></td></tr>`;
    }).join('');

    const headerCells = questions.map(q => `<th>${escapeHtml(q.label)}</th>`).join('');

    container.innerHTML = `
        <table class="habit-grid">
            <thead>
                <tr><th>Date</th>${headerCells}${showReviewComments ? '<th>Note</th>' : ''}<th></th></tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>`;
    container.querySelectorAll('.danger-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            deleteWithUndo({
                get: getReviews, save: saveReviews, id: btn.dataset.id, message: 'Review deleted',
                after: refreshReviewView,
            });
        });
    });
}

// ============ REVIEW QUESTIONS MANAGER ============

function renderQuestionsManager() {
    const container = document.getElementById('questions-manager-list');
    const questions = getReviewQuestions();

    if (questions.length === 0) {
        container.innerHTML = '<p class="no-data">No questions yet. Add one below.</p>';
        return;
    }

    container.innerHTML = questions.map(q => `
        <div class="category-block">
            <div class="category-header" data-qid="${q.id}">
                <span class="category-header-title">${escapeHtml(q.label)} (${q.options.length})</span>
                <span>
                    <button type="button" class="icon-btn rename-question-btn" data-qid="${q.id}" title="Rename" aria-label="Rename">${ICON_PENCIL}</button>
                    <button type="button" class="icon-btn danger-btn delete-question-btn" data-qid="${q.id}" title="Delete" aria-label="Delete">${ICON_X}</button>
                </span>
            </div>
            <div class="category-body open">
                ${q.options.map((opt, idx) => `
                    <div class="plan-exercise-row">
                        <span>${idx + 1}. ${escapeHtml(opt)}</span>
                        <span class="plan-exercise-row-actions">
                            <button type="button" class="small-btn move-option-btn" data-qid="${q.id}" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''}>&uarr;</button>
                            <button type="button" class="small-btn move-option-btn" data-qid="${q.id}" data-idx="${idx}" data-dir="1" ${idx === q.options.length - 1 ? 'disabled' : ''}>&darr;</button>
                            <button type="button" class="icon-btn rename-option-btn" data-qid="${q.id}" data-idx="${idx}" title="Rename" aria-label="Rename">${ICON_PENCIL}</button>
                            <button type="button" class="icon-btn danger-btn delete-option-btn" data-qid="${q.id}" data-idx="${idx}" title="Delete" aria-label="Delete">${ICON_X}</button>
                        </span>
                    </div>
                `).join('')}
                <form class="inline-form add-option-form" data-qid="${q.id}" style="margin-top:10px;">
                    <input type="text" placeholder="New option (added as the best/highest)" required>
                    <button type="submit" class="small-btn">+ Add</button>
                </form>
            </div>
        </div>
    `).join('');

    container.querySelectorAll('.rename-question-btn').forEach(btn => {
        btn.addEventListener('click', () => renameQuestion(btn.dataset.qid));
    });
    container.querySelectorAll('.delete-question-btn').forEach(btn => {
        btn.addEventListener('click', () => deleteQuestion(btn.dataset.qid));
    });
    container.querySelectorAll('.move-option-btn').forEach(btn => {
        btn.addEventListener('click', () => moveOption(btn.dataset.qid, parseInt(btn.dataset.idx, 10), parseInt(btn.dataset.dir, 10)));
    });
    container.querySelectorAll('.rename-option-btn').forEach(btn => {
        btn.addEventListener('click', () => renameOption(btn.dataset.qid, parseInt(btn.dataset.idx, 10)));
    });
    container.querySelectorAll('.delete-option-btn').forEach(btn => {
        btn.addEventListener('click', () => deleteOption(btn.dataset.qid, parseInt(btn.dataset.idx, 10)));
    });
    container.querySelectorAll('.add-option-form').forEach(form => {
        form.addEventListener('submit', e => {
            e.preventDefault();
            const input = form.querySelector('input');
            addOption(form.dataset.qid, input.value.trim());
        });
    });
}

function findQuestion(qid) {
    return getReviewQuestions().find(q => q.id === qid);
}

function saveQuestionsAndRefresh() {
    saveReviewQuestions(getReviewQuestions());
    renderQuestionsManager();
    renderReviewFormFields();
    refreshReviewView();
}

async function addQuestion() {
    const trimmed = await askName('New question', '', 'Add');
    if (!trimmed) return;
    const questions = getReviewQuestions();
    let id = slugify(trimmed) || `question-${Date.now()}`;
    if (questions.some(q => q.id === id)) id = `${id}-${Date.now()}`;
    questions.push({ id, label: trimmed, options: ['Option A', 'Option B'] });
    saveQuestionsAndRefresh();
}

async function renameQuestion(qid) {
    const before = findQuestion(qid);
    if (!before) return;
    const label = await askName('Rename question', before.label);
    const q = findQuestion(qid);
    if (!label || !q) return;
    q.label = label;
    saveQuestionsAndRefresh();
}

async function deleteQuestion(qid) {
    const q = findQuestion(qid);
    if (!q) return;
    if (!await confirmSheet(`Delete "${q.label}"?`, "Past reviews keep their answers, but you won't be asked this again.", 'Delete Question')) return;
    saveReviewQuestions(getReviewQuestions().filter(x => x.id !== qid));
    renderQuestionsManager();
    renderReviewFormFields();
    refreshReviewView();
}

function addOption(qid, name) {
    if (!name) return;
    const q = findQuestion(qid);
    if (!q) return;
    if (q.options.some(o => o.toLowerCase() === name.toLowerCase())) {
        showAlert('Name already used', 'This question already has that option.');
        return;
    }
    q.options.push(name);
    saveQuestionsAndRefresh();
}

async function renameOption(qid, idx) {
    const before = findQuestion(qid);
    if (!before) return;
    const oldName = before.options[idx];
    const name = await askName('Rename option', oldName);
    const q = findQuestion(qid);
    if (!name || !q || q.options[idx] !== oldName) return;
    q.options[idx] = name;
    saveQuestionsAndRefresh();
}

async function deleteOption(qid, idx) {
    let q = findQuestion(qid);
    if (!q) return;
    if (q.options.length <= 1) {
        showAlert('Last option', 'A question needs at least one option. You can delete the whole question instead.');
        return;
    }
    const name = q.options[idx];
    if (!await confirmSheet(`Delete "${name}"?`, '', 'Delete Option')) return;
    q = findQuestion(qid);
    if (!q || q.options[idx] !== name) return;
    q.options.splice(idx, 1);
    saveQuestionsAndRefresh();
}

function moveOption(qid, idx, dir) {
    const q = findQuestion(qid);
    if (!q) return;
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= q.options.length) return;
    [q.options[idx], q.options[newIdx]] = [q.options[newIdx], q.options[idx]];
    saveQuestionsAndRefresh();
}

function initQuestionsManager() {
    document.getElementById('add-question-btn').addEventListener('click', addQuestion);
    document.getElementById('review-settings-gear-btn').addEventListener('click', () => {
        document.getElementById('review-settings-panel').classList.toggle('hidden');
        dismissReviewGearHint();
    });
}

// One-time onboarding nudge pointing at the gear icon, dismissed for good
// (localStorage, device-local - not worth a synced Firestore field) either
// by its own close button or simply by using the gear icon once.
const REVIEW_GEAR_HINT_KEY = 'koala-mode-review-gear-hint-dismissed';

function dismissReviewGearHint() {
    document.getElementById('review-gear-hint').classList.add('hidden');
    try { localStorage.setItem(REVIEW_GEAR_HINT_KEY, '1'); } catch (e) { /* private browsing etc. - hint just reappears next visit, harmless */ }
}

function initReviewGearHint() {
    let dismissed = false;
    try { dismissed = localStorage.getItem(REVIEW_GEAR_HINT_KEY) === '1'; } catch (e) { /* ignore */ }
    document.getElementById('review-gear-hint').classList.toggle('hidden', dismissed);
    document.getElementById('review-gear-hint-dismiss').addEventListener('click', dismissReviewGearHint);
}

function initReviewTab() {
    initQuestionsManager();
    initReviewGearHint();
    resetReviewForm();

    document.getElementById('review-form').addEventListener('submit', async e => {
        e.preventDefault();
        const date = document.getElementById('review-date').value;
        const note = document.getElementById('review-note').value.trim();

        const answers = {};
        let allAnswered = true;
        document.querySelectorAll('.review-q-group').forEach(group => {
            const val = group.dataset.value;
            if (!val) allAnswered = false;
            answers[group.dataset.qid] = val;
        });

        if (!date || !allAnswered) {
            showToast('Answer every question first.');
            return;
        }

        if (getReviews().some(r => r.date === date)
            && !await confirmSheet('Replace this review?', 'You already saved one for this day.', 'Replace')) return;
        const reviews = getReviews();
        const existingIdx = reviews.findIndex(r => r.date === date);

        const entry = {
            id: existingIdx >= 0 ? reviews[existingIdx].id : Date.now(),
            date,
            answers,
            note: note || null,
        };

        if (existingIdx >= 0) reviews[existingIdx] = entry;
        else reviews.push(entry);
        saveReviews(reviews);

        resetReviewForm();
        refreshReviewView();
    });

    document.getElementById('review-show-comments').addEventListener('change', e => {
        showReviewComments = e.target.checked;
        refreshReviewView();
    });
}

// ============ AUTH ============

// The koala screen (#boot-screen in index.html) covers everything until we
// know who's signed in and their data has loaded, so the sign-in page and
// empty lists never flash by. If loading fails it stays up with a Try again
// button: an app that looks empty could be saved over the real data.
let bootSettled = false;
function setBootScreen(show, failed = false) {
    document.getElementById('boot-screen').classList.toggle('hidden', !show);
    document.getElementById('boot-error').classList.toggle('hidden', !failed);
}
setTimeout(() => { if (!bootSettled) setBootScreen(true, true); }, 15000);
document.getElementById('boot-retry').addEventListener('click', () => location.reload());

// Sign-in page, in an iPhone browser only: the Home Screen app keeps its own
// sign-in, so say it before anyone signs in here. Browsers inside other apps
// (no "Safari" in their name) can't add to the Home Screen.
function showHomeScreenTip() {
    const ua = navigator.userAgent;
    const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    document.getElementById('home-screen-tip').classList.toggle('hidden', !/iPhone/.test(ua) || !/Safari\//.test(ua) || !!installed);
    // From iOS 26, Safari keeps Share behind its "..." button.
    const safari = ua.match(/Version\/(\d+)/);
    document.getElementById('home-screen-tip-more').classList.toggle('hidden', !safari || Number(safari[1]) < 26);
}

function showAuthScreen() {
    setBootScreen(false);
    showHomeScreenTip();
    document.getElementById('auth-screen').classList.remove('hidden');
    document.getElementById('app-shell').classList.add('hidden');
}

function showApp(user) {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
}

let authMode = 'signin';

// New accounts only: older ones may have 6 or 7 characters and still sign in.
const MIN_NEW_PASSWORD = 8;

// Sign in with Apple needs setup outside this code first: an Apple Developer
// account, a Services ID + key, and the Apple provider turned on in the
// Firebase console (Authentication > Sign-in method). Flip this to true once
// that's done; until then the button stays hidden.
const APPLE_SIGN_IN_ENABLED = false;

function appleAuthProvider() {
    const provider = new firebase.auth.OAuthProvider('apple.com');
    provider.addScope('email');
    return provider;
}

function initAuthUI() {
    // Sign-in page: email form + Google, then a lone "Sign up" link. That
    // link turns it into the sign-up page (Create Account, Sign up with
    // Google, "Back to sign in").
    const setAuthMode = mode => {
        authMode = mode;
        const signup = mode === 'signup';
        document.getElementById('auth-submit-btn').textContent = signup ? 'Create Account' : 'Sign In';
        document.getElementById('auth-password').autocomplete = signup ? 'new-password' : 'current-password';
        document.getElementById('auth-password').placeholder = signup ? 'Password (8+ characters)' : 'Password';
        document.getElementById('auth-forgot-btn').classList.toggle('hidden', signup);
        document.querySelector('#google-signin-btn span').textContent = signup ? 'Sign up with Google' : 'Sign in with Google';
        document.querySelector('#apple-signin-btn span').textContent = signup ? 'Sign up with Apple' : 'Sign in with Apple';
        document.getElementById('auth-toggle-mode-btn').classList.toggle('hidden', signup);
        document.getElementById('auth-back-to-signin').classList.toggle('hidden', !signup);
        document.getElementById('auth-error').classList.add('hidden');
        document.getElementById('auth-email').focus();
    };
    document.getElementById('auth-toggle-mode-btn').addEventListener('click', () => setAuthMode('signup'));
    document.getElementById('auth-back-to-signin').addEventListener('click', () => setAuthMode('signin'));

    document.getElementById('auth-form').addEventListener('submit', async e => {
        e.preventDefault();
        const email = document.getElementById('auth-email').value.trim();
        const password = document.getElementById('auth-password').value;
        const btn = document.getElementById('auth-submit-btn');
        if (btn.disabled) return; // a second tap while the first is on its way
        showAuthMessage(null);
        btn.disabled = true;
        btn.textContent = authMode === 'signin' ? 'Signing in...' : 'Creating account...';
        try {
            if (authMode === 'signin') {
                await auth.signInWithEmailAndPassword(email, password);
            } else {
                if (password.length < MIN_NEW_PASSWORD) {
                    showAuthMessage(friendlyAuthError({ code: 'auth/weak-password' }));
                    return;
                }
                const { user } = await auth.createUserWithEmailAndPassword(email, password);
                // Naming the address makes a typo visible while it's easy to fix.
                // The app works either way, so a failed send isn't shown.
                user.sendEmailVerification()
                    .then(() => showToast(escapeHtml(`Check ${email} for a link to confirm your email.`), 8000))
                    .catch(err => console.warn('Confirmation email not sent:', err.code));
            }
        } catch (err) {
            showAuthMessage(friendlyAuthError(err));
        } finally {
            btn.disabled = false;
            btn.textContent = authMode === 'signup' ? 'Create Account' : 'Sign In';
        }
    });

    // Firebase sends the reset email itself. It doesn't say whether the
    // address has an account (email enumeration protection), so neither do we.
    document.getElementById('auth-forgot-btn').addEventListener('click', async () => {
        const email = document.getElementById('auth-email').value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            showAuthMessage('Type your email above, then tap Forgot password? again.');
            document.getElementById('auth-email').focus();
            return;
        }
        try {
            await auth.sendPasswordResetEmail(email);
            showAuthMessage(`If there's an account for ${email}, a reset link is on its way. Check your email.`, true);
        } catch (err) {
            showAuthMessage(friendlyAuthError(err));
        }
    });

    // Google's popup creates the account on first use, so the one button
    // serves both pages - only its label changes.
    document.getElementById('google-signin-btn').addEventListener('click', async () => {
        showAuthMessage(null);
        try {
            await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
        } catch (err) {
            showAuthMessage(friendlyAuthError(err));
        }
    });

    // Sign in with Apple works the same way (one popup, account made on first
    // use). Hidden until the Apple provider is turned on in Firebase.
    const appleBtn = document.getElementById('apple-signin-btn');
    appleBtn.classList.toggle('hidden', !APPLE_SIGN_IN_ENABLED);
    appleBtn.addEventListener('click', async () => {
        showAuthMessage(null);
        try {
            await auth.signInWithPopup(appleAuthProvider());
        } catch (err) {
            showAuthMessage(friendlyAuthError(err));
        }
    });

    // Sign Out lives in Tools > Data > Account, plus the hidden Review tab's settings.
    document.querySelectorAll('.sign-out-link').forEach(btn => {
        btn.addEventListener('click', () => auth.signOut());
    });
}

// The sign-in box's message line: an error (red) or, with info = true, a
// calm navy note (the password-reset confirmation). null hides it.
function showAuthMessage(text, info = false) {
    const el = document.getElementById('auth-error');
    el.textContent = text || '';
    el.classList.toggle('auth-info', info);
    el.classList.toggle('hidden', !text);
}

// Plain-English versions of Firebase Auth's error codes instead of its raw
// "Firebase: Error (auth/...)" text. Returns null for a Google popup the
// user closed themselves - nothing went wrong there.
function friendlyAuthError(err) {
    switch (err && err.code) {
        case 'auth/invalid-credential':
        case 'auth/invalid-login-credentials':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
            return 'Wrong email or password.';
        case 'auth/invalid-email':
        case 'auth/missing-email':
            return "That email address doesn't look right.";
        case 'auth/email-already-in-use':
            return 'There is already an account with that email. Go back and sign in instead.';
        case 'auth/weak-password':
        case 'auth/missing-password':
        case 'auth/password-does-not-meet-requirements':
            return `Passwords need at least ${MIN_NEW_PASSWORD} characters.`;
        case 'auth/too-many-requests':
            return 'Too many tries. Wait a few minutes and try again.';
        case 'auth/network-request-failed':
            return 'No connection. Check your internet and try again.';
        case 'auth/user-disabled':
            return 'This account has been turned off.';
        case 'auth/account-exists-with-different-credential':
            return 'That email already signs in a different way. Try your email and password.';
        case 'auth/operation-not-allowed':
            return "That sign-in option isn't turned on yet.";
        case 'auth/popup-blocked':
            return 'The sign-in window was blocked. Allow pop-ups and try again.';
        case 'auth/popup-closed-by-user':
        case 'auth/cancelled-popup-request':
        case 'auth/user-cancelled':
            return null;
        default:
            return 'Something went wrong. Please try again.';
    }
}

// ============ REST TIMER ============
// Tracked as an absolute end timestamp (not just a tick count) and persisted
// to localStorage - device-local on purpose, a rest timer only matters on
// the device you're actually resting next to, so it doesn't belong in the
// synced Firestore data. iOS suspends a backgrounded PWA's JS within
// seconds, so a plain setInterval can't be trusted to keep ticking while
// the app isn't in the foreground; storing the end time means that whenever
// the app IS running again (tab resumed, or freshly reopened after being
// fully closed), the displayed remaining time/done state is recomputed from
// the real elapsed wall-clock time instead of being stuck wherever the
// interval last happened to fire. It still can't alert you while the app
// isn't running - that would need server-sent push notifications.
const REST_TIMER_STORAGE_KEY = 'koala-mode-rest-timer';

let restTimerDefault = 120;
let restTimerOwn = null; // the open exercise's own rest, instead of the default
const restTimerBase = () => restTimerOwn ?? restTimerDefault;
let restTimerRemaining = restTimerDefault;
let restTimerEndAt = null; // epoch ms the timer hits zero, or null when paused/stopped
let restTimerInterval = null;
// Length of the current countdown, for the progress ring (the default, a
// preset, or that plus any +15s taps).
let restTimerTotal = restTimerDefault;

function saveRestTimerState() {
    try {
        localStorage.setItem(REST_TIMER_STORAGE_KEY, JSON.stringify({ restTimerDefault, restTimerEndAt, restTimerRemaining: restTimerOwn && !restTimerEndAt && restTimerRemaining === restTimerOwn ? restTimerDefault : restTimerRemaining, restTimerTotal }));
    } catch (e) { /* localStorage unavailable (e.g. private browsing) - timer still works, just won't resume across reloads */ }
}

function loadRestTimerState() {
    try {
        const raw = localStorage.getItem(REST_TIMER_STORAGE_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (saved.restTimerDefault) restTimerDefault = saved.restTimerDefault;
        restTimerTotal = saved.restTimerTotal ?? restTimerDefault;
        if (saved.restTimerEndAt) {
            restTimerEndAt = saved.restTimerEndAt;
            restTimerRemaining = Math.max(0, Math.round((restTimerEndAt - Date.now()) / 1000));
        } else if (saved.restTimerRemaining != null) {
            restTimerRemaining = saved.restTimerRemaining;
        }
    } catch (e) { /* ignore corrupt/unavailable storage */ }
}

function formatRestTimer(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

const REST_TIMER_RING_LENGTH = 2 * Math.PI * 100; // circumference of the r=100 ring

function updateRestTimerDisplay() {
    document.getElementById('rest-timer-display').textContent = formatRestTimer(restTimerRemaining);
    document.getElementById('rest-timer').classList.toggle('done', restTimerRemaining === 0 && !restTimerInterval);
    document.getElementById('rest-timer').classList.toggle('running', !!restTimerInterval);
    const fill = document.getElementById('rest-timer-ring-fill');
    if (fill) {
        const total = Math.max(restTimerTotal, restTimerRemaining, 1);
        fill.style.strokeDasharray = REST_TIMER_RING_LENGTH;
        fill.style.strokeDashoffset = REST_TIMER_RING_LENGTH * (1 - restTimerRemaining / total);
    }
    document.querySelectorAll('#rest-timer-presets .bg-option').forEach(btn =>
        btn.classList.toggle('selected', parseInt(btn.dataset.secs, 10) === restTimerDefault));
    renderCornerTimer();
}

// ---- Alert at 0:00 ----
// iOS only lets a page make sound from an AudioContext that was created or
// resumed during a tap, so every timer button "unlocks" it.
// navigator.vibrate is a no-op on iPhones; it buzzes on Android.
let restTimerAudio = null;

function unlockRestTimerAudio() {
    try {
        if (!restTimerAudio) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            restTimerAudio = new Ctx();
        }
        // iPhones also use 'interrupted' (after a call or locking the phone).
        if (restTimerAudio.state !== 'running') restTimerAudio.resume();
    } catch (e) { /* no audio - the visual alert still shows */ }
}

function playRestTimerBeeps() {
    if (!restTimerAudio) return;
    const ctx = restTimerAudio;
    const t0 = ctx.currentTime + 0.05;
    [0, 0.3, 0.6].forEach(offset => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, t0 + offset);
        gain.gain.exponentialRampToValueAtTime(0.4, t0 + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.2);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0 + offset);
        osc.stop(t0 + offset + 0.22);
    });
}

function onRestTimerDone(endedAt) {
    // Only alert for a timer that just ran out - not one that ended long ago
    // while the app was in the background or closed.
    if (Date.now() - endedAt > 10000) { resetRestTimer(); return; }
    playRestTimerBeeps();
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    flashCornerTimerDone();
    const undoShowing = document.querySelector('#toast:not(.hidden) .toast-undo-btn');
    if (!cornerTimerInView() && !undoShowing) showToast('Rest is up');
}

const REST_TIMER_PLAY_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';
const REST_TIMER_PAUSE_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>';

function setRestTimerToggleIcon(running) {
    const btn = document.getElementById('rest-timer-toggle');
    btn.innerHTML = running ? REST_TIMER_PAUSE_ICON : REST_TIMER_PLAY_ICON;
    btn.title = running ? 'Pause' : 'Start';
}

function tickRestTimer() {
    const endedAt = restTimerEndAt;
    restTimerRemaining = Math.max(0, Math.round((restTimerEndAt - Date.now()) / 1000));
    updateRestTimerDisplay();
    if (restTimerRemaining <= 0) {
        pauseRestTimer();
        onRestTimerDone(endedAt);
    }
}

function startRestTimer() {
    unlockRestTimerAudio();
    if (restTimerRemaining <= 0) {
        restTimerRemaining = restTimerBase();
        restTimerTotal = restTimerBase();
    }
    clearInterval(restTimerInterval);
    restTimerEndAt = Date.now() + restTimerRemaining * 1000;
    setRestTimerToggleIcon(true);
    saveRestTimerState();
    restTimerInterval = setInterval(tickRestTimer, 1000);
    updateRestTimerDisplay();
}

function pauseRestTimer() {
    clearInterval(restTimerInterval);
    restTimerInterval = null;
    restTimerEndAt = null;
    setRestTimerToggleIcon(false);
    saveRestTimerState();
    updateRestTimerDisplay();
}

function resetRestTimer() {
    clearInterval(restTimerInterval);
    restTimerInterval = null;
    restTimerEndAt = null;
    restTimerRemaining = restTimerBase();
    restTimerTotal = restTimerBase();
    setRestTimerToggleIcon(false);
    saveRestTimerState();
    updateRestTimerDisplay();
}

// An exercise with a rest time of its own: the timer is set to it while it's open. One
// that's running or paused is left alone. It never starts by itself.
function setRestTimerOwn(secs) {
    const idle = !restTimerInterval && (restTimerRemaining === restTimerBase() || restTimerRemaining <= 0);
    restTimerOwn = secs || null;
    if (!idle) { renderCornerTimer(); return; }
    restTimerRemaining = restTimerTotal = restTimerBase();
    updateRestTimerDisplay();
}

// Restart from the default - used by the presets.
function restartRestTimer() {
    restTimerRemaining = restTimerDefault;
    restTimerTotal = restTimerDefault;
    startRestTimer();
}

// +15s / -15s: works running or paused. Running down to 0 just ends it.
function nudgeRestTimer(delta) {
    unlockRestTimerAudio();
    const remaining = restTimerInterval
        ? Math.max(0, Math.round((restTimerEndAt - Date.now()) / 1000))
        : restTimerRemaining;
    const next = Math.max(0, Math.min(REST_TIMER_MAX_MINUTES * 60 + 59, remaining + delta));
    if (next === 0) { resetRestTimer(); return; } // back to the default, ready for the next rest
    restTimerRemaining = next;
    if (delta > 0) restTimerTotal = Math.max(restTimerTotal, next);
    if (restTimerInterval) {
        restTimerEndAt = Date.now() + next * 1000;
    }
    saveRestTimerState();
    updateRestTimerDisplay();
}


// ============ REST TIMER PICKER (scroll wheels, like a classic timer app) ============
// No typing involved (mobile numeric keypads often can't enter ":" or "."
// anyway) - just two scroll-snap wheels read by scroll position on "Done".

const REST_TIMER_WHEEL_ITEM_HEIGHT = 36;
const REST_TIMER_MAX_MINUTES = 30;

function buildRestTimerWheel(id, max) {
    const wheel = document.getElementById(id);
    let html = '';
    for (let i = 0; i <= max; i++) {
        html += `<div class="wheel-picker-item">${String(i).padStart(2, '0')}</div>`;
    }
    wheel.innerHTML = html;
}

function scrollRestTimerWheelTo(id, value) {
    document.getElementById(id).scrollTop = value * REST_TIMER_WHEEL_ITEM_HEIGHT;
}

function readRestTimerWheel(id) {
    const wheel = document.getElementById(id);
    return Math.round(wheel.scrollTop / REST_TIMER_WHEEL_ITEM_HEIGHT);
}

function openRestTimerPicker() {
    if (restTimerInterval) return;
    const mins = Math.floor(restTimerRemaining / 60);
    const secs = restTimerRemaining % 60;
    document.getElementById('rest-timer-picker-overlay').classList.remove('hidden');
    // Set scroll position after the overlay is visible, so its layout exists.
    requestAnimationFrame(() => {
        scrollRestTimerWheelTo('rest-timer-minutes-wheel', mins);
        scrollRestTimerWheelTo('rest-timer-seconds-wheel', secs);
    });
}

function closeRestTimerPicker() {
    document.getElementById('rest-timer-picker-overlay').classList.add('hidden');
}

function applyRestTimerPicker() {
    const mins = readRestTimerWheel('rest-timer-minutes-wheel');
    const secs = readRestTimerWheel('rest-timer-seconds-wheel');
    const total = mins * 60 + secs;
    if (total > 0) {
        restTimerDefault = total;
        restTimerRemaining = total;
        restTimerTotal = total;
        saveRestTimerState();
    }
    updateRestTimerDisplay();
    closeRestTimerPicker();
}

function initRestTimer() {
    initCornerTimer();
    // Restore whatever was running/set before the app was closed or reloaded.
    loadRestTimerState();
    if (restTimerEndAt && restTimerRemaining > 0) {
        setRestTimerToggleIcon(true);
        restTimerInterval = setInterval(tickRestTimer, 1000);
    } else {
        // Not running. A timer that ran out (while open or closed) would
        // otherwise come back as 0:00 - start from the default (2:00 unless
        // the user picked another time) instead.
        restTimerEndAt = null;
        if (restTimerRemaining <= 0) restTimerRemaining = restTimerDefault;
        saveRestTimerState();
    }
    updateRestTimerDisplay();
    buildRestTimerWheel('rest-timer-minutes-wheel', REST_TIMER_MAX_MINUTES);
    buildRestTimerWheel('rest-timer-seconds-wheel', 59);

    document.getElementById('rest-timer-display').addEventListener('click', openRestTimerPicker);
    document.getElementById('rest-timer-picker-done').addEventListener('click', applyRestTimerPicker);
    document.getElementById('rest-timer-picker-cancel').addEventListener('click', closeRestTimerPicker);
    // Only a tap that starts outside closes it: the finger that held the time to
    // open it comes up over the overlay.
    const overlay = document.getElementById('rest-timer-picker-overlay');
    let pressedOutside = false;
    overlay.addEventListener('pointerdown', e => { pressedOutside = e.target === overlay; });
    overlay.addEventListener('click', e => {
        if (e.target === overlay && pressedOutside) closeRestTimerPicker();
        pressedOutside = false;
    });

    document.getElementById('rest-timer-toggle').addEventListener('click', () => {
        if (restTimerInterval) pauseRestTimer();
        else startRestTimer();
    });
    document.getElementById('rest-timer-reset').addEventListener('click', resetRestTimer);
    document.getElementById('rest-timer-minus').addEventListener('click', () => nudgeRestTimer(-15));
    document.getElementById('rest-timer-plus').addEventListener('click', () => nudgeRestTimer(15));

    // Presets set the default (what Reset goes back to)
    // and start counting right away.
    document.getElementById('rest-timer-presets').addEventListener('click', e => {
        const btn = e.target.closest('[data-secs]');
        if (!btn) return;
        restTimerDefault = parseInt(btn.dataset.secs, 10);
        restartRestTimer();
    });
}

// ============ CORNER REST TIMER ============
// Tiny chips at the right end of the active tab's sub-tab row (Log / Workouts
// Workout, Month / 3 Months / Year, ...), so the rest timer is one tap away
// on every tab without a page of its own. Same state as the Tools timer
// above (which is hidden now): idle = "2:00" + play; tap the time for
// - / + 15s chips; running = navy countdown with a thin bar that drains +
// pause; at 0:00 it flashes berry, beeps, then goes back to idle. Long-press
// the time (not running) for the scroll-wheel picker. Never starts on its
// own - no auto-start after Log Set, by choice.
// One element, moved into whichever tab is showing (moveCornerTimer()).

const CORNER_TIMER_CLOCK = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/></svg>';
const CORNER_TIMER_PLAY = '<svg width="9" height="10" viewBox="0 0 10 11" aria-hidden="true"><path d="M1.5 1v9l7.5-4.5z" fill="currentColor"/></svg>';
const CORNER_TIMER_PAUSE = '<svg width="9" height="10" viewBox="0 0 10 11" aria-hidden="true"><rect x="1.5" y="1" width="2.4" height="9" rx=".6" fill="currentColor"/><rect x="6.1" y="1" width="2.4" height="9" rx=".6" fill="currentColor"/></svg>';
const CORNER_TIMER_RESET = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.5-5.8"/><polyline points="4 3 4 8 9 8"/></svg>';

let cornerTimerOpen = false;     // - / + chips showing
let cornerTimerDoneUntil = 0;    // epoch ms the berry 0:00 flash ends
let cornerTimerCloseTimeout = null;
let cornerTimerDoneTimeout = null;

function cornerTimerEl() {
    return document.getElementById('corner-timer');
}

function cornerTimerRemaining() {
    return restTimerInterval
        ? Math.max(0, Math.round((restTimerEndAt - Date.now()) / 1000))
        : restTimerRemaining;
}

function renderCornerTimer() {
    const el = cornerTimerEl();
    if (!el) return;
    const running = !!restTimerInterval;
    const done = !running && Date.now() < cornerTimerDoneUntil;
    // A timer that ran out while the app was closed shows the default (play restarts from it).
    const left = cornerTimerRemaining();
    const remaining = done ? 0 : (!running && left <= 0 ? restTimerBase() : left);
    const paused = !running && !done && remaining !== restTimerBase();
    const total = Math.max(restTimerTotal, remaining, 1);
    const timeCls = running ? ' run' : done ? ' done' : paused ? ' paused' : '';
    const showClock = !running && !done && !cornerTimerOpen;
    let html = '';
    if (cornerTimerOpen && !done) html += '<button type="button" class="ct-chip ct-icon ct-pm" data-ct="minus" aria-label="15 seconds less">&minus;</button>';
    html += `<button type="button" class="ct-chip ct-time${timeCls}" data-ct="time" aria-label="Rest timer, ${formatRestTimer(remaining)}">${showClock ? CORNER_TIMER_CLOCK : ''}<span>${formatRestTimer(remaining)}</span>`
        + (running ? `<i class="ct-bar" style="width:${Math.round(100 * remaining / total)}%"></i>` : '') + '</button>';
    if (cornerTimerOpen && !done) html += '<button type="button" class="ct-chip ct-icon ct-pm" data-ct="plus" aria-label="15 seconds more">+</button>';
    if (cornerTimerOpen && paused) html += `<button type="button" class="ct-chip ct-icon" data-ct="reset" aria-label="Reset">${CORNER_TIMER_RESET}</button>`;
    html += running
        ? `<button type="button" class="ct-chip ct-icon" data-ct="toggle" aria-label="Pause">${CORNER_TIMER_PAUSE}</button>`
        : `<button type="button" class="ct-chip ct-icon ct-play" data-ct="toggle" aria-label="Start">${CORNER_TIMER_PLAY}</button>`;
    el.classList.toggle('open', cornerTimerOpen && !done);
    el.innerHTML = html;
}

// Put the chips in the sub-tab row of the tab that's showing.
function moveCornerTimer(tab) {
    const el = cornerTimerEl();
    const row = document.querySelector(`#tab-${tab} .subtabs`);
    if (el && row && el.parentElement !== row) row.appendChild(el);
}

// The - / + chips fold away again after a few quiet seconds.
function keepCornerTimerOpen() {
    clearTimeout(cornerTimerCloseTimeout);
    cornerTimerCloseTimeout = setTimeout(() => { cornerTimerOpen = false; renderCornerTimer(); }, 5000);
}

function flashCornerTimerDone() {
    cornerTimerOpen = false;
    cornerTimerDoneUntil = Date.now() + 3000;
    renderCornerTimer();
    clearTimeout(cornerTimerDoneTimeout);
    cornerTimerDoneTimeout = setTimeout(() => {
        cornerTimerDoneUntil = 0;
        if (!restTimerInterval && restTimerRemaining <= 0) resetRestTimer();
        else renderCornerTimer();
    }, 3000);
}

function cornerTimerInView() {
    const el = cornerTimerEl();
    if (!el || !el.offsetParent) return false;
    const r = el.getBoundingClientRect();
    const m = document.querySelector('main').getBoundingClientRect();
    return r.bottom > m.top && r.top < m.bottom;
}

function initCornerTimer() {
    const el = document.createElement('div');
    el.id = 'corner-timer';
    el.className = 'corner-timer';
    let pressTimer = null;
    let longPressed = false;
    el.addEventListener('click', e => {
        const btn = e.target.closest('[data-ct]');
        if (!btn) return;
        e.stopPropagation(); // the sub-tab rows listen for clicks too
        if (longPressed) { longPressed = false; return; }
        unlockRestTimerAudio();
        const action = btn.dataset.ct;
        if (action === 'time') {
            if (Date.now() < cornerTimerDoneUntil) return;
            cornerTimerOpen = !cornerTimerOpen;
            if (cornerTimerOpen) keepCornerTimerOpen(); else clearTimeout(cornerTimerCloseTimeout);
            renderCornerTimer();
        } else if (action === 'minus' || action === 'plus') {
            const delta = action === 'plus' ? 15 : -15;
            const atDefault = !restTimerInterval && restTimerRemaining === restTimerDefault && !restTimerOwn;
            if (atDefault) {
                // Idle: change the default rest itself, so it sticks for next time.
                restTimerDefault = Math.max(15, Math.min(REST_TIMER_MAX_MINUTES * 60 + 45, restTimerDefault + delta));
                restTimerRemaining = restTimerDefault;
                restTimerTotal = restTimerDefault;
                saveRestTimerState();
                updateRestTimerDisplay();
            } else {
                nudgeRestTimer(delta);
            }
            keepCornerTimerOpen();
        } else if (action === 'reset') {
            resetRestTimer();
            keepCornerTimerOpen();
        } else if (action === 'toggle') {
            cornerTimerDoneUntil = 0;
            if (restTimerInterval) pauseRestTimer();
            else {
                cornerTimerOpen = false;
                startRestTimer();
            }
        }
    });
    // Long-press the time to pick an exact rest on the scroll wheels.
    el.addEventListener('pointerdown', e => {
        longPressed = false;
        if (!e.target.closest('[data-ct="time"]') || restTimerInterval) return;
        pressTimer = setTimeout(() => { longPressed = true; openRestTimerPicker(); }, 550);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
        el.addEventListener(ev, () => clearTimeout(pressTimer)));
    el.addEventListener('contextmenu', e => e.preventDefault());
    const activeTab = document.querySelector('.tab-btn.active')?.dataset.tab || 'log';
    document.body.appendChild(el);
    moveCornerTimer(activeTab);
    renderCornerTimer();
}

// ============ TOOLS TAB ============
// Three sub-tools: a 1RM calculator/percent chart, a visual plate loader and
// the rest timer (moved here from the Workout tab).
// Nothing here is synced - the plate loader's bar/plates are device-local UI
// state in localStorage (like the rest timer), and the 1RM tool only reads logs.

let activeTool = 'onerm';

function initToolsTab() {
    document.querySelectorAll('#tools-subtabs .bg-option').forEach(btn => {
        btn.addEventListener('click', () => showTool(btn.dataset.tool));
    });
    initOneRmTool();
    initPlateLoader();
}

function showTool(tool) {
    activeTool = tool;
    showAboutYou(false);
    document.querySelectorAll('#tools-subtabs .bg-option').forEach(b => b.classList.toggle('selected', b.dataset.tool === tool));
    document.getElementById('tool-onerm').classList.toggle('hidden', tool !== 'onerm');
    document.getElementById('tool-plates').classList.toggle('hidden', tool !== 'plates');
    document.getElementById('tool-timer').classList.toggle('hidden', tool !== 'timer');
    document.getElementById('tool-data').classList.toggle('hidden', tool !== 'data');
    document.getElementById('tool-feedback').classList.toggle('hidden', tool !== 'feedback');
    if (tool === 'onerm') renderOneRmTool();
    else if (tool === 'plates') renderPlateLoader();
    else if (tool === 'data') renderExportTool();
    else if (tool === 'feedback') renderFeedbackTool(); // feedback.js
}

// ---- Export ----
// One CSV of everything: workout sets, cardio, bodyweight, nutrition, recipes and saved foods,
// one row each with a Type column, sorted by date. Columns that don't apply
// to a row's type are left blank, so it filters cleanly in a spreadsheet.

const ICON_DOWNLOAD = '<svg class="log-list-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
const EXPORT_CSV_HEADERS = ['Type', 'Date', 'Exercise', 'Category', 'Set', 'Weight (lb)', 'Reps', 'RPE (1-5)', 'Effort', 'Failed',
    'Time (min)', 'Distance (mi)', 'Zones', 'Bodyweight (lb)', 'Meal', 'Food', 'Portions', 'Calories', 'Protein (g)', 'Fat (g)', 'Carbs (g)', 'Note'];

function plural(n, word) {
    const many = word.endsWith('entry') ? word.replace(/entry$/, 'entries') : `${word}s`;
    return `${n.toLocaleString()} ${n === 1 ? word : many}`;
}

function renderExportTool() {
    const list = document.getElementById('data-export-list');
    list.innerHTML = `<button type="button" class="log-list-row data-row" id="export-all-btn"><span class="data-row-text"><span>Export sets, weigh-ins and food</span><span class="card-sub">CSV - your saved workouts and programs aren't in it</span></span>${ICON_DOWNLOAD}</button>`;
    document.getElementById('export-all-btn').addEventListener('click', () => {
        saveFile(`koala-mode-${todayStr()}.csv`, buildExportCsv(), 'text/csv');
    });
    if (typeof renderImportTool === 'function') renderImportTool(); // spreadsheet-import.js
    renderAccountSection();
}

// ============ ACCOUNT (Tools > Data) ============
// Who's signed in, privacy / support links, Sign Out, and Delete account.
// Apple requires an in-app way to delete an account (App Review 5.1.1(v)).

let accountDeleteOpen = false;

function signInMethod() {
    const ids = (currentUser && currentUser.providerData || []).map(p => p.providerId);
    if (ids.includes('password')) return 'password';
    if (ids.includes('google.com')) return 'google';
    if (ids.includes('apple.com')) return 'apple';
    return 'password';
}

// "Changes waiting for signal", when something saved here hasn't reached the
// server. Firestore keeps that list across restarts; it can't say how many.
let changesWaiting = false;
let waitingCheck = 0;

function checkWaitingChanges() {
    const check = ++waitingCheck;
    const show = waiting => {
        if (check !== waitingCheck) return;
        changesWaiting = waiting;
        document.getElementById('account-waiting')?.classList.toggle('hidden', !waiting);
    };
    // A normal save takes a moment too, so give it one before saying anything.
    const timer = setTimeout(() => show(true), navigator.onLine === false ? 100 : 2000);
    db.waitForPendingWrites().then(() => { clearTimeout(timer); show(false); }, () => clearTimeout(timer));
}

function showAboutYou(open) {
    document.getElementById('tool-data').classList.toggle('about-open', open);
    if (!open) return;
    const { sex, heightIn } = getProfile();
    showPickedSex('about', sex);
    document.getElementById('about-height-ft').value = heightIn ? Math.floor(heightIn / 12) : '';
    document.getElementById('about-height-in').value = heightIn ? heightIn % 12 : '';
    document.querySelector('main').scrollTop = 0;
}

function initAboutYou() {
    initProfileFields('about');
    document.getElementById('about-back').addEventListener('click', () => {
        document.activeElement?.blur?.(); // saves a height still being typed
        showAboutYou(false);
        renderAccountSection();
    });
}

function aboutYouSummary() {
    const { sex, heightIn } = getProfile();
    return [sex === 'female' ? 'Female' : sex === 'male' ? 'Male' : '',
        heightIn ? `${Math.floor(heightIn / 12)} ft ${heightIn % 12} in` : ''].filter(Boolean).join(', ') || 'Sex and height';
}

function renderAccountSection() {
    const el = document.getElementById('account-section');
    if (!el || !currentUser) return;
    const who = currentUser.email ? escapeHtml(currentUser.email) : 'your account';
    const linkRow = (href, label) => `<a class="log-list-row" href="${href}" target="_blank" rel="noopener"><span>${label}</span>${ICON_CHEVRON}</a>`;
    let html = `<div class="account-who">Signed in as ${who}<div id="account-waiting" class="account-waiting${changesWaiting ? '' : ' hidden'}" role="status">Changes waiting for signal</div></div>
        <div class="log-list">
            <button type="button" class="log-list-row data-row" id="account-about-btn"><span class="data-row-text"><span>About you</span><span class="card-sub">${aboutYouSummary()}</span></span>${ICON_CHEVRON}</button>
            ${linkRow('privacy.html', 'Privacy policy')}
            ${linkRow('support.html', 'Help and support')}
            <button type="button" class="log-list-row" id="account-sign-out">Sign out</button>
            <button type="button" class="log-list-row account-delete-row" id="account-delete-btn">Delete account</button>
        </div>`;
    if (accountDeleteOpen) html += accountDeletePanelHtml();
    // A data sync can re-render this page while the password is being typed.
    const oldPw = document.getElementById('account-delete-password');
    const typed = oldPw ? oldPw.value : '';
    el.innerHTML = html;
    const newPw = document.getElementById('account-delete-password');
    if (newPw && typed) newPw.value = typed;

    checkWaitingChanges();
    document.getElementById('account-about-btn').addEventListener('click', () => showAboutYou(true));
    document.getElementById('account-sign-out').addEventListener('click', () => auth.signOut());
    document.getElementById('account-delete-btn').addEventListener('click', () => {
        accountDeleteOpen = !accountDeleteOpen;
        renderAccountSection();
        if (accountDeleteOpen) {
            const pw = document.getElementById('account-delete-password');
            (pw || document.getElementById('account-delete-confirm')).scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
    });
    if (accountDeleteOpen) wireAccountDeletePanel();
}

function accountDeletePanelHtml() {
    const counts = [plural(getLogs().length, 'set'), plural(getPlans().length, 'saved workout'),
        plural(getBodyweight().length, 'weigh-in'), plural(getNutrition().length, 'nutrition entry')].join(', ');
    const method = signInMethod();
    const confirmLine = method === 'password'
        ? '<input type="password" id="account-delete-password" class="account-delete-password" placeholder="Your password" aria-label="Your password" autocomplete="current-password">'
        : `<p class="account-delete-note">You'll sign in with ${method === 'google' ? 'Google' : 'Apple'} once more to confirm.</p>`;
    return `<div class="account-delete-panel" id="account-delete-panel">
        <p class="account-delete-title">Delete your account?</p>
        <p class="account-delete-note">This removes your sign-in and everything saved with it: ${escapeHtml(counts)}, exercises and settings. It can't be undone. To keep a copy of your sets, weigh-ins and food, use Export above first.</p>
        ${confirmLine}
        <div class="account-delete-error hidden" id="account-delete-error"></div>
        <div class="account-delete-actions">
            <button type="button" class="link-btn" id="account-delete-cancel">Cancel</button>
            <button type="button" class="account-delete-confirm" id="account-delete-confirm">Delete Account</button>
        </div>
    </div>`;
}

function wireAccountDeletePanel() {
    document.getElementById('account-delete-cancel').addEventListener('click', () => {
        accountDeleteOpen = false;
        renderAccountSection();
    });
    const pw = document.getElementById('account-delete-password');
    if (pw) pw.addEventListener('keydown', e => { if (e.key === 'Enter') deleteAccount(); });
    document.getElementById('account-delete-confirm').addEventListener('click', deleteAccount);
}

function showAccountDeleteError(text) {
    const el = document.getElementById('account-delete-error');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
}

let accountDeleting = false;

// Order matters: confirm the sign-in first (Firebase only deletes a user who
// signed in recently, and it proves it's really them), then delete the data
// while still signed in (the security rules need the uid), then the user.
async function deleteAccount() {
    if (accountDeleting) return;
    showAccountDeleteError(null);
    if (!navigator.onLine) {
        showAccountDeleteError('No connection. Deleting needs the internet, so try again once you are online.');
        return;
    }
    const user = auth.currentUser;
    if (!user) return;
    const method = signInMethod();
    const btn = document.getElementById('account-delete-confirm');

    try {
        if (method === 'password') {
            const password = document.getElementById('account-delete-password').value;
            if (!password) {
                showAccountDeleteError('Type your password to confirm.');
                document.getElementById('account-delete-password').focus();
                return;
            }
            await user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(user.email, password));
        } else {
            await user.reauthenticateWithPopup(method === 'google' ? new firebase.auth.GoogleAuthProvider() : appleAuthProvider());
        }
    } catch (err) {
        const wrongPw = ['auth/invalid-credential', 'auth/invalid-login-credentials', 'auth/wrong-password'].includes(err && err.code);
        showAccountDeleteError(wrongPw ? "That password isn't right." : friendlyAuthError(err));
        return;
    }

    accountDeleting = true;
    btn.disabled = true;
    btn.textContent = 'Deleting...';
    try {
        stopSync(); // no listeners re-rendering (or re-saving) while the docs disappear
        const uid = user.uid;
        const appData = await db.collection('users').doc(uid).collection('appData').get();
        // Every doc under appData, not just DATA_KEYS - this also catches the
        // "seeded" marker and anything a future key adds.
        const refs = appData.docs.map(d => d.ref);
        for (let i = 0; i < refs.length; i += 400) {
            const batch = db.batch();
            refs.slice(i, i + 400).forEach(ref => batch.delete(ref));
            await batch.commit();
        }
        await user.delete();
        // Device-local leftovers (rest timer, plate loader, import history, hints).
        try {
            Object.keys(localStorage).filter(k => k.startsWith('koala-mode')).forEach(k => localStorage.removeItem(k));
        } catch (e) { /* storage unavailable - nothing to clear */ }
        accountDeleteOpen = false;
        // Land on the sign-in page (not sign-up, if this page load started there).
        if (authMode !== 'signin') document.getElementById('auth-back-to-signin').click();
        showAuthMessage('Your account and all of its data were deleted.', true);
    } catch (err) {
        console.error('Delete account failed:', err);
        // Data may be partly gone at this point; reloading resyncs what's left.
        showAccountDeleteError("Something went wrong and the account wasn't fully deleted. Reload and try again.");
        btn.disabled = false;
        btn.textContent = 'Delete Account';
    } finally {
        accountDeleting = false;
    }
}

function csvCell(v) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildExportCsv() {
    const exById = new Map(getExercises().map(e => [e.id, e]));
    const cardioCat = getCardioCategory();
    const blank = () => Object.fromEntries(EXPORT_CSV_HEADERS.map(h => [h, '']));
    // order: within a day, sets/cardio first (by exercise, then set), then
    // bodyweight, then nutrition.
    const rows = [];
    getLogs().forEach(l => {
        const ex = exById.get(l.exerciseId);
        const isCardio = (ex && ex.category === cardioCat) || l.totalTime != null || l.distance != null;
        const r = blank();
        Object.assign(r, {
            'Type': isCardio ? 'Cardio' : 'Set',
            'Date': l.date,
            'Exercise': ex ? ex.name : l.exerciseId,
            'Category': ex ? ex.category : '',
            'Note': l.comment || '',
        });
        if (isCardio) {
            Object.assign(r, { 'Time (min)': l.totalTime ?? '', 'Distance (mi)': l.distance ?? '', 'Zones': cardioZonesText(l) });
        } else {
            Object.assign(r, {
                'Set': l.set ?? '', 'Weight (lb)': l.weight ?? '', 'Reps': l.reps ?? '',
                'RPE (1-5)': l.rpe ?? '', 'Effort': l.effort || '', 'Failed': l.failed ? 'yes' : '',
            });
        }
        rows.push({ r, order: 0, sub: r['Exercise'], n: l.set ?? 0, id: l.id });
    });
    getBodyweight().forEach(b => {
        const r = blank();
        Object.assign(r, { 'Type': 'Bodyweight', 'Date': b.date, 'Bodyweight (lb)': b.weight ?? '', 'Note': b.comment || '' });
        rows.push({ r, order: 1, sub: '', n: 0, id: b.id });
    });
    getNutrition().forEach(e => {
        const r = blank();
        Object.assign(r, {
            'Type': 'Nutrition', 'Date': e.date, 'Meal': e.meal || '', 'Food': e.name || '', 'Portions': e.portions ?? '',
            'Calories': e.calories ?? '', 'Protein (g)': e.protein ?? '', 'Fat (g)': e.fat ?? '', 'Carbs (g)': e.carbs ?? '',
        });
        rows.push({ r, order: 2, sub: '', n: 0, id: e.id });
    });
    rows.sort((a, b) => a.r['Date'].localeCompare(b.r['Date'])
        || a.order - b.order
        || a.sub.localeCompare(b.sub)
        || a.n - b.n
        || a.id - b.id);
    // Recipes have no day: at the end, with the numbers for the whole recipe.
    getRecipes().forEach(recipe => {
        const whole = recipePortion(recipe, recipe.portions || 1);
        rows.push({ r: {
            ...blank(), 'Type': 'Recipe', 'Food': recipe.name, 'Portions': recipe.portions ?? '',
            'Calories': whole.calories ?? '', 'Protein (g)': whole.protein ?? '', 'Fat (g)': whole.fat ?? '', 'Carbs (g)': whole.carbs ?? '',
            'Note': (recipe.ingredients || []).map(x => [x.amount, x.name].filter(Boolean).join(' ')).join('; '),
        } });
    });
    // Saved foods too, with the numbers for one portion.
    getFoods().forEach(f => {
        rows.push({ r: {
            ...blank(), 'Type': 'Food', 'Food': f.name, 'Portions': 1,
            'Calories': f.calories ?? '', 'Protein (g)': f.protein ?? '', 'Fat (g)': f.fat ?? '', 'Carbs (g)': f.carbs ?? '', 'Note': f.serving || '',
        } });
    });
    const lines = [EXPORT_CSV_HEADERS, ...rows.map(x => EXPORT_CSV_HEADERS.map(h => x.r[h]))];
    // BOM so Excel reads it as UTF-8 (exercise names / notes with accents).
    return '\uFEFF' + lines.map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// On a phone the share sheet is the way to get a file into Files / Drive /
// email (a download link in a home-screen PWA just opens a preview), so use
// it there; everywhere else a normal download.
async function saveFile(name, text, type) {
    const file = new File([text], name, { type });
    const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (isTouch && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({ files: [file], title: name });
            return;
        } catch (err) {
            if (err.name === 'AbortError') return;
            console.warn('Share failed, falling back to download:', err);
        }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- 1RM ----

const ONERM_LIFTS = {
    bench: { match: /bench/i, preferred: /^(barbell )?bench( press)?$/i },
    squat: { match: /squat/i, preferred: /^(barbell |back )?squat$/i },
    deadlift: { match: /deadlift|\bdl\b/i, preferred: /^(conventional |barbell )?deadlift$/i },
    other: { match: /.*/, preferred: null },
};
// Nothing below 60% - lighter than that is warm-up territory, not a working set.
const ONERM_PERCENTS = [100, 90, 80, 70, 60];
// The % of Max chips run light to heavy, left to right, like the RPE chips.
const PERCENT_CHIPS = [...ONERM_PERCENTS].reverse();

let oneRmLift = 'bench';
// Last-chosen exercise per lift (null = manual entry), so switching lifts
// back and forth doesn't lose your pick. Not persisted.
const oneRmExerciseByLift = {};
const oneRmPicked = {};  // lifts whose exercise was chosen by hand
let oneRmTyped = false;  // weight / reps typed by hand: keep them on a redraw
let oneRmOpen = false;   // "Try another set" was tapped: the two boxes show

function roundToPlate(weight) {
    return Math.round(weight / 5) * 5;
}

// Reps you could expect at a given % of 1RM - the Epley formula solved for reps.
// Reps to prefill when a % of max preset is picked (log chips, Tools table).
function presetRepsForPercent(pct) {
    return pct >= 100 ? 1 : repsAtPercent(pct);
}

function repsAtPercent(pct) {
    if (pct >= 100) return 1;
    return Math.max(1, Math.round(30 * (100 / pct - 1)));
}

function oneRmCandidateExercises(lift) {
    const cardio = getCardioCategory();
    const liftDef = ONERM_LIFTS[lift];
    return getExercises().filter(e => e.category !== cardio && liftDef.match.test(e.name)).sort(byExerciseName);
}

// Best estimated-1RM set from the exercise's last 30 days of logging
// (relative to its most recent session, so a break doesn't empty it) -
// "current" strength rather than an all-time best from a year ago.
// reps / maxReps: how high a set counts, and with its reps left (recommendedWeight()).
function recentBestOneRmSet(exerciseId, reps = 10, maxReps = RPE_MAX_REPS) {
    const sets = getLogs().filter(l => l.exerciseId === exerciseId && countsTowardStats(l) && l.weight != null && l.reps > 0);
    if (sets.length === 0) return null;
    const lastDate = sets.reduce((max, l) => (l.date > max ? l.date : max), '');
    // Worked out in UTC: local time drifts a day across a clock change.
    const cutoffStr = new Date(Date.parse(lastDate) - 30 * 86400000).toISOString().slice(0, 10);
    const recent = sets.filter(l => l.date >= cutoffStr);
    // Prefer sets of 10 reps or fewer, where the estimate is trustworthy -
    // a 20-rep set inflates it. Fall back to any set if that's all there is.
    const reliable = recent.filter(l => l.reps <= reps);
    return (reliable.length ? reliable : recent)
        .reduce((best, l) => (!best || setOneRepMax(l, maxReps) > setOneRepMax(best, maxReps) ? l : best), null);
}

// What a chip opens on until you pick an exercise yourself: the lift's main
// exercise or, for Other, the heaviest of the rest on the last day you did any.
function defaultOneRmExercise(lift) {
    const withData = oneRmCandidateExercises(lift).filter(e => recentBestOneRmSet(e.id));
    if (lift !== 'other') return withData.find(e => ONERM_LIFTS[lift].preferred.test(e.name)) || withData[0] || null;
    const onOtherChips = ['bench', 'squat', 'deadlift'].map(l => (defaultOneRmExercise(l) || {}).id);
    const rest = withData.filter(e => !onOtherChips.includes(e.id));
    const lastDay = {};
    getLogs().forEach(l => {
        if (l.weight > 0 && l.reps > 0 && countsTowardStats(l) && !(lastDay[l.exerciseId] >= l.date)) lastDay[l.exerciseId] = l.date;
    });
    const oneRm = e => setOneRepMax(recentBestOneRmSet(e.id));
    return (rest.length ? rest : withData).reduce((pick, e) => {
        if (!pick || (lastDay[e.id] || '') > (lastDay[pick.id] || '')) return e;
        return lastDay[e.id] === lastDay[pick.id] && oneRm(e) > oneRm(pick) ? e : pick;
    }, null);
}

function renderOneRmTool() {
    document.querySelectorAll('#onerm-lift-chips .bg-option').forEach(b => b.classList.toggle('selected', b.dataset.lift === oneRmLift));

    const candidates = oneRmCandidateExercises(oneRmLift);
    // Follows your log until you pick or type something, so a lift's first
    // sets show up here without a restart.
    if (!oneRmPicked[oneRmLift] && !oneRmTyped) {
        const pick = defaultOneRmExercise(oneRmLift);
        oneRmExerciseByLift[oneRmLift] = pick ? pick.id : null;
    }
    const exercise = candidates.find(e => e.id === oneRmExerciseByLift[oneRmLift]) || null;
    if (!exercise) oneRmExerciseByLift[oneRmLift] = null; // deleted since
    document.getElementById('onerm-exercise-name').textContent = exercise ? exercise.name : 'Enter manually';
    document.getElementById('onerm-exercise').innerHTML = `<option value="">Enter manually</option>` + candidates.map(e =>
        `<option value="${escapeHtml(e.id)}"${e === exercise ? ' selected' : ''}>${escapeHtml(e.name)}${oneRmLift === 'other' ? ` (${escapeHtml(e.category)})` : ''}</option>`).join('');

    const best = exercise ? recentBestOneRmSet(exercise.id) : null;
    if (!oneRmTyped) {
        document.getElementById('onerm-weight').value = best ? best.weight : '';
        document.getElementById('onerm-reps').value = best ? best.reps : '';
    }
    // Nothing logged with a weight: there's no answer to lead with, so the
    // boxes are open and there's nothing to go back to.
    const open = oneRmOpen || oneRmTyped || !best;
    document.getElementById('onerm-inputs').classList.toggle('hidden', !open);
    document.getElementById('onerm-from').classList.toggle('hidden', open);
    document.getElementById('onerm-back').classList.toggle('hidden', !open || !best);
    document.getElementById('onerm-change').classList.toggle('hidden', open);
    if (best) {
        document.getElementById('onerm-source').textContent = `${best.weight} \u00d7 ${best.reps}${setRpe(best) ? `, RPE ${setRpe(best)}` : ''} on ${formatHistoryDate(best.date)}`;
        document.getElementById('onerm-back').textContent = `Back to ${best.weight} \u00d7 ${best.reps}`;
    }

    renderOneRmResult();

    const chartEl = document.getElementById('onerm-trend-chart');
    const points = best ? computeExerciseTrendPoints(exercise.id, 'e1rm') : [];
    chartEl.classList.toggle('hidden', points.length < 2);
    document.getElementById('onerm-change').innerHTML = '';
    if (points.length >= 2) {
        chartEl.innerHTML = buildTrendChartHTML(points, { trendSpread: LIFT_TREND_SPREAD });
        document.getElementById('onerm-change').innerHTML = chartChangeHtml(points); // the trend line's change, so after the chart
        // Tap a point: that day's sets for the exercise, same panel and mini
        // plot as the Workout tab's history chart.
        const byDate = Object.fromEntries(computeExerciseDaySets(exercise.id).map(d => [d.date, d]));
        wireTrendChart(chartEl, {
            tooltipHtml: (date, label) => byDate[date]
                ? daySetsPanelHtml(byDate[date], (label || '').replace(/^[^:]*:\s*/, ''))
                : escapeHtml(label || ''),
        });
    }
}

function renderOneRmResult() {
    const weight = parseFloat(document.getElementById('onerm-weight').value);
    const reps = parseInt(document.getElementById('onerm-reps').value, 10);
    // Numbers typed by hand have no RPE; the set from your log keeps its own.
    const best = oneRmTyped ? null : recentBestOneRmSet(oneRmExerciseByLift[oneRmLift]);
    const oneRm = best ? setOneRepMax(best) : weight > 0 && reps > 0 ? estimateOneRepMax(weight, reps) : null;
    document.getElementById('onerm-result').innerHTML = oneRm ? `${Math.round(oneRm)}<small>lb</small>` : '-';
    // With "Enter manually" there's no set log to open, so the rows are only text.
    const canOpen = !!oneRmExerciseByLift[oneRmLift];
    document.getElementById('onerm-rows').innerHTML = !oneRm ? '' : ONERM_PERCENTS.map(pct => {
        const w = roundToPlate(oneRm * pct / 100);
        const cells = `<span class="onerm-pct">${pct}%</span><span class="onerm-weight">${w} lb</span><span class="onerm-reps">${pct === 100 ? '1 rep' : `~${repsAtPercent(pct)} reps`}</span>`;
        return canOpen ? `<button type="button" class="onerm-row" data-load="${w}" data-pct="${pct}">${cells}${ICON_CHEVRON}</button>` : `<div class="onerm-row">${cells}</div>`;
    }).join('');
}

function initOneRmTool() {
    // Back to the logged set, with the boxes closed.
    const reset = () => { oneRmTyped = oneRmOpen = false; };
    document.querySelectorAll('#onerm-lift-chips .bg-option').forEach(btn => {
        btn.addEventListener('click', () => {
            oneRmLift = btn.dataset.lift;
            reset();
            renderOneRmTool();
        });
    });
    document.getElementById('onerm-exercise').addEventListener('change', e => {
        oneRmExerciseByLift[oneRmLift] = e.target.value || null;
        oneRmPicked[oneRmLift] = true;
        reset();
        renderOneRmTool();
    });
    document.getElementById('onerm-try').addEventListener('click', () => {
        oneRmOpen = true;
        renderOneRmTool();
        const input = document.getElementById('onerm-weight');
        input.focus();
        input.select();
    });
    document.getElementById('onerm-back').addEventListener('click', () => {
        reset();
        renderOneRmTool();
    });
    ['onerm-weight', 'onerm-reps'].forEach(id => {
        document.getElementById(id).addEventListener('input', () => {
            oneRmTyped = true;
            renderOneRmResult();
        });
    });
    // Tapping a percent row opens that exercise's set log on the Workout
    // tab with the weight filled in.
    document.getElementById('onerm-rows').addEventListener('click', e => {
        const row = e.target.closest('[data-load]');
        const exercise = row && getExercises().find(x => x.id === oneRmExerciseByLift[oneRmLift]);
        if (!exercise) return;
        switchTab('log');
        showWorkoutPane('log');
        logOpenCategory = exercise.category;
        selectLogExercise(exercise.id);
        const input = document.getElementById('log-weight');
        input.value = parseFloat(row.dataset.load);
        setLogRepsSuggestion(presetRepsForPercent(parseInt(row.dataset.pct, 10)));
        input.dispatchEvent(new Event('input'));
        document.querySelector('main').scrollTop = 0;
    });
}

// ---- Plate loader ----
// Plates are stored per side, heaviest first (how a bar is actually loaded:
// big plates inside, small ones outside). Adding a plate re-sorts; "Remove
// last" takes off the outermost (smallest) one, like you would on the bar.

const PLATE_LOADER_STORAGE_KEY = 'koala-mode-plate-loader';
const PLATE_WEIGHTS = [45, 35, 25, 10, 5, 2.5];
// Tapping the bar on the drawing cycles through these (no separate picker).
const BAR_WEIGHTS = [45, 35, 25, 15, 0];
// Add-plate button diameters (px), roughly proportional to real plates.
const PLATE_BUTTON_SIZE = { 45: 58, 35: 53, 25: 47, 10: 40, 5: 35, 2.5: 31 };
const PLATE_DRAW = { // height / thickness in SVG units
    45: [118, 16], 35: [104, 14], 25: [88, 12], 10: [64, 9], 5: [50, 7], 2.5: [40, 6],
};

let plateBar = 45;
let platesPerSide = [];

function savePlateLoaderState() {
    try { localStorage.setItem(PLATE_LOADER_STORAGE_KEY, JSON.stringify({ bar: plateBar, plates: platesPerSide })); } catch (e) { /* ignore */ }
}

function loadPlateLoaderState() {
    try {
        const saved = JSON.parse(localStorage.getItem(PLATE_LOADER_STORAGE_KEY) || 'null');
        if (!saved) return;
        if (BAR_WEIGHTS.includes(saved.bar)) plateBar = saved.bar;
        if (Array.isArray(saved.plates)) platesPerSide = saved.plates.filter(p => PLATE_WEIGHTS.includes(p));
    } catch (e) { /* ignore corrupt storage */ }
}

function plateTotal() {
    return plateBar + 2 * platesPerSide.reduce((sum, p) => sum + p, 0);
}

function formatLb(n) {
    return `${Number.isInteger(n) ? n : n.toFixed(1)}`;
}

function buildBarSvg() {
    const width = 360, height = 140, cy = height / 2;
    const collarX = 112; // where plates start on each side (distance from the edge)
    const sleeveEnd = 6;
    let totalThickness = platesPerSide.reduce((sum, p) => sum + PLATE_DRAW[p][1] + 2, 0);
    const room = collarX - sleeveEnd - 4;
    const squeeze = totalThickness > room ? room / totalThickness : 1;

    let svg = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Loaded bar">`;
    // shaft + sleeves
    svg += `<rect x="${collarX}" y="${cy - 3}" width="${width - collarX * 2}" height="6" rx="2" fill="#b8b8c0"/>`;
    svg += `<rect x="${sleeveEnd}" y="${cy - 6}" width="${collarX - sleeveEnd}" height="12" rx="3" fill="#d0d0d6"/>`;
    svg += `<rect x="${width - collarX}" y="${cy - 6}" width="${collarX - sleeveEnd}" height="12" rx="3" fill="#d0d0d6"/>`;
    svg += `<rect x="${collarX - 4}" y="${cy - 12}" width="6" height="24" rx="2" fill="#8d8d96"/>`;
    svg += `<rect x="${width - collarX - 2}" y="${cy - 12}" width="6" height="24" rx="2" fill="#8d8d96"/>`;

    let offset = 0;
    let hitAreas = '';
    platesPerSide.forEach((p, idx) => {
        const [h, t0] = PLATE_DRAW[p];
        const t = t0 * squeeze;
        const fill = p >= 25 ? 'var(--accent)' : p >= 10 ? 'var(--accent-mid)' : 'var(--accent-light)';
        const leftX = collarX - 4 - offset - t;
        const rightX = width - collarX + 4 + offset;
        svg += `<rect x="${leftX.toFixed(1)}" y="${cy - h / 2}" width="${t.toFixed(1)}" height="${h}" rx="2" fill="${fill}"/>`;
        svg += `<rect x="${rightX.toFixed(1)}" y="${cy - h / 2}" width="${t.toFixed(1)}" height="${h}" rx="2" fill="${fill}"/>`;
        // Invisible, slightly wider tap targets so thin plates are still
        // tappable; drawn later so they sit on top.
        const hitW = Math.max(t, 12);
        [leftX, rightX].forEach(x => {
            hitAreas += `<rect class="bar-plate-hit" data-idx="${idx}" x="${(x + t / 2 - hitW / 2).toFixed(1)}" y="${cy - h / 2}" width="${hitW.toFixed(1)}" height="${h}" fill="transparent"/>`;
        });
        if (t >= 9) {
            [leftX, rightX].forEach(x => {
                const tx = (x + t / 2).toFixed(1);
                svg += `<text x="${tx}" y="${cy}" font-size="8" fill="#fff" text-anchor="middle" dominant-baseline="central" transform="rotate(-90 ${tx} ${cy})">${formatLb(p)}</text>`;
            });
        }
        offset += t + 2 * squeeze;
    });
    svg += `<text x="${width / 2}" y="${cy + 20}" font-size="7" fill="var(--accent)" text-anchor="middle" text-decoration="underline">${plateBar ? `${plateBar} lb bar` : 'No bar'}</text>`;
    // Whole bar (shaft, sleeves and its label) is one tap target that cycles
    // the bar weight; plate hit areas are drawn after it so they win.
    svg += `<rect class="bar-hit" x="0" y="${cy - 14}" width="${width}" height="44" fill="transparent"/>`;
    svg += hitAreas;
    svg += `</svg>`;
    return svg;
}

function renderPlateLoader() {
    document.getElementById('plates-total').textContent = `${formatLb(plateTotal())} lb`;
    document.getElementById('plates-visual').innerHTML = buildBarSvg();
    document.getElementById('plates-clear').disabled = platesPerSide.length === 0;
}

function addPlate(p) {
    platesPerSide.push(p);
    platesPerSide.sort((a, b) => b - a);
    savePlateLoaderState();
    renderPlateLoader();
}

// Fill the bar for a target total, heaviest plates first. If the exact
// number can't be made with these plates, loads the closest lighter total
// and says so.
function loadPlatesForTarget(target) {
    let perSide = (target - plateBar) / 2;
    platesPerSide = [];
    if (perSide > 0) {
        PLATE_WEIGHTS.forEach(p => {
            while (perSide >= p - 1e-9) { platesPerSide.push(p); perSide -= p; }
        });
    }
    savePlateLoaderState();
    renderPlateLoader();
    const total = plateTotal();
    if (Math.abs(total - target) > 1e-9) {
        showToast(escapeHtml(target < plateBar
            ? `${formatLb(target)} lb is lighter than the bar.`
            : `Can't make exactly ${formatLb(target)} lb - loaded ${formatLb(total)} lb.`));
    }
}

function initPlateLoader() {
    loadPlateLoaderState();
    document.getElementById('plates-buttons').innerHTML = PLATE_WEIGHTS.map(p =>
        `<button type="button" class="plate-btn" data-plate="${p}" style="width:${PLATE_BUTTON_SIZE[p]}px;height:${PLATE_BUTTON_SIZE[p]}px">${formatLb(p)}</button>`).join('');
    document.getElementById('plates-buttons').addEventListener('click', e => {
        const btn = e.target.closest('[data-plate]');
        if (btn) addPlate(parseFloat(btn.dataset.plate));
    });
    // Tap a plate on the drawn bar to take that pair off, or the bar itself
    // to cycle its weight.
    document.getElementById('plates-visual').addEventListener('click', e => {
        if (e.target.closest('.bar-hit')) {
            plateBar = BAR_WEIGHTS[(BAR_WEIGHTS.indexOf(plateBar) + 1) % BAR_WEIGHTS.length];
            savePlateLoaderState();
            renderPlateLoader();
            return;
        }
        const hit = e.target.closest('.bar-plate-hit');
        if (!hit) return;
        platesPerSide.splice(parseInt(hit.dataset.idx, 10), 1);
        savePlateLoaderState();
        renderPlateLoader();
    });
    document.getElementById('plates-clear').addEventListener('click', () => {
        platesPerSide = [];
        savePlateLoaderState();
        renderPlateLoader();
    });
    document.getElementById('plates-target-form').addEventListener('submit', e => {
        e.preventDefault();
        const target = parseFloat(document.getElementById('plates-target').value);
        if (target > 0) loadPlatesForTarget(target);
        document.getElementById('plates-target').blur();
    });
    renderPlateLoader();
}

// ============ INIT ============

function renderEverything() {
    renderLogCategoryStep();
    renderPlanFilterChips();
    renderPlanList();
    renderCategoryManager();
    renderFoodDay();
    if (isBodyHistoryVisible()) {
        renderBodyCharts();
    }
    renderQuestionsManager();
    refreshReviewView();
    renderCalendar();
    if (activeTool === 'data') renderExportTool();
    if (typeof renderProgramViews === 'function') renderProgramViews();
}

// A date input lying invisibly over what looks like the button (inside a
// .date-picker-wrap): a tap on it opens the native picker.
function wireDateOverlay(input) {
    input.classList.add('date-overlay-input');
    input.addEventListener('click', () => {
        // Desktop Chrome only opens the picker from its own icon, so
        // ask for it explicitly; harmless where the tap already opened it.
        try {
            if (input.showPicker) input.showPicker();
        } catch (err) {
            // Blocked (e.g. the preview's cross-origin iframe): show the
            // field itself until a date is picked.
            input.classList.add('date-fallback-input');
        }
    });
    const restore = () => input.classList.remove('date-fallback-input');
    input.addEventListener('change', restore);
    input.addEventListener('blur', restore);
}

// Every date input in the app is visually hidden (.visually-hidden-date) in
// favor of a calendar-icon button (.date-picker-btn) that opens the native
// picker directly - no visible "MM/DD/YYYY" field anywhere. Each button is
// immediately followed by its date input in the markup, so one delegated
// pass wires all of them instead of a per-form listener.
function initDatePickerButtons() {
    document.querySelectorAll('.date-picker-btn').forEach(btn => {
        const input = btn.nextElementSibling;
        btn.insertAdjacentHTML('beforeend', '<span class="date-picker-label"></span>');
        // The real date input sits invisibly on top of the button, so a tap
        // lands on the input itself and opens the native picker. iOS Safari
        // ignores a hidden input's showPicker(), which is why the button did
        // nothing on iPhones.
        const wrap = document.createElement('span');
        wrap.className = 'date-picker-wrap';
        btn.parentNode.insertBefore(wrap, btn);
        wrap.append(btn, input);
        btn.tabIndex = -1;
        btn.setAttribute('aria-hidden', 'true'); // the input on top is the real control
        input.setAttribute('aria-label', 'Date');
        wireDateOverlay(input);
        input.addEventListener('change', () => syncDateLabel(input));
        input.addEventListener('input', () => syncDateLabel(input));
        syncDateLabel(input);
    });
}

// "Today" / "Yesterday" / "Dec 9" (plus the year if it isn't this year).
function friendlyDateLabel(iso) {
    if (!iso) return 'Pick date';
    const today = todayStr();
    if (iso === today) return 'Today';
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    const opts = { month: 'short', day: 'numeric' };
    if (String(y) !== today.slice(0, 4)) opts.year = 'numeric';
    return date.toLocaleDateString(undefined, opts);
}

// Programmatic .value assignments don't fire change/input events, so every
// place that sets a date input in code goes through setDateValue() to keep
// the visible label next to the calendar icon in sync.
function syncDateLabel(input) {
    const btn = input.previousElementSibling;
    if (!btn || !btn.classList.contains('date-picker-btn')) return;
    const label = btn.querySelector('.date-picker-label');
    if (label) label.textContent = friendlyDateLabel(input.value);
    btn.classList.toggle('not-today', !!input.value && input.value !== todayStr());
}

function setDateValue(id, value) {
    const input = document.getElementById(id);
    input.value = value;
    syncDateLabel(input);
}

// iOS keeps a home-screen PWA alive in the background for a long time, so
// the app can be reopened on a new day with every form's date still set to
// yesterday. When the app comes back to the foreground on a new day, any
// date input still sitting on the old "today" moves to the new today (a
// deliberately backdated date is left alone), and today-based views refresh.
let lastSeenDay = null;

function handleDayRollover() {
    const today = todayStr();
    if (lastSeenDay && lastSeenDay !== today) {
        // A planned workout running past midnight keeps its own date (its date
        // chips are hidden, so a jump to the new day would split the workout).
        moveUntouchedSessionToToday();
        const keep = detailInSession() ? ['log-date', 'cardio-date'] : [];
        document.querySelectorAll('input[type="date"]').forEach(input => {
            if (keep.includes(input.id)) input.value = activeSession.date;
            else if (input.value === lastSeenDay) input.value = today;
        });
        renderFoodDay();
        renderLogCategoryStep(); // the "Today" row
        renderCalendar();
        if (typeof renderProgress === 'function') renderProgress(); // "Today" on the lifts
        if (typeof renderProgramUpNext === 'function') renderProgramUpNext();
        if (logCurrentExerciseId && !document.getElementById('log-step-detail').classList.contains('hidden')) {
            const dateInput = document.getElementById('log-date');
            updateLogSetNumberUI(nextSetNumberForToday(logCurrentExerciseId, dateInput.value));
            refillLogForm();
        }
    }
    lastSeenDay = today;
    document.querySelectorAll('input[type="date"]').forEach(syncDateLabel);
}

document.addEventListener('DOMContentLoaded', () => {
    initTabs();
    initRestTimer();
    initLogTab();
    initCardioForm();
    initSessionControls();
    initPlanTab();
    initExerciseManagerPanels();
    initBodyTab();
    initReviewTab();
    initToolsTab();
    initFeedback();
    initCalendarTab();
    initDatePickerButtons();
    initAuthUI();

    handleDayRollover();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        handleDayRollover();
        syncLogFinish();
        if (restTimerInterval) tickRestTimer();
        else if (restTimerRemaining <= 0) resetRestTimer(); // finished while away - back to the default, not 0:00
    });

    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
    }

    auth.onAuthStateChanged(async user => {
        stopSync();
        // A different account starts the setup wizard fresh.
        setupSkipped = false;
        setupWizardShown = false;
        planListOpenId = planInProgram = programNaming = programSetsEdit = programSetAll = null;
        activeSession = null; // the last account's workout
        if (typeof importState !== 'undefined' && importState) closeImportFlow();
        oneRmTyped = oneRmOpen = false;
        [oneRmExerciseByLift, oneRmPicked].forEach(o => Object.keys(o).forEach(k => delete o[k]));
        logForDate = null;
        calMonth = calSelectedDate = calOpenRow = calCategory = null;
        resetFoodPages();
        bootSettled = true;
        if (user) {
            currentUser = user;
            document.getElementById('auth-password').value = ''; // not left filled in for after a sign-out
            setBootScreen(true);
            showApp(user);
            try {
                await ensureSeeded();
                await initialLoadAndSync();
                if (currentUser === user) {
                    setBootScreen(false);
                    sharedWorkoutFromAddress();
                }
            } catch (err) {
                console.error('Failed to load data:', err);
                if (currentUser === user) setBootScreen(true, true);
            }
        } else {
            // Signed out: start over, so nothing half-typed or half-built is
            // there for the next person to sign in on this phone. Without a
            // signal the saved copy of the app has to be there to reload from.
            const canReload = navigator.onLine || (navigator.serviceWorker && navigator.serviceWorker.controller);
            if (currentUser && !accountDeleting && canReload) {
                setBootScreen(true);
                location.reload();
                return;
            }
            currentUser = null;
            // Sign Out is on Tools > Data: the next sign-in starts on Workout
            // (where a new account's setup is), like opening the app.
            accountDeleteOpen = false;
            switchTab('log');
            showAuthScreen();
            sharedWorkoutFromAddress();
        }
    });
});
