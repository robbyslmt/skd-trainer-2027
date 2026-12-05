/**
 * Slow 4G measurement for the real app/index.html shell.
 * Uses Lighthouse mobile throttling values, writes slow4g.json.
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9820 + Math.floor(Math.random() * 120);
const URL = 'http://localhost:8123/app/index.html';
const THROTTLE = {
  offline: false,
  latency: 150,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (0.75 * 1024 * 1024) / 8,
  connectionType: 'cellular4g'
};
const CPU_SLOWDOWN = 4;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function getJson(url) { return (await fetch(url)).json(); }
async function send(ws, id, method, params) {
  ws.send(JSON.stringify({ id, method, params: params || {} }));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP timeout: ' + method)), 60000);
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

(async () => {
  const profile = path.join(__dirname, '.chrome-profile-app-slow4g-' + PORT);
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + profile,
    'about:blank'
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

    let id = 0;
    await send(ws, ++id, 'Page.enable');
    await send(ws, ++id, 'Runtime.enable');
    await send(ws, ++id, 'Network.enable');
    await send(ws, ++id, 'Network.emulateNetworkConditions', THROTTLE);
    await send(ws, ++id, 'Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
    await send(ws, ++id, 'Page.navigate', { url: URL });
    await sleep(7000);

    const metrics = await send(ws, ++id, 'Runtime.evaluate', {
      expression: `new Promise((resolve) => {
        let lcp = 0, cls = 0;
        const po = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (e.entryType === 'largest-contentful-paint') lcp = e.startTime;
            if (e.entryType === 'layout-shift' && !e.hadRecentInput) cls += e.value;
          }
        });
        try { po.observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
        try { po.observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
        setTimeout(() => { po.disconnect(); resolve({ lcp, cls }); }, 3000);
      })`,
      awaitPromise: true, returnByValue: true
    });
    const v = metrics.result.value || { lcp: 0, cls: 0 };
    const out = {
      target: 'app/index.html',
      profile: {
        name: 'Slow 4G (Lighthouse devtools preset)',
        downloadMbps: 1.6, uploadMbps: 0.75, latencyMs: 150, cpuSlowdown: CPU_SLOWDOWN
      },
      lcpMs: Math.round(v.lcp),
      cls: Math.round(v.cls * 1000) / 1000,
      pass: { lcpUnder2500: v.lcp <= 2500, clsUnder0_1: v.cls <= 0.1 }
    };
    fs.writeFileSync(path.join(__dirname, 'slow4g.json'), JSON.stringify(out, null, 2));
    console.log('LCP: ' + out.lcpMs + ' ms');
    console.log('CLS: ' + out.cls);
    console.log('PASS: ' + (out.pass.lcpUnder2500 && out.pass.clsUnder0_1));
    process.exitCode = out.pass.lcpUnder2500 && out.pass.clsUnder0_1 ? 0 : 1;
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (ws && !ws.closed) ws.close();
    chrome.kill();
  }
})();
