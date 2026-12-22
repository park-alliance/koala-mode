// Tools > 1RM: the answer first, trying other numbers, and into the set log.
const { test, expect, makeAccount, tab } = require('../helpers');
const { demo, set, PRESS } = require('../demo-data');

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
