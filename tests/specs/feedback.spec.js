// Tools > Feedback. The Google Form is stood in for here, so nothing is really sent.
const { test, expect, makeAccount, tab } = require('../helpers');
const { demo } = require('../demo-data');

test('feedback goes to the form with the sender\'s email, and stays in the box if it can\'t', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const posts = [];
    let signal = false;
    await page.context().route('https://docs.google.com/forms/**', route => {
        if (!signal) return route.abort();
        posts.push({ url: route.request().url(), method: route.request().method(), body: new URLSearchParams(route.request().postData()) });
        return route.fulfill({ status: 200, body: 'ok' });
    });
    await tab(page, 'tools');
    await page.locator('#tools-subtabs [data-tool="feedback"]').click();
    const box = page.locator('#feedback-text');
    const send = page.locator('#feedback-send');

    await send.click();
    await expect(page.locator('#toast')).toContainText('Type your feedback.');

    await box.fill('Louder timer & "beeps", please');
    await send.click();
    await expect(page.locator('#toast')).toContainText('Not sent');
    await expect(box).toHaveValue('Louder timer & "beeps", please');

    signal = true;
    await send.click();
    await expect(page.locator('#toast')).toContainText('Thanks');
    await expect(box).toHaveValue('');
    const [url, field] = await page.evaluate(() => [FEEDBACK_FORM_URL, FEEDBACK_FORM_FIELD]);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ url, method: 'POST' });
    expect([...posts[0].body]).toEqual([[field, `Louder timer & "beeps", please\n\nFrom: ${account.email}`]]);
});
