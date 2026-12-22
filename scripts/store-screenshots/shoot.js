// Takes the App Store screenshots from the app as it is in this folder, with
// made-up data and no network or sign-in. Rerun it after any design change:
//
//   node scripts/store-screenshots/shoot.js --out ~/koala-screenshots
//
// Needs Node and Playwright (npm i -g playwright). Options:
//   --out DIR        where to save (required, keep it outside the repo)
//   --date DAY       the "today" in the pictures, default 2027-01-29
//   --seasonal       keep the Christmas header and cap (hidden by default)
//   --font FILE      a .woff2 to use when not on a Mac (a Mac has Apple's font)
//   --only 1,3       just these pictures
// On a Mac it uses WebKit, the engine iPhone apps run on; elsewhere Chromium.
//
// To change what is shown, edit SHOTS below. Demo data is in demo-data.js.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { chromium, webkit } = require('playwright');
const { buildDemoData } = require('./demo-data.js');

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const OUT = opt('out');
if (!OUT) { console.error('Add --out DIR'); process.exit(1); }
const DATE = opt('date', '2027-01-29');
const FONT = opt('font');
const ONLY = opt('only') && opt('only').split(',').map(Number);
const SEASONAL = args.includes('--seasonal');
const ROOT = path.join(__dirname, '..', '..');

// The two iPhone sizes App Store Connect asks for, in points (x3 = pixels).
const SIZES = [
    { name: '6.9-inch', width: 440, height: 956 }, // 1320 x 2868
    { name: '6.3-inch', width: 402, height: 874 }, // 1206 x 2622
];
const TOP_INSET = 54; // room the app leaves for the iPhone's status bar

const tab = name => page => page.click(`.tab-btn[data-tab="${name}"]`);
const openExercise = (category, name) => async page => {
    await page.click(`#log-category-list >> text="${category}"`);
    await page.click(`#log-exercise-list >> text="${name}"`);
};

const SHOTS = [
    { caption: 'Log every set', go: async page => {
        await openExercise('Push', 'Bench Press')(page);
        await page.fill('#log-reps', '5');
        await page.click('.log-rpe-chip[data-rpe="4"]');
    } },
    { caption: 'See your lifts climb', go: async page => {
        await openExercise('Push', 'Bench Press')(page);
        await page.click('#log-history-toggle [data-view="plot"]');
        await page.locator('.history-head').evaluate(el => el.scrollIntoView({ block: 'center' }));
    } },
    { caption: 'Follow your workout', go: async page => {
        await page.click('#workout-subtabs [data-pane="plan"]');
        await page.click('#plan-list >> text="Push day"');
        await page.click('#plan-list [data-start]');
        await page.fill('#log-reps', '5');
        await page.click('.log-set-btn');
    } },
    { caption: 'Run a program,\nweek by week', go: async page => {
        await page.click('#workout-subtabs [data-pane="program"]');
        await page.click('#program-pane >> text="10-week strength"');
    } },
    { caption: 'Keep up with\nweight and food', go: async page => {
        await tab('body')(page);
        await page.click('#nutrition-meal-picker [data-meal="Dinner"]');
        for (const [field, value] of [['calories', 760], ['protein', 55], ['fat', 25], ['carbs', 78]]) await page.fill(`#nutrition-${field}`, String(value));
    } },
    { caption: 'Look back on\nyour month', go: async page => {
        await tab('calendar')(page);
        await page.locator('#cal-grid').getByText('22', { exact: true }).click();
    } },
];

// Stands in for Firebase: signed in, data in memory, nothing sent anywhere.
function fakeFirebase(data) {
    const doc = key => {
        const snap = () => ({ exists: key in data, data: () => ({ value: data[key] }) });
        return {
            get: async () => snap(),
            set: async v => { data[key] = v.value; },
            onSnapshot: cb => { setTimeout(() => cb(snap()), 0); return () => {}; },
        };
    };
    const user = { uid: 'demo', email: 'demo@example.com', providerData: [{ providerId: 'password' }] };
    const auth = { currentUser: user, onAuthStateChanged: cb => setTimeout(() => cb(user), 0) };
    const db = { enablePersistence: async () => {}, collection: () => ({ doc: () => ({ collection: () => ({ doc }) }) }) };
    window.firebase = { initializeApp() {}, auth: () => auth, firestore: () => db };
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
function serve() {
    const server = http.createServer((req, res) => {
        const rel = decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html');
        const file = path.join(ROOT, rel);
        if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const fontCss = () => (FONT ? `@font-face { font-family: Shot; font-weight: 100 900; src: url(data:font/woff2;base64,${fs.readFileSync(FONT).toString('base64')}); } body, input, button, select, textarea { font-family: Shot, sans-serif !important; }` : '');

async function captureApp(browser, base, size, shot) {
    // The picture shows the app a little smaller than the phone, so the app
    // itself is laid out at the phone's real width and scaled when framed.
    const context = await browser.newContext({
        viewport: { width: size.width, height: size.height }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
        locale: 'en-US', timezoneId: 'America/New_York', serviceWorkers: 'block', reducedMotion: 'reduce',
    });
    await context.route(url => !url.href.startsWith(base), route => route.fulfill({ contentType: 'text/javascript', body: '' }));
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.clock.setFixedTime(new Date(`${DATE}T17:41:00-05:00`));
    await page.addInitScript(() => localStorage.setItem('koala-mode-tour', 'done'));
    await page.addInitScript(fakeFirebase, buildDemoData(DATE));
    // The browser reports no notch, so the app's own safe-area rules are
    // filled in with the iPhone's numbers.
    await page.route('**/*.css', async route => {
        const css = await (await route.fetch()).text();
        await route.fulfill({ contentType: 'text/css', body: css.replace(/env\(safe-area-inset-top(, *0px)?\)/g, `${TOP_INSET}px`).replace(/env\(safe-area-inset-bottom(, *0px)?\)/g, '24px')
            // The header's 30px of room is for the Christmas lights.
            .replace('calc(30px + ', SEASONAL ? 'calc(30px + ' : 'calc(12px + ') + fontCss() });
    });
    await page.goto(`${base}/index.html`);
    await page.locator('#log-category-list').getByText('Push', { exact: true }).waitFor();
    if (!SEASONAL) {
        await page.evaluate(() => {
            document.querySelectorAll('.xmas-lights, .xmas-snow').forEach(el => el.remove());
            // The cap is the last three shapes of the little koala on Log Set.
            document.querySelectorAll('.koala-in-btn').forEach(svg => [...svg.children].slice(-3).forEach(el => el.remove()));
        });
    }
    await shot.go(page);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.waitForTimeout(600);
    const png = await page.screenshot();
    await context.close();
    if (errors.length) throw new Error(`The app hit an error in "${shot.caption}": ${errors.join('; ')}`);
    return png;
}

function frameHtml(size, shot, png) {
    const two = shot.caption.includes('\n');
    const s = size.width / 440;
    const screenW = 356 * s;
    return `<style>${fontCss()}
        * { box-sizing: border-box; margin: 0; }
        body { width: ${size.width}px; height: ${size.height}px; overflow: hidden; background: #1e3a64; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        h1 { height: ${142 * s}px; display: flex; align-items: center; justify-content: center; text-align: center; white-space: pre-line; color: #fff; font-size: ${(two ? 37 : 39) * s}px; line-height: 1.14; font-weight: 750; letter-spacing: -0.025em; padding-top: ${18 * s}px; }
        .screen { position: relative; width: ${screenW}px; height: ${screenW * size.height / size.width}px; margin: 0 auto; border-radius: ${44 * s}px; overflow: hidden; box-shadow: 0 0 0 ${7 * s}px #0e2140; }
        .screen img { width: 100%; display: block; }
        .bar { position: absolute; top: 0; left: 0; right: 0; height: ${TOP_INSET * screenW / size.width}px; display: flex; align-items: center; justify-content: space-between; padding: 0 ${30 * s}px; color: #1b2430; font-size: ${14.5 * s}px; font-weight: 650; }
        .bar svg { height: ${11.5 * s}px; }
    </style><h1>${shot.caption}</h1>
    <div class="screen"><img src="data:image/png;base64,${png.toString('base64')}">
      <div class="bar"><span>9:41</span><svg viewBox="0 0 66 12" fill="#1b2430"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/><path d="M31 12l-2.4-3a3.7 3.7 0 0 1 4.8 0zM26.6 6.7a6.8 6.8 0 0 1 8.8 0l-1.3 1.6a4.8 4.8 0 0 0-6.2 0zM24 3.6a11 11 0 0 1 14 0l-1.3 1.6a9 9 0 0 0-11.4 0z"/><rect x="43.5" y=".5" width="19" height="11" rx="3" fill="none" stroke="#1b2430" opacity=".45"/><rect x="45" y="2" width="16" height="8" rx="1.8"/><path d="M64 4v4c1-.3 1.6-1.1 1.6-2S65 4.3 64 4z" opacity=".5"/></svg></div></div>`;
}

(async () => {
    const server = await serve();
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await (os.platform() === 'darwin' ? webkit : chromium).launch();
    try {
        for (const size of SIZES) {
            const dir = path.join(OUT, size.name);
            fs.mkdirSync(dir, { recursive: true });
            await Promise.all(SHOTS.map(async (shot, i) => {
                if (ONLY && !ONLY.includes(i + 1)) return;
                const png = await captureApp(browser, base, size, shot);
                const page = await browser.newPage({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 3 });
                await page.setContent(frameHtml(size, shot, png));
                await page.evaluate(() => document.fonts.ready);
                const slug = shot.caption.toLowerCase().replace(/[^a-z]+/g, '-');
                // JPEG: App Store Connect refuses pictures with transparency.
                await page.screenshot({ path: path.join(dir, `${i + 1}-${slug}.jpg`), type: 'jpeg', quality: 95 });
                await page.close();
                console.log(`${size.name}: ${i + 1} ${shot.caption.replace('\n', ' ')}`);
            }));
        }
    } finally {
        await browser.close();
        server.close();
    }
})().catch(err => { console.error(err.message); process.exit(1); });
