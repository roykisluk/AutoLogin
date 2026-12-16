// Relays content-script requests to the native host. The host name always comes from the
// sender's URL (or the stored pending login), never from the message, so a page can only
// read or save its own login. Pending logins live in storage.session: memory only.
const HOST = 'com.roykisluk.autologin';
const PENDING_MS = 5 * 60 * 1000;
const native = (msg) => new Promise((resolve) =>
  chrome.runtime.sendNativeMessage(HOST, msg, (res) => resolve(res || { error: chrome.runtime.lastError?.message })));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function handle(msg, sender) {
  const host = new URL(sender.url).host;
  if (msg.op === 'icon') {
    const { noSubmit, noSubmitHosts = [] } = await chrome.storage.local.get(['noSubmit', 'noSubmitHosts']);
    setIcon(noSubmit || noSubmitHosts.includes(host), sender.tab.id);
    return {};
  }
  const tab = 'tab:' + sender.tab.id;
  const pending = (await chrome.storage.session.get(tab))[tab];
  const { never = [] } = await chrome.storage.local.get('never');

  if (msg.op === 'get') return (await runiPending[sender.tab.id]) ? {} : native({ op: 'get', host });
  if (msg.op === 'pending') {
    if (msg.generated && (await native({ op: 'set', host, record: msg.record })).ok) return {}; // only copy: save now
    if (msg.generated || !never.includes(host)) await chrome.storage.session.set({ [tab]: { host, record: msg.record, ts: Date.now() } });
    return {};
  }
  if (!pending) return {};
  if (Date.now() - pending.ts > PENDING_MS) return chrome.storage.session.remove(tab).then(() => ({}));
  if (msg.op === 'offer') {
    const saved = await native({ op: 'get', host: pending.host });
    if (saved.record && same(saved.record, pending.record)) return chrome.storage.session.remove(tab).then(() => ({}));
    return { host: pending.host };
  }
  await chrome.storage.session.remove(tab);
  if (msg.op === 'save') return native({ op: 'set', host: pending.host, record: pending.record });
  if (msg.op === 'never') await chrome.storage.local.set({ never: [...never, pending.host] });
  return {};
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  handle(msg, sender).then(reply, (e) => reply({ error: String(e) }));
  return true;
});

// RUNI Moodle: its SSO redirect goes to auth.runi.ac.il with the Moodle page in RelayState.
// Ask the host for a Moodle session (host.py 'moodle', from the Moodle app token), set its cookies
// and go back to the Moodle page. The SSO page keeps loading meanwhile and is never interrupted, so on failure the normal
// login just carries on. While an attempt runs, 'get' for
// that tab waits for it, so autofill can't submit the RUNI password and send a Duo push.
const runiPending = {}; // tabId -> Promise<boolean> (true = autologin URL opened)
chrome.webRequest.onBeforeRequest.addListener((d) => {
  const back = new URL(d.url).searchParams.get('RelayState') || '';
  if (d.tabId < 0 || !back.startsWith('https://moodle.runi.ac.il/')) return;
  runiPending[d.tabId] = native({ op: 'moodle', url: back }).then(async (r) => {
    // The host fetched the session with curl (the autologin URL itself no longer logs a browser in).
    for (const c of r.cookies || []) await chrome.cookies.set({ url: 'https://moodle.runi.ac.il' + c.path,
      name: c.name, value: c.value, path: c.path, secure: true, httpOnly: c.httpOnly, ...(c.domain && { domain: c.domain }) });
    // The SSO page keeps redirecting (auth.runi -> my.runi F5 -> Duo) and can override one update (16.12): go
    // back to Moodle now, and again while the tab is still off Moodle in the next ~10 s.
    if (r.cookies) for (const ms of [0, 2000, 5000, 10000]) setTimeout(() => chrome.tabs.get(d.tabId, (t) => {
      if (!chrome.runtime.lastError && !t.url.startsWith('https://moodle.runi.ac.il/')) chrome.tabs.update(d.tabId, { url: back });
    }), ms);
    else console.log('RUNI autologin failed:', r.error);
    setTimeout(() => delete runiPending[d.tabId], 30000);
    return !!r.cookies;
  });
}, { urls: ['https://auth.runi.ac.il/saml/*'], types: ['main_frame'] });


// "Auto-submit logins" on/off: checkbox in the popup, or right-click the toolbar icon (Brave; Ardia
// shows no extension items there). Off: logins are still filled, never
// submitted, and the icon is grey. Stored as storage.local noSubmit, which content.js reads.
// Per site (noSubmitHosts): content.js asks for 'icon' on load and when either switch changes, and
// that tab's icon is set over the global one.
function setIcon(off, tabId) {
  const n = off ? 'grey' : 'icon';
  chrome.action.setIcon({ tabId, path: { 16: `icons/${n}16.png`, 32: `icons/${n}32.png` } });
  chrome.action.setTitle({ tabId, title: off ? 'AutoLogin (auto-submit off)' : 'AutoLogin' });
}
async function showAuto() {
  const { noSubmit } = await chrome.storage.local.get('noSubmit');
  setIcon(noSubmit);
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create(
    { id: 'auto', title: 'Auto-submit logins', type: 'checkbox', checked: !noSubmit, contexts: ['action'] }));
}
chrome.runtime.onInstalled.addListener(showAuto);
chrome.runtime.onStartup.addListener(showAuto);
chrome.storage.onChanged.addListener((c, area) => area === 'local' && 'noSubmit' in c && showAuto());
chrome.contextMenus.onClicked.addListener((info) => info.menuItemId === 'auto' && chrome.storage.local.set({ noSubmit: !info.checked }));
