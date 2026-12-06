#!/usr/bin/env node
/**
 * Zero-dependency Chrome CDP renderer and viewport overflow verifier.
 * Renders 1600x1200 slides, 1440x900 desktop preview, and 390x844 mobile preview (2x DPR),
 * and asserts scrollWidth === 390 across all interactive tabs.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8'
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      const fullPath = path.join(ROOT, safePath);
      if (!fullPath.startsWith(ROOT) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function launchChrome(userDataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      CHROME_BIN,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--hide-scrollbars',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        'about:blank'
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let stderr = '';
    const onData = (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        proc.stderr.off('data', onData);
        resolve({ proc, wsUrl: match[1] });
      }
    };
    proc.stderr.on('data', onData);
    proc.on('error', reject);
    proc.on('exit', (code) => {
      if (!stderr.includes('DevTools listening on')) {
        reject(new Error(`Chrome exited early (${code}): ${stderr}`));
      }
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.events = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (err) => reject(err));
      this.ws.addEventListener('message', (evt) => {
        const msg = JSON.parse(evt.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(JSON.stringify(msg.error)));
          else res(msg.result);
        } else if (msg.method && this.events.has(msg.method)) {
          for (const fn of this.events.get(msg.method)) fn(msg.params);
        }
      });
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  waitForEvent(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), timeoutMs);
      const list = this.events.get(method) || [];
      const handler = (params) => {
        clearTimeout(timer);
        this.events.set(method, (this.events.get(method) || []).filter((f) => f !== handler));
        resolve(params);
      };
      list.push(handler);
      this.events.set(method, list);
    });
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

async function waitPageReady(cdp, sessionId) {
  const { result } = await cdp.send(
    'Runtime.evaluate',
    {
      expression: `(async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
        const imgs = Array.from(document.images || []);
        await Promise.all(imgs.map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; })));
        await new Promise((r) => setTimeout(r, 200));
        return {
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          fontsLoaded: document.fonts ? document.fonts.size : 0
        };
      })()`,
      awaitPromise: true,
      returnByValue: true
    },
    sessionId
  );
  return result.value;
}

async function run() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ns-cdp-'));
  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  let chromeProc;
  let cdp;

  try {
    const launched = await launchChrome(userDataDir);
    chromeProc = launched.proc;
    cdp = new CDPClient(launched.wsUrl);
    await cdp.connect();

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);

    const capture = async ({ url, metrics, outFile }) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', metrics, sessionId);
      const loadDone = cdp.waitForEvent('Page.loadEventFired');
      await cdp.send('Page.navigate', { url }, sessionId);
      await loadDone;
      const layout = await waitPageReady(cdp, sessionId);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
      fs.writeFileSync(path.join(ROOT, outFile), Buffer.from(data, 'base64'));
      console.log(`RENDERED ${outFile} -> viewport=${layout.innerWidth}x${layout.innerHeight}, scroll=${layout.scrollWidth}x${layout.scrollHeight}, fonts=${layout.fontsLoaded}`);
      return layout;
    };

    // 1. Render 3 Upwork Gallery Slides (1600x1200)
    for (const n of [1, 2, 3]) {
      const layout = await capture({
        url: `${baseUrl}/slides/slide-${n}.html`,
        metrics: { width: 1600, height: 1200, deviceScaleFactor: 1, mobile: false },
        outFile: `dist/slide-${n}.png`
      });
      if (layout.scrollWidth > 1600 || layout.scrollHeight > 1200) {
        throw new Error(`Slide ${n} overflowed 1600x1200: ${layout.scrollWidth}x${layout.scrollHeight}`);
      }
    }

    // 2. Render Desktop Preview (1440x900)
    const desktopLayout = await capture({
      url: `${baseUrl}/preview/index.html`,
      metrics: { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      outFile: 'dist/preview-1440.png'
    });
    if (desktopLayout.scrollWidth !== 1440) {
      throw new Error(`Desktop preview scrollWidth mismatch: ${desktopLayout.scrollWidth}`);
    }

    // 3. Render Mobile Preview (390x844 @ 2x DPR, mobile: true) and verify scrollWidth === 390 across ALL 3 tabs
    const mobileLayout = await capture({
      url: `${baseUrl}/preview/index.html`,
      metrics: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
      outFile: 'dist/preview-390.png'
    });
    if (mobileLayout.scrollWidth !== 390) {
      throw new Error(`Mobile preview (After tab) scrollWidth !== 390: ${mobileLayout.scrollWidth}`);
    }

    for (const tabId of ['tab-after', 'tab-before', 'tab-dossier']) {
      const { result } = await cdp.send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            document.getElementById('${tabId}').click();
            return {
              tab: '${tabId}',
              scrollWidth: document.documentElement.scrollWidth,
              clientWidth: document.documentElement.clientWidth
            };
          })()`,
          returnByValue: true
        },
        sessionId
      );
      const val = result.value;
      console.log(`MOBILE CHECK ${val.tab}: scrollWidth=${val.scrollWidth}, clientWidth=${val.clientWidth}`);
      if (val.scrollWidth !== 390) {
        throw new Error(`Mobile overflow detected on ${val.tab}: scrollWidth=${val.scrollWidth}`);
      }
    }

    console.log('ALL RENDERS AND 390px MOBILE OVERFLOW CHECKS PASSED.');
  } finally {
    if (cdp) cdp.close();
    if (chromeProc && chromeProc.exitCode === null) {
      const exited = new Promise((r) => chromeProc.once('exit', r));
      chromeProc.kill('SIGTERM');
      await Promise.race([exited, new Promise((r) => setTimeout(r, 1500))]);
    }
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
