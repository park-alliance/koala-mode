// Small controls that must stay easy to hit. Measures the area that really
// answers a tap, which is larger than what is drawn.
const { test, expect, makeAccount, ready, pane, settled, openExercise, logSet } = require('../helpers');
const { demo } = require('../demo-data');

async function tapArea(page, selector) {
    await settled(page);
    return page.locator(selector).first().evaluate(el => {
        const box = el.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        const hits = (px, py) => {
            const at = document.elementFromPoint(px, py);
            return !!at && el.contains(at);
        };
        const reach = (dx, dy) => {
            let n = 0;
            while (n < 200 && hits(x + dx * (n + 1), y + dy * (n + 1))) n++;
            return n;
        };
        return { width: reach(-1, 0) + reach(1, 0) + 1, height: reach(0, -1) + reach(0, 1) + 1 };
    });
}

async function expectEasyToHit(page, selector, minWidth = 40) {
    const { width, height } = await tapArea(page, selector);
    expect(height, `${selector} height`).toBeGreaterThanOrEqual(43);
    expect(width, `${selector} width`).toBeGreaterThanOrEqual(minWidth);
}

test('the rest timer and the small links in Workouts are easy to hit', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await expectEasyToHit(page, '[data-ct="toggle"]');
    await expectEasyToHit(page, '[data-ct="time"]');

    await pane(page, 'plan');
    await expectEasyToHit(page, '[data-fav="plan-a"]', 38);
    await page.locator('[data-toggle="plan-a"]').click();
    for (const link of ['edit', 'copy', 'delete']) await expectEasyToHit(page, `[data-${link}="plan-a"]`);

    await page.locator('[data-edit="plan-a"]').click();
    await expectEasyToHit(page, '#plan-editor-back');
    await expectEasyToHit(page, '#plan-editor [data-drag-handle]');
});

test('a running workout\'s exit, Finish and gear are easy to hit', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await pane(page, 'plan');
    await expectEasyToHit(page, '[data-start="plan-a"]');
    await page.locator('[data-start="plan-a"]').click();
    await expect(page.locator('#log-session-view')).toBeVisible();
    for (const control of ['#log-session-exit', '#session-finish-link', '#session-current-swap', '#session-current-gear']) await expectEasyToHit(page, control);
});

test('the tabs, stars and plus on Add Food are easy to hit', async ({ open }) => {
    const page = await open(await makeAccount({ ...demo(), foods: [{ id: 501, name: 'Protein bar', calories: 210, protein: 20, fat: 7, carbs: 23 }] }));
    await page.locator('.tab-btn[data-tab="body"]').click();
    await page.locator('#food-add-btn').click();
    await page.locator('[data-foods="foods"]').click();
    await expectEasyToHit(page, '#food-results [data-star]', 38);
    await expectEasyToHit(page, '#food-results .food-row-add', 33);
    await expectEasyToHit(page, '[data-foods="recipes"]');
});

test('Finish on the Log is easy to hit', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 100, 5);
    await expectEasyToHit(page, '#log-step-detail .log-finish');
    await page.locator('#log-back-to-exercise').click();
    await expectEasyToHit(page, '.log-search-row .log-finish');
});

test('Undo, Cancel and the small delete buttons are easy to hit', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await openExercise(page, 'Cardio', 'Running');
    const cardio = await tapArea(page, '.cardio-del');
    expect(Math.min(cardio.width, cardio.height)).toBeGreaterThanOrEqual(28);
    await page.locator('.cardio-del').click();
    await expectEasyToHit(page, '.toast-undo-btn');
    await openExercise(page, 'Push', 'Bench Press');
    await page.locator('.history-day-head[data-date="2026-12-14"]').click();
    await page.locator('.history-edit-btn').first().click();
    await expectEasyToHit(page, '.history-edit-cancel');
    await expectEasyToHit(page, '.history-edit-delete');
});

test('a tapped row gets no focus ring, a row opened with the keyboard does', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await page.reload(); // opened already signed in: no text box used yet
    await ready(page);
    // Safari doesn't focus a button when it's tapped; the same here.
    await page.evaluate(() => document.addEventListener('mousedown', e => e.preventDefault(), true));
    const ring = () => page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);

    const push = page.locator('#log-category-list [data-cat="Push"]');
    for (const cat of ['Push', 'Legs', 'Push']) {
        const row = page.locator(`#log-category-list [data-cat="${cat}"]`);
        await row.tap();
        await expect(row).toBeFocused();
        expect(await ring(), `ring after tapping ${cat}`).toBe('none');
    }
    await page.locator('#log-category-list [data-ex-star]').first().tap();
    await expect(page.locator('#log-category-list [data-ex-star]:focus')).toHaveCount(1);
    expect(await ring(), 'ring after tapping a star').toBe('none');

    await push.focus();
    await page.keyboard.press('Enter');
    await expect(push).toHaveAttribute('aria-expanded', 'false');
    await expect(push).toBeFocused();
    expect(await ring(), 'ring after the Enter key').not.toBe('none');
});
