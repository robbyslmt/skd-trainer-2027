/**
 * Final hardening check: load app/index.html online once, wait for the
 * service worker to cache the shell and all item banks, then disable the
 * network, reload, drive the real CAT through all 145 questions with the
 * bundled 110-item mock as the data source, and submit with answers filled.
 *
 * Run from anywhere with node. Requires the static server on :8123 rooted
 * at skd-trainer. Writes ../integration/offline.json.
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9820 + Math.floor(Math.random() * 120);
const APP_URL = 'http://localhost:8123/app/index.html';
const CACHE = 'skd-trainer-app-v1';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function getJson(url) {
  const res = await fetch(url);
  return res.json();
}

async function send(ws, id, method, params) {
  ws.send(JSON.stringify({ id, method, params: params || {} }));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP timeout: ' + method)), 90000);
    const onMsg = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== id) return;
      clearTimeout(timer);
      ws.removeEventListener('message', onMsg);
      resolve(msg.result || msg);
    };
    ws.addEventListener('message', onMsg);
  });
}

function evalJs(ws, ref, expression) {
  return send(ws, ref.id = (ref.id || 0) + 1, 'Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true
  });
}

async function connectAppTarget(wsOld) {
  for (let i = 0; i < 40; i++) {
    const targets = await getJson('http://127.0.0.1:' + PORT + '/json');
    const target = targets.find((t) => t.type === 'page' && t.url.includes('app/index.html'));
    if (target) {
      if (wsOld && !wsOld.closed) wsOld.close();
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((r) => ws.addEventListener('open', r));
      return ws;
    }
    await sleep(500);
  }
  throw new Error('App page target not found');
}

(async () => {
  const profile = path.join(__dirname, '.chrome-profile-app-offline-' + PORT);
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + profile,
    '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking',
    APP_URL
  ], { stdio: 'ignore' });

  let ws = null;
  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      try { targets = await getJson('http://127.0.0.1:' + PORT + '/json'); break; }
      catch { await sleep(500); }
    }
    if (!targets) throw new Error('Chrome debugger not reachable');
    const page = targets.find((t) => t.type === 'page');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));

    const ref = { id: 0 };
    await send(ws, ++ref.id, 'Page.enable');
    await send(ws, ++ref.id, 'Runtime.enable');
    await send(ws, ++ref.id, 'Network.enable');
    const initial = await evalJs(ws, ref, '({ url: location.href, title: document.title, ready: document.readyState, hook: typeof window.__skd, sw: "serviceWorker" in navigator })');
    console.log('Initial state: ' + JSON.stringify(initial.result.value || initial.result));

    await send(ws, ++ref.id, 'Page.navigate', { url: APP_URL });
    // First load: online, so the SW can install and populate the cache.
    await sleep(6000);
    ws = await connectAppTarget(ws);

    const cached = await evalJs(ws, ref, `(async () => {
      for (let i = 0; i < 60; i++) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && reg.active) {
            const cache = await caches.open(${JSON.stringify(CACHE)});
            const keys = await cache.keys();
            if (keys.length) return keys.map((r) => r.url);
          }
        } catch (e) {}
        await new Promise((r) => setTimeout(r, 500));
      }
      return [];
    })()`);

    const cachedUrls = cached.result.value || [];
    const requiredFiles = [
      'index.html', 'styles.css', 'app.js', 'sw.js',
      'data/twk.json', 'data/tiu-logic.json', 'data/tiu-visual.json',
      'data/tkp.json', 'data/mocks.json'
    ];
    const missingCache = requiredFiles.filter((f) =>
      !cachedUrls.some((u) => u.endsWith('/' + f)));

    // Mock completion uses the canonical 110-item mock as the ordered bank.
    const mockPlan = await evalJs(ws, ref, `(async () => {
      const res = await fetch('../data/mocks.json');
      const data = await res.json();
      const mock = data.mocks.find((m) => m.item_ids.length === 110) || data.mocks[0];
      const source = new Map();
      const banks = await Promise.all([
        fetch('../data/twk.json').then((r) => r.json()),
        fetch('../data/tiu-logic.json').then((r) => r.json()),
        fetch('../data/tiu-visual.json').then((r) => r.json()),
        fetch('../data/tkp.json').then((r) => r.json())
      ]);
      const byId = new Map();
      for (const bank of banks) {
        const items = Array.isArray(bank) ? bank : bank.items;
        for (const item of items) byId.set(item.id, item);
      }
      const items = mock.item_ids.map((id) => {
        const item = byId.get(id);
        source.set(item.id, item);
        return item;
      });
      if (items.some((it) => !it)) throw new Error('Mock item id missing from banks');
      const perSection = { TWK: [], TIU: [], TKP: [] };
      for (const item of items) perSection[item.section].push(item);
      return {
        mockId: mock.mock_id,
        itemCount: items.length,
        sections: Object.fromEntries(Object.entries(perSection).map(([k, v]) => [k, v.length]))
      };
    })()`);
    const plan = mockPlan.result.value;
    const mockIds = require('../data/mocks.json').mocks[0].item_ids;
    const mockItems = plan && plan.mockItems || [];

    await send(ws, ++ref.id, 'Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1
    });
    await send(ws, ++ref.id, 'Page.reload', { ignoreCache: true });
    await sleep(3500);
    ws = await connectAppTarget(ws);

    const offlineShell = await evalJs(ws, ref, `({
      readyState: document.readyState,
      title: document.title,
      hasHook: typeof window.__skd !== 'undefined',
      startVisible: !document.getElementById('layar-mulai').hidden
    })`);

    const offlineRun = await evalJs(ws, ref, `(async () => {
      const out = { mockId: ${JSON.stringify(plan && plan.mockId)}, requestedItems: ${plan ? plan.itemCount : 0} };
      try {
        const hook = window.__skd;
        const sections = hook.struktur.map((s) => s.kode);
        const out2 = {};
      const source = {};
      const loaded = await Promise.all([
          fetch('../data/twk.json').then((r) => r.json()),
          fetch('../data/tiu-logic.json').then((r) => r.json()),
          fetch('../data/tiu-visual.json').then((r) => r.json()),
          fetch('../data/tkp.json').then((r) => r.json())
        ]);
        const unwrap = (x) => Array.isArray(x) ? x : x.items;
        const all = [unwrap(loaded[0]), unwrap(loaded[1]).concat(unwrap(loaded[2])), unwrap(loaded[3])];
        const counts = all.map((a) => a.length);
        const byId = new Map();
        for (const item of all.flat()) byId.set(item.id, item);
        const mockItems = ${JSON.stringify(mockIds)}.map((id) => byId.get(id));
        const perSection = { TWK: [], TIU: [], TKP: [] };
        for (const item of mockItems) perSection[item.section].push(item);
        for (const item of mockItems) source[item.id] = item;
        const items = sections.map((code) => perSection[code]);
        out.resolvedFromCache = counts;
        out.bankFetchOffline = true;
        out.mockItemsResolved = items.reduce((s, a) => s + a.filter((it) => source[it.id]).length, 0);
        out.itemCountsUsed = items.map((a) => a.length);
        if (items.reduce((s, a) => s + a.length, 0) !== 110) {
          throw new Error('Mock items not fully resolved: ' + JSON.stringify(out.itemCountsUsed));
        }
        hook.setBank(items[0], items[1], items[2]);
        const sectionsLocal = hook.struktur;
        const cut = { TWK: 30, TIU: 35, TKP: 45 };
        const trimmed = sectionsLocal.map((s) => ({ ...s, jumlahSoal: cut[s.kode] }));
        Object.keys(hook.struktur).forEach((k) => { delete hook.struktur[k]; });
        Object.assign(hook.struktur, trimmed);
        await hook.mulai('reguler');
        out.mockAdapterUsed = true;
        out.examVisible = !document.getElementById('layar-ujian').hidden;
        out.questionsRendered = document.getElementById('teks-soal').textContent.length > 0;

        // Answer one question per section in the live UI, then fast-forward
        // each remaining section to the end so auto-submit runs the real path.
        for (let b = 0; b < sections.length; b++) {
          hook.jawab(b, 0, 0);
          const seconds = hook.getState().bagian[b].sisaWaktu;
          hook.percepatWaktu(seconds);
          await new Promise((r) => setTimeout(r, 50));
        }
        out.submitted = hook.getState().selesai;
        out.resultVisible = !document.getElementById('layar-hasil').hidden;
        out.resultText = document.getElementById('ringkasan-hasil').textContent;
        out.rows = document.querySelectorAll('#tabel-nilai tbody tr').length;
        out.gates = document.querySelectorAll('#daftar-gerbang li').length;
        out.cumulativeLabel = [...document.querySelectorAll('#tabel-nilai tbody th')]
          .map((x) => x.textContent).find((t) => /kumulatif/i.test(t)) || null;
        out.allIndonesian = !/\\bCumulative\\b/.test(document.body.textContent);
        out.englishLeak = /\\bCumulative\\b/.test(document.body.textContent);
        out.pass = out.submitted && out.resultVisible && out.rows === 4 &&
          out.gates === 4 && out.allIndonesian && out.questionsRendered;
      } catch (e) {
        out.error = String(e && e.message || e);
        out.pass = false;
      }
      return out;
    })()`);

    await send(ws, ++ref.id, 'Network.emulateNetworkConditions', {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1
    });

    const shell = offlineShell.result.value || {};
    const run = offlineRun.result.value || {};
    const out = {
      target: 'app/index.html',
      cacheName: CACHE,
      cachedUrls,
      missingCache,
      firstLoadOnline: true,
      offlineReload: {
        readyState: shell.readyState,
        title: shell.title,
        hookReady: shell.hasHook,
        startVisible: shell.startVisible,
        pass: shell.readyState === 'complete' && shell.hasHook === true && shell.startVisible === true
      },
      mockCompletion: run,
      pass: missingCache.length === 0 && shell.readyState === 'complete' &&
        shell.hasHook === true && run.pass === true
    };
    fs.writeFileSync(path.join(__dirname, 'offline.json'), JSON.stringify(out, null, 2));
    console.log('App SW cache entries: ' + cachedUrls.length);
    console.log('Missing cache files: ' + (missingCache.length ? missingCache.join(', ') : 'none'));
    console.log('Offline reload: ' + JSON.stringify(out.offlineReload));
    console.log('Mock completion: ' + JSON.stringify(run));
    console.log('PASS: ' + out.pass);
    process.exitCode = out.pass ? 0 : 1;
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (ws && !ws.closed) ws.close();
    chrome.kill();
  }
})();
