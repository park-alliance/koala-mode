// ============ PROGRESS TAB ============
// Two sub-pages (option A of previews/refine/1-tabs-progress):
// - Lifts: every lift with weighted sets, its estimated 1RM now, a small
//   trend line and the change over the last 12 weeks. Tap one for its full
//   chart and history.
// - Calendar: renderCalendar() in app.js, unchanged.
// Loaded after app.js, whose chart and history helpers it uses. Nothing is
// stored - computed from the logs on each render.

const LIFT_TREND_DAYS = 84;     // 12 weeks
const LIFT_HISTORY_DAYS = 10;   // workouts shown before "Show all"

let progressView = 'lifts';     // 'lifts' | 'calendar'
let liftCategory = null;        // category pill, null = All
let liftOpenId = null;          // lift whose page is open, null = the list
let liftMetric = 'e1rm';
let liftHistoryAll = false;
let liftListScroll = 0;         // where the list was, for the way back

function progressDaysAgo(days) {
    const d = new Date(todayStr() + 'T12:00:00');
    d.setDate(d.getDate() - days);
    return calIso(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

// One row per exercise with a usable set: { ex, last, now, change, points }.
// Each point is the recent-best 1RM as of that workout (bestOneRmSet(), the
// same number as Tools > 1RM), so one light day doesn't dent the line.
function computeLiftRows() {
    const cardio = getCardioCategory();
    const since = progressDaysAgo(LIFT_TREND_DAYS);
    const byEx = {};
    getLogs().forEach(l => {
        if (countsTowardStats(l) && l.weight > 0 && l.reps > 0 && l.date) (byEx[l.exerciseId] = byEx[l.exerciseId] || []).push(l);
    });
    const value = (sets, date) => {
        const best = bestOneRmSet(sets, date);
        return Math.round(estimateOneRepMax(best.weight, best.reps));
    };
    return getExercises().filter(ex => ex.category !== cardio && byEx[ex.id]).map(ex => {
        const sets = byEx[ex.id];
        const dates = [...new Set(sets.map(l => l.date))].sort();
        const last = dates[dates.length - 1];
        const points = dates.filter(d => d >= since).map(date => ({ date, value: value(sets, date) }));
        return {
            ex, last, points,
            now: value(sets, last),
            days: dates.length,
            change: points.length > 1 ? points[points.length - 1].value - points[0].value : null,
        };
    }).sort((a, b) => b.last.localeCompare(a.last) || b.days - a.days || byExerciseName(a.ex, b.ex));
}

function liftSparkHtml(points) {
    if (points.length < 2) return '';
    const W = 64, H = 26, pad = 4;
    const day = iso => Date.parse(iso + 'T00:00:00Z') / 864e5;
    const x0 = day(points[0].date), xSpan = day(points[points.length - 1].date) - x0;
    const vals = points.map(p => p.value);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    // At least 5% of the lift tall, so a 1 lb wobble doesn't look like a cliff.
    const span = Math.max(hi - lo, hi * 0.05), mid = (hi + lo) / 2;
    const xy = points.map(p => [
        pad + (day(p.date) - x0) / xSpan * (W - 2 * pad),
        H / 2 - (p.value - mid) / span * (H - 2 * pad),
    ].map(n => n.toFixed(1)));
    const [ex, ey] = xy[xy.length - 1];
    return `<svg class="lift-spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${xy.map(p => p.join(',')).join(' ')}"/><circle cx="${ex}" cy="${ey}" r="2.6"/></svg>`;
}

// Up is green; down stays grey, never red - a deload isn't an error.
function liftChangeHtml(change) {
    if (change == null) return '';
    if (change === 0) return '<span class="lift-change">Same</span>';
    return `<span class="lift-change${change > 0 ? ' up' : ''}">${change > 0 ? '▲' : '▼'} ${Math.abs(change)} lb</span>`;
}

function renderLiftList() {
    const el = document.getElementById('lift-list');
    const rows = computeLiftRows();
    if (!rows.length) {
        el.innerHTML = '<p class="no-data">Your lifts show up here once you log sets with weight.</p>';
        return;
    }
    const cats = getCategories().filter(c => rows.some(r => r.ex.category === c));
    if (!cats.includes(liftCategory)) liftCategory = null;
    const pill = (cat, label) => `<button type="button" class="bg-option${cat === liftCategory ? ' selected' : ''}" data-lift-cat="${escapeHtml(cat ?? '')}">${escapeHtml(label)}</button>`;
    const shown = rows.filter(r => liftCategory == null || r.ex.category === liftCategory);
    const rowHtml = r => `<button type="button" class="lift-row" data-lift-id="${escapeHtml(String(r.ex.id))}">
        <span class="lift-row-main"><span class="lift-row-name">${escapeHtml(r.ex.name)}</span><span class="lift-row-date">${escapeHtml(friendlyDateLabel(r.last))}</span></span>
        ${liftSparkHtml(r.points)}
        <span class="lift-row-nums"><span class="lift-row-now">${r.now} lb</span>${liftChangeHtml(r.change)}</span>${ICON_CHEVRON}</button>`;
    const recent = shown.filter(r => r.points.length), older = shown.filter(r => !r.points.length);
    el.innerHTML = (cats.length > 1 ? `<div class="button-group lift-cats">${pill(null, 'All')}${cats.map(c => pill(c, c)).join('')}</div>` : '')
        + (recent.length ? `<div class="lift-section">Estimated 1RM · last 12 weeks</div>${recent.map(rowHtml).join('')}` : '')
        + (older.length ? `<div class="lift-section">${recent.length ? 'Not lately' : 'Estimated 1RM · not lately'}</div>${older.map(rowHtml).join('')}` : '');
}

function renderLiftPage() {
    const ex = getExercises().find(e => e.id === liftOpenId);
    document.getElementById('lift-name').textContent = ex.name;
    const row = computeLiftRows().find(r => r.ex.id === ex.id);
    document.getElementById('lift-headline').innerHTML = row
        ? `<div class="chart-headline-label">Estimated 1RM</div><div class="lift-headline-row"><span class="chart-headline-value">${row.now}<small>lb</small></span>${row.change == null ? '' : `<span class="lift-headline-change">${liftChangeHtml(row.change)} in the last 12 weeks</span>`}</div>`
        : '';

    // The same plots as the set log, without its weight filter.
    document.getElementById('lift-metrics').innerHTML = Object.keys(HISTORY_METRICS).map(k =>
        `<button type="button" class="bg-option${k === liftMetric ? ' selected' : ''}" data-metric="${k}">${HISTORY_METRICS[k].label}</button>`).join('');
    syncChartRangeChip('lift');
    renderExerciseChart(document.getElementById('lift-chart'), ex.id, liftMetric, chartRanges.lift, null, false);

    const byDate = {};
    getLogs().filter(l => l.exerciseId === ex.id).forEach(l => (byDate[l.date] = byDate[l.date] || []).push(l));
    const dates = Object.keys(byDate).sort().reverse();
    const prIds = computeExercisePRIds(ex.id);
    const shown = liftHistoryAll ? dates : dates.slice(0, LIFT_HISTORY_DAYS);
    document.getElementById('lift-history').innerHTML = shown.map(date => `<div class="history-day lift-day">
            <div class="history-day-head"><span class="history-day-date">${formatHistoryDate(date)}</span></div>
            ${historyWeightRowsHtml(byDate[date].sort((a, b) => (a.set || 0) - (b.set || 0)), prIds)}
        </div>`).join('')
        + (shown.length < dates.length ? `<button type="button" class="link-btn lift-show-all" id="lift-show-all">Show all ${dates.length} workouts</button>` : '');
}

function renderLifts() {
    // The open lift may have been deleted, or lost its last set.
    if (liftOpenId && !(getExercises().some(e => e.id === liftOpenId) && getLogs().some(l => l.exerciseId === liftOpenId))) liftOpenId = null;
    document.getElementById('lift-list').classList.toggle('hidden', !!liftOpenId);
    document.getElementById('lift-page').classList.toggle('hidden', !liftOpenId);
    if (liftOpenId) renderLiftPage();
    else renderLiftList();
}

function renderProgress() {
    document.querySelectorAll('#progress-subtabs .bg-option').forEach(b => b.classList.toggle('selected', b.dataset.progress === progressView));
    document.getElementById('progress-lifts').classList.toggle('hidden', progressView !== 'lifts');
    document.getElementById('progress-calendar').classList.toggle('hidden', progressView !== 'calendar');
    if (progressView === 'calendar') renderCalendar(); // picks up a new day after midnight
    else renderLifts();
}

// Also used by the "over time" row on Tools > 1RM.
function openLift(exerciseId) {
    const main = document.querySelector('main');
    if (!liftOpenId && document.getElementById('tab-progress').classList.contains('active')) liftListScroll = main.scrollTop;
    liftOpenId = exerciseId;
    liftHistoryAll = false;
    progressView = 'lifts';
    switchTab('progress');
    main.scrollTop = 0;
}

function initProgressTab() {
    const main = document.querySelector('main');
    document.getElementById('progress-subtabs').addEventListener('click', e => {
        const btn = e.target.closest('[data-progress]');
        if (!btn) return;
        progressView = btn.dataset.progress;
        renderProgress();
    });
    document.getElementById('lift-list').addEventListener('click', e => {
        const cat = e.target.closest('[data-lift-cat]');
        if (cat) {
            liftCategory = cat.dataset.liftCat || null;
            renderLiftList();
            return;
        }
        const row = e.target.closest('[data-lift-id]');
        const ex = row && getExercises().find(x => String(x.id) === row.dataset.liftId);
        if (ex) openLift(ex.id);
    });
    document.getElementById('lift-back').addEventListener('click', () => {
        liftOpenId = null;
        renderLifts();
        main.scrollTop = liftListScroll;
    });
    document.getElementById('lift-metrics').addEventListener('click', e => {
        const btn = e.target.closest('[data-metric]');
        if (!btn) return;
        liftMetric = btn.dataset.metric;
        renderLiftPage();
    });
    document.getElementById('lift-range').addEventListener('click', () => {
        cycleChartRange('lift');
        renderLiftPage();
    });
    document.getElementById('lift-history').addEventListener('click', e => {
        if (!e.target.closest('#lift-show-all')) return;
        liftHistoryAll = true;
        renderLiftPage();
    });
    document.getElementById('lift-open-log').addEventListener('click', () => openExerciseSetLog(liftOpenId));
    document.getElementById('onerm-progress-row').addEventListener('click', e => {
        const btn = e.target.closest('[data-lift-id]');
        const ex = btn && getExercises().find(x => String(x.id) === btn.dataset.liftId);
        if (ex) openLift(ex.id);
    });
}

document.addEventListener('DOMContentLoaded', initProgressTab);
