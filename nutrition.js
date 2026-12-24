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
// macro word or a weight follows, so "two eggs" and "seven layer dip" stay words.
function foodWordsToDigits(text) {
    const word = Object.keys({ ...FOOD_ONES, ...FOOD_TENS }).join('|');
    const unit = FOOD_KEYS.map(k => FOOD_WORDS_AFTER_BARE_NUMBER[k]).join('|');
    const re = new RegExp(`\\b((?:(?:${word}|hundred|thousand)(?:[\\s-]+(?:and\\s+)?)?)+)(?=\\s*(?:(?:g|grams?)?\\s*(?:of\\s+)?(?:${unit})|grams?|ounces?|pounds?)\\b)`, 'gi');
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
    if (t.toLowerCase() === 'half and half') return { n: null, unit: null, food: t };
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
    return String(roundAmount(n));
}

// Two decimals, but a small amount never becomes nothing (1 g in cups).
const roundPortions = n => Math.round(n * 10000) / 10000 || roundAmount(n); // 5 g of a big portion is still something
function roundAmount(n) { return Math.round(n * 100) / 100 || Number(n.toPrecision(1)); }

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
const FOOD_MEANT = { toast: 'White bread', cheese: 'Cheddar cheese' }; // not French toast, not cottage cheese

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

// "Greek yogurt, plain, nonfat": words after a comma that only describe the food.
const FOOD_DETAIL = /^(?:(?:no|without)\s.+|(?:(?:plain|(?:non|low|full|reduced)[\s-]?fat|fat[\s-]free|white|cooked|raw|uncooked|dry|dried|drained|grilled|baked|roasted|boiled|fried|steamed|scrambled|smoked|skinless|boneless|lean|extra|unsweetened|sweetened|salted|unsalted|low|sodium|sugar[\s-]free|organic|fresh|frozen|chopped|diced|sliced|shredded|mashed|ripe|large|medium|small|and)(?:\s+|$))+)$/i;
const withoutDetails = text => text.split(',').filter((part, i) => !i || !FOOD_DETAIL.test(part.trim())).join(',');

// Common foods for a typed line: those the amount can measure come first ("1
// can black beans" is the canned ones), and in a recipe raw meat before cooked,
// since that's how it's weighed.
function commonFoodsFor(amount, limit, raw = false) {
    let found = searchCommonFoods(amount.food, 30);
    if (!found.length) found = searchCommonFoods(withoutDetails(amount.food), 30);
    const fits = food => !amount.n || !amount.unit || commonFoodGrams(food, amount.n, amount.unit) !== null;
    found = [...found.filter(fits), ...found.filter(f => !fits(f))];
    const rawOne = raw && amount.unit in AMOUNT_WEIGHTS && found[0] && / cooked$/.test(found[0].name) && !/\b(?:cooked|grilled|roasted|baked|fried|boiled)\b/i.test(amount.food)
        && commonFoods.find(f => f.name === found[0].name.replace(/ cooked$/, ' raw'));
    if (rawOne) found = [rawOne, ...found.filter(f => f !== rawOne)];
    return found.slice(0, limit);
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

// "1850 g", "4 lb 3 oz" or just "1850" as grams, or null. A small bare number
// ("4") is likelier pounds, so its unit is asked for.
function readWeight(text) {
    const t = (text || '').trim().replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
    if (/^\d+(?:\.\d+)?$/.test(t)) return t >= 50 ? Number(t) : null;
    const parts = t.replace(/([a-z]\.?)\s*(?:,|and\b)?\s*(?=[\d½¼¾⅓⅔.])/gi, '$1|').split('|').map(weightAmount);
    return parts.every(Boolean) ? parts.reduce((sum, p) => sum + p.n * AMOUNT_WEIGHTS[p.unit], 0) : null;
}

// Grams in one portion of a recipe that was weighed after cooking, else null.
function recipePortionGrams(recipe) {
    const grams = readWeight(recipe.cookedWeight);
    return grams ? grams / (recipe.portions || 1) : null;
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

// A meal's foods under its name, with what they add up to. A meal typed in as
// numbers only is its own name.
function foodMealHtml(meal, foods) {
    if (!foods.length) return '';
    const total = foodTotals(foods);
    const sums = foods.length > 1 ? [total.calories != null ? `${Math.round(total.calories)} cal` : '', total.protein != null ? `${Math.round(total.protein)}g protein` : ''].filter(Boolean).join(' · ') : '';
    const head = foods.length === 1 && !foods[0].name ? '' : `<div class="food-meal"><h3>${mealName(meal)}</h3><span>${sums}</span></div>`;
    return head + foods.map(e => {
        const portions = e.portions != null ? escapeHtml(e.amount || amountLabel(e.portions, 'portion')) : '';
        const sub = [portions, foodMacrosText(e)].filter(Boolean).join(' · ');
        return `<button type="button" class="food-row" data-food="${e.id}">
            <span class="food-row-main"><span class="food-row-name">${escapeHtml(e.name || mealName(e.meal))}</span>${sub ? `<span class="food-row-sub">${sub}</span>` : ''}</span>
            ${e.calories != null ? `<span class="food-row-cal">${Math.round(e.calories)} <small>cal</small></span>` : ''}</button>`;
    }).join('');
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
    document.getElementById('food-day-list').innerHTML = FOOD_MEALS.map(meal => foodMealHtml(meal, foods.filter(e => (e.meal || null) === meal))).join('') + usualMealsHtml();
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
    starredHere = new Map();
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
    foodNumbersOpen = false;
    foodBoxesStay = false;
    copyPinned = null;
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
    portions.classList.toggle('hidden', !edit || edit.portions == null || !!loggedWeight(edit));
    if (edit && edit.portions != null) setFoodPortions(edit.portions);
    foodAmount = edit && (loggedCommonFood(edit) || loggedWeight(edit));
    renderFoodAmount();
    document.getElementById('food-page').style.minHeight = '';
    showFoodPage('food-page');
    setFoodMeal(edit ? edit.meal : likelyMeal(shownFoodDay()));
    if (!edit) { renderFoodLeft(); renderFoodResults(); } else syncFoodBoxes();
}

// Brings what's being typed in to the top, so what goes with it isn't under the
// keyboard. The room that takes stays until the page is closed: taking it away
// while a row is being tapped would move the row.
function liftAboveKeyboard(el) {
    const main = document.querySelector('main'), page = document.getElementById('food-page');
    const top = x => x.getBoundingClientRect().top;
    page.style.minHeight = `${main.clientHeight + top(el) - top(page)}px`;
    main.scrollTop += top(el) - top(main) - 8;
}

// The row just opened, all of it: not under the tab bar or a message.
function showOpenRow() {
    const row = document.querySelector('#food-results .food-item.open'), main = document.querySelector('main');
    if (!row || row.contains(document.activeElement) && document.activeElement.matches('input')) return;
    const over = row.getBoundingClientRect().bottom - (main.getBoundingClientRect().bottom - 64);
    if (over > 0) main.scrollTop += Math.min(over, row.getBoundingClientRect().top - main.getBoundingClientRect().top - 8);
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

// The four boxes are for a food with its own numbers: they show once the line
// has some or nothing on the list fits it, for a whole day, or by the link.
let foodNumbersOpen = false;
let foodBoxesStay = false; // shown for a line that fits nothing: they stay while it's typed on
function syncFoodBoxes() {
    if (!foodPage) return;
    const add = foodPage.kind === 'add';
    const line = document.getElementById('food-line').value.trim();
    if (!line) foodBoxesStay = false;
    else if (line.length > 2 && !foodResults.length) foodBoxesStay = true;
    const show = !add || foodMeal === null || foodNumbersOpen || foodBoxesStay || FOOD_KEYS.some(k => foodBox(k).value !== '');
    const several = foodItems.length > 0;
    document.getElementById('food-boxes').classList.toggle('hidden', several || !show);
    document.getElementById('food-submit').classList.toggle('hidden', !several && !show);
    document.getElementById('food-numbers').classList.toggle('hidden', several || show);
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
    syncFoodBoxes();
}

// Adds foods to the day on screen, goes back to it and offers Undo.
function logFoods(list) {
    const entries = list.map(fields => {
        const entry = { id: nextFoodId(), date: shownFoodDay(), meal: foodMeal };
        FOOD_KEYS.forEach(k => { entry[k] = roundOrNull(fields[k], 1); });
        ['name', 'portions', 'amount', 'recipeId'].forEach(k => { if (fields[k]) entry[k] = fields[k]; });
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
        if (empty && document.activeElement === line && (line.value.trim() || document.getElementById('food-boxes').classList.contains('hidden'))) { line.blur(); return; }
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
        if (portions !== null && portions !== e.portions) {
            // "2 bars" is now "3 bars", if it's still counted that way.
            const like = loggedFoodResult(foodPage.was);
            delete next.amount;
            Object.assign(next, portionsAs(portions, foodAmount ? amountLabel(foodAmount.n, foodAmount.unit) : e.amount && like ? ownAmountLabel(like.own, portions, 'portion') : amountLabel(portions, 'portion')));
        } else if (foodAmount && foodAmount.perPortion) next.amount = amountLabel(foodAmount.n, foodAmount.unit);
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
    if (other && !typing) input.value = roundAmount(n);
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

// Or, for one logged by weight ("250 g" of a recipe), that weight and the grams
// in one of its portions, as it was that day.
function loggedWeight(e) {
    const weight = e.portions > 0 ? weightAmount(e.amount) : null;
    return weight && { ...weight, perPortion: weight.n * AMOUNT_WEIGHTS[weight.unit] / e.portions };
}

// "2 [each] oz g": a number box and its measures, for here and the list below.
// An own food is counted in portions, so it has no measures to pick.
function amountPickerHtml(n, unit, units) {
    return `<div class="food-amount">
        <input type="number" class="food-amount-n" step="any" min="0" inputmode="decimal" placeholder="-" aria-label="Amount" value="${n > 0 ? roundAmount(n) : ''}">
        ${units.length ? `<div class="add-ex-pills" role="group" aria-label="Measure">${units.map(u => `<button type="button" class="bg-option add-ex-pill${u === unit ? ' selected' : ''}" data-unit="${u}" aria-pressed="${u === unit}">${u}</button>`).join('')}</div>` : '<span class="food-amount-word">portions</span>'}
    </div>`;
}

// The same amount in another measure: 2 slices -> 64 g.
function amountInUnit(p, unit) {
    const n = p.grams / commonFoodGrams(p.food, 1, unit);
    return unit === 'g' ? Math.round(n) || roundAmount(n) : roundAmount(n);
}

function renderFoodAmount() {
    const box = document.getElementById('food-amount');
    box.classList.toggle('hidden', !foodAmount);
    box.innerHTML = foodAmount ? `<div class="food-label">Amount</div>${amountPickerHtml(foodAmount.n, foodAmount.unit, foodAmount.food ? commonFoodUnits(foodAmount.food, foodAmount.unit) : [...new Set([foodAmount.unit, 'g', 'oz', 'portion'])])}` : '';
}

// Grams in this much of the food being edited.
const foodAmountGrams = (n, unit) => n * (unit === 'portion' ? foodAmount.perPortion : AMOUNT_WEIGHTS[unit]);

function setFoodWeight(n, unit) {
    foodAmount = { ...foodAmount, n: n > 0 ? n : null, unit };
    if (!foodAmount.n) return;
    const { was } = foodPage, before = loggedWeight(was);
    const share = foodAmountGrams(n, unit) / (before.n * AMOUNT_WEIGHTS[before.unit]);
    foodPage.portions = roundPortions(was.portions * share);
    FOOD_KEYS.forEach(k => {
        if (was[k] == null || foodBoxesTyped.has(k)) return;
        foodBox(k).value = Math.abs(share - 1) < 0.005 ? was[k] : Math.round(was[k] * share);
    });
}

function setFoodAmount(n, unit) {
    if (foodAmount.perPortion) { setFoodWeight(n, unit); return; }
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
    // A name with its amount in it ("3 tacos") was typed as one of that.
    const own = mine.filter(f => sameFoodWords(f.name, text)).map(f => ({ ...f, n: amount.n ? 1 : null, unit: 'portion' }));
    // "8 oz" of your own food only means something when its serving says a weight.
    const counted = mine.filter(f => (!amount.n || ownPortions(f, amount) !== null) && foodMatchScore(tokens, foodTokens(f.name)))
        .map(f => ({ ...f, n: amount.n, unit: f.grams && amount.unit in AMOUNT_WEIGHTS ? amount.unit : 'portion' }))
        .map(f => (f.n && f.unit === 'portion' ? { ...f, n: ownPortions(f, amount) } : f));
    const exact = counted.filter(f => sameFoodWords(f.name, amount.food));
    // "water" is not "Tuna, canned in water".
    const common = commonFoodsFor(amount, 8, onIngredients())
        .filter(f => {
            const head = foodTokens(f.name.split(',')[0]);
            const typed = foodTokens(withoutDetails(amount.food));
            return foodMatchScore(typed, head, foodTokens(`${f.name} ${f.words}`)) && typed.some(t => foodMatchScore([t], head, foodTokens(f.words)));
        })
        .map(food => ({ name: food.name, food, n: amount.n, unit: amount.unit }));
    counted.forEach(f => { f.typed = amount.food; });
    const seen = new Set();
    return [...own, ...exact, ...common.slice(0, 4), ...counted.slice(0, 3)].filter(c => !seen.has(c.name) && seen.add(c.name));
}

// Your own foods and recipes, most eaten lately first, with one portion's numbers.
function ownFoods() {
    return ownFoodList().filter(f => (f.recipe ? !(onIngredients() && f.recipe.id === recipeDraft.id) : !f.common))
        .sort((a, b) => b.weight - a.weight || !!a.recipe - !!b.recipe)
        .map(f => (f.recipe ? { name: f.name, usual: 1, had: f.had, recipe: f.recipe, grams: f.grams } : { name: f.name, usual: f.usual, had: f.had, one: f.one, grams: f.grams, saved: f.saved }));
}

// The parts of a line with several foods on it, or [] when it's one food. A
// total at the end ("2 eggs and toast 320 calories") is for all of it.
function splitFoodLine(text, mine) {
    const hasNumbers = p => FOOD_KEYS.some(k => p[k] != null);
    const known = part => foodChoices(parseFood(part).name, mine).length > 0;
    const line = takeMealWord(text).rest.trim();
    if (!line || mine.some(f => sameFoodWords(f.name, line))) return [];
    // Not the comma in "1,100", and "chicken breast, cooked" is one food.
    const parts = line.split(/,(?!\d{3}(?!\d))|[;\n]/).map(p => p.trim()).filter(Boolean).reduce((all, p) => {
        // "greek yogurt, plain, nonfat" is one food.
        if (all.length && FOOD_DETAIL.test(p)) all[all.length - 1] += `, ${p}`; else all.push(p);
        return all;
    }, []);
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
    const names = [...mine, ...commonFoods].map(f => f.name);
    if (names.some(name => sameFoodWords(name, part) || sameFoodWords(name, whole))) return [part];
    // "coffee with milk" of your own, or "mac and cheese", isn't taken apart.
    let text = part;
    names.map(name => name.split(',')[0]).filter(name => /\s(?:and|plus|with|&)\s/i.test(name)).sort((a, b) => b.length - a.length).forEach(name => {
        const at = text.toLowerCase().indexOf(name.toLowerCase());
        const edge = i => !/[a-z0-9]/i.test(text[i] || '');
        if (at >= 0 && edge(at - 1) && edge(at + name.length)) text = text.slice(0, at) + text.slice(at, at + name.length).replace(/\s/g, '\u0001') + text.slice(at + name.length);
    });
    const joined = text.split(/\s+(?:and|plus|with|&)\s+/i);
    const amountStart = new RegExp(`^(?:[½¼¾⅓⅔]|\\d|\\.\\d|${AMOUNT_WORD_NUMS}$)`, 'i');
    const pieces = joined.flatMap(piece => {
        const out = [[]];
        piece.split(/ +/).forEach((word, i, all) => {
            if (i && amountStart.test(word) && !amountStart.test(all[i - 1])) out.push([]);
            out[out.length - 1].push(word);
        });
        return out.map(w => w.join(' '));
    });
    // "chicken 200g rice 150g": the amount after the food.
    const unit = Object.entries(AMOUNT_UNITS).filter(([k]) => k !== 'each').map(([, words]) => words).join('|');
    const after = /^[a-z]/i.test(text) ? joined.flatMap(p => p.replace(new RegExp(`(\\s${AMOUNT_NUM}\\s*(?:${unit})\\b)\\s+(?=[a-z])(?!of\\b)`, 'gi'), '$1\n').split('\n')) : [];
    return [pieces, joined, after].map(list => list.map(p => p.replace(/\u0001/g, ' '))).find(list => list.length > 1 && list.every(known)) || [part];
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

// parts: what's left after a removal, which mustn't be put together again.
function readFoodItems(line, parts = null) {
    const mine = ownFoods();
    const texts = parts || splitFoodLine(line, mine);
    const keys = foodItemKeys(texts);
    foodItems = texts.map((text, i) => makeFoodItem(text, keys[i], mine));
    if (!keys.includes(foodItemOpen)) foodItemOpen = null;
    renderFoodItems();
}

// One row: { key, text, name, choices, pick, amount, units, values, log }.
function makeFoodItem(text, key, mine) {
    const change = { ...foodItemChanges[key] };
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
        // "1 jar salsa": no telling how much that is, so it's asked for.
        if (change.n === undefined && pick.n && pick.unit && pick.unit !== 'portion' && commonFoodGrams(pick.food, pick.n, pick.unit) === null) {
            change.n = null;
            change.unit = pick.food.serving.unit;
        }
        const p = commonFoodPortion(pick.food, change.n !== undefined ? { n: change.n, unit: change.unit } : pick);
        const values = Object.fromEntries(FOOD_KEYS.map(k => [k, change.n === null ? null : Math.round(p[k])]));
        return { ...item, name: pick.name, portion: p, n: change.n === null ? null : p.n, unit: change.n === null ? change.unit : p.unit, units: commonFoodUnits(p.food, change.n === null ? change.unit : p.unit), values, log: { ...values, name: commonFoodTitle(p) } };
    }
    // No amount said: what was eaten last time. A recipe takes one portion of it.
    const said = pick.n ? pick : !onIngredients() && pick.had ? pick.had : { n: pick.usual || 1, unit: 'portion' };
    const unit = change.unit || said.unit;
    const n = change.n !== undefined ? change.n : said.n;
    const count = n === null ? null : ownPortions(pick, { n, unit });
    const values = pick.recipe ? recipePortion(pick.recipe, count || 0) : Object.fromEntries(FOOD_KEYS.map(k => [k, pick.one[k] == null ? null : Math.round(pick.one[k] * count)]));
    if (n === null) FOOD_KEYS.forEach(k => { values[k] = null; });
    const log = { ...values, name: pick.name };
    if (pick.recipe) log.recipeId = pick.recipe.id;
    if (pick.recipe || pick.saved || pick.usual || count !== 1) Object.assign(log, count === null ? { portions: null } : portionsAs(count, ownAmountLabel(pick, n, unit)));
    return { ...item, name: pick.name, n, unit, units: ownUnits(pick), values, log };
}

// "chili" read as the common one, with a chili of your own saved: where that one
// is in the choices, or -1. "butter" is just butter, not your peanut butter.
function ownInstead({ pick, choices }) {
    if (!pick || !pick.food || onIngredients()) return -1;
    return choices.findIndex(c => (c.saved || c.recipe) && !sameFoodWords(c.name, pick.name) && !c.name.includes(',') && !sameFoodWords(pick.food.name.split(',')[0], c.typed || ''));
}

const isFoodItemEmpty = item => FOOD_KEYS.every(k => item.values[k] == null);

function foodItemSub(item) {
    if (!isFoodItemEmpty(item)) return escapeHtml(foodMacrosText(item.values, true));
    return `<b class="food-item-missing">${item.pick ? 'Add an amount' : 'Add calories'}</b>`;
}

// The same rows are used for the ingredients of a recipe.
const onIngredients = () => !!recipeDraft && !document.getElementById('ingredient-page').classList.contains('hidden');
const foodItemsBox = () => document.getElementById(onIngredients() ? 'ingredient-items' : 'food-items');
const foodItemsLine = () => document.getElementById(onIngredients() ? 'ingredient-line' : 'food-line');

function renderFoodItems() {
    const several = foodItems.length > 0;
    const box = foodItemsBox();
    box.classList.toggle('hidden', !several);
    if (onIngredients()) renderIngredientsButton();
    else syncFoodBoxes();
    if (!onIngredients() && foodPage && foodPage.kind === 'add') document.getElementById('food-list').classList.toggle('hidden', several);
    box.innerHTML = foodItems.map((item, i) => {
        const open = item.key === foodItemOpen;
        const label = item.pick && item.n != null ? amountLabel(item.n, item.unit) : item.pick ? '-' : '';
        const mine = (foodItemChanges[item.key] || {}).pick ? -1 : ownInstead(item);
        return `<div class="food-item${open ? ' open' : ''}" data-item="${i}">
            <div class="food-row">
                <button type="button" class="food-row-main" data-open aria-expanded="${open}"><span class="food-row-name">${escapeHtml(item.name)}</span><span class="food-row-sub">${foodItemSub(item)}</span></button>
                ${label ? `<button type="button" class="food-item-amount" data-open aria-expanded="${open}" aria-label="Change the amount of ${escapeHtml(item.name)}">${label}</button>` : ''}
                <button type="button" class="food-item-x" data-remove aria-label="Remove ${escapeHtml(item.name)}">${ICON_X}</button>
            </div>
            ${!open && mine >= 0 ? `<button type="button" class="link-btn food-item-mine" data-choice="${mine}">Use ${escapeHtml(item.choices[mine].name)}</button>` : ''}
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
    if (onIngredients()) renderIngredientsButton(); else renderFoodLeft();
    if (!typing) { renderFoodItems(); return; }
    const row = foodItemsBox().querySelector(`[data-item="${i}"]`);
    row.querySelector('.food-row-sub').innerHTML = foodItemSub(item);
    const amount = row.querySelector('.food-item-amount');
    if (amount) amount.textContent = item.n != null ? amountLabel(item.n, item.unit) : '-';
}

function removeFoodItem(i) {
    const left = foodItems.filter((_, at) => at !== i);
    const changes = left.map(item => foodItemChanges[item.key]);
    const texts = left.map(item => item.text);
    foodItemsLine().value = texts.join(', ');
    foodItemChanges = Object.fromEntries(foodItemKeys(texts).map((key, at) => [key, changes[at]]).filter(c => c[1]));
    foodItemOpen = null;
    if (left.length) readFoodItems('', texts);
    if (onIngredients()) { if (!left.length) renderIngredientResults(); }
    else if (left.length) renderFoodLeft();
    else readFoodLine();
}

function submitFoodItems() {
    const missing = foodItems.findIndex(isFoodItemEmpty);
    if (missing < 0) { logFoods(foodItems.map(item => item.log)); return; }
    const item = foodItems[missing];
    foodItemOpen = item.key;
    renderFoodItems();
    showToast(escapeHtml(`Add ${item.pick ? 'an amount' : 'calories'} for ${item.name}, or remove it.`));
    document.querySelector(`#food-items [data-item="${missing}"] input`).focus();
}

function initFoodItems() {
    ['food-items', 'ingredient-items'].forEach(id => wireFoodItems(document.getElementById(id)));
    // "Done" on the keyboard: put it away first, so the list can be checked. Not
    // left to the submit, since Log on an iPhone doesn't take the focus.
    ['log-nutrition-form', 'ingredient-form', 'ingredient-items'].forEach(id => document.getElementById(id).addEventListener('keydown', e => {
        if (e.key !== 'Enter' || !foodItems.length || !e.target.matches('input')) return;
        e.preventDefault();
        e.target.blur();
    }));

    const amount = document.getElementById('food-amount');
    amount.addEventListener('input', e => setFoodAmount(parseFloat(e.target.value), foodAmount.unit));
    amount.addEventListener('focusin', e => { if (e.target.matches('.food-amount-n')) e.target.select(); });
    amount.addEventListener('click', e => {
        const btn = e.target.closest('[data-unit]');
        if (!btn || !foodAmount.n) return;
        const { unit } = btn.dataset;
        const weighed = foodAmount.perPortion && foodAmountGrams(foodAmount.n, foodAmount.unit) / foodAmountGrams(1, unit);
        setFoodAmount(weighed ? (unit === 'g' && weighed >= 1 ? Math.round(weighed) : roundAmount(weighed)) : amountInUnit(foodAmount, unit), unit);
        renderFoodAmount();
    });
}

function wireFoodItems(box) {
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
            changeFoodItem(i, { n: item.n === null ? null : item.portion ? amountInUnit(item.portion, unit) : ownInUnit(item.pick, item, unit), unit });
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

// By name in small letters. Two phones can each save the same name while
// offline: the newest one counts, everywhere.
function savedFoodsByName() {
    const foods = new Map();
    getFoods().forEach(f => {
        const key = f.name.toLowerCase();
        if (!foods.has(key) || foods.get(key).id <= f.id) foods.set(key, f);
    });
    return foods;
}

// Grams in a serving like "170 g", "1/4 lb" or "1 scoop (43 g)", or null.
function servingGrams(serving) {
    const text = serving || '';
    if (/[a-z]/i.test(text) && !/\bfl/i.test(text) && readWeight(text)) return readWeight(text);
    const m = [...text.matchAll(new RegExp(`(${AMOUNT_NUM})\\s*(kg|g|oz|lb)(?:rams?|s)?\\b`, 'gi'))].pop();
    return m ? readAmountNumber(m[1]) * AMOUNT_WEIGHTS[m[2].toLowerCase()] || null : null;
}

// How many portions of your own food an amount is, or null when there's no
// telling ("8 oz" of something without a weight).
function ownPortions(f, { n, unit, food }) {
    if (!n || unit === 'portion') return n;
    // "2 enchiladas" of "3 enchiladas" is two thirds of it, not two of them.
    const inName = food ? parseAmount(f.name) : {};
    if (inName.n && !sameFoodWords(f.name, food)) return inName.unit === unit && sameFoodWords(inName.food, food) ? n / inName.n : null;
    if (!unit) return n <= 20 ? n : null;
    if (f.grams && AMOUNT_WEIGHTS[unit]) return n * AMOUNT_WEIGHTS[unit] / f.grams;
    const serving = f.saved && f.saved.serving ? parseAmount(f.saved.serving) : {};
    return serving.unit === unit ? n / serving.n : null;
}
const ownUnits = f => (f.grams ? ['portion', 'g', 'oz'] : []);
function ownInUnit(f, amount, unit) {
    const n = ownPortions(f, amount) * (unit === 'portion' ? 1 : f.grams / AMOUNT_WEIGHTS[unit]);
    return unit === 'g' ? Math.round(n) || roundAmount(n) : roundAmount(n);
}

// "1½ portions", or "2 bars" when a serving is "1 bar".
function ownAmountLabel(f, n, unit) {
    const serving = f.saved && f.saved.serving;
    if (unit !== 'portion') return amountLabel(n, unit);
    if (serving && n === 1) return serving;
    const word = serving && (serving.match(/^1 ([a-z]+)$/i) || [])[1];
    if (!word) return amountLabel(n, unit);
    return `${formatAmountNumber(n)} ${word}${n <= 1 ? '' : /(?:ch|sh|x|s)$/i.test(word) ? 'es' : 's'}`;
}

// The portions of a logged food, and the words for them when they aren't just
// "2 portions": "2 bars", "250 g".
function portionsAs(count, label) {
    const portions = roundPortions(count);
    return label === amountLabel(portions, 'portion') ? { portions } : { portions, amount: label };
}

// { n, unit } of a label that is only a weight ("250 g"), or null.
function weightAmount(label) {
    const { n, unit, food } = parseAmount(label || '');
    return n && AMOUNT_WEIGHTS[unit] && !food ? { n, unit } : null;
}

// ---- Your foods: logged before, saved in My Foods, and recipes ----

// How much of a saved food or a recipe was logged last time, to offer again.
function lastAmount({ last, grams }) {
    if (!last || !(last.portions > 0)) return { n: 1, unit: 'portion' };
    const weight = weightAmount(last.amount);
    return weight && grams ? weight : { n: last.portions, unit: 'portion' };
}

// All of them, one per name: { key, name, weight, meals, last?, saved?, recipe?,
// one (one portion's numbers), usual (portions), had (what was logged last, for
// a saved food or a recipe), common (just a common food and an amount), grams
// (in a portion, when that's known), favorite }. A saved food's own numbers win
// over the ones it was last logged with.
function ownFoodList() {
    const recipes = new Map(getRecipes().map(r => [r.id, r]));
    const saved = savedFoodsByName();
    const list = [...namedFoods().values()];
    const seen = new Set(list.map(f => f.key));
    const add = key => { if (!seen.has(key)) list.push({ key, recipe: null, meals: {}, weight: 0 }); };
    saved.forEach((f, key) => add(key));
    recipes.forEach(r => { if (!seen.has(`recipe ${r.id}`)) list.push({ key: `recipe ${r.id}`, recipe: r.id, meals: {}, weight: 0 }); });
    return list.map(f => {
        if (f.recipe) {
            const recipe = recipes.get(f.recipe);
            const row = { ...f, recipe, name: recipe.name, one: recipePortion(recipe, 1), usual: 1, grams: recipePortionGrams(recipe), favorite: recipe.favorite === true };
            return { ...row, had: lastAmount(row) };
        }
        const mine = saved.get(f.key);
        if (mine) {
            const row = { ...f, saved: mine, name: mine.name, one: mine, usual: 1, common: isCommonFood(mine), grams: servingGrams(mine.serving), favorite: mine.favorite === true };
            return { ...row, had: lastAmount(row) };
        }
        const portions = f.last.portions || 1;
        return { ...f, name: f.last.name, one: Object.fromEntries(FOOD_KEYS.map(k => [k, f.last[k] == null ? null : f.last[k] / portions])), usual: f.last.portions, common: isCommonFood(f.last), favorite: false };
    });
}

// A row of the list: { key, name, n, unit, food?, own?, favorite, sub, log }.
// `food` is a common food and `own` one from ownFoodList(); resultAt() gives the
// same row for another amount.
function ownFoodResult(own, n = null, unit = 'portion') {
    const { name, one, last, recipe, saved } = own;
    // "6 oz chicken breast, cooked": measured, not counted in portions.
    if (own.common) {
        const p = loggedCommonFood(saved || last);
        const log = { ...Object.fromEntries(FOOD_KEYS.map(k => [k, one[k]])), name };
        return { key: own.key, name, own, food: p.food, n: p.n, unit: p.unit, favorite: own.favorite, sub: foodMacrosText(one, true), log };
    }
    if (n === null && own.had) ({ n, unit } = own.had);
    const amount = n ?? (own.usual || 1);
    const count = ownPortions(own, { n: amount, unit });
    // Logged before as it is: the same numbers again.
    const same = !recipe && !saved && count === (own.usual || 1);
    const plain = !recipe && !saved && !own.usual && count === 1;
    const values = same ? last : recipe ? recipePortion(recipe, count)
        : Object.fromEntries(FOOD_KEYS.map(k => [k, one[k] == null ? null : count === 1 ? one[k] : Math.round(one[k] * count)]));
    const label = same && last.amount ? last.amount : ownAmountLabel(own, amount, unit);
    const size = plain || (saved && !saved.serving && count === 1) ? '' : `${label} · `;
    const log = { ...Object.fromEntries(FOOD_KEYS.map(k => [k, values[k]])), name };
    if (!plain) Object.assign(log, portionsAs(count, label));
    if (recipe) log.recipeId = recipe.id;
    return { key: own.key, name, own, n: amount, unit, favorite: own.favorite, sub: size + foodMacrosText(values, true), log };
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
    if (!result.food) return ownFoodResult(result.own, n, unit);
    if (n === result.n && unit === result.unit) return result;
    const next = commonFoodResult(result.food, { n, unit, food: '' });
    return { ...next, sub: `${amountLabel(next.n, next.unit)} · ${foodMacrosText(next.log, true)}` };
}

// A food as it was logged, as a row (for the star on Edit Food).
function loggedFoodResult(e) {
    const recipe = e.recipeId && getRecipes().find(r => r.id === e.recipeId);
    const key = recipe ? `recipe ${recipe.id}` : (e.name || '').toLowerCase();
    const own = ownFoodList().find(f => f.key === key);
    return own && ownFoodResult(own.recipe || own.saved ? own : { ...own, common: isCommonFood(e), last: e, name: e.name, usual: e.portions, one: Object.fromEntries(FOOD_KEYS.map(k => [k, e[k] == null ? null : e[k] / (e.portions || 1)])) });
}

// ---- Favorites ----
// `favorite: true` on a saved food or a recipe, only there when on. A star on
// anything else saves it in My Foods first.

const savedFoodNamed = name => savedFoodsByName().get(name.toLowerCase());
const isFavoriteFood = name => (savedFoodNamed(name) || {}).favorite === true;
// Saved by a star since the app opened, as text by id: taking the star off
// again undoes that, unless it was changed since.
let starredHere = new Map();
const foodAsText = f => JSON.stringify([f.name, f.serving || '', !!f.favorite, ...FOOD_KEYS.map(k => f[k])]);

function withFavorite({ favorite, ...rest }, on) { return on ? { ...rest, favorite: true } : rest; }

// The saved foods with this one in place of any by its name (or its old name).
function foodsWith(food, oldName = food.name) {
    const names = [food.name.toLowerCase(), oldName.toLowerCase()];
    const foods = getFoods();
    const at = foods.findIndex(f => f.id === food.id);
    const rest = f => f.id !== food.id && !names.includes(f.name.toLowerCase());
    return at < 0 ? [...foods.filter(rest), food] : [...foods.slice(0, at).filter(rest), food, ...foods.slice(at + 1).filter(rest)];
}

function toggleStar({ own, log }) {
    if (own && own.recipe) {
        const on = !own.favorite;
        saveRecipes(getRecipes().map(r => (r.id === own.recipe.id ? withFavorite(r, on) : r)));
        return;
    }
    const saved = savedFoodNamed(log.name);
    if (!saved) {
        const food = { id: nextFoodId(), name: log.name };
        FOOD_KEYS.forEach(k => { food[k] = roundOrNull(own ? own.one[k] : log[k], 1); });
        food.favorite = true;
        starredHere.set(food.id, foodAsText(food));
        saveFoods([...getFoods(), food]);
    } else if (starredHere.get(saved.id) === foodAsText(saved)) {
        saveFoods(getFoods().filter(f => f.id !== saved.id));
    } else {
        saveFoods(foodsWith(withFavorite(saved, !saved.favorite)));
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

// ---- A meal from another day, to log again ----
// The first row under Usual: "Yesterday's breakfast", or the last day that had
// one. Only for two foods or more, since one is on the list already.

const COPY_DAYS = 14;
const COPY_CHOICES = 4;
const foodAsEaten = e => JSON.stringify([(e.name || '').toLowerCase(), ...FOOD_KEYS.map(k => e[k] ?? null)]);
const foodShortName = e => (e.name || mealName(e.meal)).split(',')[0];

function dayBefore(iso, days = 1) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
}

// The same food whatever the amount or how it was cooked: "2 eggs, whole" and
// "3 eggs, scrambled".
function foodToMatch(e) {
    const p = loggedCommonFood(e);
    return p ? p.food.name.split(',')[0] : (e.name || foodAsEaten(e)).toLowerCase();
}

// What the picked meal was on the days before the one showing, newest first,
// without what is on this day already: [{ date, foods, rest, started }]. started:
// this day has some of the meal, so it's opened to check and not logged at once.
let copyPinned = null; // the day of a usual meal tapped open: always offered, and first
function mealsToCopy() {
    const day = shownFoodDay(), first = dayBefore(day, COPY_DAYS);
    const inMeal = getNutrition().filter(e => (e.meal || null) === foodMeal && e.date <= day && e.date >= first).sort((a, b) => a.id - b.id);
    const today = inMeal.filter(e => e.date === day).map(foodToMatch);
    const out = [], seen = new Set();
    for (const date of [...new Set(inMeal.map(e => e.date))].filter(d => d !== day).sort().reverse().sort((a, b) => (b === copyPinned) - (a === copyPinned))) {
        const here = [...today];
        const all = inMeal.filter(e => e.date === date);
        const foods = all.filter(e => {
            const at = here.indexOf(foodToMatch(e));
            if (at >= 0) here.splice(at, 1);
            return at < 0;
        });
        if (all.length > 1 && !foods.length) return []; // the whole meal is here
        const same = foods.map(foodAsEaten).sort().join();
        if (foods.length < (date === copyPinned ? 1 : 2) || seen.has(same)) continue;
        seen.add(same);
        out.push({ date, foods, rest: foods.length < all.length, started: today.length > 0 });
        if (out.length === COPY_CHOICES) break;
    }
    return out;
}

// ---- Usual meals, waiting on the day page ----
// A breakfast, lunch or dinner eaten on two days or more of the last two weeks
// (the same foods, in any amount) shows in grey under the day's foods, to log
// with one tap. Only today and yesterday, only once it's time for it, and not
// before a meal that is logged already: that one was skipped.

function usualMeals() {
    const day = shownFoodDay(), now = todayStr();
    if (day < dayBefore(now)) return [];
    const meals = ['Breakfast', 'Lunch', 'Dinner'];
    const list = getNutrition();
    const last = Math.max(-1, ...list.filter(e => e.date === day).map(e => (e.meal ? meals.indexOf(e.meal) : meals.length)));
    const hour = new Date().getHours();
    const due = day === now ? (hour < 4 ? 0 : hour < 11 ? 1 : hour < 17 ? 2 : 3) : 3;
    return meals.slice(last + 1, due).map(meal => {
        const days = new Map();
        list.filter(e => e.meal === meal && e.date < day && e.date >= dayBefore(day, COPY_DAYS)).forEach(e => days.set(e.date, [...(days.get(e.date) || []), e]));
        const kinds = new Map();
        [...days].sort((a, b) => a[0].localeCompare(b[0])).forEach(([date, foods]) => {
            const same = foods.map(foodToMatch).sort().join('|');
            const kind = kinds.get(same) || { meal, count: 0 };
            kinds.set(same, { ...kind, count: kind.count + 1, date, foods: foods.sort((a, b) => a.id - b.id) });
        });
        return [...kinds.values()].filter(k => k.count > 1).sort((a, b) => b.count - a.count || b.date.localeCompare(a.date))[0];
    }).filter(Boolean);
}

function usualMealsHtml() {
    return usualMeals().map(({ meal, foods }) => `<div class="food-row food-usual" data-usual="${meal}">
        <button type="button" class="food-row-main" data-usual-open><span class="food-row-name">Usual ${meal.toLowerCase()}</span><span class="food-row-sub">${escapeHtml(foods.map(foodShortName).join(', '))}</span><span class="food-row-sub">${foodMacrosText(foodTotals(foods), true)}</span></button>
        <button type="button" class="food-row-add" aria-label="Log usual ${meal.toLowerCase()}">${ICON_ADD_CIRCLE}</button></div>`).join('');
}

// The plus logs it; the row opens it on Add Food, to leave something out.
let usualLoggedAt = -1000; // so the second half of a double tap doesn't open the food that just landed there
function tapUsualMeal(name, open) {
    const usual = usualMeals().find(u => u.meal === name);
    if (!usual) { renderFoodDay(); return; }
    if (!open) {
        foodMeal = usual.meal;
        foodDayScroll = document.querySelector('main').scrollTop;
        usualLoggedAt = performance.now();
        logFoods(usual.foods);
        return;
    }
    openFoodPage({ kind: 'add' });
    foodMealPicked = true;
    setFoodMeal(usual.meal);
    copyPinned = usual.date;
    foodRowOpen = { key: 'copy', date: usual.date, off: [] };
    renderFoodResults();
    showOpenRow();
}

const copyDayName = date => (date === dayBefore(todayStr()) ? 'Yesterday' : formatHistoryDate(date));

function copyMealTitle({ date, rest }) {
    const meal = { Snack: 'snacks', 'Whole Day': 'food' }[mealName(foodMeal)] || mealName(foodMeal).toLowerCase();
    const title = date === dayBefore(todayStr()) ? `yesterday's ${meal}` : `${meal} from ${formatHistoryDate(date)}`;
    return rest ? `Rest of ${title}` : title[0].toUpperCase() + title.slice(1);
}

function copyMealRow() {
    const meals = mealsToCopy();
    return meals.length ? [{ key: 'copy', copy: meals }] : [];
}

// What's picked in the row: the day and the foods still ticked.
function copyPicked({ copy }) {
    const open = foodRowOpen && foodRowOpen.key === 'copy' ? foodRowOpen : {};
    const meal = copy.find(m => m.date === open.date) || copy[0];
    return { meal, foods: meal.foods.filter(e => !(open.off || []).includes(e.id)) };
}

const foodTotals = foods => Object.fromEntries(FOOD_KEYS.map(k => [k, foodSum(foods, k)]));

function copyMealHtml(result, i) {
    const open = !!foodRowOpen && foodRowOpen.key === 'copy';
    const { meal, foods } = copyPicked(result);
    const title = copyMealTitle(meal);
    const names = meal.foods.map(foodShortName).join(', ');
    return `<div class="food-item food-copy${open ? ' open' : ''}" data-row="${i}"><div class="food-row">
        <button type="button" class="food-row-main" data-open aria-expanded="${open}"><span class="food-row-name">${escapeHtml(title)}</span>${open ? '' : `<span class="food-row-sub food-copy-names">${escapeHtml(names)}</span>`}<span class="food-row-sub">${foods.length ? foodMacrosText(foodTotals(foods), true) : 'Pick at least one food.'}</span></button>
        ${open ? '' : meal.started ? `<span class="food-copy-more">${ICON_CHEVRON}</span>` : `<button type="button" class="food-row-add" data-log aria-label="Log ${escapeHtml(title)}">${ICON_ADD_CIRCLE}</button>`}</div>
        ${open ? copyMealEditorHtml(result, meal, foods) : ''}</div>`;
}

function copyMealEditorHtml({ copy }, meal, foods) {
    return `<div class="food-item-editor">
        ${copy.length > 1 ? `<div class="add-ex-pills" role="group" aria-label="Which day">${copy.map(m => `<button type="button" class="bg-option add-ex-pill${m === meal ? ' selected' : ''}" data-copy-day="${m.date}" aria-pressed="${m === meal}">${copyDayName(m.date)}</button>`).join('')}</div>` : ''}
        <div class="food-copy-list">${meal.foods.map(e => {
        const on = foods.includes(e);
        const sub = [e.portions != null ? e.amount || amountLabel(e.portions, 'portion') : '', foodMacrosText(e, true)].filter(Boolean).join(' · ');
        return `<button type="button" class="food-copy-food" data-copy-food="${e.id}" role="checkbox" aria-checked="${on}">
            <span class="food-copy-tick">${ICON_CAL_CHECK}</span><span class="food-row-main"><span class="food-row-name">${escapeHtml(e.name || mealName(e.meal))}</span><span class="food-row-sub">${escapeHtml(sub)}</span></span></button>`;
    }).join('')}</div>
        <div class="food-actions"><button type="button" class="link-btn food-row-edit" data-copy-save>Save as Recipe</button><button type="button" class="primary-btn" data-log-open>Log${foods.length > 1 ? ` ${foods.length}` : ''}</button></div></div>`;
}

// The same foods with the same numbers, on the day and meal that are picked.
function logCopiedMeal(result) {
    const { foods } = copyPicked(result);
    if (foods.length) logFoods(foods); else showToast('Pick at least one food.');
}

// To log it as one thing from now on, under any name.
function saveCopiedAsRecipe(result) {
    const { foods } = copyPicked(result);
    if (!foods.length) { showToast('Pick at least one food.'); return; }
    const ingredients = foods.map(e => {
        const p = loggedCommonFood(e);
        const amount = p ? amountLabel(p.n, p.unit) : e.portions != null ? e.amount || amountLabel(e.portions, 'portion') : '';
        return { name: p ? p.food.name : e.name || mealName(e.meal), amount, ...Object.fromEntries(FOOD_KEYS.map(k => [k, e[k] ?? null])) };
    });
    openRecipePage(null, '', ingredients);
}

function tapCopyRow(btn, result, redraw) {
    const { meal } = copyPicked(result);
    if (btn.hasAttribute('data-log') || btn.hasAttribute('data-log-open')) logCopiedMeal(result);
    else if (btn.hasAttribute('data-copy-save')) saveCopiedAsRecipe(result);
    else if (btn.dataset.copyDay) {
        foodRowOpen = { key: 'copy', date: btn.dataset.copyDay, off: [] };
        redraw(`[data-copy-day="${btn.dataset.copyDay}"]`);
    } else if (btn.dataset.copyFood) {
        const id = Number(btn.dataset.copyFood), { off } = foodRowOpen;
        foodRowOpen = { key: 'copy', date: meal.date, off: off.includes(id) ? off.filter(x => x !== id) : [...off, id] };
        redraw(`[data-copy-food="${id}"]`);
    } else {
        foodRowOpen = foodRowOpen && foodRowOpen.key === 'copy' ? null : { key: 'copy', date: meal.date, off: [] };
        redraw('[data-open]');
        if (foodRowOpen) showOpenRow();
    }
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
    if (result.copy) return copyMealHtml(result, i);
    const { name } = result;
    const open = !!foodRowOpen && foodRowOpen.key === result.key;
    const shown = open ? openedResult(result) : result;
    return `<div class="food-item${open ? ' open' : ''}" data-row="${i}"><div class="food-row">
        ${result.key ? starHtml(rowTarget(result).favorite, name) : '<span class="food-star"></span>'}
        <button type="button" class="food-row-main" ${result.key ? `data-open aria-expanded="${open}"` : 'data-log'}><span class="food-row-name">${escapeHtml(name)}</span><span class="food-row-sub">${escapeHtml(shown.sub)}</span></button>
        ${open ? '' : `<button type="button" class="food-row-add" data-log aria-label="Log ${escapeHtml(name)}">${ICON_ADD_CIRCLE}</button>`}</div>
        ${open ? foodRowEditorHtml(result) : ''}</div>`;
}

// What the star and Save to My Foods are about: the amount picked in the row,
// unless it's a food that's saved already.
function rowTarget(result) {
    const picked = result.food && !(result.own && result.own.saved) && foodRowOpen && foodRowOpen.key === result.key ? openedResult(result) : result;
    return picked.log ? picked : result;
}

const openedAs = ({ key, n, unit, food }) => ({ key, n, unit, other: !food && !PORTION_PILLS.includes(n) });
const openedResult = result => (foodRowOpen.n > 0 ? resultAt(result, foodRowOpen.n, foodRowOpen.unit) : { ...result, sub: 'Enter how much.', log: null });

function foodRowEditorHtml(result) {
    const { n, unit, other } = foodRowOpen;
    const { own } = result;
    const units = result.food ? commonFoodUnits(result.food, unit) : ownUnits(own);
    const picker = units.length ? amountPickerHtml(n, unit, units)
        : `<div class="add-ex-pills" role="group" aria-label="Portions">${PORTION_PILLS.map(p => `<button type="button" class="bg-option add-ex-pill${!other && p === n ? ' selected' : ''}" data-count="${p}" aria-pressed="${!other && p === n}">${amountLabel(p, null)}</button>`).join('')}
            <button type="button" class="bg-option add-ex-pill${other ? ' selected' : ''}" data-count="other" aria-pressed="${!!other}">Other</button>
            ${other ? `<input type="number" class="food-amount-n" step="any" min="0" inputmode="decimal" placeholder="-" aria-label="Portions" value="${n > 0 ? roundAmount(n) : ''}">` : ''}</div>`;
    const edit = own && own.recipe ? 'Edit Recipe' : own && own.saved ? 'Edit Food' : 'Save to My Foods';
    return `<div class="food-item-editor">${units.length ? '' : '<div class="food-label">Portions</div>'}${picker}
        <div class="food-actions"><button type="button" class="link-btn food-row-edit" data-edit>${edit}</button><button type="button" class="primary-btn" data-log-open>Log</button></div></div>`;
}

function renderFoodResults() {
    const line = document.getElementById('food-line').value.trim();
    const sections = line ? typedFoodSections(line) : [{ title: null, rows: foodTabRows() }];
    foodResults = sections.flatMap(s => s.rows);
    // Open in grams, and its weight was taken away since (here or on another phone).
    const opened = foodRowOpen && foodResults.find(r => r.key === foodRowOpen.key);
    if (opened && opened.own && !opened.food && foodRowOpen.unit !== 'portion' && !opened.own.grams) foodRowOpen = openedAs(opened);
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
    syncFoodBoxes();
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
    return [...copyMealRow(), ...rows];
}

function typedFoodSections(line) {
    const parsed = parseFood(line);
    const hasNumbers = FOOD_KEYS.some(k => parsed[k] != null);
    const amount = parseAmount(parsed.name);
    const all = foodTokens(parsed.name), tokens = foodTokens(amount.food);
    const score = name => foodMatchScore(all, foodTokens(name)) * 2 || foodMatchScore(tokens, foodTokens(name));
    const own = tokens.length ? ownFoodList().map(f => ({ score: score(f.name), f }))
        .filter(r => r.score).sort((a, b) => b.score - a.score || b.f.weight - a.f.weight).slice(0, 6)
        .map(({ f }) => {
            // "7 layer dip" is a name, not seven of them.
            if (!amount.n || f.common || !(f.recipe || f.saved)) return ownFoodResult(f);
            const count = sameFoodWords(f.name, parsed.name) ? 1 : ownPortions(f, amount);
            // "2 cups chili": no telling how much that is, so it's asked for.
            if (count === null) return { ...ownFoodResult(f, 1), n: null, unit: f.grams ? 'g' : 'portion', sub: 'Enter how much.', ask: true };
            return f.grams && AMOUNT_WEIGHTS[amount.unit] ? ownFoodResult(f, amount.n, amount.unit) : ownFoodResult(f, count);
        }) : [];
    // With its own calories typed in, a list of other foods is only noise.
    const common = hasNumbers ? [] : commonFoodsFor(amount, 8).map(f => commonFoodResult(f, amount));
    // A starred common food is already there with its star.
    const shown = new Set(common.map(r => r.favorite && r.log.name));
    const sections = [{ title: 'Your foods', rows: own.filter(r => !shown.has(r.name)) }, { title: commonFoodsHeading(amount, common), rows: common }];
    // "6 oz chicken": the foods that can be measured come first, unless your own
    // by just that name can be too ("300 g chili").
    const mine = r => foodMatchScore(all, foodTokens(r.name)) || (sameFoodWords(r.name, amount.food) && ownPortions(r.own, amount) !== null);
    return amount.n && amount.unit && !own.some(mine) ? sections.reverse() : sections;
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
        const logNow = btn.hasAttribute('data-log') && !result.ask;
        const redraw = focus => {
            renderFoodResults();
            const at = foodResults.findIndex(x => x.key === result.key); // a star can add a row above
            const el = document.querySelector(`#food-results [data-row="${at}"] ${focus}`);
            if (el) el.focus({ preventScroll: true });
        };
        if (result.copy) tapCopyRow(btn, result, redraw);
        else if (logNow) logFood(result.log);
        else if (btn.hasAttribute('data-star')) {
            toggleStar(rowTarget(result));
            redraw('[data-star]');
        } else if (btn.hasAttribute('data-open') || btn.hasAttribute('data-log')) {
            const open = foodRowOpen && foodRowOpen.key === result.key;
            foodRowOpen = open ? null : openedAs(result);
            // A weighed one is about to be weighed again.
            redraw(!open && !result.food && (result.ask || AMOUNT_WEIGHTS[result.unit]) ? 'input' : '[data-open]');
            if (!open) showOpenRow();
        } else if (btn.dataset.count === 'other') {
            foodRowOpen.other = true;
            redraw('input');
            document.querySelector('#food-results input').select();
        } else if (btn.dataset.count) {
            foodRowOpen = { ...foodRowOpen, n: Number(btn.dataset.count), other: false };
            redraw(`[data-count="${btn.dataset.count}"]`);
        } else if (btn.dataset.unit) {
            const { unit } = btn.dataset;
            const { n } = foodRowOpen;
            const next = !(n > 0) ? null : result.food ? amountInUnit(commonFoodPortion(result.food, { n, unit: foodRowOpen.unit, food: '' }), unit) : ownInUnit(result.own, foodRowOpen, unit);
            foodRowOpen = { ...foodRowOpen, n: next, unit };
            redraw(`[data-unit="${unit}"]`);
        } else if (btn.hasAttribute('data-edit')) {
            if (result.own && result.own.recipe) openRecipePage(result.own.recipe);
            else openOwnFoodPage(rowTarget(result));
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
        const result = foodResults[row.dataset.row], star = row.querySelector('[data-star]');
        row.querySelector('.food-row-sub').textContent = openedResult(result).sub;
        star.classList.toggle('fav-on', rowTarget(result).favorite);
        star.setAttribute('aria-pressed', rowTarget(result).favorite);
    });
    box.addEventListener('focusin', e => {
        if (!e.target.matches('input')) return;
        e.target.select();
        liftAboveKeyboard(e.target.closest('.food-item'));
    });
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
    // A common food without its amount in the name: "Chicken breast, cooked", 4 oz.
    const from = saved || (!result ? {} : result.food ? { ...result.log, name: result.food.name, serving: result.unit === 'each' ? '' : amountLabel(result.n, result.unit) }
        : { ...result.own.one, name: result.own.name });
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
    showOpenRow();
}

// Back on Add Food, on the tab it was saved in, opened to say how much.
function showSavedIn(tab, key) {
    document.getElementById('food-line').value = '';
    readFoodLine();
    foodTab = tab;
    const own = ownFoodList().find(f => f.key === key);
    foodRowOpen = openedAs({ ...ownFoodResult(own), key });
}

function saveOwnFood() {
    const value = k => document.getElementById(`own-food-${k}`).value;
    const name = tidyFoodName(value('name'));
    if (!name) { flagField('own-food-name', 'Give the food a name.'); return; }
    const values = Object.fromEntries(FOOD_KEYS.map(k => [k, parseFloat(value(k)) >= 0 ? parseFloat(value(k)) : null]));
    if (FOOD_KEYS.every(k => values[k] === null)) { flagField('own-food-calories', 'Enter calories or at least one macro.'); return; }
    if (values.calories === null && ['protein', 'fat', 'carbs'].every(k => values[k] !== null)) values.calories = Math.round(values.protein * 4 + values.fat * 9 + values.carbs * 4);
    const foods = getFoods();
    const was = foods.find(f => f.id === ownFoodDraft.id);
    const same = savedFoodNamed(name);
    if (same && (!was || was.name.toLowerCase() !== name.toLowerCase())) { flagField('own-food-name', 'You already have a food with that name.'); return; }
    const { serving, ...rest } = was || {};
    const food = { ...rest, id: ownFoodDraft.id ?? nextFoodId(), name, ...values };
    if (value('serving').trim()) food.serving = value('serving').trim();
    starredHere.delete(food.id);
    saveFoods(foodsWith(food, was && was.name));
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
    foodRowOpen = null;
    const ids = getFoods().filter(f => f.id === id || f.name.toLowerCase() === name.toLowerCase()).map(f => f.id);
    closeOwnFoodPage();
    deleteWithUndo({ get: getFoods, save: saveFoods, ids, message: `Deleted ${name}`, after: () => { if (foodPage && foodPage.kind === 'add') renderFoodResults(); } });
}

// ---- Recipes ----

let recipeDraft = null; // the recipe being made or changed: { id?, name, portions, ingredients }
let recipeBefore = '';  // the same as text when it was opened, to notice changes
let ingredientIndex = null; // the one being changed; null = adding

// ingredients: a copied meal, which is one portion of itself.
function openRecipePage(recipe, name = '', ingredients = []) {
    recipeDraft = recipe ? JSON.parse(JSON.stringify(recipe)) : { name, portions: ingredients.length ? 1 : null, ingredients };
    recipeDraft.ingredients = recipeDraft.ingredients || [];
    document.getElementById('recipe-title').textContent = recipe ? 'Edit Recipe' : 'New Recipe';
    document.getElementById('recipe-name').value = recipeDraft.name;
    document.getElementById('recipe-portions').value = recipeDraft.portions ?? '';
    document.getElementById('recipe-weight').value = recipeDraft.cookedWeight || '';
    document.getElementById('recipe-delete').classList.toggle('hidden', !recipe);
    recipeBefore = JSON.stringify(recipeDraft);
    renderRecipePage();
    showFoodPage('recipe-page');
}

function closeRecipePage() {
    recipeDraft = null;
    if (document.activeElement) document.activeElement.blur();
    showFoodPage('food-page');
    renderFoodLeft();
    renderFoodResults();
    showOpenRow();
}

function renderRecipePage() {
    const { ingredients, portions } = recipeDraft;
    document.getElementById('recipe-ingredients').innerHTML = ingredients.map((x, i) => `<button type="button" class="food-row" data-ingredient="${i}">
        <span class="food-row-main"><span class="food-row-name">${escapeHtml(x.name)}</span><span class="food-row-sub">${foodMacrosText(x)}</span></span>
        <span class="food-row-amount"><b>${escapeHtml(x.amount || '')}</b>${x.calories != null ? `<span class="food-row-sub">${Math.round(x.calories)} cal</span>` : ''}</span></button>`).join('');
    document.getElementById('recipe-minus').disabled = !(portions > 1);
    const one = document.getElementById('recipe-one');
    one.classList.toggle('hidden', !ingredients.length || !portions);
    const p = recipePortion(recipeDraft, 1), grams = recipePortionGrams(recipeDraft);
    one.innerHTML = `<div class="food-row-main"><b>1 portion${grams ? `, ${Math.round(grams)} g` : ''}</b><span class="food-row-sub">${foodMacrosText(p)}</span></div>${p.calories != null ? `<span class="food-row-cal">${p.calories} <small>cal</small></span>` : ''}`;
}

function setRecipePortions(n) {
    recipeDraft.portions = n > 0 ? Math.min(99, Math.max(1, Math.round(n))) : null;
    document.getElementById('recipe-portions').value = recipeDraft.portions ?? '';
    renderRecipePage();
}

function setRecipeWeight(text) {
    if (text.trim()) recipeDraft.cookedWeight = text.trim(); else delete recipeDraft.cookedWeight;
    renderRecipePage();
}

function saveRecipeDraft() {
    const name = tidyFoodName(document.getElementById('recipe-name').value);
    if (!name) { flagField('recipe-name', 'Give the recipe a name.'); return; }
    if (!recipeDraft.ingredients.length) { showToast('Add at least one ingredient.'); return; }
    if (!recipeDraft.portions) { flagField('recipe-portions', 'Enter how many portions it makes.'); return; }
    if (recipeDraft.cookedWeight && !readWeight(recipeDraft.cookedWeight)) { flagField('recipe-weight', 'Enter a weight, like 1850 g or 4 lb.'); return; }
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
let ingredientBefore = ''; // the line of the one being changed, as it was opened

function openIngredientPage(index = null) {
    ingredientIndex = index;
    const x = index === null ? null : recipeDraft.ingredients[index];
    document.getElementById('ingredient-title').textContent = x ? 'Edit Ingredient' : 'Add Ingredients';
    document.getElementById('ingredient-remove').classList.toggle('hidden', !x);
    const line = document.getElementById('ingredient-line');
    line.value = x ? ingredientLine(x) : '';
    ingredientBefore = x ? line.value : '';
    showFoodPage('ingredient-page');
    resetFoodItems();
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
    // "2 lb chicken, 5 cups rice": a row each, and one button for them all.
    if (ingredientIndex === null) readFoodItems(line);
    document.getElementById('ingredient-results').classList.toggle('hidden', foodItems.length > 0);
    ingredientResults = [];
    if (foodItems.length) return;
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
        // Changing one: its other kinds too (raw, cooked), itself first.
        const head = line === ingredientBefore ? { ...amount, food: amount.food.split(',')[0] } : amount;
        const isIt = f => f.name === amount.food;
        const common = commonFoodsFor(head, 12, true).sort((a, b) => isIt(b) - isIt(a)).map(f => commonFoodResult(f, amount));
        sections.push({
            title: commonFoodsHeading(amount, common),
            rows: common.map(r => ({ name: r.name, sub: r.sub, add: { name: r.portion.food.name, amount: amountLabel(r.portion.n, r.portion.unit), ...values(r.portion) } })),
        });
        const tokens = foodTokens(amount.food);
        if (tokens.length) {
            sections.push({
                title: 'Your foods',
                rows: ownFoodList().filter(f => foodMatchScore(tokens, foodTokens(f.name)) && ownPortions(f, { n: amount.n || 1, unit: amount.unit }) !== null
                    && !(f.recipe && f.recipe.id === recipeDraft.id)).sort((a, b) => b.weight - a.weight).slice(0, 6).map(f => {
                    const n = ownPortions(f, { n: amount.n || 1, unit: amount.unit });
                    const item = Object.fromEntries(FOOD_KEYS.map(k => [k, f.one[k] == null ? null : f.one[k] * n]));
                    const label = f.grams && AMOUNT_WEIGHTS[amount.unit] ? amountLabel(amount.n, amount.unit) : ownAmountLabel(f, n, 'portion');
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

// Under several ingredients. One it doesn't know stays, for its calories.
function renderIngredientsButton() {
    const known = foodItems.filter(item => !isFoodItemEmpty(item)).length;
    const btn = document.getElementById('ingredient-add-all');
    btn.classList.toggle('hidden', !foodItems.length);
    btn.textContent = foodItems.length > 1 || known ? `Add ${known || foodItems.length} Ingredient${(known || foodItems.length) > 1 ? 's' : ''}` : 'Add';
}

function ingredientFromItem(item) {
    const round = v => Object.fromEntries(FOOD_KEYS.map(k => [k, roundOrNull(v[k], 1)]));
    if (item.portion) return { name: item.portion.food.name, amount: amountLabel(item.portion.n, item.portion.unit), ...round(item.portion) };
    if (item.pick) return { name: item.name, amount: ownAmountLabel(item.pick, item.n, item.unit), ...round(item.values) };
    const { n, unit, food } = parseAmount(item.name);
    return { name: tidyFoodName(food) || item.name, amount: n ? amountLabel(n, unit) : '', ...round(item.values) };
}

function addAllIngredients() {
    const known = foodItems.filter(item => !isFoodItemEmpty(item));
    recipeDraft.ingredients.push(...known.map(ingredientFromItem));
    known.forEach(item => removeFoodItem(foodItems.findIndex(x => x.text === item.text && !isFoodItemEmpty(x))));
    if (!foodItems.length) { closeIngredientPage(); return; }
    const [item] = foodItems;
    foodItemOpen = item.key;
    renderFoodItems();
    showToast(escapeHtml(`${known.length ? `Added ${known.length}. ` : ''}Add ${item.pick ? 'an amount' : 'calories'} for ${item.name}, or remove it.`));
    document.querySelector('#ingredient-items .food-item.open input').focus();
}

function closeIngredientPage() {
    if (document.activeElement) document.activeElement.blur();
    resetFoodItems();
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
        if (performance.now() - usualLoggedAt < 500) return;
        const usual = e.target.closest('[data-usual]');
        if (usual) {
            if (e.target.closest('button')) tapUsualMeal(usual.dataset.usual, !!e.target.closest('[data-usual-open]'));
            return;
        }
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
    on('food-line', 'focus', () => { if (foodPage.kind === 'add') liftAboveKeyboard(document.getElementById('food-line')); });
    on('food-line', 'input', () => { if (foodPage.kind === 'add') readFoodLine(); });
    on('food-numbers', 'click', () => {
        foodNumbersOpen = true;
        syncFoodBoxes();
        foodBox('calories').focus();
        liftAboveKeyboard(document.getElementById('food-line'));
    });
    on('food-boxes', 'focusin', () => { foodNumbersOpen = true; }); // so emptying a box doesn't take it away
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
        input.value = foodPage.portions ? roundAmount(foodPage.portions) : '';
        setFoodPortions(foodPage.portions, true);
        input.focus();
        input.select();
    });
    on('food-portions-other', 'input', e => setFoodPortions(parseFloat(e.target.value), true));
    on('food-star', 'click', () => {
        const result = loggedFoodResult(foodPage.was);
        if (!result) { closeFoodPage(); showToast('That food was deleted on another device.'); return; }
        toggleStar(result);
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
    on('recipe-weight', 'input', e => setRecipeWeight(e.target.value));
    on('recipe-weight', 'keydown', e => { if (e.key === 'Enter') e.target.blur(); });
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
    on('ingredient-add-all', 'click', addAllIngredients);
    on('ingredient-remove', 'click', () => { recipeDraft.ingredients.splice(ingredientIndex, 1); closeIngredientPage(); });
    on('ingredient-results', 'click', e => {
        const row = e.target.closest('[data-add]');
        if (row) addIngredient(ingredientResults[row.dataset.add].add);

    });
}
