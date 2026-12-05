/**
 * Offline test: verify the service worker precaches the shell and data
 * banks, and that a reload with the network disabled still serves the app.
 * Uses Chrome headless via the DevTools protocol (no extra deps beyond
 * Lighthouse's bundled puppeteer-core? none: we use CDP over WebSocket
 * is overkill; simpler: check the Cache Storage contents after a load).
 *
 * Practical approach: run Chrome headless with --headless=new against the
 * local server, then use lighthouse's chrome-launcher? We instead drive
 * Chrome via CDP using node's built-in WebSocket (Node 22+).
 *
 * Steps:
 * 1. Launch chrome headless with a fresh profile, open the page, wait for
 *    SW install (navigator.serviceWorker.ready + cache contents).
 * 2. Read cache keys via CDP Runtime.evaluate.
 * 3. Set network offline via CDP Network.emulateNetworkConditions, reload,
 *    verify document still loads and app boots.
 *
 * Run: node test-offline.js
 * Outputs offline.json
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9300 + Math.floor(Math.random() * 500); // unique per run: avoids zombie-port collisions
const URL = 'http://localhost:8123/integration/index.html';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function getJson(url) {
  const res = await fetch(url);
  return res.json();
}

async function cdpSend(ws, id, method, params) {
  ws.send(JSON.stringify({ id, method, params: params || {} }));
  return new Promise((resolve, reject) => {
    const onMsg = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id === id) { ws.removeEventListener('message', onMsg); resolve(msg.result || msg); }
    };
    ws.addEventListener('message', onMsg);
    setTimeout(() => reject(new Error('CDP timeout: ' + method)), 60000);
  });
}

(async () => {
  const profile = path.join(__dirname, '.chrome-profile-offline-' + PORT);
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + profile,
    'about:blank'
  ], { stdio: 'ignore' });

  try {
    // Wait for the debugger endpoint.
    let targets = null;
    for (let i = 0; i < 30; i++) {
      try { targets = await getJson('http://127.0.0.1:' + PORT + '/json'); break; }
      catch { await sleep(500); }
    }
    if (!targets) throw new Error('Chrome debugger not reachable');
    const page = targets.find((t) => t.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));

    let msgId = 0;
    const send = (m, p) => cdpSend(ws, ++msgId, m, p);

    await send('Page.enable');
    await send('Network.enable');
    await send('Page.navigate', { url: URL });
    await sleep(4000); // let the page load and SW install start

    // Re-resolve the page target after navigation: the original about:blank
    // target may have been replaced, and evaluating there would miss the app
    // context (this is why caches looked empty before).
    let target = null;
    for (let i = 0; i < 20; i++) {
      const ts = await getJson('http://127.0.0.1:' + PORT + '/json');
      target = ts.find((t) => t.type === 'page' && t.url.includes('localhost:8123'));
      if (target) break;
      await sleep(500);
    }
    if (!target) throw new Error('App page target not found after navigation');
    ws.close();
    const ws2 = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => ws2.addEventListener('open', r));
    const send2 = (m, p) => cdpSend(ws2, ++msgId, m, p);
    const wsRef = { current: ws2 };
    // Redirect send() to the new socket.
    // (msgId closure is shared; fine for a test script.)

    // Wait for the service worker to register and the install to finish.
    const cacheCheck = await send2('Runtime.evaluate', {
      expression: `(async () => {
        for (let i = 0; i < 40; i++) {
          try {
            const reg = await navigator.serviceWorker.ready;
            if (reg.active || reg.installing || reg.waiting) {
              const c = await caches.open('skd-trainer-v1');
              const rs = await c.keys();
              if (rs.length > 0) return rs.map(r => r.url);
            }
          } catch (e) {}
          await new Promise(r => setTimeout(r, 500));
        }
        return [];
      })()`,
      awaitPromise: true, returnByValue: true
    });
    const cachedUrls = cacheCheck.result.value || [];
    const required = ['index.html', 'styles.css', 'app.js', 'loader.js', 'diagnostic.js'];
    const missing = required.filter((f) => !cachedUrls.some((u) => u.endsWith(f)));

    // 2. Go offline and reload.
    await send2('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1
    });
    await send2('Page.navigate', { url: URL });
    await sleep(2500);
    const offlineCheck = await send2('Runtime.evaluate', {
      expression: `document.readyState + '|' + (typeof SkdLoader !== 'undefined') + '|' + (typeof SkdDiagnostic !== 'undefined') + '|' + (document.title || '')`,
      returnByValue: true
    });
    const offlineState = offlineCheck.result.value || '';
    const offlineOk = offlineState.startsWith('complete|true|true|');

    await send2('Network.emulateNetworkConditions', {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1
    });
    ws2.close();

    const out = {
      cachedUrls, missingShellFiles: missing, offlineOk, offlineState,
      pass: missing.length === 0 && offlineOk
    };
    fs.writeFileSync(path.join(__dirname, 'offline.json'), JSON.stringify(out, null, 2));
    console.log('Cached URLs: ' + cachedUrls.length);
    console.log('Missing shell files: ' + (missing.length ? missing.join(', ') : 'none'));
    console.log('Offline reload OK: ' + offlineOk);
    console.log('PASS: ' + out.pass);
    process.exitCode = out.pass ? 0 : 1;
  } finally {
    chrome.kill();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });