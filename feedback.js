// ============ FEEDBACK (Tools > Feedback) ============
// One box. What's typed goes to a Google Form that belongs to whoever runs the
// app, so nothing is saved in Firebase (see notes/tools.md).

const FEEDBACK_FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSdvUNaKZmzax5iPCF9SjP9HaKvBZjsxT2PA08-OXxBzS8yrzQ/formResponse';
const FEEDBACK_FORM_FIELD = 'entry.1228068452'; // the form's one question

let feedbackSending = false;

function initFeedback() {
    document.getElementById('feedback-form').addEventListener('submit', e => {
        e.preventDefault();
        sendFeedback();
    });
}

function renderFeedbackTool() {
    document.getElementById('feedback-email-note').classList.toggle('hidden', !currentUser?.email);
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
    const answer = currentUser.email ? `${text}\n\nFrom: ${currentUser.email}` : text;
    feedbackSending = true;
    btn.disabled = true;
    btn.textContent = 'Sending...';
    try {
        // Google doesn't let another site read its answer ("no-cors"), so this only
        // fails when it can't be reached. A closed or changed form looks the same as sent.
        await fetch(FEEDBACK_FORM_URL, {
            method: 'POST', mode: 'no-cors', credentials: 'omit',
            body: new URLSearchParams({ [FEEDBACK_FORM_FIELD]: answer }),
            signal: AbortSignal.timeout?.(15000),
        });
        // Anything typed while it was sending stays.
        if (box.value.trim() === text) box.value = '';
        box.blur();
        showToast('Thanks for the feedback');
    } catch (err) {
        console.error('Feedback not sent:', err);
        showToast('Not sent. Check your signal and try again.', 8000);
    } finally {
        feedbackSending = false;
        btn.disabled = false;
        btn.textContent = 'Send';
    }
}
