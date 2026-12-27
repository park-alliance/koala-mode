// The exercise plots: tapping a dot says the weight and the reps.
const { test, expect, makeAccount, openExercise } = require('../helpers');
const { demo, set, SQUAT } = require('../demo-data');

const DAYS = {
    '2026-11-24': [[135, 3], [185, 3], [235, 3], [255, 2], [275, 5], [280, 1]],
    '2026-12-01': [[135, 1], [225, 1], [275, 5], [315, 2]],
    '2026-12-10': [[135, 1], [225, 1], [295, 3], [295, 1]],
    '2026-12-14': [[255, 3], [265, 5]],
    '2026-12-16': [[135, 4], [225, 5], [225, 3], [225, 1], [275, 5], [275, 1], [325, 1]],
};
let id = 1000;
const logs = Object.entries(DAYS).flatMap(([date, sets]) => sets.map(([weight, reps], i) => set(id++, date, SQUAT, i + 1, weight, reps)));

test('tapping a day on All sets or Heaviest names weight x reps, and so does a set in the day panel', async ({ open }) => {
    const page = await open(await makeAccount({ ...demo(), logs }));
    await openExercise(page, 'Legs', 'Squat');
    await page.locator('#log-history-toggle [data-view="plot"]').click();
    const chart = page.locator('#log-history-chart');
    const labels = chart.locator('.tap-rep-label');
    const metric = name => page.getByRole('button', { name, exact: true }).click();
    const day = date => chart.locator(`.trend-point[data-date="${date}"]`).click();

    await metric('All sets');
    await day('2026-12-10');
    await expect(labels).toHaveText(['295 \u00d7 3, 1', '225 \u00d7 1', '135 \u00d7 1']);
    await day('2026-12-10');

    // Close weights stay apart, and nothing runs off either edge.
    for (const date of Object.keys(DAYS)) {
        await day(date);
        const { boxes, width } = await chart.evaluate(el => ({
            width: el.querySelector('svg').viewBox.baseVal.width,
            boxes: [...el.querySelectorAll('.tap-rep-label')].map(t => { const b = t.getBBox(); return { left: b.x, right: b.x + b.width, y: b.y, h: b.height }; }),
        }));
        expect(boxes.length).toBe(new Set(DAYS[date].map(s => s[0])).size);
        boxes.forEach((b, i) => {
            expect(b.left).toBeGreaterThanOrEqual(0);
            expect(b.right).toBeLessThanOrEqual(width);
            if (i) expect(b.y - boxes[i - 1].y).toBeGreaterThanOrEqual(11);
        });
    }

    await day('2026-12-10');
    await chart.locator('.mini-set-hit').nth(2).click();
    await expect(chart.locator('.mini-set-tag.visible')).toHaveText(['295 \u00d7 3']);

    await metric('Heaviest');
    await day('2026-12-16');
    await expect(labels).toHaveText(['325 \u00d7 1']);
    await day('2026-12-16');
    await expect(labels).toHaveCount(0);
});
