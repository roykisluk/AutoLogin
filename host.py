#!/usr/bin/python3
"""Native messaging host: keeps all login records in one age-encrypted file in Google Drive.
Runs on macOS and Linux (same Drive path on both: Drive for desktop / rclone mount).

Messages: {"op": "get", "host": h} -> {"record": {...}} or {}
          {"op": "set", "host": h, "record": {...}} -> {"ok": true}
          {"op": "moodle", "url": u} -> {"cookies": [...]}     : RUNI Moodle session from the app token, no Duo
          {"op": "all"} -> {"records": {host: record}}        : export (popup only; bg.js never forwards it)
          {"op": "import", "records": {host: record}} -> {"added", "already", "bad"} : adds only unsaved hosts
A record is {"fields": {css selector: value}, "submit": css selector or null}.
The file holds {host: record}. Its age key lives only in the login Keychain (Mac) or the
GNOME login keyring (Linux), service "autologin", account "age-key", and reaches age through a
pipe, never argv or disk. 'moodle' is Mac-only.
"""
import json, os, struct, subprocess, sys, time
from pathlib import Path

SERVICE = 'autologin'
LINUX = sys.platform == 'linux'
STORE = Path(os.environ.get('AUTOLOGIN_STORE',  # override is for tests only
             Path.home() / 'Library/CloudStorage/GoogleDrive-roykisluk@mail.tau.ac.il/My Drive/AutoLogin/logins.json.age'))
AGE = '/usr/bin/age' if LINUX else '/opt/homebrew/bin/age'  # Brave starts us with a bare PATH
LOG = Path.home() / ('.local/state/log/autologin.log' if LINUX else 'Library/Logs/autologin.log')
MOODLE = Path.home() / 'Downloads/Roybox/Tools/MoodleScraper/materials'
RUNI = 'https://moodle.runi.ac.il/'


def moodle(url):
    """RUNI Moodle session cookies (moodle_autologin.py --cookies: app token -> autologin key -> curl).
    Opening the autologin URL in the browser stopped giving a session in 12.2026; curl still gets one."""
    if LINUX:
        return {'error': 'moodle op is Mac-only'}
    if not url.startswith(RUNI) or len(url.split('/')) < 5:
        return {'error': 'not a RUNI Moodle url'}
    site = 'moodle.runi.ac.il/' + url.split('/')[3]  # e.g. moodle.runi.ac.il/2027
    p = subprocess.run(['/opt/homebrew/bin/uv', 'run', '-q', '--with-requirements', '../requirements.txt',
                        'python3', 'moodle_autologin.py', site, url, '--cookies'],
                       cwd=MOODLE, capture_output=True, text=True, timeout=40)
    out = p.stdout.strip()
    return {'cookies': json.loads(out)} if p.returncode == 0 and out.startswith('[') else {'error': ' | '.join(l.strip() for l in (p.stderr or out).splitlines() if l.strip())[:500]}


def keychain(account):
    cmd = (['/usr/bin/secret-tool', 'lookup', 'service', SERVICE, 'account', account] if LINUX else
           ['/usr/bin/security', 'find-generic-password', '-s', SERVICE, '-a', account, '-w'])
    r = subprocess.run(cmd, capture_output=True, text=True)
    return r.stdout.rstrip('\n') if r.returncode == 0 else None


def age(args, data):
    key = keychain('age-key')
    if not key:
        raise RuntimeError('no age key in keychain/keyring (autologin / age-key)')
    rfd, wfd = os.pipe()
    os.write(wfd, (key + '\n').encode())
    os.close(wfd)
    try:
        p = subprocess.run([AGE, '-i', f'/dev/fd/{rfd}', *args], input=data, capture_output=True, pass_fds=(rfd,))
    finally:
        os.close(rfd)
    if p.returncode:
        raise RuntimeError(p.stderr.decode().strip())
    return p.stdout


def load():
    # Missing folder = Drive not mounted: fail, so a save can't replace the real file with one site.
    if not STORE.parent.is_dir():
        raise RuntimeError('store folder missing (Drive not mounted?): ' + str(STORE.parent))
    return json.loads(age(['-d', str(STORE)], b'')) if STORE.exists() else {}


def save(logins):
    # ponytail: whole-file rewrite, no lock; two saves in the same instant could lose one.
    tmp = STORE.with_name('.' + STORE.name + '.tmp')
    tmp.write_bytes(age(['-e'], json.dumps(logins).encode()))
    os.replace(tmp, STORE)


def get(host):
    logins = load()
    if host not in logins:
        old = keychain(host)  # one-time migration from the per-site Keychain items of the first version
        if old and not LINUX:
            logins[host] = json.loads(old)
            save(logins)
            subprocess.run(['/usr/bin/security', 'delete-generic-password', '-s', SERVICE, '-a', host],
                           capture_output=True)
    return logins.get(host)


def ok_host(h):
    return isinstance(h, str) and h.replace('.', '').replace('-', '').replace(':', '').isalnum() and h != 'age-key'


def import_(records):
    logins = load()
    new = [h for h in records if ok_host(h) and h not in logins]
    for h in new:
        logins[h] = records[h]
    if new:
        save(logins)
    already = sum(h in logins for h in records) - len(new)
    return {'added': len(new), 'already': already, 'bad': len(records) - len(new) - already}


def main():
    n = struct.unpack('=I', sys.stdin.buffer.read(4))[0]
    msg = json.loads(sys.stdin.buffer.read(n))
    host = msg.get('host', '-')
    try:
        if msg['op'] == 'moodle':
            out = moodle(msg['url'])
        elif msg['op'] == 'all':  # ponytail: one reply is capped at 1 MB by the browser (thousands of logins)
            out = {'records': load()}
        elif msg['op'] == 'import':
            out = import_(msg['records'])
        elif not ok_host(host):
            out = {'error': 'bad host'}
        elif msg['op'] == 'get':
            rec = get(host)
            out = {'record': rec} if rec else {}
        elif msg['op'] == 'set':
            logins = load()
            logins[host] = msg['record']
            save(logins)
            out = {'ok': True}
        else:
            out = {'error': 'bad op'}
    except Exception as e:  # anything uncaught would leave Brave with no reply and no clue
        out = {'error': f'{type(e).__name__}: {e}'}
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with open(LOG, 'a') as f:  # op + host + outcome only, never record contents
        f.write(f"{time.strftime('%F %T')} {msg.get('op')} {host}: {out.get('error') or ('added %d' % out['added'] if 'added' in out else 'found' if out else 'none')}\n")
    data = json.dumps(out).encode()
    sys.stdout.buffer.write(struct.pack('=I', len(data)) + data)
    sys.stdout.buffer.flush()


if __name__ == '__main__':
    main()
