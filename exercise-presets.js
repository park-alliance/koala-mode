// Preset exercise library: names only (no demos, no per-user storage).
// Used by the Add Exercise page ("New" under a category's exercise list; tap a
// suggestion to add it) and by the setup wizard's "More" lists. Picking
// one just creates a normal exercise - nothing here is written to
// Firestore, so the list can grow or be renamed freely.

const PRESET_EXERCISE_GROUPS = {
    'Chest': [
        'Bench Press', 'Incline Bench Press', 'Decline Bench Press', 'Close-Grip Bench Press',
        'Dumbbell Press', 'Incline Dumbbell Press', 'Decline Dumbbell Press', 'Floor Press',
        'Machine Chest Press', 'Incline Machine Press', 'Smith Machine Bench Press', 'Smith Machine Incline Press',
        'Chest Fly', 'Incline Dumbbell Fly', 'Pec Deck', 'Cable Crossover', 'Low-to-High Cable Fly',
        'Push-ups', 'Incline Push-ups', 'Deficit Push-ups', 'Weighted Push-ups', 'Chest Dips', 'Svend Press',
    ],
    'Back': [
        'Pull-ups', 'Chin-ups', 'Weighted Pull-ups', 'Assisted Pull-ups', 'Neutral-Grip Pull-ups',
        'Lat Pulldown', 'Close-Grip Lat Pulldown', 'Single Arm Lat Pulldown', 'Straight Arm Pulldown',
        'Barbell Row', 'Pendlay Row', 'Dumbbell Row', 'Chest-Supported Row', 'T-Bar Row', 'Seal Row',
        'Seated Cable Row', 'Single Arm Cable Row', 'Machine Row', 'Inverted Row', 'Meadows Row',
        'Deadlift', 'Rack Pull', 'Back Extension', 'Good Morning', 'Shrugs', 'Dumbbell Shrugs', 'Dumbbell Pullover',
    ],
    'Shoulders': [
        'Overhead Press', 'Seated Dumbbell Press', 'Standing Dumbbell Press', 'Arnold Press', 'Push Press',
        'Machine Shoulder Press', 'Smith Machine Shoulder Press', 'Landmine Press',
        'Lateral Raise', 'Cable Lateral Raise', 'Machine Lateral Raise', 'Front Raise', 'Plate Front Raise',
        'Rear Delt Fly', 'Reverse Pec Deck', 'Face Pulls', 'Upright Row', 'Y Raise', 'Handstand Push-ups',
    ],
    'Biceps': [
        'Bicep Curl', 'Barbell Curl', 'EZ Bar Curl', 'Dumbbell Curl', 'Hammer Curl', 'Preacher Curl',
        'Incline Dumbbell Curl', 'Cable Curl', 'Concentration Curl', 'Spider Curl', 'Bayesian Curl',
        'Rope Hammer Curl', 'Reverse Curl', 'Machine Curl',
    ],
    'Triceps': [
        'Tricep Pushdown', 'Rope Pushdown', 'Overhead Tricep Extension', 'Cable Overhead Extension',
        'Skull Crushers', 'Dumbbell Skull Crushers', 'JM Press', 'Tricep Dips', 'Bench Dips',
        'Diamond Push-ups', 'Tricep Kickback', 'Single Arm Pushdown', 'Machine Tricep Extension',
    ],
    'Forearms': [
        'Wrist Curl', 'Reverse Wrist Curl', "Farmer's Carry", 'Dead Hang', 'Plate Pinch',
    ],
    'Quads': [
        'Squat', 'Front Squat', 'High Bar Squat', 'Box Squat', 'Pause Squat', 'Goblet Squat', 'Safety Bar Squat',
        'Smith Machine Squat', 'Hack Squat', 'Incline Hack Squat', 'Decline Hack Squat', 'Pendulum Squat', 'Belt Squat',
        'Leg Press', 'Single Leg Press', 'Quad Extension Machine', 'Sissy Squat',
        'Bulgarian Split Squat', 'Lunges', 'Walking Lunges', 'Reverse Lunges', 'Step-ups',
    ],
    'Hamstrings & Glutes': [
        'Deadlift', 'Romanian Deadlift', 'Sumo Deadlift', 'Trap Bar Deadlift', 'Stiff Leg Deadlift',
        'Single Leg RDL', 'Dumbbell RDL', 'Hamstring Machine', 'Seated Leg Curl', 'Lying Leg Curl', 'Nordic Curl',
        'Glute Ham Raise', 'Hip Thrust', 'Glute Bridge', 'Single Leg Hip Thrust', 'Cable Pull-Through',
        'Single Leg Cable Kickback', 'Hip Abduction Machine', 'Hip Adduction Machine', 'Kettlebell Swing', 'Reverse Hyper',
    ],
    'Calves': [
        'Calf Raise', 'Standing Calf Raise', 'Seated Calf Raise', 'Leg Press Calf Raise',
        'Single Leg Calf Raise', 'Smith Machine Calf Raise', 'Tibialis Raise',
    ],
    'Core': [
        'Crunches', 'Cable Crunch', 'Machine Crunch', 'Decline Sit-ups', 'Sit-ups',
        'Leg Raises (Flat)', 'Leg Raises (Hanging)', "Captain's Chair Knee Raise", 'Toes to Bar',
        'Ab Wheel Rollout', 'Plank', 'Side Plank', 'Dead Bug', 'Hollow Hold', 'Russian Twist',
        'Pallof Press', 'Cable Woodchop', 'Bicycle Crunch', 'Mountain Climbers', 'Suitcase Carry',
    ],
    'Full Body': [
        'Power Clean', 'Hang Clean', 'Clean and Jerk', 'Snatch', 'Hang Snatch', 'Thruster',
        'Burpees', 'Turkish Get-up', 'Sled Push', 'Sled Pull', 'Battle Ropes', 'Box Jumps', 'Wall Balls',
    ],
    'Cardio': [
        'Run', 'Treadmill', 'Incline Walk', 'Walk', 'Hike', 'Rowing Machine', 'Stairmaster',
        'Elliptical', 'Assault Bike', 'Stationary Bike', 'Cycling', 'Spin Class', 'Swimming',
        'Jump Rope', 'SkiErg', 'Jiu-Jitsu', 'Boxing', 'Yoga',
    ],
};

// Which preset groups a category name points at, matched on words in the
// name so the user's own category names ("Push Day", "Legs (Posterior)",
// "Upper") still get sensible suggestions. No match = no browse list,
// but typing still searches the whole library.
const PRESET_CATEGORY_MATCHERS = [
    [/posterior|ham|glute/i, ['Hamstrings & Glutes', 'Calves']],
    [/anterior|quad/i, ['Quads']],
    [/^(?!.*(posterior|anterior)).*(leg|lower)/i, ['Quads', 'Hamstrings & Glutes', 'Calves']],
    [/push/i, ['Chest', 'Shoulders', 'Triceps']],
    [/pull/i, ['Back', 'Biceps', 'Forearms']],
    [/upper/i, ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps']],
    [/\barms?\b/i, ['Biceps', 'Triceps', 'Forearms']],
    [/chest|pec/i, ['Chest']],
    [/back|\blats?\b/i, ['Back']],
    [/shoulder|delt/i, ['Shoulders']],
    [/bicep/i, ['Biceps']],
    [/tricep/i, ['Triceps']],
    [/forearm|grip/i, ['Forearms']],
    [/calf|calves/i, ['Calves']],
    [/core|abs?\b/i, ['Core']],
    [/full|olympic|crossfit|conditioning/i, ['Full Body']],
    [/cardio|run|endurance/i, ['Cardio']],
];

function presetGroupsForCategory(category, isCardio) {
    if (isCardio) return ['Cardio'];
    const groups = [];
    PRESET_CATEGORY_MATCHERS.forEach(([re, list]) => {
        if (re.test(category)) list.forEach(g => { if (!groups.includes(g)) groups.push(g); });
    });
    return groups;
}

// Ready-made workouts for a new program, by days a week. Each muscle comes up about
// twice a week, except in Push / Pull / Legs once through. Other names an exercise may
// have in someone's list, or a close stand-in, are in READY_ALSO. The A or B goes when
// a split has only one of them.
const READY_WORKOUTS = {
    'full-a': ['Full Body A', ['Squat', 'Bench Press', 'Barbell Row', 'Lateral Raise', 'Calf Raise']],
    'full-b': ['Full Body B', ['Deadlift', 'Overhead Press', 'Lat Pulldown', 'Bulgarian Split Squat', 'Bicep Curl']],
    'full-c': ['Full Body C', ['Leg Press', 'Incline Bench Press', 'Seated Cable Row', 'Hamstring Machine', 'Tricep Pushdown']],
    push: ['Push A', ['Bench Press', 'Overhead Press', 'Incline Bench Press', 'Lateral Raise', 'Tricep Pushdown']],
    pull: ['Pull A', ['Barbell Row', 'Lat Pulldown', 'Seated Cable Row', 'Face Pulls', 'Bicep Curl']],
    legs: ['Legs', ['Squat', 'Deadlift', 'Leg Press', 'Hamstring Machine', 'Calf Raise']],
    'push-b': ['Push B', ['Overhead Press', 'Dumbbell Press', 'Chest Fly', 'Lateral Raise', 'Overhead Tricep Extension']],
    'pull-b': ['Pull B', ['Pull-ups', 'Seated Cable Row', 'Shrugs', 'Face Pulls', 'Hammer Curl']],
    'legs-a': ['Legs A', ['Squat', 'Leg Press', 'Hip Thrust', 'Hamstring Machine', 'Calf Raise']],
    'legs-b': ['Legs B', ['Deadlift', 'Bulgarian Split Squat', 'Quad Extension Machine', 'Hamstring Machine', 'Calf Raise']],
    'upper-a': ['Upper A', ['Bench Press', 'Barbell Row', 'Overhead Press', 'Lat Pulldown', 'Tricep Pushdown']],
    'upper-b': ['Upper B', ['Incline Bench Press', 'Pull-ups', 'Seated Cable Row', 'Lateral Raise', 'Bicep Curl']],
    'lower-a': ['Lower A', ['Squat', 'Leg Press', 'Hamstring Machine', 'Calf Raise', 'Cable Crunch']],
    'lower-b': ['Lower B', ['Deadlift', 'Bulgarian Split Squat', 'Quad Extension Machine', 'Calf Raise', 'Leg Raises (Hanging)']],
};
const READY_SPLITS = {
    2: ['full-a', 'full-b'],
    3: ['full-a', 'full-b', 'full-c'],
    ppl: ['push', 'pull', 'legs'], // 3 days, for someone with Push and Pull categories
    4: ['upper-a', 'lower-a', 'upper-b', 'lower-b'],
    5: ['upper-a', 'lower-a', 'push-b', 'pull-b', 'legs-b'],
    6: ['push', 'pull', 'legs-a', 'push-b', 'pull-b', 'legs-b'],
};
const READY_ALSO = {
    'Squat': ['Back Squat', 'Barbell Squat', 'High Bar Squat'],
    'Deadlift': ['Conventional Deadlift', 'Barbell Deadlift', 'Romanian Deadlift', 'Trap Bar Deadlift'],
    'Bench Press': ['Barbell Bench Press', 'Flat Bench Press', 'Barbell Bench', 'Bench'],
    'Incline Bench Press': ['Incline Barbell Bench Press', 'Incline Dumbbell Press', 'Incline Press'],
    'Dumbbell Press': ['Dumbbell Bench Press', 'Flat Dumbbell Press', 'Machine Chest Press'],
    'Chest Fly': ['Pec Deck', 'Cable Crossover', 'Cable Fly', 'Dumbbell Fly'],
    'Overhead Press': ['Shoulder Press', 'Military Press', 'Barbell Overhead Press', 'Seated Dumbbell Press'],
    'Lateral Raise': ['Dumbbell Lateral Raise', 'Lat Raise', 'Cable Lateral Raise', 'Side Raise'],
    'Barbell Row': ['Bent Over Row', 'Bent Over Barbell Row', 'Pendlay Row', 'Dumbbell Row'],
    'Seated Cable Row': ['Cable Row', 'Seated Row', 'Machine Row', 'Chest-Supported Row', 'Dumbbell Row'],
    'Lat Pulldown': ['Pulldown', 'Cable Pulldown', 'Lat Pull Down'],
    'Pull-ups': ['Chin-ups', 'Assisted Pull-ups', 'Neutral-Grip Pull-ups'],
    'Face Pulls': ['Rear Delt Fly', 'Reverse Pec Deck'],
    'Shrugs': ['Dumbbell Shrugs', 'Barbell Shrugs'],
    'Bicep Curl': ['Dumbbell Curl', 'Barbell Curl', 'EZ Bar Curl', 'Cable Curl'],
    'Hammer Curl': ['Rope Hammer Curl', 'Preacher Curl'],
    'Tricep Pushdown': ['Triceps Pushdown', 'Rope Pushdown', 'Cable Pushdown'],
    'Overhead Tricep Extension': ['Cable Overhead Extension', 'Tricep Extension', 'Skull Crushers'],
    'Leg Press': ['Hack Squat'],
    'Hip Thrust': ['Barbell Hip Thrust', 'Glute Bridge'],
    'Bulgarian Split Squat': ['Split Squat', 'Lunges', 'Walking Lunges'],
    'Hamstring Machine': ['Leg Curl', 'Hamstring Curl', 'Seated Leg Curl', 'Lying Leg Curl'],
    'Quad Extension Machine': ['Leg Extension', 'Quad Extension'],
    'Calf Raise': ['Standing Calf Raise', 'Seated Calf Raise'],
    'Cable Crunch': ['Crunches', 'Machine Crunch'],
    'Leg Raises (Hanging)': ['Hanging Leg Raise', 'Leg Raises (Flat)', 'Leg Raises'],
};

// The kind of movement in a name, so a press is swapped for a press.
const EXERCISE_MOVES = [
    [/calf raise|tibialis/, 'calf'],
    [/leg press|squat|lunge|step up/, 'squat'],
    [/deadlift|\brdl\b|good morning|pull through|swing|rack pull/, 'hinge'],
    [/thrust|bridge/, 'thrust'],
    [/leg curl|hamstring curl|hamstring machine|nordic|glute ham/, 'leg curl'],
    [/quad extension|leg extension|knee extension/, 'leg extension'],
    [/raise/, 'raise'],
    [/pull up|pullup|chin up|chinup|pull ?down|\blats?\b/, 'pull'],
    [/rear delt|reverse pec|reverse fly|face pull/, 'rear delt'],
    [/\bfl(y|ye|ies)\b|pec deck|crossover/, 'fly'],
    [/push ?down|extension|skull|kickback/, 'extension'],
    [/\bdips?\b/, 'dip'],
    [/push up|pushup|press\b|bench/, 'press'],
    [/\brows?\b/, 'row'],
    [/curl/, 'curl'],
    [/shrug/, 'shrug'],
    [/crunch|sit up/, 'crunch'],
    [/plank|hollow|dead bug|rollout/, 'plank'],
];
function plainExerciseName(name) {
    return name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/s\b/g, '').replace(/\s+/g, ' ').trim();
}
function exerciseMove(name) {
    const plain = plainExerciseName(name), hit = EXERCISE_MOVES.find(([re]) => re.test(plain) || re.test(name.toLowerCase()));
    return hit ? hit[1] : null;
}
function allPresetExerciseNames() {
    return [...new Set(Object.values(PRESET_EXERCISE_GROUPS).flat())];
}
