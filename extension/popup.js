// Toolbar popup: password generator. Opened as a tab (popup.html#tab) it also imports and exports:
// a file picker can close a popup, so that part lives in a tab.
// Talks to the native host directly (extension pages hold nativeMessaging); bg.js, which serves
// web pages, never forwards 'all' or 'import'.
const native = (msg) => new Promise((resolve) => chrome.runtime.sendNativeMessage('com.roykisluk.autologin', msg,
  (res) => resolve(res || { error: chrome.runtime.lastError?.message })));
const $ = (id) => document.getElementById(id);
const say = (text) => { $('status').textContent = text; };
const fresh = () => { $('pw').value = strongPassword(0); };

fresh();
chrome.storage.local.get('noSubmit').then(({ noSubmit }) => { $('auto').checked = !noSubmit; });
$('auto').onchange = () => chrome.storage.local.set({ noSubmit: !$('auto').checked }); // bg.js greys the icon
// Per-site switch: hosts in noSubmitHosts are filled, never submitted (content.js). activeTab gives
// the popup the current tab's URL.
chrome.tabs.query({ active: true, currentWindow: true }).then(async ([t]) => {
  const host = t?.url?.startsWith('https://') && new URL(t.url).host;
  if (!host) return;
  const list = async () => (await chrome.storage.local.get('noSubmitHosts')).noSubmitHosts || [];
  $('siteName').textContent = host;
  $('site').checked = !(await list()).includes(host);
  $('siteRow').style.display = '';
  $('site').onchange = async () => chrome.storage.local.set(
    { noSubmitHosts: $('site').checked ? (await list()).filter((h) => h !== host) : [...await list(), host] });
});
if (location.hash === '#tab') document.body.classList.add('tab');
$('new').onclick = fresh;
$('copy').onclick = () => navigator.clipboard.writeText($('pw').value).then(() => say('Copied.'), (e) => say('Copy failed: ' + e));
$('open').onclick = (e) => { e.preventDefault(); chrome.tabs.create({ url: 'popup.html#tab' }); window.close(); };

$('file').onchange = async () => {
  try {
    const { records, skipped, dup } = importRecords(await $('file').files[0].text());
    const r = await native({ op: 'import', records });
    say(r.error ? 'Error: ' + r.error :
      `Added ${r.added}. Already saved, left as they were: ${r.already}. ` +
      `Skipped ${skipped + r.bad} (no web address or password) and ${dup} extra account(s) for a site already listed.`);
  } catch (e) { say('Error: ' + e.message); }
  $('file').value = '';
};

$('export').onclick = async () => {
  const r = await native({ op: 'all' });
  if (r.error) return say('Error: ' + r.error);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([exportCSV(r.records)], { type: 'text/csv' }));
  a.download = 'AutoLogin Passwords.csv';
  a.click();
  say(`Exported ${Object.keys(r.records).length} logins. The file is not encrypted: delete it once imported.`);
};
