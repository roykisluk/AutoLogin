// Password CSVs as Chrome and Safari export them. Chrome: name,url,username,password,note.
// Safari / Passwords: Title,URL,Username,Password,Notes,OTPAuth. Headers matched case-insensitively.
function parseCSV(text) {
  const rows = [[]];
  let f = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c !== '"') f += c;
      else if (text[i + 1] === '"') { f += '"'; i++; }
      else q = false;
    } else if (c === '"') q = true;
    else if (c === ',') { rows.at(-1).push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      rows.at(-1).push(f); f = ''; rows.push([]);
    } else f += c;
  }
  rows.at(-1).push(f);
  return rows.filter((r) => r.some((x) => x)); // blank lines
}

// Imported logins have no form selectors yet. These are valid CSS that matches nothing, so
// content.js fills by type (username + password) and never submits; your first login there
// captures the real fields and offers Save.
const IMPORT_USER = '[data-autologin-import=user]', IMPORT_PASS = '[data-autologin-import=pass]';

// -> {records: {host: record}, skipped, dup}. One record per host: the first row wins.
function importRecords(text) {
  const [head = [], ...rows] = parseCSV(text);
  const [u, n, p] = ['url', 'username', 'password'].map((c) => head.findIndex((h) => h.trim().toLowerCase() === c));
  if (u < 0 || p < 0) throw Error('not a Chrome/Safari passwords CSV (no url / password column)');
  const records = {};
  let skipped = 0, dup = 0;
  for (const r of rows) {
    let host = null;
    try { const url = new URL(r[u]); if (/^https?:$/.test(url.protocol)) host = url.host; } catch {}
    if (!host || !r[p]) { skipped++; continue; } // android:// apps, rows without a password
    if (host in records) { dup++; continue; }
    const fields = { [IMPORT_PASS]: r[p] };
    if (n >= 0 && r[n]) fields[IMPORT_USER] = r[n];
    records[host] = { fields, submit: null, user: IMPORT_USER, pass: IMPORT_PASS };
  }
  return { records, skipped, dup };
}

// {host: record} -> CSV in Chrome's format (Chrome imports it; Safari / Passwords read the same columns).
// Only username + password go out: extra fields (e.g. TAU's ID number) have no column.
function exportCSV(logins) {
  const q = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const lines = ['name,url,username,password,note'];
  for (const host of Object.keys(logins).sort()) {
    const rec = logins[host], keys = Object.keys(rec.fields);
    // Records saved before 2026-11-19 lack user/pass: guess from the selector names.
    const pass = rec.pass in rec.fields ? rec.pass : keys.find((k) => /pass|pw/i.test(k)) || keys.at(-1);
    const user = rec.user in rec.fields ? rec.user : keys.find((k) => k !== pass);
    lines.push([host, `https://${host}/`, rec.fields[user], rec.fields[pass], ''].map(q).join(','));
  }
  return lines.join('\n') + '\n';
}
