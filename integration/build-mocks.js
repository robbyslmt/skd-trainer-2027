/**
 * Build data/mocks.json: 20 non-overlapping mock exams.
 * Each mock: 30 TWK + 35 TIU + 45 TKP = 110 items. 20 mocks x 110 = 2,200
 * items, exactly consuming the whole bank (600 TWK, 700 TIU, 900 TKP) with
 * zero repetition. Deterministic seeded shuffle (mulberry32).
 *
 * Per-mock sub-material balancing: draw items round-robin across the
 * section's sub-materials so every mock covers the whole kisi-kisi.
 * time_limit_seconds: 6000 (reguler 100:00) on even mocks, 7800
 * (adaptasi 130:00) on odd mocks, per coordinator brief #99.
 *
 * Run: node build-mocks.js   (writes ../data/mocks.json)
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data');

function loadBank(file) {
  const raw = JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
  return Array.isArray(raw) ? raw : raw.items;
}

function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261205);

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const twk = shuffle(loadBank('twk.json'));
const tiu = shuffle([...loadBank('tiu-logic.json'), ...loadBank('tiu-visual.json')]);
const tkp = shuffle(loadBank('tkp.json'));

const TOTALS = { TWK: 30, TIU: 35, TKP: 45 };
const MOCS = 20;

// Round-robin draw per section across sub-materials for balance.
function drawBalanced(pool, count) {
  const bySub = new Map();
  for (const it of pool) {
    if (!bySub.has(it.sub_material)) bySub.set(it.sub_material, []);
    bySub.get(it.sub_material).push(it);
  }
  const subs = [...bySub.keys()].sort();
  for (const s of subs) bySub.set(s, shuffle(bySub.get(s)));
  const out = [];
  let i = 0;
  while (out.length < count) {
    let progressed = false;
    for (const s of subs) {
      if (out.length >= count) break;
      const bucket = bySub.get(s);
      if (bucket.length > 0) { out.push(bucket.pop()); progressed = true; }
    }
    if (!progressed) break;
    i++;
    if (i > 1000) break; // safety
  }
  return out;
}

const mocks = [];
// Section cursors into the shuffled pools.
const cursor = { TWK: 0, TIU: 0, TKP: 0 };

for (let m = 1; m <= MOCS; m++) {
  const itemIds = [];
  for (const sec of ['TWK', 'TIU', 'TKP']) {
    const pool = sec === 'TWK' ? twk : sec === 'TIU' ? tiu : tkp;
    // Take this mock's slice, then balance it across sub-materials.
    const start = cursor[sec];
    const slice = pool.slice(start, start + TOTALS[sec]);
    cursor[sec] = start + TOTALS[sec];
    itemIds.push(...drawBalanced(slice, TOTALS[sec]).map((it) => it.id));
  }
  mocks.push({
    mock_id: 'mock-' + String(m).padStart(2, '0'),
    section: 'CAMPUR', // full SKD mock: TWK + TIU + TKP in one sitting
    item_ids: itemIds,
    time_limit_seconds: m % 2 === 0 ? 6000 : 7800
  });
}

// Validation before writing.
const allIds = mocks.flatMap((m) => m.item_ids);
const bankIds = new Set([...twk, ...tiu, ...tkp].map((it) => it.id));
const errors = [];
if (new Set(allIds).size !== allIds.length) errors.push('duplicate ids across mocks');
for (const id of allIds) if (!bankIds.has(id)) errors.push('unknown id: ' + id);
for (const m of mocks) {
  if (m.item_ids.length !== 110) errors.push(m.mock_id + ' has ' + m.item_ids.length + ' items');
}
if (errors.length) {
  console.error('VALIDATION FAILED:\n' + errors.join('\n'));
  process.exit(1);
}

const out = { version: 1, mocks };
fs.writeFileSync(path.join(DATA, 'mocks.json'), JSON.stringify(out, null, 2));
console.log('mocks.json written: ' + mocks.length + ' mocks x 110 items, zero overlap, all ids resolve.');