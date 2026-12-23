// The automatic backup before a long list carries on in its second doc, and the
// check afterwards (notes/storage-plan.md). Sizes are shrunk, as in parts.spec.
const { test, expect, makeAccount, openExercise, logSet, ready } = require('../helpers');
const { demo } = require('../demo-data');

const set = (id, more = {}) => ({ id, date: '2026-11-02', exerciseId: 'push__bench-press', set: 1, weight: 100 + (id % 90), reps: 5, comment: null, ...more });
const many = (from, count) => Array.from({ length: count }, (_, i) => set(from + i));
const byId = list => [...list].sort((a, b) => a.id - b.id);
const all = async account => byId([...(await account.saved('logs')), ...((await account.saved('logs-2')) || []), ...((await account.saved('logs-3')) || [])]);
const sent = page => page.evaluate(() => db.waitForPendingWrites());
const add = (page, sets) => page.evaluate(sets => saveLogs([...getLogs(), ...sets]), sets);
const info = async account => (await account.saved('backup')) || {};

// About 21 sets start the backup, 28 start the next doc, 35 is the most.
const small = page => page.evaluate(() => {
    Object.assign(PART_SIZES, { prepareAt: 3000, startAt: 4000, editUpTo: 5000 });
    lookAfterParts('logs');
});
// The app with the small sizes from the moment it opens.
const openSmall = async (open, account) => {
    const page = await open(account);
    await small(page);
    return page;
};
const reopen = async page => { await page.reload(); await ready(page); await small(page); };

test('an ordinary account never gets a backup', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 500) });
    const page = await open(account);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 200, 3);
    await expect.poll(async () => (await account.saved('logs')).length).toBe(501);
    await page.waitForTimeout(500);
    expect(Object.keys(await account.everything()).filter(k => k.startsWith('backup'))).toEqual([]);
});

test('the account is copied first, then the second record starts, and all sets are checked', async ({ open }) => {
    const data = { ...demo(), logs: many(1, 24) };
    const account = await makeAccount(data);
    const page = await openSmall(open, account);
    await expect.poll(async () => (await info(account)).logs?.items).toBe(24);
    const kept = await account.everything();
    Object.keys(data).filter(k => k !== 'activeSession').forEach(k => expect(kept[`backup-${k}`], k).toEqual(kept[k]));
    expect(kept['backup-activeSession']).toBe(undefined);
    await expect.poll(() => page.evaluate(() => !!listParts.logs.get(2)?.ready)).toBe(true);

    for (let id = 25; id <= 40; id++) { await add(page, [set(id)]); await sent(page); }
    await expect.poll(async () => (await info(account)).logs.checks).toBe(1);
    expect((await account.saved('logs-2')).length).toBeGreaterThan(5);
    const first = (await info(account)).logs;
    expect(first).toMatchObject({ missing: 0, doubled: 0, items: 24, docs: ['logs'] });
    expect(first.result).toMatch(/^All \d+ sets are there$/);
    await expect(page.locator('#toast')).toBeHidden();

    // Once more on the next opening, then never again; the backup stays as it was.
    await reopen(page);
    await expect.poll(async () => (await info(account)).logs.checks).toBe(2);
    expect((await info(account)).logs).toMatchObject({ total: 40, missing: 0, result: 'All 40 sets are there' });
    await reopen(page);
    await add(page, [set(41)]);
    await sent(page);
    await page.waitForTimeout(500);
    expect((await info(account)).logs.checks).toBe(2);
    expect(byId(await account.saved('backup-logs'))).toEqual(many(1, 24));
    expect(await all(account)).toEqual(many(1, 41));
});

test('until then it is refreshed each day, but never with a shorter history', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 23) });
    const page = await openSmall(open, account);
    await expect.poll(async () => (await info(account)).logs?.items).toBe(23);
    const nextDay = async () => {
        const was = await info(account);
        await account.save('backup', { ...was, logs: { ...was.logs, day: '2026-12-01' } });
        await page.evaluate(async () => { backups.logs.day = '2026-12-01'; await lookAfterParts('logs'); });
    };
    await add(page, [set(24)]);
    await sent(page);
    await page.waitForTimeout(300);
    expect((await account.saved('backup-logs')).length).toBe(23); // same day
    // The next record is there by now, still empty. That doesn't stop it.
    expect(await page.evaluate(() => !!listParts.logs.get(2)?.ready)).toBe(true);
    await nextDay();
    expect((await account.saved('backup-logs')).length).toBe(24);
    await page.evaluate(() => saveLogs(getLogs().slice(0, 22)));
    await sent(page);
    await nextDay();
    expect((await account.saved('backup-logs')).length).toBe(24);
    expect((await info(account)).logs.items).toBe(24);
});

for (const choice of ['Put them back', 'I deleted them']) {
    test(`sets that went missing are noticed: ${choice}`, async ({ open }) => {
        const account = await makeAccount({ ...demo(), logs: many(1, 24) });
        const page = await openSmall(open, account);
        await expect.poll(() => page.evaluate(() => !!listParts.logs.get(2)?.ready)).toBe(true);
        // Three are gone, one is only edited, when the second record gets its first sets.
        const left = many(1, 24).filter(s => ![3, 4, 5].includes(s.id)).map(s => (s.id === 9 ? { ...s, reps: 12 } : s));
        await page.evaluate(sets => saveLogs(sets), [...left, ...many(100, 14)]);
        await expect(page.locator('#toast')).toContainText('3 sets may be missing', { timeout: 15000 });
        expect((await info(account)).logs).toMatchObject({ missing: 3, result: '3 sets missing' });
        expect((await all(account)).length).toBe(35); // nothing by itself
        await page.locator('#toast button').click();
        await page.locator('.ios-dialog-action', { hasText: choice }).click();
        const back = choice === 'Put them back';
        await expect.poll(async () => (await info(account)).logs.missing, { timeout: 15000 }).toBe(0);
        const want = byId([...left, ...(back ? many(3, 3) : []), ...many(100, 14)]);
        expect(await all(account)).toEqual(want);
        expect((await info(account)).logs.result).toBe(back ? 'All 38 sets are there' : '3 sets left out: deleted on purpose');
        await reopen(page);
        await page.waitForTimeout(1000);
        expect(await all(account)).toEqual(want);
        await expect(page.locator('#toast')).toBeHidden();
    });
}

test('"Not now" asks again the next time, and a set logged after the backup is remembered', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 24), 'logs-2': [] });
    const page = await openSmall(open, account);
    await expect.poll(async () => (await info(account)).logs?.items).toBe(24);
    await page.evaluate(sets => { saveLogs([...getLogs(), ...sets]); lastSaved.logs.push({ ...sets[0], id: 777 }); }, many(100, 14));
    await expect(page.locator('#toast')).toContainText('1 set may be missing', { timeout: 15000 });
    await page.locator('#toast button').click();
    await page.locator('.ios-dialog-cancel').click();
    await reopen(page);
    await expect(page.locator('#toast')).toContainText('1 set may be missing', { timeout: 15000 });
    await page.locator('#toast button').click();
    await page.locator('.ios-dialog-action', { hasText: 'Put it back' }).click();
    await expect.poll(async () => (await all(account)).some(s => s.id === 777)).toBe(true);
    await expect.poll(async () => (await info(account)).logs.missing).toBe(0);
});

test('when the backup is refused, sets stay in the first record until it is really full', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 24) });
    const page = await open(account);
    await page.evaluate(() => { window.realBackupDoc = backupDoc; backupDoc = (uid, id) => (id ? db.collection('users').doc(uid).collection('appData').doc(`junk-${id}`) : realBackupDoc(uid)); });
    await small(page);
    await add(page, many(25, 6));
    await sent(page);
    await page.waitForTimeout(500);
    expect((await account.saved('logs')).length).toBe(30);
    expect(await page.evaluate(() => listParts.logs.size)).toBe(1);
    expect((await info(account)).logs).toBe(undefined);
    await add(page, many(31, 8)); // over the most
    await expect.poll(() => page.evaluate(() => !!listParts.logs.get(2)?.ready)).toBe(true);
    await add(page, many(39, 5));
    await sent(page);
    expect((await account.saved('logs-2')).length).toBe(5);
    expect(await all(account)).toEqual(many(1, 43));
    // It works again: a late one of everything.
    await page.evaluate(() => { backupDoc = realBackupDoc; delete backupFailedAt.logs; return lookAfterParts('logs'); });
    expect((await info(account)).logs).toMatchObject({ docs: ['logs', 'logs-2'], items: 43, missing: 0 });
});

test('a backup that never finishes doesn\'t stop the second record', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 24) });
    const page = await open(account);
    await page.evaluate(() => { backupWaitMs = 500; backUp = () => new Promise(() => {}); });
    await small(page);
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => listParts.logs.size)).toBe(1); // nearly full: still waiting for it
    await add(page, many(25, 14));
    await expect.poll(() => page.evaluate(() => !!listParts.logs.get(2)?.ready)).toBe(true);
    await add(page, many(39, 5));
    await sent(page);
    expect((await account.saved('logs-2')).length).toBe(5);
    expect(await all(account)).toEqual(many(1, 43));
});

test('closed halfway through the backup: it is made again, whole', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 24) });
    const page = await open(account);
    await page.evaluate(() => {
        const real = db.runTransaction.bind(db);
        let n = 0;
        db.runTransaction = fn => (++n > 1 ? new Promise(() => {}) : real(fn));
    });
    page.evaluate(() => { Object.assign(PART_SIZES, { prepareAt: 3000, startAt: 4000, editUpTo: 5000 }); lookAfterParts('logs'); });
    await expect.poll(async () => ((await account.saved('backup-logs')) || []).length).toBe(24);
    await page.waitForTimeout(300);
    expect((await info(account)).logs).toBe(undefined);
    expect(await account.saved('logs-2')).toBe(undefined);
    expect(await page.evaluate(() => listParts.logs.size)).toBe(1);
    await reopen(page);
    await expect.poll(async () => (await info(account)).logs?.items).toBe(24);
    expect(await account.saved('backup-plans')).toEqual(await account.saved('plans'));
});

test('closed halfway through the check: it is done on the next opening', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 24) });
    const page = await openSmall(open, account);
    await expect.poll(() => page.evaluate(() => !!listParts.logs.get(2)?.ready)).toBe(true);
    await page.evaluate(() => { window.checking = false; compareWithBackup = () => { window.checking = true; return new Promise(() => {}); }; });
    await add(page, many(25, 12));
    await page.waitForFunction(() => window.checking);
    expect((await info(account)).logs.checks).toBe(undefined);
    await reopen(page);
    await expect.poll(async () => (await info(account)).logs.result).toBe('All 36 sets are there');
    expect(await all(account)).toEqual(many(1, 36));
});

test('two devices reach it at once, one with no signal', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 24) });
    const [phone, tablet] = [await open(account), await open(account)];
    await Promise.all([small(phone), small(tablet)]);
    await expect.poll(async () => (await info(account)).logs?.items).toBe(24);
    // Each makes it or finds the other's; neither is turned down for good.
    for (const page of [phone, tablet]) await expect.poll(() => page.evaluate(() => !!listParts.logs.get(2)?.ready)).toBe(true);
    await phone.context().setOffline(true);
    await add(phone, many(1000, 10));
    for (let i = 0; i < 20; i += 4) { await add(tablet, many(2000 + i, 4)); await sent(tablet); }
    await expect.poll(async () => (await info(account)).logs.checks, { timeout: 15000 }).toBeGreaterThan(0);
    await phone.context().setOffline(false);
    await sent(phone);
    await expect.poll(async () => (await all(account)).length, { timeout: 15000 }).toBe(54);
    await reopen(tablet);
    await expect.poll(async () => (await info(account)).logs.total, { timeout: 15000 }).toBe(54);
    expect((await info(account)).logs).toMatchObject({ missing: 0, doubled: 0 });
    expect((await account.saved('backup-logs')).length).toBe(24);
    for (const page of [phone, tablet]) await expect(page.locator('#toast')).toBeHidden();
});

test('an import that jumps past the limit is backed up first', async ({ open }) => {
    const account = await makeAccount({ ...demo(), logs: many(1, 10) });
    const page = await openSmall(open, account);
    expect(await page.evaluate(sets => makeRoomFor('logs', sets), many(100, 60))).toBe('ok');
    expect(byId(await account.saved('backup-logs'))).toEqual(many(1, 10));
    await add(page, many(100, 60));
    await expect.poll(async () => (await info(account)).logs.result, { timeout: 15000 }).toBe('All 70 sets are there');
});

test('food gets its own, and leaves the sets\' backup alone', async ({ open }) => {
    const food = id => ({ id, date: '2026-12-16', meal: 'Lunch', name: `Rice ${id}`, calories: 100, protein: 1, fat: 1, carbs: 1 });
    const foods = (from, n) => Array.from({ length: n }, (_, i) => food(from + i));
    const account = await makeAccount({ ...demo(), logs: many(1, 24), nutrition: foods(1, 5) });
    const page = await openSmall(open, account);
    await expect.poll(async () => (await info(account)).logs?.items).toBe(24);
    expect((await account.saved('backup-nutrition')).length).toBe(5);
    await add(page, [set(25)]);
    await page.evaluate(list => saveNutrition([...getNutrition(), ...list]), foods(6, 20));
    await expect.poll(async () => (await info(account)).nutrition?.items, { timeout: 15000 }).toBe(25);
    expect((await account.saved('backup-logs')).length).toBe(24);
    await expect.poll(() => page.evaluate(() => !!listParts.nutrition.get(2)?.ready)).toBe(true);
    await page.evaluate(list => saveNutrition([...getNutrition(), ...list]), foods(26, 10));
    await expect.poll(async () => (await info(account)).nutrition.result, { timeout: 15000 }).toBe('All 35 food entries are there');
    expect((await account.saved('nutrition-2')).length).toBeGreaterThan(0);
});

test('comparing: shared ids, no ids and exact copies', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const gone = (a, b) => page.evaluate(([a, b]) => itemsNotIn(a, b), [a, b]);
    expect(await gone([set(1), set(1, { reps: 9 })], [set(1)])).toEqual([set(1, { reps: 9 })]);
    expect(await gone([set(1), set(1, { reps: 9 })], [set(1), set(1, { reps: 8 })])).toEqual([]);
    expect(await gone([set(1), set(1)], [set(1)])).toEqual([]);
    expect(await gone([{ a: 1 }, { a: 1 }, { b: 1 }], [{ a: 1 }])).toEqual([{ a: 1 }, { b: 1 }]);
});

test('the rules allow the backup names only, and only your own', async ({ open }) => {
    const [account, other] = await Promise.all([makeAccount(demo()), makeAccount(demo())]);
    const page = await open(account);
    const attempt = (uid, names) => page.evaluate(([uid, names]) => Promise.all(names.map(n =>
        db.collection('users').doc(uid).collection('appData').doc(n).set({ value: 1 }).then(() => 'allowed', e => e.code))), [uid, names]);
    const good = ['backup', 'backup-logs', 'backup-logs-15', 'backup-nutrition-2', 'backup-plans', 'backup-nutritionGoals', 'foods', 'backup-foods'];
    expect(new Set(await attempt(account.uid, good))).toEqual(new Set(['allowed']));
    expect(new Set(await attempt(account.uid, ['backup-', 'backup-logs-16', 'backup-plans-2', 'backup-x', 'backups']))).toEqual(new Set(['permission-denied']));
    expect(new Set(await attempt(other.uid, good))).toEqual(new Set(['permission-denied']));
});
