/**
 * Measure the real app shell payload with the same limits used for the
 * integration shell. Writes ../integration/weight.json (overwrites it).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = path.resolve(__dirname, '..');
const dir = path.join(root, 'app');
const jsFiles = ['app.js', 'sw.js'];
const paintFiles = ['index.html', 'styles.css', 'app.js'];

function gzBytes(file) {
  const raw = fs.readFileSync(path.join(dir, file));
  return { raw: raw.length, gzip: zlib.gzipSync(raw, { level: 9 }).length };
}

const js = {};
for (const f of jsFiles) js[f] = gzBytes(f);
const paint = {};
for (const f of paintFiles) paint[f] = gzBytes(f);
const sum = (o) => Object.values(o).reduce((s, v) => ({ raw: s.raw + v.raw, gzip: s.gzip + v.gzip }), { raw: 0, gzip: 0 });
const jsTotal = sum(js);
const paintTotal = sum(paint);
const out = {
  target: 'app/index.html',
  js, paint, jsTotal, paintTotal,
  limits: { jsGzipKB: 120, paintGzipKB: 400 },
  pass: {
    jsUnderLimit: jsTotal.gzip / 1024 <= 120,
    paintUnderLimit: paintTotal.gzip / 1024 <= 400
  }
};
fs.writeFileSync(path.join(__dirname, 'weight.json'), JSON.stringify(out, null, 2));
console.log('App JS gzip total: ' + (jsTotal.gzip / 1024).toFixed(2) + ' KB');
console.log('App first-paint gzip total: ' + (paintTotal.gzip / 1024).toFixed(2) + ' KB');
console.log('PASS: ' + (out.pass.jsUnderLimit && out.pass.paintUnderLimit));
process.exit(out.pass.jsUnderLimit && out.pass.paintUnderLimit ? 0 : 1);
