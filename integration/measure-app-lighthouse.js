/**
 * Lighthouse run against the real app/index.html shell. Writes lh-scores.json
 * and the full report to lighthouse-app.json. Requires the server on :8123.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const lighthouseModule = require('lighthouse');
const lighthouse = lighthouseModule.default || lighthouseModule;
const chromeLauncher = require('chrome-launcher');

(async () => {
  const chrome = await chromeLauncher.launch({
    chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu']
  });
  try {
    const report = await lighthouse('http://localhost:8123/app/index.html', {
      port: chrome.port,
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo']
    });
    const lhr = report.lhr;
    const score = (key) => Math.round((lhr.categories[key]?.score ?? 0) * 100);
    const value = (key) => Math.round(lhr.audits[key]?.numericValue ?? 0);
    const out = {
      target: 'app/index.html',
      performance: score('performance'),
      accessibility: score('accessibility'),
      'best-practices': score('best-practices'),
      seo: score('seo'),
      lcp: value('largest-contentful-paint'),
      cls: Math.round((lhr.audits['cumulative-layout-shift']?.numericValue ?? 0) * 1000) / 1000,
      fcp: value('first-contentful-paint'),
      tbt: value('total-blocking-time')
    };
    fs.writeFileSync(path.join(__dirname, 'lh-scores.json'), JSON.stringify(out, null, 2));
    fs.writeFileSync(path.join(__dirname, 'lighthouse-app.json'), JSON.stringify(lhr, null, 2));
    console.log(JSON.stringify(out));
    process.exitCode = out.performance >= 90 && out.accessibility === 100 &&
      out['best-practices'] === 100 && out.seo === 100 ? 0 : 1;
  } finally {
    await chrome.kill();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
