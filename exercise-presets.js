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
// The muscle groups an exercise is likely in: the library's when it's there, else the
// ones its category points at that have the same movement.
function exerciseGroups(name, category, isCardio) {
    if (isCardio) return ['Cardio'];
    const plain = plainExerciseName(name), all = Object.keys(PRESET_EXERCISE_GROUPS), move = exerciseMove(name);
    const known = all.filter(g => PRESET_EXERCISE_GROUPS[g].some(n => plainExerciseName(n) === plain));
    if (known.length) return known;
    if (move === 'press' && /overhead|shoulder|military|\bohp\b/.test(plain)) return ['Shoulders'];
    if (move === 'press' && /bench|incline|decline|push ?up/.test(plain)) return ['Chest'];
    // "Machine Chest Fly" says it; a "Back Squat" isn't for the back.
    const sameMove = groups => groups.filter(g => PRESET_EXERCISE_GROUPS[g].some(n => exerciseMove(n) === move));
    const named = sameMove(presetGroupsForCategory(name, false)), near = presetGroupsForCategory(category, false), moves = sameMove(near);
    return named.length ? named : moves.length ? moves : near;
}

function allPresetExerciseNames() {
    return [...new Set(Object.values(PRESET_EXERCISE_GROUPS).flat())];
}
