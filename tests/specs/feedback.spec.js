// Tools > Feedback: sending a comment, and reading them on an account marked for it.
const { test, expect, makeAccount, call, tab, undo, PASSWORD } = require('../helpers');
const { demo } = require('../demo-data');

const DOCS = 'http://127.0.0.1:8085/v1/projects/demo-koala-mode/databases/(default)/documents';

// Read on the server, not through the app.
async function sentBy(account) {
    const { body } = await call(`${DOCS}:runQuery`, {
        method: 'POST',
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'feedback' }], where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: account.uid } } } } }),
    });
    return body.filter(r => r.document).map(r => ({
        text: r.document.fields.text.stringValue, done: r.document.fields.done.booleanValue, email: r.document.fields.email?.stringValue,
    }));
}
// What Joseph does by hand in the Firebase console.
const makeReader = account => call(`${DOCS}/feedbackReaders/${account.uid}`, { method: 'PATCH', body: JSON.stringify({ fields: {} }) });

async function openFeedback(page) {
    await tab(page, 'tools');
    await page.locator('#tools-subtabs [data-tool="feedback"]').click();
}
async function send(page, text) {
    await page.locator('#feedback-text').fill(text);
    await page.locator('#feedback-send').click();
}

test('a comment is sent, and only a marked account can read it and mark it done', async ({ open }) => {
    const [user, reader] = await Promise.all([makeAccount(demo()), makeAccount(demo())]);
    await makeReader(reader);
    const page = await open(user);
    await openFeedback(page);
    await page.locator('#feedback-send').click();
    await expect(page.locator('#toast')).toContainText('Type your feedback.');
    const text = `The chart is <b>great</b> ${user.uid}`;
    await send(page, text);
    await expect(page.locator('#toast')).toContainText('feedback was sent');
    await expect(page.locator('#feedback-text')).toHaveValue('');
    await expect(page.locator('#feedback-inbox')).toBeHidden();
    expect(await sentBy(user)).toEqual([{ text, done: false, email: user.email }]);

    const readerPage = await open(reader);
    await openFeedback(readerPage);
    const item = readerPage.locator('.feedback-item').filter({ hasText: user.uid });
    await expect(item.locator('.feedback-item-text')).toHaveText(text); // shown as typed, not as a page
    await expect(item).toContainText(user.email);
    await expect(readerPage.locator('#feedback-count')).toBeVisible();
    await expect(readerPage.locator('#tools-dot')).toBeVisible();
    await item.locator('[data-feedback-done]').click();
    await expect(item).toHaveCount(0);
    await expect.poll(async () => (await sentBy(user))[0].done).toBe(true);
    await undo(readerPage);
    await expect(item).toHaveCount(1);
    await expect.poll(async () => (await sentBy(user))[0].done).toBe(false);
});

test('a comment typed with no signal is sent later', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openFeedback(page);
    await page.context().setOffline(true);
    await send(page, 'From the basement gym');
    await expect(page.locator('#toast')).toContainText('No signal');
    expect(await sentBy(account)).toEqual([]);
    await page.context().setOffline(false);
    await expect.poll(async () => (await sentBy(account)).map(m => m.text), { timeout: 20000 }).toEqual(['From the basement gym']);
});

test('a comment that is turned down stays in the box', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await openFeedback(page);
    await page.evaluate(() => { freeFeedbackId = async () => 'not-a-name-the-rules-allow'; });
    await send(page, 'Keep me');
    await expect(page.locator('#toast')).toContainText('Not sent');
    await expect(page.locator('#feedback-text')).toHaveValue('Keep me');
    await expect(page.locator('#feedback-send')).toBeEnabled();
});

test('the rules: no reading, changing or faking other people\'s feedback', async ({ open }) => {
    const [user, stranger] = await Promise.all([makeAccount(demo()), makeAccount(demo())]);
    const page = await open(user);
    await openFeedback(page);
    await send(page, 'Private');
    await expect(page.locator('#toast')).toContainText('feedback was sent');

    const strangerPage = await open(stranger);
    const results = await strangerPage.evaluate(async other => {
        const me = currentUser.uid;
        const all = db.collection('feedback');
        const result = p => p.then(() => 'allowed', err => err.code);
        const good = { uid: me, text: 'hi', at: firebase.firestore.FieldValue.serverTimestamp(), done: false };
        const put = (id, change) => result(all.doc(id).set({ ...good, ...change }));
        return {
            refused: [
                await result(all.get()),
                await result(all.where('done', '==', false).get()),
                await result(all.where('uid', '==', other).get()),
                await put(`${other}-7`, { uid: other }),
                await put(`${other}-7`, {}),
                await put(`${me}-0`, {}),
                await put(`${me}-201`, {}),
                await put('anything', {}),
                await put(`${me}-1`, { text: '' }),
                await put(`${me}-1`, { text: 'x'.repeat(2001) }),
                await put(`${me}-1`, { email: 'someone@example.com' }),
                await put(`${me}-1`, { extra: 1 }),
                await put(`${me}-1`, { at: new Date() }),
                await result(db.collection('feedbackReaders').doc(me).set({})),
                await result(db.collection('feedbackReaders').get()),
            ],
            allowed: [await put(`${me}-1`, {}), await put(`${me}-200`, {}), await result(all.where('uid', '==', me).get())],
            changed: await result(all.doc(`${me}-1`).update({ text: 'other' })),
        };
    }, user.uid);
    expect(results.refused).toEqual(results.refused.map(() => 'permission-denied'));
    expect(results.allowed).toEqual(['allowed', 'allowed', 'allowed']);
    expect(results.changed).toBe('permission-denied');
});

test('a reader can mark a comment done but not change what it says', async ({ open }) => {
    const [user, reader] = await Promise.all([makeAccount(demo()), makeAccount(demo())]);
    await makeReader(reader);
    const page = await open(user);
    await openFeedback(page);
    await send(page, 'As written');
    await expect(page.locator('#toast')).toContainText('feedback was sent');
    const code = await (await open(reader)).evaluate(async uid => {
        const all = await db.collection('feedback').where('uid', '==', uid).get();
        return all.docs[0].ref.update({ text: 'changed' }).then(() => 'allowed', err => err.code);
    }, user.uid);
    expect(code).toBe('permission-denied');
    expect((await sentBy(user))[0].text).toBe('As written');
});

test('deleting an account deletes its feedback, and nobody else\'s', async ({ open }) => {
    const [user, other] = await Promise.all([makeAccount(demo()), makeAccount(demo())]);
    for (const account of [user, other]) {
        const p = await open(account);
        await openFeedback(p);
        await send(p, 'Hello');
        await expect(p.locator('#toast')).toContainText('feedback was sent');
        if (account === other) continue;
        await p.locator('#tools-subtabs [data-tool="data"]').click();
        await p.locator('#account-delete-btn').click();
        await p.locator('#account-delete-password').fill(PASSWORD);
        await p.locator('#account-delete-confirm').click();
        await expect(p.locator('#auth-screen')).toBeVisible();
    }
    expect(await sentBy(user)).toEqual([]);
    expect(await sentBy(other)).toHaveLength(1);
});
