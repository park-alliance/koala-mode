// Tools > Data: export and spreadsheet import.
const fs = require('fs');
const { test, expect, makeAccount, tab, undo } = require('../helpers');
const { demo, BENCH, SQUAT } = require('../demo-data');
const makeXlsx = require('../make-xlsx');

async function openData(page) {
    await tab(page, 'tools');
    await page.locator('#tools-subtabs [data-tool="data"]').click();
}

async function exportCsv(page) {
    await page.evaluate(() => { navigator.canShare = undefined; }); // a download instead of the share sheet
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-all-btn').click()]);
    return { name: download.suggestedFilename(), text: fs.readFileSync(await download.path(), 'utf8') };
}

// Upload, then Next through Columns and Exercises to Review.
async function toReview(page, name, buffer) {
    await page.locator('#data-import-file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(buffer) });
    await page.locator('#import-next').click();
    await expect(page.locator('.import-ex-list')).toBeVisible();
    await page.locator('#import-next').click();
    await expect(page.locator('.import-big')).toBeVisible();
}
const brief = logs => logs.map(l => [l.date, l.exerciseId, l.set, l.weight, l.reps]);
const imported = async account => (await account.saved('logs')).filter(l => l.importId).sort((a, b) => a.id - b.id);

test('export has every set, cardio entry, weigh-in and meal', async ({ open }) => {
    const data = demo();
    data.logs[1].comment = 'said "slow", then\nstopped';
    data.nutrition.push({ id: 202, date: '2026-12-09', meal: 'Lunch', name: 'Chili', portions: 1.5, recipeId: 401, calories: 600, protein: 45, fat: null, carbs: null });
    data.recipes = [{ id: 401, name: 'Chili', portions: 4, ingredients: [{ name: 'Ground turkey', amount: '2 lb', calories: 1300, protein: 110, fat: 70, carbs: 0 }, { name: 'Beans', amount: '', calories: 300, protein: 10, fat: null, carbs: 50 }] }];
    data.foods = [{ id: 501, name: 'Protein bar', serving: '1 bar', calories: 210, protein: 20, fat: 7, carbs: 23, favorite: true }];
    const page = await open(await makeAccount(data));
    await openData(page);
    const { name, text } = await exportCsv(page);
    expect(name).toBe('koala-mode-2026-12-16.csv');
    const rows = await page.evaluate(t => parseCsvText(t), text);
    const at = h => rows[0].indexOf(h);
    const pick = (type, ...cols) => rows.slice(1).filter(r => r[0] === type).map(r => cols.map(c => r[at(c)]));
    expect(rows).toHaveLength(1 + data.logs.length + data.bodyweight.length + data.nutrition.length + data.recipes.length + data.foods.length);
    expect(pick('Set', 'Date', 'Exercise', 'Set', 'Weight (lb)', 'Reps', 'RPE (1-5)', 'Failed', 'Note')).toEqual([
        ['2026-12-07', 'Bench Press', '1', '185', '5', '', '', ''],
        ['2026-12-07', 'Bench Press', '2', '185', '4', '', '', 'said "slow", then\nstopped'],
        ['2026-12-09', 'Squat', '1', '250', '5', '3', '', ''],
        ['2026-12-09', 'Squat', '2', '250', '5', '', '', ''],
        ['2026-12-14', 'Bench Press', '1', '190', '5', '', '', ''],
        ['2026-12-14', 'Bench Press', '2', '190', '3', '', 'yes', ''],
    ]);
    expect(pick('Cardio', 'Date', 'Exercise', 'Time (min)', 'Distance (mi)', 'Zones')).toEqual([['2026-12-10', 'Running', '25', '3.1', '25 min Zone 2']]);
    expect(pick('Bodyweight', 'Date', 'Bodyweight (lb)')).toEqual([['2026-12-01', '182.4'], ['2026-12-08', '181.2']]);
    expect(pick('Nutrition', 'Date', 'Meal', 'Food', 'Portions', 'Calories', 'Protein (g)', 'Fat (g)', 'Carbs (g)')).toEqual([
        ['2026-12-08', '', '', '', '2300', '160', '70', '240'],
        ['2026-12-09', 'Lunch', 'Chili', '1.5', '600', '45', '', ''],
    ]);
    expect(pick('Recipe', 'Date', 'Food', 'Portions', 'Calories', 'Protein (g)', 'Fat (g)', 'Carbs (g)', 'Note')).toEqual([['', 'Chili', '4', '1600', '120', '70', '50', '2 lb Ground turkey; Beans']]);
    expect(pick('Food', 'Date', 'Food', 'Portions', 'Calories', 'Protein (g)', 'Fat (g)', 'Carbs (g)', 'Note')).toEqual([['', 'Protein bar', '1', '210', '20', '7', '23', '1 bar']]);
});

test('importing a CSV adds the sets, leaves the rest alone, and can be undone', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openData(page);
    const csv = 'Date,Exercise,Weight,Reps,Notes\n'
        + '12/07/2026,Bench Press,185,5,\n' // already logged
        + '11/02/2026,Bench Press,175,"5, 5, 4","ok, good"\n'
        + '11/02/2026,Barbell Squat,225,3x5,\n'
        + '11/03/2026,Zercher Thing,95,8,\n';
    await toReview(page, 'old.csv', csv);
    await expect(page.locator('.import-big')).toHaveText('7 sets');
    await expect(page.locator('.import-summary')).toContainText('1 set already logged');
    await page.locator('#import-go').click();

    await expect.poll(async () => (await imported(account)).length).toBe(7);
    const added = await imported(account);
    const zercher = (await account.saved('exercises')).find(e => e.name === 'Zercher Thing');
    expect(brief(added)).toEqual([
        ['2026-11-02', BENCH, 1, 175, 5], ['2026-11-02', BENCH, 2, 175, 5], ['2026-11-02', BENCH, 3, 175, 4],
        ['2026-11-02', SQUAT, 1, 225, 5], ['2026-11-02', SQUAT, 2, 225, 5], ['2026-11-02', SQUAT, 3, 225, 5],
        ['2026-11-03', zercher.id, 1, 95, 8],
    ]);
    expect(added[0].comment).toBe('ok, good');
    expect(new Set(added.map(l => l.id)).size).toBe(7);
    expect((await account.saved('logs')).filter(l => !l.importId)).toEqual(demo().logs);

    await undo(page);
    await expect.poll(() => account.saved('logs')).toEqual(demo().logs);
    await expect.poll(() => account.saved('exercises')).toEqual(demo().exercises);
    await expect.poll(() => account.saved('categories')).toEqual(demo().categories);
});

test('importing the same file twice adds nothing the second time', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openData(page);
    const csv = 'Date;Exercise;Weight;Reps\n2026-10-01;Squat;200;5\n2026-10-01;Squat;200;5\n';
    await toReview(page, 'a.csv', csv);
    await page.locator('#import-go').click();
    await expect.poll(async () => (await imported(account)).length).toBe(2);
    await toReview(page, 'a.csv', csv);
    await expect(page.locator('.import-big')).toHaveText('Nothing new to add');
    await expect(page.locator('#import-go')).toHaveCount(0);
});

test('rows that can\'t be read are listed, not dropped quietly', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openData(page);
    await toReview(page, 'typo.csv', 'Date,Exercise,Weight,Reps\n02/72/26,Squat,200,5\n02/12/26,Squat,205,5\n');
    await expect(page.locator('.import-problems')).toContainText('02/72/26');
    await page.locator('#import-go').click();
    await expect(page.locator('#import-flow')).toContainText('1 set imported');
    await page.locator('#import-keep').click();
    await expect.poll(async () => brief(await imported(account))).toEqual([['2026-02-12', SQUAT, 1, 205, 5]]);
});

test('an Excel file with a sheet per category comes in, in kg', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openData(page);
    const header = ['Date', 'Exercise', 'Weight', 'Reps'];
    const file = makeXlsx({
        Legs: [header, [{ date: '2026-09-01' }, 'Squat', 100, 5], [null, null, 102.5, 5]], // date and exercise carried down
        Back: [header, [{ date: '2026-09-02' }, 'Barbell Row', 60, 8]],
    });
    await page.locator('#data-import-file').setInputFiles({ name: 'log.xlsx', mimeType: 'application/octet-stream', buffer: file });
    await page.locator('#import-unit-pills [data-unit="kg"]').click();
    await page.locator('#import-next').click();
    await expect(page.locator('.import-ex-list')).toBeVisible();
    await page.locator('#import-next').click();
    await page.locator('#import-go').click();
    await expect.poll(async () => (await imported(account)).length).toBe(3);
    const row = (await account.saved('exercises')).find(e => e.name === 'Barbell Row');
    expect(row.category).toBe('Back');
    expect(await account.saved('categories')).toEqual(['Push', 'Legs', 'Cardio', 'Back']);
    expect(brief(await imported(account))).toEqual([
        ['2026-09-01', SQUAT, 1, 220.5, 5], ['2026-09-01', SQUAT, 2, 226, 5], ['2026-09-02', row.id, 1, 132.3, 8],
    ]);
});

test('an export can be imported into an empty account', async ({ open }) => {
    const [from, to] = await Promise.all([makeAccount(demo()), makeAccount({ categories: ['Push', 'Legs', 'Cardio'], exercises: [], logs: [] })]);
    const source = await open(from);
    await openData(source);
    const { text } = await exportCsv(source);
    const page = await open(to);
    await openData(page);
    await toReview(page, 'koala-mode.csv', text);
    await page.locator('#import-go').click();
    await expect.poll(async () => (await imported(to)).length).toBe(6);
    const names = Object.fromEntries((await to.saved('exercises')).map(e => [e.id, e.name]));
    expect((await imported(to)).map(l => [l.rpe ?? null, l.failed ?? null])).toEqual([[null, null], [null, null], [3, null], [null, null], [null, null], [null, true]]);
    expect((await imported(to)).map(l => [l.date, names[l.exerciseId], l.set, l.weight, l.reps, l.comment])).toEqual([
        ['2026-12-07', 'Bench Press', 1, 185, 5, null], ['2026-12-07', 'Bench Press', 2, 185, 4, 'slow'],
        ['2026-12-09', 'Squat', 1, 250, 5, null], ['2026-12-09', 'Squat', 2, 250, 5, null],
        ['2026-12-14', 'Bench Press', 1, 190, 5, null], ['2026-12-14', 'Bench Press', 2, 190, 3, null],
    ]);
});

test('pasted notes come in, and Back keeps the text', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openData(page);
    await page.locator('#import-paste-btn').click();
    await page.locator('#import-next').click();
    await expect(page.locator('#import-paste-error')).toHaveText('Paste or type your workouts first.');
    const text = '11/2/2026\nBench Press 135x10, 185x5\nSquat 3x5 @ 225\n';
    await page.locator('#import-paste').fill(text);
    await page.locator('#import-next').click();
    // Nothing in it says whether 11/2 is Nov 2 or 11 Feb, so it asks.
    await expect(page.locator('#import-date-pills .selected')).toHaveText('Nov 2');
    await page.locator('#import-back').click();
    await expect(page.locator('#import-paste')).toHaveValue(text);
    await page.locator('#import-next').click();
    await page.locator('#import-date-pills .bg-option', { hasText: 'Feb 11' }).click();
    await page.locator('#import-next').click();
    await page.locator('#import-next').click();
    await page.locator('#import-go').click();
    await expect.poll(async () => brief(await imported(account))).toEqual([
        ['2026-02-11', BENCH, 1, 135, 10], ['2026-02-11', BENCH, 2, 185, 5],
        ['2026-02-11', SQUAT, 1, 225, 5], ['2026-02-11', SQUAT, 2, 225, 5], ['2026-02-11', SQUAT, 3, 225, 5],
    ]);
    expect((await account.saved('logs')).filter(l => !l.importId)).toEqual(demo().logs);
    await undo(page);
    await expect.poll(() => account.saved('logs')).toEqual(demo().logs);
});

test('dumbbell and machine versions from Strong stay their own exercises', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openData(page);
    await toReview(page, 'strong.csv', 'Date,Exercise Name,Set Order,Weight,Reps\n'
        + '2026-11-02,Bench Press (Barbell),1,185,5\n2026-11-02,Bench Press (Dumbbell),1,60,10\n2026-11-02,Squat (Smith Machine),1,135,10\n');
    await page.locator('#import-go').click();
    await expect.poll(async () => (await imported(account)).length).toBe(3);
    const names = Object.fromEntries((await account.saved('exercises')).map(e => [e.id, e.name]));
    expect((await imported(account)).map(l => [names[l.exerciseId], l.weight])).toEqual([['Bench Press', 185], ['Dumbbell Press', 60], ['Smith Machine Squat', 135]]);
});

test('importing our own export names what it leaves out, and keeps categories', async ({ open }) => {
    const data = demo();
    data.categories.push('Odd Lifts');
    data.exercises.push({ id: 'odd__zercher', name: 'Zercher Thing', category: 'Odd Lifts' });
    data.logs.push({ id: 8, date: '2026-12-11', exerciseId: 'odd__zercher', set: 1, weight: 95, reps: 8, comment: null });
    const [from, to] = await Promise.all([makeAccount(data), makeAccount({ categories: ['Push', 'Legs', 'Cardio'], exercises: [], logs: [] })]);
    const source = await open(from);
    await openData(source);
    const { text } = await exportCsv(source);
    const page = await open(to);
    await openData(page);
    await toReview(page, 'koala-mode.csv', text);
    await expect(page.locator('.import-summary')).toContainText('3 weigh-in, food or recipe rows left out');
    await expect(page.locator('.import-summary')).not.toContainText('blank or header');
    await page.locator('#import-go').click();
    await expect.poll(async () => Object.fromEntries((await to.saved('exercises')).map(e => [e.name, e.category])))
        .toEqual({ 'Bench Press': 'Push', Squat: 'Legs', 'Zercher Thing': 'Odd Lifts' });
});

test('a sheet with weeks but no dates asks when it started', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openData(page);
    const week = (...sets) => [['Exercise', 'Set', 'Load', 'Reps'], ['MONDAY - LOWER'], ['Back Squat', 1, sets[0], sets[0] && 5], ['THURSDAY - UPPER'], ['Bench Press', 1, sets[1], 5]];
    const file = makeXlsx({ 'Week 1': week(225, 185), 'Week 2': week(null, 190), 'Week 3': week(235, 195) });
    await page.locator('#data-import-file').setInputFiles({ name: 'plan.xlsx', mimeType: 'application/octet-stream', buffer: file });
    await expect(page.locator('.import-ask')).toHaveText('When did Week 1 start?');
    const next = page.locator('#import-next');
    await expect(next).toBeDisabled();
    // Weeks that haven't happened yet can't be logged.
    await page.locator('#import-week-first input').fill('2026-12-14');
    await expect(page.locator('#import-weeks-note')).toHaveText('Week 1 would end after today. Pick an earlier date.');
    await expect(next).toBeDisabled();
    // A Wednesday is in the week that began on Monday.
    await page.locator('#import-week-first input').fill('2026-11-04');
    const dates = page.locator('#import-weeks .import-date-btn');
    await expect(dates).toHaveText(['Mon, Nov 2 - Thu, Nov 5', 'Thu, Nov 12', 'Mon, Nov 16 - Thu, Nov 19']);
    // Week 2 was a week late, so Week 3 was too. It can't go before Week 1.
    const week2 = page.locator('#import-weeks [data-week="1"]');
    await week2.fill('2026-11-19');
    await expect(dates).toHaveText(['Mon, Nov 2 - Thu, Nov 5', 'Thu, Nov 19', 'Mon, Nov 23 - Thu, Nov 26']);
    await week2.fill('2026-10-29');
    await expect(page.locator('#toast')).toContainText('Week 2 has to come after Week 1.');
    await expect(dates.nth(1)).toHaveText('Thu, Nov 19');
    // Back from the columns keeps the dates.
    await next.click();
    await expect(page.locator('[data-role="date"]')).toHaveCount(0);
    await page.locator('#import-back').click();
    await expect(dates.nth(2)).toHaveText('Mon, Nov 23 - Thu, Nov 26');
    await next.click();
    await next.click();
    await expect(page.locator('.import-ex-list')).toBeVisible();
    await next.click();
    await expect(page.locator('.import-summary')).toContainText('1 planned set with no reps left out');
    await expect(page.locator('.import-problems')).toHaveCount(0);
    await page.locator('#import-go').click();
    await expect.poll(async () => brief(await imported(account))).toEqual([
        ['2026-11-02', SQUAT, 1, 225, 5], ['2026-11-05', BENCH, 1, 185, 5], ['2026-11-19', BENCH, 1, 190, 5],
        ['2026-11-23', SQUAT, 1, 235, 5], ['2026-11-26', BENCH, 1, 195, 5],
    ]);
    expect((await account.saved('logs')).filter(l => !l.importId)).toEqual(demo().logs);
});
