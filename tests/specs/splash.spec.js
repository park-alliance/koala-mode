// The share screen after a workout or a whole program (splash.js).
const fs = require('fs');
const { test, expect, makeAccount, pane, logSet, settled, confirmDialog, openExercise, ready, TODAY } = require('../helpers');
const { demo, BENCH, PRESS, SQUAT } = require('../demo-data');

const cards = page => page.locator('.splash-card').evaluateAll(list => list.map(c => c.getAttribute('aria-label')));
const HIGH_FIVE = 'Workout complete, high five';
const ADD_PHOTO = 'Workout complete, add your photo';

const toCard = (page, i) => page.locator('#splash-cards').evaluate((row, i) => row.scrollTo({ left: i * row.clientWidth, behavior: 'instant' }), i);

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

test('no PR: both cards say Workout complete, and Done shows the summary', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await legDay(page, 200);
    expect(await cards(page)).toEqual([HIGH_FIVE, 'Workout complete, guy koala lifting', ADD_PHOTO]);
    await page.locator('#splash-done').click();
    await expect(page.locator('#splash')).toBeHidden();
    await expect(page.locator('#session-summary-body')).toContainText('Leg Day');
    await page.locator('#session-summary-share').click(); // and back again
    await expect(page.locator('.splash-card')).toHaveCount(3);
});

test('with a PR the second card shows it, the color is remembered, and Share sends what is on screen', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await legDay(page, 300);
    expect(await cards(page)).toEqual([HIGH_FIVE, 'Your PRs, guy koala lifting', ADD_PHOTO]);
    expect(await page.evaluate(() => splashState.cards[1].rows)).toEqual([{ big: '300 lb', small: 'Squat, 5 reps' }]);

    await expect(page.locator('.splash-color.selected')).toHaveAttribute('data-color', 'darkBlue');
    await page.locator('.splash-color[data-color="pink"]').click();
    await expect(page.locator('.splash-color.selected')).toHaveAttribute('data-color', 'pink');
    // Tap the edge sticking out behind the front card: it comes to the front.
    const front = await page.locator('.splash-card').first().boundingBox();
    await page.mouse.click(front.x + front.width + 14, front.y + 200);
    await expect(page.locator('.splash-pages i').nth(1)).toHaveClass('on');
    await expect.poll(() => page.evaluate(() => splashState.blobs.filter(Boolean).length)).toBe(2);
    const download = page.waitForEvent('download'); // no share menu in this browser
    await page.locator('#splash-share').click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('koala-mode-leg-day-2026-12-16.png');
    const sent = fs.readFileSync(await file.path());
    expect([sent.readUInt32BE(16), sent.readUInt32BE(20)]).toEqual([1080, 1920]);
    expect(sent.length).toBe(await page.evaluate(() => splashState.blobs[1].size));
    // The pink of the background, in the corner of the card.
    expect(await page.locator('.splash-card canvas').nth(1).evaluate(c => c.getContext('2d').getImageData(1070, 10, 1, 1).data[0])).toBeGreaterThan(235);
    await page.locator('#splash-done').click();
    await page.locator('#session-summary-share').click();
    await expect(page.locator('.splash-color.selected')).toHaveAttribute('data-color', 'pink');
    expect(await account.saved('profile')).toEqual(demo().profile);
});

test('the drawings and the lettering load', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await legDay(page, 300);
    const art = await page.evaluate(async () => Promise.all(Object.values(SPLASH_ART).map(async a => !!(await splashImage(a.src)))));
    expect(art).toEqual([true, true, true, true]);
    await expect.poll(() => page.evaluate(() => document.fonts.check('100px "Darumadrop One"'))).toBe(true);
});

test('Female in the setup gets the girl koala lifting', async ({ open }) => {
    const page = await open(await makeAccount({ ...demo(), profile: { sex: 'female', heightIn: 65 } }));
    await legDay(page, 300);
    expect(await cards(page)).toEqual([HIGH_FIVE, 'Your PRs, girl koala lifting', ADD_PHOTO]);
});

test('Share also copies the website link', async ({ open }) => {
    const page = await open(await makeAccount(demo()), { permissions: ['clipboard-read', 'clipboard-write'] });
    await legDay(page, 200);
    const download = page.waitForEvent('download');
    await page.locator('#splash-share').click();
    await download; // the picture still goes out
    await expect(page.locator('#toast')).toHaveText('Link copied too');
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
    await expect(page.locator('#splash')).toHaveAttribute('aria-label', 'Share program');
    expect(await cards(page)).toEqual(['Program complete, high five', 'Program complete, guy koala lifting', 'Program complete, add your photo']);
    expect(await page.evaluate(() => splashState.cards[0].stats)).toEqual([['2', 'weeks'], ['2', 'workouts'], ['1', 'PR']]); // today's set is a planned warmup
    await page.locator('#splash-done').click();
    await expect(page.locator('#program-story')).toBeVisible();
});

const finishLink = page => page.locator('.log-finish:visible');

test('Finish on the Log opens it too: from the first set, until tapped', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const finish = finishLink(page);
    await expect(page.locator('#log-category-list .picker-search')).toBeVisible();
    await expect(finish).toHaveCount(0); // nothing logged yet
    await openExercise(page, 'Push', 'Bench Press');
    await expect(finish).toHaveCount(0);
    await logSet(page, 300, 5);
    await expect(finish).toHaveText('Finish'); // right there, on the exercise
    await settled(page);
    await page.locator('#log-back-to-exercise').click();
    await expect(finish).toHaveText('Finish'); // and on the list
    await page.reload();
    await ready(page);
    await finish.click();
    expect(await cards(page)).toEqual([HIGH_FIVE, 'Your PRs, guy koala lifting', ADD_PHOTO]);
    await page.locator('#splash-done').click();
    await expect(page.locator('#session-summary-body')).toContainText('Bench Press');
    await page.locator('#session-summary-done').click();
    await expect(page.locator('#log-today-workout')).toBeVisible();
    await expect(finish).toHaveCount(0);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 305, 5);
    await expect(finish).toHaveCount(1);
});

test('Finish on the Log collects one workout, not the whole day', async ({ open }) => {
    const at = time => new Date(`${TODAY}T${time}:00-05:00`).getTime(); // it is 5:30 PM
    const set = (id, exerciseId, date = TODAY) => ({ id, date, exerciseId, set: 1, weight: 50, reps: 5, comment: null });
    const data = demo();
    data.logs.push(set(at('09:00'), SQUAT)); // this morning's workout
    data.logs.push(set(at('14:00'), PRESS)); // 3.5 hours ago: still this one
    data.logs.push(set(at('16:00'), SQUAT, '2026-12-15')); // typed in for yesterday
    const account = await makeAccount(data);
    const page = await open(account);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 200, 5);
    await settled(page);
    await finishLink(page).click();
    expect(await page.evaluate(() => splashState.cards[0].stats.find(s => s[1].startsWith('set')))).toEqual(['2', 'sets']);
    await page.locator('#splash-done').click();
    const summary = page.locator('#session-summary-body');
    await expect(summary).toContainText('Bench Press');
    await expect(summary).toContainText('Overhead Press');
    await expect(summary).not.toContainText('Squat');
    expect((await account.saved('logs')).length).toBe(data.logs.length + 1); // finishing changes no sets
});

test('Finish on the Log is gone hours after the last set', async ({ open }) => {
    const data = demo();
    data.logs.push({ id: new Date(`${TODAY}T13:00:00-05:00`).getTime(), date: TODAY, exerciseId: BENCH, set: 1, weight: 50, reps: 5, comment: null });
    const page = await open(await makeAccount(data));
    await expect(page.locator('#log-today-workout')).toBeVisible();
    await expect(finishLink(page)).toHaveCount(0);
});

test('a finished planned workout is not offered to finish again on the Log', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await legDay(page, 200);
    await page.locator('#splash-done').click();
    await pane(page, 'log');
    await expect(page.locator('#log-today-workout')).toBeVisible();
    await expect(finishLink(page)).toHaveCount(0);
});

test('on a phone, Share hands the picture itself to the share menu', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await page.evaluate(() => { // this browser has no share menu, so stand in for the phone's
        window.shared = [];
        navigator.canShare = data => data.files.every(f => f.type === 'image/png');
        navigator.share = async data => {
            const f = data.files[0];
            window.shared.push({ keys: Object.keys(data), name: f.name, type: f.type, size: f.size, tapped: navigator.userActivation.isActive });
            if (window.shared.length === 2) throw new DOMException('too late', 'NotAllowedError');
        };
    });
    await legDay(page, 300);
    await expect.poll(() => page.evaluate(() => splashState.blobs.filter(Boolean).length)).toBe(2);
    await page.locator('#splash-share').click();
    // Only the file: a title or text can hide "Save Image" on an iPhone.
    await expect.poll(() => page.evaluate(() => window.shared)).toEqual([
        { keys: ['files'], name: 'koala-mode-leg-day-2026-12-16.png', type: 'image/png', size: await page.evaluate(() => splashState.blobs[0].size), tapped: true },
    ]);
    await page.locator('#splash-share').click();
    await expect(page.locator('#toast')).toHaveText('Tap Share again.');
});

test('the cards are a deck: a swipe sends the front one behind the other, and back', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await legDay(page, 300);
    const box = await page.locator('#splash-cards').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y: box.y + 200 }] });
    const deck = () => page.locator('.splash-card').evaluateAll(cards => cards.map(c => ({ z: Number(c.style.zIndex), x: Math.round(new DOMMatrix(getComputedStyle(c).transform).e) })));
    const swipe = async (from, to) => {
        await touch('touchStart', from);
        for (let i = 1; i <= 12; i++) await touch('touchMove', from + (to - from) * i / 12);
        await touch('touchEnd');
    };
    let [high, lift] = await deck();
    expect([high.x, high.z > lift.z, lift.x > 10]).toEqual([0, true, true]);
    await swipe(330, 50);
    await expect.poll(async () => (await deck())[1].x).toBe(0);
    [high, lift] = await deck();
    expect([lift.z > high.z, high.x < -10]).toEqual([true, true]);
    expect(await page.evaluate(() => splashState.index)).toBe(1);
    await swipe(50, 330);
    await expect.poll(async () => (await deck())[0].x).toBe(0);
    expect(await page.evaluate(() => splashState.index)).toBe(0);
});

test('Photo puts your picture in the frame, shared like the others and saved nowhere', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await legDay(page, 300);
    // A plain green picture stands in for the photo.
    const green = async (w, h) => Buffer.from((await page.evaluate(([w, h]) => {
        const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d');
        x.fillStyle = '#00a000';
        x.fillRect(0, 0, w, h);
        return c.toDataURL('image/png').split(',')[1];
    }, [w, h])), 'base64');
    const pick = async (buffer, first = false) => {
        const chooser = page.waitForEvent('filechooser');
        await page.locator(first ? '#splash-share' : '#splash-photo').click();
        await (await chooser).setFiles({ name: 'me.png', mimeType: 'image/png', buffer });
    };
    const middle = () => page.locator('.splash-card').nth(2).locator('canvas').evaluate(c => [...c.getContext('2d').getImageData(540, 900, 1, 1).data.slice(0, 3)]);

    await toCard(page, 2);
    await pick(Buffer.from('not a picture'), true);
    await expect(page.locator('#toast')).toContainText("Couldn't open that photo");
    expect((await cards(page))[2]).toBe(ADD_PHOTO);

    await pick(await green(1500, 2000), true);
    await expect.poll(() => cards(page)).toEqual([HIGH_FIVE, 'Your PRs, guy koala lifting', 'Workout complete, your photo']);
    await expect.poll(() => page.evaluate(() => splashState.blobs.filter(Boolean).length)).toBe(3);
    expect(await page.evaluate(() => splashState.index)).toBe(2); // on top right away
    expect(await middle()).toEqual([0, 160, 0]);
    const download = page.waitForEvent('download');
    await page.locator('#splash-share').click();
    expect(fs.readFileSync(await (await download).path()).length).toBe(await page.evaluate(() => splashState.blobs[2].size));
    await toCard(page, 1);
    await expect(page.locator('#splash-photo')).toBeHidden(); // only on the photo card
    await toCard(page, 2);

    await page.locator('.splash-color[data-color="pink"]').click(); // the photo stays
    await expect.poll(() => page.evaluate(() => splashState.blobs.filter(Boolean).length)).toBe(3);
    expect(await middle()).toEqual([0, 160, 0]);
    await pick(await green(2000, 1000)); // another one takes its place
    await expect.poll(() => page.evaluate(() => splashState.cards[2].photo.width)).toBe(1600);
    expect(await cards(page)).toHaveLength(3);

    await page.locator('#splash-done').click();
    await page.locator('#session-summary-share').click();
    expect((await cards(page))[2]).toBe(ADD_PHOTO); // gone after Done
});

test('the camera only shows on the photo card, which is for adding a photo until it has one', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await legDay(page, 300);
    const main = page.locator('#splash-share');
    for (const i of [0, 1]) {
        await toCard(page, i);
        await expect(main).toHaveText('Share');
        await expect(page.locator('#splash-photo')).toBeHidden();
    }
    await toCard(page, 2);
    await expect(main).toHaveText('Add photo');
    await expect(page.locator('#splash-photo')).toBeHidden();
    for (const spot of [main, page.locator('.splash-card').nth(2)]) {
        const chooser = page.waitForEvent('filechooser');
        await spot.click();
        await chooser;
    }
    // Neither forces the camera, so the phone offers its photo library too.
    await expect(page.locator('#splash-photo-file')).not.toHaveAttribute('capture');
    await toCard(page, 0);
    await expect(main).toHaveText('Share');
});
