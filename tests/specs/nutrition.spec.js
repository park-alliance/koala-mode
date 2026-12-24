// Weight & Nutrition: the day page, Add Food, the common foods and recipes.
const { test, expect, makeAccount, ready, settled, confirmDialog, undo, tab, TODAY } = require('../helpers');
const { demo } = require('../demo-data');

// typed or spoken, name, calories, protein, fat, carbs, meal (left out = none)
const PHRASES = [
    ['chicken wrap 710 calories 50 protein','Chicken wrap',710,50],
    ['chicken wrap 710 cal 50 protein 24 fat 60 carbs','Chicken wrap',710,50,24,60],
    ['Chicken wrap, 710 calories, 50 grams of protein, 24 grams of fat and 60 grams of carbs.','Chicken wrap',710,50,24,60],
    ['2350 170 75 240','',2350,170,75,240],
    ['2,350 calories 170 protein','',2350,170],
    ['710','',710],
    ['710 calories','',710],
    ['chicken wrap 710','Chicken wrap',710],
    ['chicken wrap 710 50','Chicken wrap',710,50],
    ['chicken wrap','Chicken wrap'],
    ['2 eggs and toast 320 calories 18 protein','2 eggs and toast',320,18],
    ['2 eggs and 2 toast 320','2 eggs and 2 toast',320],
    ['two eggs and toast 320 calories','Two eggs and toast',320],
    ['protein shake 180 calories 30 protein','Protein shake',180,30],
    ['protein shake 180 cal 30g','Protein shake',180,30],
    ['protein bar 200 calories 20 grams protein','Protein bar',200,20],
    ['low fat yogurt 150 calories 15 protein','Low fat yogurt',150,15],
    ['fat free milk 90 cal 8 protein','Fat free milk',90,8],
    ['2% milk 120 cal 8 protein','2% milk',120,8],
    ['7up 140 calories','7up',140],
    ['12 oz steak 750 cal 60g protein','12 oz steak',750,60],
    ['200g chicken 330 cal 62g protein','200g chicken',330,62],
    ['6 egg whites 100 calories 22 protein','6 egg whites',100,22],
    ['half a pizza 1,100 calories','Half a pizza',1100],
    ['Greek yogurt with granola 350 calories 25 grams of protein','Greek yogurt with granola',350,25],
    ['protein 50 fat 20 carbs 60','',null,50,20,60],
    ['P 50 F 20 C 60','',null,50,20,60],
    ['50p 20f 60c','',null,50,20,60],
    ['50P/20F/60C','',null,50,20,60],
    ['burger calories 900 protein 45','Burger',900,45],
    ['burger protein 45 calories 900','Burger',900,45],
    ['50 grams of protein and 710 calories','',710,50],
    ['chicken wrap 710 calories 50 protein for lunch','Chicken wrap',710,50,null,null,'Lunch'],
    ['Lunch: chicken wrap 710 cal','Chicken wrap',710,null,null,null,'Lunch'],
    ['oatmeal for breakfast 350 calories','Oatmeal for breakfast',350],
    ['I had a chicken wrap, about 710 calories','Chicken wrap',710],
    ['chicken wrap with 50 grams of protein 710 calories','Chicken wrap',710,50],
    ['rice and beans 540 calories with 20 grams of protein','Rice and beans',540,20],
    ['1.5 scoops whey 180 cal 36 protein','1.5 scoops whey',180,36],
    ['chicken wrap seven hundred ten calories fifty protein','Chicken wrap',710,50],
    ['five guys burger 980 calories','Five guys burger',980],
    ['burger twelve hundred calories','Burger',1200],
    ['Chick-fil-A nuggets 250 calories 27 protein','Chick-fil-A nuggets',250,27],
    ['mac & cheese 480 cal 18 pro 22 fat 52 carb','Mac & cheese',480,18,22,52],
    ['whole day 2350 calories 170 protein','Whole day',2350,170],
    ['chicken rice bowl 0 fat 500 calories','Chicken rice bowl',500,null,0],
    ['3 tacos 600 calories 35 protein 30 fat 45 carbs','3 tacos',600,35,30,45],
    ['carb balance tortilla 70 calories 5 protein','Carb balance tortilla',70,5],
    ['peanut butter 2 tbsp 190 calories 7 protein 16 fat','Peanut butter 2 tbsp',190,7,16],
    ['salad 420 calories, 32 of protein','Salad',420,32],
    ['rice 200g','Rice 200g'],
    ['chicken and rice 200g 330 cal','Chicken and rice 200g',330],
    ['salmon rice and greens 830 calories 56 grams protein 28 grams fat 89 grams carbs','Salmon rice and greens',830,56,28,89],
    ['add oatmeal 350 cal','Oatmeal',350],
    ['coffee 5 calories','Coffee',5],
    ['pizza 3 slices 840','Pizza 3 slices',840],
    ['turkey sandwich, 480, 32','Turkey sandwich',480,32],
    ['burrito 980 calories 42 protein 38 fat 110 carbs dinner','Burrito dinner',980,42,38,110],
    ['zero sugar gatorade 10 calories','Zero sugar gatorade',10],
    ['50/20/60','',50,20,60],
    ['steak 8oz','Steak 8oz'],
    ['cafe latte 190 kcal','Cafe latte',190],
    ['turkey chili 2','Turkey chili 2'],
    ['1 protein bar 200 calories 20 protein','1 protein bar',200,20],
    ['2 protein bars','2 protein bars'],
    ['2 fat free yogurts 180 cal','2 fat free yogurts',180],
    ['2 carb balance tortillas 140 cal','2 carb balance tortillas',140],
    ['6 oz chicken','6 oz chicken'],
    ['2 eggs','2 eggs'],
    ['chicken 6 oz','Chicken 6 oz'],
];

const food = (id, date, meal, name, calories, protein, fat = null, carbs = null) => ({ id, date, meal, name, calories, protein, fat, carbs });
const withFoods = () => ({
    ...demo(),
    nutrition: [...demo().nutrition,
        food(301, '2026-12-13', 'Dinner', 'Leftover chili', 590, 44, 20, 58),
        food(302, '2026-12-14', 'Dinner', 'Salmon and rice', 715, 48, 26, 72),
        food(303, '2026-12-15', 'Dinner', 'Salmon and rice', 700, 47, 25, 71),
        food(304, '2026-12-15', 'Breakfast', 'Oats and whey', 540, 40, 12, 68),
        { id: 305, date: '2026-12-10', meal: 'Dinner', calories: 800, protein: 50, fat: null, carbs: null }],
});
const added = async (account, before) => (await account.saved('nutrition')).filter(e => !before.some(b => b.id === e.id));

const openBody = async (open, data) => {
    const account = await makeAccount(data);
    const page = await open(account);
    await tab(page, 'body');
    return { account, page };
};
const type = async (page, text) => { await page.locator('#food-add-btn').click(); await page.locator('#food-line').fill(text); };
const row = (page, text) => page.locator('#food-results .food-row', { hasText: text });

test('a typed or spoken line is read right', async ({ open }) => {
    const page = await open(null);
    const wrong = await page.evaluate(phrases => phrases.map(([text, name, calories = null, protein = null, fat = null, carbs = null, meal = null]) => {
        const got = JSON.stringify(parseFood(text));
        const want = JSON.stringify({ name, meal, calories, protein, fat, carbs });
        return got === want ? null : `${text}: ${got}`;
    }).filter(Boolean), PHRASES);
    expect(wrong).toEqual([]);
});

test('amounts of common foods are read and worked out right', async ({ open }) => {
    const page = await open(null);
    const first = text => page.evaluate(text => {
        const amount = parseAmount(parseFood(text).name);
        const [top] = searchCommonFoods(amount.food, 1);
        if (!top) return null;
        const r = commonFoodResult(top, amount);
        return `${r.log.name} = ${r.log.calories}`;
    }, text);
    for (const [text, want] of [
        ['6 oz chicken', '6 oz chicken breast, cooked = 281'], ['chicken 6 oz', '6 oz chicken breast, cooked = 281'],
        ['6oz chicken breast', '6 oz chicken breast, cooked = 281'], ['200g white rice', '200 g white rice, cooked = 260'],
        ['2 lb chicken', '2 lb chicken breast, cooked = 1497'], ['1 cup of rice', '1 cup white rice, cooked = 205'],
        ['a cup of white rice', '1 cup white rice, cooked = 205'], ['half a cup of oats', '½ cup oats, dry = 153'], ['1/2 cup oats', '½ cup oats, dry = 153'],
        ['1 1/2 cups milk', '1½ cups milk, whole = 223'], ['2 eggs', '2 eggs, whole = 143'], ['egg', 'Egg, whole = 72'], ['two boiled eggs', '2 eggs, hard-boiled = 155'],
        ['banana', 'Banana = 105'], ['a banana', 'Banana = 105'], ['2 bananas', '2 bananas = 210'], ['half an avocado', '½ avocado = 161'],
        ['2 tbsp olive oil', '2 tbsp olive oil = 239'], ['1 tsp olive oil', '1 tsp olive oil = 40'], ['3 slices whole wheat bread', '3 slices whole wheat bread = 242'],
        ['93% lean beef', '4 oz ground beef, 93% lean, cooked = 237'], ['2 baked potatoes', '2 potatoes, baked = 322'], ['salmon', '4 oz salmon, cooked = 234'],
        ['2 cups of steak', '6 oz sirloin steak, cooked = 373'], ['zzz', null],
    ]) expect(await first(text), text).toBe(want);
    // Every food: its usual serving can be worked out and its numbers add up.
    const odd = await page.evaluate(() => commonFoods.filter(f => {
        const p = commonFoodPortion(f, { n: null, unit: null, food: '' });
        const alcohol = /beer|wine|vodka/i.test(f.name);
        const sum = f.protein * 4 + f.fat * 9 + f.carbs * 4;
        // Cocoa, tomato paste and vinegar carry fiber and acids that count for less.
        const special = /Cocoa|Tomato paste|vinegar/.test(f.name);
        return !(p.grams > 0 && p.grams < 400) || (!alcohol && !special && Math.abs(sum - f.calories) > Math.max(16, f.calories * 0.16));
    }).map(f => f.name));
    expect(odd).toEqual([]);
});

test('food typed as one line is saved with its name, and Undo takes it back', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await type(page, 'Turkey chili 610 calories 45 protein');
    await expect(page.locator('#nutrition-calories')).toHaveValue('610');
    await expect(page.locator('#food-left')).toHaveText('After this: 1790 cal and 125g protein left');
    await page.locator('#food-submit').click();
    await expect(page.locator('#toast')).toContainText('Logged Turkey chili');
    await expect(page.locator('#food-day-list button.food-row')).toHaveText(/Turkey chili\s*45g\sprotein\s*610 cal/);
    const saved = food(expect.any(Number), TODAY, 'Dinner', 'Turkey chili', 610, 45);
    await expect.poll(() => account.saved('nutrition')).toEqual([...withFoods().nutrition, saved]);
    await undo(page);
    await expect.poll(() => account.saved('nutrition')).toEqual(withFoods().nutrition);
});

test('numbers typed in the boxes win over the line, and macros make the calories', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await type(page, 'Wrap 700 cal');
    await page.locator('#nutrition-calories').fill('650');
    await page.locator('#food-line').fill('Wrap 700 cal 30 protein');
    await expect(page.locator('#nutrition-calories')).toHaveValue('650');
    await page.locator('#nutrition-calories').fill('');
    await page.locator('#food-line').fill('Wrap 30 protein 10 fat');
    await expect(page.locator('#nutrition-calories')).toHaveValue('');
    await page.locator('#nutrition-carbs').fill('50');
    await expect(page.locator('#nutrition-calories')).toHaveValue('410');
    await page.locator('#food-submit').click();
    await expect.poll(() => added(account, withFoods().nutrition)).toEqual([food(expect.any(Number), TODAY, 'Dinner', 'Wrap', 410, 30, 10, 50)]);
});

test('nothing typed is not saved', async ({ open }) => {
    const { account, page } = await openBody(open, demo());
    await page.locator('#food-add-btn').click();
    await page.locator('#food-submit').click();
    await expect(page.locator('#toast')).toContainText('Enter calories');
    await page.locator('#food-line').fill('Mystery stew');
    await page.locator('#food-line').press('Enter');
    await expect(page.locator('#food-page')).toBeVisible();
    await expect(page.locator('#food-results')).toContainText('Not on the list yet');
    expect(await account.saved('nutrition')).toEqual(demo().nutrition);
});

test('a food from before logs again with one tap, with its latest numbers', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await page.locator('#food-add-btn').click();
    // 5:30 pm: dinners, the most eaten first, then old ones without a name.
    await expect(page.locator('#nutrition-meal-picker .selected')).toHaveText('Dinner');
    await expect(page.locator('#food-tabs .selected')).toHaveText('Usual');
    await expect(page.locator('#food-results .food-row-name')).toHaveText(['Salmon and rice', 'Leftover chili', 'Thu, Dec 10']);
    await page.locator('#nutrition-meal-picker [data-meal="Breakfast"]').click();
    await expect(page.locator('#food-results .food-row-name')).toHaveText(['Oats and whey']);
    await page.locator('#nutrition-meal-picker [data-meal="Lunch"]').click();
    await page.locator('#food-line').fill('salm');
    await expect(row(page, 'Salmon and rice')).toHaveCount(1);
    await row(page, 'Salmon and rice').locator('.food-row-add').click();
    await expect.poll(() => added(account, withFoods().nutrition)).toEqual([food(expect.any(Number), TODAY, 'Lunch', 'Salmon and rice', 700, 47, 25, 71)]);
});

test('a common food logs the amount typed', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await type(page, '6 oz chicken');
    await expect(page.locator('#food-results .add-ex-section')).toHaveText('Common foods, for 6 oz');
    await row(page, 'Chicken breast, cooked').locator('.food-row-add').click();
    await expect.poll(() => added(account, withFoods().nutrition)).toEqual([food(expect.any(Number), TODAY, 'Dinner', '6 oz chicken breast, cooked', 281, 53, 6, 0)]);
});

test('a line with several foods is split right, and one food stays one', async ({ open }) => {
    const { page } = await openBody(open, withFoods());
    const wrong = await page.evaluate(cases => cases.map(([text, ...want]) => {
        const mine = ownFoods();
        const parts = splitFoodLine(text, mine);
        const got = foodItemKeys(parts).map((key, i) => makeFoodItem(parts[i], key, mine).log.name);
        return JSON.stringify(got) === JSON.stringify(want) ? null : `${text}: ${JSON.stringify(got)}`;
    }).filter(Boolean), [
        ['2 eggs, 2 slices wheat toast, 1 tbsp butter', '2 eggs, whole', '2 slices whole wheat bread', '1 tbsp butter'],
        ['2 eggs and toast', '2 eggs, whole', '1 slice white bread'],
        ['Two eggs, toast and a banana.', '2 eggs, whole', '1 slice white bread', 'Banana'],
        ['two eggs two slices of wheat toast and a tablespoon of butter', '2 eggs, whole', '2 slices whole wheat bread', '1 tbsp butter'],
        ['6 oz chicken, 1 cup rice, broccoli', '6 oz chicken breast, cooked', '1 cup white rice, cooked', '1 cup broccoli, raw'],
        ['lunch: 6 oz chicken and 1/2 cup rice', '6 oz chicken breast, cooked', '½ cup white rice, cooked'],
        ['2 eggs, protein cookie', '2 eggs, whole', 'Protein cookie'],
        ['protein cookie 200 cal 15 protein, 2 eggs', 'Protein cookie', '2 eggs, whole'],
        ['salmon and rice, 1 banana', 'Salmon and rice', 'Banana'],
        ['2 eggs, glass of water', '2 eggs, whole', 'Glass of water'],
        // One food, or one total for all of it.
        ['2 eggs and toast 320 calories 18 protein'], ['2 eggs, toast 320 calories'], ['Chicken wrap, 710 calories, 50 grams of protein'],
        ['mac and cheese'], ['oats and whey'], ['chicken breast, cooked'], ['turkey and swiss wrap'], ['rice 200g'], ['pizza 3 slices'],
        ['turkey sandwich, 480, 32'], ['pizza 1,100 calories'], ['one and a half cups of milk'], ['2 eggs, '], ['2 eggs'], ['grandma stew, extra helping'], [''],
    ]);
    expect(wrong).toEqual([]);
});

test('several foods on one line are checked, changed and logged together', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    const before = withFoods().nutrition;
    await type(page, '2 eggs, toast, protein cookie, 1 tbsp butter');
    const item = i => page.locator('#food-items .food-item').nth(i);
    await expect(page.locator('#food-items .food-row-name')).toHaveText(['Egg, whole', 'White bread', 'Protein cookie', 'Butter']);
    await expect(page.locator('#food-boxes')).toBeHidden();
    await expect(page.locator('#food-submit')).toHaveText('Log 4');

    // Nothing is saved while one has no numbers.
    await page.locator('#food-line').press('Enter');
    await page.locator('#food-submit').click();
    await expect(page.locator('#toast')).toContainText('Add calories for Protein cookie, or remove it.');
    await item(2).locator('[data-value="calories"]').fill('210');
    await item(2).locator('[data-value="protein"]').fill('16');
    await expect(item(2).locator('.food-row-sub')).toHaveText(/210\scal · 16g\sprotein/);

    // Another bread, and three slices of it.
    await item(1).locator('.food-item-amount').click();
    await item(1).getByRole('button', { name: 'Whole wheat bread' }).last().click();
    await item(1).locator('.food-amount-n').fill('3');
    await expect(item(1).locator('.food-item-amount')).toHaveText('3 slices');
    await expect(item(1).locator('.food-row-sub')).toContainText('242');
    await item(1).locator('[data-unit="g"]').click();
    await expect(item(1).locator('.food-amount-n')).toHaveValue('96');
    await item(1).locator('[data-unit="slice"]').click();

    // Taking one out keeps what was changed on the others.
    await item(3).locator('[data-remove]').click();
    await expect(page.locator('#food-line')).toHaveValue('2 eggs, toast, protein cookie');
    await expect(page.locator('#food-left')).toHaveText('After this: 1805 cal and 129g protein left');
    await page.locator('#food-submit').click();
    await expect(page.locator('#toast')).toContainText('Logged 3 foods');
    const id = expect.any(Number);
    await expect.poll(() => added(account, before)).toEqual([
        food(id, TODAY, 'Dinner', '2 eggs, whole', 143, 13, 10, 1),
        food(id, TODAY, 'Dinner', '3 slices whole wheat bread', 242, 12, 3, 41),
        food(id, TODAY, 'Dinner', 'Protein cookie', 210, 16),
    ]);
    const ids = (await added(account, before)).map(e => e.id);
    expect(new Set(ids).size).toBe(3);
    await undo(page);
    await expect.poll(() => account.saved('nutrition')).toEqual(before);
});

test('your own foods work in a line, by the portion', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await type(page, '2 salmon and rice, banana');
    await expect(page.locator('#food-items .food-item-amount')).toHaveText(['2 portions', '1']);
    await page.locator('#food-items [data-remove]').nth(1).click();
    await expect(page.locator('#food-items .food-item')).toHaveCount(1);
    await page.locator('#food-submit').click();
    await expect.poll(() => added(account, withFoods().nutrition)).toEqual([
        { ...food(expect.any(Number), TODAY, 'Dinner', 'Salmon and rice', 1400, 94, 50, 142), portions: 2 },
    ]);
});

test('changing the amount of a logged food changes its numbers and name', async ({ open }) => {
    const chicken = food(401, TODAY, 'Lunch', '6 oz chicken breast, cooked', 281, 53, 6, 0);
    const changed = { ...food(402, TODAY, 'Lunch', '1 cup white rice, cooked', 300, 4, 0, 45) }; // calories set by hand
    const data = { ...withFoods(), nutrition: [...withFoods().nutrition, chicken, changed] };
    const { account, page } = await openBody(open, data);
    const saved = async id => (await account.saved('nutrition')).find(e => e.id === id);
    await page.locator('#food-day-list button.food-row', { hasText: 'chicken' }).click();
    await page.locator('#food-amount .food-amount-n').fill('8');
    await expect(page.locator('#food-line')).toHaveValue('8 oz chicken breast, cooked');
    await expect(page.locator('#nutrition-calories')).toHaveValue('374');
    await page.locator('#food-amount .food-amount-n').fill('');
    await page.locator('#food-submit').click();
    await expect(page.locator('#toast')).toContainText('Enter an amount.');
    await page.locator('#food-amount .food-amount-n').fill('8');
    await page.locator('#food-submit').click();
    await expect.poll(() => saved(401)).toEqual(food(401, TODAY, 'Lunch', '8 oz chicken breast, cooked', 374, 70, 8, 0));

    await page.locator('#food-day-list button.food-row', { hasText: 'rice' }).click();
    await page.locator('#food-amount .food-amount-n').fill('2');
    await page.locator('#food-submit').click();
    await expect.poll(() => saved(402)).toEqual(food(402, TODAY, 'Lunch', '2 cups white rice, cooked', 600, 9, 1, 89));

    // Someone's own food has no amount to change.
    await page.locator('#food-prev').click();
    await page.locator('#food-day-list button.food-row', { hasText: 'Salmon' }).click();
    await expect(page.locator('#food-amount')).toBeHidden();
});

test('every common food can be read back from the name it is logged with', async ({ open }) => {
    const page = await open(null);
    const wrong = await page.evaluate(() => commonFoods.flatMap(food => [{ n: null, unit: null }, { n: 6, unit: 'oz' }, { n: 2, unit: null }].map(a => {
        const p = commonFoodPortion(food, a);
        const back = loggedCommonFood({ name: commonFoodTitle(p) });
        return back && back.food === food && Math.abs(back.grams - p.grams) < p.grams * 0.02 ? null : commonFoodTitle(p);
    })).filter(Boolean));
    expect(wrong).toEqual([]);
});

test('someone who logs whole days starts on Whole Day', async ({ open }) => {
    const { account, page } = await openBody(open, demo());
    await type(page, '2350 170 75 240');
    await expect(page.locator('#nutrition-meal-picker .selected')).toHaveText('Whole Day');
    await page.locator('#food-submit').click();
    await expect.poll(() => added(account, demo().nutrition)).toEqual([{ id: expect.any(Number), date: TODAY, meal: null, calories: 2350, protein: 170, fat: 75, carbs: 240 }]);
});

test('edit and delete a food', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    const before = withFoods().nutrition;
    await page.locator('#food-prev').click();
    await expect(page.locator('#food-day-label')).toHaveText('Tue, Dec 15');
    await page.locator('#food-day-list button.food-row', { hasText: 'Oats and whey' }).click();
    await page.locator('#food-line').fill('Oats, whey and banana');
    await page.locator('#nutrition-calories').fill('640');
    await page.locator('#nutrition-fat').fill('');
    await page.locator('#nutrition-meal-picker [data-meal="Snack"]').click();
    await page.locator('#food-submit').click();
    const edited = before.map(e => (e.id === 304 ? food(304, '2026-12-15', 'Snack', 'Oats, whey and banana', 640, 40, null, 68) : e));
    const byId = list => [...list].sort((a, b) => a.id - b.id);
    await expect.poll(async () => byId(await account.saved('nutrition'))).toEqual(byId(edited));

    await settled(page);
    await page.locator('#food-day-list button.food-row', { hasText: 'Salmon and rice' }).click();
    await page.locator('#food-delete').click();
    await expect.poll(async () => byId(await account.saved('nutrition'))).toEqual(byId(edited.filter(e => e.id !== 303)));
    await undo(page);
    await expect.poll(async () => byId(await account.saved('nutrition'))).toEqual(byId(edited));
});

test('food and weight go on the day that is showing', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await expect(page.locator('#food-next')).toBeDisabled();
    await page.locator('#food-date').fill('2026-12-08');
    await expect(page.locator('#food-day-label')).toHaveText('Tue, Dec 8');
    await expect(page.locator('#bw-edit')).toContainText('181.2');
    await expect(page.locator('#nutrition-today-bars')).toContainText('2300 / 2400');
    await page.locator('#food-next').click();
    await page.locator('#bw-weight').fill('180.9');
    await page.locator('#bw-submit').click();
    await expect(page.locator('#toast')).toContainText('Logged 180.9 lb');
    await type(page, 'Late snack 200 cal for a snack');
    await expect(page.locator('#food-page-title')).toContainText('Wed, Dec 9');
    await page.locator('#food-submit').click();
    await expect.poll(() => added(account, withFoods().nutrition)).toEqual([food(expect.any(Number), '2026-12-09', 'Snack', 'Late snack', 200, null)]);
    await expect.poll(() => account.saved('bodyweight')).toEqual([...demo().bodyweight, { id: expect.any(Number), date: '2026-12-09', weight: 180.9, comment: null }]);
    // Leaving and coming back starts on today again.
    await tab(page, 'log');
    await tab(page, 'body');
    await expect(page.locator('#food-day-label')).toHaveText('Today');
});

test('changing a weight replaces that day, and Undo brings it back', async ({ open }) => {
    const data = demo();
    data.bodyweight.push({ id: 103, date: TODAY, weight: 180, comment: null }, { id: 104, date: TODAY, weight: 181, comment: null });
    const { account, page } = await openBody(open, data);
    await page.locator('#bw-edit').click();
    await expect(page.locator('#bw-weight')).toHaveValue('181');
    await page.locator('#bw-weight').fill('180.4');
    await page.locator('#bw-submit').click();
    await expect.poll(() => account.saved('bodyweight')).toEqual([...demo().bodyweight, { id: 104, date: TODAY, weight: 180.4, comment: null }]);
    await undo(page);
    await expect.poll(async () => (await account.saved('bodyweight')).sort((a, b) => a.id - b.id)).toEqual(data.bodyweight);
});

const addIngredient = async (page, line, name) => {
    await page.locator('#recipe-add-ingredient').click();
    await page.locator('#ingredient-line').fill(line);
    await page.locator('#ingredient-results .food-row', { hasText: name }).first().click();
};

const newRecipe = async page => { await page.locator('[data-foods="recipes"]').click(); await page.locator('#recipe-new').click(); };
const editRecipe = async page => { await page.locator('[data-foods="recipes"]').click(); await page.locator('#food-results [data-open]').click(); await page.locator('[data-edit]').click(); };

test('make a recipe, eat a portion, change it later', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    const before = withFoods().nutrition;
    await page.locator('#food-add-btn').click();
    await newRecipe(page);
    await page.locator('#recipe-save').click();
    await expect(page.locator('#toast')).toContainText('Give the recipe a name');
    await page.locator('#recipe-name').fill('chicken, rice and potatoes');
    await addIngredient(page, '2 lb chicken', 'Chicken breast, cooked');
    await addIngredient(page, '900 g rice', 'White rice, cooked');
    await addIngredient(page, 'magic sauce 240 cal 10 protein', 'Magic sauce');
    await page.locator('#recipe-portions').fill('6');
    await page.locator('#recipe-plus').click();
    await page.locator('#recipe-minus').click();
    await expect(page.locator('#recipe-one')).toHaveText(/1 portion\s*53g\sprotein · 6g\sfat · 42g\scarbs\s*484 cal/);
    await page.locator('#recipe-save').click();
    const recipe = {
        id: expect.any(Number), name: 'Chicken, rice and potatoes', portions: 6, ingredients: [
            { name: 'Chicken breast, cooked', amount: '2 lb', calories: 1496.9, protein: 281.2, fat: 32.7, carbs: 0 },
            { name: 'White rice, cooked', amount: '900 g', calories: 1170, protein: 24.3, fat: 2.7, carbs: 253.8 },
            { name: 'Magic sauce', amount: '', calories: 240, protein: 10, fat: null, carbs: null },
        ],
    };
    await expect.poll(() => account.saved('recipes')).toEqual([recipe]);

    // It opens in the list; one tap is one portion.
    await expect(page.locator('#food-results .food-row').first()).toContainText('Chicken, rice and potatoes');
    await page.locator('#food-results [data-log-open]').click();
    const [{ id }] = await account.saved('recipes');
    const eaten = { ...food(expect.any(Number), TODAY, 'Dinner', 'Chicken, rice and potatoes', 484, 53, 6, 42), portions: 1, recipeId: id };
    await expect.poll(() => added(account, before)).toEqual([eaten]);

    // Ate more: 1½, then 3 portions.
    await settled(page);
    await page.locator('#food-day-list button.food-row').click();
    await page.locator('[data-portions="1.5"]').click();
    await expect(page.locator('#nutrition-calories')).toHaveValue('726');
    await page.locator('[data-portions="1"]').click();
    await expect(page.locator('#nutrition-calories')).toHaveValue('484');
    await page.locator('[data-portions="other"]').click();
    await page.locator('#food-portions-other').fill('3');
    await page.locator('#food-submit').click();
    await expect.poll(() => added(account, before)).toEqual([{ ...eaten, calories: 1452, protein: 159, fat: 18, carbs: 126, portions: 3 }]);
    await expect(page.locator('#food-day-list')).toContainText('3 portions');

    // Changing the recipe leaves the day alone.
    await settled(page);
    await page.locator('#food-add-btn').click();
    await editRecipe(page);
    await page.locator('#recipe-ingredients .food-row', { hasText: 'Magic sauce' }).click();
    await expect(page.locator('#ingredient-line')).toHaveValue('Magic sauce 240 cal 10 protein');
    await page.locator('#ingredient-remove').click();
    await page.locator('#recipe-ingredients .food-row', { hasText: 'White rice' }).click();
    await expect(page.locator('#ingredient-line')).toHaveValue('900 g White rice, cooked');
    await page.locator('#ingredient-line').fill('450 g white rice');
    await page.locator('#ingredient-results .food-row').first().click();
    await page.locator('#recipe-save').click();
    await expect.poll(async () => (await account.saved('recipes'))[0].ingredients.map(x => `${x.amount} ${x.name}`)).toEqual(['2 lb Chicken breast, cooked', '450 g White rice, cooked']);
    expect((await added(account, before))[0].calories).toBe(1452);

    // So does deleting it.
    await page.locator('#food-results [data-edit]').click(); // still open
    await page.locator('#recipe-delete').click();
    await expect.poll(() => account.saved('recipes')).toEqual([]);
    await undo(page);
    await expect.poll(async () => (await account.saved('recipes')).length).toBe(1);
    expect((await added(account, before))[0].calories).toBe(1452);
});

test('save a food, star it, and log some of it', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    const before = withFoods().nutrition;
    await page.locator('#food-add-btn').click();
    await page.locator('[data-foods="foods"]').click();
    await expect(page.locator('#food-results')).toContainText('Foods you save go here');
    await page.locator('#own-food-new').click();
    await page.locator('#own-food-page .add-ex-done').click();
    await expect(page.locator('#toast')).toContainText('Give the food a name');
    await page.locator('#own-food-name').fill('protein bar');
    await page.locator('#own-food-serving').fill('1 bar');
    for (const [k, v] of [['protein', 20], ['fat', 7], ['carbs', 23]]) await page.locator(`#own-food-${k}`).fill(String(v));
    await page.locator('#own-food-page .add-ex-done').click();
    const bar = { id: expect.any(Number), name: 'Protein bar', serving: '1 bar', calories: 235, protein: 20, fat: 7, carbs: 23 };
    await expect.poll(() => account.saved('foods')).toEqual([bar]);

    // The same name twice isn't saved, and nothing is lost by saying so.
    await page.locator('#own-food-new').click();
    await page.locator('#own-food-name').fill('Protein Bar');
    await page.locator('#own-food-calories').fill('1');
    await page.locator('#own-food-page .add-ex-done').click();
    await expect(page.locator('#toast')).toContainText('already have a food');
    await page.locator('#own-food-cancel').click();
    await confirmDialog(page);

    await row(page, 'Protein bar').locator('[data-star]').click();
    await expect.poll(() => account.saved('foods')).toEqual([{ ...bar, favorite: true }]);
    await page.locator('[data-foods="favorites"]').click();
    await expect(page.locator('#food-results .food-row-name')).toHaveText(['Protein bar']);
    await expect(page.locator('#food-results .food-row-sub')).toContainText('1 bar · 235');
    await page.locator('#food-results [data-open]').click();
    await page.locator('[data-count="1.5"]').click();
    await expect(page.locator('#food-results .food-row-sub')).toContainText('1½ bars · 353');
    await page.locator('[data-count="other"]').click();
    await page.locator('#food-results input').fill('');
    await page.locator('[data-log-open]').click();
    await expect(page.locator('#toast')).toContainText('Enter how much');
    await page.locator('#food-results input').fill('2');
    await page.locator('[data-log-open]').click();
    await expect.poll(() => added(account, before)).toEqual([{ ...food(expect.any(Number), TODAY, 'Dinner', 'Protein bar', 470, 40, 14, 46), portions: 2, amount: '2 bars' }]);
    await expect(page.locator('#food-day-list')).toContainText('2 bars');

    // Deleting it leaves the day alone, and can be undone.
    await settled(page);
    await page.locator('#food-add-btn').click();
    await page.locator('[data-foods="foods"]').click();
    await page.locator('#food-results [data-open]').click();
    await page.locator('[data-edit]').click();
    await page.locator('#own-food-delete').click();
    await expect.poll(() => account.saved('foods')).toEqual([]);
    expect(await added(account, before)).toHaveLength(1);
    await undo(page);
    await expect.poll(() => account.saved('foods')).toEqual([{ ...bar, favorite: true }]);
});

test('a star keeps a logged food, a common food or a recipe, and comes off again', async ({ open }) => {
    const recipe = { id: 401, name: 'Chili', portions: 4, ingredients: [{ name: 'Beans', amount: '1 can', calories: 400, protein: 20, fat: 4, carbs: 60 }] };
    const { account, page } = await openBody(open, { ...withFoods(), recipes: [recipe] });
    await page.locator('#food-add-btn').click();
    const star = text => row(page, text).locator('[data-star]').click();
    await star('Salmon and rice');
    const salmon = { id: expect.any(Number), name: 'Salmon and rice', calories: 700, protein: 47, fat: 25, carbs: 71, favorite: true };
    await expect.poll(() => account.saved('foods')).toEqual([salmon]);
    await star('Salmon and rice'); // a slip leaves nothing behind
    await expect.poll(() => account.saved('foods')).toEqual([]);
    await star('Salmon and rice');
    await page.locator('#food-line').fill('6 oz chicken');
    await star('Chicken breast, cooked');
    await expect(row(page, 'Chicken breast, cooked')).toHaveCount(1);
    await page.locator('#food-line').fill('');
    await page.locator('[data-foods="recipes"]').click();
    await star('Chili');
    await expect.poll(() => account.saved('recipes')).toEqual([{ ...recipe, favorite: true }]);
    await page.locator('[data-foods="favorites"]').click();
    await expect(page.locator('#food-results .food-row-name')).toHaveText(['Salmon and rice', '6 oz chicken breast, cooked', 'Chili']);

    // Logged as the common food it is, so its amount can still be changed.
    await row(page, 'chicken breast').locator('.food-row-add').click();
    await settled(page);
    await page.locator('#food-day-list button.food-row').click();
    await expect(page.locator('#food-amount input')).toHaveValue('6');
    await expect(page.locator('#food-star')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#food-star').click();
    await expect(page.locator('#food-star')).toHaveAttribute('aria-pressed', 'false');
});

test('a common food can be measured before it is logged', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await type(page, 'chicken');
    await row(page, 'Chicken breast, cooked').locator('[data-open]').click();
    await page.locator('#food-results .food-amount-n').fill('8');
    await expect(page.locator('.food-item.open .food-row-sub')).toContainText('8 oz · 374');
    await page.locator('[data-unit="g"]').click();
    await expect(page.locator('#food-results .food-amount-n')).toHaveValue('227');
    await page.locator('[data-log-open]').click();
    await expect.poll(async () => (await added(account, withFoods().nutrition)).map(e => e.name)).toEqual(['227 g chicken breast, cooked']);
});

test('several ingredients go in at once, checked and changed first', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await page.locator('#food-add-btn').click();
    await newRecipe(page);
    await page.locator('#recipe-add-ingredient').click();
    await page.locator('#ingredient-line').fill('2 lb chicken, 5 cups rice, 1 can black beans, 1 jar salsa, magic sauce, fizzbo');
    const item = text => page.locator('#ingredient-items .food-item', { hasText: text });
    // Meat is weighed raw for a recipe; a can is the canned one; a jar could be any size.
    await expect(item('Chicken')).toContainText('Chicken breast, raw');
    await expect(item('Black beans')).toContainText('Black beans, canned');
    await expect(item('Salsa')).toContainText('Add an amount');
    await item('Chicken').locator('.food-item-amount').click();
    await page.locator('.food-item-choices', { hasText: 'Chicken' }).getByText('Chicken breast, cooked', { exact: true }).click();
    await expect(page.locator('#ingredient-add-all')).toHaveText('Add 3 Ingredients');
    await page.locator('#ingredient-add-all').click();
    // What it can't work out stays, one row each.
    await expect(page.locator('#ingredient-items .food-row-name')).toHaveText(['Salsa', 'Magic sauce', 'Fizzbo']);
    await item('Salsa').locator('.food-amount-n').fill('8');
    for (const name of ['Magic sauce', 'Fizzbo']) {
        await item(name).locator('[data-open]').first().click();
        await item(name).locator('[data-value="calories"]').fill('240');
    }
    await page.locator('#ingredient-add-all').click();
    await expect(page.locator('#recipe-ingredients .food-row-name')).toHaveText(['Chicken breast, cooked', 'White rice, cooked', 'Black beans, canned', 'Salsa', 'Magic sauce', 'Fizzbo']);
    await expect(page.locator('#recipe-ingredients .food-row-amount b')).toHaveText(['2 lb', '5 cups', '1 can', '8 tbsp', '', '']);

    // How many portions isn't guessed.
    await page.locator('#recipe-name').fill('Meal prep');
    await page.locator('#recipe-save').click();
    await expect(page.locator('#toast')).toContainText('Enter how many portions');
    expect(await account.saved('recipes')).toBeUndefined();
    // Changing an ingredient offers its other kinds.
    await page.locator('#recipe-ingredients .food-row').first().click();
    await expect(page.locator('#ingredient-results')).toContainText('Chicken breast, raw');
});

test('names with numbers in them, weights and containers are read right', async ({ open }) => {
    const { page } = await openBody(open, {
        ...withFoods(),
        nutrition: [...withFoods().nutrition, food(320, '2026-12-14', 'Breakfast', 'Coffee with milk', 45, 2), { ...food(321, '2026-12-14', 'Lunch', '3 tacos', 900, 45), portions: 1.5 }],
        foods: [
            { id: 501, name: '7 layer dip', calories: 200, protein: 5, fat: 10, carbs: 20 },
            { id: 502, name: '2 eggs, hard-boiled', calories: 155, protein: 13, fat: 11, carbs: 1, favorite: true },
            { id: 503, name: 'Greek yogurt cup', serving: '170 g', calories: 120, protein: 17, fat: 0, carbs: 8 },
            { id: 504, name: 'Whey shake', serving: '1 scoop', calories: 160, protein: 30, fat: 3, carbs: 5 },
        ],
    });
    const one = (text, name) => page.evaluate(([text, name]) => {
        const r = typedFoodSections(text).flatMap(s => s.rows).find(x => x.name === name);
        return [r.log.calories, r.log.portions ?? null];
    }, [text, name]);
    expect(await one('7 layer dip', '7 layer dip')).toEqual([200, 1]);
    expect(await one('3 eggs', '2 eggs, hard-boiled')).toEqual([155, null]);
    expect(await one('85 g greek yogurt cup', 'Greek yogurt cup')).toEqual([60, 0.5]);
    expect(await one('3 scoops whey shake', 'Whey shake')).toEqual([480, 3]);
    const several = text => page.evaluate(text => {
        const mine = ownFoods(), parts = splitFoodLine(text, mine);
        return foodItemKeys(parts).map((key, i) => makeFoodItem(parts[i], key, mine)).map(x => `${x.log.name} ${x.log.calories}`);
    }, text);
    for (const [text, want] of [
        ['3 tacos, 340 g greek yogurt cup', ['3 tacos 600', 'Greek yogurt cup 240']],
        ['3 scoops whey shake, 7 layer dip', ['Whey shake 480', '7 layer dip 200']],
        ['coffee with milk and banana', ['Coffee with milk 45', 'Banana 105']],
        ['1 can black beans, 1 jar salsa', ['Black beans, canned', 'Salsa']],
        ['half and half', []], ['greek yogurt, plain, nonfat', []], ['rice, white, cooked', []], ['chicken breast, no skin', []],
        ['coffee with half and half', ['Coffee, black', 'Half and half']],
        ['chicken breast, no skin, water', ['Chicken breast', 'Water 0']],
        ['one hundred grams chicken, two eggs', ['100 g chicken breast', '2 eggs']],
        ['ham and cheese', ['Ham', 'cheddar cheese']],
    ]) {
        const got = await several(text);
        expect(got.length, `${text}: ${got}`).toBe(want.length);
        want.forEach((w, i) => expect(got[i].toLowerCase(), text).toContain(w.toLowerCase()));
    }
    expect((await several('1 can black beans, 1 jar salsa'))[1]).toContain('null');

    // Taking one off the list leaves the others as they were.
    await page.locator('#food-add-btn').click();
    await page.locator('#food-line').fill('eggs 140 cal, toast, banana 100 cal');
    await page.locator('#food-items [data-remove]').first().click();
    await expect(page.locator('#food-items .food-row-name')).toHaveCount(2);
    // A pinch in another measure is still a pinch.
    await page.locator('#food-line').fill('1 g butter, 2 eggs');
    await page.locator('#food-items [data-open]').first().click();
    await page.locator('#food-items [data-unit="tbsp"]').click();
    await expect(page.locator('#food-items .food-row-sub').first()).toContainText('7 cal');

    // Grams for a saved food, when its serving says what it weighs.
    await page.locator('#food-line').fill('');
    await page.locator('[data-foods="foods"]').click();
    await row(page, 'Greek yogurt cup').locator('[data-open]').click();
    await page.locator('#food-results [data-unit="g"]').click();
    await expect(page.locator('#food-results .food-amount-n')).toHaveValue('170');
    await page.locator('#food-results .food-amount-n').fill('85');
    await expect(page.locator('.food-item.open .food-row-sub')).toContainText('85 g · 60');
});

test('the star and Save to My Foods go by the amount picked in the row', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await type(page, 'chicken');
    const chicken = page.locator('#food-results .food-item', { hasText: 'Chicken breast, cooked' });
    await chicken.locator('[data-open]').click();
    await chicken.locator('.food-amount-n').fill('8');
    await chicken.locator('[data-star]').click();
    await expect.poll(async () => ((await account.saved('foods')) || []).map(f => [f.name, f.calories])).toEqual([['8 oz chicken breast, cooked', 374]]);
    const opened = page.locator('#food-results .food-item.open');
    await opened.locator('.food-amount-n').fill('6');
    await expect(opened.locator('[data-star]')).toHaveAttribute('aria-pressed', 'false');
    await opened.locator('[data-edit]').click();
    await expect(page.locator('#own-food-name')).toHaveValue('Chicken breast, cooked');
    await expect(page.locator('#own-food-serving')).toHaveValue('6 oz');
    await expect(page.locator('#own-food-calories')).toHaveValue('281');
});

test('the same food saved on two phones is one food', async ({ open }) => {
    const bar = (id, calories) => ({ id, name: 'Protein bar', calories, protein: 20, fat: 7, carbs: 23 });
    const { account, page } = await openBody(open, { ...withFoods(), foods: [bar(502, 210), bar(501, 200)] });
    await page.locator('#food-add-btn').click();
    await page.locator('[data-foods="foods"]').click();
    await expect(page.locator('#food-results .food-row')).toHaveCount(1);
    await page.locator('#food-results [data-star]').click();
    await expect.poll(() => account.saved('foods')).toEqual([{ ...bar(502, 210), favorite: true }]);
});

test('leaving a recipe with changes asks first', async ({ open }) => {
    const { account, page } = await openBody(open, demo());
    await page.locator('#food-add-btn').click();
    await newRecipe(page);
    await page.locator('#recipe-cancel').click(); // nothing in it yet
    await expect(page.locator('#food-page')).toBeVisible();
    await newRecipe(page);
    await addIngredient(page, '2 eggs', '2 eggs, whole');
    await page.locator('#recipe-cancel').click();
    await expect(page.locator('.ios-dialog')).toContainText('Leave without saving?');
    await page.locator('.ios-dialog-cancel').click();
    await expect(page.locator('#recipe-page')).toBeVisible();
    await page.locator('#recipe-cancel').click();
    await confirmDialog(page);
    await expect(page.locator('#food-page')).toBeVisible();
    expect(await account.saved('recipes')).toBeUndefined();
});

test('a sync while typing leaves what was typed', async ({ open }) => {
    const account = await makeAccount(withFoods());
    const [page, other] = await Promise.all([open(account), open(account)]);
    await tab(page, 'body');
    await type(page, 'Half a burrito 450');
    await other.evaluate(() => saveNutrition([...getNutrition(), { id: 900, date: '2026-12-16', meal: 'Lunch', name: 'Soup', calories: 300, protein: null, fat: null, carbs: null }]));
    await expect.poll(() => page.evaluate(() => getNutrition().some(e => e.id === 900))).toBe(true);
    await expect(page.locator('#food-line')).toHaveValue('Half a burrito 450');
    await expect(page.locator('#food-left')).toContainText('1650 cal');
    await page.locator('#food-submit').click();
    await expect(page.locator('#food-day-list .food-row-name')).toHaveText(['Soup', 'Half a burrito']);
});

test('an account from before recipes opens with no signal after the update', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account, { serviceWorkers: 'allow' });
    await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
        while (!navigator.serviceWorker.controller) await new Promise(r => setTimeout(r, 50));
        // As a phone that has never asked the server for this list.
        const missing = JSON.parse(localStorage.getItem(missingDocsKey())).filter(k => k !== 'recipes' && k !== 'foods');
        localStorage.setItem(missingDocsKey(), JSON.stringify(missing));
    });
    await page.context().setOffline(true);
    await page.reload();
    await ready(page);
    expect(await page.evaluate(() => [getRecipes(), getFoods()])).toEqual([[], []]);
});

test('the food you named comes first, and ".5 cup" is half a cup', async ({ open }) => {
    const page = await open(null);
    const first = text => page.evaluate(text => {
        const amount = parseAmount(parseFood(text).name);
        return commonFoodResult(searchCommonFoods(amount.food, 1)[0], amount).log.name;
    }, text);
    for (const [text, want] of [
        ['.5 cup cottage cheese', /^½ cup cottage cheese/], ['.25 lb chicken', /^¼ lb chicken breast/],
        ['1 oz almonds', /^1 oz almonds/], ['raisins', /^Raisins|raisins$/], ['2 tbsp flour', /flour$|flour,/],
        ['cup of coffee', /^1 cup coffee/], ['tablespoon of olive oil', /^1 tbsp olive oil/], ['can of coke', /^1 can cola/i],
    ]) expect(await first(text), text).toMatch(want);
});

test('the charts leave out days with no calories and don\'t call a long gap this week', async ({ open }) => {
    const data = demo();
    data.nutrition.push({ id: 202, date: '2026-12-10', meal: 'Snack', name: 'Shake', calories: null, protein: 40, fat: null, carbs: null });
    data.bodyweight = [['2026-08-01', 200], ['2026-08-03', 199], ['2026-12-14', 185], ['2026-12-15', 185.4]].map(([date, weight], i) => ({ id: 300 + i, date, weight, comment: null }));
    const { page } = await openBody(open, data);
    expect(await page.evaluate(() => computeNutritionTrendPoints('calories').map(p => [p.date, p.value]))).toEqual([['2026-12-08', 2300]]);
    await page.locator('#body-view-toggle [data-view="history"]').click();
    await expect(page.locator('#bodyweight-chart .chart-change')).toContainText('since Aug 1');
    await expect(page.locator('#bodyweight-chart .chart-change')).not.toContainText('this week');
});

test('the weight trend line is smooth when weigh-ins bounce up and down', async ({ open }) => {
    const data = demo();
    // Every 3 days, a pound up then a pound down, on the way from 180 to 176.
    const day = i => new Date(Date.UTC(2026, 10, 1 + i * 3)).toISOString().slice(0, 10);
    data.bodyweight = Array.from({ length: 15 }, (_, i) => ({ id: 300 + i, date: day(i), weight: Math.round((180 - i * 0.3 + (i % 2 ? 1 : -1)) * 10) / 10, comment: null }));
    const { page } = await openBody(open, data);
    await page.locator('#body-view-toggle [data-view="history"]').click();
    await expect(page.locator('#bodyweight-chart .trend-point')).toHaveCount(15);
    const line = await page.evaluate(() => addTrendValues(computeBodyweightTrendPoints(), null, BODY_TREND_SPREAD).map(p => p.trend));
    line.slice(1).forEach((v, i) => expect(v, `day ${i + 1}`).toBeLessThan(line[i] + 0.1));
    // The number above it is still the average of the last 7 days: 175.4, 177.1 and 174.8.
    await expect(page.locator('#bodyweight-chart .chart-headline-value')).toHaveText('175.8lb');
});

test('the Weight and Nutrition charts line up on the same dates', async ({ open }) => {
    const data = demo();
    data.bodyweight = [['2026-08-01', 200], ['2026-10-10', 190], ['2026-12-08', 185]].map(([date, weight], i) => ({ id: 300 + i, date, weight, comment: null }));
    data.nutrition = [['2026-10-10', 2100], ['2026-12-14', 2300]].map(([date, cal], i) => food(200 + i, date, 'Lunch', 'Wrap', cal, 40, 20, 80));
    const { page } = await openBody(open, data);
    await page.locator('#body-view-toggle [data-view="history"]').click();
    const chart = id => page.locator(`#${id}-chart`);
    const x = (id, date) => chart(id).locator(`.trend-point[data-date="${date}"]`).getAttribute('cx');
    const labels = id => chart(id).locator('svg text:not(.trend-goal-name)').evaluateAll(all => all.filter(t => /[A-Z]/.test(t.textContent)).map(t => [t.textContent, t.getAttribute('x')]));
    expect(await x('bodyweight', '2026-10-10')).toBe(await x('nutrition', '2026-10-10'));
    expect(await labels('bodyweight')).toEqual(await labels('nutrition'));

    // Tapping a day in one marks it in the other, with that day's number.
    await chart('bodyweight').locator('.trend-point[data-date="2026-10-10"]').click();
    await expect(chart('nutrition').locator('.trend-guide')).toHaveClass(/visible/);
    await expect(chart('nutrition').locator('.tap-rep-label')).toHaveText('2100');
    await chart('nutrition').locator('.trend-point[data-date="2026-12-14"]').click();
    await expect(chart('bodyweight').locator('.trend-point-delete')).toBeHidden();
    await expect(chart('bodyweight').locator('.tap-rep-label')).toHaveCount(0);

    // One time range for both.
    await page.locator('#nutrition-range').click();
    await page.locator('#nutrition-range').click();
    await expect(page.locator('#bodyweight-range')).toHaveText('3M');
    await expect(chart('bodyweight').locator('.trend-point')).toHaveCount(2);
    expect(await x('bodyweight', '2026-10-10')).toBe(await x('nutrition', '2026-10-10'));
    expect(await labels('bodyweight')).toEqual(await labels('nutrition'));
});

// Breakfasts to copy: yesterday, the same two days before (not offered twice),
// one food only (never offered), and another one.
const breakfasts = () => ({
    ...demo(),
    nutrition: [...demo().nutrition,
        food(501, '2026-12-15', 'Breakfast', '2 eggs, whole', 143, 13, 10, 1),
        { ...food(502, '2026-12-15', 'Breakfast', 'Protein bar', 420, 40, 14, 46), portions: 2, amount: '2 bars' },
        food(503, '2026-12-15', 'Breakfast', 'Banana', 105, 1, null, 27),
        food(504, '2026-12-14', 'Breakfast', 'Banana', 105, 1, null, 27),
        food(505, '2026-12-13', 'Breakfast', 'Burrito', 610, 31, 28, 56),
        food(506, '2026-12-13', 'Breakfast', 'Orange juice', 112, 2, 0, 26),
        food(507, '2026-12-12', 'Breakfast', 'Orange juice', 112, 2, 0, 26),
        food(508, '2026-12-12', 'Breakfast', 'Burrito', 610, 31, 28, 56)],
});
const copyRow = page => page.locator('#food-results .food-copy');
const plain = ({ id, date, ...rest }) => rest;

test('yesterday\'s breakfast logs again with one tap, and Undo takes it all back', async ({ open }) => {
    const data = breakfasts();
    const { account, page } = await openBody(open, data);
    await page.locator('#food-add-btn').click();
    await page.locator('[data-meal="Breakfast"]').click();
    await expect(copyRow(page)).toContainText('Yesterday\'s breakfast');
    await expect(copyRow(page)).toContainText('2 eggs, Protein bar, Banana');
    await expect(copyRow(page)).toContainText(/668\scal · 54g\sprotein · 24g\sfat · 74g\scarbs/);
    await copyRow(page).locator('[data-log]').click();
    // Exactly what was logged: portions aren't applied again.
    await expect.poll(async () => (await added(account, data.nutrition)).map(plain)).toEqual(data.nutrition.filter(e => e.date === '2026-12-15' && e.meal === 'Breakfast').map(plain));
    const now = await added(account, data.nutrition);
    expect(now.every(e => e.date === TODAY)).toBe(true);
    expect(new Set(now.map(e => e.id)).size).toBe(3);

    // It's all here now, so nothing is offered.
    await page.locator('#food-add-btn').click();
    await page.locator('[data-meal="Breakfast"]').click();
    await expect(row(page, 'Banana')).toHaveCount(1);
    await expect(copyRow(page)).toHaveCount(0);
    await page.locator('#food-cancel').click();
    await undo(page);
    await expect.poll(() => account.saved('nutrition')).toEqual(data.nutrition);
});

test('a copied meal can leave a food out, or come from another day', async ({ open }) => {
    const data = breakfasts();
    const { account, page } = await openBody(open, data);
    await page.locator('#food-add-btn').click();
    await page.locator('[data-meal="Breakfast"]').click();
    await copyRow(page).locator('[data-open]').click();
    await expect(copyRow(page).locator('[data-copy-day]')).toHaveText(['Yesterday', 'Sun, Dec 13']);
    const foods = copyRow(page).locator('[data-copy-food]');
    for (const i of [0, 1, 2]) await foods.nth(i).click();
    await copyRow(page).locator('[data-log-open]').click();
    await expect(page.locator('#toast')).toContainText('Pick at least one food');
    await foods.nth(0).click();
    await foods.nth(1).click();
    await expect(copyRow(page).locator('[data-log-open]')).toHaveText('Log 2');
    await copyRow(page).locator('[data-log-open]').click();
    await expect.poll(async () => (await added(account, data.nutrition)).map(e => e.name)).toEqual(['2 eggs, whole', 'Protein bar']);

    // One left of yesterday's is on the list anyway. With some breakfast logged,
    // another day's is opened first, not logged with one tap.
    await page.locator('#food-add-btn').click();
    await page.locator('[data-meal="Snack"]').click();
    await expect(copyRow(page)).toHaveCount(0);
    await page.locator('[data-meal="Breakfast"]').click();
    await expect(copyRow(page)).toContainText('Breakfast from Sun, Dec 13');
    await expect(copyRow(page).locator('[data-log]')).toHaveCount(0);
    await copyRow(page).locator('[data-open]').click();
    await copyRow(page).locator('[data-log-open]').click();
    await expect.poll(async () => (await added(account, data.nutrition)).map(e => e.name)).toEqual(['2 eggs, whole', 'Protein bar', 'Burrito', 'Orange juice']);
});

test('a copied meal saved as a recipe keeps its numbers', async ({ open }) => {
    const data = breakfasts();
    const { account, page } = await openBody(open, data);
    await page.locator('#food-add-btn').click();
    await page.locator('[data-meal="Breakfast"]').click();
    await copyRow(page).locator('[data-open]').click();
    await page.locator('[data-copy-save]').click();
    await page.locator('#recipe-name').fill('Usual breakfast');
    await page.locator('#recipe-save').click();
    await expect.poll(() => account.saved('recipes')).toEqual([{ id: expect.any(Number), name: 'Usual breakfast', portions: 1, ingredients: [
        { name: 'Egg, whole', amount: '2', calories: 143, protein: 13, fat: 10, carbs: 1 },
        { name: 'Protein bar', amount: '2 bars', calories: 420, protein: 40, fat: 14, carbs: 46 },
        { name: 'Banana', amount: '1', calories: 105, protein: 1, fat: null, carbs: 27 }] }]);
    await page.locator('#food-results [data-log-open]').click();
    await expect.poll(async () => (await added(account, data.nutrition)).map(e => [e.name, e.calories, e.protein, e.portions])).toEqual([['Usual breakfast', 668, 54, 1]]);
});

test('weights are read right', async ({ open }) => {
    const page = await open(null);
    const read = await page.evaluate(() => ['1850 g', '1850', '1,850 g', '4 lb', '4 lb 8 oz', '4 pounds 8 ounces', '2.5kg', '4½ lb', '', 'heavy', '3 cups', '4 lb of chili', '0', '4', '1,850g', '4lb3oz', '4.5 lb'].map(t => { const g = readWeight(t); return g && Math.round(g); }));
    expect(read).toEqual([1850, 1850, 1850, 1814, 2041, 2041, 2500, 2041, null, null, null, null, null, null, 1850, 1899, 2041]);
    const servings = await page.evaluate(() => ['170 g', '1/4 lb', '.25 lb', '1 1/2 oz', '1 lb 4 oz', '1 scoop (43 g)', '1 bar', '12 fl oz', '43', undefined].map(t => { const g = servingGrams(t); return g && Math.round(g); }));
    expect(servings).toEqual([170, 113, 113, 43, 567, 43, null, null, null, null]);
});

test('a recipe weighed after cooking is logged in grams, and remembers how much', async ({ open }) => {
    const recipe = { id: 401, name: 'Chili', portions: 4, ingredients: [{ name: 'Beans', amount: '4 can', calories: 2000, protein: 120, fat: 40, carbs: 300 }] };
    const data = { ...withFoods(), recipes: [recipe] };
    const { account, page } = await openBody(open, data);
    await page.locator('#food-add-btn').click();
    await editRecipe(page);
    await page.locator('#recipe-weight').fill('a lot');
    await page.locator('#recipe-save').click();
    await expect(page.locator('#toast')).toContainText('Enter a weight');
    await page.locator('#recipe-weight').fill('2000 g');
    await expect(page.locator('#recipe-one')).toContainText('1 portion, 500 g');
    await page.locator('#recipe-save').click();
    await expect.poll(() => account.saved('recipes')).toEqual([{ ...recipe, cookedWeight: '2000 g' }]);
    await page.locator('#food-results [data-unit="g"]').click();
    await expect(page.locator('#food-results input')).toHaveValue('500');
    await page.locator('#food-results input').fill('250');
    await expect(page.locator('#food-results .food-row-sub')).toContainText(/250 g · 250\scal/);
    await page.locator('[data-log-open]').click();
    const eaten = { ...food(expect.any(Number), TODAY, 'Dinner', 'Chili', 250, 15, 5, 38), portions: 0.5, amount: '250 g', recipeId: 401 };
    await expect.poll(() => added(account, data.nutrition)).toEqual([eaten]);
    await expect(page.locator('#food-day-list')).toContainText('250 g');

    // Weighed again: 400 g, in ounces and back.
    await settled(page);
    await page.locator('#food-day-list button.food-row').click();
    await expect(page.locator('#food-portions')).toBeHidden();
    await page.locator('#food-amount input').fill('400');
    await expect(page.locator('#nutrition-calories')).toHaveValue('400');
    await page.locator('#food-amount [data-unit="oz"]').click();
    await expect(page.locator('#food-amount input')).toHaveValue('14.11');
    await page.locator('#food-amount [data-unit="g"]').click();
    await expect(page.locator('#food-amount input')).toHaveValue('400');
    await page.locator('#food-submit').click();
    await expect.poll(() => added(account, data.nutrition)).toEqual([{ ...eaten, calories: 400, protein: 24, fat: 8, carbs: 61, portions: 0.8, amount: '400 g' }]);

    // The same amount is offered next time, here and in a line.
    await settled(page);
    await page.locator('#food-add-btn').click();
    await expect(row(page, 'Chili').locator('.food-row-sub').first()).toContainText(/400 g · 400\scal/);
    await page.locator('#food-line').fill('chili, banana');
    await expect(page.locator('#food-items .food-item-amount').first()).toHaveText('400 g');
    await page.locator('#food-line').fill('300 g chili');
    await expect(row(page, 'Chili').locator('.food-row-sub').first()).toContainText(/300 g · 300\scal/);
});

test('changing "2 bars" says how many bars it is now', async ({ open }) => {
    const data = { ...breakfasts(), foods: [{ id: 601, name: 'Protein bar', serving: '1 bar', calories: 210, protein: 20, fat: 7, carbs: 23 }] };
    const { account, page } = await openBody(open, data);
    await page.locator('#food-prev').click();
    await page.locator('#food-day-list button.food-row', { hasText: 'Protein bar' }).click();
    await page.locator('[data-portions="1.5"]').click();
    await page.locator('#food-submit').click();
    await expect.poll(async () => (await account.saved('nutrition')).find(e => e.id === 502)).toEqual({ ...data.nutrition.find(e => e.id === 502), calories: 315, protein: 30, fat: 11, carbs: 35, portions: 1.5, amount: '1½ bars' });
});

test('typing brings the line to the top, above the keyboard', async ({ open }) => {
    const { page } = await openBody(open, withFoods());
    await page.locator('#food-add-btn').click();
    await page.locator('#food-line').click();
    await page.locator('#food-line').fill('salmon');
    expect((await page.locator('#food-line').boundingBox()).y).toBeLessThan(20);
    expect((await page.locator('#food-results .food-row').first().boundingBox()).y).toBeLessThan(260);
});

test('part of a breakfast logged in another amount isn\'t offered again', async ({ open }) => {
    const data = breakfasts();
    data.nutrition.push(food(509, TODAY, 'Breakfast', '3 eggs, scrambled', 274, 19, 20, 2));
    const { page } = await openBody(open, data);
    await page.locator('#food-add-btn').click();
    await page.locator('[data-meal="Breakfast"]').click();
    await expect(copyRow(page)).toContainText('Rest of yesterday\'s breakfast');
    await expect(copyRow(page).locator('.food-copy-names')).toHaveText('Protein bar, Banana');
});

test('the amount said wins over the amount logged last time', async ({ open }) => {
    const chili = { id: 401, name: 'Turkey chili', portions: 4, cookedWeight: '2000 g', ingredients: [{ name: 'All', amount: '', calories: 2000, protein: 120, fat: 40, carbs: 300 }] };
    const data = { ...breakfasts(), recipes: [chili], foods: [
        { id: 601, name: 'Protein bar', serving: '1 bar', calories: 210, protein: 20, fat: 7, carbs: 23 },
        { id: 602, name: 'Burger patty', serving: '1/4 lb', calories: 400, protein: 20, fat: 30, carbs: 0 },
        { id: 603, name: '3 enchiladas', calories: 600, protein: 30, fat: 24, carbs: 60 }] };
    data.nutrition.push({ ...food(510, '2026-12-15', 'Dinner', 'Burger patty', 400, 20, 30, 0), portions: 1, amount: '1/4 lb' });
    const { page } = await openBody(open, data);
    const first = (text, name) => page.evaluate(([text, name]) => {
        const r = typedFoodSections(text).flatMap(s => s.rows).find(r => r.name === name);
        return r.ask ? 'asks' : r.log.calories;
    }, [text, name]);
    for (const [text, name, want] of [
        ['protein bar', 'Protein bar', 420], ['a protein bar', 'Protein bar', 210], ['3 protein bars', 'Protein bar', 630],
        ['burger patty', 'Burger patty', 400], ['4 oz burger patty', 'Burger patty', 400], ['8 oz burger patty', 'Burger patty', 800],
        ['3 enchiladas', '3 enchiladas', 600], ['2 enchiladas', '3 enchiladas', 400],
        ['a turkey chili', 'Turkey chili', 500], ['300 g turkey chili', 'Turkey chili', 300], ['2 cups turkey chili', 'Turkey chili', 'asks'],
    ]) expect(await first(text, name), text).toBe(want);

    // Asked for, not logged.
    await type(page, '2 cups turkey chili');
    await row(page, 'Turkey chili').locator('[data-log]').click();
    await page.locator('#food-results input').fill('100');
    await expect(row(page, 'Turkey chili').locator('.food-row-sub')).toContainText(/100 g · 100\scal/);
    // In a line, one of your own is a tap away.
    await page.locator('#food-line').fill('250 g chili, 1 tbsp butter');
    await page.locator('.food-item-mine').click();
    await expect(page.locator('#food-items .food-row-name')).toHaveText(['Turkey chili', 'Butter']);
    await expect(page.locator('#food-items .food-row-sub').first()).toContainText(/250\scal/);
    await expect(page.locator('.food-item-mine')).toHaveCount(0);
    // The amount after the food.
    await page.locator('#food-line').fill('chicken 200g rice 150g');
    await expect(page.locator('#food-items .food-item-amount')).toHaveText(['200 g', '150 g']);
});

test('deleting a food that is open in grams can be undone', async ({ open }) => {
    const oats = { id: 601, name: 'My oats', serving: '100 g', calories: 380, protein: 13, fat: 7, carbs: 67 };
    const data = { ...breakfasts(), foods: [oats] };
    data.nutrition.push({ ...food(511, '2026-12-15', 'Dinner', 'My oats', 950, 33, 18, 168), portions: 2.5, amount: '250 g' });
    const { account, page } = await openBody(open, data);
    await page.locator('#food-add-btn').click();
    await row(page, 'My oats').locator('[data-open]').click();
    await expect(page.locator('#food-results input')).toBeFocused();
    await page.locator('[data-edit]').click();
    await page.locator('#own-food-delete').click();
    await expect.poll(() => account.saved('foods')).toEqual([]);
    await undo(page);
    await expect.poll(() => account.saved('foods')).toEqual([oats]);
});

test('a few grams keep their portion size', async ({ open }) => {
    const chili = { id: 401, name: 'Turkey chili', portions: 8, cookedWeight: '2720 g', ingredients: [{ name: 'All', amount: '', calories: 3360, protein: 296, fat: 112, carbs: 288 }] };
    const { page } = await openBody(open, { ...demo(), recipes: [chili] });
    await type(page, '5 g turkey chili');
    await row(page, 'Turkey chili').locator('[data-log]').click();
    await settled(page);
    await page.locator('#food-day-list button.food-row', { hasText: 'Turkey chili' }).click();
    await page.locator('#food-amount [data-unit="portion"]').click();
    await page.locator('#food-amount input').fill('1');
    // From the 6 cal it was logged with, so within a rounding of the recipe's 420.
    expect(Math.abs(Number(await page.locator('#nutrition-calories').inputValue()) - 420)).toBeLessThan(15);
});

test('Add Food stays in reach on a long day', async ({ open }) => {
    const data = demo();
    for (let i = 0; i < 14; i++) data.nutrition.push(food(700 + i, TODAY, 'Snack', `Snack ${i}`, 100, 5));
    const { page } = await openBody(open, data);
    await expect(page.locator('#food-add-btn')).toBeInViewport({ ratio: 1 });
});

test('a usual meal waits on the day and logs with one tap', async ({ open }) => {
    const data = breakfasts();
    data.nutrition.push( // the same breakfast as Dec 15, in other amounts, and a lunch had once
        food(520, '2026-12-11', 'Breakfast', '3 eggs, scrambled', 274, 19, 20, 2),
        { ...food(521, '2026-12-11', 'Breakfast', 'Protein bar', 210, 20, 7, 23), portions: 1 },
        food(522, '2026-12-11', 'Breakfast', 'Banana', 105, 1, null, 27),
        food(523, '2026-12-15', 'Lunch', 'Burrito bowl', 700, 40, 20, 80));
    // The other one was had on two days too: the latest wins a tie.
    const { account, page } = await openBody(open, data);
    const usual = page.locator('.food-usual');
    await expect(usual.locator('.food-row-name')).toHaveText(['Usual breakfast']);
    await expect(usual).toContainText('2 eggs, Protein bar, Banana');
    await usual.locator('.food-row-add').click();
    await expect.poll(async () => (await added(account, data.nutrition)).map(e => [e.date, e.meal, e.name, e.calories, e.portions])).toEqual([
        [TODAY, 'Breakfast', '2 eggs, whole', 143, undefined], [TODAY, 'Breakfast', 'Protein bar', 420, 2], [TODAY, 'Breakfast', 'Banana', 105, undefined]]);
    await expect(usual).toHaveCount(0);
    await expect(page.locator('.food-meal')).toHaveText([/Breakfast\s*668 cal · 54g protein/]);
    await undo(page);
    await expect(usual).toHaveCount(1);

    // Opened, to leave one out.
    await page.waitForTimeout(500); // not a double tap
    await usual.locator('[data-usual-open]').click();
    await expect(page.locator('[data-meal="Breakfast"]')).toHaveAttribute('aria-pressed', 'true');
    await copyRow(page).locator('[data-copy-food]').nth(2).click();
    await copyRow(page).locator('[data-log-open]').click();
    await expect.poll(async () => (await added(account, data.nutrition)).map(e => e.name)).toEqual(['2 eggs, whole', 'Protein bar']);
});

test('a skipped or older meal is not offered', async ({ open }) => {
    const data = breakfasts();
    data.nutrition.push(food(530, TODAY, 'Lunch', 'Salad', 400, 20));
    const { page } = await openBody(open, data);
    await expect(page.locator('.food-usual')).toHaveCount(0); // lunch is logged: no breakfast today
    for (let i = 0; i < 3; i++) await page.locator('#food-prev').click();
    await expect(page.locator('.food-usual')).toHaveCount(0);
});

test('the number boxes show when a food needs them', async ({ open }) => {
    const { account, page } = await openBody(open, withFoods());
    await page.locator('#food-add-btn').click();
    const boxes = page.locator('#food-boxes'), log = page.locator('#food-submit');
    await expect(boxes).toBeHidden();
    await expect(log).toBeHidden();
    for (const [text, shown] of [['chicken', false], ['wrap 710', true], ['zzz', true], ['2 eggs, banana', false], ['', false]]) {
        await page.locator('#food-line').fill(text);
        await expect(boxes, text).toBeVisible({ visible: shown });
    }
    await page.locator('#food-line').fill('chicken');
    await page.locator('#food-numbers').click();
    await expect(page.locator('#nutrition-calories')).toBeFocused();
    await page.locator('#nutrition-calories').fill('7');
    await page.locator('#nutrition-calories').fill('');
    await expect(boxes).toBeVisible(); // still typing in it
    await page.locator('#nutrition-calories').fill('710');
    await log.click();
    await expect.poll(async () => (await added(account, withFoods().nutrition)).map(e => [e.name, e.calories])).toEqual([['Chicken', 710]]);
    await page.locator('#food-add-btn').click();
    await page.locator('[data-meal=""]').click();
    await expect(boxes).toBeVisible(); // a whole day is numbers
});

test('history shows each number against its goal, and what holds your weight', async ({ open }) => {
    const data = demo();
    data.nutrition = [];
    data.bodyweight = [];
    // Four weeks of 2000 calories, losing 1 lb a week: holding takes 2500.
    for (let i = 1; i <= 27; i++) {
        const date = new Date(Date.UTC(2026, 11, 16 - i)).toISOString().slice(0, 10);
        data.nutrition.push(food(800 + i, date, null, 'All day', 2000, 150, 60, 200));
        data.bodyweight.push({ id: 900 + i, date, weight: Math.round((180 + i / 7) * 100) / 100, comment: null });
    }
    data.nutrition.push(food(850, TODAY, 'Breakfast', 'Toast', 100, 3));
    const { page } = await openBody(open, data);
    await page.locator('#body-view-toggle [data-view="history"]').click();
    const chart = page.locator('#nutrition-chart');
    await expect(chart.locator('.chart-headline-value')).toHaveText('2000cal'); // today isn't over
    await expect(chart.locator('.chart-change')).toHaveText('400 cal under your goal of 2400');
    await expect(chart.locator('.trend-goal-line')).toHaveCount(1);
    await expect(page.locator('#nutrition-balance')).toHaveText('From what you logged in the last 4 weeks: about 2000 cal a day, and you lost 1 lb a week. Holding your weight takes about 2500 a day.');
    await page.locator('[data-metric="protein"]').click();
    await expect(chart.locator('.chart-headline-value')).toHaveText('150g');
    await expect(chart.locator('.chart-change')).toHaveText('20g under your goal of 170');
});

test('too little logged says nothing about holding your weight', async ({ open }) => {
    const { page } = await openBody(open, demo());
    await page.locator('#body-view-toggle [data-view="history"]').click();
    await expect(page.locator('#nutrition-chart svg')).toBeVisible();
    await expect(page.locator('#nutrition-balance')).toBeHidden();
});

test('averages and what holds your weight leave out what can\'t be right', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    // days: [days ago, calories, protein][]; weights: [days ago, lb][]
    const run = (days, weights, key = 'calories') => page.evaluate(([days, weights, key]) => {
        const iso = ago => new Date(Date.UTC(2026, 11, 16 - ago)).toISOString().slice(0, 10);
        cloudData.nutrition = days.map(([ago, calories, protein = null, meal = 'Dinner'], i) => ({ id: i + 1, date: iso(ago), meal, calories, protein, fat: null, carbs: null }));
        cloudData.bodyweight = weights.map(([ago, weight], i) => ({ id: i + 1, date: iso(ago), weight, comment: null }));
        nutritionMetric = key;
        const points = computeNutritionTrendPoints(key);
        const el = document.createElement('div');
        if (points.length) el.innerHTML = nutritionHeadlineHtml(points);
        const b = energyBalance();
        return { days: points.length, average: el.querySelector('.chart-headline-value')?.textContent, label: el.querySelector('.chart-headline-label')?.textContent, goal: !!el.querySelector('.chart-change'), holds: b && Math.round(b.holds / 100) * 100 };
    }, [days, weights, key]);
    const each = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
    const steady = each(27, i => [i, 180]);
    expect(await run(each(27, i => [i, 2400]), steady)).toMatchObject({ average: '2400cal', label: '7-day average', goal: true, holds: 2400 });
    expect((await run(each(27, i => [i, 2400]), each(27, i => [i, i === 5 ? 18 : 180]))).holds).toBe(2400); // a typo
    expect((await run(each(27, i => [i, 800]), steady)).holds).toBe(null); // dinners only
    expect((await run(each(27, i => [i, 2400]), [[1, 181.5], [4, 179], [7, 181], [10, 178.8], [13, 181], [16, 179]])).holds).toBe(null); // too few, swinging
    expect((await run(each(14, i => [i + 13, 2400]), each(13, i => [i, 180 - i / 7]))).holds).toBe(null); // food and weight on other days
    expect(await run(each(27, i => [i, i === 2 ? 500 : 2400]), steady)).toMatchObject({ average: '2400cal', holds: 2400 }); // one half-logged day
    expect(await run(each(10, i => [i + 40, 2100]), [])).toMatchObject({ average: '2100cal', label: 'Average, week to Thu, Nov 5', goal: false });
    expect((await run([[1, 500, 80], [1, 900], [2, 2000, 150]], [], 'protein')).average).toBe('150g'); // most of a day without its protein
    expect((await run([[0, 2000, 150, null], [0, 200, 5, 'Snack'], [1, 2000, 150]], [])).days).toBe(2); // a whole day is over
    expect((await run([[0, 300], [1, 2000]], [])).days).toBe(1);
});

test('a usual meal of one food opens, and a double tap logs it once', async ({ open }) => {
    const data = demo();
    data.nutrition = [];
    let id = 100;
    // Oats on two days, then five other breakfasts since.
    for (const [day, ...names] of [['06', 'Oats'], ['07', 'Oats'], ['10', 'A1', 'A2'], ['11', 'B1', 'B2'], ['12', 'C1', 'C2'], ['13', 'D1', 'D2'], ['14', 'E1', 'E2']]) names.forEach(n => data.nutrition.push(food(id++, `2026-12-${day}`, 'Breakfast', n, 300, 20)));
    const { account, page } = await openBody(open, data);
    await page.locator('[data-usual-open]').click();
    await expect(copyRow(page).locator('[data-copy-food] .food-row-name')).toHaveText(['Oats']);
    await page.locator('#food-cancel').click();
    await page.locator('.food-usual .food-row-add').dblclick();
    await expect(page.locator('#food-day')).toBeVisible();
    await expect.poll(async () => (await added(account, data.nutrition)).map(e => e.name)).toEqual(['Oats']);
});
