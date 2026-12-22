// First-time tour (Dec 2026, option A of previews/refine/5-first-time-tips):
// three dark tip bubbles, shown once after the setup wizard. Step 1 points at
// the tab bar, step 2 at the categories; step 3 waits for the first time a
// set log opens. Progress is kept in localStorage (device-local, like the
// rest timer): '1' = steps 1-2 to show, '3' = step 3 waiting, 'done'.
// Users who never ran the setup wizard never see it.
const TOUR_KEY = 'koala-mode-tour';
let tourStep = 0;

function tourGet() { try { return localStorage.getItem(TOUR_KEY); } catch (e) { return 'done'; } }
function tourSet(v) { try { localStorage.setItem(TOUR_KEY, v); } catch (e) { /* private browsing: tour just won't resume */ } }

// Called by app.js when the setup wizard closes with categories made.
function tourAfterSetup() {
    if (tourGet()) return;
    tourSet('1');
    setTimeout(() => tourShow(1), 350);
}

// Called by app.js when a set log opens (not cardio, not in a planned workout).
function tourMaybeSetLog() {
    if (tourGet() !== '3' || tourStep) return;
    setTimeout(() => tourShow(3), 300);
}

const TOUR_STEPS = {
    1: {
        target: () => document.getElementById('tab-nav'),
        title: 'Your 4 tabs',
        body: `<div class="tour-tabs"><b>Workout</b><span>log sets, workouts, programs</span><b>Weight &amp; Nutrition</b><span>weigh-ins and food</span><b>Tools</b><span>1RM calculator, your data</span><b>Progress</b><span>your lifts over time, calendar</span></div>`,
        btn: 'Next',
    },
    2: {
        target: () => document.getElementById('log-category-list'),
        title: 'Your workout categories',
        body: 'Tap one to see its exercises and log a set. <i>New</i> adds a category, <i>Edit</i> renames or removes one.',
        btn: 'Next',
    },
    3: {
        target: () => document.querySelector('#log-set-form .log-set-btn'),
        title: 'Log a set',
        body: 'Type the weight and reps, then tap <b>Log Set</b>. Everything in between is optional: the top row is your max and 90% to 60% of it, to fill the weight for you, and Failed keeps a miss out of your records.<br><br><b>RPE</b> is rate of perceived exertion, 1 to 5.',
        btn: 'Got it',
    },
};

function tourShow(step) {
    const s = TOUR_STEPS[step];
    const el = s && s.target();
    if (!el || !el.getBoundingClientRect().height) { tourEnd(step < 3 ? '3' : 'done'); return; }
    tourStep = step;
    tourClose();
    const r = el.getBoundingClientRect();
    const pad = 6;
    const wrap = document.createElement('div');
    wrap.id = 'tour';
    wrap.innerHTML = `<div class="tour-hole" style="left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px"></div>`
        + `<div class="tour-bubble" role="dialog" aria-label="${s.title}"><div class="tour-title">${s.title}</div><div class="tour-body">${s.body}</div>`
        + `<div class="tour-foot"><span>${step} of 3 - <button type="button" class="tour-skip">Skip tour</button></span><button type="button" class="tour-next">${s.btn}</button></div></div>`;
    document.body.appendChild(wrap);
    // Bubble below the target if it fits, else above; arrow points at it.
    const bub = wrap.querySelector('.tour-bubble');
    const h = bub.offsetHeight, vh = window.innerHeight;
    const below = r.bottom + pad + 14 + h < vh - 8;
    bub.style.top = `${below ? r.bottom + pad + 12 : Math.max(8, r.top - pad - 12 - h)}px`;
    bub.classList.add(below ? 'below' : 'above');
    const ax = Math.min(Math.max(r.left + r.width / 2, 40), window.innerWidth - 40);
    bub.style.setProperty('--ax', `${ax - bub.getBoundingClientRect().left}px`);
    wrap.querySelector('.tour-skip').addEventListener('click', () => tourEnd('done'));
    wrap.querySelector('.tour-next').addEventListener('click', () => {
        if (step === 1) tourShow(2);
        else tourEnd(step === 2 ? '3' : 'done');
    });
}

function tourClose() {
    const old = document.getElementById('tour');
    if (old) old.remove();
}

function tourEnd(state) {
    tourSet(state);
    tourStep = 0;
    tourClose();
}

// Rotation / resize: re-place the current step.
window.addEventListener('resize', () => { if (tourStep) tourShow(tourStep); });
