// node test_csv.js : CSV import/export round trip (extension/csv.js), dummy data only.
const assert = require('assert'), vm = require('vm'), fs = require('fs');
vm.runInThisContext(fs.readFileSync(__dirname + '/extension/csv.js', 'utf8'));

const chrome = '﻿name,url,username,password,note\r\n' +
  'a,https://a.example.com/login,ann,"p,w""1",\r\n' +
  'a2,https://a.example.com/other,bob,pw2,\r\n' +            // second account, same host -> dup
  'app,android://xyz@com.app/,u,pw,\r\n' +                   // not a website -> skipped
  'n,https://nopw.example.com/,u,,\r\n' +                    // no password -> skipped
  'b,https://b.example.com:8443/,,pw3,"multi\nline note"\r\n';
let r = importRecords(chrome);
assert.deepStrictEqual(Object.keys(r.records), ['a.example.com', 'b.example.com:8443']);
assert.strictEqual(r.skipped, 2); assert.strictEqual(r.dup, 1);
assert.strictEqual(r.records['a.example.com'].fields[IMPORT_PASS], 'p,w"1');
assert.strictEqual(r.records['a.example.com'].fields[IMPORT_USER], 'ann');
assert.ok(!(IMPORT_USER in r.records['b.example.com:8443'].fields));

const safari = 'Title,URL,Username,Password,Notes,OTPAuth\nc,https://c.example.com/,cat,pw4,,\n';
assert.deepStrictEqual(importRecords(safari).records['c.example.com'].fields, { [IMPORT_PASS]: 'pw4', [IMPORT_USER]: 'cat' });
assert.throws(() => importRecords('foo,bar\n1,2\n'));

// Export: imported, new-style and old-style (no user/pass) records; re-import gives the same logins.
const logins = { ...r.records,
  'd.example.com': { fields: { '#u': 'dan', '#pw': 'x"y' }, submit: null, user: '#u', pass: '#pw' },
  'e.example.com': { fields: { '#Ecom_User_ID': 'eve', '#Ecom_Password': 'pw5' }, submit: '#go' } };
const back = importRecords(exportCSV(logins)).records;
const pair = (rec) => [rec.fields[IMPORT_USER], rec.fields[IMPORT_PASS]];
assert.deepStrictEqual(pair(back['a.example.com']), ['ann', 'p,w"1']);
assert.deepStrictEqual(pair(back['d.example.com']), ['dan', 'x"y']);
assert.deepStrictEqual(pair(back['e.example.com']), ['eve', 'pw5']);
assert.strictEqual(Object.keys(back).length, 4);
console.log('csv ok');
