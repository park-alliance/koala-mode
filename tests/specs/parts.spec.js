// Lists that carry on in a second doc when the first is nearly full
// (notes/storage-plan.md). Sizes are shrunk here so a few dozen sets fill one.
const { test, expect, makeAccount, tab, openExercise, logSet, undo, ready, signIn } = require('../helpers');
const { demo } = require('../demo-data');

const set = (id, more = {}) => ({ id, date: '2026-11-02', exerciseId: 'push__bench-press', set: 1, weight: 100 + (id % 90), reps: 5, comment: null, ...more });
const many = (from, count) => Array.from({ length: count }, (_, i) => set(from + i));
const byId = list => [...list].sort((a, b) => a.id - b.id || JSON.stringify(a).localeCompare(JSON.stringify(b)));
const PARTS = ['logs', 'logs-2', 'logs-3', 'logs-4', 'logs-5', 'logs-6', 'logs-7', 'logs-8', 'logs-9'];
const stored = async account => (await Promise.all(PARTS.map(p => account.saved(p)))).map(v => (Array.isArray(v) ? v : []));
const all = async account => byId((await stored(account)).flat());
const counts = async account => (await stored(account)).map(p => p.length);

// About 30 sets to a doc.
const small = (page, on = true) => page.evaluate(on => {
    startNewParts = on;
    Object.assign(PART_SIZES, { prepareAt: 3000, startAt: 4000, editUpTo: 5000 });
    prepareNextPart('logs');
}, on);
const add = (page, sets) => page.evaluate(sets => saveLogs([...getLogs(), ...sets]), sets);
const shown = page => page.evaluate(() => getLogs()).then(byId);
const signOut = async page => { await tab(page, 'tools'); await page.locator('[data-tool="data"]').click(); await page.locator('#account-sign-out').click(); await expect(page.locator('#auth-screen')).toBeVisible(); };
const sent = page => page.evaluate(() => db.waitForPendingWrites());

test('a full history carries on in a second record, and nothing is lost or doubled', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 5) });
    const page = await open(account);
    await small(page);
    const expected = many(1, 5);
    for (let id = 6; id <= 120; id++) {
        await add(page, [set(id)]);
        expected.push(set(id));
        if (id % 5 === 0) {
            await sent(page);
            // Real sets are minutes apart: the next record is there (and the backup
            // before the first one is made) long before the last one is full.
            await page.waitForFunction(() => partBytes([...listParts.logs.values()].pop()) < PART_SIZES.prepareAt, null, { timeout: 15000 });
        }
    }
    await sent(page);
    expect(await all(account)).toEqual(expected);
    const c = await counts(account);
    expect(c[1]).toBeGreaterThan(10);
    expect(c[2]).toBeGreaterThan(10);
    expect(await shown(page)).toEqual(expected);
    await page.reload();
    await ready(page);
    expect(await shown(page)).toEqual(expected);
});

test('starting new records is on, and an ordinary account never gets one', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 500) });
    const page = await open(account);
    expect(await page.evaluate(() => startNewParts)).toBe(true);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 200, 3);
    await expect.poll(() => counts(account)).toEqual([501, 0, 0, 0, 0, 0, 0, 0, 0]);
    await page.waitForTimeout(500);
    expect(await account.saved('logs-2')).toBe(undefined);
    expect(await account.saved('nutrition-2')).toBe(undefined);
});

test('with starting new records off, sets go to the last one there is and never get copied', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 100), 'logs-2': many(101, 50) });
    const page = await open(account);
    await page.evaluate(() => { startNewParts = false; });
    expect(await shown(page)).toEqual(many(1, 150));
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 200, 3);
    await expect.poll(() => counts(account)).toEqual([100, 51, 0, 0, 0, 0, 0, 0, 0]);
    await page.waitForTimeout(500);
    expect(await account.saved('logs-3')).toBe(undefined);
});

test('editing, deleting and Undo change only the record a set is in', async ({ open }) => {
    // Two sets share id 7, one in each record; both have to stay.
    const one = [...many(1, 30), set(7, { weight: 999 })], two = [...many(31, 20), set(7, { reps: 11 })];
    const account = await makeAccount({ ...demo(), logs: one, 'logs-2': two });
    const page = await open(account);
    await page.evaluate(() => { const l = getLogs(); l.find(x => x.id === 3).weight = 250; l.find(x => x.id === 40).reps = 9; saveLogs(l); });
    await sent(page);
    const edited = [...one.map(s => (s.id === 3 ? { ...s, weight: 250 } : s))], edited2 = two.map(s => (s.id === 40 ? { ...s, reps: 9 } : s));
    expect(byId(await account.saved('logs'))).toEqual(byId(edited));
    expect(byId(await account.saved('logs-2'))).toEqual(byId(edited2));

    await page.evaluate(() => deleteWithUndo({ get: getLogs, save: saveLogs, ids: [3, 40], message: 'Gone', after: () => {} }));
    await sent(page);
    expect((await all(account)).map(s => s.id)).not.toContain(3);
    expect(await counts(account)).toEqual([30, 20, 0, 0, 0, 0, 0, 0, 0]);
    await undo(page);
    await sent(page);
    expect(await all(account)).toEqual(byId([...edited, ...edited2]));
});

test('a set that outgrows its record moves to the next in one step', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 34), 'logs-2': many(101, 3) });
    const page = await open(account);
    await small(page);
    const note = 'x'.repeat(1500);
    const seen = await page.evaluate(async note => {
        const wrong = [];
        const stop = partsQuery('logs').onSnapshot(s => { const n = s.docs.flatMap(d => d.data().value || []).filter(x => x.id === 5).length; if (n !== 1) wrong.push(n); });
        const l = getLogs(); l.find(x => x.id === 5).comment = note; saveLogs(l);
        await db.waitForPendingWrites();
        stop();
        return wrong;
    }, note);
    expect(seen).toEqual([]);
    expect((await account.saved('logs')).some(s => s.id === 5)).toBe(false);
    expect((await account.saved('logs-2')).filter(s => s.id === 5)).toEqual([set(5, { comment: note })]);
    expect((await all(account)).length).toBe(37);
});

test('two phones fill the record at once, one offline and closed in between', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 28) });
    const [phone, tablet] = [await open(account), await open(account)];
    await small(phone); await small(tablet);
    await phone.context().setOffline(true);
    await add(phone, many(1000, 12));
    for (let i = 0; i < 40; i += 4) { await add(tablet, many(2000 + i, 4)); await sent(tablet); }
    const edit = (page, reps) => page.evaluate(r => { const l = getLogs(); l.find(x => x.id === 2).reps = r; saveLogs(l); }, reps);
    await edit(phone, 21);
    await phone.context().setOffline(false);
    await sent(phone);
    const want = [...many(1, 28).map(s => (s.id === 2 ? { ...s, reps: 21 } : s)), ...many(1000, 12), ...many(2000, 40)];
    await expect.poll(() => all(account), { timeout: 15000 }).toEqual(byId(want));
    await expect.poll(() => shown(phone)).toEqual(byId(want));
    await expect.poll(() => shown(tablet)).toEqual(byId(want));
});

test('until the server has the next record, sets stay in the one before', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 28) });
    const page = await open(account);
    // As if the new rules weren't published: every logs-2 is refused.
    await page.evaluate(() => { window.realPartDoc = partDoc; partDoc = (key, n) => (n > 1 ? db.collection('users').doc(currentUser.uid).collection('appData').doc(`junk-${n}`) : realPartDoc(key, n)); });
    await small(page);
    await add(page, many(100, 30));
    await sent(page);
    expect(await counts(account)).toEqual([58, 0, 0, 0, 0, 0, 0, 0, 0]);
    await expect(page.locator('#toast')).toBeHidden();
    // Published now.
    await page.evaluate(async () => { partDoc = realPartDoc; await prepareNextPart('logs'); });
    await add(page, many(200, 10));
    await sent(page);
    expect(await counts(account)).toEqual([58, 10, 0, 0, 0, 0, 0, 0, 0]);
});

test('an import bigger than one record is split, found again, and undone', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 10) });
    const page = await open(account);
    await small(page);
    const rows = Array.from({ length: 100 }, (_, i) => `2026-0${1 + (i % 9)}-1${i % 7},Bench Press,${100 + i},5`);
    const file = { name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.from(['Date,Exercise,Weight,Reps', ...rows].join('\n')) };
    await tab(page, 'tools');
    await page.locator('[data-tool="data"]').click();
    const run = async () => { await page.locator('#data-import-file').setInputFiles(file); await page.evaluate(async () => { while (!importState) await new Promise(r => setTimeout(r, 50)); }); };
    await run();
    const plan = () => page.evaluate(() => { const p = planSpreadsheetImport(); return [p.added.length, p.duplicates]; });
    expect(await plan()).toEqual([100, 0]);
    await page.evaluate(() => applySpreadsheetImport());
    await sent(page);
    const c = await counts(account);
    expect(c.reduce((a, b) => a + b)).toBe(110);
    expect(c.filter(n => n).length).toBeGreaterThanOrEqual(3);
    await run();
    expect(await plan()).toEqual([0, 100]);
    await page.evaluate(() => { closeImportFlow(); undoImport(lastImportSummary().id); });
    await sent(page);
    expect(await all(account)).toEqual(many(1, 10));
});

test('an import that needs a new record says so when there is no signal, and works on the next try', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 10) });
    const page = await open(account);
    // Full, but the next record isn't made yet.
    await page.evaluate(() => { startNewParts = true; roomTimeoutMs = 2500; Object.assign(PART_SIZES, { prepareAt: 9e9, startAt: 4000, editUpTo: 5000 }); });
    const rows = Array.from({ length: 60 }, (_, i) => `2026-0${1 + (i % 9)}-1${i % 7},Bench Press,${100 + i},5`);
    await tab(page, 'tools');
    await page.locator('[data-tool="data"]').click();
    await page.locator('#data-import-file').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.from(['Date,Exercise,Weight,Reps', ...rows].join('\n')) });
    await page.waitForFunction(() => importState);
    const importIt = () => page.evaluate(() => { applySpreadsheetImport(); });
    const noSignal = async () => {
        await expect(page.locator('.ios-dialog')).toContainText('No signal');
        await page.locator('.ios-dialog-action').click();
        await expect(page.locator('.ios-dialog')).toHaveCount(0);
        expect(await page.evaluate(() => getLogs().length)).toBe(10);
    };
    await page.context().setOffline(true);
    await importIt();
    await noSignal();
    await page.context().setOffline(false);
    // Wi-Fi that goes nowhere: the phone still says it's online.
    await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => true, configurable: true }));
    await page.context().setOffline(true);
    await importIt();
    await expect(page.locator('#toast')).toContainText('Making room');
    await noSignal();
    await expect(page.locator('#toast')).toBeHidden();
    // Nothing is imported later by itself.
    await page.context().setOffline(false);
    await expect.poll(() => page.evaluate(() => !!listParts.logs.get(2)?.ready), { timeout: 20000 }).toBe(true);
    expect((await all(account)).length).toBe(10);
    await importIt();
    await expect.poll(async () => (await all(account)).length, { timeout: 15000 }).toBe(70);
});

test('export, deleting an exercise, food and sign-out all cover every record', async ({ open }) => {
    const food = (id, name) => ({ id, date: '2026-12-16', meal: 'Lunch', name, calories: 100, protein: 1, fat: 1, carbs: 1 });
    const account = await makeAccount({
        ...demo(), logs: [...many(1, 20), set(900, { exerciseId: 'legs__squat' })], 'logs-2': many(21, 20),
        nutrition: [food(1, 'First')], 'nutrition-2': [food(2, 'Second')],
    });
    const other = await makeAccount({ ...demo(), logs: many(500, 2), nutrition: [] });
    const page = await open(account);
    expect(await page.evaluate(() => buildExportCsv().split('\n').filter(r => r.startsWith('Set')).length)).toBe(41);
    expect(await page.evaluate(() => getNutrition().map(f => f.name))).toEqual(['First', 'Second']);
    await page.evaluate(() => saveNutrition(getNutrition().filter(f => f.id !== 2)));
    await page.evaluate(() => saveLogs(getLogs().filter(l => l.exerciseId !== 'push__bench-press')));
    await sent(page);
    expect((await all(account)).map(s => s.id)).toEqual([900]);
    expect(await account.saved('nutrition-2')).toEqual([]);
    expect((await account.saved('nutrition')).length).toBe(1);
    await signOut(page);
    await signIn(page, other);
    expect(await shown(page)).toEqual(many(500, 2));
    await add(page, [set(600)]);
    await sent(page);
    expect(await counts(other)).toEqual([3, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('offline: closed after a new record started, then opened and logged in with no signal', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 28) });
    const page = await open(account, { serviceWorkers: 'allow' });
    await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
        while (!navigator.serviceWorker.controller) await new Promise(r => setTimeout(r, 50));
    });
    await small(page);
    await expect.poll(() => page.evaluate(() => !!listParts.logs.get(2)?.ready)).toBe(true);
    await add(page, many(100, 20));
    await sent(page);
    await page.context().setOffline(true);
    await add(page, many(200, 5));
    await page.waitForTimeout(500); // the phone writes it to its own storage
    await page.reload();
    await ready(page);
    const want = byId([...many(1, 28), ...many(100, 20), ...many(200, 5)]);
    expect(await shown(page)).toEqual(want);
    await add(page, many(300, 3));
    await page.waitForTimeout(500);
    await page.context().setOffline(false);
    await expect.poll(() => all(account), { timeout: 20000 }).toEqual(byId([...want, ...many(300, 3)]));
    expect((await counts(account))[1]).toBeGreaterThan(20);
});

test('no signal and the first record isn\'t on this phone: it won\'t open as empty', async ({ open }) => {
    const page = await open(await makeAccount({ ...demo(), 'logs-2': many(1, 3) }));
    const code = await page.evaluate(async () => {
        const real = partsQuery;
        partsQuery = key => ({ get: async () => ({ docs: [{ id: `${key}-2` }], metadata: { fromCache: true } }) });
        try { await loadParts('logs'); return 'opened'; } catch (e) { return e.code; } finally { partsQuery = real; }
    });
    expect(code).toBe('unavailable');
});

test('the rules allow parts 2 to 15 of the two long lists only', async ({ open }) => {
    const [account, other] = await Promise.all([makeAccount(demo()), makeAccount(demo())]);
    const page = await open(account);
    const attempt = (uid, names) => page.evaluate(([uid, names]) => Promise.all(names.map(n =>
        db.collection('users').doc(uid).collection('appData').doc(n).set({ part: 1 }, { merge: true }).then(() => 'allowed', e => e.code))), [uid, names]);
    const good = ['logs-2', 'logs-9', 'logs-10', 'logs-15', 'nutrition-2', 'nutrition-15'];
    expect(new Set(await attempt(account.uid, good))).toEqual(new Set(['allowed']));
    expect(new Set(await attempt(account.uid, ['logs-1', 'logs-16', 'logs-20', 'logs-100', 'logs-02', 'logs-', 'plans-2', 'xlogs-2', 'logs-2x']))).toEqual(new Set(['permission-denied']));
    expect(new Set(await attempt(other.uid, good))).toEqual(new Set(['permission-denied']));
});

test('fifteen records are read in order, and the last one just keeps filling', async ({ open }) => {
    const data = { ...demo(), logs: many(1, 3) };
    for (let n = 2; n <= 15; n++) data[`logs-${n}`] = many(n * 100, 3);
    const account = await makeAccount(data);
    const page = await open(account);
    await small(page);
    expect(await page.evaluate(() => getLogs().map(l => l.id))).toEqual([1, 2, 3, ...Array.from({ length: 14 }, (_, i) => [0, 1, 2].map(j => (i + 2) * 100 + j)).flat()]);
    await add(page, many(5000, 60));
    await sent(page);
    expect((await account.saved('logs-15')).length).toBeGreaterThan(20);
    expect(await shown(page)).toHaveLength(105);
    expect(await account.saved('logs-16')).toBe(undefined);
});
