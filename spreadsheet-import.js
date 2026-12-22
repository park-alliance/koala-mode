// ============ SPREADSHEET IMPORT (Tools > Data) ============
// Lets anyone backfill their lifting history from a spreadsheet: an Excel
// .xlsx or a CSV (Google Sheets: File > Download > .xlsx or .csv first).
// Everything runs in the browser - the file is never uploaded anywhere.
//
// Flow, one screen per step inside #import-flow:
//   1. Columns   - guess which column is the date / exercise / weight / reps
//                  (plus optional sets count, set number and notes); the user
//                  fixes any guess with a plain <select>. Sheet pills when an
//                  .xlsx has more than one sheet; lb / kg pills.
//   2. Exercises - every distinct exercise name in the file is matched to one
//                  of the user's exercises, a preset from the library
//                  (exercise-presets.js, created on import), a brand-new
//                  exercise, or Skip.
//   3. Review    - "412 sets, Jan 3, 2023 to Dec 18, 2026", duplicates skipped,
//                  then Import.
//
// Writes go through save*() with the whole array (syncWrite() overwrites the
// doc). Imported sets and the exercises an import creates carry an optional
// `importId` ('imp-<ms>'), which is what "Undo last import" removes - so undo
// still works after a reload. Nothing else reads that field.
//
// Started from the import code parked in PR 15's first commit (CSV parser,
// date parsing, duplicate skipping); Strong / Hevy exports go through the same
// column matching (their headers are in the guesses) instead of their own
// parsers, and JSON backup restore was left out.
//
// Messy cells handled: "3x5 @ 225" (sets x reps @ weight) in the weight or
// reps cell, "225x5" in the weight cell, "3x5" or "5, 5, 4" in the reps cell,
// a Sets column, "BW" for no weight, and a date or exercise only filled in on
// the first row of a block (carried down). Not handled yet: one sheet per
// exercise with no exercise column, dates as column headers, cardio
// (time / distance) rows.

const IMPORT_CATEGORY = 'Imported';
const IMPORT_KG_TO_LB = 2.20462;
const IMPORT_MAX_SETS_PER_ROW = 20;

const IMPORT_ROLES = [
    { key: 'date', label: 'Date', required: true },
    { key: 'exercise', label: 'Exercise', required: true },
    { key: 'weight', label: 'Weight' },
    { key: 'reps', label: 'Reps' },
    { key: 'sets', label: 'Sets', hint: 'number of sets' },
    { key: 'setNum', label: 'Set #' },
    { key: 'notes', label: 'Notes' },
];

// Header guesses, tried in this order per role; the first column whose
// (lowercased, trimmed) header matches wins and isn't reused by later roles.
const IMPORT_HEADER_GUESSES = {
    date: [/^(date|day|workout date|start_time|start time|when)$/, /date/],
    exercise: [/^(exercise|exercise name|exercise_title|lift|movement|exercise title)$/, /exercise|lift|movement/],
    weight: [/^(weight|weight_lbs|weight \(lbs?\)|lbs?|load|weight_kg|weight \(kg\)|kg)$/, /^(?!.*body).*(weight|load|lbs\b)/],
    reps: [/^(reps?|repetitions|rep count)$/, /\breps?\b/],
    sets: [/^(sets|# ?sets|no\.? ?of sets|number of sets|set count)$/],
    setNum: [/^(set|set order|set_index|set #|set number|set no\.?)$/],
    notes: [/^(notes?|comments?|exercise_notes|exercise notes)$/, /note|comment/],
};

// Common shorthand -> preset name. Keys are run through importNorm() first.
const IMPORT_ALIASES = {
    'bp': 'Bench Press', 'bench': 'Bench Press', 'flat bench': 'Bench Press', 'flat bench press': 'Bench Press',
    'barbell bench press': 'Bench Press', 'bench press barbell': 'Bench Press', 'incline bench': 'Incline Bench Press',
    'incline barbell bench press': 'Incline Bench Press', 'cgbp': 'Close-Grip Bench Press', 'close grip bench': 'Close-Grip Bench Press',
    'squat': 'Squat', 'back squat': 'Squat', 'barbell squat': 'Squat', 'squat barbell': 'Squat', 'high bar squat barbell': 'High Bar Squat',
    'dl': 'Deadlift', 'deadlift barbell': 'Deadlift', 'conventional deadlift': 'Deadlift', 'barbell deadlift': 'Deadlift',
    'sumo': 'Sumo Deadlift', 'rdl': 'Romanian Deadlift', 'romanian deadlift barbell': 'Romanian Deadlift', 'sldl': 'Stiff Leg Deadlift',
    'ohp': 'Overhead Press', 'military press': 'Overhead Press', 'shoulder press': 'Overhead Press', 'press': 'Overhead Press',
    'overhead press barbell': 'Overhead Press', 'strict press': 'Overhead Press',
    'pullup': 'Pull-ups', 'pull up': 'Pull-ups', 'chinup': 'Chin-ups', 'chin up': 'Chin-ups',
    'row': 'Barbell Row', 'bent over row': 'Barbell Row', 'bent over row barbell': 'Barbell Row', 'bb row': 'Barbell Row',
    'dumbbell row': 'Dumbbell Row', 'lat pull down': 'Lat Pulldown', 'lat pulldown cable': 'Lat Pulldown',
    'curl': 'Bicep Curl', 'biceps curl': 'Bicep Curl', 'bicep curl dumbbell': 'Dumbbell Curl', 'skullcrusher': 'Skull Crushers',
    'skull crusher': 'Skull Crushers', 'leg extension': 'Quad Extension Machine', 'leg extension machine': 'Quad Extension Machine',
    'leg curl': 'Seated Leg Curl', 'leg ext': 'Quad Extension Machine', 'leg extensions': 'Quad Extension Machine', 'dip': 'Tricep Dips', 'triceps pushdown': 'Tricep Pushdown', 'tricep push down': 'Tricep Pushdown',
    'hip thrust barbell': 'Hip Thrust', 'pushup': 'Push-ups', 'push up': 'Push-ups', 'shrug': 'Shrugs',
    'lateral raise dumbbell': 'Lateral Raise', 'side raise': 'Lateral Raise', 'face pull': 'Face Pulls',
};

let importState = null;

// ---- entry points ----

function initImportTool() {
    const input = document.getElementById('data-import-file');
    input.addEventListener('change', async e => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
            const sheets = await readSpreadsheetFile(file);
            if (!sheets.length) throw new Error('That file has no rows to import.');
            importState = { fileName: file.name, sheets, sheetIdx: 0, unit: 'lb', step: 'columns', choices: {} };
            importState.canAll = sameLayoutSheets().length > 1;
            const tables = sheets.map(sheetTable);
            const biggest = tables.reduce((best, t, i) => (t.body.length > tables[best].body.length ? i : best), 0);
            importLoadSheet(importState.canAll ? -1 : biggest);
            renderImportFlow();
        } catch (err) {
            console.error('Import failed to read:', err);
            showToast(escapeHtml(err.userMessage || err.message || "Couldn't read that file."), 6000);
        }
    });
}

// Rows under the Export row on the Data page: the upload row and, after an
// import, "Undo last import".
function renderImportTool() {
    const el = document.getElementById('data-import-rows');
    if (!el) return;
    const last = lastImportSummary();
    const uploadIcon = '<svg class="log-list-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';
    el.innerHTML = `<label class="log-list-row data-row" for="data-import-file"><span class="data-row-text"><span>Import from a spreadsheet</span><span class="card-sub">Excel or CSV - from Google Sheets, use File &gt; Download</span></span>${uploadIcon}</label>`
        + (last ? `<button type="button" class="log-list-row data-row" id="import-undo-btn"><span class="data-row-text"><span>Undo last import</span><span class="card-sub">${escapeHtml(plural(last.count, 'set'))} imported ${escapeHtml(last.when)}</span></span><span class="log-list-chev">${ICON_X}</span></button>` : '');
    // Two taps instead of confirm() (blocked in the preview iframe).
    const undo = document.getElementById('import-undo-btn');
    if (undo) undo.addEventListener('click', () => {
        if (undo.dataset.armed) { undoImport(last.id); return; }
        undo.dataset.armed = '1';
        undo.classList.add('import-undo-armed');
        undo.querySelector('.data-row-text').innerHTML = `<span>Tap again to remove ${escapeHtml(plural(last.count, 'set'))}</span><span class="card-sub">Exercises the import added go too, if they have no other sets</span>`;
    });
    const flowOpen = !!importState;
    document.getElementById('data-export-list').classList.toggle('hidden', flowOpen);
    el.classList.toggle('hidden', flowOpen);
    document.getElementById('import-flow').classList.toggle('hidden', !flowOpen);
}

function closeImportFlow() {
    importState = null;
    document.getElementById('import-flow').innerHTML = '';
    renderImportTool();
}

// ---- reading files ----

async function readSpreadsheetFile(file) {
    const name = file.name || '';
    const userError = msg => Object.assign(new Error(msg), { userMessage: msg });
    if (/\.(xls|numbers|ods)$/i.test(name)) {
        throw userError('That file type can\'t be read here. Save it as Excel (.xlsx) or CSV first.');
    }
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 4));
    const isZip = head[0] === 0x50 && head[1] === 0x4b;
    if (isZip) {
        if (typeof DecompressionStream === 'undefined') throw userError('This browser can\'t open Excel files. Save it as CSV and try again.');
        return readXlsx(buf);
    }
    const text = new TextDecoder().decode(buf);
    return [{ name: name.replace(/\.[^.]+$/, '') || 'Sheet', rows: parseCsvText(text) }];
}

// RFC 4180-ish: quoted fields, "" escapes, CRLF/LF, a leading BOM, and
// comma, semicolon (Strong in some locales) or tab delimiters.
function parseCsvText(text) {
    text = text.replace(/^\uFEFF/, '');
    const firstLine = text.slice(0, text.search(/\r?\n|$/));
    const count = ch => (firstLine.split(ch).length - 1);
    const delim = [',', ';', '\t'].reduce((best, d) => (count(d) > count(best) ? d : best), ',');
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (inQuotes) {
            if (c === '"') {
                if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
            } else field += c;
        } else if (c === '"') inQuotes = true;
        else if (c === delim) { row.push(field); field = ''; }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(field); rows.push(row); row = []; field = '';
        } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.map(r => r.map(v => v.trim())).filter(r => r.some(v => v !== ''));
}

// Minimal .xlsx reader: an .xlsx is a zip of XML files. Reads the zip's
// central directory, inflates entries with the browser's DecompressionStream,
// and turns each worksheet into rows of strings. Cells formatted as dates
// come out as YYYY-MM-DD. No library, so nothing extra to load or cache.
async function readXlsx(buf) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a valid .xlsx file.');
    const entries = new Map();
    let p = dv.getUint32(eocd + 16, true);
    const total = dv.getUint16(eocd + 10, true);
    const utf8 = new TextDecoder();
    for (let n = 0; n < total && dv.getUint32(p, true) === 0x02014b50; n++) {
        const nameLen = dv.getUint16(p + 28, true);
        entries.set(utf8.decode(u8.subarray(p + 46, p + 46 + nameLen)), {
            method: dv.getUint16(p + 10, true),
            size: dv.getUint32(p + 20, true),
            local: dv.getUint32(p + 42, true),
        });
        p += 46 + nameLen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    const readEntry = async path => {
        const e = entries.get(path.replace(/^\//, ''));
        if (!e) return null;
        const start = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
        const data = u8.subarray(start, start + e.size);
        if (e.method === 0) return utf8.decode(data);
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return utf8.decode(await new Response(stream).arrayBuffer());
    };
    const xml = async path => {
        const text = await readEntry(path);
        return text ? new DOMParser().parseFromString(text, 'application/xml') : null;
    };
    const tags = (node, tag) => Array.from(node.getElementsByTagName(tag));

    const workbook = await xml('xl/workbook.xml');
    if (!workbook) throw new Error('Not a valid .xlsx file.');
    const rels = await xml('xl/_rels/workbook.xml.rels');
    const targets = {};
    if (rels) tags(rels, 'Relationship').forEach(r => { targets[r.getAttribute('Id')] = r.getAttribute('Target'); });
    const date1904 = tags(workbook, 'workbookPr').some(w => /^(1|true)$/.test(w.getAttribute('date1904') || ''));

    const shared = [];
    const sst = await xml('xl/sharedStrings.xml');
    if (sst) tags(sst, 'si').forEach(si => shared.push(tags(si, 't').filter(t => t.parentNode.nodeName !== 'rPh').map(t => t.textContent).join('')));

    // Which cell styles are dates: built-in date formats, or custom formats
    // with a d or y in them (after dropping quoted text and [colors]).
    const dateStyles = new Set();
    const styles = await xml('xl/styles.xml');
    if (styles) {
        const custom = {};
        tags(styles, 'numFmt').forEach(f => { custom[f.getAttribute('numFmtId')] = f.getAttribute('formatCode') || ''; });
        const isDateFmt = id => {
            const n = parseInt(id, 10);
            if ((n >= 14 && n <= 17) || n === 22 || (n >= 27 && n <= 36) || (n >= 50 && n <= 58)) return true;
            const code = (custom[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
            return /[dy]/i.test(code);
        };
        const cellXfs = tags(styles, 'cellXfs')[0];
        if (cellXfs) tags(cellXfs, 'xf').forEach((xf, i) => { if (isDateFmt(xf.getAttribute('numFmtId'))) dateStyles.add(String(i)); });
    }

    const colIndex = ref => {
        const letters = (ref || '').match(/^[A-Z]+/);
        if (!letters) return -1;
        return letters[0].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    };

    const sheets = [];
    for (const s of tags(workbook, 'sheet')) {
        const rid = s.getAttribute('r:id');
        let target = targets[rid] || '';
        if (!target) continue;
        target = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
        const doc = await xml(target);
        if (!doc) continue;
        const rows = [];
        tags(doc, 'row').forEach(rowEl => {
            const row = [];
            let next = 0;
            tags(rowEl, 'c').forEach(c => {
                let idx = colIndex(c.getAttribute('r'));
                if (idx < 0) idx = next;
                next = idx + 1;
                const type = c.getAttribute('t');
                const v = tags(c, 'v')[0];
                let val = '';
                if (type === 's') val = v ? (shared[parseInt(v.textContent, 10)] ?? '') : '';
                else if (type === 'inlineStr') val = tags(c, 't').map(t => t.textContent).join('');
                else if (type === 'b') val = v && v.textContent === '1' ? 'TRUE' : 'FALSE';
                else if (type === 'e') val = '';
                else if (v) {
                    const raw = v.textContent;
                    const num = Number(raw);
                    if (type !== 'str' && Number.isFinite(num) && dateStyles.has(c.getAttribute('s') || '0') && num > 0) {
                        val = excelSerialToIso(num, date1904);
                    } else if (type !== 'str' && Number.isFinite(num)) {
                        val = String(Math.round(num * 1e6) / 1e6);
                    } else val = raw;
                }
                row[idx] = String(val).trim();
            });
            for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
            if (row.some(v => v !== '')) rows.push(row);
        });
        sheets.push({ name: s.getAttribute('name') || `Sheet ${sheets.length + 1}`, rows });
    }
    return sheets;
}

function excelSerialToIso(serial, date1904 = false) {
    const days = Math.floor(serial) + (date1904 ? 1462 : 0);
    return new Date(Date.UTC(1899, 11, 30) + days * 86400000).toISOString().slice(0, 10);
}

// ---- columns ----

// The header row is the first of the top 15 rows with 2+ filled cells that
// are mostly text (so a title row above the table, or blank rows, are skipped).
function findHeaderRow(rows) {
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
        const filled = rows[i].filter(v => v !== '');
        if (filled.length < 2) continue;
        const texty = filled.filter(v => !Number.isFinite(Number(v)) && !importParseDate(v)).length;
        if (texty >= Math.ceil(filled.length * 0.6)) return i;
    }
    return 0;
}

function columnLetter(i) {
    let s = '';
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
}

function sheetTable(sheet) {
    const rows = sheet.rows;
    const h = findHeaderRow(rows);
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const headers = Array.from({ length: width }, (_, i) => (rows[h] && rows[h][i]) || `Column ${columnLetter(i)}`);
    return { name: sheet.name, headers, body: rows.slice(h + 1), key: headers.join('|').toLowerCase() };
}

// Sheets laid out the same way (one per year, month or muscle group is
// common) can be imported together: idx -1 = "All sheets", the biggest group
// of sheets with data that share one header row. An "Exercise List" or
// "Notes" sheet laid out differently is left out.
function sameLayoutSheets() {
    const groups = new Map();
    importState.sheets.map(sheetTable).filter(t => t.body.length).forEach(t => {
        if (!groups.has(t.key)) groups.set(t.key, []);
        groups.get(t.key).push(t);
    });
    const rowCount = g => g.reduce((n, t) => n + t.body.length, 0);
    return [...groups.values()].sort((a, b) => b.length - a.length || rowCount(b) - rowCount(a))[0] || [];
}

// In a file with several sheets, a sheet's name ("Legs", "Chest") is
// usually its category, so new exercises go there instead of "Imported".
// Generic names ("Sheet1", "2024 log") don't count.
function sheetCategoryName(sheetName) {
    const st = importState;
    if (!st || st.sheets.length < 2 || !sheetName) return null;
    const name = sheetName.trim();
    if (/^sheet\s*\d*$/i.test(name) || /\d/.test(name) || name.length > 30) return null;
    const existing = getCategories().find(c => c.toLowerCase() === name.toLowerCase());
    return existing || tidyExerciseName(name);
}

function importLoadSheet(idx) {
    const st = importState;
    st.sheetIdx = idx;
    if (idx === -1) {
        const tables = sameLayoutSheets();
        st.headers = tables[0].headers;
        st.body = tables.flatMap(t => t.body);
        st.rowSheets = tables.flatMap(t => t.body.map(() => t.name));
    } else {
        const t = sheetTable(st.sheets[idx]);
        st.headers = t.headers;
        st.body = t.body;
        st.rowSheets = t.body.map(() => t.name);
    }
    st.map = guessImportColumns(st.headers, st.body);
    st.unit = /kg/i.test(st.headers[st.map.weight] || '') ? 'kg' : 'lb';
    st.choices = {};
}

function guessImportColumns(headers, body) {
    const map = {};
    const used = new Set();
    const lower = headers.map(h => h.trim().toLowerCase());
    IMPORT_ROLES.forEach(({ key }) => {
        map[key] = -1;
        for (const re of IMPORT_HEADER_GUESSES[key] || []) {
            const i = lower.findIndex((h, j) => !used.has(j) && re.test(h));
            if (i >= 0) { map[key] = i; used.add(i); break; }
        }
    });
    // No header match: fall back to what the values look like.
    const sample = body.slice(0, 40);
    const share = (col, test) => {
        const vals = sample.map(r => r[col] || '').filter(v => v !== '');
        return vals.length ? vals.filter(test).length / vals.length : 0;
    };
    const free = () => headers.map((_, i) => i).filter(i => !used.has(i));
    if (map.date < 0) {
        const i = free().find(c => share(c, v => !!importParseDate(v)) >= 0.6);
        if (i !== undefined) { map.date = i; used.add(i); }
    }
    if (map.exercise < 0) {
        const i = free().find(c => share(c, v => /[a-z]{3}/i.test(v) && !importParseDate(v)) >= 0.6);
        if (i !== undefined) { map.exercise = i; used.add(i); }
    }
    return map;
}

// ---- parsing values ----

const IMPORT_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// Returns YYYY-MM-DD or null. ISO ("2026-12-21", with or without a time),
// "21 Dec 2026", "Dec 21, 2026", "Monday, Dec 21, 2026", slashes or dashes
// ("12/21/2026", "12/21/26"; dayFirst flips to 21/12/2026), and an Excel
// day number (a date column saved as plain numbers).
function importParseDate(raw, dayFirst = false) {
    let s = String(raw || '').trim();
    if (!s) return null;
    const pad = n => String(n).padStart(2, '0');
    const ok = (y, m, d) => {
        y = parseInt(y, 10); m = parseInt(m, 10); d = parseInt(d, 10);
        if (y < 100) y += 2000;
        if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate() || y < 1950 || y > 2100) return null;
        return `${y}-${pad(m)}-${pad(d)}`;
    };
    if (/^\d{5}(\.\d+)?$/.test(s)) {
        const n = parseFloat(s);
        return n > 25000 && n < 80000 ? excelSerialToIso(n) : null;
    }
    s = s.replace(/^[A-Za-z]+day,?\s+/i, '');
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return ok(m[1], m[2], m[3]);
    m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3})[A-Za-z]*\.?,?[\s-]+(\d{2,4})\b/);
    if (m && IMPORT_MONTHS[m[2].toLowerCase()]) return ok(m[3], IMPORT_MONTHS[m[2].toLowerCase()], m[1]);
    m = s.match(/^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})\b/);
    if (m && IMPORT_MONTHS[m[1].toLowerCase()]) return ok(m[3], IMPORT_MONTHS[m[1].toLowerCase()], m[2]);
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
    if (m) return dayFirst ? ok(m[3], m[2], m[1]) : ok(m[3], m[1], m[2]);
    return null;
}

function importNum(raw) {
    const s = String(raw ?? '').trim().replace(/,(?=\d{3}(\D|$))/g, '').replace(/,(\d{1,2})$/, '.$1');
    if (!s) return null;
    const n = parseFloat(s.replace(/^\+/, ''));
    return Number.isFinite(n) ? n : null;
}

// One spreadsheet row -> zero or more sets, each { weight, reps }, before
// unit conversion. Understands the shorthand listed at the top of the file.
function expandImportRow(weightRaw, repsRaw, setsRaw) {
    const w = String(weightRaw || '').trim();
    const r = String(repsRaw || '').trim();
    const X = '\\s*[x\u00d7*]\\s*';
    const NUM = '(\\d+(?:[.,]\\d+)?)';
    const repeat = (n, set) => Array.from({ length: Math.min(Math.max(n, 1), IMPORT_MAX_SETS_PER_ROW) }, () => ({ ...set }));
    const noWeight = v => /^(bw|body ?weight|-|n\/a)$/i.test(v);

    // "3x5 @ 225" / "3 x 5 at 225lb" in either cell
    for (const cell of [r, w]) {
        const m = cell.match(new RegExp(`(\\d+)${X}(\\d+)\\s*(?:@|at)\\s*${NUM}`, 'i'));
        if (m) return repeat(parseInt(m[1], 10), { weight: importNum(m[3]), reps: parseInt(m[2], 10) });
    }
    let weight = noWeight(w) ? null : importNum(w);
    let reps = null;
    let count = importNum(setsRaw);
    // "225x5" (weight x reps) in the weight cell, when there's no reps cell
    const wm = w.match(new RegExp(`^${NUM}\\s*(?:lbs?|kg)?${X}(\\d+)$`, 'i'));
    if (wm && !r) { weight = importNum(wm[1]); reps = parseInt(wm[2], 10); }
    // "3x5" (sets x reps) in the reps cell
    const rm = r.match(new RegExp(`^(\\d+)${X}(\\d+)$`));
    if (rm) return repeat(parseInt(rm[1], 10), { weight, reps: parseInt(rm[2], 10) });
    // "5, 5, 4" / "5/5/4" - one set per number
    if (/^\d+(\s*[,/;]\s*\d+)+$/.test(r)) return r.split(/\s*[,/;]\s*/).map(n => ({ weight, reps: parseInt(n, 10) }));
    if (reps === null) reps = importNum(r);
    if (reps === null) return [];
    return repeat(count ? Math.round(count) : 1, { weight, reps });
}

// Turns the mapped columns into flat set records:
// { date, exercise, weight (lb), reps, setNum, warmup, comment }.
function importRecords() {
    const st = importState;
    const { map } = st;
    const get = (row, key) => (map[key] >= 0 ? (row[map[key]] || '').trim() : '');
    // A column of slash dates is day-first if any first number is over 12.
    const dayFirst = map.date >= 0 && st.body.some(row => {
        const m = get(row, 'date').match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/);
        return m && parseInt(m[1], 10) > 12;
    });
    const records = [];
    let skipped = 0;
    let lastDate = null, lastExercise = null;
    let lastSheet = null;
    let badDates = 0, badDateExample = null;
    // Rows that look like a set but couldn't be imported, shown on Review
    // and after importing so they can be fixed or added by hand.
    const problems = [];
    const looksLikeSet = row => ['exercise', 'weight', 'reps', 'sets'].some(k => get(row, k) !== '');
    const problem = (row, sheet, reason) => {
        if (!looksLikeSet(row)) return;
        const wr = [get(row, 'weight'), get(row, 'reps')].filter(Boolean).join(' x ');
        problems.push({ sheet, reason, text: [get(row, 'date'), get(row, 'exercise'), wr].filter(Boolean).join(' - ') });
    };
    st.body.forEach((row, rowIdx) => {
        const sheet = st.rowSheets ? st.rowSheets[rowIdx] : null;
        // Don't carry a date or exercise over from the previous sheet.
        if (sheet !== lastSheet) { lastDate = null; lastExercise = null; lastSheet = sheet; }
        const rawDate = get(row, 'date');
        const parsedDate = rawDate ? importParseDate(rawDate, dayFirst) : null;
        // A repeated header or note row, or a typo like "02/72/26".
        if (rawDate && !parsedDate) {
            if (/\d/.test(rawDate)) {
                badDates++;
                if (!badDateExample) badDateExample = rawDate;
                problem(row, sheet, `date "${rawDate}" can't be read`);
            } else skipped++;
            return;
        }
        const date = parsedDate || lastDate;
        const exercise = get(row, 'exercise') || lastExercise;
        if (parsedDate) lastDate = parsedDate;
        if (get(row, 'exercise')) lastExercise = get(row, 'exercise');
        if (!date || !exercise) { skipped++; problem(row, sheet, !date ? 'no date' : 'no exercise'); return; }
        const setRaw = get(row, 'setNum');
        // Strong puts "Rest Timer" rows between sets.
        if (setRaw && !/^(\d+|w\w*|d|f)$/i.test(setRaw)) { skipped++; return; }
        const sets = expandImportRow(get(row, 'weight'), get(row, 'reps'), get(row, 'sets'))
            .filter(s => s.reps > 0 || s.weight);
        if (!sets.length) { skipped++; problem(row, sheet, get(row, 'reps') ? 'reps can\'t be read' : 'no reps'); return; }
        const warmup = /^w/i.test(setRaw);
        const setNum = /^\d+$/.test(setRaw) ? parseInt(setRaw, 10) + (/set_index/i.test(st.headers[map.setNum] || '') ? 1 : 0) : null;
        sets.forEach((s, i) => {
            let weight = s.weight;
            if (weight !== null && st.unit === 'kg') weight = Math.round(weight * IMPORT_KG_TO_LB * 10) / 10;
            records.push({
                date, exercise, sheet, weight: weight || null, reps: s.reps,
                setNum: setNum !== null && sets.length === 1 ? setNum : null,
                warmup, comment: i === 0 ? (get(row, 'notes') || null) : null,
            });
        });
    });
    return { records, skipped, badDates, badDateExample, problems };
}

// ---- exercise matching ----

function importNorm(name) {
    const abbr = { db: 'dumbbell', bb: 'barbell', kb: 'kettlebell', ohp: 'ohp' };
    return String(name).toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(' ')
        .map(w => abbr[w] || w)
        .map(w => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
        .join(' ');
}

let importPresetIndex = null;
function importPresetByNorm() {
    if (!importPresetIndex) {
        importPresetIndex = new Map();
        allPresetExerciseNames().forEach(n => importPresetIndex.set(importNorm(n), n));
    }
    return importPresetIndex;
}

// Strong-style equipment suffixes, "Bench Press (Barbell)" or "Triceps
// Pushdown (Cable - Straight Bar)", are dropped for matching. Anything else
// in parentheses is kept, so "Dumbbell Press (Incline)" and "Dumbbell Press
// (Flat)" stay two exercises.
function withoutEquipment(name) {
    return String(name).replace(/\s*\((barbell|dumbbell|machine|cable|smith machine|bodyweight|body weight|kettlebell|band|ez bar|assisted|weighted|plate loaded)\b[^)]*\)\s*$/i, '');
}

// Best guess for one name from the file: 'ex:<id>' (an exercise the user
// already has), 'lib:<preset name>' (created on import) or 'new'.
function guessImportExercise(name) {
    const exercises = getExercises();
    const key = importNorm(name);
    const byNorm = n => exercises.find(e => importNorm(e.name) === n);
    const own = byNorm(key);
    if (own) return `ex:${own.id}`;
    const presets = importPresetByNorm();
    const aliasKeys = Object.fromEntries(Object.entries(IMPORT_ALIASES).map(([k, v]) => [importNorm(k), v]));
    const preset = presets.get(key) || aliasKeys[key]
        || presets.get(key.replace(/^barbell /, '')) || presets.get(key.replace(/ barbell$/, ''))
        || presets.get(importNorm(withoutEquipment(name)))
        || aliasKeys[importNorm(withoutEquipment(name))];
    if (preset) {
        const ownPreset = byNorm(importNorm(preset));
        return ownPreset ? `ex:${ownPreset.id}` : `lib:${preset}`;
    }
    return 'new';
}

// Where a library or new exercise lands: the category named by its sheet
// (see sheetCategoryName()), else the user's category whose preset groups
// include it ("Bench Press" -> "Push"), else "Imported".
function importCategoryFor(presetName, fileName) {
    const fromSheet = fileName && importState && importState.sheetOf ? sheetCategoryName(importState.sheetOf.get(fileName)) : null;
    if (fromSheet) return fromSheet;
    if (!presetName) return IMPORT_CATEGORY;
    const groups = Object.keys(PRESET_EXERCISE_GROUPS).filter(g => PRESET_EXERCISE_GROUPS[g].includes(presetName));
    const cardioCat = getCardioCategory();
    const cat = getCategories().find(c => presetGroupsForCategory(c, c === cardioCat).some(g => groups.includes(g)));
    return cat || IMPORT_CATEGORY;
}

function importChoiceFor(name) {
    const st = importState;
    if (!(name in st.choices)) st.choices[name] = guessImportExercise(name);
    return st.choices[name];
}

// ---- plan (what Import would do, nothing saved) ----

// Duplicates: a set already logged with the same date, exercise, weight and
// reps - counted one-for-one, so importing the same file twice adds nothing
// but a day with two identical sets keeps both.
function planSpreadsheetImport() {
    const { records, skipped, badDates, badDateExample, problems } = importRecords();
    noteSheetOf(records);
    const importId = `imp-${Date.now()}`;
    const exercises = getExercises().map(e => ({ ...e }));
    const categories = [...getCategories()];
    const cardioCat = getCardioCategory();
    const logs = getLogs();
    const newExercises = [];
    const newCategories = [];
    const created = new Map(); // normalized name -> new exercise, so two spellings of one preset make one exercise

    const resolve = name => {
        const choice = importChoiceFor(name);
        if (choice === 'skip') return null;
        if (choice.startsWith('ex:')) return exercises.find(e => e.id === choice.slice(3)) || null;
        const exName = choice.startsWith('lib:') ? choice.slice(4) : tidyExerciseName(name);
        const key = importNorm(exName);
        if (created.has(key)) return created.get(key);
        const cat = importCategoryFor(choice.startsWith('lib:') ? exName : null, name);
        if (!categories.includes(cat)) { categories.push(cat); newCategories.push(cat); }
        const base = `${slugify(cat)}__${slugify(exName)}`;
        const ids = new Set(exercises.map(e => e.id));
        let id = base, n = 2;
        while (ids.has(id)) id = `${base}-${n++}`;
        const ex = { id, name: exName, category: cat, importId };
        exercises.push(ex);
        newExercises.push(ex);
        created.set(key, ex);
        return ex;
    };

    const dupKey = l => [l.date, l.exerciseId, l.weight ?? '', l.reps ?? ''].join('|');
    const existing = new Map();
    logs.forEach(l => existing.set(dupKey(l), (existing.get(dupKey(l)) || 0) + 1));
    const maxSet = new Map();
    logs.forEach(l => {
        const k = `${l.date}|${l.exerciseId}`;
        if (l.set) maxSet.set(k, Math.max(maxSet.get(k) || 0, l.set));
    });
    let nextId = nextLogId();

    const added = [];
    let duplicates = 0, skippedByChoice = 0, cardioRows = 0;
    const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
    sorted.forEach(r => {
        const ex = resolve(r.exercise);
        if (!ex) { skippedByChoice++; return; }
        if (ex.category === cardioCat) { cardioRows++; return; }
        const entry = { id: 0, date: r.date, exerciseId: ex.id, set: 0, weight: r.weight, reps: r.reps, comment: r.comment };
        const key = dupKey(entry);
        if (existing.get(key) > 0) { existing.set(key, existing.get(key) - 1); duplicates++; return; }
        const k = `${r.date}|${ex.id}`;
        entry.set = r.setNum && r.setNum > (maxSet.get(k) || 0) ? r.setNum : (maxSet.get(k) || 0) + 1;
        maxSet.set(k, entry.set);
        if (r.warmup) entry.effort = 'warmup';
        entry.importId = importId;
        entry.id = nextId++;
        added.push(entry);
    });
    highestLogId = Math.max(highestLogId, nextId);
    // Only keep exercises / categories that ended up with sets.
    const usedIds = new Set(added.map(l => l.exerciseId));
    const keptNew = newExercises.filter(e => usedIds.has(e.id));
    const dropIds = new Set(newExercises.filter(e => !usedIds.has(e.id)).map(e => e.id));
    const finalExercises = exercises.filter(e => !dropIds.has(e.id));
    const keptCats = newCategories.filter(c => keptNew.some(e => e.category === c));
    const finalCategories = categories.filter(c => !newCategories.includes(c) || keptCats.includes(c));
    return {
        importId, added, duplicates, skipped, skippedByChoice, cardioRows, badDates, badDateExample, problems,
        newExercises: keptNew, newCategories: keptCats,
        exercises: finalExercises, categories: finalCategories,
    };
}

function applySpreadsheetImport() {
    const plan = planSpreadsheetImport();
    if (!plan.added.length) return;
    // Better to say so now than to have the whole save turned down.
    if (docIsNearlyFull('logs', plan.added)) {
        showAlert('Too many sets', "That's more history than the app can store right now (about 8,000 sets in all). Import a file with fewer years in it.");
        return;
    }
    if (plan.newCategories.length) saveCategories(plan.categories);
    if (plan.newExercises.length) saveExercises(plan.exercises);
    saveLogs([...getLogs(), ...plan.added]);
    if (plan.problems.length) {
        // Stay in the flow (importState kept so the sheet names still show)
        // and offer keep / undo.
        renderEverything();
        renderImportResult(plan);
        return;
    }
    importState = null;
    document.getElementById('import-flow').innerHTML = '';
    renderEverything();
    renderImportTool();
    showUndoToast(`Imported ${plural(plan.added.length, 'set')}`, () => undoImport(plan.importId), 8000);
}

function lastImportSummary() {
    const byId = new Map();
    getLogs().forEach(l => { if (l.importId) byId.set(l.importId, (byId.get(l.importId) || 0) + 1); });
    if (!byId.size) return null;
    const id = [...byId.keys()].sort((a, b) => parseInt(b.slice(4), 10) - parseInt(a.slice(4), 10))[0];
    const ms = parseInt(id.slice(4), 10);
    const when = Number.isFinite(ms) ? new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
    return { id, count: byId.get(id), when: when ? `on ${when}` : '' };
}

// Removes that import's sets, then the exercises it created that have no
// sets left (and "Imported" if it ends up empty). Exercises the user already
// had, and any set logged by hand since, are never touched.
function undoImport(importId) {
    const logs = getLogs().filter(l => l.importId !== importId);
    const stillUsed = new Set(logs.map(l => l.exerciseId));
    const removedEx = new Set(getExercises().filter(e => e.importId === importId && !stillUsed.has(e.id)).map(e => e.id));
    const removed = getLogs().length - logs.length;
    saveLogs(logs);
    if (removedEx.size) {
        const exercises = getExercises().filter(e => !removedEx.has(e.id));
        // Categories the removed exercises were in that are now empty
        // ("Imported", or ones named after a sheet) go too.
        const touched = new Set(getExercises().filter(e => removedEx.has(e.id)).map(e => e.category));
        const emptied = [...touched].filter(c => !exercises.some(e => e.category === c) && c !== getCardioCategory());
        saveExercises(exercises);
        if (emptied.length) saveCategories(getCategories().filter(c => !emptied.includes(c)));
    }
    renderEverything();
    renderImportTool();
    showToast(`Removed ${escapeHtml(plural(removed, 'set'))}`);
}

// ---- rendering ----

function importNavRow(backLabel, title) {
    return `<div class="step-nav-row"><button type="button" class="back-btn" id="import-back">&larr; ${backLabel}</button><h2>${title}</h2></div>`;
}

function renderImportFlow() {
    const el = document.getElementById('import-flow');
    const st = importState;
    if (!st) { el.innerHTML = ''; renderImportTool(); return; }
    renderImportTool();
    if (st.step === 'columns') renderImportColumns(el);
    else if (st.step === 'exercises') renderImportExercises(el);
    else renderImportReview(el);
    el.scrollIntoView({ block: 'start' });
}

function renderImportColumns(el) {
    const st = importState;
    const sheetPills = st.sheets.length > 1
        ? `<p class="plan-editor-section">Sheet</p><div class="view-toggle import-pills" id="import-sheet-pills">${st.canAll ? `<button type="button" class="bg-option${st.sheetIdx === -1 ? ' selected' : ''}" data-sheet="-1">All sheets</button>` : ''}${st.sheets.map((s, i) => `<button type="button" class="bg-option${i === st.sheetIdx ? ' selected' : ''}" data-sheet="${i}">${escapeHtml(s.name)}</button>`).join('')}</div>`
        : '';
    const sampleFor = col => {
        if (col < 0) return '';
        const vals = st.body.map(r => r[col] || '').filter(v => v !== '').slice(0, 3);
        return vals.map(escapeHtml).join(', ');
    };
    const options = col => `<option value="-1"${col < 0 ? ' selected' : ''}>-</option>`
        + st.headers.map((h, i) => `<option value="${i}"${i === col ? ' selected' : ''}>${escapeHtml(h)}</option>`).join('');
    const rows = IMPORT_ROLES.map(role => {
        const col = st.map[role.key];
        const sample = sampleFor(col);
        return `<div class="import-col-row">
            <span class="import-col-label"><span>${role.label}${role.required ? '' : ' <span class="import-optional">optional</span>'}</span><span class="card-sub import-sample">${sample || (role.hint ? escapeHtml(role.hint) : '&nbsp;')}</span></span>
            <select class="import-col-select" data-role="${role.key}">${options(col)}</select>
        </div>`;
    }).join('');
    const missing = IMPORT_ROLES.filter(r => r.required && st.map[r.key] < 0).map(r => r.label);
    const noSets = st.map.weight < 0 && st.map.reps < 0;
    el.innerHTML = `${importNavRow('Data', 'Import')}
        <p class="card-sub import-file-name">${escapeHtml(st.fileName)} - ${escapeHtml(plural(st.body.length, 'row'))}</p>
        ${sheetPills}
        <p class="plan-editor-section">Columns</p>
        <div class="import-col-list">${rows}</div>
        <p class="plan-editor-section">Weights are in</p>
        <div class="view-toggle import-pills" id="import-unit-pills">
            <button type="button" class="bg-option${st.unit === 'lb' ? ' selected' : ''}" data-unit="lb">lb</button>
            <button type="button" class="bg-option${st.unit === 'kg' ? ' selected' : ''}" data-unit="kg">kg</button>
        </div>
        ${missing.length ? `<p class="import-warning">Pick the ${missing.join(' and ')} column${missing.length > 1 ? 's' : ''}.</p>` : ''}
        ${!missing.length && noSets ? '<p class="import-warning">Pick a Weight or Reps column.</p>' : ''}
        <div class="import-actions"><button type="button" class="primary-btn" id="import-next"${missing.length || noSets ? ' disabled' : ''}>Next</button></div>`;

    document.getElementById('import-back').addEventListener('click', closeImportFlow);
    el.querySelectorAll('#import-sheet-pills .bg-option').forEach(b => b.addEventListener('click', () => {
        importLoadSheet(parseInt(b.dataset.sheet, 10));
        renderImportFlow();
    }));
    el.querySelectorAll('#import-unit-pills .bg-option').forEach(b => b.addEventListener('click', () => {
        st.unit = b.dataset.unit;
        renderImportFlow();
    }));
    el.querySelectorAll('.import-col-select').forEach(sel => sel.addEventListener('change', () => {
        const role = sel.dataset.role;
        const col = parseInt(sel.value, 10);
        // A column can only be one thing: take it off any other role.
        if (col >= 0) Object.keys(st.map).forEach(k => { if (k !== role && st.map[k] === col) st.map[k] = -1; });
        st.map[role] = col;
        if (role === 'exercise') st.choices = {};
        renderImportFlow();
    }));
    document.getElementById('import-next').addEventListener('click', () => {
        const { records } = importRecords();
        if (!records.length) { showToast('No sets found with those columns.'); return; }
        st.step = 'exercises';
        renderImportFlow();
    });
}

function importExerciseSelectHtml() {
    const own = [...getExercises()].sort(byExerciseName)
        .map(e => `<option value="ex:${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`).join('');
    const ownNames = new Set(getExercises().map(e => importNorm(e.name)));
    const lib = Object.entries(PRESET_EXERCISE_GROUPS).map(([g, names]) => {
        const opts = names.filter(n => !ownNames.has(importNorm(n))).map(n => `<option value="lib:${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
        return opts ? `<optgroup label="Library - ${escapeHtml(g)}">${opts}</optgroup>` : '';
    }).join('');
    return `<option value="new">New exercise</option><option value="skip">Skip</option>`
        + (own ? `<optgroup label="Your exercises">${own}</optgroup>` : '') + lib;
}

// Which sheet each exercise name first appears on.
function noteSheetOf(records) {
    importState.sheetOf = new Map();
    records.forEach(r => { if (!importState.sheetOf.has(r.exercise)) importState.sheetOf.set(r.exercise, r.sheet); });
}

function importChoiceNote(choice, name) {
    if (choice === 'skip') return 'not imported';
    if (choice === 'new') return `new, in ${importCategoryFor(null, name)}`;
    if (choice.startsWith('lib:')) return `new, in ${importCategoryFor(choice.slice(4), name)}`;
    const ex = getExercises().find(e => e.id === choice.slice(3));
    return ex ? `in ${ex.category}` : '';
}

function renderImportExercises(el) {
    const st = importState;
    const { records } = importRecords();
    noteSheetOf(records);
    const counts = new Map();
    records.forEach(r => counts.set(r.exercise, (counts.get(r.exercise) || 0) + 1));
    const names = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
    names.forEach(importChoiceFor);
    const matched = names.filter(n => st.choices[n].startsWith('ex:')).length;
    const selectHtml = importExerciseSelectHtml();
    const rows = names.map((n, i) => `<div class="import-ex-row">
            <span class="import-ex-text"><span class="import-ex-name">${escapeHtml(n)}</span><span class="card-sub">${escapeHtml(plural(counts.get(n), 'set'))} - <span class="import-ex-note">${escapeHtml(importChoiceNote(st.choices[n], n))}</span></span></span>
            <select class="import-ex-select" data-idx="${i}">${selectHtml}</select>
        </div>`).join('');
    el.innerHTML = `${importNavRow('Columns', 'Exercises')}
        <p class="card-sub import-file-name">${escapeHtml(plural(names.length, 'exercise'))} in the file, ${matched} already in your list. Change any match below.</p>
        <div class="import-ex-list">${rows}</div>
        <div class="import-actions"><button type="button" class="primary-btn" id="import-next">Next</button></div>`;
    el.querySelectorAll('.import-ex-select').forEach(sel => {
        const name = names[parseInt(sel.dataset.idx, 10)];
        sel.value = st.choices[name];
        sel.addEventListener('change', () => {
            st.choices[name] = sel.value;
            sel.closest('.import-ex-row').querySelector('.import-ex-note').textContent = importChoiceNote(sel.value, name);
        });
    });
    document.getElementById('import-back').addEventListener('click', () => { st.step = 'columns'; renderImportFlow(); });
    document.getElementById('import-next').addEventListener('click', () => { st.step = 'review'; renderImportFlow(); });
}

// The rows that won't import, each with its sheet and why, so they can be
// fixed in the sheet or logged by hand.
function importProblemsHtml(problems, verb) {
    if (!problems.length) return '';
    const shown = problems.slice(0, 12).map(p => `<li><span class="import-problem-row">${escapeHtml(p.text)}</span><span class="card-sub">${p.sheet && importState && importState.sheets.length > 1 ? `${escapeHtml(p.sheet)} - ` : ''}${escapeHtml(p.reason)}</span></li>`).join('');
    const more = problems.length > 12 ? `<li class="card-sub">+ ${problems.length - 12} more</li>` : '';
    return `<p class="plan-editor-section">${escapeHtml(plural(problems.length, 'row'))} ${verb}</p><ul class="import-problems">${shown}${more}</ul>`;
}

// After an import that left rows out: keep what came in (and add the rest
// by hand), or undo the whole import and try again with a fixed sheet.
function renderImportResult(plan) {
    const el = document.getElementById('import-flow');
    el.innerHTML = `<div class="step-nav-row"><h2>Import done</h2></div>
        <p class="import-big">${escapeHtml(plural(plan.added.length, 'set'))} imported</p>
        ${importProblemsHtml(plan.problems, 'didn\'t come in')}
        <p class="card-sub import-result-hint">Keep what came in and log the rest by hand, or undo this import, fix the sheet and upload it again.</p>
        <div class="import-actions">
            <button type="button" class="link-btn" id="import-undo-retry">Undo and try again</button>
            <button type="button" class="primary-btn" id="import-keep">Keep</button>
        </div>`;
    document.getElementById('import-keep').addEventListener('click', closeImportFlow);
    document.getElementById('import-undo-retry').addEventListener('click', () => {
        undoImport(plan.importId);
        closeImportFlow();
        document.getElementById('data-import-file').click();
    });
    el.scrollIntoView({ block: 'start' });
}

function renderImportReview(el) {
    const st = importState;
    const plan = planSpreadsheetImport();
    const fmt = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const dates = plan.added.map(l => l.date).sort();
    const range = dates.length ? (dates[0] === dates[dates.length - 1] ? fmt(dates[0]) : `${fmt(dates[0])} to ${fmt(dates[dates.length - 1])}`) : '';
    const days = new Set(dates).size;
    const lines = [];
    if (plan.newExercises.length) {
        const shown = plan.newExercises.slice(0, 8).map(e => escapeHtml(e.name)).join(', ');
        lines.push(`${escapeHtml(plural(plan.newExercises.length, 'new exercise'))}: ${shown}${plan.newExercises.length > 8 ? ', ...' : ''}`);
    }
    if (plan.newCategories.length) lines.push(`New ${plan.newCategories.length === 1 ? 'category' : 'categories'}: ${plan.newCategories.map(escapeHtml).join(', ')}`);
    if (plan.duplicates) lines.push(`${escapeHtml(plural(plan.duplicates, 'set'))} already logged, skipped`);
    if (plan.skippedByChoice) lines.push(`${escapeHtml(plural(plan.skippedByChoice, 'set'))} from skipped exercises`);
    if (plan.cardioRows) lines.push(`${escapeHtml(plural(plan.cardioRows, 'cardio row'))} skipped (cardio import isn't supported yet)`);
    const otherSkipped = plan.skipped + plan.badDates - plan.problems.length;
    if (otherSkipped > 0) lines.push(`${escapeHtml(plural(otherSkipped, 'blank or header row'))} skipped`);
    el.innerHTML = `${importNavRow('Exercises', 'Review')}
        ${plan.added.length
            ? `<p class="import-big">${escapeHtml(plural(plan.added.length, 'set'))}</p><p class="card-sub import-range">${escapeHtml(range)} - ${escapeHtml(plural(days, 'workout day'))}</p>`
            : '<p class="import-big">Nothing new to add</p>'}
        ${lines.length ? `<ul class="import-summary">${lines.map(l => `<li>${l}</li>`).join('')}</ul>` : ''}
        ${importProblemsHtml(plan.problems, 'won\'t come in')}
        <div class="import-actions">
            <button type="button" class="link-btn" id="import-cancel">Cancel</button>
            ${plan.added.length ? `<button type="button" class="primary-btn" id="import-go">Import ${escapeHtml(plural(plan.added.length, 'set'))}</button>` : ''}
        </div>`;
    document.getElementById('import-back').addEventListener('click', () => { st.step = 'exercises'; renderImportFlow(); });
    document.getElementById('import-cancel').addEventListener('click', closeImportFlow);
    const go = document.getElementById('import-go');
    if (go) go.addEventListener('click', applySpreadsheetImport);
}

initImportTool();
