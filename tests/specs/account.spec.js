// A new account from sign-up to delete, plus weight and nutrition.
const { test, expect, makeAccount, tab, undo, ready, call, AUTH, PASSWORD, TODAY } = require('../helpers');
const { demo } = require('../demo-data');

test('sign up, set up, and the starting data is right', async ({ open }) => {
    const page = await open(null);
    await page.locator('#auth-toggle-mode-btn').click();
    const email = `new-${process.pid}-${Date.now()}@example.com`;
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('1234567');
    await page.locator('#auth-submit-btn').click();
    await expect(page.locator('#auth-error')).toHaveText('Passwords need at least 8 characters.');
    await page.locator('#auth-password').fill(PASSWORD);
    await page.locator('#auth-submit-btn').click();
    await expect(page.locator('#toast')).toContainText(`Check ${email}`);
    const { body: mail } = await call('http://127.0.0.1:9099/emulator/v1/projects/demo-koala-mode/oobCodes');
    expect(mail.oobCodes.filter(m => m.email === email).map(m => m.requestType)).toEqual(['VERIFY_EMAIL']);
    await ready(page);
    await page.locator('.setup-template-btn[data-template="ppl"]').click();
    await page.locator('#setup-next-btn').click();
    await page.locator('#setup-profile-weight').fill('180.5');
    await page.locator('#setup-done-btn').click();
    await expect(page.locator('#log-category-list')).toContainText('Push');

    await page.evaluate(() => db.waitForPendingWrites());
    await page.reload();
    await ready(page);
    const data = await page.evaluate(() => ({ categories: getCategories(), exercises: getExercises(), logs: getLogs(), bodyweight: getBodyweight() }));
    expect(data.categories).toEqual(['Push', 'Pull', 'Legs', 'Core', 'Cardio']);
    expect(data.logs).toEqual([]);
    expect(data.bodyweight).toEqual([{ id: expect.any(Number), date: TODAY, weight: 180.5, comment: null }]);
    expect(new Set(data.exercises.map(e => e.id)).size).toBe(data.exercises.length);
    for (const category of data.categories) expect(data.exercises.some(e => e.category === category), category).toBe(true);
});

test('an account that lost its "seeded" marker keeps its data', async ({ open }) => {
    const account = await makeAccount();
    await account.save('logs', demo().logs);
    await account.save('exercises', demo().exercises);
    const page = await open(account);
    expect(await page.evaluate(() => getLogs())).toEqual(demo().logs);
    await expect.poll(() => account.saved('seeded')).toBe(true);
    expect(await account.saved('logs')).toEqual(demo().logs);
});

test('weigh-ins and food are saved', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await tab(page, 'body');
    await page.locator('#bw-weight').fill('180.6');
    await page.locator('#log-weight-form button[type=submit]').click();
    await page.locator('#food-add-btn').click();
    await page.locator('#nutrition-calories').fill('650');
    await page.locator('#nutrition-protein').fill('45');
    await page.locator('#nutrition-meal-picker [data-meal="Lunch"]').click();
    await page.locator('#log-nutrition-form button[type=submit]').click();
    await expect.poll(() => account.saved('bodyweight')).toEqual([...demo().bodyweight, { id: expect.any(Number), date: TODAY, weight: 180.6, comment: null }]);
    await expect.poll(() => account.saved('nutrition')).toEqual([...demo().nutrition,
        { id: expect.any(Number), date: TODAY, meal: 'Lunch', calories: 650, protein: 45, fat: null, carbs: null }]);
    expect(await account.saved('nutritionGoals')).toEqual(demo().nutritionGoals);

    await page.evaluate(() => deleteBodyweightOnDate('2026-12-08'));
    await expect.poll(async () => (await account.saved('bodyweight')).length).toBe(2);
    await undo(page);
    await expect.poll(async () => (await account.saved('bodyweight')).map(b => b.id)).toContain(102);
});

test('deleting an account needs the password, then removes everything of theirs only', async ({ open }) => {
    const [account, other] = await Promise.all([makeAccount(demo()), makeAccount(demo())]);
    const page = await open(account);
    await tab(page, 'tools');
    await page.locator('#tools-subtabs [data-tool="data"]').click();
    await page.locator('#account-delete-btn').click();
    await page.locator('#account-delete-password').fill('wrong-password');
    await page.locator('#account-delete-confirm').click();
    await expect(page.locator('#account-delete-error')).toContainText("isn't right");
    expect(await account.saved('logs')).toEqual(demo().logs);

    await page.locator('#account-delete-password').fill(PASSWORD);
    await page.locator('#account-delete-confirm').click();
    await expect(page.locator('#auth-screen')).toBeVisible();
    expect(await account.everything()).toEqual({});
    const again = await call(`${AUTH}/accounts:signInWithPassword?key=demo`, { method: 'POST', body: JSON.stringify({ email: account.email, password: PASSWORD }) });
    expect(again.status).toBe(400);
    expect(await other.saved('logs')).toEqual(demo().logs);
});

test('an older account with a 6-character password still signs in', async ({ open }) => {
    const email = `short-${process.pid}-${Date.now()}@example.com`;
    await call(`${AUTH}/accounts:signUp?key=demo`, { method: 'POST', body: JSON.stringify({ email, password: '123456' }) });
    const page = await open(null);
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill('123456');
    await page.locator('#auth-submit-btn').click();
    await ready(page);
});

test('a second tap while an account is being made does nothing, and signing out leads to Sign In', async ({ open }) => {
    const page = await open(null);
    await page.route('**/accounts:signUp**', async route => { await new Promise(r => setTimeout(r, 1200)); await route.continue(); });
    await page.locator('#auth-toggle-mode-btn').click();
    await page.locator('#auth-email').fill(`slow-${process.pid}-${Date.now()}@example.com`);
    await page.locator('#auth-password').fill(PASSWORD);
    const button = page.locator('#auth-submit-btn');
    await button.click();
    await expect(button).toHaveText('Creating account...');
    await expect(button).toBeDisabled();
    await page.locator('#auth-password').press('Enter');
    await ready(page);
    await expect(page.locator('#auth-error')).toBeHidden();
    await tab(page, 'tools');
    await page.locator('#tools-subtabs [data-tool="data"]').click();
    await page.locator('#account-sign-out').click();
    await expect(page.locator('#auth-screen')).toBeVisible();
    await expect(button).toHaveText('Sign In');
    await expect(button).toBeEnabled();
});

test('a new account gets goals that add up, and About you changes them', async ({ open }) => {
    const data = demo();
    const account = await makeAccount({
        ...data, nutritionGoals: { calorieTarget: 2200, protein: 150, fat: 70, carbs: 200 },
        profile: { sex: 'female', heightIn: 63 }, bodyweight: [{ id: 1, date: TODAY, weight: 130, comment: null }],
    });
    const page = await open(account);
    await tab(page, 'body');
    const bars = page.locator('#nutrition-today-bars');
    await expect(bars).toContainText('A starting guess from your height and weight.');
    await expect.poll(() => account.saved('nutritionGoals')).toEqual({ calorieTarget: 1535, protein: 113, fat: 53, carbs: 151, estimated: true });

    await tab(page, 'tools');
    await page.locator('[data-tool="data"]').click();
    await expect(page.locator('#account-about-btn')).toContainText('Female, 5 ft 3 in');
    await page.locator('#account-about-btn').click();
    await expect(page.locator('#export-all-btn')).toBeHidden();
    await page.locator('#about-height-in').fill('6');
    await page.locator('#about-back').click();
    await expect(page.locator('#account-about-btn')).toContainText('Female, 5 ft 6 in');
    await expect.poll(() => account.saved('profile')).toEqual({ sex: 'female', heightIn: 66 });
    await expect.poll(async () => (await account.saved('nutritionGoals')).calorieTarget).toBe(1592);

    // Once a goal is typed by hand, the line goes and About you leaves the goals alone.
    await tab(page, 'body');
    await bars.locator('[data-key="protein"]').click();
    await page.locator('#nutrition-goal-edit-input').fill('140');
    await page.keyboard.press('Enter');
    await expect(bars).not.toContainText('A starting guess');
    await tab(page, 'tools');
    await page.locator('#account-about-btn').click();
    await page.locator('#about-sex-picker [data-sex="male"]').click();
    await expect.poll(() => account.saved('profile')).toEqual({ sex: 'male', heightIn: 66 });
    expect(await account.saved('nutritionGoals')).toMatchObject({ calorieTarget: 1592, protein: 140 });
});

test('goals from before are left alone', async ({ open }) => {
    const goals = { calorieTarget: 2153, protein: 150, fat: 70, carbs: 200 };
    const account = await makeAccount({ ...demo(), nutritionGoals: goals });
    const page = await open(account);
    await tab(page, 'body');
    await expect(page.locator('#nutrition-today-bars')).not.toContainText('A starting guess');
    await tab(page, 'tools');
    await page.locator('[data-tool="data"]').click();
    await page.locator('#account-about-btn').click();
    await page.locator('#about-sex-picker [data-sex="female"]').click();
    await expect.poll(async () => (await account.saved('profile')).sex).toBe('female');
    expect(await account.saved('nutritionGoals')).toEqual(goals);
});

test('Data says when changes are waiting for signal', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await tab(page, 'tools');
    await page.locator('[data-tool="data"]').click();
    const waiting = page.locator('#account-waiting');
    await page.waitForTimeout(2300);
    await expect(waiting).toBeHidden();
    await page.context().setOffline(true);
    await tab(page, 'body');
    await page.locator('#bw-weight').fill('181');
    await page.locator('#bw-submit').click();
    await tab(page, 'tools');
    await expect(waiting).toBeVisible();
    await page.context().setOffline(false);
    await expect(waiting).toBeHidden({ timeout: 20000 });
});

test('the Home Screen card shows in iPhone browsers only', async ({ open }) => {
    const iphone = version => `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Mobile/15E148 Safari/604.1`;
    const page = await open(null);
    await expect(page.locator('#auth-email')).toBeVisible();
    await expect(page.locator('#home-screen-tip')).toBeHidden();
    for (const [name, shown, dots] of [[iphone('26.0'), true, true], [iphone('18.6'), true, false], [iphone('26.0').replace('Safari/604.1', 'Instagram'), false, false]]) {
        // Set after loading: Firebase fetches Google's script right away on a real iPhone name.
        await page.evaluate(ua => { Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true }); showHomeScreenTip(); }, name);
        await expect(page.locator('#home-screen-tip')).toBeVisible({ visible: shown });
        await expect(page.locator('#home-screen-tip-more')).toBeVisible({ visible: shown && dots });
    }
});
