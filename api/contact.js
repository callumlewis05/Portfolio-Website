// Vercel Function: POST /api/contact
//
// Receives the contact form from /contact and emails it to you through Resend
// (https://resend.com). Set these in Vercel → Settings → Environment Variables:
//
//   RESEND_API_KEY      Sending-only API key restricted to mail.callumlewis.uk (required)
//   CONTACT_TO_EMAIL    Where messages are delivered (required)
//   CONTACT_FROM_EMAIL  Optional sender override. Defaults to DEFAULT_FROM below,
//                       which needs mail.callumlewis.uk verified in Resend.
//
// Replying to the email replies to the visitor (reply_to is their address).

const { Resend } = require('resend');

const DEFAULT_FROM = 'Callum Lewis <contact@mail.callumlewis.uk>';
const LIMITS = { name: 100, email: 254, message: 5000 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUBMISSION_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const MIN_FILL_MS = 3000; // faster than this is a bot, not a person typing
const MAX_ATTEMPTS = 3;

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Rate limits (429), Resend server errors (5xx) and network failures are worth
// retrying; any other 4xx means the request itself is wrong.
function isRetryable(error) {
  const status = error.statusCode;
  return !status || status === 429 || status >= 500;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'Invalid request.' });
  }

  // Spam traps. Answer bots with a fake success so they don't retry.
  // "website" is a hidden field that people never see or fill in.
  if (String(body.website ?? '').trim()) return res.status(200).json({ ok: true });
  const elapsed = Date.now() - Number(body.startedAt);
  if (!(elapsed >= MIN_FILL_MS)) return res.status(200).json({ ok: true });

  // No line breaks in the name: it goes into the subject line.
  const name = String(body.name ?? '').replace(/[\r\n]+/g, ' ').trim();
  const email = String(body.email ?? '').trim();
  const message = String(body.message ?? '').trim();
  const submissionId = String(body.submissionId ?? '');

  if (!name || !email || !message) {
    return res.status(400).json({ error: 'Please fill in your name, email and message.' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (name.length > LIMITS.name || email.length > LIMITS.email || message.length > LIMITS.message) {
    return res.status(400).json({ error: 'One of the fields is too long.' });
  }
  if (!SUBMISSION_ID_RE.test(submissionId)) {
    return res.status(400).json({ error: 'Invalid request. Please reload the page and try again.' });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.CONTACT_TO_EMAIL;
  if (!apiKey || !to) {
    console.error('Contact form is not configured: set RESEND_API_KEY and CONTACT_TO_EMAIL.');
    return res.status(500).json({ error: 'The contact form is not available right now.' });
  }

  const resend = new Resend(apiKey);
  const payload = {
    from: process.env.CONTACT_FROM_EMAIL || DEFAULT_FROM,
    to: [to],
    replyTo: email,
    subject: `Portfolio contact from ${name}`,
    text: `New message from the portfolio contact form\n\nName: ${name}\nEmail: ${email}\n\n${message}\n`,
    html: `
      <h2 style="font-family:sans-serif">New message from the portfolio contact form</h2>
      <p style="font-family:sans-serif"><strong>Name:</strong> ${escapeHtml(name)}<br>
      <strong>Email:</strong> ${escapeHtml(email)}</p>
      <p style="font-family:sans-serif;white-space:pre-wrap">${escapeHtml(message)}</p>`,
  };
  // One key per submission: a retry (here, or the visitor pressing Send again
  // after a network error) can never deliver the same message twice.
  const options = { idempotencyKey: `contact-form/${submissionId}` };

  // The SDK returns { data, error } instead of throwing.
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const { data, error } = await resend.emails.send(payload, options);

    if (!error) {
      console.log('Contact form email sent:', data.id);
      return res.status(200).json({ ok: true });
    }

    if (error.statusCode === 409) {
      // Same key, different content: the visitor edited the message after a
      // failed attempt but the page reused the key. Ask them to resend.
      console.error('Idempotency conflict:', error.message);
      return res.status(409).json({ error: 'Please press Send again.' });
    }

    if (!isRetryable(error) || attempt === MAX_ATTEMPTS) {
      console.error(`Resend rejected the email (attempt ${attempt}):`, error.statusCode, error.name, error.message);
      return res.status(502).json({ error: 'Your message could not be sent. Please try again later.' });
    }

    await sleep(500 * 2 ** (attempt - 1)); // 0.5s, then 1s
  }
};
