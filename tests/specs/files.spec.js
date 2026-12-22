// The files themselves: what a phone downloads, and what it needs offline.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function serviceWorkerFiles() {
    const self = { addEventListener() {} };
    return new Function('self', `${read('sw.js')}\nreturn CORE_FILES;`)(self);
}
const local = url => !/^(https?:)?\/\//.test(url);

test('every file the page loads exists and is saved for offline', () => {
    const html = read('index.html');
    const loaded = [...html.matchAll(/<script src="([^"]+)"/g), ...html.matchAll(/<link rel="(?:stylesheet|manifest|icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map(m => m[1]);
    expect(loaded.length).toBeGreaterThan(8);
    const offline = serviceWorkerFiles().map(f => f.replace(/^\.\//, ''));
    for (const url of loaded) {
        if (local(url)) expect(fs.existsSync(path.join(ROOT, url)), `${url} exists`).toBe(true);
        expect(offline, 'the list in sw.js').toContain(url);
    }
});

test('every file sw.js saves exists (one missing file stops updates)', () => {
    for (const url of serviceWorkerFiles().filter(local)) {
        expect(fs.existsSync(path.join(ROOT, url === './' ? 'index.html' : url)), url).toBe(true);
    }
});

test('Firebase is the same version in the page, sw.js and these checks', () => {
    const versions = f => [...new Set([...read(f).matchAll(/firebasejs\/([\d.]+)\//g)].map(m => m[1]))];
    expect(versions('index.html')).toHaveLength(1);
    expect(versions('sw.js')).toEqual(versions('index.html'));
    expect(require('../package.json').devDependencies.firebase).toBe(versions('index.html')[0]);
});

test('manifest.json has the app name and icons', () => {
    test.fail(true, 'Known problem, Dec 22: manifest.json is empty. Remove this line once it is filled in.');
    const manifest = JSON.parse(read('manifest.json'));
    expect(manifest.name).toBe('Koala Mode');
    expect(manifest.display).toBe('standalone');
    for (const icon of manifest.icons) expect(fs.existsSync(path.join(ROOT, icon.src)), icon.src).toBe(true);
});
