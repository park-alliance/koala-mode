// Tools > Data > Import: every file in import-samples.js, read by the app.
const { test, expect, makeAccount, tab } = require('../helpers');
const { demo } = require('../demo-data');
const samples = require('../import-samples');
const makeXlsx = require('../make-xlsx');

const fileOf = s => ({
    name: s.file || (s.sheets ? 'log.xlsx' : 'log.csv'),
    mimeType: 'application/octet-stream',
    buffer: s.buffer || (s.sheets ? makeXlsx(s.sheets) : Buffer.from(s.text)),
});

for (const s of samples) {
    test(`reads ${s.name}`, async ({ open }) => {
        const page = await open(await makeAccount(demo()));
        await tab(page, 'tools');
        await page.locator('#tools-subtabs [data-tool="data"]').click();
        await page.locator('#data-import-file').setInputFiles(fileOf(s));
        if (s.stops) {
            await expect(page.locator('#toast:not(.hidden), .import-warning').first()).toContainText(s.stops);
            await expect(page.locator('#import-next:enabled')).toHaveCount(0);
            return;
        }
        if (s.start) {
            await expect(page.locator('#import-next')).toBeDisabled();
            await page.locator('#import-week-first input').fill(s.start);
            await page.locator('#import-next').click();
            await expect(page.locator('.import-col-select').first()).toBeVisible();
        }
        await expect(page.locator('#import-next')).toBeEnabled();
        const got = await page.evaluate(() => {
            const { records, problems, cardioRows } = importRecords();
            return {
                unit: importState.unit, problems: problems.length, cardio: cardioRows || 0,
                sets: records.map(r => `${r.date} ${r.exercise} ${r.weight === null ? 'BW' : importState.unit === 'kg' ? Math.round(r.weight / 2.20462 * 10) / 10 : r.weight}x${r.reps}${r.warmup ? ' warmup' : ''}${r.failed ? ' failed' : ''}`),
            };
        });
        expect({ ...got, sets: [...got.sets].sort() }).toEqual({ unit: s.unit || 'lb', problems: s.problems || 0, cardio: s.cardio || 0, sets: [...s.sets].sort() });
    });
}
