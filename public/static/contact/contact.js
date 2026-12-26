// Sends the contact form to /api/contact (api/contact.js), which emails it.

const form = document.getElementById('contact-form');
const statusText = document.getElementById('form-status');
const submitButton = form.querySelector('button[type="submit"]');

// When the form was shown: the server ignores forms sent back too fast (bots).
const startedAt = Date.now();

// Each message gets an ID the server uses as Resend's idempotency key, so the
// same message is never emailed twice. Pressing Send again after a failure
// reuses the ID if nothing changed (a safe retry), and gets a new one if the
// message was edited.
let lastAttempt = null; // { content, submissionId }

function submissionIdFor(content) {
  if (!lastAttempt || lastAttempt.content !== content) {
    lastAttempt = { content, submissionId: crypto.randomUUID() };
  }
  return lastAttempt.submissionId;
}

function showStatus(message, isError) {
  statusText.textContent = message;
  statusText.classList.toggle('error', isError);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;

  const data = Object.fromEntries(new FormData(form));
  data.submissionId = submissionIdFor(JSON.stringify(data));
  data.startedAt = startedAt;

  submitButton.disabled = true;
  showStatus('SENDING…', false);

  try {
    const response = await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      // 409: the ID was already used for different content. Start afresh.
      if (response.status === 409) lastAttempt = null;
      showStatus(result.error || 'Your message could not be sent. Please try again later.', true);
      return;
    }

    form.reset();
    lastAttempt = null;
    showStatus("THANKS, YOUR MESSAGE HAS BEEN SENT. I'LL GET BACK TO YOU SOON.", false);
  } catch {
    showStatus('Your message could not be sent. Check your connection and try again.', true);
  } finally {
    submitButton.disabled = false;
  }
});
