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
