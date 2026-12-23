// Shared by every check: made-up accounts on a local copy of Firebase, and the
// real app opened at phone size. Nothing here can reach the live project.
const fs = require('fs');
const path = require('path');
const { test: base, expect } = require('@playwright/test');

const PROJECT = 'demo-koala-mode'; // "demo-" projects can only ever be local
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const DOCS = `http://127.0.0.1:8085/v1/projects/${PROJECT}/databases/(default)/documents`;
const PASSWORD = 'made-up-password';
// In the app it's always the afternoon of Wednesday, Dec 16, 2026 in New York,
// so dates never depend on the day the checks run. Same clock on every device.
const TODAY = '2026-12-16';
const CLOCK_OFFSET = new Date(`${TODAY}T17:30:00-05:00`).getTime() - Date.now();

// ---- Firestore's REST format <-> plain values ----
function encode(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'string') return { stringValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
    return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)])) } };
}
function decode(v) {
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
    if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]));
    return null;
}

async function call(url, options = {}) {
    const res = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner', ...options.headers } });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
}

// A saved list as the app shows it: `order`, when there is one, says how (see notes/data.md).
function savedValue({ value, order }) {
    if (!value) return undefined; // a next part made ahead of time, still empty
    const list = decode(value);
    if (!order) return list;
    const keys = decode(order);
    const at = item => { const i = keys.indexOf(item && item.id !== undefined ? item.id : item); return i < 0 ? keys.length : i; };
    return list.sort((a, b) => at(a) - at(b));
}

let made = 0;
// A new account, with this data saved in it (none = never opened the app).
async function makeAccount(data = null) {
    const email = `check-${process.pid}-${Date.now()}-${++made}@example.com`;
    const { body } = await call(`${AUTH}/accounts:signUp?key=demo`, {
        method: 'POST', body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
    });
    const account = { email, uid: body.localId };
    // What the server holds, read without going through the app.
    account.saved = async key => {
        const { status, body: doc } = await call(`${DOCS}/users/${account.uid}/appData/${key}`);
        if (status === 404) return undefined;
        if (status !== 200) throw new Error(`reading ${key}: ${status}`);
        return savedValue(doc.fields);
    };
    account.save = async (key, value) => {
        const { status, body: err } = await call(`${DOCS}/users/${account.uid}/appData/${key}`, {
            method: 'PATCH', body: JSON.stringify({ fields: { value: encode(value) } }),
        });
        if (status !== 200) throw new Error(`saving ${key}: ${status} ${JSON.stringify(err)}`);
    };
    account.everything = async () => {
        const { body: list } = await call(`${DOCS}/users/${account.uid}/appData?pageSize=100`);
        return Object.fromEntries((list.documents || []).map(d => [d.name.split('/').pop(), savedValue(d.fields)]));
    };
    if (data) await Promise.all(Object.entries({ seeded: true, ...data }).map(([k, v]) => account.save(k, v)));
    return account;
}

// ---- opening the app ----

const FIREBASE_DIR = path.join(__dirname, 'node_modules', 'firebase');
const HOOK = fs.readFileSync(path.join(__dirname, 'emulator-hook.js'), 'utf8');

async function guardNetwork(context, problems) {
    await context.route(url => !['localhost', '127.0.0.1'].includes(url.hostname), route => {
        const url = route.request().url();
        const sdk = url.match(/^https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/(firebase-(app|auth|firestore)-compat\.js)$/);
        if (sdk) {
            let body = fs.readFileSync(path.join(FIREBASE_DIR, sdk[1]), 'utf8');
            if (sdk[2] === 'firestore') body += `\n${HOOK}`;
            return route.fulfill({ body, contentType: 'text/javascript' });
        }
        // Firebase's own "is there a connection?" picture, asked for after going offline.
        if (!url.startsWith('https://www.google.com/images/cleardot.gif')) problems.push(`tried to reach ${url}`);
        return route.abort();
    });
    await context.addInitScript(offset => {
        const Real = Date;
        window.Date = class extends Real {
            constructor(...args) { if (args.length) super(...args); else super(Real.now() + offset); }
            static now() { return Real.now() + offset; }
        };
    }, CLOCK_OFFSET);
}

async function signIn(page, account) {
    await page.locator('#auth-email').fill(account.email);
    await page.locator('#auth-password').fill(PASSWORD);
    await page.locator('#auth-submit-btn').click();
    await ready(page);
}

// Signed in, with everything loaded.
async function ready(page) {
    await expect(page.locator('#app-shell')).toBeVisible();
    await expect(page.locator('#boot-screen')).toBeHidden();
    await settled(page);
}

// Every save comes back a moment later and redraws the page. Waits until that
// has stopped, as a person would, before tapping something that moves on.
const settled = page => page.evaluate(() => new Promise(resolve => {
    let timer = setTimeout(done, 200);
    const watch = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(done, 200); });
    function done() { watch.disconnect(); resolve(); }
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
}));

const test = base.extend({
    // open(account, options): a device signed in to that account. Call it
    // twice for two devices.
    open: async ({ browser, contextOptions, baseURL }, use, testInfo) => {
        const problems = [];
        const contexts = [];
        await use(async (account, options = {}) => {
            const { viewport, hasTouch, isMobile, locale, timezoneId, serviceWorkers } = testInfo.project.use;
            const context = await browser.newContext({ ...contextOptions, baseURL, viewport, hasTouch, isMobile, locale, timezoneId, serviceWorkers, acceptDownloads: true, ...options });
            contexts.push(context);
            await guardNetwork(context, problems);
            const page = await context.newPage();
            page.on('pageerror', err => problems.push(`error in the app: ${err.message}`));
            await page.goto('/index.html');
            if (account) await signIn(page, account);
            return page;
        });
        for (const context of contexts) {
            if (testInfo.status !== testInfo.expectedStatus) {
                for (const page of context.pages()) {
                    await testInfo.attach('screen', { body: await page.screenshot().catch(() => Buffer.alloc(0)), contentType: 'image/png' });
                }
            }
            await context.close();
        }
        expect(problems, 'errors while using the app').toEqual([]);
    },
});

// ---- moving around ----

const tab = (page, name) => page.locator(`.tab-btn[data-tab="${name}"]`).click();
const pane = (page, name) => page.locator(`#workout-subtabs [data-pane="${name}"]`).click();

// Opens a category in place on the Log page, unless it's open already.
async function openCategory(page, category) {
    const row = page.locator(`#log-category-list [data-cat="${category}"]`);
    if (await row.getAttribute('aria-expanded') !== 'true') await row.click();
    await expect(row).toHaveAttribute('aria-expanded', 'true');
}

// Workout > Log > category > exercise
async function openExercise(page, category, name) {
    await tab(page, 'log');
    await pane(page, 'log');
    await openCategory(page, category);
    await page.locator('#log-category-list [data-id]', { hasText: name }).click();
    await expect(page.locator('#log-detail-exercise-name')).toHaveText(name);
}

async function logSet(page, weight, reps) {
    // With nothing typed, a tap this soon after the last set is taken for a double tap.
    if (weight === null && reps === null) await page.waitForTimeout(500);
    if (weight !== null) await page.locator('#log-weight').fill(String(weight));
    if (reps !== null) await page.locator('#log-reps').fill(String(reps));
    await page.locator('.log-set-btn').click();
}

const confirmDialog = page => page.locator('.ios-dialog-action').click();
const undo = page => page.locator('#toast .toast-undo-btn').click();

module.exports = {
    test, expect, makeAccount, signIn, ready, settled, call, AUTH, TODAY, PASSWORD,
    tab, pane, openCategory, openExercise, logSet, confirmDialog, undo,
};
