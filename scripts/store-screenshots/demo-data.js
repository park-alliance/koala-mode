// Made-up training history for the App Store screenshots (shoot.js). Nobody's
// real data. Everything is worked out backwards from one date, so the same
// date always gives the same pictures.
// Shapes follow notes/data.md; when a stored shape changes there, change it here.

const EXERCISES = [
    // id, category, name, weight now, weight 7 months ago, reps, sets
    ['bench', 'Push', 'Bench Press', 205, 165, 5, 3],
    ['ohp', 'Push', 'Overhead Press', 125, 100, 6, 3],
    ['incline', 'Push', 'Incline Dumbbell Press', 65, 50, 10, 3],
    ['tri', 'Push', 'Triceps Pushdown', 60, 45, 12, 3],
    ['dead', 'Pull', 'Deadlift', 335, 265, 5, 2],
    ['row', 'Pull', 'Barbell Row', 165, 130, 8, 3],
    ['pulldown', 'Pull', 'Lat Pulldown', 150, 120, 10, 3],
    ['curl', 'Pull', 'Dumbbell Curl', 35, 25, 10, 3],
    ['squat', 'Legs', 'Squat', 275, 215, 5, 3],
    ['rdl', 'Legs', 'Romanian Deadlift', 205, 155, 8, 3],
    ['legpress', 'Legs', 'Leg Press', 360, 270, 12, 3],
    ['calf', 'Legs', 'Calf Raise', 180, 135, 15, 3],
    ['plank', 'Core', 'Cable Crunch', 80, 60, 15, 3],
    ['run', 'Cardio', 'Run', null, null, null, 1],
];
const WEEKS = 30;

function iso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Small repeatable "random" numbers (mulberry32).
function rng(seed) {
    return () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function buildDemoData(todayIso) {
    const [y, m, d] = todayIso.split('-').map(Number);
    const day = back => new Date(y, m - 1, d - back);
    const rand = rng(7);
    const plate = w => Math.round(w / 5) * 5;

    const exercises = EXERCISES.map(([id, category, name]) => ({ id, category, name }));
    const planIds = { Push: ['bench', 'ohp', 'incline', 'tri'], Pull: ['dead', 'row', 'pulldown', 'curl'], Legs: ['squat', 'rdl', 'legpress', 'calf'] };
    const planSets = (reps, n, from) => ({ unit: 'lb', sets: Array.from({ length: n }, () => ({ weight: from, reps })) });
    const plans = Object.entries(planIds).map(([name, exerciseIds]) => ({
        id: `plan-${name.toLowerCase()}`, name: `${name} day`, exerciseIds, favorite: name === 'Push',
        targets: Object.fromEntries(exerciseIds.map(id => {
            const e = EXERCISES.find(x => x[0] === id);
            return [id, planSets(e[5], e[6], e[3])];
        })),
    }));

    // Today is always the next Push day: Push is 0 / 7 / 14... days back,
    // Pull 2 days before it, Legs 4 days before it, a run the day after.
    const logs = [];
    let logId = 1;
    const session = (back, ids) => {
        const progress = 1 - back / (WEEKS * 7);
        const date = iso(day(back));
        ids.forEach(id => {
            const [, , , now, start, reps, sets] = EXERCISES.find(x => x[0] === id);
            const top = plate(start + (now - start) * Math.pow(progress, 0.85));
            for (let s = 1; s <= sets; s++) {
                const r = reps + (s === 1 && rand() < 0.35 ? 1 : 0) - (s === sets && rand() < 0.3 ? 1 : 0);
                logs.push({ id: logId++, date, exerciseId: id, set: s, weight: top, reps: r, comment: null, rpe: Math.min(5, 2 + s) });
            }
        });
    };
    for (let w = WEEKS; w >= 0; w--) {
        const skip = w > 4 && rand() < 0.12;
        if (!skip) session(w * 7 + 4, planIds.Legs);
        session(w * 7 + 2, planIds.Pull);
        if (w > 0) session(w * 7, [...planIds.Push, ...(rand() < 0.4 ? ['plank'] : [])]);
        if (w > 0 && rand() < 0.6) {
            const min = 24 + Math.round(rand() * 14);
            logs.push({ id: logId++, date: iso(day(w * 7 - 1)), exerciseId: 'run', totalTime: min, distance: Math.round(min / 9.4 * 100) / 100, segments: [{ time: min, zone: '2' }], comment: null });
        }
    }

    const bodyweight = [];
    for (let back = WEEKS * 7; back >= 0; back -= 3) {
        const p = 1 - back / (WEEKS * 7);
        bodyweight.push({ id: 5000 + back, date: iso(day(back)), weight: Math.round((186.5 - 7.5 * p + (rand() - 0.5) * 1.6) * 10) / 10, comment: null });
    }

    const nutrition = [];
    let mealId = 9000;
    const meals = [['Breakfast', 520, 38, 16, 56], ['Lunch', 710, 52, 22, 74], ['Dinner', 780, 56, 26, 78], ['Snack', 260, 24, 8, 24]];
    for (let back = 45; back >= 0; back--) {
        meals.slice(0, back === 0 ? 2 : 4).forEach(([meal, ...n]) => {
            const f = 0.9 + rand() * 0.2;
            const [calories, protein, fat, carbs] = n.map(v => Math.round(v * f));
            nutrition.push({ id: mealId++, date: iso(day(back)), meal, calories, protein, fat, carbs });
        });
    }

    // A program that is 3 weeks and 2 workouts in, so "Up next" is today's Push.
    const order = ['Legs', 'Pull', 'Push'];
    const done = [];
    for (let w = 0; w < 4; w++) {
        [4, 2, 0].forEach((off, i) => {
            const back = (3 - w) * 7 + off;
            if (back > 0) done.push({ n: w * 3 + i, date: iso(day(back)), sets: i === 1 ? 11 : 12, prs: 1 });
        });
    }
    const programs = [{
        id: 'prog-demo', name: '10-week strength', startDate: iso(day(25)), status: 'active',
        phases: [{ type: 'work', weeks: 5 }, { type: 'off', weeks: 1 }, { type: 'work', weeks: 3 }, { type: 'test', weeks: 1 }],
        pattern: [...order.map(n => `plan-${n.toLowerCase()}`), null, null, null, null],
        liftIds: ['squat', 'dead', 'bench'], goals: { squat: 335, dead: 405, bench: 250 }, perWeek: 3,
        baseline: { squat: 310, dead: 380, bench: 230 }, done,
    }];

    return {
        seeded: true,
        categories: ['Push', 'Pull', 'Legs', 'Core', 'Cardio'],
        exercises, logs, bodyweight, nutrition, plans, programs,
        reviews: [], activeSession: null, cardioCategory: 'Cardio',
        nutritionGoals: { calorieTarget: 2300, protein: 170, fat: 75, carbs: 235 },
        profile: { sex: null, heightIn: null },
    };
}

module.exports = { buildDemoData };
