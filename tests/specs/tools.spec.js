// Tools > 1RM: the answer first, trying other numbers, and into the set log.
const { test, expect, makeAccount, tab } = require('../helpers');
const { demo, set, PRESS, BENCH } = require('../demo-data');

test('1RM leads with your best recent set, and trying another one changes nothing saved', async ({ open }) => {
    const logs = [...demo().logs, set(8, '2026-12-14', PRESS, 1, 115, 5)];
    const account = await makeAccount({ ...demo(), logs });
    const page = await open(account);
    await tab(page, 'tools');
    const answer = page.locator('#onerm-result');
    await expect(page.locator('#onerm-exercise-name')).toHaveText('Bench Press');
    await expect(answer).toHaveText('222lb'); // 190 x 5
    await expect(page.locator('#onerm-source')).toHaveText('190 \u00d7 5 on Mon, Dec 14');
    await expect(page.locator('#onerm-weight')).toBeHidden();

    await page.locator('#onerm-try').click();
    await page.locator('#onerm-weight').fill('200');
    await expect(answer).toHaveText('233lb');
    await page.locator('#onerm-back').click();
    await expect(answer).toHaveText('222lb');
    await expect(page.locator('#onerm-weight')).toBeHidden();

    // Other isn't blank: it opens on a lift the first three chips don't show.
    await page.locator('#onerm-lift-chips [data-lift="other"]').click();
    await expect(page.locator('#onerm-exercise-name')).toHaveText('Overhead Press');
    // Nothing logged for deadlift: the boxes are open, and the rows aren't links.
    await page.locator('#onerm-lift-chips [data-lift="deadlift"]').click();
    await expect(page.locator('#onerm-exercise-name')).toHaveText('Enter manually');
    await page.locator('#onerm-weight').fill('300');
    await page.locator('#onerm-reps').fill('3');
    await expect(answer).toHaveText('330lb');
    await expect(page.locator('#onerm-rows [data-load]')).toHaveCount(0);

    await page.locator('#onerm-lift-chips [data-lift="bench"]').click();
    await page.locator('#onerm-rows [data-pct="80"]').click();
    await expect(page.locator('#log-detail-exercise-name')).toHaveText('Bench Press');
    await expect(page.locator('#log-weight')).toHaveValue('175');
    expect(await account.saved('logs')).toEqual(logs);
});

test('RPE counts toward the estimated 1RM, and tapping a set in the day plot shows it', async ({ open }) => {
    const logs = [...demo().logs,
        set(8, '2026-12-15', BENCH, 1, 185, 5, { rpe: 3 }),  // 3 left: read as 185 x 8 = 234
        set(9, '2026-12-15', BENCH, 2, 185, 5),              // no RPE: 216, as before
        set(10, '2026-12-15', BENCH, 3, 205, 1, { rpe: 5 }), // nothing left: 205
        set(11, '2026-12-15', BENCH, 4, 225, 1, { rpe: 1 }), // warmup: never the best set
        set(12, '2026-12-15', BENCH, 5, 150, 10, { rpe: 2 }), // counts up to 12 reps: 210, not 220
    ];
    const account = await makeAccount({ ...demo(), logs });
    const page = await open(account);
    expect(await page.evaluate(() => getLogs().filter(l => l.id >= 8).map(l => Math.round(setOneRepMax(l)))))
        .toEqual([234, 216, 205, 225, 210]);

    await tab(page, 'tools');
    await expect(page.locator('#onerm-result')).toHaveText('234lb');
    await expect(page.locator('#onerm-source')).toHaveText('185 \u00d7 5, RPE 3 on Tue, Dec 15');

    const chart = page.locator('#onerm-trend-chart');
    await chart.locator('.trend-point').last().click();
    await expect(chart.locator('.tooltip-summary')).toHaveText('185 x 5, RPE 3 (est. 1RM 234)');
    const tags = chart.locator('.mini-set-tag.visible');
    await expect(tags).toHaveCount(0);
    await chart.locator('.mini-set-hit').nth(0).click();
    await expect(tags).toHaveText(['185 \u00d7 5, RPE 3']);
    await chart.locator('.mini-set-hit').nth(1).click();
    await expect(tags).toHaveText(['185 \u00d7 5']);
    await chart.locator('.mini-set-hit').nth(1).click();
    await expect(tags).toHaveCount(0);
    expect(await account.saved('logs')).toEqual(logs);
});

test('the rest timer: back to the default after a long break, and Undo stays when a rest ends', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const time = page.locator('[data-ct="time"]');
    // It ran out five minutes ago, with the phone locked.
    await page.evaluate(() => { startRestTimer(); restTimerEndAt = Date.now() - 300000; tickRestTimer(); });
    await expect(time).toHaveText('2:00');
    await time.click();
    await page.locator('[data-ct="plus"]').click();
    await expect(time).toHaveText('2:15');

    await page.evaluate(() => { cornerTimerInView = () => false; showUndoToast('Set deleted', () => {}); onRestTimerDone(Date.now()); });
    await expect(page.locator('#toast')).toContainText('Undo');
    await page.evaluate(() => { document.getElementById('toast').classList.add('hidden'); onRestTimerDone(Date.now()); });
    await expect(page.locator('#toast')).toHaveText('Rest is up');
});

test('holding the timer opens the picker, and it stays open when the finger lifts', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const box = await page.locator('[data-ct="time"]').boundingBox();
    const touch = await page.context().newCDPSession(page);
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await page.waitForTimeout(700);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);
    await expect(page.locator('#rest-timer-picker-overlay')).toBeVisible();
    await page.locator('#rest-timer-picker-done').click();
    await page.locator('[data-ct="toggle"]').click();
    await expect(page.locator('[data-ct="toggle"]')).toHaveAttribute('aria-label', 'Pause');
    await page.locator('[data-ct="toggle"]').click();
    // A tap outside still closes it.
    await page.evaluate(() => openRestTimerPicker());
    await page.touchscreen.tap(10, 100);
    await expect(page.locator('#rest-timer-picker-overlay')).toBeHidden();
});

test('3 Months counts a warmup from another category the way Month does', async ({ open }) => {
    const data = demo();
    data.logs.push(set(8, '2026-12-09', BENCH, 1, 45, 10, { rpe: 1 }));
    const page = await open(await makeAccount(data));
    await tab(page, 'calendar');
    await expect(page.locator('[data-cal-cat="Push"] .cal-pill-count')).toHaveText('2');
    await page.locator('[data-cal-view="quarter"]').click();
    await expect(page.locator('.cal-cat', { hasText: 'Push' })).toHaveText('Push 2');
});
