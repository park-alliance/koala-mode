// Sending a saved workout as a link, and saving one someone sent.
const { test, expect, makeAccount, signIn, ready, settled, pane, tab } = require('../helpers');
const { demo, BENCH, PRESS, SQUAT, RUN } = require('../demo-data');

const PLANK = 'core__plank';
// Everything a workout can hold: warmups, ranges, RPE, "as many as you can", % of max, drop sets, rest, a superset, seconds, cardio.
const full = () => {
    const data = demo();
    data.categories.push('Core');
    data.exercises.push({ id: PLANK, name: 'Plank', category: 'Core', timed: true });
    data.plans = [{ id: 'plan-full', name: 'Café "Big" Day 💪', favorite: true, place: 3, exerciseIds: [BENCH, PRESS, SQUAT, PLANK, RUN], targets: {
        [BENCH]: { unit: 'lb', rest: 120, with: PRESS, sets: [{ weight: 135, reps: 5, warmup: true }, { weight: 205, reps: 5 }, { weight: 205, reps: 5 }] },
        [PRESS]: { unit: 'lb', sets: [{ weight: null, reps: 8, rpe: 3, repsMax: 12 }, { weight: null, reps: null, drop: true }] },
        [SQUAT]: { unit: 'pct', sets: [{ weight: 75, reps: 5 }, { weight: 85, reps: 3, amrap: true }] },
        [PLANK]: { unit: 'lb', sets: [{ weight: null, reps: 60 }] },
    } }];
    return data;
};

// Shares from the open workout and gives back what the phone's share menu got.
async function share(page, id) {
    await page.evaluate(() => { navigator.share = async data => { window.sharedData = data; }; });
    await pane(page, 'plan');
    if (await page.locator(`[data-toggle="${id}"]`).getAttribute('aria-expanded') !== 'true') await page.locator(`[data-toggle="${id}"]`).click();
    await page.locator(`[data-plan-share="${id}"]`).click();
    await expect.poll(() => page.evaluate(() => !!window.sharedData)).toBe(true);
    return page.evaluate(() => window.sharedData);
}
const hashOf = url => url.slice(url.indexOf('#'));
const link = data => `#w=${Buffer.from(JSON.stringify(data)).toString('base64url')}1`;
const openLink = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const shared = page => page.locator('#shared-workout');
const save = page => shared(page).locator('[data-shared-save]').click();

test('a shared workout arrives whole, without the weights of who sent it', async ({ open }) => {
    const sender = await makeAccount(full());
    const from = await open(sender);
    const before = await sender.everything();
    const { url, text } = await share(from, 'plan-full');
    expect(url).toMatch(/^https:\/\/park-alliance\.github\.io\/koala-mode\/#w=[\w-]+1$/);
    expect(text).toContain('Café "Big" Day 💪');
    const sent = Buffer.from(hashOf(url).slice(3, -1), 'base64url').toString();
    expect(sent).not.toMatch(/135|205/);
    expect(await sender.everything()).toEqual(before);

    // The other one has a bench press under another category, and none of the rest.
    const account = await makeAccount({ ...demo(), categories: ['Chest', 'Cardio'], logs: [], plans: [], exercises: [{ id: 'chest__bench', name: 'bench press', category: 'Chest' }] });
    const page = await open(account);
    await openLink(page, hashOf(url));
    await expect(shared(page).locator('h2')).toHaveText('Café "Big" Day 💪');
    await expect(shared(page).locator('.shared-ex')).toHaveCount(5);
    await expect(shared(page).locator('.prog-tag')).toHaveCount(4);
    await expect(shared(page).locator('.shared-ex').first()).toContainText('rest 2:00, superset with Overhead Press');
    await save(page);
    await expect(shared(page)).toBeHidden();
    await expect(page.locator('.plan-item.open')).toContainText('Big');
    expect(await page.evaluate(() => location.hash)).toBe('');
    await expect.poll(async () => (await account.saved('plans')).length).toBe(1);
    const list = await account.saved('exercises'), id = name => list.find(e => e.name === name).id;
    expect(list.map(e => [e.name, e.category, e.timed])).toEqual([
        ['bench press', 'Chest', undefined], ['Overhead Press', 'Push', undefined], ['Squat', 'Legs', undefined], ['Plank', 'Core', true], ['Running', 'Cardio', undefined]]);
    expect(await account.saved('categories')).toEqual(['Chest', 'Cardio', 'Push', 'Legs', 'Core']);
    expect(await account.saved('plans')).toEqual([{ id: expect.any(String), name: 'Café "Big" Day 💪',
        exerciseIds: ['chest__bench', id('Overhead Press'), id('Squat'), id('Plank'), id('Running')], targets: {
            chest__bench: { unit: 'lb', rest: 120, with: id('Overhead Press'), sets: [{ weight: null, reps: 5, warmup: true }, { weight: null, reps: 5 }, { weight: null, reps: 5 }] },
            [id('Overhead Press')]: { unit: 'lb', sets: [{ weight: null, reps: 8, rpe: 3, repsMax: 12 }, { weight: null, reps: null, drop: true }] },
            [id('Squat')]: { unit: 'pct', sets: [{ weight: 75, reps: 5 }, { weight: 85, reps: 3, amrap: true }] },
            [id('Plank')]: { unit: 'lb', sets: [{ weight: null, reps: 60 }] },
        } }]);
});

test('someone with no account sees it first, and it is their setup once signed in', async ({ open }) => {
    const page = await open(null);
    const hash = link({ n: 'Push Day', e: [{ n: 'Bench Press', c: 'Push', s: [[3, 0, 5]] }, { n: 'Running', c: 'My Cardio', k: 1 }] });
    await openLink(page, hash);
    await page.reload(); // as if the link was what opened the app
    await expect(shared(page)).toContainText('Bench Press');
    await expect(shared(page)).toContainText('3 × 5');
    await save(page); // "Sign In to Save It"
    const account = await makeAccount();
    await signIn(page, account);
    await expect(shared(page)).toContainText('Bench Press');
    await save(page);
    await expect(page.locator('#setup-wizard')).toBeHidden();
    await expect(page.locator('.plan-item.open')).toContainText('Push Day');
    await expect.poll(() => account.saved('categories')).toEqual(['Push', 'Cardio']);
    await expect.poll(async () => (await account.saved('exercises')).map(e => e.category)).toEqual(['Push', 'Cardio']);
    await page.waitForTimeout(500);
    await expect(page.locator('#tour')).toHaveCount(0);
    await page.reload(); // it doesn't come back
    await ready(page);
    await expect(shared(page)).toBeHidden();
});

test('saving never touches what is there, and Cancel saves nothing', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const before = await account.everything();
    const hash = link({ n: 'Push Day', e: [{ n: 'Bench Press', c: 'Push' }, { n: 'Bench-press', c: 'Chest' }] });
    await openLink(page, hash);
    await shared(page).locator('[data-shared-close]').click();
    await expect(shared(page)).toBeHidden();
    await settled(page);
    expect(await account.everything()).toEqual(before);

    await openLink(page, hash);
    await save(page);
    // The name is taken, and both names are the same exercise here.
    await expect.poll(async () => (await account.saved('plans')).length).toBe(3);
    const after = await account.everything();
    expect(after.plans.at(-1)).toEqual({ id: expect.any(String), name: 'Push Day 2', exerciseIds: [BENCH] });
    expect({ ...after, plans: after.plans.slice(0, 2) }).toEqual(before);
});

test('a broken or made-up link does no harm', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    for (const hash of ['#w=abc', '#w=', `${link({ n: 'Push', e: [{ n: 'Squat', c: 'Legs' }] }).slice(0, -9)}1`, link({ n: 'Push', e: [] }), link({ n: 'Push', e: [null] }), link({ e: 'x' }), link(null)]) {
        await openLink(page, hash);
        await expect(page.locator('.ios-dialog'), hash).toContainText('Part of the link is missing');
        await page.locator('.ios-dialog-action').click();
        await expect(shared(page)).toBeHidden();
    }
    const bad = '<img src=x onerror="window.hacked=1">';
    await openLink(page, link({ n: bad, e: [{ n: bad, c: bad, r: -5, w: 99, a: 'x', s: [[1e9, 0, 5, 'x', 77], 'no', [1, 9, -1]] }] }));
    await expect(shared(page).locator('h2')).toHaveText(bad);
    await save(page);
    await expect.poll(async () => (await account.saved('plans')).length).toBe(3);
    const [target] = Object.values((await account.saved('plans')).at(-1).targets);
    expect(target).toEqual({ unit: 'lb', sets: Array(target.sets.length).fill({ weight: null, reps: null }) });
    expect(target.sets.length).toBeLessThanOrEqual(30);
    await tab(page, 'calendar');
    expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test('+ New takes a pasted message with a link in it', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const paste = async text => {
        await pane(page, 'plan');
        await page.locator('#new-plan-btn').click();
        await page.locator('.ios-dialog-action', { hasText: 'Paste a Shared Link' }).click();
        await page.locator('.ios-dialog input').fill(text);
        await page.locator('.ios-dialog-action').click();
    };
    await paste('hello');
    await expect(page.locator('.ios-dialog')).toContainText("That's not a workout link");
    await page.locator('.ios-dialog-action').click();
    await paste(`Leg Day 9 - a workout from Koala Mode https://park-alliance.github.io/koala-mode/${link({ n: 'Leg Day 9', e: [{ n: 'Squat', c: 'Legs' }] })} try it`);
    await expect(shared(page).locator('h2')).toHaveText('Leg Day 9');
    await save(page);
    await expect.poll(async () => (await account.saved('plans')).at(-1)).toEqual({ id: expect.any(String), name: 'Leg Day 9', exerciseIds: [SQUAT] });
});
