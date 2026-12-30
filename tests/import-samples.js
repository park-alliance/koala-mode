// The same few made-up workouts, stored the ways people usually keep them.
// `sets` is what should come out: 'date exercise weight x reps', in the file's
// own unit, plus "warmup" / "failed" where the file says so. Only the reading
// is checked here; matching names and saving is in specs/data.spec.js.
// text: a CSV or text file. sheets: an Excel file (see make-xlsx.js).
// problems: how many rows the app should list as not readable (default 0).
const D = date => ({ date });
const utf16 = s => Buffer.from(`\uFEFF${s}`, 'utf16le');

const LOG = [
    '2026-11-02 Bench Press 135x10', '2026-11-02 Bench Press 185x5', '2026-11-02 Bench Press 185x4',
    '2026-11-02 Squat 225x5', '2026-11-02 Squat 225x5', '2026-11-02 Squat 225x5',
    '2026-11-04 Bench Press 140x10', '2026-11-04 Bench Press 190x5', '2026-11-04 Bench Press 190x3',
    '2026-11-04 Squat 230x5', '2026-11-04 Squat 230x5', '2026-11-04 Squat 230x5',
];
const ROWS = LOG.map(s => s.match(/^(\S+) (.+) (\d+)x(\d+)$/).slice(1).map((v, i) => (i > 1 ? Number(v) : v)));
const us = iso => `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(0, 4)}`;
const csv = (rows, sep = ',') => rows.map(r => r.join(sep)).join('\n');
const dayOf = (rows, d) => rows.filter(r => r[0] === d);
const [DAY1, DAY2] = ['2026-11-02', '2026-11-04'];

module.exports = [
    // ---- one row per set or per exercise ----
    { name: 'one row per set', text: csv([['Date', 'Exercise', 'Weight', 'Reps'], ...ROWS.map(([d, ...r]) => [us(d), ...r])]), sets: LOG },
    { name: 'a "Day" column in front of the date', text: csv([['Day', 'Date', 'Muscle', 'Exercise', 'Weight', 'Reps'], ...ROWS.map(([d, ...r]) => ['Monday', us(d), 'Chest', ...r])]), sets: LOG },
    { name: 'no header row', text: csv(ROWS.map(([d, ...r]) => [us(d), ...r])), sets: LOG },
    { name: 'no header row, with sets', text: '11/2/2026,Squat,3,5,225\n11/4/2026,Squat,3,5,230\n', sets: LOG.filter(s => /Squat/.test(s)) },
    { name: 'sets, reps and weight columns', text: 'Date,Exercise,Sets,Reps,Weight\n11/2/2026,Squat,3,5,225\n11/4/2026,Squat,3,5,230\n', sets: LOG.filter(s => /Squat/.test(s)) },
    { name: 'sets x reps in one column', text: 'Date,Exercise,Sets x Reps,Weight\n11/2/2026,Squat,3x5,225 lbs\n11/4/2026,Squat,3 x 5,230 lbs\n', sets: LOG.filter(s => /Squat/.test(s)) },
    { name: 'lists in the weight and reps cells', text: 'Date,Exercise,Weight,Reps\n11/2/2026,Bench Press,"135, 185, 185","10, 5, 4"\n,Squat,225,5/5/5\n11/4/2026,Bench Press,"140,190,190","10,5,3"\n,Squat,230,"5, 5, 5"\n', sets: LOG },
    { name: 'whole workout in one cell', text: 'Date,Exercise,Sets\n11/2/2026,Bench Press,"135x10, 185x5, 185x4"\n11/2/2026,Squat,225x5x3\n11/4/2026,Bench Press,"140x10, 190x5,3"\n11/4/2026,Squat,3x5 @ 230\n', sets: LOG },
    { name: 'title, blank rows and a total', sheets: { Log: [['My lifting log', '2026'], [null], ['Name: Sam', 'Goal: get strong'], ['Date', 'Exercise', 'Weight', 'Reps'], ...ROWS.map(([d, ...r]) => [D(d), ...r]), [null], ['Total', null, 2350]] }, sets: LOG },
    { name: 'European: day first, semicolons, decimal commas, kg', unit: 'kg', text: 'Datum;Date;Exercise;Weight (kg);Reps\nMo;02.11.2026;Bench Press;82,5;5\nMi;04.11.2026;Bench Press;85;4\n', sets: ['2026-11-02 Bench Press 82.5x5', '2026-11-04 Bench Press 85x4'] },
    { name: 'day first with one typo', text: 'Date,Exercise,Weight,Reps\n14/11/2026,Squat,225,5\n16/11/2026,Squat,225,5\n11/16/2026,Squat,225,5\n', sets: ['2026-11-14 Squat 225x5', '2026-11-16 Squat 225x5'], problems: 1 },
    { name: 'month first with one typo', text: 'Date,Exercise,Weight,Reps\n11/14/2026,Squat,225,5\n11/16/2026,Squat,225,5\n16/11/2026,Squat,225,5\n', sets: ['2026-11-14 Squat 225x5', '2026-11-16 Squat 225x5'], problems: 1 },
    { name: 'dates without a year', text: 'Date,Exercise,Weight,Reps\n12/28,Squat,220,5\nNov 2,Squat,225,5\nWed 11/4,Squat,230,5\n', sets: ['2025-12-28 Squat 220x5', '2026-11-02 Squat 225x5', '2026-11-04 Squat 230x5'] },
    { name: 'units in the cells', text: 'Date,Exercise,Weight,Reps\n11/2/2026,Bench Press,60kg,5 reps\n11/2/2026,Squat,225 lbs,5\n11/2/2026,Pull-ups,BW,8\n11/2/2026,Dips,BW+25,6\n', sets: ['2026-11-02 Bench Press 132.3x5', '2026-11-02 Squat 225x5', '2026-11-02 Pull-ups BWx8', '2026-11-02 Dips 25x6'] },
    { name: 'weight x reps @ effort is not sets x reps @ weight', text: 'Date,Exercise,Set\n11/2/2026,Squat,225x5 @8\n11/2/2026,Squat,225x5 @ RPE 9\n', sets: ['2026-11-02 Squat 225x5', '2026-11-02 Squat 225x5'] },
    { name: 'things that are not a rep count', sheets: { Log: [['Date', 'Exercise', 'Weight', 'Reps'], [D(DAY1), 'Squat', 225, D('2026-08-10')], [D(DAY1), 'Squat', 225, '8-10'], [D(DAY1), 'Squat', 225, 5]] }, sets: ['2026-11-02 Squat 225x5'], problems: 2 },

    // ---- a set per column ----
    { name: 'Set 1, Set 2, Set 3 like "185x5"', text: 'Date,Exercise,Set 1,Set 2,Set 3\n11/2/2026,Bench Press,135x10,185x5,185x4\n,Squat,225x5,225x5,225x5\n11/4/2026,Bench Press,140x10,190x5,190x3\n,Squat,230x5,230x5,230x5\n', sets: LOG },
    { name: 'one weight, reps in Set 1, Set 2, Set 3', text: 'Date,Exercise,Weight,Set 1,Set 2,Set 3,Notes\n11/2/2026,Squat,225,5,5,5,ok\n11/4/2026,Squat,230,5,5,5,\n', sets: LOG.filter(s => /Squat/.test(s)) },
    { name: 'Weight 1, Reps 1, Weight 2, Reps 2', text: 'Date,Exercise,Weight 1,Reps 1,Weight 2,Reps 2,Weight 3,Reps 3\n11/2/2026,Bench Press,135,10,185,5,185,4\n11/2/2026,Squat,225,5,225,5,225,5\n11/4/2026,Bench Press,140,10,190,5,190,3\n11/4/2026,Squat,230,5,230,5,230,5\n', sets: LOG },
    { name: 'Weight, Reps repeated with no numbers', sheets: { Log: [['Date', 'Exercise', 'Weight', 'Reps', 'Weight', 'Reps', 'Weight', 'Reps'], [D(DAY1), 'Bench Press', 135, 10, 185, 5, 185, 4], [D(DAY1), 'Squat', 225, 5, 225, 5, 225, 5], [D(DAY2), 'Bench Press', 140, 10, 190, 5, 190, 3], [D(DAY2), 'Squat', 230, 5, 230, 5, 230, 5]] }, sets: LOG },

    // ---- grids ----
    { name: 'exercises across the top', text: 'Date,Bench Press,Squat,Notes\n11/2/2026,"135x10, 185x5, 185x4",3x5 @ 225,good\n11/4/2026,"140x10, 190x5, 190x3",230x5x3,\n', sets: LOG },
    { name: 'exercises across the top, weight and reps under each', sheets: { Log: [[null, 'Bench Press', null, 'Squat', null], ['Date', 'Weight', 'Reps', 'Weight', 'Reps'], ...[0, 1, 2, 6, 7, 8].map(i => [D(ROWS[i][0]), ROWS[i][2], ROWS[i][3], ROWS[i + 3][2], ROWS[i + 3][3]])] }, sets: LOG },
    { name: 'dates across the top', sheets: { Log: [['Exercise', D(DAY1), D(DAY2)], ['Bench Press', '135x10, 185x5, 185x4', '140x10, 190x5, 190x3'], ['Squat', '225x5x3', '230x5x3']] }, sets: LOG },
    { name: 'dates across the top, planned sets and reps on the left', text: 'Exercise,Sets,Reps,11/2/2026,11/4/2026\nSquat,3,5,225,230\n', sets: LOG.filter(s => /Squat/.test(s)) },

    { name: 'dates across the top, sets, reps and weight under each', sheets: { Log: [[null, D(DAY1), null, null, D(DAY2), null, null], ['Exercise', 'Sets', 'Reps', 'Weight', 'Sets', 'Reps', 'Weight'], ['Squat', 3, 5, 225, 3, 5, 230]] }, sets: LOG.filter(s => /Squat/.test(s)) },

    // ---- blocks and several sheets ----
    { name: 'a sheet per exercise', sheets: Object.fromEntries(['Bench Press', 'Squat'].map(ex => [ex, [['Date', 'Weight', 'Reps'], ...ROWS.filter(r => r[1] === ex).map(r => [D(r[0]), r[2], r[3]])]])), sets: LOG },
    { name: 'a sheet per day', sheets: { '11-2-2026': [['Exercise', 'Weight', 'Reps'], ...dayOf(ROWS, DAY1).map(r => r.slice(1))], '11-4-2026': [['Exercise', 'Weight', 'Reps'], ...dayOf(ROWS, DAY2).map(r => r.slice(1))] }, sets: LOG },
    { name: 'a block per day', sheets: { Log: [DAY1, DAY2].flatMap(d => [[D(d), 'Full body'], ['Exercise', 'Weight', 'Reps'], ...dayOf(ROWS, d).map(r => r.slice(1)), [null]]) }, sets: LOG },
    { name: 'a block per day, later sets marked with an arrow', sheets: { Log: [['Exercise', 'Set', 'Target reps', 'Load', 'Reps'], ['11/2/2026 Lower'], ['Squat', 1, '6\u201310', 225, 5], ['\u21b3 Squat', 2, '6\u201310', 225, 5], ['\u21b3 Squat', 3, '6\u201310', 225, 5], ['11/4/2026 Lower'], ['Squat', 1, '6\u201310', 230, 5], ['\u21b3 Squat', 2, '6\u201310', 230, 5], ['\u21b3', 3, '6\u201310', 230, 5]] }, sets: LOG.filter(s => /Squat/.test(s)) },
    { name: 'a block per day with a set per column', sheets: { Log: [['Date: 11/2/2026'], ['Exercise', 'Set 1', 'Set 2', 'Set 3'], ['Bench Press', '135x10', '185x5', '185x4'], ['Squat', '225x5', '225x5', '225x5'], [null], ['Date: 11/4/2026'], ['Exercise', 'Set 1', 'Set 2', 'Set 3'], ['Bench Press', '140x10', '190x5', '190x3'], ['Squat', '230x5', '230x5', '230x5']] }, sets: LOG },
    { name: 'the exercise on a line above its table', text: 'Squat\nDate,WT,Sets,Reps\n11/2/2026,225,3,5\n11/4/2026,230,3,5\n', sets: LOG.filter(s => /Squat/.test(s)) },
    { name: 'a sheet per year next to a notes sheet', sheets: { 2025: [['Date', 'Exercise', 'Weight', 'Reps'], [D('2025-11-03'), 'Squat', 200, 5]], 2026: [['Date', 'Exercise', 'Weight', 'Reps'], ...ROWS.map(([d, ...r]) => [D(d), ...r])], Ideas: [['Try front squats']] }, sets: ['2025-11-03 Squat 200x5', ...LOG] },

    // ---- notes, typed by hand ----
    { name: 'notes: one line per exercise', text: '11/2/26 Full body\nBench Press 135x10, 185x5, 185x4\nSquat 225 3x5\n\nWed 11/4/26\n- Bench Press: 140x10, 190x5, 190x3\n- Squat 3x5 @ 230lbs\nfelt great today\n', sets: LOG },
    { name: 'notes: sets under the exercise', text: 'Monday, Nov 2, 2026\n\nBench Press\n135 x 10\n185 x 5\n185 x 4\n\nSquat\n225 lbs x 5 reps\n225 lbs x 5 reps\n225 lbs x 5 reps\n\nWednesday, Nov 4, 2026\n\nBench Press\n140 x 10\n190 x 5\n190 x 3\n\nSquat\n3 sets of 5 at 230\n', sets: LOG },
    { name: 'notes: body weight, no year, one line it can\'t read', text: 'Nov 2\nPull-ups 8, 7, 6\nPush-ups 3x20\nSquat 225 for a few\n', sets: ['2026-11-02 Pull-ups BWx8', '2026-11-02 Pull-ups BWx7', '2026-11-02 Pull-ups BWx6', '2026-11-02 Push-ups BWx20', '2026-11-02 Push-ups BWx20', '2026-11-02 Push-ups BWx20'], problems: 1 },
    { name: 'a table from a chat or a Markdown note', text: `| Date | Exercise | Weight | Reps |\n|---|:---:|---|---|\n${ROWS.map(r => `| ${r.join(' | ')} |`).join('\n')}\n`, sets: LOG },

    { name: 'notes: name and date together, shorthand', text: "Push day 11/12/26\nBench - 135x10, 185x5x3\nIncline DB 60s x 10, 10, 8\nTricep pushdown 50 3x12\n\nPull day 11/14/26\nDeadlift 315x5, 335x3 (belt)\nPull ups bw x 10, 8\nCurls 30x10/10/8\nPlank 3x60s\n",
        sets: ['2026-11-12 Bench 135x10', ...Array(3).fill('2026-11-12 Bench 185x5'), '2026-11-12 Incline DB 60x10', '2026-11-12 Incline DB 60x10', '2026-11-12 Incline DB 60x8', ...Array(3).fill('2026-11-12 Tricep pushdown 50x12'), '2026-11-14 Deadlift 315x5', '2026-11-14 Deadlift 335x3', '2026-11-14 Pull ups BWx10', '2026-11-14 Pull ups BWx8', '2026-11-14 Curls 30x10', '2026-11-14 Curls 30x10', '2026-11-14 Curls 30x8'], problems: 1 },
    { name: 'notes: a chat answer with bold and bullets', text: '**November 2, 2026 \u2013 Push**\n* **Bench Press:** 3 sets x 8 reps @ 185 lbs\n\n**November 4, 2026 \u2013 Legs**\n1. Squat \u2013 2 sets of 5 at 225 lbs\n', sets: [...Array(3).fill('2026-11-02 Bench Press 185x8'), '2026-11-04 Squat 225x5', '2026-11-04 Squat 225x5'] },

    // ---- how the file was saved ----
    { name: 'copied from a spreadsheet (tabs)', text: csv([['Date', 'Exercise', 'Weight', 'Reps'], ...ROWS.map(([d, ...r]) => [us(d), ...r])], '\t'), sets: LOG },
    { name: 'Excel "Unicode text"', buffer: utf16(csv([['Date', 'Exercise', 'Weight', 'Reps'], ...ROWS], '\t')), sets: LOG },
    { name: 'Excel CSV with a sep= line, old Windows letters', buffer: Buffer.from('sep=;\nDate;Exercise;Weight;Reps\n2026-11-02;D\u00e9velopp\u00e9;60;5\n', 'latin1'), sets: ['2026-11-02 D\u00e9velopp\u00e9 60x5'] },

    // ---- exports from other apps ----
    { name: 'Strong', text: 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n'
        + '2026-11-02 17:30:12,"Evening Workout",45m,"Bench Press (Barbell)",W,135.0,10,0,0.0,"","",\n2026-11-02 17:30:12,"Evening Workout",45m,"Bench Press (Barbell)",1,185.0,5,0,0.0,"","",8\n'
        + '2026-11-02 17:30:12,"Evening Workout",45m,"Bench Press (Barbell)",Rest Timer,0,0,0,90.0,"","",\n2026-11-02 17:30:12,"Evening Workout",45m,"Pull Up",1,0,8,0,0.0,"","",\n2026-11-02 17:30:12,"Evening Workout",45m,"Running",1,0,0,3.1,1500,"","",\n',
    sets: ['2026-11-02 Bench Press (Barbell) 135x10 warmup', '2026-11-02 Bench Press (Barbell) 185x5', '2026-11-02 Pull Up BWx8'], cardio: 1 },
    { name: 'Strong, semicolons and units', unit: 'kg', text: 'Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes\n1;"2026-11-02 17:30:12";"Push";2700;"Bench Press (Barbell)";1;"82.5";5;"";"";"";"";""\n', sets: ['2026-11-02 Bench Press (Barbell) 82.5x5'] },
    { name: 'Hevy', text: '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"\n'
        + '"Push","2 Nov 2026, 17:30","2 Nov 2026, 18:15","","Bench Press (Barbell)",,"",0,"warmup",135,10,,,\n"Push","2 Nov 2026, 17:30","2 Nov 2026, 18:15","","Bench Press (Barbell)",,"",1,"normal",185,5,,,8\n"Push","2 Nov 2026, 17:30","2 Nov 2026, 18:15","","Running",,"",0,"normal",,,3.1,1500,\n',
    sets: ['2026-11-02 Bench Press (Barbell) 135x10 warmup', '2026-11-02 Bench Press (Barbell) 185x5'], cardio: 1 },
    { name: 'FitNotes', text: 'Date,Exercise,Category,Weight,Weight Unit,Reps,Distance,Distance Unit,Time,Comment\n2026-11-02,Flat Barbell Bench Press,Chest,60.0,kgs,5,,,,\n2026-11-02,Barbell Squat,Legs,225.0,lbs,5,,,,deep\n', sets: ['2026-11-02 Flat Barbell Bench Press 132.3x5', '2026-11-02 Barbell Squat 225x5'] },
    { name: 'Fitbod', unit: 'kg', text: 'Date,Exercise,Reps,Weight(kg),Duration(s),Distance(m),Incline,Resistance,isWarmup,Note,multiplier\n2026-11-02 10:02:51 +0000,Dumbbell Bench Press,10,20.0,0.0,0.0,0.0,0.0,true,,2.0\n2026-11-02 10:02:51 +0000,Dumbbell Bench Press,8,30.0,0.0,0.0,0.0,0.0,false,,2.0\n', sets: ['2026-11-02 Dumbbell Bench Press 20x10 warmup', '2026-11-02 Dumbbell Bench Press 30x8'] },
    { name: 'StrongLifts', text: 'Date (yyyy/mm/dd),Workout,Workout Name,Program Name,Body Weight (LB),Exercise,Sets & Reps,Top Set (Reps x LB),e1RM (LB),Volume (LB),Set 1 (Reps),Set 1 (LB),Set 2 (Reps),Set 2 (LB),Set 3 (Reps),Set 3 (LB)\n2026/11/02,1,Workout A,StrongLifts 5x5,180,Squat,3x5,5x225,262,3375,5,225,5,225,5,225\n', sets: LOG.slice(3, 6) },
    { name: 'Koala Mode', text: 'Type,Date,Exercise,Category,Set,Weight (lb),Reps,RPE (1-5),Effort,Failed,Time (min),Distance (mi),Zones,Bodyweight (lb),Meal,Food,Portions,Calories,Protein (g),Fat (g),Carbs (g),Note\nSet,2026-11-02,Bench Press,Push,1,135,10,,warmup,,,,,,,,,,,,,\nSet,2026-11-02,Bench Press,Push,2,185,5,4,,,,,,,,,,,,,,\nSet,2026-11-02,Bench Press,Push,3,205,1,,,yes,,,,,,,,,,,,\nCardio,2026-11-02,Running,Cardio,,,,,,,25,3.1,,,,,,,,,,\nBodyweight,2026-11-02,,,,,,,,,,,,182.4,,,,,,,,\n', sets: ['2026-11-02 Bench Press 135x10 warmup', '2026-11-02 Bench Press 185x5', '2026-11-02 Bench Press 205x1 failed'], cardio: 1 },

    // ---- weeks and weekdays, no dates ----
    // start: the day picked for "When did Week 1 start?".
    { name: 'a program with week and weekday columns', text: 'Week,Day,Exercise,Sets,Reps,Weight\n1,Monday,Squat,3,5,225\n1,Wednesday,Bench Press,3,5,185\n2,Monday,Squat,3,5,230\n', start: '2026-10-26', sets: [...Array(3).fill('2026-10-26 Squat 225x5'), ...Array(3).fill('2026-10-28 Bench Press 185x5'), ...Array(3).fill('2026-11-02 Squat 230x5')] },
    { name: 'a program with weekdays only, partly filled in', sheets: { 'Week 1': [['Exercise', 'Set', 'Target reps', 'Target RPE', 'Load', 'Reps', 'Actual RPE'], ['MONDAY \u2022 LOWER A'], ['Squat', 1, '6\u201310', '7\u20138'], ['\u21b3 Squat', 2, '6\u201310', '7\u20138'], ['TUESDAY \u2022 UPPER A'], ['Bench Press', 1, '6\u201310', '7\u20138', 185, 5, 8], ['\u21b3 Bench Press', 2, '6\u201310', '7\u20138', 185, 4, 7], ['Dips', 1, '8\u201312', '7\u20138', 'BW', 9]], Deload: [['Exercise', 'Set', 'Target reps', 'Target RPE', 'Load', 'Reps', 'Actual RPE'], ['MONDAY \u2022 LOWER A'], ['Squat', 1, '6\u201310', '6', 135, 5]] }, start: '2026-11-02', sets: ['2026-11-03 Bench Press 185x5', '2026-11-03 Bench Press 185x4', '2026-11-03 Dips BWx9', '2026-11-09 Squat 135x5'] },

    // ---- not a workout log: say so, import nothing ----
    { name: 'two blocks that both count from Week 1', text: 'Exercise,Weight,Reps\nWeek 1,,\nMonday,,\nSquat,225,5\nWeek 2,,\nMonday,,\nSquat,230,5\nWeek 1,,\nMonday,,\nSquat,235,5\n', stops: /Pick the Date column/ },
    { name: 'a program with no weeks or dates', text: 'Exercise,Sets,Reps,Weight\nSquat,3,5,225\nBench Press,3,5,185\n', stops: /Pick the Date column/ },
    { name: 'notes with no dates', text: 'Bench 135x10, 185x5\nSquat 225 3x5\n', stops: /put the date above each workout/ },
    { name: 'a shopping list', text: 'Milk\nEggs\nBread\n', stops: /couldn't find any workouts/i },
    { name: 'an old .xls file', file: 'log.xls', buffer: Buffer.from('d0cf11e0a1b11ae10000', 'hex'), stops: /\.xlsx/ },
    { name: 'a Numbers file', file: 'log.numbers', buffer: Buffer.from('504b0304', 'hex'), stops: /Export/ },
];
