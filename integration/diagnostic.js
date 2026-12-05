/**
 * SKD Trainer - deterministic diagnostic engine (Node + browser).
 *
 * Input: 40 diagnostic answers (index into options, or null when blank)
 * over items sampled by SkdLoader.loadDiagnosticSet(seed).
 * Output: per-sub-material readiness score (0-100), predicted SKD score,
 * points-to-311 gap, and a study plan targeting weakest sub-materials first.
 *
 * Everything is deterministic: no randomness, no clock, stable sort keys.
 * Exposed as module.exports in Node and as global SkdDiagnostic in the browser.
 */
(function (global, factory) {
  'use strict';
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.SkdDiagnostic = api;
  }
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  // Section weights from the real SKD passing system:
  // TWK 30 items (max 60 scale pts), TIU 35 items (max 70), TKP 45 items (max 180).
  const SECTION_MAX_RAW = { TWK: 30, TIU: 35, TKP: 45 };
  const SECTION_SCALE_MAX = { TWK: 60, TIU: 70, TKP: 180 };
  const PASS_TOTAL = 311;

  const SUB_MATERIALS = {
    TWK: ['Nasionalisme', 'Integritas', 'Bela Negara', 'Empat Konsensus Kebangsaan', 'Bahasa Indonesia'],
    TIU: ['silogisme', 'penalaran induktif', 'penalaran analitis', 'berhitung', 'deret angka',
      'perbandingan kuantitatif', 'soal cerita', 'serial gambar', 'analogi gambar', 'penalaran matriks'],
    TKP: ['Pelayanan Publik', 'Jejaring Kerja', 'Sosial Budaya', 'Adaptasi TIK', 'Profesionalisme', 'Antiradikalisme']
  };

  function isCorrect(item, answerIdx) {
    return answerIdx !== null && answerIdx === item.key;
  }

  /**
   * @param {Array<{id,section,sub_material,key}>} items 40 diagnostic items
   * @param {Array<number|null>} answers answer index per item, null = blank
   * @returns {{
   *   perSubMaterial: Array<{sub_material, section, correct, attempted, readiness}>,
   *   predicted: {TWK:number, TIU:number, TKP:number, total:number},
   *   pointsTo311: number,
   *   studyPlan: Array<{rank, sub_material, section, readiness, recommendedItems}>
   * }}
   */
  function analyze(items, answers) {
    if (items.length !== answers.length) {
      throw new Error('Jumlah item dan jawaban harus sama');
    }
    // Per sub-material tally.
    const tally = new Map();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const key = it.sub_material;
      if (!tally.has(key)) tally.set(key, { sub_material: key, section: it.section, correct: 0, attempted: 0 });
      const t = tally.get(key);
      if (answers[i] !== null) t.attempted++;
      if (isCorrect(it, answers[i])) t.correct++;
    }

    // Readiness: correct/2 scaled to 0-100 (2 diagnostic items per sub-material).
    const perSubMaterial = [...tally.values()]
      .map((t) => ({
        sub_material: t.sub_material,
        section: t.section,
        correct: t.correct,
        attempted: t.attempted,
        readiness: Math.round((t.correct / 2) * 1000) / 10 // one decimal, deterministic
      }))
      // Stable ordering: section, then sub-material alphabetically.
      .sort((a, b) => a.section === b.section
        ? a.sub_material.localeCompare(b.sub_material)
        : a.section.localeCompare(b.section));

    // Predicted raw scores per section: scale readiness to section item counts.
    // Section readiness = mean sub-material readiness in that section.
    const sectionReadiness = {};
    for (const sec of ['TWK', 'TIU', 'TKP']) {
      const subs = perSubMaterial.filter((r) => r.section === sec);
      sectionReadiness[sec] = subs.reduce((s, r) => s + r.readiness, 0) / (subs.length || 1);
    }
    const predictedRaw = {
      TWK: Math.round((sectionReadiness.TWK / 100) * SECTION_MAX_RAW.TWK),
      TIU: Math.round((sectionReadiness.TIU / 100) * SECTION_MAX_RAW.TIU),
      TKP: Math.round((sectionReadiness.TKP / 100) * SECTION_MAX_RAW.TKP)
    };
    const predicted = {
      TWK: Math.round((predictedRaw.TWK / SECTION_MAX_RAW.TWK) * SECTION_SCALE_MAX.TWK),
      TIU: Math.round((predictedRaw.TIU / SECTION_MAX_RAW.TIU) * SECTION_SCALE_MAX.TIU),
      TKP: Math.round((predictedRaw.TKP / SECTION_MAX_RAW.TKP) * SECTION_SCALE_MAX.TKP),
      total: 0
    };
    predicted.total = predicted.TWK + predicted.TIU + predicted.TKP;
    const pointsTo311 = Math.max(0, PASS_TOTAL - predicted.total);

    // Study plan: weakest readiness first; tie-break by section weight then name.
    const studyPlan = [...perSubMaterial]
      .sort((a, b) => a.readiness - b.readiness
        || SECTION_MAX_RAW[b.section] - SECTION_MAX_RAW[a.section]
        || a.sub_material.localeCompare(b.sub_material))
      .map((r, i) => ({
        rank: i + 1,
        sub_material: r.sub_material,
        section: r.section,
        readiness: r.readiness,
        recommendedItems: r.readiness < 50 ? 15 : r.readiness < 80 ? 8 : 3
      }));

    return { perSubMaterial, predicted, pointsTo311, studyPlan };
  }

  return { analyze, PASS_TOTAL, SECTION_MAX_RAW, SECTION_SCALE_MAX, SUB_MATERIALS };
});