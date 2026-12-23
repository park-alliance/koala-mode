// ============ SPLASH (WORKOUT COMPLETE / PROGRAM COMPLETE) ============
// Full-screen share screen after a workout or a whole program is finished.
// Three cards to swipe: the high five, then your own koala lifting (the girl
// for "Female" in the setup, else the guy), which lists the PRs when there
// are any. Three buttons under them pick the color. The third card has a print
// taped to it for a photo of you, with a camera in it until there is one.
// Every card is a 1080x1920 picture drawn on a canvas, and Share hands over
// exactly what's on screen. The drawings in splash/ are stand-ins until the
// owner's hand-drawn ones replace them (same file names, see-through).
// Nothing is stored in the account; the last color is remembered on the phone.
// Your photo never leaves the phone unless you share it, and is gone after Done.

const SPLASH_COLORS = {
    darkBlue: { name: 'Dark blue', bg: '#1b2c49', ray: '#26406a', ink: '#ffffff', pop: '#f6dc9a' },
    lightBlue: { name: 'Light blue', bg: '#cfdff0', ray: '#e2ecf7', ink: '#1e3a64', pop: '#b92c40' },
    pink: { name: 'Pink', bg: '#f3c5c6', ray: '#f9dcdc', ink: '#1e3a64', pop: '#b92c40' },
};
// bottom: gap under the drawing; raysY: where the sun rays start.
const SPLASH_ART = {
    highFive: { src: 'splash/high-five.webp', bottom: 170, raysY: 1290 },
    highFiveDark: { src: 'splash/high-five-dark.webp', bottom: 170, raysY: 1290 },
    liftKoala: { src: 'splash/lift-koala.webp', bottom: 40, raysY: 1400 },
    liftGirl: { src: 'splash/lift-girl.webp', bottom: 40, raysY: 1400 },
};
const SPLASH_FONT = '"Darumadrop One", "Marker Felt", sans-serif';
const SPLASH_COLOR_KEY = 'koalaSplashColor'; // on this phone only
const SPLASH_MAX_PRS = 3;

let splashState = null; // { cards, color, index, front, onClose, fileName, blobs, returnFocus }

function splashSavedColor() {
    let color = null;
    try { color = localStorage.getItem(SPLASH_COLOR_KEY); } catch (err) { /* private mode */ }
    return SPLASH_COLORS[color] ? color : 'darkBlue';
}

// The high five, then your koala lifting.
function splashCards(highFive, lifting) {
    return [highFive, { ...lifting, lifter: getProfile().sex === 'female' ? 'girl' : 'koala' }];
}

// ---- what the cards say ----

function splashWorkoutStats(summary) {
    const m = summary.minutes;
    const stats = [];
    if (m) stats.push(m < 60 ? [String(m), 'min'] : [`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`, m < 120 ? 'hour' : 'hours']);
    if (summary.setCount) stats.push([String(summary.setCount), summary.setCount === 1 ? 'set' : 'sets']);
    if (summary.prs.length) stats.push([String(summary.prs.length), summary.prs.length === 1 ? 'PR' : 'PRs']);
    return stats;
}

// One line per exercise with a PR: its heaviest PR set.
function splashPrRows(summary) {
    return summary.exercises.filter(e => e.prs.length).map(e => {
        const best = sharePrSet(e);
        const reps = best.reps != null ? calPlural(best.reps, 'rep') : '';
        const name = e.ex ? e.ex.name : 'Deleted exercise';
        return best.weight != null
            ? { big: `${formatLb(best.weight)} lb`, small: reps ? `${name}, ${reps}` : name }
            : { big: reps, small: name };
    });
}

function openWorkoutSplash(session, summary) {
    const name = session.planName || 'Workout';
    const done = { title: ['Workout', 'complete'], name, stats: splashWorkoutStats(summary) };
    const rows = splashPrRows(summary);
    openSplash({ cards: splashCards(done, rows.length ? { rows } : done), title: 'Share workout', fileName: shareFileName(name, session.date || todayStr()) });
}

function openProgramSplash(prog, onClose) {
    const st = programStats(prog);
    const stats = [[String(st.weeks), st.weeks === 1 ? 'week' : 'weeks'], [String(st.done), st.done === 1 ? 'workout' : 'workouts']];
    if (st.prs) stats.push([String(st.prs), st.prs === 1 ? 'PR' : 'PRs']);
    const card = { title: ['Program', 'complete'], name: prog.name, stats };
    openSplash({ cards: splashCards(card, card), title: 'Share program', fileName: shareFileName(prog.name), onClose });
}

// ---- drawing ----

const splashImages = {};
function splashImage(src) {
    if (!splashImages[src]) {
        splashImages[src] = new Promise(resolve => {
            const img = new Image();
            img.onload = () => resolve(img);
            // Without its drawing a card still has its words. Try again next time.
            img.onerror = () => { delete splashImages[src]; resolve(null); };
            img.src = src;
        });
    }
    return splashImages[src];
}

let splashFontLoad = null;
function splashFont() {
    if (!splashFontLoad) {
        splashFontLoad = document.fonts ? document.fonts.load(`100px ${SPLASH_FONT}`, 'Workout 0123').catch(() => {}) : Promise.resolve();
    }
    return splashFontLoad;
}

// Smooth noise from -1 to 1, always the same, so edges don't jump on redraw.
function splashNoise(seed) {
    const N = 64, grid = new Float32Array(N * N);
    let s = seed;
    for (let i = 0; i < grid.length; i++) { s = (s * 16807) % 2147483647; grid[i] = (s / 2147483647) * 2 - 1; }
    return (x, y) => {
        const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
        const x0 = xi & 63, x1 = (xi + 1) & 63, y0 = (yi & 63) * N, y1 = ((yi + 1) & 63) * N;
        return (grid[y0 + x0] * (1 - fx) + grid[y0 + x1] * fx) * (1 - fy) + (grid[y1 + x0] * (1 - fx) + grid[y1 + x1] * fx) * fy;
    };
}
const splashWobbleX = splashNoise(11), splashWobbleY = splashNoise(29), splashGrain = splashNoise(47);

// Makes flat shapes look like crayon: wobbly edges and small gaps. (Canvas
// filters would do this, but Safari doesn't have them.)
function splashCrayon(canvas, grain, wobble = 5) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const from = ctx.getImageData(0, 0, w, h), to = ctx.createImageData(w, h);
    const a = new Uint32Array(from.data.buffer), b = new Uint32Array(to.data.buffer), out = to.data;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const sx = Math.min(w - 1, Math.max(0, Math.round(x + wobble * splashWobbleX(x / 24, y / 24))));
            const sy = Math.min(h - 1, Math.max(0, Math.round(y + wobble * splashWobbleY(x / 24, y / 24))));
            const i = y * w + x;
            b[i] = a[sy * w + sx];
            if (b[i] && splashGrain(x / 2.6, y / 3.6) > 0.42) out[i * 4 + 3] *= 1 - grain;
        }
    }
    ctx.putImageData(to, 0, 0);
}

function splashLayer(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
}

function drawSplashRays(ctx, color, cy) {
    // Drawn at half size: soft edges, and quick on older phones.
    const layer = splashLayer(SHARE_W / 2, SHARE_H / 2), c = layer.getContext('2d');
    c.scale(0.5, 0.5);
    c.fillStyle = color;
    for (let i = 0; i < 18; i++) {
        const from = i * 20 * Math.PI / 180, to = from + 0.17;
        c.beginPath();
        c.moveTo(SHARE_W / 2, cy);
        c.lineTo(SHARE_W / 2 + 2200 * Math.cos(from), cy + 2200 * Math.sin(from));
        c.lineTo(SHARE_W / 2 + 2200 * Math.cos(to), cy + 2200 * Math.sin(to));
        c.fill();
    }
    splashCrayon(layer, 0.25, 2.5);
    ctx.drawImage(layer, 0, 0, SHARE_W, SHARE_H);
}

// One centered line of crayon lettering; y is the baseline.
function drawSplashLettering(ctx, text, x, y, size, color, maxWidth = SHARE_W - 120) {
    ctx.font = `${size}px ${SPLASH_FONT}`;
    const wide = ctx.measureText(text).width;
    if (wide > maxWidth) size = Math.floor(size * maxWidth / wide);
    ctx.font = `${size}px ${SPLASH_FONT}`;
    const w = Math.ceil(ctx.measureText(text).width) + 40, h = Math.ceil(size * 1.5);
    const layer = splashLayer(w, h), c = layer.getContext('2d');
    c.font = ctx.font;
    c.textAlign = 'center';
    c.fillStyle = color;
    c.fillText(text, w / 2, size * 1.1);
    splashCrayon(layer, 0.35);
    ctx.drawImage(layer, Math.round(x - w / 2), Math.round(y - size * 1.1));
}

function drawSplashText(ctx, text, x, y, size, color) {
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    fitFont(ctx, text, 600, size, SHARE_W - 160, 32);
    ctx.fillText(clipText(ctx, text, SHARE_W - 160), x, y);
}

function drawSplashWords(ctx, card, color) {
    const mid = SHARE_W / 2, { ink, pop } = color;
    drawSplashLettering(ctx, 'Koala Mode', mid, 280, 46, ink);
    if (card.rows) {
        const rows = card.rows;
        if (rows.length === 1) {
            drawSplashLettering(ctx, 'New best', mid, 446, 150, ink);
            drawSplashLettering(ctx, rows[0].big, mid, 728, 290, pop);
            drawSplashText(ctx, rows[0].small, mid, 846, 48, ink);
            return;
        }
        drawSplashLettering(ctx, `${rows.length} new bests`, mid, 446, 150, ink);
        const two = rows.length === 2, step = two ? 230 : 172;
        rows.slice(0, SPLASH_MAX_PRS).forEach((row, i) => {
            const y = (two ? 612 : 582) + i * step;
            drawSplashLettering(ctx, row.big, mid, y, two ? 140 : 108, pop);
            drawSplashText(ctx, row.small, mid, y + (two ? 66 : 52), two ? 42 : 38, ink);
        });
        const more = rows.length - SPLASH_MAX_PRS;
        if (more > 0) drawSplashText(ctx, `+ ${more} more`, mid, 1036, 38, ink);
        return;
    }
    card.title.forEach((line, i) => drawSplashLettering(ctx, line, mid, 462 + i * 190, 186, pop));
    drawSplashText(ctx, card.name, mid, 776, 46, ink);
    const gap = 84;
    ctx.font = `96px ${SPLASH_FONT}`;
    const widths = card.stats.map(([v]) => ctx.measureText(v).width);
    ctx.font = `600 34px ${SHARE_FONT}`;
    card.stats.forEach(([, l], i) => { widths[i] = Math.max(widths[i], ctx.measureText(l).width); });
    let x = mid - (widths.reduce((n, w) => n + w, 0) + gap * (widths.length - 1)) / 2;
    card.stats.forEach(([v, l], i) => {
        drawSplashLettering(ctx, v, x + widths[i] / 2, 902, 96, ink);
        drawSplashText(ctx, l, x + widths[i] / 2, 950, 34, ink);
        x += widths[i] + gap;
    });
}

function splashArtFor(card, colorKey) {
    if (card.lifter) return card.lifter === 'girl' ? SPLASH_ART.liftGirl : SPLASH_ART.liftKoala;
    return colorKey === 'darkBlue' ? SPLASH_ART.highFiveDark : SPLASH_ART.highFive;
}

// The photo taped to the card like a print, "Workout complete" above it, the
// high five below and a round badge with the workout on its corner.
const SPLASH_PHOTO_MAX = 1600; // px on the long side, plenty for the print

// The camera shown in the frame until a photo is added.
function splashEmptyPhoto() {
    const layer = splashLayer(720, 900), ctx = layer.getContext('2d');
    ctx.fillStyle = '#e9edf1';
    ctx.fillRect(0, 0, 720, 900);
    const camera = splashLayer(320, 260), c = camera.getContext('2d');
    const box = (x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
    const dot = (r, color) => { c.fillStyle = color; c.beginPath(); c.arc(160, 146, r, 0, Math.PI * 2); c.fill(); };
    c.fillStyle = '#1e3a64';
    box(100, 14, 120, 80, 20);
    box(16, 52, 288, 192, 32);
    dot(66, '#e9edf1');
    dot(40, '#5f86bd');
    splashCrayon(camera, 0.3, 4);
    ctx.drawImage(camera, 200, 270);
    drawSplashText(ctx, 'Add your photo', 360, 622, 52, '#1e3a64');
    return layer;
}

function drawSplashPhoto(ctx, card, color, dark, img) {
    const mid = SHARE_W / 2, { ink, pop } = color, photo = card.photo || splashEmptyPhoto();
    drawSplashLettering(ctx, 'Koala Mode', mid, 250, 46, ink);
    drawSplashLettering(ctx, card.title.join(' '), mid, 400, 124, pop);
    // Upright or wide like the photo itself, so little gets cut off.
    const ratio = Math.min(1.2, Math.max(0.8, photo.width / photo.height));
    const h = Math.min(900, 780 / ratio), w = h * ratio, border = 28, foot = 70;
    ctx.save();
    ctx.translate(mid, 480 + 450);
    ctx.rotate(-0.045);
    ctx.shadowColor = 'rgba(15, 25, 45, 0.35)';
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = '#fffdf6';
    ctx.fillRect(-w / 2 - border, -h / 2 - border, w + border * 2, h + border + foot);
    ctx.shadowColor = 'transparent';
    const scale = Math.max(w / photo.width, h / photo.height), sw = w / scale, sh = h / scale;
    ctx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, -w / 2, -h / 2, w, h);
    const tape = splashLayer(260, 76), t = tape.getContext('2d');
    t.fillStyle = '#f3d58c';
    t.fillRect(8, 8, 244, 60);
    splashCrayon(tape, 0.3, 4);
    ctx.globalAlpha = 0.92;
    ctx.drawImage(tape, -130, -h / 2 - border - 40);
    ctx.restore();
    if (img) {
        const k = 0.62, iw = img.naturalWidth * k, ih = img.naturalHeight * k;
        ctx.drawImage(img, mid - iw / 2 - 90, SHARE_H - 130 - ih, iw, ih);
    }
    drawSplashBadge(ctx, card, 868, 1440, pop, dark ? '#1b2c49' : '#ffffff');
}

function drawSplashBadge(ctx, card, x, y, fill, ink) {
    const r = 158, layer = splashLayer(r * 2 + 40, r * 2 + 40), c = layer.getContext('2d');
    c.fillStyle = fill;
    c.arc(r + 20, r + 20, r, 0, Math.PI * 2);
    c.fill();
    splashCrayon(layer, 0.3, 6);
    ctx.drawImage(layer, x - r - 20, y - r - 20);
    // "52 min" on its own line, the counts together.
    const [first, ...rest] = card.stats.map(s => s.join(' '));
    const lines = card.stats.length > 2 ? [first, rest.join(', ')] : [first, ...rest].filter(Boolean);
    const top = y - lines.length * 21;
    ctx.font = `64px ${SPLASH_FONT}`;
    // A long name ("Push + Legs + Cardio") is cut rather than tiny.
    ctx.font = `${Math.max(38, Math.min(64, 64 * 260 / ctx.measureText(card.name).width))}px ${SPLASH_FONT}`;
    drawSplashLettering(ctx, clipText(ctx, card.name, 262), x, top + 18, parseFloat(ctx.font), ink, 270);
    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    ctx.font = `600 36px ${SHARE_FONT}`;
    lines.forEach((line, i) => ctx.fillText(line, x, top + 72 + i * 44));
}

async function buildSplashCanvas(card, colorKey) {
    const color = SPLASH_COLORS[colorKey], art = splashArtFor(card, colorKey);
    const [img] = await Promise.all([splashImage(art.src), splashFont()]);
    const canvas = splashLayer(SHARE_W, SHARE_H), ctx = canvas.getContext('2d');
    ctx.fillStyle = color.bg;
    ctx.fillRect(0, 0, SHARE_W, SHARE_H);
    drawSplashRays(ctx, color.ray, art.raysY);
    if (card.forPhoto) {
        drawSplashPhoto(ctx, card, color, colorKey === 'darkBlue', img);
        return canvas;
    }
    if (img) ctx.drawImage(img, Math.round((SHARE_W - img.naturalWidth) / 2), SHARE_H - art.bottom - img.naturalHeight);
    drawSplashWords(ctx, card, color);
    return canvas;
}

// ---- the screen ----

const ICON_SHARE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10H6a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 18 10h-2"/><path d="M12 15V3"/><path d="M8 6.5 12 2.8l4 3.7"/></svg>';

const ICON_CAMERA = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 7.5h3l1.6-2.6h5.8l1.6 2.6h3A1.5 1.5 0 0 1 21 9v9.2a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.2V9a1.5 1.5 0 0 1 1.5-1.5Z"/><circle cx="12" cy="13.2" r="3.6"/></svg>';

function splashCardLabel(c) {
    const art = c.forPhoto ? (c.photo ? 'your photo' : 'add your photo') : c.lifter ? `${c.lifter === 'girl' ? 'girl' : 'guy'} koala lifting` : 'high five';
    return `${c.rows ? 'Your PRs' : c.title.join(' ')}, ${art}`;
}

// The card on top still has its empty frame: nothing to share yet.
function splashNeedsPhoto() {
    const card = splashState.cards[splashState.index];
    return !!card.forPhoto && !card.photo;
}

function openSplash({ cards, title, fileName, onClose = null }) {
    cards = [...cards, { ...cards[0], forPhoto: true, photo: null }];
    splashState = { cards, color: splashSavedColor(), fileName, onClose, index: 0, front: 0, blobs: [], returnFocus: document.activeElement };
    const box = document.getElementById('splash');
    box.setAttribute('aria-label', title); // for screen readers; nothing on screen needs a heading
    box.innerHTML = `<button type="button" class="splash-done" id="splash-done">Done</button>`
        + `<div class="splash-cards" id="splash-cards"><div class="splash-track" style="width:${cards.length * 100}%"><div class="splash-deck">${cards.map(c => `<div class="splash-card" role="img" aria-label="${escapeHtml(splashCardLabel(c))}"></div>`).join('')}</div>${cards.map(() => '<i class="splash-stop"></i>').join('')}</div></div>`
        + `<div class="splash-pages" aria-hidden="true">${cards.map(() => '<i></i>').join('')}</div>`
        + `<div class="splash-bar"><div class="splash-colors" role="group" aria-label="Color">${Object.entries(SPLASH_COLORS).map(([k, c]) => `<button type="button" class="splash-color" data-color="${k}" aria-label="${c.name}"><i style="background:${c.bg}"></i></button>`).join('')}</div>`
        + `<div class="splash-actions"><button type="button" id="splash-photo" class="hidden">${ICON_CAMERA}Photo</button>`
        + `<button type="button" class="primary-btn" id="splash-share">${ICON_SHARE}Share</button></div>`
        // No "capture": the iPhone then offers both Take Photo and Photo Library.
        // Chrome on Android 14+ leaves the camera out unless the list has a type it doesn't know.
        + `<input type="file" id="splash-photo-file" accept="image/*${/Android/i.test(navigator.userAgent) ? ',android/allowCamera' : ''}" hidden></div>`;
    box.classList.remove('hidden');
    const file = document.getElementById('splash-photo-file');
    document.getElementById('splash-done').addEventListener('click', closeSplash);
    document.getElementById('splash-share').addEventListener('click', () => splashNeedsPhoto() ? file.click() : shareSplash());
    document.getElementById('splash-photo').addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
        if (file.files[0]) addSplashPhoto(file.files[0]);
        file.value = ''; // so the same photo can be picked again
    });
    box.querySelector('.splash-colors').addEventListener('click', e => {
        const btn = e.target.closest('[data-color]');
        if (!btn || !splashState || btn.dataset.color === splashState.color) return;
        splashState.color = btn.dataset.color;
        try { localStorage.setItem(SPLASH_COLOR_KEY, btn.dataset.color); } catch (err) { /* just not remembered */ }
        renderSplashCards();
    });
    document.getElementById('splash-cards').addEventListener('scroll', syncSplashPage, { passive: true });
    // Tapping the card sticking out behind shuffles it to the front, like a swipe;
    // tapping the empty frame picks a photo.
    document.getElementById('splash-cards').addEventListener('click', e => {
        const card = e.target.closest('.splash-card');
        const row = document.getElementById('splash-cards');
        if (!card) return;
        const i = [...card.parentElement.children].indexOf(card);
        if (i === splashState.index && splashNeedsPhoto()) file.click();
        else row.scrollTo({ left: i * row.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
    document.getElementById('splash-cards').scrollLeft = 0;
    syncSplashPage();
    renderSplashCards();
    box.focus({ preventScroll: true });
}

// Reads the photo at a sensible size (phones take huge ones), then puts it in
// the frame, on top of the deck. Another photo replaces it.
async function addSplashPhoto(file) {
    const state = splashState, url = URL.createObjectURL(file);
    let photo;
    try {
        const img = new Image();
        img.src = url;
        await img.decode(); // turned the right way up by the browser
        const k = Math.min(1, SPLASH_PHOTO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
        photo = splashLayer(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
        photo.getContext('2d').drawImage(img, 0, 0, photo.width, photo.height);
    } catch (err) {
        console.warn('Photo not readable:', err);
        if (splashState === state) showToast("Couldn't open that photo. Try another.");
        return;
    } finally {
        URL.revokeObjectURL(url);
    }
    if (!state || splashState !== state) return; // closed meanwhile
    const at = state.cards.findIndex(c => c.forPhoto), row = document.getElementById('splash-cards');
    state.cards[at] = { ...state.cards[at], photo };
    const card = row.querySelectorAll('.splash-card')[at];
    card.setAttribute('aria-label', splashCardLabel(state.cards[at]));
    row.scrollTo({ left: at * row.clientWidth, behavior: 'instant' });
    syncSplashPage();
    renderSplashCards();
}

// The cards are a deck, shuffled like a stack of photos in iMessage: the front
// one slides out to the side and goes in behind while the next comes forward.
// Everything follows the swipe (how far #splash-cards is scrolled), so it can
// be stopped or turned around halfway.
const DECK_TUCK = 9;  // % of a card the one behind sticks out
const DECK_TILT = 4;   // degrees it leans
const DECK_THROW = 92; // % of a card the front one slides out, clear of the next

function syncSplashPage() {
    if (!splashState) return;
    const row = document.getElementById('splash-cards');
    const at = row.clientWidth ? row.scrollLeft / row.clientWidth : 0;
    splashState.index = Math.min(splashState.cards.length - 1, Math.max(0, Math.round(at)));
    // The card on top when the swipe began is the one that slides out.
    if (Math.abs(at - splashState.index) < 0.01) splashState.front = splashState.index;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.querySelectorAll('.splash-card').forEach((card, i) => {
        const d = Math.max(-1, Math.min(1, i - at)), away = Math.abs(d), side = Math.sign(d);
        const out = i === splashState.front && !still ? Math.sin(Math.PI * away) : 0;
        card.style.transform = `translateX(${side * (DECK_TUCK * away + DECK_THROW * out)}%) rotate(${side * (DECK_TILT * away + 5 * out)}deg) scale(${1 - 0.05 * away})`;
        card.style.zIndex = splashState.cards.length - Math.abs(i - splashState.index);
    });
    document.querySelectorAll('.splash-pages i').forEach((dot, i) => dot.classList.toggle('on', i === splashState.index));
    // The camera only shows on the photo card. On its empty frame the main button
    // adds the photo; after that, Photo next to Share picks another.
    const empty = splashNeedsPhoto(), share = document.getElementById('splash-share');
    if (share.dataset.adds !== String(empty)) {
        share.dataset.adds = empty;
        share.innerHTML = empty ? `${ICON_CAMERA}Add photo` : `${ICON_SHARE}Share`;
    }
    document.getElementById('splash-photo').classList.toggle('hidden', !splashState.cards[splashState.index].photo);
}

// Draws the cards in the chosen color, the one on screen first. The files are
// made ahead of time: iPhones only open the share menu right after a tap.
async function renderSplashCards() {
    const state = splashState, { color, index } = state;
    // Closed, or another color or photo picked meanwhile.
    const stale = () => splashState !== state || state.run !== run;
    document.querySelectorAll('.splash-color').forEach(b => {
        b.classList.toggle('selected', b.dataset.color === color);
        b.setAttribute('aria-pressed', String(b.dataset.color === color));
    });
    const run = state.run = (state.run || 0) + 1;
    const slots = [...document.querySelectorAll('.splash-card')];
    slots.forEach(el => { el.style.background = SPLASH_COLORS[color].bg; });
    state.blobs = [];
    const order = state.cards.map((_, i) => i).sort((a, b) => Math.abs(a - index) - Math.abs(b - index));
    for (const i of order) {
        try {
            const canvas = await buildSplashCanvas(state.cards[i], color);
            if (stale()) return;
            slots[i].replaceChildren(canvas);
            if (state.cards[i].forPhoto && !state.cards[i].photo) continue; // never shared empty
            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            if (stale()) return;
            state.blobs[i] = blob;
        } catch (err) {
            console.error('Splash card failed:', err);
        }
    }
}

function closeSplash() {
    if (!splashState) return;
    const { onClose, returnFocus } = splashState;
    splashState = null;
    const box = document.getElementById('splash');
    box.classList.add('hidden');
    box.innerHTML = '';
    if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    if (onClose) onClose();
}

async function shareSplash() {
    const state = splashState;
    if (!state) return;
    const btn = document.getElementById('splash-share');
    btn.disabled = true;
    const copied = copySplashLink();
    try {
        let blob = state.blobs[state.index];
        if (!blob) {
            const canvas = await buildSplashCanvas(state.cards[state.index], state.color);
            blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        }
        if (await shareImageFile(blob, state.fileName) === false) {
            await copied; // or its message would replace this one
            showToast('Tap Share again.');
        }
    } catch (err) {
        console.error('Share image failed:', err);
        showToast("Couldn't make the share image.");
    } finally {
        btn.disabled = false;
    }
}

// Share also copies the website's address, as Strava does, to paste next to
// the picture (Instagram's link sticker, a text): a picture can't carry a link.
// Not waited for: the share menu only opens right after the tap.
function copySplashLink() {
    if (!navigator.clipboard) return Promise.resolve();
    const url = document.querySelector('meta[property="og:url"]').content;
    return navigator.clipboard.writeText(url).then(() => showToast('Link copied too'), () => { /* the picture still goes */ });
}

document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && splashState && !document.querySelector('.ios-dialog')) closeSplash();
});
