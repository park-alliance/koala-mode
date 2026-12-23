// The share screen after a workout or a whole program (splash.js).
const { test, expect, makeAccount, pane, logSet, ready, settled, confirmDialog } = require('../helpers');
const { demo, BENCH, SQUAT } = require('../demo-data');

const cards = page => page.locator('.splash-card').evaluateAll(list => list.map(c => c.getAttribute('aria-label')));
const HIGH_FIVE = 'Workout complete, high five', GUY = 'Your PRs, guy koala lifting', GIRL = 'Your PRs, girl koala lifting';

// Does Leg Day with one set of this weight and finishes it.
async function legDay(page, weight, reps = 5) {
    await pane(page, 'plan');
    await page.locator('[data-toggle="plan-b"]').click();
    await page.locator('[data-start="plan-b"]').click();
    await settled(page);
    await logSet(page, weight, reps);
    await settled(page);
    await page.locator('#session-finish-link').click();
    await expect(page.locator('.ios-dialog-action, #splash:not(.hidden)').first()).toBeVisible();
    if (await page.locator('.ios-dialog-action').isVisible()) await confirmDialog(page);
    await expect(page.locator('#splash')).toBeVisible();
}

test('no PR: one card, and Done shows the summary', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await legDay(page, 200);
    expect(await cards(page)).toEqual([HIGH_FIVE]);
    await expect(page.locator('.splash-pages i')).toHaveCount(0);
    await page.locator('#splash-done').click();
    await expect(page.locator('#splash')).toBeHidden();
    await expect(page.locator('#session-summary-body')).toContainText('Leg Day');
    await page.locator('#session-summary-share').click(); // and back again
    expect(await cards(page)).toEqual([HIGH_FIVE]);
});

test('a PR adds a card with each koala; the color and koala shared are remembered', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await legDay(page, 300);
    expect(await cards(page)).toEqual([HIGH_FIVE, GUY, GIRL]);
    expect(await page.evaluate(() => splashState.cards[1].rows)).toEqual([{ big: '300 lb', small: 'Squat, 5 reps' }]);

    await page.locator('.splash-color[data-color="pink"]').click();
    await expect(page.locator('.splash-color.selected')).toHaveAttribute('data-color', 'pink');
    await page.locator('.splash-card').nth(2).evaluate(c => c.scrollIntoView({ inline: 'center', behavior: 'instant' }));
    await expect(page.locator('.splash-pages i').nth(2)).toHaveClass('on');
    const download = page.waitForEvent('download'); // no share menu in this browser
    await page.locator('#splash-share').click();
    expect((await download).suggestedFilename()).toBe('koala-mode-leg-day-2026-12-16.png');

    await page.reload();
    await ready(page);
    expect(await page.evaluate(() => [splashPrefs(), splashLifters()])).toEqual([{ color: 'pink', lifter: 'girl' }, ['girl', 'koala']]);
    expect(await account.saved('profile')).toEqual(demo().profile); // none of it goes in the account
});

test('the picture is a full 1080 x 1920 with the drawing in it', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await legDay(page, 300);
    await expect.poll(() => page.evaluate(() => splashState.blobs.filter(Boolean).length)).toBe(3);
    expect(await page.locator('.splash-card canvas').evaluateAll(list => list.map(c => [c.width, c.height]))).toEqual([[1080, 1920], [1080, 1920], [1080, 1920]]);
    const art = await page.evaluate(async () => Promise.all(Object.values(SPLASH_ART).map(async a => !!(await splashImage(a.src)))));
    expect(art).toEqual(art.map(() => true));
    expect(await page.evaluate(() => document.fonts.check('100px "Darumadrop One"'))).toBe(true);
});

test('Female in the setup puts the girl koala first', async ({ open }) => {
    const page = await open(await makeAccount({ ...demo(), profile: { sex: 'female', heightIn: 65 } }));
    await legDay(page, 300);
    expect(await cards(page)).toEqual([HIGH_FIVE, GIRL, GUY]);
});

test('Copy link copies the website', async ({ open }) => {
    const page = await open(await makeAccount(demo()), { permissions: ['clipboard-read', 'clipboard-write'] });
    await legDay(page, 200);
    await page.locator('#splash-copy').click();
    await expect(page.locator('#toast')).toHaveText('Link copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://park-alliance.github.io/koala-mode/');
});

test('the last workout of a program shows Program complete, then its story', async ({ open }) => {
    const program = {
        id: 'prog-run', name: 'Two weeks', startDate: '2026-12-10', status: 'active', perWeek: 1,
        phases: [{ type: 'work', weeks: 2 }], pattern: ['plan-b', null, null, null, null, null, null],
        liftIds: [SQUAT, BENCH], goals: {}, baseline: { [SQUAT]: 290 }, done: [{ n: 0, date: '2026-12-11', sets: 3, prs: 1 }],
    };
    const page = await open(await makeAccount({ ...demo(), programs: [program] }));
    await page.locator('#program-up-next [data-prog-start="1"]').click();
    await settled(page);
    await logSet(page, 300, 5);
    await settled(page);
    await page.locator('#session-finish-link').click();
    if (await page.locator('.ios-dialog-action').isVisible()) await confirmDialog(page);
    await expect(page.locator('.splash-head h2')).toHaveText('Share program');
    expect(await cards(page)).toEqual(['high five', 'guy koala lifting', 'girl koala lifting'].map(x => `Program complete, ${x}`));
    expect(await page.evaluate(() => splashState.cards[0].stats)).toEqual([['2', 'weeks'], ['2', 'workouts'], ['1', 'PR']]); // today's set is a planned warmup
    await page.locator('#splash-done').click();
    await expect(page.locator('#program-story')).toBeVisible();
});
