// Shared by content.js (sign-up offer) and popup.js (generator).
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
