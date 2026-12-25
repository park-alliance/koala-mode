// ============ FEEDBACK (Tools > Feedback) ============
// Anyone signed in can send a comment. Each is one doc in the top-level
// `feedback` collection, outside the person's own appData, so it can be read by
// the accounts marked in `feedbackReaders` (made by hand in the Firebase console,
// see notes/tools.md). For those, the same page also lists what was sent in.
// The rules hold each account to FEEDBACK_SLOTS messages, by the doc's name.

const FEEDBACK_SLOTS = 200; // same number in firestore.rules
const FEEDBACK_READER_KEY = 'koala-mode-feedback-reader'; // uid, once this phone has seen it may read them

let feedbackSending = false;
let feedbackChecked = false; // asked the server whether this account reads feedback
let feedbackInbox = null; // [{ id, text, at, email }] not done yet, newest first; null = not a reader
let feedbackUnsub = null;

const afterMs = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));

function initFeedback() {
    document.getElementById('feedback-form').addEventListener('submit', e => {
        e.preventDefault();
        sendFeedback();
    });
    document.getElementById('feedback-inbox').addEventListener('click', e => {
        const btn = e.target.closest('[data-feedback-done]');
        if (btn) finishFeedback(btn.dataset.feedbackDone);
    });
}

function renderFeedbackTool() {
    document.getElementById('feedback-email-note').classList.toggle('hidden', !(currentUser && currentUser.email));
    checkFeedbackReader();
    renderFeedbackInbox();
}

// A name no message of theirs has yet. With no signal this only knows the
// messages on this phone; the server turns down a name that's taken.
async function freeFeedbackId(uid) {
    const mine = db.collection('feedback').where('uid', '==', uid);
    const saved = () => mine.get({ source: 'cache' });
    const sent = navigator.onLine === false ? await saved()
        : await Promise.race([mine.get(), afterMs(4000, null)]) || await saved();
    const taken = new Set(sent.docs.map(d => d.id));
    const free = [];
    for (let n = 1; n <= FEEDBACK_SLOTS; n++) if (!taken.has(`${uid}-${n}`)) free.push(`${uid}-${n}`);
    return free[Math.floor(Math.random() * free.length)] || null;
}

async function sendFeedback() {
    if (feedbackSending || !currentUser) return;
    const box = document.getElementById('feedback-text');
    const btn = document.getElementById('feedback-send');
    const text = box.value.trim();
    if (!text) {
        showToast('Type your feedback.');
        box.focus();
        return;
    }
    const user = currentUser;
    feedbackSending = true;
    btn.disabled = true;
    btn.textContent = 'Sending...';
    const failed = err => {
        console.error('Feedback not sent:', err);
        if (currentUser !== user) return;
        if (!box.value.trim()) box.value = text; // it was cleared while waiting for signal
        showToast('Not sent. Check your signal and try again.', 8000);
    };
    try {
        const id = await freeFeedbackId(user.uid);
        if (currentUser !== user) return;
        if (!id) {
            showToast("You've sent as many as one account can.");
            return;
        }
        const message = { uid: user.uid, text, at: firebase.firestore.FieldValue.serverTimestamp(), done: false };
        if (user.email) message.email = user.email;
        const saving = db.collection('feedback').doc(id).set(message).then(() => 'sent');
        // With no signal it's kept on the phone and goes by itself later.
        const result = await Promise.race([saving, afterMs(navigator.onLine === false ? 300 : 6000, 'waiting')]);
        if (currentUser !== user) return;
        box.value = '';
        box.blur();
        if (result === 'sent') showToast('Thanks, your feedback was sent');
        else {
            showToast("No signal. It sends itself once you're back online.", 6000);
            saving.catch(failed);
        }
    } catch (err) {
        failed(err);
    } finally {
        feedbackSending = false;
        btn.disabled = false;
        btn.textContent = 'Send';
    }
}

// ---- Reading them ----

// Asked once per visit, only when the Feedback page is opened. After that this
// phone remembers, so new messages show on the tab from the start.
async function checkFeedbackReader() {
    if (feedbackChecked || !currentUser) return;
    feedbackChecked = true;
    const uid = currentUser.uid;
    try {
        const mark = await db.collection('feedbackReaders').doc(uid).get();
        if (!currentUser || currentUser.uid !== uid) return;
        if (mark.exists) {
            localStorage.setItem(FEEDBACK_READER_KEY, uid);
            watchFeedback();
        } else if (!mark.metadata.fromCache && localStorage.getItem(FEEDBACK_READER_KEY) === uid) {
            localStorage.removeItem(FEEDBACK_READER_KEY);
            stopFeedback();
            renderFeedbackInbox();
        }
    } catch (err) {
        feedbackChecked = false; // no signal: ask again next time the page is opened
    }
}

// Once the account's data has loaded (app.js).
function startFeedback() {
    if (currentUser && localStorage.getItem(FEEDBACK_READER_KEY) === currentUser.uid) watchFeedback();
}

function watchFeedback() {
    if (feedbackUnsub) return;
    feedbackUnsub = db.collection('feedback').where('done', '==', false).onSnapshot(snap => {
        feedbackInbox = snap.docs.map(d => {
            const m = d.data({ serverTimestamps: 'estimate' });
            return { id: d.id, text: String(m.text || ''), email: m.email || '', at: m.at ? m.at.toDate() : new Date() };
        }).sort((a, b) => b.at - a.at);
        renderFeedbackInbox();
    }, err => {
        console.error('Reading feedback failed:', err);
        stopFeedback();
        renderFeedbackInbox();
    });
}

// Also on sign-out and when another account signs in (app.js).
function stopFeedback() {
    if (feedbackUnsub) feedbackUnsub();
    feedbackUnsub = feedbackInbox = null;
    feedbackChecked = false;
}

function renderFeedbackInbox() {
    const count = feedbackInbox ? feedbackInbox.length : 0;
    const badge = document.getElementById('feedback-count');
    badge.textContent = count > 99 ? '99+' : count;
    badge.classList.toggle('hidden', !count);
    document.getElementById('tools-dot').classList.toggle('hidden', !count);

    const el = document.getElementById('feedback-inbox');
    el.classList.toggle('hidden', !feedbackInbox);
    if (!feedbackInbox) {
        el.innerHTML = '';
        return;
    }
    const day = at => formatHistoryDate(`${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`);
    el.innerHTML = `<h2>From users</h2>${count ? '' : '<p class="no-data">Nothing new. Messages show up here.</p>'}${feedbackInbox.map(m => `
        <div class="feedback-item">
            <p class="feedback-item-text">${escapeHtml(m.text)}</p>
            <div class="feedback-item-foot">
                <span class="card-sub">${day(m.at)}${m.email ? `<br><a href="mailto:${escapeHtml(encodeURIComponent(m.email).replace('%40', '@'))}">${escapeHtml(m.email)}</a>` : ''}</span>
                <button type="button" class="link-btn" data-feedback-done="${escapeHtml(m.id)}">Done</button>
            </div>
        </div>`).join('')}`;
}

function finishFeedback(id) {
    const mark = done => db.collection('feedback').doc(id).update({ done })
        .catch(err => { console.error('Feedback not updated:', err); showToast('Not saved. Try again.'); });
    mark(true);
    showUndoToast('Marked done', () => mark(false));
}
