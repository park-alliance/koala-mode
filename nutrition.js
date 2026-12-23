// ============ WEIGHT & NUTRITION: DAY PAGE, ADD FOOD, RECIPES ============
// Loaded after app.js and food-presets.js, and uses their helpers. The charts
// under History and the target bars are in app.js.
//
// Pages inside #body-log-view, one showing at a time (showFoodPage()):
//   #food-day         one day: weight, target bars, what was eaten
//   #food-page        Add Food (one food, or several on one line), and Edit
//                     Food (tap a food on the day)
//   #own-food-page    a saved food, for My Foods
//   #recipe-page      a recipe, with #ingredient-page on top of it
//
// Stored under 'nutrition' (see notes/data.md): { id, date, meal | null,
//   calories, protein, fat, carbs (each a number or null),
//   name?, portions?, recipeId? } - the numbers are always what was eaten, so
//   changing or deleting a recipe never changes a past day.
// Stored under 'recipes': [{ id, name, portions, ingredients: [{ name,
//   amount, calories, protein, fat, carbs }] }] - the numbers are for the
//   amount that went in.

const FOOD_KEYS = ['calories', 'protein', 'fat', 'carbs'];
const FOOD_MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack', null]; // null = Whole Day
const FOOD_NAME_MAX = 80;
const mealName = meal => meal || 'Whole Day';

// ---- Reading a typed or spoken line ----
// "chicken wrap 710 calories 50 protein" -> a name and four numbers. Plain
// pattern matching on the phone; the phrases it has to handle are in
// tests/specs/nutrition.spec.js.
const FOOD_WORDS = {
    calories: 'k?cals?|calories?|kilocalories?',
    protein: 'proteins?|prot|pro|p',
    fat: 'fats?|f',
    carbs: 'carbs?|carbohydrates?|c',
};
// "1 protein bar" and "2 fat free yogurts" are foods, not 1g and 2g.
const FOOD_WORDS_AFTER_BARE_NUMBER = {
    ...FOOD_WORDS,
    protein: 'proteins?(?!\\s+(?:shakes?|bars?|powder|pancakes?|waffles?|cookies?|balls?|bagels?|oats|pasta|chips|yogurts?|smoothies?|muffins?))|prot|pro|p',
    fat: 'fats?(?![\\s-]+free)|f',
    carbs: 'carbs?(?!\\s+(?:balance|smart|free|counter))|carbohydrates?|c',
};
const FOOD_NUM = '(\\d{1,2},\\d{3}|\\d+(?:\\.\\d+)?)';
const FOOD_ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const FOOD_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const FOOD_MEAL_WORDS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', supper: 'Dinner', snack: 'Snack' };

// "five hundred twenty calories" -> "520 calories". Only when a calorie or
// macro word follows, so "two eggs" and "seven layer dip" stay words.
function foodWordsToDigits(text) {
    const word = Object.keys({ ...FOOD_ONES, ...FOOD_TENS }).join('|');
    const unit = FOOD_KEYS.map(k => FOOD_WORDS_AFTER_BARE_NUMBER[k]).join('|');
    const re = new RegExp(`\\b((?:(?:${word}|hundred|thousand)(?:[\\s-]+(?:and\\s+)?)?)+)(?=\\s*(?:g|grams?)?\\s*(?:of\\s+)?(?:${unit})\\b)`, 'gi');
    return text.replace(re, match => {
        let total = 0, cur = 0;
        match.toLowerCase().split(/[\s-]+/).filter(w => w && w !== 'and').forEach(w => {
            if (w in FOOD_ONES) cur += FOOD_ONES[w];
            else if (w in FOOD_TENS) cur += FOOD_TENS[w];
            else if (w === 'hundred') cur = (cur || 1) * 100;
            else if (w === 'thousand') { total += (cur || 1) * 1000; cur = 0; }
        });
        return `${total + cur} `;
    });
}

// "lunch: ..." at the start or "... for lunch" at the end.
function takeMealWord(text) {
    let meal = null;
    const take = (m, word) => { meal = FOOD_MEAL_WORDS[word.toLowerCase()]; return ' '; };
    const rest = text.replace(/^\s*(breakfast|lunch|dinner|supper|snack)\s*[:,-]\s*/i, take)
        .replace(/[\s,]+for\s+(?:a\s+)?(breakfast|lunch|dinner|supper|snack)\s*[.!]?\s*$/i, take);
    return { meal, rest };
}

function parseFood(text) {
    const out = { name: '', meal: null, calories: null, protein: null, fat: null, carbs: null };
    const num = s => parseFloat(s.replace(',', ''));
    let t = ` ${foodWordsToDigits(text.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' '))} `;

    const { meal, rest: withoutMeal } = takeMealWord(t);
    out.meal = meal;
    t = withoutMeal;

    // number then word: "50g of protein", "50 protein", "50p"
    // word then number: "protein 50", "P: 50"
    const numberFirst = k => new RegExp(`(^|[\\s,;/(|])${FOOD_NUM}\\s*(?:(?:g|grams?|gs)\\s*(?:of\\s+)?(?:${FOOD_WORDS[k]})|(?:of\\s+)?(?:${FOOD_WORDS_AFTER_BARE_NUMBER[k]}))(?=[\\s,;.:/)|]|$)`, 'i');
    const wordFirst = k => new RegExp(`(^|[\\s,;/(|])(?:${FOOD_WORDS[k]})\\s*[:=]?\\s*(?:of\\s+|is\\s+)?${FOOD_NUM}\\s*(?:g|grams?)?(?=[\\s,;./)|]|$)`, 'i');
    const read = order => {
        const got = {};
        let rest = t;
        for (const re of order) for (const k of FOOD_KEYS) {
            if (k in got) continue;
            const m = rest.match(re(k));
            if (m) { got[k] = num(m[2]); rest = `${rest.slice(0, m.index)}${m[1]} \u0001 ${rest.slice(m.index + m[0].length)}`; }
        }
        return { got, rest };
    };
    // Which way round was it said? Whichever reads more of it; on a tie, a
    // number right before the first calorie or macro word means number first.
    const a = read([numberFirst, wordFirst]), b = read([wordFirst, numberFirst]);
    const na = Object.keys(a.got).length, nb = Object.keys(b.got).length;
    const first = t.match(new RegExp(`(${FOOD_NUM}\\s*(?:g|grams?)?\\s*(?:of\\s+)?)?\\b(?:${FOOD_KEYS.map(k => FOOD_WORDS[k]).join('|')})\\b(?!\\s+(?:shake|bar|powder|free|pancakes?|oats|cookies?|balls?|bagel))`, 'i'));
    const best = na !== nb ? (na > nb ? a : b) : (first && !first[1] ? b : a);
    Object.assign(out, best.got);
    let rest = best.rest;

    // Bare numbers at the very end fill what's missing, in the order of the
    // boxes: "chicken wrap 710 50", "2350 170 75 240". Not "rice 200g" (a
    // weight, unless there are calories already) or "turkey chili 2".
    const grams = out.calories === null ? '' : '(?:\\s*(?:g|grams?))?';
    const tail = rest.match(new RegExp(`((?:[\\s,/]+(?:\\d{1,2},\\d{3}|\\d+(?:\\.\\d+)?)${grams})+)[\\s.,]*$`));
    if (tail) {
        const numbers = tail[1].match(/\d{1,2},\d{3}|\d+(?:\.\d+)?/g).map(num);
        const open = FOOD_KEYS.filter(k => out[k] === null);
        const partOfName = numbers.length === 1 && numbers[0] < 20 && open.length === 4 && /[a-z]/i.test(rest.slice(0, tail.index));
        if (numbers.length <= open.length && !partOfName) {
            numbers.forEach((n, i) => { out[open[i]] = n; });
            rest = rest.slice(0, tail.index);
        }
    }

    // What's left is the name, without the joining words around the numbers.
    const joining = 'with|and|plus|at|about|around|roughly|has|had|is|was|of|for|total';
    let name = rest.replace(/\u0001/g, ' ')
        .replace(new RegExp(`\\b(?:${joining})\\b(?=[\\s,.;]*$)`, 'gi'), ' ')
        .replace(/^\s*(?:i\s+(?:just\s+)?(?:had|ate)|had|ate|log|add)\s+(?:(?:a|an|some|the)\s+)?/i, ' ')
        .replace(/\b(?:about|around|roughly)\s*(?=[,.;]|$)/gi, ' ')
        .replace(/[\s,;/|]+$/g, '').replace(/^(?:[\s,;:/|-]|\.(?!\d))+/, '') // keeps ".5 cup"
        .replace(/\s+([,.;])(?!\d)/g, '$1').replace(/([,;])(?:\s*[,;.])+/g, '$1')
        .replace(/\s+/g, ' ').replace(/[\s,;.:/|-]+$/, '').trim();
    for (let i = 0; i < 3; i++) name = name.replace(new RegExp(`[\\s,]*\\b(?:${joining})$`, 'i'), '').trim();
    out.name = tidyFoodName(name.replace(/^(?:and|with)\s+/i, ''));
    return out;
}

// "turkey chili" -> "Turkey chili"; anything with a capital stays as typed.
function tidyFoodName(name) {
    const t = name.trim().replace(/\s+/g, ' ').slice(0, FOOD_NAME_MAX).trim();
    return t && t === t.toLowerCase() ? t[0].toUpperCase() + t.slice(1) : t;
}

// ---- Amounts: "6 oz chicken", "chicken 6 oz", "2 eggs", "½ cup oats" ----
const AMOUNT_UNITS = {
    g: 'g|gr|grams?', kg: 'kgs?|kilos?|kilograms?', oz: 'fl\\.?\\s*oz|fluid\\s+ounces?|oz|ounces?', lb: 'lbs?|pounds?',
    cup: 'cups?', tbsp: 'tbsps?|tbs|tablespoons?', tsp: 'tsps?|teaspoons?', ml: 'ml|milliliters?',
    slice: 'slices?', scoop: 'scoops?', can: 'cans?|bottles?',
    box: 'box|boxes', bag: 'bags?', pack: 'packs?|packages?|packets?', jar: 'jars?',
    each: 'pieces?|pcs?|whole|large|medium|small', portion: 'portions?|servings?',
};
const AMOUNT_WEIGHTS = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 };
const AMOUNT_FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const AMOUNT_NUM = '(?:\\d+\\s+\\d/\\d|\\d/\\d|\\d*\\s?[½¼¾⅓⅔]|\\d+(?:\\.\\d+)?|\\.\\d+)';
const AMOUNT_WORD_NUMS = '(?:half|quarter|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|an?)';

function readAmountNumber(text) {
    const t = text.trim().toLowerCase();
    if (t === 'a' || t === 'an') return 1;
    if (t === 'half') return 0.5;
    if (t === 'quarter') return 0.25;
    if (t in FOOD_ONES) return FOOD_ONES[t];
    return t.split(/\s+|(?=[½¼¾⅓⅔])/).filter(Boolean).reduce((sum, part) => {
        if (part in AMOUNT_FRACTIONS) return sum + AMOUNT_FRACTIONS[part];
        const [top, bottom] = part.split('/').map(Number);
        return sum + (bottom === undefined ? top : bottom ? top / bottom : 0);
    }, 0);
}

// { n, unit, food }: n is null when no amount was given, unit is null for a
// bare count ("2 eggs").
function parseAmount(text) {
    const t = text.trim().replace(/\s+/g, ' ');
    const unit = Object.values(AMOUNT_UNITS).join('|');
    const unitKey = word => word ? Object.keys(AMOUNT_UNITS).find(k => new RegExp(`^(?:${AMOUNT_UNITS[k]})$`, 'i').test(word)) : null;
    const done = (n, word, food) => (n > 0 && n < 100000 ? { n, unit: unitKey(word), food: food.trim() } : { n: null, unit: null, food: t });
    let m = t.match(new RegExp(`^(${AMOUNT_NUM}|${AMOUNT_WORD_NUMS}(?=\\s))(?:\\s+(and\\s+a\\s+half)\\b)?(?:\\s+an?\\b)?\\s*(?:(${unit})\\b\\.?)?\\s*(?:of\\s+)?(?:(?:an?|the)\\s+)?(.*)$`, 'i'));
    // "93% lean beef" and "7up" start with a number that isn't an amount.
    if (m && !/^[%\-]/.test(m[4]) && !(m[4] && !m[3] && /^\d+[a-z]/i.test(t))) return done(readAmountNumber(m[1]) + (m[2] ? 0.5 : 0), m[3], m[4]);
    m = t.match(new RegExp(`^(.*[a-z).])[\\s,]+(${AMOUNT_NUM})\\s*(?:(${unit})\\.?)?$`, 'i'));
    if (m) return done(readAmountNumber(m[2]), m[3], m[1]);
    // "cup of coffee", "can of coke": one of them.
    m = t.match(new RegExp(`^(${unit})\\s+of\\s+(.+)$`, 'i'));
    if (m) return done(1, m[1], m[2]);
    return { n: null, unit: null, food: t };
}

function formatAmountNumber(n) {
    const whole = Math.floor(n + 0.005);
    const mark = Object.keys(AMOUNT_FRACTIONS).find(f => Math.abs(n - whole - AMOUNT_FRACTIONS[f]) < 0.01);
    if (mark) return `${whole || ''}${mark}`;
    return String(Math.round(n * 100) / 100);
}

function amountLabel(n, unit) {
    const count = formatAmountNumber(n);
    if (!unit || unit === 'each') return count;
    const many = n > 1 && ['cup', 'slice', 'scoop', 'can', 'box', 'bag', 'pack', 'jar', 'portion'].includes(unit);
    return `${count} ${unit}${many ? (unit === 'box' ? 'es' : 's') : ''}`;
}

// ---- Common foods (food-presets.js) ----

const commonFoods = COMMON_FOODS.map(([name, calories, protein, fat, carbs, serving, measures, words], index) => {
    const [n, unit] = serving.split(' ');
    return { name, calories, protein, fat, carbs, serving: { n: Number(n), unit }, measures, words, index };
});

// Grams in this much of a common food, or null when that measure means
// nothing for it ("2 cups of steak").
function commonFoodGrams(food, n, unit) {
    const m = food.measures;
    const usual = food.serving;
    if (unit === 'portion') return n * commonFoodGrams(food, usual.n, usual.unit);
    if (!unit) {
        const one = ['each', 'slice', 'scoop', 'can'].find(u => m[u]);
        return one ? n * m[one] : n * commonFoodGrams(food, usual.n, usual.unit);
    }
    if (m[unit]) return n * m[unit];
    if (AMOUNT_WEIGHTS[unit]) return n * AMOUNT_WEIGHTS[unit];
    const cup = m.cup || (m.tbsp ? m.tbsp * 16 : m.tsp ? m.tsp * 48 : null);
    if (cup && unit in { cup: 1, tbsp: 1, tsp: 1, ml: 1 }) return n * cup / { cup: 1, tbsp: 16, tsp: 48, ml: 237 }[unit];
    if (unit === 'pack' && m.each) return n * m.each;
    if (unit === 'each' && m.slice) return n * m.slice;
    if (unit === 'slice' && m.each) return n * m.each;
    return null;
}

// This much of a common food, as numbers: { food, n, unit, grams, calories, ... }.
// Falls back to its usual serving when the amount doesn't fit it.
function commonFoodPortion(food, amount) {
    let { n, unit } = amount;
    let grams = n ? commonFoodGrams(food, n, unit) : null;
    const asked = grams !== null;
    if (!asked) { ({ n, unit } = food.serving); grams = commonFoodGrams(food, n, unit); }
    if (!unit) unit = ['each', 'slice', 'scoop', 'can'].find(u => food.measures[u]) || null;
    if (!unit) { n *= food.serving.n; unit = food.serving.unit; } // "2 salmon" = two usual servings
    if (unit === 'portion') { n *= food.serving.n; unit = food.serving.unit; }
    const out = { food, n, unit, grams, asked };
    FOOD_KEYS.forEach(k => { out[k] = food[k] * grams / 100; });
    return out;
}

const KEEP_CAPITAL = /^(?:Cheerios|Monterey|Italian|Greek|French|Canadian|Swiss|American|Brussels|Caesar)\b/;
const NO_PLURAL = /(?:s|corn|garlic|shrimp|celery|crab|butternut squash)$/i;

// "6 oz chicken breast, cooked", "2 eggs, hard-boiled", "Banana"
function commonFoodTitle({ food, n, unit }) {
    if (unit === 'each' && n === 1) return food.name;
    let [head, ...rest] = food.name.split(',');
    if (!KEEP_CAPITAL.test(head)) head = head[0].toLowerCase() + head.slice(1);
    if (unit === 'each' && n > 1 && !NO_PLURAL.test(head)) head += /(?:ch|sh|x|potato|tomato)$/.test(head) ? 'es' : 's';
    return [`${amountLabel(n, unit)} ${head}`, ...rest].join(',');
}

const foodTokens = text => text.toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !['of', 'with', 'and', 'the', 'some', 'a', 'an'].includes(w));

// Every typed word has to start a word of the text; 0 = no match. Whole
// words beat beginnings, so "egg" lists eggs before eggplant.
function foodMatchScore(tokens, nameWords, extraWords = []) {
    let score = 0;
    for (const token of tokens) {
        const forms = token.length > 3 && token.endsWith('s') ? [token, token.slice(0, -1), token.replace(/es$/, '')] : [token];
        const hit = (words, exact, start) => (forms.some(f => words.includes(f)) ? exact : forms.some(f => words.some(w => w.startsWith(f))) ? start : 0);
        const best = Math.max(hit(nameWords, 3, 2), hit(extraWords, 1.5, 1));
        if (!best) return 0;
        score += best;
    }
    return score;
}

// Words that mean a food whose name they aren't in, while another has them.
const FOOD_MEANT = { toast: 'White bread' }; // not French toast

// On a tie the food that is just what was typed comes first ("almonds" before
// "Almond milk", "flour" before "Flour tortilla"), then the list's own order.
function searchCommonFoods(text, limit) {
    const tokens = foodTokens(text);
    if (!tokens.length || tokens.join('').length < 2) return [];
    const one = w => (w.length > 3 ? w.replace(/s$/, '') : w);
    const typed = tokens.map(one).join(' ');
    const meant = food => FOOD_MEANT[typed] === food.name;
    const isIt = name => [name, name.split(',')[0]].some(n => foodTokens(n).map(one).join(' ') === typed);
    return commonFoods
        .map(food => ({ food, score: foodMatchScore(tokens, foodTokens(food.name), foodTokens(food.words)), exact: isIt(food.name) }))
        .filter(r => r.score)
        .sort((a, b) => meant(b.food) - meant(a.food) || b.score - a.score || b.exact - a.exact || a.food.index - b.food.index)
        .slice(0, limit).map(r => r.food);
}

// The measures to pick from for a food: the one in use, its own, then weights.
function commonFoodUnits(food, unit) {
    return [...new Set([unit, food.serving.unit, ...Object.keys(food.measures), 'oz', 'g'])].filter(Boolean).slice(0, 5);
}

// The common food and amount a logged food was made from, read back from its
// name ("6 oz chicken breast, cooked"), or null. Nothing extra is stored, so it
// works for foods logged before; one that was renamed is just a name.
function loggedCommonFood(e) {
    if (!e.name || e.portions != null) return null;
    const { n, unit } = parseAmount(e.name);
    const name = e.name.toLowerCase();
    for (const food of commonFoods) {
        if (!name.includes(food.name.split(',')[0].toLowerCase())) continue;
        const p = commonFoodPortion(food, { n: n || 1, unit: n ? unit : 'each', food: '' });
        if (p.asked && commonFoodTitle(p) === e.name) return p;
    }
    return null;
}

// ---- Numbers ----

const roundOrNull = (v, places = 0) => (v === null || v === undefined ? null : Math.round(v * 10 ** places) / 10 ** places);

// "50g protein · 24g fat · 60g carbs", leaving out what wasn't entered. On a
// narrow phone it wraps at a dot, never between a number and its word.
function foodMacrosText(e, withCalories = false) {
    return [
        withCalories && e.calories != null ? `${Math.round(e.calories)}\u00a0cal` : null,
        ...['protein', 'fat', 'carbs'].map(k => (e[k] != null ? `${Math.round(e[k])}g\u00a0${k}` : null)),
    ].filter(Boolean).join(' · ');
}

// Total of one number over some foods; null when none of them has it.
function foodSum(items, key) {
    const known = items.filter(x => x[key] != null);
    return known.length ? known.reduce((s, x) => s + x[key], 0) : null;
}

function recipePortion(recipe, n) {
    const out = {};
    FOOD_KEYS.forEach(k => {
        const total = foodSum(recipe.ingredients || [], k);
        out[k] = total === null ? null : Math.round(total * n / (recipe.portions || 1));
    });
    return out;
}

// Ids are clock-based and never reused, so two added at once can't collide.
let highestFoodId = 0;
function nextFoodId() {
    highestFoodId = [...getNutrition(), ...getRecipes(), ...getFoods()].reduce((max, x) => Math.max(max, Number(x.id) || 0), Math.max(highestFoodId, Date.now() - 1)) + 1;
    return highestFoodId;
}

// ---- The day page ----

let foodDay = null; // the day on screen; null = today, so it follows midnight
let bwEditing = false; // the pencil on a logged weight

function shownFoodDay() { return foodDay || todayStr(); }

function moveFoodDay(iso) {
    const today = todayStr();
    foodDay = !iso || iso >= today ? null : iso;
    bwEditing = false;
    document.getElementById('bw-weight').value = '';
    renderFoodDay();
}

function stepFoodDay(days) {
    const [y, m, d] = shownFoodDay().split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
    if (next > todayStr()) return;
    moveFoodDay(next);
}

const foodDayTitle = iso => (iso === todayStr() ? 'Today' : formatHistoryDate(iso));

// The weight the chart shows for a day: the heaviest, if there are several.
function dayWeighIn(date) {
    return getBodyweight().filter(e => e.date === date).reduce((top, e) => (!top || e.weight > top.weight ? e : top), null);
}

function renderFoodDay() {
    const day = shownFoodDay();
    document.getElementById('food-day-label').textContent = foodDayTitle(day);
    const picker = document.getElementById('food-date');
    picker.max = todayStr();
    picker.value = day;
    document.getElementById('food-next').disabled = day === todayStr();
    renderBodyweightRow();
    renderNutritionToday();

    const foods = getNutrition().filter(e => e.date === day)
        .sort((a, b) => FOOD_MEALS.indexOf(a.meal || null) - FOOD_MEALS.indexOf(b.meal || null) || a.id - b.id);
    document.getElementById('food-day-list').innerHTML = foods.map(e => {
        const portions = e.portions != null ? `, ${amountLabel(e.portions, 'portion')}` : '';
        const sub = [e.name || portions ? mealName(e.meal) + portions : null, foodMacrosText(e)].filter(Boolean).join(' · ');
        return `<button type="button" class="food-row" data-food="${e.id}">
            <span class="food-row-main"><span class="food-row-name">${escapeHtml(e.name || mealName(e.meal))}</span>${sub ? `<span class="food-row-sub">${sub}</span>` : ''}</span>
            ${e.calories != null ? `<span class="food-row-cal">${Math.round(e.calories)} <small>cal</small></span>` : ''}</button>`;
    }).join('');
    if (foodPage && foodPage.kind === 'add') { renderFoodLeft(); renderFoodResults(); }
}

// The day's weight with a pencil, or a box to log it. Never touches what's
// typed in the box, since a sync can redraw this at any time.
function renderBodyweightRow() {
    const entry = dayWeighIn(shownFoodDay());
    if (!entry) bwEditing = false;
    const showForm = !entry || bwEditing;
    document.getElementById('log-weight-form').classList.toggle('hidden', !showForm);
    document.getElementById('bw-submit').textContent = bwEditing ? 'Save' : 'Log';
    const value = document.getElementById('bw-edit');
    value.classList.toggle('hidden', showForm);
    if (entry) value.innerHTML = `<b>${entry.weight}</b> <small>lb</small> ${ICON_PENCIL}`;
}

function saveDayWeight(weight) {
    const day = shownFoodDay();
    const before = getBodyweight().filter(e => e.date === day);
    const old = dayWeighIn(day);
    if (old && before.length === 1 && old.weight === weight) { bwEditing = false; renderBodyweightRow(); return; }
    const entry = old ? { ...old, weight } : { id: Date.now(), date: day, weight, comment: null };
    saveBodyweight([...getBodyweight().filter(e => e.date !== day), entry]);
    bwEditing = false;
    document.getElementById('bw-weight').value = '';
    document.getElementById('bw-weight').blur();
    renderFoodDay();
    showUndoToast(old ? `Weight changed to ${weight} lb` : `Logged ${weight} lb`, () => {
        saveBodyweight([...getBodyweight().filter(e => e.id !== entry.id && !before.some(b => b.id === e.id)), ...before]);
        renderFoodDay();
    });
}

// ---- Moving between the pages ----

// null on the day page, else { kind: 'add' } or { kind: 'edit', id, was }.
let foodPage = null;
let foodDayScroll = 0;

function showFoodPage(id) {
    const main = document.querySelector('main');
    const dayOpen = !document.getElementById('food-day').classList.contains('hidden');
    if (dayOpen && id !== 'food-day') foodDayScroll = main.scrollTop;
    ['food-day', 'food-page', 'own-food-page', 'recipe-page', 'ingredient-page'].forEach(p => document.getElementById(p).classList.toggle('hidden', p !== id));
    main.scrollTop = id === 'food-day' ? foodDayScroll : 0;
}

function closeFoodPage() {
    foodPage = null;
    if (document.activeElement) document.activeElement.blur(); // puts the keyboard away
    showFoodPage('food-day');
    renderFoodDay();
}

// Coming back to the tab starts on today, unless something is being typed.
function openFoodTab() {
    if (foodPage || recipeDraft || ownFoodDraft) return;
    foodDayScroll = 0;
    moveFoodDay(null);
}

// Another account signed in (or out).
function resetFoodPages() {
    recipeDraft = null;
    ownFoodDraft = null;
    starredHere = new Set();
    foodPage = null;
    foodDayScroll = 0;
    foodDay = null;
    bwEditing = false;
    ['bw-weight', 'food-line', 'recipe-name', 'ingredient-line', 'own-food-name', 'own-food-serving', ...FOOD_KEYS.flatMap(k => [`nutrition-${k}`, `own-food-${k}`])]
        .forEach(id => { document.getElementById(id).value = ''; });
    showFoodPage('food-day');
}

// ---- Add Food / Edit Food ----

let foodMeal = null;           // the picked meal
let foodMealPicked = false;    // tapped by hand, so the line can't change it
let foodBoxesTyped = new Set(); // boxes filled by hand, which the line leaves alone
let foodItems = [];            // several foods on one line, else empty (see below)
let foodItemChanges = {};      // what was changed on them by hand, by foodItemKeys()
let foodItemOpen = null;       // the key of the one opened to change
let foodAmount = null;         // Edit Food: the common food and amount, or null

const foodBox = key => document.getElementById(`nutrition-${key}`);
function foodBoxValue(key) {
    const v = parseFloat(foodBox(key).value);
    return v >= 0 ? v : null;
}

// The meal it probably is: someone who logs whole days gets Whole Day, else
// today goes by the clock and a past day by what it doesn't have yet.
function likelyMeal(day) {
    const recent = [...getNutrition()].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, 10);
    if (recent.length && recent.filter(e => !e.meal).length > recent.length / 2) return null;
    if (day !== todayStr()) {
        const have = new Set(getNutrition().filter(e => e.date === day).map(e => e.meal || null));
        return ['Breakfast', 'Lunch', 'Dinner'].find(m => !have.has(m)) || 'Snack';
    }
    const now = new Date();
    const hour = now.getHours() + now.getMinutes() / 60;
    return hour < 4 ? 'Snack' : hour < 10.5 ? 'Breakfast' : hour < 15 ? 'Lunch' : hour < 17 ? 'Snack' : hour < 21.5 ? 'Dinner' : 'Snack';
}

function setFoodMeal(meal) {
    foodMeal = meal || null;
    const picker = document.getElementById('nutrition-meal-picker');
    picker.querySelectorAll('[data-meal]').forEach(b => {
        const on = (b.dataset.meal || null) === foodMeal;
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', on);
        if (!on) return;
        // Bring the picked one into view if the sideways row cuts it off.
        const left = b.offsetLeft - picker.offsetLeft;
        if (left < picker.scrollLeft || left + b.offsetWidth > picker.scrollLeft + picker.clientWidth) {
            picker.scrollLeft = left - (picker.clientWidth - b.offsetWidth) / 2;
        }
    });
}

function openFoodPage(page) {
    foodPage = page;
    const edit = page.kind === 'edit' ? page.was : null;
    foodMealPicked = false;
    foodBoxesTyped = new Set();
    foodTab = 'usual';
    foodRowOpen = null;
    resetFoodItems();
    renderEditedStar();
    document.getElementById('food-page-title').innerHTML = `${edit ? 'Edit Food' : 'Add Food'}${shownFoodDay() !== todayStr() ? `<span class="food-page-date">${foodDayTitle(shownFoodDay())}</span>` : ''}`;
    const line = document.getElementById('food-line');
    line.value = edit ? edit.name || '' : '';
    line.placeholder = edit ? 'Name' : 'Like 2 eggs, toast, or wrap 710 cal';
    line.setAttribute('aria-label', edit ? 'Name' : 'Food');
    FOOD_KEYS.forEach(k => { foodBox(k).value = edit && edit[k] != null ? edit[k] : ''; });
    document.getElementById('food-submit').textContent = edit ? 'Save' : 'Log';
    document.getElementById('food-submit').classList.remove('food-submit-off');
    document.getElementById('nutrition-meal-picker').scrollLeft = 0;
    document.getElementById('food-left').classList.toggle('hidden', !!edit);
    document.getElementById('food-delete').classList.toggle('hidden', !edit);
    document.getElementById('food-list').classList.toggle('hidden', !!edit);
    const portions = document.getElementById('food-portions');
    portions.classList.toggle('hidden', !edit || edit.portions == null);
    if (edit && edit.portions != null) setFoodPortions(edit.portions);
    foodAmount = edit && loggedCommonFood(edit);
    renderFoodAmount();
    showFoodPage('food-page');
    setFoodMeal(edit ? edit.meal : likelyMeal(shownFoodDay()));
    if (!edit) { renderFoodLeft(); renderFoodResults(); }
}

// What the line says goes into the boxes that weren't typed in by hand.
function readFoodLine() {
    const line = document.getElementById('food-line').value;
    const parsed = parseFood(line);
    foodRowOpen = null;
    readFoodItems(line);
    if (foodItems.length) {
        // The boxes are away, so nothing may be left in them.
        FOOD_KEYS.forEach(k => { foodBox(k).value = ''; });
        foodBoxesTyped = new Set();
        const { meal } = takeMealWord(line);
        if (meal && !foodMealPicked) setFoodMeal(meal);
        renderFoodLeft();
        return;
    }
    FOOD_KEYS.forEach(k => { if (!foodBoxesTyped.has(k)) foodBox(k).value = parsed[k] ?? ''; });
    fillFoodCalories(parsed);
    if (parsed.meal && !foodMealPicked) setFoodMeal(parsed.meal);
    renderFoodLeft();
    renderFoodResults();
}

// All three macros and no calories: work them out (4 / 9 / 4 a gram).
function fillFoodCalories(parsed) {
    if (foodPage.kind !== 'add' || foodBoxesTyped.has('calories') || parsed.calories != null) return;
    const [protein, fat, carbs] = ['protein', 'fat', 'carbs'].map(foodBoxValue);
    foodBox('calories').value = protein != null && fat != null && carbs != null ? Math.round(protein * 4 + fat * 9 + carbs * 4) : '';
}

// "After this: 570 cal and 33g protein left"
function renderFoodLeft() {
    const day = getNutrition().filter(e => e.date === shownFoodDay());
    const goals = getNutritionGoals();
    const adding = key => (foodItems.length ? foodSum(foodItems.map(x => x.values), key) : foodBoxValue(key));
    const typed = FOOD_KEYS.some(k => adding(k) != null);
    const parts = [['calories', goals.calorieTarget, ' cal'], ['protein', goals.protein, 'g protein']].filter(p => p[1] > 0).map(([key, goal, unit]) => {
        const left = Math.round(goal - (foodSum(day, key) || 0) - (adding(key) || 0));
        return { text: `<b>${Math.abs(left)}${unit}</b>`, over: left < 0 };
    });
    const same = parts.length === 2 && parts[0].over === parts[1].over;
    const word = p => (p.over ? 'over' : 'left');
    const text = same ? `${parts[0].text} and ${parts[1].text} ${word(parts[0])}` : parts.map(p => `${p.text} ${word(p)}`).join(', ');
    document.getElementById('food-left').innerHTML = text && typed ? `After this: ${text}` : text;
    const submit = document.getElementById('food-submit');
    if (foodPage.kind === 'add') submit.textContent = foodItems.length > 1 ? `Log ${foodItems.length}` : 'Log';
    submit.classList.toggle('food-submit-off', foodPage.kind === 'add' && (foodItems.length ? foodItems.some(isFoodItemEmpty) : !typed));
}

// Adds foods to the day on screen, goes back to it and offers Undo.
function logFoods(list) {
    const entries = list.map(fields => {
        const entry = { id: nextFoodId(), date: shownFoodDay(), meal: foodMeal };
        FOOD_KEYS.forEach(k => { entry[k] = roundOrNull(fields[k], 1); });
        ['name', 'portions', 'recipeId'].forEach(k => { if (fields[k]) entry[k] = fields[k]; });
        return entry;
    });
    saveNutrition([...getNutrition(), ...entries]);
    closeFoodPage();
    const [first] = entries;
    showUndoToast(entries.length > 1 ? `Logged ${entries.length} foods` : `Logged ${first.name || mealName(first.meal)}`, () => {
        const ids = new Set(entries.map(e => e.id));
        saveNutrition(getNutrition().filter(e => !ids.has(e.id)));
        renderFoodDay();
    });
}

const logFood = fields => logFoods([fields]);

function submitFoodPage() {
    if (foodItems.length) { submitFoodItems(); return; }
    const values = Object.fromEntries(FOOD_KEYS.map(k => [k, foodBoxValue(k)]));
    const empty = FOOD_KEYS.every(k => values[k] === null);
    const line = document.getElementById('food-line');
    if (foodPage.kind === 'add') {
        // "Done" on the keyboard after a name with no numbers: show the list.
        if (empty && document.activeElement === line && line.value.trim()) { line.blur(); return; }
        if (empty) { flagField('nutrition-calories', 'Enter calories or at least one macro.'); return; }
        logFood({ ...values, name: parseFood(line.value).name });
        return;
    }
    if (empty) { flagField('nutrition-calories', 'Enter calories or at least one macro.'); return; }
    if (foodAmount && !foodAmount.n) { showToast('Enter an amount.'); document.querySelector('#food-amount input').focus(); return; }
    const current = getNutrition();
    if (!current.some(e => e.id === foodPage.id)) { closeFoodPage(); showToast('That food was deleted on another device.'); return; }
    let portions = null;
    if (foodPage.was.portions != null) {
        portions = foodPage.portions;
        if (!(portions > 0)) { flagField('food-portions-other', 'Enter how many portions.'); return; }
    }
    const name = tidyFoodName(line.value);
    saveNutrition(current.map(e => {
        if (e.id !== foodPage.id) return e;
        const next = { ...e, ...values, meal: foodMeal };
        if (name) next.name = name; else delete next.name;
        if (portions !== null) next.portions = portions;
        return next;
    }));
    closeFoodPage();
    showToast('Saved');
}

function deleteEditedFood() {
    const { id, was } = foodPage;
    closeFoodPage();
    deleteWithUndo({ get: getNutrition, save: saveNutrition, id, message: `Deleted ${was.name || mealName(was.meal)}`, after: renderFoodDay });
}

// Portions of a logged recipe: ½ 1 1½ 2, or any other number.
const PORTION_PILLS = [0.5, 1, 1.5, 2];
function setFoodPortions(n, typing = false) {
    const { was } = foodPage;
    const other = typing || !PORTION_PILLS.includes(n);
    document.querySelectorAll('#food-portion-pills [data-portions]').forEach(b => {
        const on = other ? b.dataset.portions === 'other' : Number(b.dataset.portions) === n;
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', on);
    });
    const input = document.getElementById('food-portions-other');
    input.classList.toggle('hidden', !other);
    if (other && !typing) input.value = n;
    foodPage.portions = n;
    if (!(n > 0)) return;
    // From the numbers it was logged with, so going back gives them back.
    FOOD_KEYS.forEach(k => {
        if (was[k] == null || foodBoxesTyped.has(k)) return;
        foodBox(k).value = n === was.portions ? was[k] : Math.round(was[k] / was.portions * n);
    });
}

// ---- The amount on Edit Food ----
// Only for a common food logged with an amount (loggedCommonFood()).

// "2 [each] oz g": a number box and its measures, for here and the list below.
// An own food is counted in portions, so it has no measures to pick.
function amountPickerHtml(n, unit, units) {
    return `<div class="food-amount">
        <input type="number" class="food-amount-n" step="any" min="0" inputmode="decimal" placeholder="-" aria-label="Amount" value="${n > 0 ? Math.round(n * 100) / 100 : ''}">
        ${units.length ? `<div class="add-ex-pills" role="group" aria-label="Measure">${units.map(u => `<button type="button" class="bg-option add-ex-pill${u === unit ? ' selected' : ''}" data-unit="${u}" aria-pressed="${u === unit}">${u}</button>`).join('')}</div>` : '<span class="food-amount-word">portions</span>'}
    </div>`;
}

// The same amount in another measure: 2 slices -> 64 g.
function amountInUnit(p, unit) {
    const n = p.grams / commonFoodGrams(p.food, 1, unit);
    return unit === 'g' ? Math.round(n) : Math.round(n * 100) / 100;
}

function renderFoodAmount() {
    const box = document.getElementById('food-amount');
    box.classList.toggle('hidden', !foodAmount);
    box.innerHTML = foodAmount ? `<div class="food-label">Amount</div>${amountPickerHtml(foodAmount.n, foodAmount.unit, commonFoodUnits(foodAmount.food, foodAmount.unit))}` : '';
}

function setFoodAmount(n, unit) {
    const p = n > 0 ? commonFoodPortion(foodAmount.food, { n, unit, food: '' }) : null;
    if (!p) { foodAmount = { ...foodAmount, n: null }; return; }
    const { was } = foodPage;
    const before = loggedCommonFood(was);
    // The name follows, unless it was retyped.
    const line = document.getElementById('food-line');
    if (line.value === commonFoodTitle(foodAmount.shown || before)) line.value = commonFoodTitle(p);
    FOOD_KEYS.forEach(k => {
        if (foodBoxesTyped.has(k)) return;
        // From the food itself, or from the logged number if that was changed by hand.
        if (was[k] == null) return;
        const untouched = Math.round(before[k]) === Math.round(was[k]);
        foodBox(k).value = p.grams === before.grams ? was[k] : Math.round(untouched ? p[k] : was[k] * p.grams / before.grams);
    });
    foodAmount = { ...p, shown: p };
}

// ---- Several foods on one line ----
// "2 eggs, 2 slices wheat toast, 1 tbsp butter": a list takes the place of the
// boxes, one row per food, and Log adds them all.

const sameFoodWords = (a, b) => {
    const words = text => foodTokens(text).map(w => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ');
    return words(a) === words(b);
};

// What one part of the line could be, best first: your own food by that exact
// name, common foods, then your own foods with those words in the name.
function foodChoices(text, mine) {
    const amount = parseAmount(text);
    const tokens = foodTokens(amount.food);
    if (!tokens.length || tokens.join('').length < 2) return [];
    const own = mine.filter(f => sameFoodWords(f.name, text)).map(f => ({ ...f, n: null }));
    // "8 oz" of your own food means nothing: only portions of it are known.
    const counted = !amount.n || isPortionCount(amount)
        ? mine.filter(f => foodMatchScore(tokens, foodTokens(f.name))).map(f => ({ ...f, n: amount.n })) : [];
    const exact = counted.filter(f => sameFoodWords(f.name, amount.food));
    // "water" is not "Tuna, canned in water".
    const common = searchCommonFoods(amount.food, 8)
        .filter(f => foodMatchScore(tokens, foodTokens(f.name.split(',')[0]), foodTokens(`${f.name} ${f.words}`)) && tokens.some(t => foodMatchScore([t], foodTokens(f.name.split(',')[0]), foodTokens(f.words))))
        .map(food => ({ name: food.name, food, n: amount.n, unit: amount.unit }));
    const seen = new Set();
    return [...own, ...exact, ...common.slice(0, 4), ...counted.slice(0, 3)].filter(c => !seen.has(c.name) && seen.add(c.name));
}

// Your own foods and recipes, most eaten lately first, with one portion's numbers.
function ownFoods() {
    return ownFoodList().filter(f => f.recipe || !isCommonFood(f.saved || f.last))
        .sort((a, b) => b.weight - a.weight || !!a.recipe - !!b.recipe)
        .map(f => (f.recipe ? { name: f.name, usual: 1, recipe: f.recipe } : { name: f.name, usual: f.usual, one: f.one }));
}

// The parts of a line with several foods on it, or [] when it's one food. A
// total at the end ("2 eggs and toast 320 calories") is for all of it.
function splitFoodLine(text, mine) {
    const hasNumbers = p => FOOD_KEYS.some(k => p[k] != null);
    const known = part => foodChoices(parseFood(part).name, mine).length > 0;
    const line = takeMealWord(text).rest.trim();
    if (!line || mine.some(f => sameFoodWords(f.name, line))) return [];
    // Not the comma in "1,100", and "chicken breast, cooked" is one food.
    const parts = line.split(/,(?!\d{3}(?!\d))|[;\n]/).map(p => p.trim()).filter(Boolean);
    const words = foodTokens(parseAmount(line).food).join(' ');
    if (parts.length > 1 && commonFoods.some(f => foodTokens(f.name).join(' ').startsWith(words))) return [];

    if (hasNumbers(parseFood(line))) {
        const read = parts.map(parseFood);
        const each = parts.length > 1 && read.every(p => p.name) && read.slice(0, -1).some(hasNumbers)
            && read.every((p, i) => hasNumbers(p) || known(parts[i]));
        return each ? parts : [];
    }
    const all = parts.flatMap(part => splitWithoutCommas(part, mine, known));
    return all.length > 1 && all.some(known) ? all : [];
}

// "2 eggs and toast", and what dictation makes of a list: "two eggs two slices
// of toast and a banana". Only when every piece is a food, so "turkey and swiss
// wrap" and "rice 200g" stay whole.
function splitWithoutCommas(part, mine, known) {
    const whole = parseAmount(part).food;
    if (mine.some(f => sameFoodWords(f.name, part) || sameFoodWords(f.name, whole)) || commonFoods.some(f => sameFoodWords(f.name, whole))) return [part];
    const joined = part.split(/\s+(?:and|plus|with|&)\s+/i);
    const amountStart = new RegExp(`^(?:[½¼¾⅓⅔]|\\d|\\.\\d|${AMOUNT_WORD_NUMS}$)`, 'i');
    const pieces = joined.flatMap(piece => {
        const out = [[]];
        piece.split(/\s+/).forEach((word, i, all) => {
            if (i && amountStart.test(word) && !amountStart.test(all[i - 1])) out.push([]);
            out[out.length - 1].push(word);
        });
        return out.map(w => w.join(' '));
    });
    return [pieces, joined].find(list => list.length > 1 && list.every(known)) || [part];
}

function resetFoodItems() {
    foodItemChanges = {};
    foodItemOpen = null;
    foodItems = [];
    renderFoodItems();
}

// Parts are known by their text, so changing one part keeps what was set on the others.
function foodItemKeys(parts) {
    const count = {};
    return parts.map(text => `${text}#${count[text] = (count[text] || 0) + 1}`);
}

function readFoodItems(line, keepOne = false) {
    const mine = ownFoods();
    let parts = splitFoodLine(line, mine);
    if (!parts.length && keepOne && line.trim()) parts = [line.trim()];
    const keys = foodItemKeys(parts);
    foodItems = parts.map((text, i) => makeFoodItem(text, keys[i], mine));
    if (!keys.includes(foodItemOpen)) foodItemOpen = null;
    renderFoodItems();
}

// One row: { key, text, name, choices, pick, amount, units, values, log }.
function makeFoodItem(text, key, mine) {
    const change = foodItemChanges[key] || {};
    const parsed = parseFood(text);
    const ownNumbers = FOOD_KEYS.some(k => parsed[k] != null);
    const choices = ownNumbers ? [] : foodChoices(parsed.name, mine);
    const pick = choices.find(c => c.name === change.pick) || choices[0];
    const item = { key, text, choices, pick };
    if (!pick) {
        const values = change.values || Object.fromEntries(FOOD_KEYS.map(k => [k, parsed[k]]));
        if (ownNumbers && values.calories == null && ['protein', 'fat', 'carbs'].every(k => values[k] != null)) values.calories = Math.round(values.protein * 4 + values.fat * 9 + values.carbs * 4);
        const name = parsed.name || tidyFoodName(text);
        return { ...item, name, values, log: { ...values, name } };
    }
    if (pick.food) {
        const p = commonFoodPortion(pick.food, change.n !== undefined ? { n: change.n, unit: change.unit } : pick);
        const values = Object.fromEntries(FOOD_KEYS.map(k => [k, change.n === null ? null : Math.round(p[k])]));
        return { ...item, name: pick.name, portion: p, n: change.n === null ? null : p.n, unit: p.unit, units: commonFoodUnits(p.food, p.unit), values, log: { ...values, name: commonFoodTitle(p) } };
    }
    const n = change.n !== undefined ? change.n : pick.n || pick.usual || 1;
    const values = pick.recipe ? recipePortion(pick.recipe, n || 0) : Object.fromEntries(FOOD_KEYS.map(k => [k, pick.one[k] == null ? null : Math.round(pick.one[k] * n)]));
    if (n === null) FOOD_KEYS.forEach(k => { values[k] = null; });
    const log = { ...values, name: pick.name };
    if (pick.recipe) log.recipeId = pick.recipe.id;
    if (pick.recipe || pick.usual || n !== 1) log.portions = n;
    return { ...item, name: pick.name, n, unit: 'portion', units: [], values, log };
}

const isFoodItemEmpty = item => FOOD_KEYS.every(k => item.values[k] == null);

function foodItemSub(item) {
    if (!isFoodItemEmpty(item)) return escapeHtml(foodMacrosText(item.values, true));
    return `<b class="food-item-missing">${item.pick ? 'Add an amount' : 'Add calories'}</b>`;
}

function renderFoodItems() {
    const several = foodItems.length > 0;
    const box = document.getElementById('food-items');
    box.classList.toggle('hidden', !several);
    document.getElementById('food-boxes').classList.toggle('hidden', several);
    if (foodPage && foodPage.kind === 'add') document.getElementById('food-list').classList.toggle('hidden', several);
    box.innerHTML = foodItems.map((item, i) => {
        const open = item.key === foodItemOpen;
        const label = item.pick && item.n != null ? amountLabel(item.n, item.unit) : item.pick ? '-' : '';
        return `<div class="food-item${open ? ' open' : ''}" data-item="${i}">
            <div class="food-row">
                <button type="button" class="food-row-main" data-open aria-expanded="${open}"><span class="food-row-name">${escapeHtml(item.name)}</span><span class="food-row-sub">${foodItemSub(item)}</span></button>
                ${label ? `<button type="button" class="food-item-amount" data-open aria-expanded="${open}" aria-label="Change the amount of ${escapeHtml(item.name)}">${label}</button>` : ''}
                <button type="button" class="food-item-x" data-remove aria-label="Remove ${escapeHtml(item.name)}">${ICON_X}</button>
            </div>
            ${open ? foodItemEditorHtml(item) : ''}
        </div>`;
    }).join('');
}

function foodItemEditorHtml(item) {
    if (!item.pick) {
        const labels = { calories: 'Calories', protein: 'Protein (g)', fat: 'Fat (g)', carbs: 'Carbs (g)' };
        return `<div class="food-item-editor food-boxes">${FOOD_KEYS.map(k => `<label>${labels[k]}<input type="number" data-value="${k}" step="any" min="0" inputmode="decimal" placeholder="-" value="${item.values[k] ?? ''}"></label>`).join('')}</div>`;
    }
    return `<div class="food-item-editor">${amountPickerHtml(item.n, item.unit, item.units)}
        ${item.choices.length > 1 ? `<div class="add-ex-pills food-item-choices" role="group" aria-label="Which food">${item.choices.map((c, i) => `<button type="button" class="bg-option add-ex-pill${c === item.pick ? ' selected' : ''}" data-choice="${i}" aria-pressed="${c === item.pick}">${escapeHtml(c.name)}</button>`).join('')}</div>` : ''}
    </div>`;
}

// typing: a box in the row is being typed in, so the row is touched up in
// place instead of drawn again under the keyboard.
function changeFoodItem(i, change, typing = false) {
    const { key, text } = foodItems[i];
    foodItemChanges[key] = { ...foodItemChanges[key], ...change };
    const item = foodItems[i] = makeFoodItem(text, key, ownFoods());
    renderFoodLeft();
    if (!typing) { renderFoodItems(); return; }
    const row = document.querySelector(`#food-items [data-item="${i}"]`);
    row.querySelector('.food-row-sub').innerHTML = foodItemSub(item);
    const amount = row.querySelector('.food-item-amount');
    if (amount) amount.textContent = item.n != null ? amountLabel(item.n, item.unit) : '-';
}

function removeFoodItem(i) {
    const left = foodItems.filter((_, at) => at !== i);
    const changes = left.map(item => foodItemChanges[item.key]);
    const line = document.getElementById('food-line');
    line.value = left.map(item => item.text).join(', ');
    foodItemChanges = Object.fromEntries(foodItemKeys(left.map(item => item.text)).map((key, at) => [key, changes[at]]).filter(c => c[1]));
    foodItemOpen = null;
    if (left.length) { readFoodItems(line.value, true); renderFoodLeft(); } else readFoodLine();
}

function submitFoodItems() {
    // "Done" on the keyboard: put it away first, so the list can be checked.
    if (document.activeElement && document.activeElement.matches('#food-line, #food-items input')) { document.activeElement.blur(); return; }
    const missing = foodItems.findIndex(isFoodItemEmpty);
    if (missing < 0) { logFoods(foodItems.map(item => item.log)); return; }
    const item = foodItems[missing];
    foodItemOpen = item.key;
    renderFoodItems();
    showToast(escapeHtml(`Add ${item.pick ? 'an amount' : 'calories'} for ${item.name}, or remove it.`));
    document.querySelector(`#food-items [data-item="${missing}"] input`).focus();
}

function initFoodItems() {
    const box = document.getElementById('food-items');
    const at = e => Number(e.target.closest('[data-item]').dataset.item);
    box.addEventListener('click', e => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const i = at(e), item = foodItems[i];
        if (btn.hasAttribute('data-remove')) removeFoodItem(i);
        else if (btn.hasAttribute('data-open')) {
            foodItemOpen = foodItemOpen === item.key ? null : item.key;
            renderFoodItems();
        } else if (btn.dataset.unit) {
            const { unit } = btn.dataset;
            changeFoodItem(i, { n: item.n === null ? null : amountInUnit(item.portion, unit), unit });
        } else if (btn.dataset.choice) {
            // Another food keeps the amount only if it can be measured that way.
            const pick = item.choices[btn.dataset.choice];
            const fits = pick.food && item.portion && item.n && commonFoodGrams(pick.food, item.n, item.unit) !== null;
            const { n, unit, ...rest } = foodItemChanges[item.key] || {};
            foodItemChanges[item.key] = rest;
            changeFoodItem(i, { pick: pick.name, ...(fits ? { n: item.n, unit: item.unit } : {}) });
        }
    });
    box.addEventListener('input', e => {
        const i = at(e), item = foodItems[i], v = parseFloat(e.target.value);
        if (e.target.dataset.value) changeFoodItem(i, { values: { ...item.values, [e.target.dataset.value]: v >= 0 ? v : null } }, true);
        else changeFoodItem(i, { n: v > 0 ? v : null, unit: item.unit }, true);
    });
    box.addEventListener('focusin', e => { if (e.target.matches('.food-amount-n')) e.target.select(); });

    const amount = document.getElementById('food-amount');
    amount.addEventListener('input', e => setFoodAmount(parseFloat(e.target.value), foodAmount.unit));
    amount.addEventListener('focusin', e => { if (e.target.matches('.food-amount-n')) e.target.select(); });
    amount.addEventListener('click', e => {
        const btn = e.target.closest('[data-unit]');
        if (!btn || !foodAmount.n) return;
        setFoodAmount(amountInUnit(foodAmount, btn.dataset.unit), btn.dataset.unit);
        renderFoodAmount();
    });
}

// ---- The list under Add Food ----

// Foods logged before, one per name with its latest numbers. weight is how
// often and how lately (an entry counts half as much every two weeks), in all
// and per meal.
function namedFoods() {
    const foods = new Map();
    const today = Date.parse(`${todayStr()}T00:00:00Z`);
    const recipeIds = new Set(getRecipes().map(r => r.id));
    [...getNutrition()].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id).forEach(e => {
        if (!e.name) return;
        const recipe = e.recipeId && recipeIds.has(e.recipeId) ? e.recipeId : null;
        const key = recipe ? `recipe ${recipe}` : e.name.toLowerCase();
        const food = foods.get(key) || { key, recipe, meals: {}, weight: 0 };
        const w = 0.5 ** (Math.max(0, today - Date.parse(`${e.date}T00:00:00Z`)) / 86400000 / 14);
        food.meals[mealName(e.meal)] = (food.meals[mealName(e.meal)] || 0) + w;
        food.weight += w;
        food.last = e;
        foods.set(key, food);
    });
    return foods;
}

// Still just a common food and an amount, and not one's own numbers for it.
function isCommonFood(e) {
    const p = loggedCommonFood(e);
    return !!p && Math.round(p.calories) === Math.round(e.calories);
}

// ---- Your foods: logged before, saved in My Foods, and recipes ----

// All of them, one per name: { key, name, weight, meals, last?, saved?, recipe?,
// one (one portion's numbers), usual (portions), favorite }. A saved food's own
// numbers win over the ones it was last logged with.
function ownFoodList() {
    const recipes = new Map(getRecipes().map(r => [r.id, r]));
    const saved = new Map(getFoods().map(f => [f.name.toLowerCase(), f]));
    const list = [...namedFoods().values()];
    const seen = new Set(list.map(f => f.key));
    const add = key => { if (!seen.has(key)) list.push({ key, recipe: null, meals: {}, weight: 0 }); };
    saved.forEach((f, key) => add(key));
    recipes.forEach(r => { if (!seen.has(`recipe ${r.id}`)) list.push({ key: `recipe ${r.id}`, recipe: r.id, meals: {}, weight: 0 }); });
    return list.map(f => {
        if (f.recipe) {
            const recipe = recipes.get(f.recipe);
            return { ...f, recipe, name: recipe.name, one: recipePortion(recipe, 1), usual: 1, favorite: recipe.favorite === true };
        }
        const mine = saved.get(f.key);
        if (mine) return { ...f, saved: mine, name: mine.name, one: mine, usual: isCommonFood(mine) ? undefined : 1, favorite: mine.favorite === true };
        const portions = f.last.portions || 1;
        return { ...f, name: f.last.name, one: Object.fromEntries(FOOD_KEYS.map(k => [k, f.last[k] == null ? null : f.last[k] / portions])), usual: f.last.portions, favorite: false };
    });
}

// A row of the list: { key, name, n, unit, food?, own?, favorite, sub, log }.
// `food` is a common food and `own` one from ownFoodList(); resultAt() gives the
// same row for another amount.
function ownFoodResult(own, n = null) {
    const { name, one, last, recipe, saved } = own;
    // Logged before without portions, and not saved: its numbers as they were.
    const plain = own.usual === undefined && (n === null || n === 1);
    const count = n ?? (recipe || saved ? 1 : own.usual || 1);
    const same = !recipe && !saved && count === (own.usual || 1);
    const values = same ? last : recipe ? recipePortion(recipe, count)
        : Object.fromEntries(FOOD_KEYS.map(k => [k, one[k] == null ? null : count === 1 ? one[k] : Math.round(one[k] * count)]));
    const label = saved && count === 1 ? saved.serving : plain ? '' : amountLabel(count, 'portion');
    const size = label ? `${label} · ` : '';
    const log = { ...Object.fromEntries(FOOD_KEYS.map(k => [k, values[k]])), name };
    if (!plain) log.portions = count;
    if (recipe) log.recipeId = recipe.id;
    return { key: own.key, name, own, n: count, unit: 'portion', favorite: own.favorite, sub: size + foodMacrosText(values, true), log };
}

function commonFoodResult(food, amount) {
    const p = commonFoodPortion(food, amount);
    const values = Object.fromEntries(FOOD_KEYS.map(k => [k, Math.round(p[k])]));
    // The amount is in the header when it's the one typed, else on the row.
    const size = p.asked && amount.unit && !['each', 'portion'].includes(amount.unit) ? '' : p.unit === 'each' ? `${Math.round(p.grams)} g · ` : `${amountLabel(p.n, p.unit)} · `;
    const counted = p.unit === 'each' && p.n > 1;
    const title = commonFoodTitle(p);
    return { key: `common ${food.name}`, name: counted ? title : food.name, n: p.n, unit: p.unit, food, favorite: isFavoriteFood(title), sub: size + foodMacrosText(values, true), log: { ...values, name: title }, portion: p };
}

// The row with what was picked in it when it was opened.
function resultAt(result, n, unit) {
    if (!result.food) return ownFoodResult(result.own, n);
    const next = commonFoodResult(result.food, { n, unit, food: '' });
    return { ...next, sub: `${amountLabel(next.n, next.unit)} · ${foodMacrosText(next.log, true)}` };
}

// A food as it was logged, as a row (for the star on Edit Food).
function loggedFoodResult(e) {
    const recipe = e.recipeId && getRecipes().find(r => r.id === e.recipeId);
    const key = recipe ? `recipe ${recipe.id}` : (e.name || '').toLowerCase();
    const own = ownFoodList().find(f => f.key === key);
    return own && ownFoodResult(own.recipe || own.saved ? own : { ...own, last: e, name: e.name, usual: e.portions, one: Object.fromEntries(FOOD_KEYS.map(k => [k, e[k] == null ? null : e[k] / (e.portions || 1)])) });
}

// ---- Favorites ----
// `favorite: true` on a saved food or a recipe, only there when on. A star on
// anything else saves it in My Foods first.

const savedFoodNamed = name => getFoods().find(f => f.name.toLowerCase() === name.toLowerCase());
const isFavoriteFood = name => (savedFoodNamed(name) || {}).favorite === true;
let starredHere = new Set(); // saved by a star since the app opened: taking it off again undoes that

function flipFavorite(item) {
    const { favorite, ...rest } = item;
    return favorite ? rest : { ...rest, favorite: true };
}

function toggleStar({ own, log }) {
    if (own && own.recipe) {
        saveRecipes(getRecipes().map(r => (r.id === own.recipe.id ? flipFavorite(r) : r)));
        return;
    }
    const saved = savedFoodNamed(log.name);
    if (!saved) {
        const food = { id: nextFoodId(), name: log.name };
        FOOD_KEYS.forEach(k => { food[k] = roundOrNull(own ? own.one[k] : log[k], 1); });
        starredHere.add(food.id);
        saveFoods([...getFoods(), { ...food, favorite: true }]);
    } else if (saved.favorite && starredHere.has(saved.id)) {
        saveFoods(getFoods().filter(f => f.id !== saved.id));
    } else {
        saveFoods(getFoods().map(f => (f.id === saved.id ? flipFavorite(f) : f)));
    }
}

function starHtml(on, name) {
    return `<button type="button" class="food-star${on ? ' fav-on' : ''}" data-star aria-pressed="${on}" aria-label="Favorite ${escapeHtml(name)}">${ICON_STAR}</button>`;
}

// The star on Edit Food, for anything with a name.
function renderEditedStar() {
    const star = document.getElementById('food-star');
    const result = foodPage && foodPage.kind === 'edit' && foodPage.was.name ? loggedFoodResult(foodPage.was) : null;
    star.classList.toggle('hidden', !result);
    if (!result) return;
    star.innerHTML = ICON_STAR;
    star.classList.toggle('fav-on', result.favorite);
    star.setAttribute('aria-pressed', result.favorite);
    star.setAttribute('aria-label', `Favorite ${result.name}`);
}

// ---- The rows ----

let foodTab = 'usual';   // usual, favorites, foods or recipes
let foodResults = [];    // the rows on screen
let foodRowOpen = null;  // the one opened to pick how much: { key, n, unit, other? }

// Rows the amount means nothing for ("2 cups" of steak) say their own size.
function commonFoodsHeading(amount, results) {
    const measured = amount.unit && !['each', 'portion'].includes(amount.unit) && results.some(r => r.portion.asked);
    return measured ? `Common foods, for ${amountLabel(amount.n, amount.unit)}` : 'Common foods';
}

const isPortionCount = amount => amount.n && amount.n <= 20 && (!amount.unit || amount.unit === 'portion');

function foodResultRow(result, i) {
    const { name } = result;
    const open = !!foodRowOpen && foodRowOpen.key === result.key;
    const shown = open ? openedResult(result) : result;
    return `<div class="food-item${open ? ' open' : ''}" data-row="${i}"><div class="food-row">
        ${result.key ? starHtml(result.favorite, name) : '<span class="food-star"></span>'}
        <button type="button" class="food-row-main" ${result.key ? `data-open aria-expanded="${open}"` : 'data-log'}><span class="food-row-name">${escapeHtml(name)}</span><span class="food-row-sub">${escapeHtml(shown.sub)}</span></button>
        ${open ? '' : `<button type="button" class="food-row-add" data-log aria-label="Log ${escapeHtml(name)}">${ICON_ADD_CIRCLE}</button>`}</div>
        ${open ? foodRowEditorHtml(result) : ''}</div>`;
}

const openedResult = result => (foodRowOpen.n > 0 ? resultAt(result, foodRowOpen.n, foodRowOpen.unit) : { ...result, sub: 'Enter how much.', log: null });

function foodRowEditorHtml(result) {
    const { n, unit, other } = foodRowOpen;
    const { own } = result;
    const picker = result.food ? amountPickerHtml(n, unit, commonFoodUnits(result.food, unit))
        : `<div class="add-ex-pills" role="group" aria-label="Portions">${PORTION_PILLS.map(p => `<button type="button" class="bg-option add-ex-pill${!other && p === n ? ' selected' : ''}" data-count="${p}" aria-pressed="${!other && p === n}">${amountLabel(p, null)}</button>`).join('')}
            <button type="button" class="bg-option add-ex-pill${other ? ' selected' : ''}" data-count="other" aria-pressed="${!!other}">Other</button>
            ${other ? `<input type="number" class="food-amount-n" step="any" min="0" inputmode="decimal" placeholder="-" aria-label="Portions" value="${n > 0 ? Math.round(n * 100) / 100 : ''}">` : ''}</div>`;
    const edit = own && own.recipe ? 'Edit Recipe' : own && own.saved ? 'Edit Food' : 'Save to My Foods';
    return `<div class="food-item-editor">${result.food ? '' : '<div class="food-label">Portions</div>'}${picker}
        <div class="food-actions"><button type="button" class="link-btn food-row-edit" data-edit>${edit}</button><button type="button" class="primary-btn" data-log-open>Log</button></div></div>`;
}

function renderFoodResults() {
    const line = document.getElementById('food-line').value.trim();
    const sections = line ? typedFoodSections(line) : [{ title: null, rows: foodTabRows() }];
    foodResults = sections.flatMap(s => s.rows);
    let i = 0;
    let html = sections.filter(s => s.rows.length).map(s => {
        const rows = s.rows.map(r => foodResultRow(r, i++)).join('');
        return `${s.title === null ? '' : `<div class="add-ex-section">${escapeHtml(s.title)}</div>`}${rows}`;
    }).join('');
    document.getElementById('food-list-head').classList.toggle('hidden', !!line);
    document.querySelectorAll('#food-tabs [data-foods]').forEach(b => {
        const on = b.dataset.foods === foodTab;
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', on);
    });
    document.getElementById('own-food-new').classList.toggle('hidden', foodTab !== 'foods');
    document.getElementById('recipe-new').classList.toggle('hidden', foodTab !== 'recipes');
    if (!html && !line) {
        html = `<p class="add-ex-note">${{
            usual: `What you log for ${mealName(foodMeal).toLowerCase()} shows up here, ready to log again.`,
            favorites: 'Tap the star on a food or recipe to keep it here.',
            foods: 'Foods you save go here, like a protein bar with its numbers off the label.',
            recipes: 'Add what goes in and how many portions it makes, then log a portion with one tap.',
        }[foodTab]}</p>`;
    }
    if (!html && line && !FOOD_KEYS.some(k => foodBoxValue(k) != null)) {
        html = '<p class="add-ex-note">Not on the list yet. Add its calories and it will be next time.</p>';
    }
    // A sync can draw this again while an amount is being typed.
    const typing = document.activeElement && document.activeElement.matches('#food-results input') ? document.activeElement.value : null;
    document.getElementById('food-results').innerHTML = html;
    const input = typing !== null && document.querySelector('#food-results input');
    if (input) { input.value = typing; input.focus({ preventScroll: true }); }
}

// Nothing typed: the picked tab.
function foodTabRows() {
    const all = ownFoodList();
    const byName = (a, b) => b.favorite - a.favorite || a.name.localeCompare(b.name);
    const lately = (a, b) => b.weight - a.weight || a.name.localeCompare(b.name);
    if (foodTab === 'favorites') return all.filter(f => f.favorite).sort(lately).map(f => ownFoodResult(f));
    if (foodTab === 'foods') return all.filter(f => f.saved).sort(byName).map(f => ownFoodResult(f));
    if (foodTab === 'recipes') return all.filter(f => f.recipe).sort(byName).map(f => ownFoodResult(f));

    const meal = mealName(foodMeal);
    const rows = all.filter(f => f.meals[meal]).sort((a, b) => b.meals[meal] - a.meals[meal]).slice(0, 12).map(f => ownFoodResult(f));
    // Meals logged before foods had names: by date, until there are enough named ones.
    const seen = new Set();
    [...getNutrition()].filter(e => !e.name && mealName(e.meal) === meal).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).forEach(e => {
        const text = foodMacrosText(e, true);
        if (rows.length >= 5 || seen.has(text)) return;
        seen.add(text);
        rows.push({ name: foodDayTitle(e.date), sub: text, log: Object.fromEntries(FOOD_KEYS.map(k => [k, e[k]])) });
    });
    return rows;
}

function typedFoodSections(line) {
    const parsed = parseFood(line);
    const hasNumbers = FOOD_KEYS.some(k => parsed[k] != null);
    const amount = parseAmount(parsed.name);
    const all = foodTokens(parsed.name), tokens = foodTokens(amount.food);
    const score = name => foodMatchScore(all, foodTokens(name)) * 2 || foodMatchScore(tokens, foodTokens(name));
    const own = tokens.length ? ownFoodList().map(f => ({ score: score(f.name), f }))
        .filter(r => r.score).sort((a, b) => b.score - a.score || b.f.weight - a.f.weight).slice(0, 6)
        .map(({ f }) => ownFoodResult(f, (f.recipe || f.saved) && isPortionCount(amount) ? amount.n : null)) : [];
    // With its own calories typed in, a list of other foods is only noise.
    const common = hasNumbers ? [] : searchCommonFoods(amount.food, 8).map(f => commonFoodResult(f, amount));
    // A starred common food is already there with its star.
    const shown = new Set(common.map(r => r.favorite && r.log.name));
    const sections = [{ title: 'Your foods', rows: own.filter(r => !shown.has(r.name)) }, { title: commonFoodsHeading(amount, common), rows: common }];
    // "6 oz chicken": the foods that can be measured come first.
    return amount.n && amount.unit && !own.some(r => foodMatchScore(all, foodTokens(r.name))) ? sections.reverse() : sections;
}

function initFoodList() {
    document.getElementById('food-tabs').addEventListener('click', e => {
        const btn = e.target.closest('[data-foods]');
        if (!btn) return;
        foodTab = btn.dataset.foods;
        foodRowOpen = null;
        renderFoodResults();
    });
    const box = document.getElementById('food-results');
    box.addEventListener('click', e => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const i = btn.closest('[data-row]').dataset.row;
        const result = foodResults[i];
        const redraw = focus => {
            renderFoodResults();
            const el = document.querySelector(`#food-results [data-row="${i}"] ${focus}`);
            if (el) el.focus({ preventScroll: true });
        };
        if (btn.hasAttribute('data-log')) logFood(result.log);
        else if (btn.hasAttribute('data-star')) {
            toggleStar(result);
            redraw('[data-star]');
        } else if (btn.hasAttribute('data-open')) {
            const open = foodRowOpen && foodRowOpen.key === result.key;
            foodRowOpen = open ? null : { key: result.key, n: result.n, unit: result.unit, other: !result.food && !PORTION_PILLS.includes(result.n) };
            redraw('[data-open]');
            // Not under the tab bar.
            if (!open) document.querySelector('#food-results .food-item.open').scrollIntoView({ block: 'nearest' });
        } else if (btn.dataset.count === 'other') {
            foodRowOpen.other = true;
            redraw('input');
            document.querySelector('#food-results input').select();
        } else if (btn.dataset.count) {
            foodRowOpen = { ...foodRowOpen, n: Number(btn.dataset.count), other: false };
            redraw(`[data-count="${btn.dataset.count}"]`);
        } else if (btn.dataset.unit) {
            const { unit } = btn.dataset;
            const p = foodRowOpen.n > 0 ? commonFoodPortion(result.food, { n: foodRowOpen.n, unit: foodRowOpen.unit, food: '' }) : null;
            foodRowOpen = { ...foodRowOpen, n: p ? amountInUnit(p, unit) : null, unit };
            redraw(`[data-unit="${unit}"]`);
        } else if (btn.hasAttribute('data-edit')) {
            if (result.own && result.own.recipe) openRecipePage(result.own.recipe);
            else openOwnFoodPage(result);
        } else if (btn.hasAttribute('data-log-open')) {
            const { log } = openedResult(result);
            if (log) logFood(log);
            else { showToast('Enter how much.'); document.querySelector('#food-results input').focus(); }
        }
    });
    // Touched up in place, so the box being typed in stays.
    box.addEventListener('input', e => {
        const row = e.target.closest('[data-row]');
        const n = parseFloat(e.target.value);
        foodRowOpen.n = n > 0 ? n : null;
        row.querySelector('.food-row-sub').textContent = openedResult(foodResults[row.dataset.row]).sub;
    });
    box.addEventListener('focusin', e => { if (e.target.matches('input')) e.target.select(); });
    // "Done" on the keyboard puts it away, so the numbers can be checked first.
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.target.blur(); } });
}

// ---- New Food / Edit Food in My Foods ----

let ownFoodDraft = null; // { id?, favorite? } of the one being made or changed
let ownFoodBefore = '';  // what the page said when it was opened, to notice changes

const ownFoodText = () => JSON.stringify(['name', 'serving', ...FOOD_KEYS].map(k => document.getElementById(`own-food-${k}`).value.trim()));

// With a row: that saved food, or a new one with what's known of it.
function openOwnFoodPage(result) {
    const saved = result && (result.own ? result.own.saved : savedFoodNamed(result.log.name));
    const from = saved || (result ? { name: result.own ? result.own.name : result.log.name, ...(result.own ? result.own.one : result.log) } : {});
    ownFoodDraft = saved ? { id: saved.id, favorite: saved.favorite } : {};
    document.getElementById('own-food-title').textContent = saved ? 'Edit Food' : 'New Food';
    document.getElementById('own-food-name').value = from.name || '';
    document.getElementById('own-food-serving').value = from.serving || '';
    FOOD_KEYS.forEach(k => { document.getElementById(`own-food-${k}`).value = roundOrNull(from[k], 1) ?? ''; });
    document.getElementById('own-food-delete').classList.toggle('hidden', !saved);
    ownFoodBefore = ownFoodText();
    showFoodPage('own-food-page');
}

function closeOwnFoodPage() {
    ownFoodDraft = null;
    if (document.activeElement) document.activeElement.blur();
    showFoodPage('food-page');
    renderFoodResults();
}

// Back on Add Food, on the tab it was saved in, opened to say how much.
function showSavedIn(tab, key) {
    document.getElementById('food-line').value = '';
    readFoodLine();
    foodTab = tab;
    foodRowOpen = { key, n: 1, unit: 'portion', other: false };
}

function saveOwnFood() {
    const value = k => document.getElementById(`own-food-${k}`).value;
    const name = tidyFoodName(value('name'));
    if (!name) { flagField('own-food-name', 'Give the food a name.'); return; }
    const values = Object.fromEntries(FOOD_KEYS.map(k => [k, parseFloat(value(k)) >= 0 ? parseFloat(value(k)) : null]));
    if (FOOD_KEYS.every(k => values[k] === null)) { flagField('own-food-calories', 'Enter calories or at least one macro.'); return; }
    if (values.calories === null && ['protein', 'fat', 'carbs'].every(k => values[k] !== null)) values.calories = Math.round(values.protein * 4 + values.fat * 9 + values.carbs * 4);
    const foods = getFoods();
    if (foods.some(f => f.id !== ownFoodDraft.id && f.name.toLowerCase() === name.toLowerCase())) { flagField('own-food-name', 'You already have a food with that name.'); return; }
    const was = foods.find(f => f.id === ownFoodDraft.id);
    const { serving, ...rest } = was || {};
    const food = { ...rest, id: ownFoodDraft.id ?? nextFoodId(), name, ...values };
    if (value('serving').trim()) food.serving = value('serving').trim();
    starredHere.delete(food.id);
    saveFoods(was ? foods.map(f => (f.id === food.id ? food : f)) : [...foods, food]);
    showSavedIn('foods', name.toLowerCase());
    closeOwnFoodPage();
    showToast(`Saved ${escapeHtml(name)}`);
}

async function cancelOwnFood() {
    const draft = ownFoodDraft;
    if (ownFoodText() !== ownFoodBefore && !await confirmSheet('Leave without saving?', 'This food has changes that aren\'t saved.', 'Leave')) return;
    if (ownFoodDraft === draft) closeOwnFoodPage();
}

function deleteOwnFood() {
    const { id } = ownFoodDraft;
    const { name } = getFoods().find(f => f.id === id) || { name: 'food' };
    closeOwnFoodPage();
    deleteWithUndo({ get: getFoods, save: saveFoods, id, message: `Deleted ${name}`, after: () => { if (foodPage && foodPage.kind === 'add') renderFoodResults(); } });
}

// ---- Recipes ----

let recipeDraft = null; // the recipe being made or changed: { id?, name, portions, ingredients }
let recipeBefore = '';  // the same as text when it was opened, to notice changes
let ingredientIndex = null; // the one being changed; null = adding

function openRecipePage(recipe, name = '') {
    recipeDraft = recipe ? JSON.parse(JSON.stringify(recipe)) : { name, portions: 1, ingredients: [] };
    recipeDraft.ingredients = recipeDraft.ingredients || [];
    document.getElementById('recipe-title').textContent = recipe ? 'Edit Recipe' : 'New Recipe';
    document.getElementById('recipe-name').value = recipeDraft.name;
    document.getElementById('recipe-portions').value = recipeDraft.portions;
    document.getElementById('recipe-delete').classList.toggle('hidden', !recipe);
    recipeBefore = JSON.stringify(recipeDraft);
    renderRecipePage();
    showFoodPage('recipe-page');
}

function closeRecipePage() {
    recipeDraft = null;
    if (document.activeElement) document.activeElement.blur();
    showFoodPage('food-page');
    renderFoodResults();
}

function renderRecipePage() {
    const { ingredients, portions } = recipeDraft;
    document.getElementById('recipe-ingredients').innerHTML = ingredients.map((x, i) => `<button type="button" class="food-row" data-ingredient="${i}">
        <span class="food-row-main"><span class="food-row-name">${escapeHtml(x.name)}</span><span class="food-row-sub">${foodMacrosText(x)}</span></span>
        <span class="food-row-amount"><b>${escapeHtml(x.amount || '')}</b>${x.calories != null ? `<span class="food-row-sub">${Math.round(x.calories)} cal</span>` : ''}</span></button>`).join('');
    document.getElementById('recipe-minus').disabled = portions <= 1;
    const one = document.getElementById('recipe-one');
    one.classList.toggle('hidden', !ingredients.length);
    const p = recipePortion(recipeDraft, 1);
    one.innerHTML = `<div class="food-row-main"><b>1 portion</b><span class="food-row-sub">${foodMacrosText(p)}</span></div>${p.calories != null ? `<span class="food-row-cal">${p.calories} <small>cal</small></span>` : ''}`;
}

function setRecipePortions(n) {
    recipeDraft.portions = Math.min(99, Math.max(1, Math.round(n) || 1));
    document.getElementById('recipe-portions').value = recipeDraft.portions;
    renderRecipePage();
}

function saveRecipeDraft() {
    const name = tidyFoodName(document.getElementById('recipe-name').value);
    if (!name) { flagField('recipe-name', 'Give the recipe a name.'); return; }
    if (!recipeDraft.ingredients.length) { showToast('Add at least one ingredient.'); return; }
    const recipes = getRecipes();
    if (recipes.some(r => r.id !== recipeDraft.id && r.name.toLowerCase() === name.toLowerCase())) { flagField('recipe-name', 'You already have a recipe with that name.'); return; }
    const recipe = { ...recipeDraft, id: recipeDraft.id ?? nextFoodId(), name };
    saveRecipes(recipes.some(r => r.id === recipe.id) ? recipes.map(r => (r.id === recipe.id ? recipe : r)) : [...recipes, recipe]);
    showSavedIn('recipes', `recipe ${recipe.id}`);
    closeRecipePage();
    showToast(`Saved ${escapeHtml(name)}`);
}

async function cancelRecipe() {
    recipeDraft.name = document.getElementById('recipe-name').value;
    const draft = recipeDraft;
    if (JSON.stringify(draft) !== recipeBefore && !await confirmSheet('Leave without saving?', 'This recipe has changes that aren\'t saved.', 'Leave')) return;
    if (recipeDraft === draft) closeRecipePage();
}

function deleteRecipe() {
    const { id, name } = recipeDraft;
    closeRecipePage();
    deleteWithUndo({ get: getRecipes, save: saveRecipes, id, message: `Deleted ${name}`, after: () => { if (foodPage && foodPage.kind === 'add') renderFoodResults(); } });
}

// ---- Add Ingredient ----

let ingredientResults = [];
let ingredientItems = []; // several on one line, else empty

function openIngredientPage(index = null) {
    ingredientIndex = index;
    const x = index === null ? null : recipeDraft.ingredients[index];
    document.getElementById('ingredient-title').textContent = x ? 'Edit Ingredient' : 'Add Ingredients';
    document.getElementById('ingredient-remove').classList.toggle('hidden', !x);
    const line = document.getElementById('ingredient-line');
    line.value = x ? ingredientLine(x) : '';
    showFoodPage('ingredient-page');
    renderIngredientResults();
    if (!x) line.focus();
}

// An ingredient as it could have been typed, so it can be changed the same way.
function ingredientLine(x) {
    const text = [x.amount, x.name].filter(Boolean).join(' ');
    if (commonFoods.some(f => f.name === x.name)) return text;
    const words = { calories: 'cal', protein: 'protein', fat: 'fat', carbs: 'carbs' };
    return [text, ...FOOD_KEYS.filter(k => x[k] != null).map(k => `${x[k]} ${words[k]}`)].join(' ');
}

function renderIngredientResults() {
    const line = document.getElementById('ingredient-line').value.trim();
    if (renderIngredientItems(line)) return;
    const parsed = parseFood(line);
    const amount = parseAmount(parsed.name);
    const values = item => Object.fromEntries(FOOD_KEYS.map(k => [k, roundOrNull(item[k], 1)]));
    const sections = [];
    if (FOOD_KEYS.some(k => parsed[k] != null)) {
        // Its own numbers: "protein pasta 800 cal 56 protein"
        const name = tidyFoodName(amount.food) || 'Ingredient';
        if (parsed.calories === null && ['protein', 'fat', 'carbs'].every(k => parsed[k] != null)) parsed.calories = Math.round(parsed.protein * 4 + parsed.fat * 9 + parsed.carbs * 4);
        sections.push({ title: null, rows: [{ name: `Add "${name}"`, sub: foodMacrosText(parsed, true), add: { name, amount: amount.n ? amountLabel(amount.n, amount.unit) : '', ...values(parsed) } }] });
    } else {
        const common = searchCommonFoods(amount.food, 12).map(f => commonFoodResult(f, amount));
        sections.push({
            title: commonFoodsHeading(amount, common),
            rows: common.map(r => ({ name: r.name, sub: r.sub, add: { name: r.portion.food.name, amount: amountLabel(r.portion.n, r.portion.unit), ...values(r.portion) } })),
        });
        const tokens = foodTokens(amount.food);
        if (tokens.length && (!amount.n || isPortionCount(amount))) {
            const n = amount.n || 1;
            sections.push({
                title: 'Your foods',
                rows: ownFoodList().filter(f => !f.recipe && foodMatchScore(tokens, foodTokens(f.name))).sort((a, b) => b.weight - a.weight).slice(0, 6).map(f => {
                    const item = Object.fromEntries(FOOD_KEYS.map(k => [k, f.one[k] == null ? null : f.one[k] * n]));
                    const label = `${formatAmountNumber(n)} serving${n > 1 ? 's' : ''}`;
                    return { name: f.name, sub: `${label} · ${foodMacrosText(item, true)}`, add: { name: f.name, amount: label, ...values(item) } };
                }),
            });
        }
    }
    ingredientResults = sections.flatMap(s => s.rows);
    let i = 0;
    let html = sections.filter(s => s.rows.length).map(s => `${s.title ? `<div class="add-ex-section">${escapeHtml(s.title)}</div>` : ''}${s.rows.map(r => `<button type="button" class="food-row" data-add="${i++}">
        <span class="food-row-main"><span class="food-row-name">${escapeHtml(r.name)}</span><span class="food-row-sub">${escapeHtml(r.sub)}</span></span>${ICON_ADD_CIRCLE}</button>`).join('')}`).join('');
    if (!html) {
        html = `<p class="add-ex-note">${line ? 'Not on the list. Add its calories, like protein pasta 800 cal 56 protein.' : 'Type or say how much and what, like 2 lb chicken, 5 cups cooked rice.'}</p>`;
    }
    document.getElementById('ingredient-results').innerHTML = html;
}

// "2 lb chicken, 5 cups rice": all of them at once. One it doesn't know stays in
// the line, for its calories.
function renderIngredientItems(line) {
    const mine = ownFoods();
    const parts = ingredientIndex === null ? splitFoodLine(line, mine) : [];
    const keys = foodItemKeys(parts);
    ingredientItems = parts.map((text, i) => makeFoodItem(text, `ingredient ${keys[i]}`, mine));
    if (!parts.length) return false;
    ingredientResults = [];
    const known = ingredientItems.filter(item => !isFoodItemEmpty(item));
    document.getElementById('ingredient-results').innerHTML = `${ingredientItems.map(item => `<div class="food-row">
        <span class="food-row-main"><span class="food-row-name">${escapeHtml(item.name)}</span><span class="food-row-sub">${isFoodItemEmpty(item) ? '<b class="food-item-missing">Add its calories, like 240 cal</b>' : escapeHtml(foodMacrosText(item.values, true))}</span></span>
        <span class="food-row-amount"><b>${escapeHtml(ingredientFromItem(item).amount)}</b></span></div>`).join('')}
        ${known.length ? `<button type="button" class="primary-btn" id="ingredient-add-all">Add ${known.length} Ingredient${known.length > 1 ? 's' : ''}</button>` : ''}`;
    return true;
}

function ingredientFromItem(item) {
    const round = v => Object.fromEntries(FOOD_KEYS.map(k => [k, roundOrNull(v[k], 1)]));
    if (item.portion) return { name: item.portion.food.name, amount: amountLabel(item.portion.n, item.portion.unit), ...round(item.portion) };
    if (item.pick) return { name: item.name, amount: `${formatAmountNumber(item.n)} serving${item.n > 1 ? 's' : ''}`, ...round(item.values) };
    const { n, unit, food } = parseAmount(item.name);
    return { name: tidyFoodName(food) || item.name, amount: n ? amountLabel(n, unit) : '', ...round(item.values) };
}

function addAllIngredients() {
    const missing = ingredientItems.filter(isFoodItemEmpty);
    const known = ingredientItems.filter(item => !isFoodItemEmpty(item)).map(ingredientFromItem);
    recipeDraft.ingredients.push(...known);
    if (!missing.length) { closeIngredientPage(); return; }
    const line = document.getElementById('ingredient-line');
    line.value = missing.map(item => item.text).join(', ');
    renderIngredientResults();
    showToast(escapeHtml(`Added ${known.length}. ${missing[0].name} needs its calories.`));
    line.focus();
}

function closeIngredientPage() {
    if (document.activeElement) document.activeElement.blur();
    renderRecipePage();
    showFoodPage('recipe-page');
}

function addIngredient(item) {
    if (ingredientIndex === null) recipeDraft.ingredients.push(item);
    else recipeDraft.ingredients[ingredientIndex] = item;
    closeIngredientPage();
}

// ---- Taps ----

function initFoodPages() {
    const on = (id, type, handler) => document.getElementById(id).addEventListener(type, handler);

    // Day page
    on('food-prev', 'click', () => stepFoodDay(-1));
    on('food-next', 'click', () => stepFoodDay(1));
    wireDateOverlay(document.getElementById('food-date'));
    on('food-date', 'change', e => { if (e.target.value) moveFoodDay(e.target.value); else renderFoodDay(); });
    on('food-add-btn', 'click', () => openFoodPage({ kind: 'add' }));
    on('food-day-list', 'click', e => {
        const row = e.target.closest('[data-food]');
        const was = row && getNutrition().find(x => String(x.id) === row.dataset.food);
        if (was) openFoodPage({ kind: 'edit', id: was.id, was: { ...was } });
    });
    // Swipe left / right to change day, like the calendar.
    let startX = null, startY = null;
    on('food-day', 'touchstart', e => {
        startX = e.touches.length === 1 && !e.target.closest('input') ? e.touches[0].clientX : null;
        startY = e.touches[0].clientY;
    }, { passive: true });
    on('food-day', 'touchend', e => {
        if (startX === null) return;
        const dx = e.changedTouches[0].clientX - startX, dy = e.changedTouches[0].clientY - startY;
        startX = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) stepFoodDay(dx < 0 ? 1 : -1);
    });

    // Bodyweight
    on('bw-edit', 'click', () => {
        const entry = dayWeighIn(shownFoodDay());
        if (!entry) return;
        bwEditing = true;
        renderBodyweightRow();
        const input = document.getElementById('bw-weight');
        input.value = entry.weight;
        input.focus();
        input.select();
    });
    on('log-weight-form', 'submit', e => {
        e.preventDefault();
        const weight = parseFloat(document.getElementById('bw-weight').value);
        if (!(weight > 0)) { flagField('bw-weight', 'Enter your weight.'); return; }
        saveDayWeight(weight);
    });
    // Tapped away without changing it: back to the plain number.
    on('bw-weight', 'blur', () => {
        const entry = dayWeighIn(shownFoodDay());
        if (!bwEditing || !entry || parseFloat(document.getElementById('bw-weight').value) !== entry.weight) return;
        bwEditing = false;
        document.getElementById('bw-weight').value = '';
        renderBodyweightRow();
    });

    // Add Food / Edit Food
    on('food-cancel', 'click', closeFoodPage);
    on('nutrition-meal-picker', 'click', e => {
        const btn = e.target.closest('[data-meal]');
        if (!btn) return;
        foodMealPicked = true;
        setFoodMeal(btn.dataset.meal);
        foodRowOpen = null;
        if (foodPage.kind === 'add') renderFoodResults();
    });
    initFoodItems();
    on('food-line', 'input', () => { if (foodPage.kind === 'add') readFoodLine(); });
    FOOD_KEYS.forEach(k => foodBox(k).addEventListener('input', () => {
        if (foodBox(k).value === '') foodBoxesTyped.delete(k); else foodBoxesTyped.add(k);
        if (foodPage.kind !== 'add') return;
        fillFoodCalories(parseFood(document.getElementById('food-line').value));
        renderFoodLeft();
    }));
    on('log-nutrition-form', 'submit', e => { e.preventDefault(); submitFoodPage(); });
    on('food-delete', 'click', deleteEditedFood);
    on('food-portion-pills', 'click', e => {
        const btn = e.target.closest('[data-portions]');
        if (!btn) return;
        if (btn.dataset.portions !== 'other') { setFoodPortions(Number(btn.dataset.portions)); return; }
        const input = document.getElementById('food-portions-other');
        input.value = foodPage.portions || '';
        setFoodPortions(foodPage.portions, true);
        input.focus();
        input.select();
    });
    on('food-portions-other', 'input', e => setFoodPortions(parseFloat(e.target.value), true));
    on('food-star', 'click', () => {
        toggleStar(loggedFoodResult(foodPage.was));
        renderEditedStar();
    });
    initFoodList();

    // My Foods
    on('own-food-new', 'click', () => openOwnFoodPage(null));
    on('own-food-cancel', 'click', cancelOwnFood);
    on('own-food-form', 'submit', e => { e.preventDefault(); saveOwnFood(); });
    on('own-food-delete', 'click', deleteOwnFood);

    // Recipes
    on('recipe-new', 'click', () => openRecipePage(null));
    on('recipe-cancel', 'click', cancelRecipe);
    on('recipe-form', 'submit', e => { e.preventDefault(); if (document.activeElement) document.activeElement.blur(); });
    on('recipe-save', 'click', saveRecipeDraft);
    on('recipe-delete', 'click', deleteRecipe);
    on('recipe-minus', 'click', () => setRecipePortions(recipeDraft.portions - 1));
    on('recipe-plus', 'click', () => setRecipePortions(recipeDraft.portions + 1));
    on('recipe-portions', 'focus', e => e.target.select());
    on('recipe-portions', 'change', e => setRecipePortions(parseFloat(e.target.value)));
    on('recipe-add-ingredient', 'click', () => openIngredientPage());
    on('recipe-ingredients', 'click', e => {
        const row = e.target.closest('[data-ingredient]');
        if (row) openIngredientPage(Number(row.dataset.ingredient));
    });
    on('ingredient-cancel', 'click', closeIngredientPage);
    on('ingredient-line', 'input', renderIngredientResults);
    // "Done" on the keyboard: add it when there's nothing to choose between.
    on('ingredient-form', 'submit', e => {
        e.preventDefault();
        if (ingredientResults.length === 1) addIngredient(ingredientResults[0].add);
        else document.getElementById('ingredient-line').blur();
    });
    on('ingredient-remove', 'click', () => { recipeDraft.ingredients.splice(ingredientIndex, 1); closeIngredientPage(); });
    on('ingredient-results', 'click', e => {
        const row = e.target.closest('[data-add]');
        if (row) addIngredient(ingredientResults[row.dataset.add].add);
        else if (e.target.closest('#ingredient-add-all')) addAllIngredients();
    });
}
