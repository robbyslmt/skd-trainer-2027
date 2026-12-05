/**
 * SKD Trainer - lazy-loading item bank loader.
 * Sections load on demand: app shell stays tiny, each section's bank
 * (data/twk.json, tiu-logic.json + tiu-visual.json, tkp.json) is fetched
 * only when the user opens that section, then cached in memory and in
 * localStorage-independent service worker cache for offline replay.
 */
(function (global) {
  'use strict';

  const BANK_SOURCES = {
    TWK: ['../data/twk.json'],
    TIU: ['../data/tiu-logic.json', '../data/tiu-visual.json'],
    TKP: ['../data/tkp.json']
  };

  const MEM = Object.create(null); // section -> items[] (session cache)

  function unwrap(parsed) {
    // BankFile is either a bare array or {version, items}.
    return Array.isArray(parsed) ? parsed : parsed.items;
  }

  async function fetchJson(path) {
    const res = await fetch(path, { cache: 'force-cache' });
    if (!res.ok) throw new Error('Gagal memuat ' + path + ' (HTTP ' + res.status + ')');
    return res.json();
  }

  /** Load one section's items. Resolves from memory cache if already loaded. */
  async function loadSection(section) {
    if (MEM[section]) return MEM[section];
    const sources = BANK_SOURCES[section];
    if (!sources) throw new Error('Section tidak dikenal: ' + section);
    const banks = await Promise.all(sources.map(fetchJson));
    const items = [];
    for (const bank of banks) items.push(...unwrap(bank));
    MEM[section] = items;
    return items;
  }

  /** Load every section (used by diagnostics and the full CAT). */
  async function loadAll() {
    return Promise.all(Object.keys(BANK_SOURCES).map(loadSection));
  }

  function isLoaded(section) {
    return Boolean(MEM[section]);
  }

  /** Load diagnostic items only: 2 per sub-material x 21 = 42, trimmed to 40. */
  async function loadDiagnosticSet(seed) {
    const all = await loadAll();
    const items = all.flat();
    // Deterministic PRNG (mulberry32) so the diagnostic set is reproducible.
    let s = (seed >>> 0) || 20261205;
    const rand = () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const bySub = new Map();
    for (const it of items) {
      if (!bySub.has(it.sub_material)) bySub.set(it.sub_material, []);
      bySub.get(it.sub_material).push(it);
    }
    const picked = [];
    for (const sub of [...bySub.keys()].sort()) {
      const pool = bySub.get(sub);
      // Deterministic shuffle by sorting on PRNG key.
      const shuffled = pool.map((it, i) => [rand(), it]).sort((a, b) => a[0] - b[0]);
      picked.push(...shuffled.slice(0, 2).map(([, it]) => it));
    }
    // 21 sub-materials x 2 = 42 candidates; drop the last 2 for exactly 40.
    return picked.slice(0, 40);
  }

  global.SkdLoader = { loadSection, loadAll, loadDiagnosticSet, isLoaded, BANK_SOURCES };
})(typeof self !== 'undefined' ? self : globalThis);