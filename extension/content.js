// Runs on every https page that shows a password field.
// - Saved login for this host -> fill it and submit (once per 10 min).
// - You log in by hand -> offer to save what you typed (bar on the next page, or here after 3 s).
// - Sign-up / new-password field -> offer a strong password; on submit it is saved at once.
const COOLDOWN_MS = 60 * 1000; // auto-submit at most once a minute: a wrong saved password can't loop and lock the account
const OTP = 'input[autocomplete=one-time-code]';
const visible = (el) => el && el.offsetParent !== null;
const ask = (msg) => chrome.runtime.sendMessage(msg);
const selector = (el) =>
  el.id ? '#' + CSS.escape(el.id) : el.name ? `${el.tagName.toLowerCase()}[name="${CSS.escape(el.name)}"]` : null;

const setValue = (el, value) => { // native setter, so React-controlled inputs see the change too
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const passwords = (root) =>
  [...root.querySelectorAll('input[type=password]')].filter((el) => visible(el) && !el.matches(OTP));
// New-password fields of pw's form: marked new-password, else the last two of 2+ (new + confirm).
function newPasswords(pw) {
  const all = pw ? passwords(pw.form || document) : [];
  const marked = all.filter((el) => el.matches('[autocomplete~=new-password]'));
  return marked.length ? marked : all.length >= 2 ? all.slice(-2) : [];
}
// The username field among the login fields: marked username, else email, else the last one before the password.
const userField = (fields, pw) => {
  const text = fields.filter((el) => el.type !== 'password');
  return text.find((el) => el.matches('[autocomplete~=username]')) || text.find((el) => el.type === 'email') ||
    text.filter((el) => el.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
};

const loginPassword = () =>
  [...document.querySelectorAll('input[type=password]')].find((el) => visible(el) && !el.matches(OTP));
// The button Enter would press: first visible submit-like button in the form (or page).
const defaultButton = (pw) =>
  [...(pw.form || document).querySelectorAll('button[type=submit], input[type=submit], button:not([type])')].find(visible);

// Visible text-like inputs of the login form (or the whole page when the form has no <form>).
function loginFields() {
  const pw = loginPassword();
  if (!pw) return [];
  return [...(pw.form || document).querySelectorAll('input')].filter((el) =>
    visible(el) && !el.matches(OTP) && ['text', 'email', 'tel', 'number', 'password'].includes(el.type));
}

function fill(rec, submit) {
  for (const [sel, value] of Object.entries(rec.fields)) {
    setValue(document.querySelector(sel), value);
  }
  if (!submit) return;
  const pw = document.querySelector(Object.keys(rec.fields).find((s) => document.querySelector(s).type === 'password'));
  const btn = (rec.submit && document.querySelector(rec.submit)) || (pw && defaultButton(pw));
  if (btn) btn.click();
  else if (pw && pw.form) pw.form.requestSubmit();
  else if (pw) for (const type of ['keydown', 'keypress', 'keyup']) // last resort: Enter in the password field
    pw.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
}

async function autofill() {
  if ([...document.querySelectorAll(OTP)].some(visible)) return; // 2FA step: leave it to the human
  const res = await ask({ op: 'get' });
  if (res && res.error) console.log('[autologin]', res.error);
  if (!res || !res.record) return;
  if (!Object.keys(res.record.fields).every((s) => visible(document.querySelector(s)))) return fillByType(res.record);
  const key = 'last:' + location.host;
  const submit = Date.now() - ((await chrome.storage.local.get(key))[key] || 0) >= COOLDOWN_MS;
  if (submit) await chrome.storage.local.set({ [key]: Date.now() });
  else console.log('[autologin] submitted under a minute ago: filled only, press Enter yourself');
  fill(res.record, submit);
}

// Saved on another page of this site (e.g. its sign-up form): fill username + password by type,
// never submit. Logging in from here captures this page's fields and offers to save them.
function fillByType(rec) {
  const pw = loginPassword();
  if (!(rec.pass in rec.fields) || newPasswords(pw).length) return; // old record, or a sign-up page
  setValue(pw, rec.fields[rec.pass]);
  const user = userField(loginFields(), pw);
  if (user && rec.user in rec.fields) setValue(user, rec.fields[rec.user]);
}

// Capture a hand-typed login at the moment you submit it.
function capture(button) {
  const fields = loginFields();
  if (!fields.some((el) => el.type === 'password' && el.value)) return;
  button = button || defaultButton(loginPassword()); // Enter pressed: remember the button it stands for
  const fresh = newPasswords(loginPassword())[0]; // sign-up / change-password: the new one is the password
  const pw = fresh && fresh.value ? fresh : loginPassword();
  const user = userField(fields, pw);
  const rec = { fields: {}, submit: button && selector(button), user: user && selector(user), pass: selector(pw) };
  for (const el of fields) { const s = selector(el); if (s && el.value) rec.fields[s] = el.value; }
  // A generated password exists nowhere else: bg.js saves it now (and falls back to the Save bar if that fails).
  ask({ op: 'pending', record: rec, generated: !!generated && pw.value === generated });
  setTimeout(offer, 3000); // single-page apps that don't navigate after login
}
addEventListener('click', (e) => {
  const b = e.isTrusted && e.target.closest('button, input[type=submit], [role=button]');
  if (b) capture(b);
}, true);
addEventListener('keydown', (e) => {
  if (e.isTrusted && e.key === 'Enter' && e.target.matches && e.target.matches('input')) capture(null);
}, true);

// Top-right bar; buttons = {label: action}, the first one highlighted. Returns null if a bar is already up.
function bar(text, buttons) {
  if (document.getElementById('autologin-bar')) return null;
  const el = document.createElement('div');
  el.id = 'autologin-bar';
  const root = el.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    div{position:fixed;top:12px;right:12px;z-index:2147483647;background:#1f2937;color:#fff;font:14px system-ui;
        padding:10px 12px;border-radius:8px;box-shadow:0 4px 16px #0005;display:flex;gap:8px;align-items:center}
    button{font:inherit;border:0;border-radius:6px;padding:4px 10px;cursor:pointer}
    button:first-of-type{background:#3b82f6;color:#fff}</style><div><span></span></div>`;
  const box = root.querySelector('div');
  box.firstChild.textContent = text;
  for (const [label, action] of Object.entries(buttons)) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { el.remove(); action(); };
    box.append(b);
  }
  document.documentElement.append(el);
  return el;
}

async function offer() {
  const res = await ask({ op: 'offer' });
  if (res && res.host) bar(`Save login for ${res.host}?`,
    { Save: () => ask({ op: 'save' }), Never: () => ask({ op: 'never' }), '✕': () => ask({ op: 'dismiss' }) });
}

// 18 random letters/digits (no look-alikes), Apple-style xxxxxx-xxxxxx-xxxxxx, ~105 bits.
function strongPassword(max) {
  const abc = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let s = '';
    for (const b of crypto.getRandomValues(new Uint8Array(64)))
      if (b < 256 - (256 % abc.length) && s.length < 18) s += abc[b % abc.length]; // no modulo bias
    const pw = `${s.slice(0, 6)}-${s.slice(6, 12)}-${s.slice(12)}`.slice(0, max >= 8 ? max : 20);
    if (s.length === 18 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw)) return pw;
  }
}
let generated = null, suggested = false;
addEventListener('focusin', (e) => {
  if (suggested || !e.isTrusted || !e.target.matches || !e.target.matches('input[type=password]') || e.target.value) return;
  const fields = newPasswords(e.target);
  if (!fields.includes(e.target)) return;
  suggested = true; // once per page
  bar('Use a strong password? (also copies it)', { Use: () => {
    generated = strongPassword(e.target.maxLength);
    for (const f of fields) setValue(f, generated); // new + confirm
    navigator.clipboard.writeText(generated).catch((err) => console.log('[autologin] copy failed:', err)); // for Apple Passwords
  }, '✕': () => {} });
}, true);

offer();
let tries = 0;
const timer = setInterval(() => { // login forms are often rendered late by JS
  if (++tries > 50) return clearInterval(timer); // ~15 s
  if (!loginFields().length) return;
  clearInterval(timer);
  autofill();
}, 300);
