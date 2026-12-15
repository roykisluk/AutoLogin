# AutoLogin

Brave extension that works like a tiny password manager on every https site: when you log in
by hand it offers to save what you typed; next time it fills and submits by itself. Logins are
stored in one age-encrypted file in Google Drive, shared by the Mac and the Ubuntu box; its key is
only in the Mac's login Keychain and Ubuntu's GNOME login keyring (Roy keeps a copy in the Apple
Passwords app).

```
extension/content.js  runs on every https page with a password field: autofill, capture, save bar
extension/bg.js       relays to the native host; host name always from the sender URL
extension/popup.*     toolbar popup: password generator; as a tab (popup.html#tab) also CSV import/export,
                      talking to host.py directly (ops 'all' / 'import', never reachable through bg.js)
extension/pwgen.js    strongPassword(), shared by content.js and the popup
extension/csv.js      Chrome/Safari CSV parse + import records + export (test: `node test_csv.js`)
host.py               native messaging host (macOS + Linux): get/set records in the encrypted Drive file;
                      op 'moodle' (Mac only) runs MoodleScraper/materials/moodle_autologin.py --print (RUNI, no Duo)
extension/runi.html   "Logging in…" page shown while that runs
~/Library/CloudStorage/GoogleDrive-roykisluk@mail.tau.ac.il/My Drive/AutoLogin/logins.json.age
                      {host: record}, age-encrypted. Same path on Ubuntu (rclone-gdrive mount).
install.sh            writes the host registration (run once per machine, and after moving the folder)
~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.roykisluk.autologin.json
                      registers host.py for extension ID nifjbhcjkndmghlhinopidbnbjoehbjm.
                      Brave reads it from CHROME's folder, not BraveSoftware/… (see lesson log).
                      Ubuntu: ~/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts/, extension
                      ID gbadnpnjfejcofemnenimdgbclcbdofj (from /home/roy/AutoLogin/extension).
                      Ubuntu log: ~/.local/state/log/autologin.log
```

## Rules
- No secret ever goes in this folder or through chat.
- Storage: `logins.json.age` = `{host: {"fields": {css selector: value}, "submit": css selector|null}}`.
  The age X25519 key is the Keychain generic password service `autologin`, account `age-key`
  (Ubuntu: GNOME login keyring, `secret-tool` attributes `service autologin account age-key`);
  host.py hands it to age via a pipe (`-i /dev/fd/N`), never argv or disk. `host == 'age-key'`
  is refused so a page can't fetch the key through the migration path.
- Key backup / new Mac: copy out with
  `security find-generic-password -s autologin -a age-key -w | pbcopy` (real Terminal, then
  `pbcopy </dev/null`); restore with
  `security add-generic-password -s autologin -a age-key -T /usr/bin/security -w` (prompts; paste).
  Mac → Ubuntu: pipe it, never paste it: `security find-generic-password -s autologin -a age-key -w
  | ssh -T ubuntu secret-tool store --label=AutoLogin service autologin account age-key`, run from a
  script file or by Claude. **Never hand Roy a long one-liner that pipes the key**: a wrapped paste
  sends the key to a shell as a command, which echoes it (2026-11-15).
  Without the key the iCloud file is unreadable — never regenerate it while the file exists.
- `AUTOLOGIN_STORE` env var overrides the file path, for tests only.
- Extension is loaded unpacked (brave://extensions → Developer mode → Load unpacked →
  `extension/`). Its ID comes from the folder path: **moving the folder changes the ID**
  and breaks `allowed_origins` in the host JSON — rerun `install.sh`. Unpacked ID = sha256(abs path)[:32] mapped 0-f → a-p.
- "Never" list (sites never to offer saving for) is in the extension's `chrome.storage.local`.

## How it decides
- Login fields = visible text/email/tel/number/password inputs in the password field's
  `<form>`, or the whole page if there is no form (TAU). Selector = `#id`, else `tag[name=…]`;
  fields with neither are skipped.
- Capture on a trusted click on a button or Enter in an input; the pending login sits in
  `chrome.storage.session` (memory only) for ≤5 min and the bar shows on the next page in that
  tab (or the same page after 3 s). No offer if it equals what is already saved.
- Autofill: always fills; auto-submits at most once per site per minute (`chrome.storage.local`),
  so a wrong saved password can't loop and lock an account (inside the minute: fill only); skipped while a 2FA (`autocomplete=one-time-code`) field is visible; only when
  every saved field is on the page. Its own click is untrusted, so it never re-captures itself.
- Auto-submit switch: "Auto-submit logins" checkbox at the top of the popup (left click), or in
  Brave also right-click the toolbar icon. Off = `noSubmit` in `chrome.storage.local`: logins are filled,
  never submitted, icon grey (`icons/grey*.png`). Per machine, not synced.
  Per site: second popup checkbox "Auto-submit on <host>" (shown on https tabs; `activeTab` gives
  the URL) → `noSubmitHosts` list in `chrome.storage.local`: that host is filled, never submitted.
  Exact host, so `login.x.com` and `x.com` are separate. Per browser, not synced. The icon is grey on
  those tabs too: content.js sends `icon` on load and on any change to either switch, bg.js sets that
  tab's icon + title.

- Strong password: focusing an empty new-password field (`autocomplete=new-password`, else the
  last two of 2+ password fields in the form) shows "Use a strong password?". Use fills new +
  confirm with `xxxxxx-xxxxxx-xxxxxx` (crypto.getRandomValues, no look-alikes, ~105 bits, respects
  maxlength ≥ 8) and copies it to the clipboard (for Roy to paste into Apple Passwords by hand).
  On submit that record is **saved at once** (bg.js, ignores the Never list); if the host errors
  it falls back to the normal Save bar.
- Records also carry `user` / `pass` (selectors of the username and password fields). When a
  record's selectors aren't all on the page (e.g. saved from the sign-up form, now on the login
  form), it fills username + password by type and **never submits**; logging in from there captures
  the login form and offers to save it. Never on a sign-up page. Older records lack `pass`: unchanged.

- Import (Chrome `name,url,username,password,note` / Safari `Title,URL,Username,Password,…` CSV):
  only hosts not saved yet; first row per host wins. Imported records use placeholder selectors
  `[data-autologin-import=user|pass]` (valid CSS, match nothing) → fill by type, no submit, and the
  first manual login offers Save with the real selectors. Export writes Chrome's CSV format.

## Known limits
- Two-step logins (username page, then password page): only the password page is saved/filled.
- Fields with no id and no name can't be saved.
- Whole-file rewrite with no lock: two saves in the same instant could lose one.
- Drive must be mounted: if the AutoLogin folder is missing, host.py errors instead of starting an
  empty file (which a save would then put over the real one).
- Two machines, still no lock: saves on both within Drive's sync delay → the later write wins.
- Ubuntu's keyring is locked after a reboot until `ugui` unlocks it; until then every call errors.
- RUNI Moodle autologin is Mac-only (token in the Mac Keychain, cookies from Mac Brave); on Ubuntu
  the normal RUNI login runs.
- Generated passwords sit in clipboard history (Vorssaint) after the copy — Roy asked for the copy.
- Manual logins on sites saved before 2026-11-19 offer Save once more (records now carry user/pass).
- Store keeps one login per host: importing two accounts for one site keeps the first.
- Export holds only username + password (extra fields like TAU's ID number are dropped); the CSV
  is plaintext in Downloads until deleted. Records without `user`/`pass` are guessed by selector name.
- iCloud Passwords can't be read or written by a script (`security` only sees the login
  keychain; the iCloud keychain needs an Apple-entitled signed app).

## Lesson log
- 2026-10-21 — Started as a Safari userscript relying on Safari Passwords autofill; Roy
  switched to Brave. Dropped "password manager fills, script clicks": TAU's form has 3 fields
  (user, ID number, password) that no password manager fills, the inputs sit outside the hidden
  `IDPLogin` form and the page posts via jQuery.ajax, and Chromium withholds autofilled
  passwords from page JS until a real user gesture. → Fill from Keychain instead.
- 2026-10-21 — Widened from a hardcoded TAU entry to every site with save-on-login (Roy's pick
  over "known sites only"). TAU's Terminal-command items were never created, so no migration.
- 2026-10-21 — Tests: host.py set/get round trip with a dummy site (password with quotes, `;`,
  `$()`), bad host rejected, dummy deleted. On the live TAU page (network stubbed, chrome.* shimmed,
  devtools trusted typing/clicks): capture recorded exactly #Ecom_User_ID/#Ecom_User_Pid/
  #Ecom_Password + #loginButton; autofill put saved values into TAU's jQuery.ajax body, showed the
  bar, set the cooldown, and did not re-capture its own click. **Not tested:** bg.js and the
  loaded extension end-to-end, and whether Brave's ID matches the computed one.
- 2026-10-21 — Claude Code's auto-mode classifier blocks writing the nativeMessaging manifest
  and host as "Unauthorized Persistence"; it went through after Roy explicitly approved.
- 2026-10-21 — Moved storage from one Keychain item per site to one age-encrypted file in iCloud
  Drive (Roy wanted an iCloud backup; the Keychain can't sync to iCloud from a script). Key made
  with `age-keygen | … | security -i add-generic-password -X <hex>` so it never hit the screen or
  argv; no `-U`, so it can't overwrite an existing key. `age -e -i <identity>` encrypts to the
  identity's own recipient, so only the one secret is needed. Tests: scratch-path round trip,
  file starts with `age-encryption.org` and has no plaintext, migration from a per-site Keychain
  item (old item deleted, other entries kept), `age-key` refused as a host; one round trip at the
  real iCloud path (test file deleted). The classifier blocked `security dump-keychain` as
  credential exploration — check single items by name instead.
- 2026-10-21 — Saves never reached iCloud in Brave. Symptom: no helper log at all, even via a
  logging launcher outside ~/Downloads; extension console (after adding a log line) said
  "Specified native messaging host not found." Registration in
  `~/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts/` was valid and
  identical in shape to the Claude extension's. Root cause: this Brave build reads user-level hosts
  from `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/`; a copy there made the
  helper launch at once. Fix: `install.sh` writes only there. Also moved the project from
  ~/Downloads/Roybox/Tools to ~/AutoLogin (Roy's call) — the ID changed with the path.
  Debug tools kept: content.js console-logs helper errors; host.py logs every call (op + host +
  outcome, never values) to ~/Library/Logs/autologin.log. Claude in Chrome must be switched to
  Brave (`switch_browser`) to test there; it cannot open brave:// pages.
- 2026-10-21 — Autofilled TAU but didn't submit. Root cause: Roy logged in with Enter, so the saved
  record had `submit: null`, and TAU's inputs have no `<form>` to `requestSubmit()`. Fix: capture via
  Enter records the default button (first visible submit-like button in the form/page); fill falls
  back saved button → default button → form.requestSubmit() → synthetic Enter on the password field.
  Tested on live TAU (stubbed): null-submit record pressed #loginButton; Enter capture saved
  #loginButton. Note: chrome-devtools MCP `sourcePath` only reads files under the Roybox workspace —
  copy content.js there temporarily to inject it.
- 2026-10-21 — "Doesn't work at all" right after the submit fix. Log showed every `get` returning
  `found`; root cause was the 10-min cooldown from the 09:08 autofill, which skipped *filling* too.
  Fix: cooldown now gates only the submit, and is 1 min (a wrong-password loop resubmits within
  seconds, so a minute stops it). Tested on live TAU (stubbed): 30 s after a submit → filled, nothing
  sent; 61 s → filled + submitted + cooldown renewed. Lesson: check the log before suspecting code —
  `found` + no fill = content-side gate.
- 2026-11-12 — RUNI Moodle without Duo. RUNI Moodle shows no login page of its own: with no session
  it 303s straight to `auth.runi.ac.il/saml/idp/...?RelayState=<moodle url>`, then F5/Duo, so a
  content script can't catch it. bg.js now watches that request (`webRequest`, observe only), switches
  the tab to runi.html before Duo loads, and host.py's `moodle` op returns a one-time autologin URL
  from the Moodle app token (see MoodleScraper `moodle_autologin.py`; one key per ~6 min). On failure
  the original SSO URL loads and RUNI is skipped for 1 min, so it can't loop. Switching away early also
  stops this extension's own my.runi.ac.il autofill from sending a Duo push. Tested: host op with a real
  native message (URL returned in ~1 s, non-RUNI url refused). **Not tested:** the loaded extension
  end to end (needs reload in brave://extensions, then open Moodle with an expired session).
- 2026-11-12 — First live try failed. (1) `autologinkeygenerationlockout`: the host test 2 min earlier
  had used the key → test the host only when Roy isn't about to log in. (2) Fallback reloaded the
  original SAML URL → F5 "לצערנו משהו השתבש" (errorcode 19, a reused SSO request). Fix: fall back to the
  Moodle page (RelayState), which starts a fresh SSO. (3) A second try had the saved token refused
  inside the host (renewal then failed reading Brave's cookie DB); token works from Terminal and
  `env -i`, cause unknown. Error now logged in full (`saved token refused (<errorcode>)`).
- 2026-11-12 16:31 — **Works end to end**: Brave opened moodle.runi.ac.il/2027/my/ with no session →
  host `found` → dashboard, no Duo. Lessons from the failed tries before it:
  (1) RUNI sets `tool_mobile_autologinmintimebetweenreq = 3600`: **one key per hour** (read with
  `tool_mobile_get_config`). Failed tries don't reset it. Don't test the host by hand before Roy logs in.
  (2) The F5 "לצערנו משהו השתבש" page also appeared with the extension leaving the tab alone, so it is
  RUNI's gateway (after many aborted logins), not this code. Now bg.js never touches the tab on failure.
  (3) Bare moodle.runi.ac.il → /2026 (last year's site), which needs its own token (Keychain
  `runi-moodle-autologin-2026`, made from a live Brave /2026 session; not made yet). /2027 still uses
  the old unsuffixed item.
  (4) Reloading an unpacked extension without brave://extensions: quit + reopen Brave (tabs came back).
- 2026-11-12 — Bare/typo RUNI Moodle addresses → this year's site (Roy's call), via a static
  declarativeNetRequest rule file `extension/runi_rules.json` (root of moodle.runi.ac.il, www., or
  the swapped runi.moodle.ac.il, any scheme/query → /2027/my/; other paths on www./swapped hosts →
  same path on moodle.runi.ac.il; /2026/... and /2027/... untouched). Year hard-coded: change it when
  RUNI opens /2028. Tested live: all 4 variants landed on /2027.
  **Trap:** a webRequest listener for the new hosts never fired after a Brave restart. Brave re-read
  the manifest (permissions "active") but did not *grant* the added host permissions; only the
  Reload button in brave://extensions grants them (Secure Preferences → granted_permissions shows it).
  The page's buttons aren't reachable by AppleScript/AX or Claude in Chrome: Roy has to click it.
  **Open:** right after a Brave restart, one SSO redirect went by with no `moodle` call and the RUNI
  password was autofilled (Duo push), likely the service worker still asleep. Not reproduced.
- 2026-11-15 — Ported to Ubuntu; storage moved iCloud → Google Drive (Ubuntu has no iCloud; Drive
  is mounted at the same path on both). host.py: `LINUX` switch for age path, `secret-tool` key
  lookup, log path; `moodle` refused on Linux; iCloud eviction code removed; load() fails when the
  folder is missing (Drive down) instead of returning {}. install.sh: Linux branch. **Dropped the
  planned manifest `key` (shared ID):** the per-path ID works on each machine, and pinning would have
  changed the Mac's ID (losing its Never list and host-permission grant). Tests on both: scratch
  round trip (quotes, `;`, `$()`), ciphertext only, missing folder → error, real file `get` found,
  same sha256 on both after sync; Ubuntu `moodle` → clean error.
  **Key leak + rotation:** the Ubuntu key copy was a long `security … | ssh ubuntu '…'` one-liner given
  to Roy; his terminal wrapped it, ssh got the key on stdin as a shell command, and zsh echoed it into
  the chat. Rotated at once (scratch script): new key from age-keygen, file re-encrypted, Keychain item
  swapped via `security -i … -X <hex>`, sent to Ubuntu over ssh stdin, verified by sha256 on both
  sides; old iCloud copy deleted. **Old-key ciphertext may survive** in Drive's version history and
  iCloud's Recently Deleted (30 days). Fix: pipe keys from a script or let Claude run it.
- 2026-11-15 — Tried loading the extension into Ubuntu's Brave without the GUI (Wayland, so no
  xdotool): quit Brave, relaunched with `--remote-debugging-pipe --enable-unsafe-extension-debugging`,
  CDP `Extensions.loadUnpacked` → returned the right ID and Preferences showed it (location 4), but
  **the next normal launch dropped it** (no MAC in Secure Preferences; CDP-loaded = session only).
  Dead end: Load unpacked must be clicked by Roy (Developer mode was set on via Preferences while
  Brave was closed, which did stick).
- 2026-11-15 — Tried loading the extension into Ubuntu's Brave without the GUI (Wayland, so no
  xdotool): quit Brave, relaunched with `--remote-debugging-pipe --enable-unsafe-extension-debugging`,
  CDP `Extensions.loadUnpacked` → returned the right ID and Preferences showed it (location 4), but
  **the next normal launch dropped it** (no MAC in Secure Preferences; CDP-loaded = session only).
  Dead end: Load unpacked must be clicked by Roy (Developer mode was set on via Preferences while
  Brave was closed, which did stick).
- 2026-11-16 — **Ubuntu works end to end**: Roy clicked Load unpacked (ID gbadnpnjfejcofemnenimdgbclcbdofj
  as computed); a test login page opened in Brave there logged `get the-internet.herokuapp.com: none`,
  so Brave finds the host in BraveSoftware/…/NativeMessagingHosts and host.py reads the Drive file.
  A real save from Ubuntu is not yet tested (scratch-file save was).
- 2026-11-19 — Strong-password generator + clipboard copy (Roy wanted generation and saving to
  Apple Passwords). **Apple Passwords: no direct route** — Apple's native host
  (`/Library/Google/Chrome/NativeMessagingHosts/com.apple.passwordmanager.json`) only allows Apple's
  own extension IDs (pejdijmo…, mfbcdcnp…), and a script can't write the iCloud keychain; Roy chose
  the clipboard copy and pastes by hand. Problem found while designing: the sign-up form's record
  never matches the login form (autofill needs every saved selector), and Roy doesn't know the
  generated password → locked out. Fix: records store `user`/`pass`, fill-by-type fallback (no
  submit), and generated captures save at once so ✕ / Never / the 5-min pending can't lose them.
  Values set through the native `value` setter so React forms accept them. Tests (headless Chrome via
  Playwright `channel='chrome'` — the chrome-devtools MCP profile was held by another session; test
  copy with an open shadow root): React sign-up page accepted the value (submit enabled), confirm
  filled, clipboard = password, capture flagged generated with user `#su-email` / pass `#su-pw`;
  a different login form got filled and not submitted, then Enter re-captured its own selectors;
  sign-up page with a saved record left empty; old-format record still fills + submits. bg.js with a
  chrome.* stub: generated save goes straight to the host even on a Never site, host error → pending
  kept, normal capture on a Never site still ignored. **Not tested:** the loaded extension in Brave,
  and clipboard write from a real content script.
- 2026-12-03 — Toolbar popup with a password generator, plus CSV import/export for Chrome/Safari.
  Popup calls `sendNativeMessage` itself, so web pages still can't reach the new `all` op (bg.js
  forwards only its fixed ops). Import/export sit in a tab, since a file picker can close a popup.
  Import is one load + one save (not N `set`s: each rewrites the Drive file, no lock). host.py runs
  on /usr/bin/python3 3.9 on the Mac: no same-quote nested f-strings. Tests: `node test_csv.js`
  (quotes, commas, multi-line notes, BOM, android:// rows, dup hosts, export→import round trip);
  host ops on a scratch `AUTOLOGIN_STORE` (import adds new, leaves a saved host untouched, refuses
  `age-key`/bad hosts; `all` returns both). **Never run `all` on the real store from a shell** (it
  prints every password). **Not tested:** the popup in Brave, and whether Safari/Passwords accepts
  Chrome's CSV header.
- 2026-12-15 — Right-click toolbar menu to turn auto-submit off (grey icon). Right-click, not left:
  left click opens the popup, and with a popup set `action.onClicked` never fires. Needs the new
  `contextMenus` permission → Reload in brave://extensions on each machine. Tested: bg.js toggle with
  a chrome.* stub (menu checked state, icon, title flip both ways). **Not tested:** in Brave.
- 2026-12-15 — Roy uses **Ardia** (same extension ID, loaded unpacked there too). Ardia's toolbar
  right-click shows no extension `action` menu items (item exists: `contextMenus.update('auto')` ok),
  and its toolbar ignores `action.setIcon` and `setBadgeText` (screenshots before/after: still blue);
  `setTitle` did apply. Fix: checkbox in the popup; bg.js follows `storage.onChanged`. Tested in Ardia:
  popup checkbox → `noSubmit: true`, title flipped. Grey icon works only in Brave (untested there).
- 2026-12-15 — Per-site no-submit list (Roy: "blacklist"), popup checkbox for the current tab.
  New `activeTab` permission (no install warning). Tested: popup.js with a chrome.* stub (host shown,
  add/remove from the list); extension reloaded in Ardia via `ardia call extensions.reload -p id=…`.
  **Not tested:** clicking the icon on a real login page (activeTab grant in Ardia).
- 2026-12-15 — Grey icon on listed sites (per-tab `setIcon`/`setTitle`, driven by content.js, since
  bg.js can't see tab URLs without the `tabs` permission). Tested in Ardia: example.com open, adding
  it to `noSubmitHosts` turned only that tab's title "off" (1 of 5 tabs), global stayed on, removing
  it turned it back. `tabs.query` without `tabs` gives no titles/URLs: compare `getTitle` per tab id.

### 2026-12-15 - RUNI Moodle: the autologin URL stopped logging the browser in
- Symptom: key obtained ("moodle -: found"), tab still ends on my.runi.ac.il/F5Networks-SSO-Req → Duo (since ~6.12). curl following the same URL gets a Moodle session. Fix: host 'moodle' op runs `moodle_autologin.py --cookies`; bg.js sets those cookies (`cookies` permission) and reloads the Moodle page. Needs Reload of the unpacked extension in Brave and Ardia. Cause of the browser failure unknown (Reblaze proxy in front of Moodle since then).
