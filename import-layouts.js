// ============ IMPORT: READING DIFFERENT LAYOUTS (Tools > Data) ============
// People keep workouts in all sorts of shapes. Everything here turns one
// sheet, text file or pasted note into a plain table - a row per set or per
// exercise, with a header row - which spreadsheet-import.js then matches,
// reviews and imports. Handled, besides a plain table:
//   - Set 1 / Set 2 / Set 3 columns, or Weight and Reps repeated per set
//   - exercises across the top, or dates across the top
//   - a sheet per exercise, a sheet per day, a dated block per day
//   - notes typed by hand ("Bench 135x10, 185x5" under a date)
// Every one of these has a sample in tests/import-samples.js. A layout that
// isn't recognized stays as it is, and the columns can be picked by hand.
// Dates and weights are passed on as written; spreadsheet-import.js reads them.

const IMPORT_FLAT_HEADERS = ['Date', 'Exercise', 'Weight', 'Reps', 'Sets', 'Effort', 'Failed', 'Notes'];
const IMPORT_MAX_SETS_PER_ROW = 20;

// ---- sets written as text ----

// "135x10, 185x5", "3x5 @ 225", "225x5x3", "225 3x5", "3 sets of 5 at 225",
// "185: 5,5,4", "BW x 8", "8, 7, 6" -> [{ weight, reps, warmup, failed, note }],
// weight as written ("60kg") or null. Null when any part of it can't be read.
//   bare: a single number counts, as reps (a Reps cell)
//   weighted: the weight is in another cell, so "12x8" is sets x reps
function readSetsText(raw, { bare = false, weighted = false } = {}) {
    let s = String(raw ?? '').toLowerCase().trim();
    if (!/\d/.test(s) || s.length > 300) return null;
    const notes = [];
    s = s.replace(/\(([^)]*)\)/g, (m, t) => { notes.push(t.trim()); return ` ${/^(w|f|wu|warm.?up|fail(ed)?)$/.test(t.trim()) ? t : ''} `; })
        .replace(/[\u00d7\u2715*]/g, 'x')
        .replace(/\bbody ?weight\b/g, 'bw').replace(/\bbw\s*\+\s*/g, 'bw+')
        .replace(/(\d)\s*sets?\s*(?:of|x|,)?\s*(?=\d)/g, '$1x')
        .replace(/(?:@\s*)?\brpe\s*\d+(?:\.\d)?/g, ' ')
        .replace(/(\d)\s*reps?\b/g, '$1 ')
        .replace(/(\d\s*(?:kgs?|lbs?)?)\s+for\s+(?=\d)/g, '$1x')
        .replace(/(^|[^\dx,.])(\d{2,3}),(\d{1,2})(?=\s*(?:kg|x))/g, '$1$2.$3')
        .replace(/(\d)'?s(?=\s*x)/g, '$1') // "60s x 10", the 60 lb dumbbells
        .replace(/\s*x\s*(?=\d)/g, 'x')
        .replace(/(x\d+)\s+(?=(?:bw|\d+(?:\.\d+)?\s*(?:kgs?|lbs?)?)x\d)/g, '$1, ');
    const pieces = s.split(/[,;\n]+|\s(?:and|then|&)\s|\/(?=\s*\d)/).map(p => p.trim().replace(/^set\s*\d+\s*[:.-]\s*/, '')).filter(Boolean);
    const W = '(bw(?:\\+\\d+(?:\\.\\d+)?)?|\\+?\\d+(?:\\.\\d+)?)\\s*(kgs?|lbs?)?';
    const END = '\\+?(?:\\s*/?\\s*([a-z].*))?$';
    const re = body => new RegExp(`^${body}${END}`);
    const big = pieces.some(p => { const m = p.match(/^(\d+(?:\.\d+)?)x\d+/); return m && Number(m[1]) > 10; });
    const out = [];
    let carried; // the weight before it, for "185x5, 5, 4"
    let onlyReps = true;
    for (const piece of pieces) {
        let warmup = false, failed = false;
        const p = piece.replace(/(^|[\s\d])(w|wu|warm.?ups?)(?=\s|$)/, (m, a) => { warmup = true; return a; })
            .replace(/([\s\d])(f|fail(?:ed)?|miss(?:ed)?)(?=\s|$)/, (m, a) => { failed = true; return a; }).trim();
        let sets = 1, reps, weight = null, tail, m;
        const num = v => Number(String(v).replace(/^(bw)?\+?/, '')) || 0;
        const put = (n, r, w, unit, t) => { sets = Number(n); reps = Number(r); weight = w === null ? null : `${w}${unit || ''}`; tail = t; };
        if ((m = p.match(re(`(\\d+)x(\\d+)\\s*(?:@|at\\b)\\s*${W}`)))) {
            // "225x5 @ 8" is a weight, reps and how hard it was
            if (Number(m[1]) > IMPORT_MAX_SETS_PER_ROW && num(m[3]) <= 10 && !m[4]) put(1, m[2], m[1], '', m[5]);
            else put(m[1], m[2], m[3], m[4], m[5]);
        } else if ((m = p.match(re(`${W}x(\\d+)x(\\d+(?:\\.\\d+)?)\\s*(kgs?|lbs?)?`)))) {
            // weight x reps x sets, or sets x reps x weight
            if (!m[2] && !/bw/.test(m[1]) && (m[5] || Number(m[1]) <= Number(m[4]))) put(m[1], m[3], m[4], m[5], m[6]);
            else put(m[4], m[3], m[1], m[2], m[6]);
        } else if ((m = p.match(re(`(\\d+)x(\\d+)\\s+${W}`))) && Number(m[1]) <= 10 && (m[4] || num(m[3]) >= 20)) put(m[1], m[2], m[3], m[4], m[5]);
        else if ((m = p.match(re(`${W}\\s*[:-]?\\s+(\\d+)x(\\d+)`)))) put(m[3], m[4], m[1], m[2], m[5]);
        else if ((m = p.match(re(`${W}x(\\d+(?:\\.\\d+)?)\\s*(kgs?|lbs?)?`)))) {
            const plain = !m[2] && /^\d+$/.test(m[1]);
            if (m[4] || (plain && Number(m[1]) <= 30 && Number(m[3]) >= 45)) put(1, m[1], m[3], m[4], m[5]);
            else if (plain && (weighted || (Number(m[1]) <= 10 && !big))) put(m[1], m[3], null, '', m[5]);
            else put(1, m[3], m[1], m[2], m[5]);
        } else if ((m = p.match(re(`(\\d+)\\s*(?:@|at\\b)\\s*${W}`))) && (m[3] || num(m[2]) >= Number(m[1]))) put(1, m[1], m[2], m[3], m[4]);
        else if ((m = p.match(new RegExp(`^${W}\\s*[:-]\\s*(\\d+)$`))) && num(m[1]) >= 20) put(1, m[3], m[1], m[2]);
        else if ((m = p.match(new RegExp(`^${W}((?:\\s+\\d{1,2}){2,})$`))) && num(m[1]) >= 20) {
            m[3].trim().split(/\s+/).forEach(r => out.push({ weight: `${m[1]}${m[2] || ''}`, reps: Number(r), warmup, failed, note: null }));
            onlyReps = false;
            continue;
        } else if ((m = p.match(re('(\\d{1,3})')))) {
            put(1, m[1], carried ?? null, '', m[2]);
            if (carried === undefined && pieces.length === 1 && !bare) return null;
        } else return null;
        // A time or a distance ("3x60s", "5 km") isn't a rep count.
        if (tail && /^(s|secs?|seconds?|mins?|minutes?|m|mi|miles?|kms?|kgs?|lbs?|hours?|hrs?)\b/.test(tail)) return null;
        if (sets > IMPORT_MAX_SETS_PER_ROW || sets < 1 || !Number.isInteger(reps)) return null;
        if (!/^\d+\D*$/.test(p) || /x/.test(p)) onlyReps = false;
        if (weight !== null) carried = weight;
        const note = [tail, ...(out.length ? [] : notes)].filter(t => t && !/^(w|f|wu|warm.?up|fail(ed)?)$/.test(t)).join(', ') || null;
        for (let i = 0; i < sets; i++) out.push({ weight, reps, warmup, failed, note: i ? null : note });
    }
    // A plain list ("8, 7, 6") is reps; mixed with sets it follows their weight.
    return out.length && (onlyReps ? pieces.length > 1 || bare : true) ? out : null;
}

// ---- small tests on cells ----

const importFilled = row => (row || []).filter(v => v !== '' && v !== undefined);
const importIsDate = (v, loose = false) => !/^\d+(\.\d+)?$/.test(v) && !!(importParseDate(v, false, loose) || importParseDate(v, true, loose));

// What a header says about its column, for layouts with a column per set.
function importColumnKind(header) {
    const h = String(header || '').toLowerCase();
    if (/^\d|volume|1rm|total|top|max|best|body|target|goal|average|avg|rest|rpe|sets?\s*(x|&|and)/.test(h)) return null;
    if (/\breps?\b|^r\s*\d+$/.test(h)) return 'reps';
    if (/weight|^wt\b|\blbs?\b|\bkgs?\b|load|^w\s*\d+$/.test(h)) return 'weight';
    if (/^(set|s)\s*#?\s*\d+$/.test(h)) return 'set';
    if (/^sets$/.test(h)) return 'sets';
    return null;
}
const importKnownExercise = name => /[a-z]/i.test(name) && guessImportExercise(name) !== 'new';
const importUnitLabel = headers => (headers.some(h => /\bkgs?\b/i.test(h)) ? 'Weight (kg)' : 'Weight');

function flatImportTable(name, unitLabel, records, extra = {}) {
    const headers = [...IMPORT_FLAT_HEADERS];
    headers[2] = unitLabel;
    // Columns with nothing in them only add noise to the Columns step.
    const keep = headers.map((h, i) => i).filter(i => i < 4 || records.some(r => (r[i] ?? '') !== ''));
    return {
        name, headers: keep.map(i => headers[i]), body: records.map(r => keep.map(i => String(r[i] ?? ''))),
        key: 'flat', reshaped: true, ...extra,
    };
}
// A cell that holds a whole set ("185x5") goes in Reps; a lone number is a
// weight, with sets and reps from their own columns when there are any.
function importCellRecord(date, exercise, cell, { weight = '', reps = '', sets = '' } = {}, notes = '') {
    const text = readSetsText(cell);
    if (text) return [date, exercise, weight, cell, '', '', '', notes];
    if (weight !== '') return [date, exercise, weight, cell, '', '', '', notes];
    return [date, exercise, cell, reps, sets, '', '', notes];
}

// ---- one sheet -> one table ----

function readImportSheet(sheet) {
    const rows = sheet.rows;
    const plain = plainImportTable(sheet);
    const map = guessImportColumns(plain.headers, plain.body);
    const found = datesAcrossTable(sheet) || groupedColumnsTable(sheet) || exerciseColumnsTable(sheet, plain, map);
    if (found) return found;
    // Nothing that looks like a header: more likely typed notes than a table.
    const notes = !plain.named && map.date < 0 && notesTable(sheet, rows);
    if (notes) return notes;
    let table = plain;
    const has = m => m.weight >= 0 || m.reps >= 0;
    if (map.date < 0 && (importIsWide(plain.headers) || (map.exercise >= 0 && has(map)))) {
        table = datedBlocksTable(sheet, plain) || table;
    }
    table = namedSheetTable(sheet, table);
    table = setColumnsTable(table);
    const m = guessImportColumns(table.headers, table.body);
    if (m.date >= 0 && m.exercise >= 0 && has(m)) return { ...table, complete: true };
    // Clear column names and only the date missing: still a table, not notes.
    if (plain.named && m.exercise >= 0 && m.weight >= 0 && m.reps >= 0) return table;
    return notesTable(sheet, rows) || table;
}

function plainImportTable(sheet) {
    const rows = sheet.rows;
    const h = findHeaderRow(rows);
    const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
    const headers = Array.from({ length: width }, (_, i) => (rows[h] && rows[h][i]) || `Column ${columnLetter(i)}`);
    return { name: sheet.name, headers, headerRow: h, named: h >= 0 && (importRolesNamed(rows[h]) > 1 || importIsWide(rows[h])), body: rows.slice(h + 1), key: headers.join('|').toLowerCase() };
}

// Dates across the top, exercises down the side.
function datesAcrossTable(sheet) {
    const rows = sheet.rows;
    const first = rows.findIndex(r => importFilled(r).length > 1);
    for (let i = Math.max(first, 0); i < Math.min(rows.length - 1, 15); i++) {
        const cols = rows[i].map((v, c) => c).filter(c => c > 0 && rows[i][c] && importIsDate(rows[i][c], i === first));
        if (cols.length < 2 || cols.length < importFilled(rows[i].slice(cols[0])).length / 2) continue;
        if (cols.some(c => importIsDate(rows[i + 1][c] || ''))) return null; // two date columns in a plain table
        const kinds = rows[i + 1].map(importColumnKind);
        const grouped = kinds.some((k, c) => k && c >= cols[0]);
        const heads = rows[i].map((v, c) => v || (grouped ? rows[i + 1][c] : '') || '');
        const body = rows.slice(i + (grouped ? 2 : 1));
        const side = heads.map((v, c) => c).filter(c => c < cols[0]);
        const exCol = side.find(c => body.some(r => /[a-z]{2}/i.test(r[c] || '')));
        if (exCol === undefined) return null;
        const base = kind => side.find(c => c !== exCol && importColumnKind(heads[c]) === kind);
        const at = (r, c) => (c === undefined ? '' : r[c] || '');
        const records = [];
        cols.forEach((c, n) => body.forEach(r => {
            const exercise = r[exCol];
            if (!exercise) return;
            if (grouped) {
                const group = kinds.map((k, x) => x).filter(x => x >= c && x < (cols[n + 1] ?? Infinity));
                records.push(...groupRecords(rows[i][c], exercise, r, group, kinds));
            } else if (r[c]) records.push(importCellRecord(rows[i][c], exercise, r[c], { reps: at(r, base('reps')), sets: at(r, base('sets')) }));
        }));
        if (records.length) return flatImportTable(sheet.name, importUnitLabel([...rows[i], ...rows[i + 1], sheet.name]), records, { complete: true });
    }
    return null;
}

// The Weight / Reps / Sets cells under one heading, as one record per set.
function groupRecords(date, exercise, row, cols, kinds, notes = '') {
    const of = kind => cols.filter(c => kinds[c] === kind);
    const [weights, reps, sets] = [of('weight'), of('reps'), of('sets')];
    if (!reps.length) return weights.concat(of('set')).filter(c => row[c]).map(c => importCellRecord(date, exercise, row[c], {}, notes));
    return reps.map((c, n) => [date, exercise, row[weights[n] ?? weights[0]] || '', row[c] || '', row[sets[0]] || '', '', '', n ? '' : notes])
        .filter(r => r[3] !== '' || (r[2] !== '' && weights.length === reps.length));
}

// An exercise name over its own Weight and Reps columns, dates down the side.
function groupedColumnsTable(sheet) {
    const rows = sheet.rows;
    for (let i = 1; i < Math.min(rows.length - 1, 15); i++) {
        const kinds = rows[i].map(importColumnKind);
        if ((!kinds.includes('reps') && !kinds.includes('weight')) || rows[i].some(v => /^\d/.test(v))) continue;
        if (rows[i].some(v => /exercise|movement|\blift\b/i.test(v))) return null;
        const above = rows[i - 1];
        const starts = above.map((v, c) => c).filter(c => c > 0 && /[a-z]{2}/i.test(above[c] || ''));
        if (!starts.length || (starts.length < 2 && !importKnownExercise(above[starts[0]]))) return null;
        if (starts.some(c => /^(date|notes?)$/i.test(above[c]))) return null;
        const body = rows.slice(i + 1);
        const dateCol = rows[i].findIndex((v, c) => c < starts[0] && body.some(r => importIsDate(r[c] || '', true)));
        const dateAt = dateCol >= 0 ? dateCol : 0;
        const notesCol = rows[i].findIndex(v => /note|comment/i.test(v));
        const records = [];
        let date = '';
        body.forEach(r => {
            if (r[dateAt]) date = r[dateAt];
            starts.forEach((c, n) => {
                const cols = kinds.map((k, x) => x).filter(x => x >= c && x < (starts[n + 1] ?? Infinity));
                records.push(...groupRecords(date, above[c], r, cols, kinds, n ? '' : r[notesCol] || ''));
            });
        });
        return records.length ? flatImportTable(sheet.name, importUnitLabel(rows[i]), records, { complete: true }) : null;
    }
    return null;
}

// A date column, then a column per exercise with "185x5" or "3x5 @ 225" in it.
function exerciseColumnsTable(sheet, { headers, body }, map) {
    if (map.date < 0 || headers.some(h => /exercise|movement|\blift\b/i.test(h))) return null;
    const notesCol = map.notes;
    const cols = headers.map((h, c) => c).filter(c => {
        if (c === map.date || c === notesCol || importColumnKind(headers[c]) || /^column [a-z]+$|^(sets?|reps|results?|workout|body.?weight|bw|weight|duration|time)\b/i.test(headers[c])) return false;
        const vals = body.map(r => r[c] || '').filter(Boolean);
        const sets = vals.filter(v => readSetsText(v)).length;
        return vals.length && (sets >= vals.length * 0.6 || (importKnownExercise(headers[c]) && vals.some(v => /^\d/.test(v))));
    });
    if (!cols.length || (cols.length < 2 && !importKnownExercise(headers[cols[0]]))) return null;
    const records = [];
    let date = '';
    body.forEach(r => {
        if (r[map.date]) date = r[map.date];
        cols.filter(c => r[c]).forEach((c, n) => records.push(importCellRecord(date, headers[c], r[c], {}, n || notesCol < 0 ? '' : r[notesCol] || '')));
    });
    return flatImportTable(sheet.name, importUnitLabel(headers), records, { complete: true });
}

// No date column, but rows like "11/2/2026 - Push" between the exercises.
function datedBlocksTable(sheet, { headers, headerRow }) {
    const head = headers.join('|').toLowerCase();
    let date = '', dates = 0;
    const body = [];
    sheet.rows.forEach((row, i) => {
        const filled = importFilled(row);
        const text = filled.join(' ');
        const day = filled.length <= 3 ? takeImportDate(text) || (text.match(/\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}/) || []).slice(0, 1).map(raw => ({ raw, rest: '' }))[0] : null;
        if (day && importIsDate(day.raw, true) && !readSetsText(day.rest)) { date = day.raw; dates++; return; }
        if (i <= headerRow || headers.map((h, c) => row[c] || h).join('|').toLowerCase() === head && filled.length > 1) return;
        body.push([date, ...row]);
    });
    return dates ? { name: sheet.name, headers: ['Date', ...headers], body, key: `date|${head}`, reshaped: true } : null;
}

// A date or an exercise that's only in the sheet's name.
function namedSheetTable(sheet, table) {
    const map = guessImportColumns(table.headers, table.body);
    if (map.weight < 0 && map.reps < 0 && !importIsWide(table.headers)) return table;
    const add = (label, value, extra) => ({ ...table, ...extra, headers: [label, ...table.headers], body: table.body.map(r => [value, ...r]), key: `${label}|${table.key}`, reshaped: true });
    if (map.date < 0) {
        const day = takeImportDate(sheet.name.replace(/_/g, '-'));
        return day && importIsDate(day.raw, true) ? add('Date', day.raw) : table;
    }
    // "Bench Press" on a line of its own above the table.
    const title = map.exercise < 0 && table.headerRow > 0 ? importFilled(sheet.rows[table.headerRow - 1]) : [];
    if (title.length === 1 && importKnownExercise(title[0])) return add('Exercise', title[0]);
    const named = map.exercise < 0 || !table.headers.some(h => /exercise|movement|lift/i.test(h)) && importKnownExercise(sheet.name);
    if (named && (sheet.several ? !/^(sheet|log|data)?\s*\d*$/i.test(sheet.name) : importKnownExercise(sheet.name))) {
        return add('Exercise', sheet.name, { sheetIsExercise: true });
    }
    return table;
}

function importIsWide(headers) {
    const kinds = headers.map(importColumnKind);
    return kinds.filter(k => k === 'set').length > 1 || kinds.filter(k => k === 'reps').length > 1;
}

// "Set 1, Set 2, Set 3", "Weight 1, Reps 1, Weight 2, Reps 2" and the like:
// one row per set instead.
function setColumnsTable(table) {
    const { headers, body } = table;
    if (!importIsWide(headers)) return table;
    const kinds = headers.map(importColumnKind);
    const of = kind => headers.map((h, c) => c).filter(c => kinds[c] === kind);
    // Without the set columns, so "Weight 1" isn't taken for the weight column.
    const map = guessImportColumns(headers.map((h, c) => (kinds[c] ? '' : h)), body.map(r => r.map((v, c) => (kinds[c] ? '' : v))));
    if (map.exercise < 0) return table;
    const [weights, reps, setCols] = [of('weight'), of('reps'), of('set')];
    const records = [];
    let date = '', exercise = '';
    body.forEach(r => {
        const at = c => (c === undefined || c < 0 ? '' : r[c] || '');
        date = at(map.date) || date;
        exercise = at(map.exercise) || exercise;
        const notes = at(map.notes);
        const mine = setCols.length > 1
            ? setCols.filter(c => at(c)).map(c => {
                if (at(weights[0]) || at(reps[0]) || readSetsText(at(c))) return importCellRecord(date, exercise, at(c), { weight: at(weights[0]), reps: at(reps[0]) });
                return [date, exercise, '', at(c)];
            })
            : reps.map((c, n) => [date, exercise, at(weights.length === 1 ? weights[0] : weights[n]), at(c)]).filter(x => x[3] !== '');
        if (mine.length) mine[0][7] = notes;
        records.push(...mine);
    });
    return records.length ? flatImportTable(table.name, importUnitLabel(headers), records, { sheetIsExercise: table.sheetIsExercise }) : table;
}

// ---- notes typed by hand ----

const IMPORT_MONTH_RE = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';

// A date at the start of a line: "11/2/26 Push" -> { raw: '11/2/26', rest: 'Push' }.
function takeImportDate(line) {
    const s = String(line).trim().replace(/^[#*\s]*(?:date\s*:?\s*)?/i, '').replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, '');
    const m = s.match(new RegExp(`^(\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2}|\\d{1,2}/\\d{1,2}|${IMPORT_MONTH_RE}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+${IMPORT_MONTH_RE}(?:,?\\s+\\d{4})?)(?=$|[\\s:,)-])\\s*[:,)-]*\\s*(.*)$`, 'i'));
    return m ? { raw: m[1], rest: m[2].replace(/^\*+|\*+$/g, '').trim() } : null;
}

// "Push day 11/2/26" -> the same.
function takeImportDateAtEnd(line) {
    const m = line.match(/^([^\d]{2,40}?)[\s,:(-]+(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2}))\)?$/);
    return m ? { raw: m[2], rest: m[1].trim() } : null;
}

// "Bench Press: 135x10, 185x5" -> { exercise, sets }.
function readNoteLine(line) {
    const words = line.split(/\s+/);
    for (let i = 1; i < Math.min(words.length, 8); i++) {
        if (!/^(\d|\+|bw|body)/i.test(words[i])) continue;
        const exercise = words.slice(0, i).join(' ').replace(/[\s:,\u2013-]+$/, '');
        const sets = /[a-z]{2}/i.test(exercise) && readSetsText(words.slice(i).join(' '));
        if (sets) return { exercise, sets };
    }
    return null;
}

function notesTable(sheet, rows) {
    const lines = (sheet.text !== undefined ? sheet.text.split(/\r?\n/) : rows.map(r => importFilled(r).join(' ')))
        .map(l => l.trim().replace(/^(?:[-*\u2022\u00b7>#]+|\d+[.)])\s+/, '').replace(/\*\*/g, '').replace(/\s[\u2013\u2014]\s/g, ' - ').trim()).filter(Boolean);
    const records = [];
    let date = '', exercise = '', good = 0, dated = false;
    const add = (ex, sets) => sets.forEach(s => { good++; records.push([date, ex, s.weight ?? '', s.reps, '', s.warmup ? 'warmup' : '', s.failed ? 'yes' : '', s.note || '']); });
    const skip = /^(body ?weight|bw|weight|sleep|calories|protein|total|volume|rest|time|duration|week|day)\b/i;
    lines.forEach((line, i) => {
        // Right under an exercise, "10/8" is reps rather than a day.
        const day = exercise && /^\d{1,2}\/\d{1,2}$/.test(line) && !records.some(r => r[1] === exercise && r[0] === date) ? null : takeImportDate(line) || takeImportDateAtEnd(line);
        if (day && importIsDate(day.raw, true)) {
            date = day.raw;
            dated = true;
            exercise = '';
            line = day.rest;
            if (!line) return;
        }
        if (skip.test(line) && !/^(week|day)/i.test(line)) return;
        const alone = readSetsText(line, { bare: !!exercise });
        if (alone) { if (exercise) add(exercise, alone); return; }
        const both = readNoteLine(line);
        if (both) { exercise = both.exercise; add(exercise, both.sets); return; }
        const next = lines[i + 1] || '';
        const name = line.replace(/[:\s]+$/, '');
        if (/[a-z]{2}/i.test(name) && readSetsText(next, { bare: true }) && !(day && !importKnownExercise(name))) { exercise = name; return; }
        // An exercise with numbers that can't be made out: listed on Review.
        const start = line.search(/\s\d/);
        if (start > 0 && importKnownExercise(line.slice(0, start).replace(/[\s:-]+$/, ''))) records.push([date, line.slice(0, start).replace(/[\s:-]+$/, ''), line.slice(start + 1), '']);
    });
    if (!good) return null;
    const table = flatImportTable(sheet.name, 'Weight', records, { notes: true, complete: dated });
    if (dated) return table;
    return { ...table, headers: table.headers.slice(1), body: table.body.map(r => r.slice(1)) };
}

// ---- a program with weeks and weekdays, but no dates ----

const IMPORT_WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const importWeekday = text => IMPORT_WEEKDAYS.indexOf((String(text || '').trim().match(/^(mon|tue|wed|thu|fri|sat|sun)(?:s|nes|rs|urs|ur)?(?:day)?\b/i) || ['', ''])[1].toLowerCase());
const importWeekNumber = text => { const m = String(text || '').match(/^\s*(?:week|wk)\s*#?\s*(\d{1,2})\b/i); return m ? Number(m[1]) : null; };

// "Week 1" and "MONDAY - Upper A" say when, just not from which day. Gives
// each row its week and weekday so one start date can fill in the rest, or
// null when any set's week or day is missing, or a week number comes up twice
// (two blocks that each count from 1). Day headings are dropped.
function importWeekPlan({ headers, body, rowSheets, map }) {
    if (map.date >= 0 || map.exercise < 0 || (map.weight < 0 && map.reps < 0)) return null;
    const col = re => headers.findIndex(h => re.test(h.trim()));
    const dayCol = col(/^(week)?day$/i), weekCol = col(/^(week|wk)\s*#?$/i);
    const rows = [], sheets = [], when = [], weeks = new Map(), seen = new Set();
    const head = headers.join('|').toLowerCase();
    let sheet = null, week = 0, day = -1;
    for (let i = 0; i < body.length; i++) {
        const row = body[i];
        if (rowSheets[i] !== sheet) {
            sheet = rowSheets[i];
            day = -1;
            week = importWeekNumber(sheet) || (i ? week + 1 : 0); // "Deload" follows "Week 4"
            if (seen.has(week)) return null;
            seen.add(week);
        }
        if (row.join('|').toLowerCase() === head) continue;
        const filled = importFilled(row);
        if (filled.length < 3) {
            const heading = filled.join(' ');
            const n = importWeekNumber(heading);
            if (n && n !== week) {
                if (seen.has(n)) return null;
                seen.add(n);
                week = n;
            }
            if (n) day = -1;
            const d = importWeekday(n ? heading.replace(/^\s*\w+\s*#?\s*\d+\W*/, '') : heading);
            if (d >= 0) day = d;
            if (n || d >= 0) continue;
        }
        if (weekCol >= 0 && row[weekCol]) week = importWeekNumber(row[weekCol]) || Number(row[weekCol]) || week;
        if (dayCol >= 0 && row[dayCol]) day = importWeekday(row[dayCol]);
        const done = map.reps >= 0 ? /\d/.test(row[map.reps] || '') : /\d/.test(row[map.weight] || '');
        if (done && (!week || day < 0)) return null;
        if (done) {
            const w = weeks.get(week) || { number: week, label: `Week ${week}`, days: new Set(), sets: 0, start: null };
            w.days.add(day);
            w.sets++;
            weeks.set(week, w);
        }
        rows.push(row);
        sheets.push(sheet);
        when.push({ week, day });
    }
    return weeks.size ? { body: rows, rowSheets: sheets, when, weeks: [...weeks.values()].sort((a, b) => a.number - b.number) } : null;
}

const importAddDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// The Monday of the week a day is in. A Sunday starts the week after it,
// unless that week has a Sunday workout.
function importMondayOf(iso, days) {
    const d = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
    return importAddDays(iso, d === 6 && !days.has(6) ? 1 : -d);
}
