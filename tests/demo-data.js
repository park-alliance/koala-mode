// A made-up lifter. Every check starts from a fresh copy of this.
const set = (id, date, exerciseId, n, weight, reps, more = {}) => ({ id, date, exerciseId, set: n, weight, reps, comment: null, ...more });

const BENCH = 'push__bench-press';
const PRESS = 'push__overhead-press';
const SQUAT = 'legs__squat';
const RUN = 'cardio__running';

const demo = () => ({
    categories: ['Push', 'Legs', 'Cardio'],
    exercises: [
        { id: BENCH, name: 'Bench Press', category: 'Push' },
        { id: PRESS, name: 'Overhead Press', category: 'Push' },
        { id: SQUAT, name: 'Squat', category: 'Legs' },
        { id: RUN, name: 'Running', category: 'Cardio' },
    ],
    logs: [
        set(1, '2026-12-07', BENCH, 1, 185, 5),
        set(2, '2026-12-07', BENCH, 2, 185, 4, { comment: 'slow' }),
        set(3, '2026-12-09', SQUAT, 1, 250, 5, { rpe: 3 }),
        set(4, '2026-12-09', SQUAT, 2, 250, 5),
        { id: 5, date: '2026-12-10', exerciseId: RUN, totalTime: 25, distance: 3.1, segments: [{ time: 25, zone: 'Zone 2' }], comment: null },
        set(6, '2026-12-14', BENCH, 1, 190, 5),
        set(7, '2026-12-14', BENCH, 2, 190, 3, { failed: true }),
    ],
    bodyweight: [
        { id: 101, date: '2026-12-01', weight: 182.4, comment: null },
        { id: 102, date: '2026-12-08', weight: 181.2, comment: null },
    ],
    nutrition: [{ id: 201, date: '2026-12-08', meal: null, calories: 2300, protein: 160, fat: 70, carbs: 240 }],
    plans: [
        { id: 'plan-a', name: 'Push Day', exerciseIds: [BENCH, PRESS], favorite: true, targets: { [BENCH]: { unit: 'lb', sets: [{ weight: 135, reps: 5, warmup: true }, { weight: 185, reps: 5 }] } } },
        { id: 'plan-b', name: 'Leg Day', exerciseIds: [SQUAT] },
    ],
    cardioCategory: 'Cardio',
    nutritionGoals: { calorieTarget: 2400, protein: 170, fat: 75, carbs: 240, calorieTargetSet: true },
    profile: { sex: null, heightIn: null },
    reviews: [],
});

module.exports = { demo, set, BENCH, PRESS, SQUAT, RUN };
