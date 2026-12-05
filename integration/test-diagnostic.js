/**
 * Snapshot tests for the diagnostic engine. Pure Node, zero dependencies.
 * Run: node test-diagnostic.js
 * Writes results.json snapshot for regression comparison.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { analyze } = require('./diagnostic.js');

// 42 fake items: 21 sub-materials x 2 items each, matching real names.
const SUBS = {
  TWK: ['Nasionalisme', 'Integritas', 'Bela Negara', 'Empat Konsensus Kebangsaan', 'Bahasa Indonesia'],
  TIU: ['silogisme', 'penalaran induktif', 'penalaran analitis', 'berhitung', 'deret angka',
    'perbandingan kuantitatif', 'soal cerita', 'serial gambar', 'analogi gambar', 'penalaran matriks'],
  TKP: ['Pelayanan Publik', 'Jejaring Kerja', 'Sosial Budaya', 'Adaptasi TIK', 'Profesionalisme', 'Antiradikalisme']
};
const items = [];
let n = 0;
for (const sec of ['TWK', 'TIU', 'TKP']) {
  for (const sub of SUBS[sec]) {
    for (let j = 0; j < 2; j++) {
      items.push({ id: 'diag-' + (n++), section: sec, sub_material: sub, key: 0 });
    }
  }
}
assert.strictEqual(items.length, 42);

// Case 1: all correct on first 40 (answer = key).
const perfect = items.slice(0, 40).map((it) => it.key);
const r1 = analyze(items.slice(0, 40), perfect);
assert.strictEqual(r1.predicted.total, 310, 'perfect diagnostic: total = 60+70+180 = 310');
// All readiness 100 => predicted 30+35+45 raw => 60+70+180 scale = 310.
assert.strictEqual(r1.predicted.TWK, 60);
assert.strictEqual(r1.predicted.TIU, 70);
assert.strictEqual(r1.predicted.TKP, 180);
assert.strictEqual(r1.pointsTo311, 1, 'gap to 311 is 1 point even with perfect readiness');
assert.strictEqual(r1.perSubMaterial.length, 20, 'first 40 items cover 20 sub-materials');

// Case 2: all blank.
const blank = analyze(items.slice(0, 40), new Array(40).fill(null));
assert.strictEqual(blank.predicted.total, 0);
assert.strictEqual(blank.pointsTo311, 311);
assert.strictEqual(blank.studyPlan[0].readiness, 0);

// Case 3: half correct, deterministic pattern (alternate key / wrong).
const half = items.slice(0, 40).map((it, i) => (i % 2 === 0 ? it.key : (it.key + 1) % 4));
const r3 = analyze(items.slice(0, 40), half);
// Every sub-material has exactly 1 correct of 2 => readiness 50 everywhere.
for (const r of r3.perSubMaterial) {
  assert.strictEqual(r.readiness, 50);
}
// raw = 15/18 (rounded from 17.5 => 18? Math.round(17.5)=18) TIU: 10 subs * 50% => readiness 50 => raw 17.5 => 18? no: TIU max raw 35 => 17.5 => 18.
assert.strictEqual(r3.predicted.TWK, 30, 'TWK raw 15 => scale 30');
assert.strictEqual(r3.predicted.TIU, 36, 'TIU raw 18 (round of 17.5) => scale 36');
assert.strictEqual(r3.predicted.TKP, 92, 'TKP raw 23 (round of 22.5) => scale 92');

// Case 4: determinism - run twice, deep equal.
const r4a = analyze(items.slice(0, 40), half);
const r4b = analyze(items.slice(0, 40), half);
assert.deepStrictEqual(r4a, r4b);

// Case 5: study plan sorted weakest-first with stable tie-break.
const plan = r3.studyPlan;
for (let i = 1; i < plan.length; i++) {
  assert.ok(plan[i].readiness >= plan[i - 1].readiness);
}
assert.strictEqual(plan[0].rank, 1);

// Case 6: mismatched lengths throw.
assert.throws(() => analyze(items.slice(0, 39), half));

// Snapshot.
const snapshot = { r1, r3: { predicted: r3.predicted, pointsTo311: r3.pointsTo311, firstPlanEntry: r3.studyPlan[0] } };
fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(snapshot, null, 2));

console.log('ALL DIAGNOSTIC TESTS PASSED');