#!/usr/bin/env node
/**
 * Explainer Notebook — Automated Deck QA Script (v2.2.1)
 *
 * Checks a single-file HTML explainer deck in a real headless Chromium browser
 * across one or multiple viewports (e.g. --dual-viewport for 1440x810 + 1180x720):
 *   1. Single-slide text density warning (yellow)
 *   2. Vertical / horizontal overflow & viewport clipping (red blocker)
 *   3. Broken images, external HTTP(S) CDN resources, console/page errors (red blocker)
 *   4. Duplicate DOM IDs, exposed inactive-slide controls & cross-slide click bleed (red blocker)
 *   5. Mid-animation & end-state screenshots per slide for visual inspection
 *   6. Optional parallax stage ([data-parallax-stage] / .px-stage-wrap) layer integrity & clip overflow (red blocker)
 *   7. Single-file inline data:image/ total byte budget warning (yellow, default 300 KB)
 *   8. Key readable element & sibling content block collision detection (red blocker [overlap])
 *   9. Abnormal large middle blank void warning (yellow [dead_void], non-blocking, tunable via --max-void-ratio)
 *
 * Engine auto-detection:
 *   Uses locally/globally installed Playwright or Puppeteer if available,
 *   or falls back to a built-in zero-dependency Chrome DevTools Protocol (CDP) driver
 *   using system Chrome / Chromium / Edge or Playwright-cached Chromium.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const DEFAULT_VIEWPORT = { width: 1440, height: 810 };
const DUAL_VIEWPORTS = [
  { width: 1440, height: 810 },
  { width: 1180, height: 720 },
];
const DEFAULT_MAX_CHARS = 240;
const DEFAULT_MAX_INLINE_IMAGE_KB = 300;
const DEFAULT_MAX_VOID_RATIO = 0.36;
const DEFAULT_MID_MS = 400;
const DEFAULT_END_MS = 1000;

function formatViewport(vp) {
  return `${vp.width}x${vp.height}`;
}

function parseViewportList(raw, flagName) {
  const parts = String(raw)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new Error(`Invalid ${flagName} value: ${raw} (expected WxH, e.g. 1440x810 or 1440x810,1180x720)`);
  }
  const seen = new Set();
  const list = [];
  for (const part of parts) {
    const m = part.match(/^(\d+)x(\d+)$/i);
    if (!m) {
      throw new Error(`Invalid ${flagName} entry: ${part} (expected WxH, e.g. 1440x810)`);
    }
    const width = Number(m[1]);
    const height = Number(m[2]);
    if (width < 320 || height < 240) {
      throw new Error(`Viewport too small in ${flagName}: ${part} (minimum 320x240)`);
    }
    const key = `${width}x${height}`;
    if (!seen.has(key)) {
      seen.add(key);
      list.push({ width, height });
    }
  }
  return list;
}

function printHelp() {
  console.log(`Usage: node scripts/qa_deck.mjs <deck.html> [options]

Options:
  --viewport <WxH[,WxH...]>   Viewport size(s) in pixels, single or comma-separated (default: 1440x810)
  --viewports <WxH,WxH...>    Comma-separated viewports (e.g. 1440x810,1180x720)
  --dual-viewport             Run standard 16:9 + narrow/sidebar viewports (1440x810,1180x720)
  --max-chars <N>             Warning threshold for visible non-whitespace chars per slide (default: 240)
  --max-inline-image-kb <N>   Warning threshold for total inline data:image/ bytes in KB (default: 300)
  --max-void-ratio <0..1|0>   Warning threshold for abnormal middle empty band height ratio (default: 0.36; 0 disables)
  --out-dir <dir>             Directory for mid/end PNG screenshots (default: system temp directory)
  --mid-ms <ms>               Delay before mid-animation capture (default: 400)
  --end-ms <ms>               Delay before end-state capture (default: 1000)
  --browser <path>            Explicit Chromium/Chrome/Edge executable path
  --engine <mode>             Driver mode: auto | cdp | playwright | puppeteer (default: auto)
  --json                      Print structured JSON report to stdout
  --strict-warnings           Also exit non-zero when only yellow warnings are present
  -h, --help                  Show this help message

Environment variables:
  CHROME_PATH / CHROMIUM_PATH / BROWSER_PATH / PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
`);
}

function parseArgs(argv) {
  const opts = {
    input: null,
    viewport: { ...DEFAULT_VIEWPORT },
    viewports: [{ ...DEFAULT_VIEWPORT }],
    maxChars: DEFAULT_MAX_CHARS,
    maxInlineImageKb: DEFAULT_MAX_INLINE_IMAGE_KB,
    maxVoidRatio: DEFAULT_MAX_VOID_RATIO,
    outDir: null,
    midMs: DEFAULT_MID_MS,
    endMs: DEFAULT_END_MS,
    browser: null,
    engine: 'auto',
    json: false,
    strictWarnings: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      opts.help = true;
    } else if (a === '--json') {
      opts.json = true;
    } else if (a === '--strict-warnings') {
      opts.strictWarnings = true;
    } else if (a === '--dual-viewport') {
      opts.viewports = DUAL_VIEWPORTS.map(v => ({ ...v }));
      opts.viewport = { ...opts.viewports[0] };
    } else if ((a === '--viewport' || a === '--viewports') && argv[i + 1]) {
      opts.viewports = parseViewportList(argv[++i], a);
      opts.viewport = { ...opts.viewports[0] };
    } else if (a === '--max-chars' && argv[i + 1]) {
      opts.maxChars = Math.max(20, Number(argv[++i]));
      if (!Number.isFinite(opts.maxChars)) throw new Error('Invalid --max-chars value');
    } else if (a === '--max-inline-image-kb' && argv[i + 1]) {
      opts.maxInlineImageKb = Math.max(1, Number(argv[++i]));
      if (!Number.isFinite(opts.maxInlineImageKb)) throw new Error('Invalid --max-inline-image-kb value');
    } else if (a === '--max-void-ratio' && argv[i + 1]) {
      const raw = String(argv[++i]).trim().toLowerCase();
      if (['0', 'off', 'false', 'none'].includes(raw)) {
        opts.maxVoidRatio = 0;
      } else {
        const val = Number(raw);
        if (!Number.isFinite(val) || val < 0 || val > 1) {
          throw new Error(`Invalid --max-void-ratio value: ${raw} (expected 0..1, e.g. 0.36, or 0 to disable)`);
        }
        opts.maxVoidRatio = val;
      }
    } else if (a === '--out-dir' && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    } else if (a === '--mid-ms' && argv[i + 1]) {
      opts.midMs = Math.max(50, Number(argv[++i]));
    } else if (a === '--end-ms' && argv[i + 1]) {
      opts.endMs = Math.max(100, Number(argv[++i]));
    } else if (a === '--browser' && argv[i + 1]) {
      opts.browser = argv[++i];
    } else if (a === '--engine' && argv[i + 1]) {
      opts.engine = argv[++i].toLowerCase();
      if (!['auto', 'cdp', 'playwright', 'puppeteer'].includes(opts.engine)) {
        throw new Error(`Invalid --engine value: ${opts.engine}`);
      }
    } else if (a.startsWith('-')) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!opts.input) {
      opts.input = a;
    } else {
      throw new Error(`Unexpected extra argument: ${a}`);
    }
  }
  if (opts.endMs < opts.midMs) opts.endMs = opts.midMs + 300;
  return opts;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isExecutableFile(filePath) {
  if (!filePath) return false;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform !== 'win32') {
      fs.accessSync(filePath, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function findPlaywrightCachedChromium() {
  const roots = [];
  if (process.env.PLAYWRIGHT_BROWSERS_PATH && process.env.PLAYWRIGHT_BROWSERS_PATH !== '0') {
    roots.push(process.env.PLAYWRIGHT_BROWSERS_PATH);
  }
  const home = os.homedir();
  if (process.platform === 'darwin') {
    roots.push(path.join(home, 'Library', 'Caches', 'ms-playwright'));
  } else if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'ms-playwright'));
  } else {
    roots.push(path.join(home, '.cache', 'ms-playwright'));
  }

  const candidates = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(root);
    } catch {
      continue;
    }
    // Prefer full chromium over headless shell, newest revision first
    const dirs = entries
      .filter(d => /^chromium(-\d+|_headless_shell-\d+)$/.test(d))
      .sort((a, b) => {
        const aShell = a.includes('headless_shell') ? 1 : 0;
        const bShell = b.includes('headless_shell') ? 1 : 0;
        if (aShell !== bShell) return aShell - bShell;
        return b.localeCompare(a, undefined, { numeric: true });
      });

    for (const dir of dirs) {
      const base = path.join(root, dir);
      const relPaths = process.platform === 'darwin'
        ? [
            'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
            'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
            'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
            'chrome-headless-shell-mac-arm64/chrome-headless-shell',
            'chrome-headless-shell-mac-x64/chrome-headless-shell',
            'chrome-mac/headless_shell',
          ]
        : process.platform === 'win32'
          ? [
              'chrome-win/chrome.exe',
              'chrome-win64/chrome.exe',
              'chrome-headless-shell-win64/chrome-headless-shell.exe',
            ]
          : [
              'chrome-linux/chrome',
              'chrome-linux64/chrome',
              'chrome-headless-shell-linux64/chrome-headless-shell',
              'chrome-linux/headless_shell',
            ];
      for (const rel of relPaths) {
        const full = path.join(base, rel);
        if (isExecutableFile(full)) candidates.push(full);
      }
    }
  }
  return candidates;
}

function findBrowserExecutable(explicitPath) {
  const envCandidates = [
    explicitPath,
    process.env.CHROME_PATH,
    process.env.CHROMIUM_PATH,
    process.env.BROWSER_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  ].filter(Boolean);

  for (const p of envCandidates) {
    if (isExecutableFile(p)) return p;
    if (explicitPath && p === explicitPath) {
      throw new Error(`Specified --browser path is not executable: ${explicitPath}`);
    }
  }

  const systemPaths = process.platform === 'darwin'
    ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      ]
    : process.platform === 'win32'
      ? [
          path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env['LOCALAPPDATA'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ]
      : [
          '/usr/bin/google-chrome',
          '/usr/bin/google-chrome-stable',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
          '/snap/bin/chromium',
          '/usr/bin/microsoft-edge',
        ];

  for (const p of systemPaths) {
    if (isExecutableFile(p)) return p;
  }

  if (process.platform !== 'win32') {
    for (const cmd of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
      try {
        const resolved = execFileSync('which', [cmd], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
        if (isExecutableFile(resolved)) return resolved;
      } catch {
        // ignore missing binary
      }
    }
  }

  const pwCached = findPlaywrightCachedChromium();
  if (pwCached.length > 0) return pwCached[0];

  return null;
}

async function tryImportPackage(pkgName) {
  try {
    return await import(pkgName);
  } catch {
    try {
      const req = createRequire(path.join(process.cwd(), 'package.json'));
      const resolved = req.resolve(pkgName);
      return await import(pathToFileURL(resolved).href);
    } catch {
      return null;
    }
  }
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(new Error(`Failed to parse JSON from ${url}: ${err.message}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error(`Timeout fetching ${url}`)));
  });
}

function keyMeta(key) {
  const map = {
    ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
    PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
    PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
    n: { key: 'n', code: 'KeyN', keyCode: 78, text: 'n' },
    N: { key: 'N', code: 'KeyN', keyCode: 78, text: 'N' },
    r: { key: 'r', code: 'KeyR', keyCode: 82, text: 'r' },
    R: { key: 'R', code: 'KeyR', keyCode: 82, text: 'R' },
  };
  if (map[key]) return map[key];
  if (key.length === 1 && key >= '0' && key <= '9') {
    const code = key.charCodeAt(0);
    return { key, code: `Digit${key}`, keyCode: code, text: key };
  }
  return { key, code: key, keyCode: 0 };
}

/**
 * Built-in zero-dependency Chrome DevTools Protocol driver.
 */
async function createCdpSession({ executablePath, viewport }) {
  if (!executablePath) {
    throw new Error('No Chromium/Chrome/Edge executable found. Pass --browser <path> or set CHROME_PATH.');
  }
  if (typeof globalThis.WebSocket !== 'function') {
    throw new Error('Global WebSocket is unavailable (requires Node.js >= 22) and Playwright/Puppeteer is not installed.');
  }

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'explainer-qa-chrome-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-extensions',
    '--disable-gpu',
    '--allow-file-access-from-files',
    '--autoplay-policy=no-user-gesture-required',
    `--window-size=${viewport.width},${viewport.height}`,
    'about:blank',
  ];

  const proc = spawn(executablePath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderrBuf = '';

  const debugPort = await new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`Timed out waiting for headless browser DevTools port.\nStderr:\n${stderrBuf.slice(-800)}`));
      }
    }, 15000);

    proc.on('exit', code => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Browser exited early with code ${code}.\nStderr:\n${stderrBuf.slice(-800)}`));
      }
    });

    proc.stderr.on('data', chunk => {
      stderrBuf += chunk.toString();
      if (settled) return;
      const m = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) {
        settled = true;
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    });
  });

  // Discover the initial page target WebSocket URL
  let pageWsUrl = null;
  for (let attempt = 0; attempt < 20; attempt++) {
    const targets = await httpGetJson(`http://127.0.0.1:${debugPort}/json/list`);
    const pageTarget = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    if (pageTarget) {
      pageWsUrl = pageTarget.webSocketDebuggerUrl;
      break;
    }
    await sleep(100);
  }
  if (!pageWsUrl) {
    throw new Error('Could not find DevTools page target.');
  }

  const ws = new WebSocket(pageWsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', err => reject(new Error(`CDP WebSocket failed: ${err.message || 'error'}`)), { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  const externalRequests = [];
  const blockedUrls = new Set();
  const consoleErrors = [];
  const pageErrors = [];
  let currentSlideLabel = 'init';

  function on(method, fn) {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  }

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject, method });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  ws.addEventListener('message', ev => {
    let msg;
    try {
      msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
    } catch {
      return;
    }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject, method } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`CDP ${method} error: ${msg.error.message}`));
      else resolve(msg.result);
    } else if (msg.method && listeners.has(msg.method)) {
      for (const fn of listeners.get(msg.method)) {
        try {
          fn(msg.params || {});
        } catch {
          // ignore listener errors
        }
      }
    }
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Fetch.enable', {
    patterns: [
      { urlPattern: 'http://*' },
      { urlPattern: 'https://*' },
    ],
  });

  on('Fetch.requestPaused', params => {
    const url = params.request?.url || '';
    const resourceType = params.resourceType || 'Other';
    blockedUrls.add(url);
    externalRequests.push({ url, resourceType, slide: currentSlideLabel, source: 'network' });
    send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
  });

  on('Runtime.consoleAPICalled', params => {
    if (params.type === 'error' || params.type === 'assert') {
      const text = (params.args || [])
        .map(a => a.value !== undefined ? String(a.value) : (a.description || a.type || ''))
        .join(' ')
        .trim();
      consoleErrors.push({ type: `console.${params.type}`, text: text || '(empty console error)', slide: currentSlideLabel });
    }
  });

  on('Runtime.exceptionThrown', params => {
    const d = params.exceptionDetails || {};
    const text = d.exception?.description || d.text || 'Uncaught exception';
    pageErrors.push({ type: 'pageerror', text: String(text).split('\n')[0], slide: currentSlideLabel });
  });

  on('Log.entryAdded', params => {
    const e = params.entry || {};
    if (e.level !== 'error') return;
    // Ignore Chrome's synthetic log for external HTTP(S) requests we intentionally blocked via Fetch.failRequest
    if (e.url && blockedUrls.has(e.url) && /ERR_BLOCKED_BY_CLIENT/i.test(e.text || '')) return;
    if (/ERR_BLOCKED_BY_CLIENT/i.test(e.text || '') && e.url && /^https?:\/\//i.test(e.url)) return;
    consoleErrors.push({
      type: `log.${e.source || 'error'}`,
      text: `${e.text || 'Browser error'}${e.url ? ` (${e.url})` : ''}`,
      slide: currentSlideLabel,
    });
  });

  return {
    engineName: 'cdp-native',
    executablePath,
    setSlideLabel(label) { currentSlideLabel = label; },
    async goto(fileUrl) {
      const loadDone = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for page load')), 15000);
        const handler = () => {
          clearTimeout(timer);
          resolve();
        };
        on('Page.loadEventFired', handler);
      });
      await send('Page.navigate', { url: fileUrl });
      await loadDone;
    },
    async evaluate(fn, ...args) {
      const serializedArgs = args.map(a => JSON.stringify(a)).join(',');
      const expression = `(${fn.toString()})(${serializedArgs})`;
      const res = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (res.exceptionDetails) {
        const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed';
        throw new Error(msg);
      }
      return res.result?.value;
    },
    async pressKey(key) {
      const meta = keyMeta(key);
      await send('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: meta.key,
        code: meta.code,
        windowsVirtualKeyCode: meta.keyCode,
        nativeVirtualKeyCode: meta.keyCode,
      });
      if (meta.text) {
        await send('Input.dispatchKeyEvent', {
          type: 'char',
          key: meta.key,
          code: meta.code,
          text: meta.text,
          unmodifiedText: meta.text,
        });
      }
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: meta.key,
        code: meta.code,
        windowsVirtualKeyCode: meta.keyCode,
        nativeVirtualKeyCode: meta.keyCode,
      });
    },
    async screenshot(filePath) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
    },
    getDiagnostics() {
      return { externalRequests, consoleErrors, pageErrors };
    },
    async close() {
      try { ws.close(); } catch { /* ignore */ }
      if (proc.exitCode === null) {
        const exited = new Promise(resolve => proc.once('exit', resolve));
        proc.kill('SIGTERM');
        await Promise.race([exited, sleep(2000)]);
        if (proc.exitCode === null) {
          proc.kill('SIGKILL');
          await Promise.race([exited, sleep(1000)]);
        }
      }
      for (let i = 0; i < 4; i++) {
        try {
          fs.rmSync(profileDir, { recursive: true, force: true });
          break;
        } catch {
          await sleep(120);
        }
      }
    },
  };
}

/**
 * Playwright / Puppeteer optional adapter when installed in the host project.
 */
async function createPlaywrightSession({ pkg, executablePath, viewport }) {
  const chromium = pkg.chromium || pkg.default?.chromium;
  if (!chromium) throw new Error('Playwright chromium launcher not found.');
  const launchOpts = { headless: true };
  if (executablePath) launchOpts.executablePath = executablePath;
  const browser = await chromium.launch(launchOpts);
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();

  const externalRequests = [];
  const consoleErrors = [];
  const pageErrors = [];
  let currentSlideLabel = 'init';

  await page.route(/^https?:\/\//i, route => {
    const req = route.request();
    externalRequests.push({
      url: req.url(),
      resourceType: req.resourceType(),
      slide: currentSlideLabel,
      source: 'network',
    });
    route.abort('blockedbyclient').catch(() => {});
  });

  page.on('console', msg => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (/ERR_BLOCKED_BY_CLIENT/i.test(text) && /https?:\/\//i.test(text)) return;
      consoleErrors.push({ type: 'console.error', text, slide: currentSlideLabel });
    }
  });
  page.on('pageerror', err => {
    pageErrors.push({ type: 'pageerror', text: String(err.message || err), slide: currentSlideLabel });
  });

  return {
    engineName: 'playwright',
    executablePath: executablePath || '(playwright-bundled)',
    setSlideLabel(label) { currentSlideLabel = label; },
    async goto(fileUrl) { await page.goto(fileUrl, { waitUntil: 'load' }); },
    async evaluate(fn, ...args) { return page.evaluate(({ src, a }) => eval(src)(...a), { src: `(${fn.toString()})`, a: args }); },
    async pressKey(key) { await page.keyboard.press(key); },
    async screenshot(filePath) { await page.screenshot({ path: filePath, type: 'png' }); },
    getDiagnostics() { return { externalRequests, consoleErrors, pageErrors }; },
    async close() { await browser.close(); },
  };
}

async function createPuppeteerSession({ pkg, executablePath, viewport }) {
  const launcher = pkg.default || pkg;
  const launchOpts = {
    headless: true,
    args: ['--allow-file-access-from-files'],
  };
  if (executablePath) launchOpts.executablePath = executablePath;
  const browser = await launcher.launch(launchOpts);
  const page = await browser.newPage();
  await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);

  const externalRequests = [];
  const consoleErrors = [];
  const pageErrors = [];
  let currentSlideLabel = 'init';

  page.on('request', req => {
    const url = req.url();
    if (/^https?:\/\//i.test(url)) {
      externalRequests.push({ url, resourceType: req.resourceType(), slide: currentSlideLabel, source: 'network' });
      req.abort('blockedbyclient').catch(() => {});
    } else {
      req.continue().catch(() => {});
    }
  });
  page.on('console', msg => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (/ERR_BLOCKED_BY_CLIENT/i.test(text)) return;
      consoleErrors.push({ type: 'console.error', text, slide: currentSlideLabel });
    }
  });
  page.on('pageerror', err => {
    pageErrors.push({ type: 'pageerror', text: String(err.message || err), slide: currentSlideLabel });
  });

  return {
    engineName: 'puppeteer',
    executablePath: executablePath || '(puppeteer-bundled)',
    setSlideLabel(label) { currentSlideLabel = label; },
    async goto(fileUrl) { await page.goto(fileUrl, { waitUntil: 'load' }); },
    async evaluate(fn, ...args) { return page.evaluate(fn, ...args); },
    async pressKey(key) { await page.keyboard.press(key); },
    async screenshot(filePath) { await page.screenshot({ path: filePath, type: 'png' }); },
    getDiagnostics() { return { externalRequests, consoleErrors, pageErrors }; },
    async close() { await browser.close(); },
  };
}

async function openBrowserSession(opts) {
  const executablePath = findBrowserExecutable(opts.browser);

  if (opts.engine === 'playwright' || opts.engine === 'auto') {
    for (const pkgName of ['playwright', 'playwright-core']) {
      const pkg = await tryImportPackage(pkgName);
      if (pkg) {
        try {
          return await createPlaywrightSession({
            pkg,
            executablePath: opts.browser || (pkgName === 'playwright-core' ? executablePath : null),
            viewport: opts.viewport,
          });
        } catch (err) {
          if (opts.engine === 'playwright') throw err;
        }
      }
    }
    if (opts.engine === 'playwright') {
      throw new Error('Requested --engine playwright, but neither playwright nor playwright-core is installed.');
    }
  }

  if (opts.engine === 'puppeteer' || opts.engine === 'auto') {
    for (const pkgName of ['puppeteer', 'puppeteer-core']) {
      const pkg = await tryImportPackage(pkgName);
      if (pkg) {
        try {
          return await createPuppeteerSession({
            pkg,
            executablePath: opts.browser || (pkgName === 'puppeteer-core' ? executablePath : null),
            viewport: opts.viewport,
          });
        } catch (err) {
          if (opts.engine === 'puppeteer') throw err;
        }
      }
    }
    if (opts.engine === 'puppeteer') {
      throw new Error('Requested --engine puppeteer, but neither puppeteer nor puppeteer-core is installed.');
    }
  }

  return createCdpSession({ executablePath, viewport: opts.viewport });
}

/* ---------------- Browser-Side Evaluation Probes ---------------- */

function probeDeckMeta() {
  const slides = Array.from(document.querySelectorAll('.slide'));
  const hasSlides = slides.length > 0;
  const activeIdx = hasSlides ? Math.max(0, slides.findIndex(s => s.classList.contains('active'))) : 0;

  // 1. Duplicate DOM IDs across entire document
  const idMap = new Map();
  document.querySelectorAll('[id]').forEach(el => {
    const id = el.id;
    if (!id) return;
    if (!idMap.has(id)) idMap.set(id, []);
    const slideEl = el.closest('.slide');
    const slideIdx = slideEl ? slides.indexOf(slideEl) : -1;
    idMap.get(id).push({
      tag: el.tagName.toLowerCase(),
      slide: slideIdx >= 0 ? slideIdx + 1 : null,
    });
  });
  const duplicateIds = [];
  for (const [id, locs] of idMap.entries()) {
    if (locs.length > 1) duplicateIds.push({ id, count: locs.length, locations: locs });
  }

  // 2. Static external CDN / HTTP(S) resource scan (catches lazy/hidden slides too)
  const externalRefs = [];
  const isExternalUrl = val => typeof val === 'string' && /^(https?:)?\/\//i.test(val.trim());
  const pushRef = (url, tag, attr) => {
    const clean = url.trim();
    if (!externalRefs.some(r => r.url === clean && r.tag === tag)) {
      externalRefs.push({ url: clean, tag, attr });
    }
  };

  document.querySelectorAll('img[src], script[src], iframe[src], video[src], audio[src], source[src], embed[src]').forEach(el => {
    const src = el.getAttribute('src');
    if (isExternalUrl(src)) pushRef(src, el.tagName.toLowerCase(), 'src');
  });
  document.querySelectorAll('object[data]').forEach(el => {
    const data = el.getAttribute('data');
    if (isExternalUrl(data)) pushRef(data, 'object', 'data');
  });
  document.querySelectorAll('link[href]').forEach(el => {
    const rel = (el.getAttribute('rel') || '').toLowerCase();
    const href = el.getAttribute('href');
    if (isExternalUrl(href) && /(stylesheet|icon|preload|prefetch|modulepreload|font|manifest)/.test(rel)) {
      pushRef(href, `link[rel="${rel}"]`, 'href');
    }
  });
  const cssUrlRe = /url\(\s*['"]?((?:https?:)?\/\/[^'")\s]+)['"]?\s*\)/gi;
  const cssImportRe = /@import\s+(?:url\(\s*)?['"]?((?:https?:)?\/\/[^'")\s;]+)['"]?\)?/gi;
  document.querySelectorAll('style').forEach(st => {
    const text = st.textContent || '';
    for (const m of text.matchAll(cssUrlRe)) pushRef(m[1], 'style', 'url()');
    for (const m of text.matchAll(cssImportRe)) pushRef(m[1], 'style', '@import');
  });
  document.querySelectorAll('[style]').forEach(el => {
    const text = el.getAttribute('style') || '';
    for (const m of text.matchAll(cssUrlRe)) pushRef(m[1], el.tagName.toLowerCase(), 'style');
  });

  // 3. Global broken image scan (covers hidden slides too)
  const allImages = Array.from(document.querySelectorAll('img')).map((img, i) => {
    const slideEl = img.closest('.slide');
    const slideIdx = slideEl ? slides.indexOf(slideEl) : -1;
    return {
      index: i,
      slide: slideIdx >= 0 ? slideIdx + 1 : null,
      alt: img.getAttribute('alt') || '',
      srcPreview: (img.getAttribute('src') || '').slice(0, 80),
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
    };
  });

  return {
    title: document.title || '',
    hasSlides,
    slideCount: hasSlides ? slides.length : 1,
    activeIdx,
    duplicateIds,
    externalRefs,
    allImages,
  };
}

async function probeActiveSlide(expectedIdx, maxChars, maxVoidRatio = 0.36) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const slides = Array.from(document.querySelectorAll('.slide'));
  const hasSlides = slides.length > 0;
  const activeIdx = hasSlides ? slides.findIndex(s => s.classList.contains('active')) : 0;
  const root = hasSlides ? (slides[activeIdx >= 0 ? activeIdx : expectedIdx] || slides[0]) : document.body;

  // Wait briefly for any image decoding on current slide
  const slideImgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(slideImgs.map(img => (img.decode ? img.decode().catch(() => {}) : Promise.resolve())));

  // 1. Visible text density on active slide
  const isVisuallyHiddenEl = el => {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden) return true;
    if (el.matches('.pager, .cue-badge, .progress-bar, script, style, noscript')) return true;
    const cs = getComputedStyle(el);
    return cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0;
  };
  const isHiddenEl = el => {
    if (!el || el.nodeType !== 1) return false;
    if (el.getAttribute('aria-hidden') === 'true') return true;
    return isVisuallyHiddenEl(el);
  };

  let rawText = '';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      let cur = node.parentElement;
      while (cur && cur !== root.parentElement) {
        if (isHiddenEl(cur)) return NodeFilter.FILTER_REJECT;
        cur = cur.parentElement;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let tn;
  while ((tn = walker.nextNode())) {
    rawText += ' ' + tn.nodeValue;
  }
  const normalizedText = rawText.replace(/\s+/g, ' ').trim();
  const visibleChars = normalizedText.replace(/\s+/g, '').length;
  const cueText = hasSlides ? (root.getAttribute('data-cue') || '').trim() : '';

  // 2. Overflow & viewport clipping checks
  const overflowIssues = [];
  const docEl = document.documentElement;
  if (docEl.scrollWidth > vw + 2) {
    overflowIssues.push({ scope: 'document', axis: 'horizontal', scroll: docEl.scrollWidth, client: vw });
  }
  if (docEl.scrollHeight > vh + 2) {
    overflowIssues.push({ scope: 'document', axis: 'vertical', scroll: docEl.scrollHeight, client: vh });
  }

  if (root !== document.body) {
    if (root.scrollWidth > root.clientWidth + 2) {
      overflowIssues.push({ scope: root.id || 'slide', axis: 'horizontal', scroll: root.scrollWidth, client: root.clientWidth });
    }
    if (root.scrollHeight > root.clientHeight + 2) {
      overflowIssues.push({ scope: root.id || 'slide', axis: 'vertical', scroll: root.scrollHeight, client: root.clientHeight });
    }
  }

  // Check visible elements inside active slide for viewport clipping or internal box overflow
  const elements = Array.from(root.querySelectorAll('*'));
  for (const el of elements) {
    // Skip SVG internal shapes (check the outer <svg> box instead)
    if (el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg') continue;
    if (isHiddenEl(el)) continue;
    let hiddenAncestor = false;
    let p = el.parentElement;
    while (p && p !== root) {
      if (isHiddenEl(p)) { hiddenAncestor = true; break; }
      p = p.parentElement;
    }
    if (hiddenAncestor) continue;

    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;

    const tagDesc = el.tagName.toLowerCase() + (el.id ? `#${el.id}` : el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '');

    if (r.right > vw + 3 || r.left < -3) {
      overflowIssues.push({
        scope: tagDesc,
        axis: 'horizontal-clip',
        left: Math.round(r.left),
        right: Math.round(r.right),
        viewportWidth: vw,
      });
    }
    if (r.bottom > vh + 3 || r.top < -3) {
      overflowIssues.push({
        scope: tagDesc,
        axis: 'vertical-clip',
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        viewportHeight: vh,
      });
    }

    const cs = getComputedStyle(el);
    const clipsX = ['hidden', 'clip', 'auto', 'scroll'].includes(cs.overflowX);
    const clipsY = ['hidden', 'clip', 'auto', 'scroll'].includes(cs.overflowY);
    const isEllipsis = cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap';
    if (clipsX && !isEllipsis && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 4) {
      overflowIssues.push({
        scope: tagDesc,
        axis: 'inner-horizontal',
        scroll: el.scrollWidth,
        client: el.clientWidth,
      });
    }
    if (clipsY && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 4) {
      overflowIssues.push({
        scope: tagDesc,
        axis: 'inner-vertical',
        scroll: el.scrollHeight,
        client: el.clientHeight,
      });
    }
  }

  // Deduplicate similar overflow issues to keep output concise
  const uniqueOverflow = [];
  const seenOv = new Set();
  for (const item of overflowIssues) {
    const key = `${item.scope}|${item.axis}`;
    if (!seenOv.has(key)) {
      seenOv.add(key);
      uniqueOverflow.push(item);
    }
  }

  // 3. Broken images on active slide
  const brokenImages = slideImgs
    .filter(img => !img.complete || img.naturalWidth === 0 || img.naturalHeight === 0)
    .map(img => ({
      alt: img.getAttribute('alt') || '',
      srcPreview: (img.getAttribute('src') || '').slice(0, 80),
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
    }));

  // 4. Inactive slide interactive controls exposed to pointer/viewport
  const exposedInactiveControls = [];
  if (hasSlides && slides.length > 1) {
    const selector = 'button, a[href], input, select, textarea, [role="button"], [onclick], [tabindex]:not([tabindex="-1"])';
    slides.forEach((s, idx) => {
      if (idx === activeIdx) return;
      const slideCs = getComputedStyle(s);
      if (slideCs.display === 'none' || slideCs.visibility === 'hidden') return;
      s.querySelectorAll(selector).forEach(ctrl => {
        if (ctrl.disabled || ctrl.closest('[inert]')) return;
        const cs = getComputedStyle(ctrl);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') return;
        const rect = ctrl.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return;
        const inViewport = rect.right > 0 && rect.left < vw && rect.bottom > 0 && rect.top < vh;
        if (inViewport) {
          const cx = Math.min(vw - 1, Math.max(1, rect.left + rect.width / 2));
          const cy = Math.min(vh - 1, Math.max(1, rect.top + rect.height / 2));
          const topHit = document.elementFromPoint(cx, cy);
          const interceptsClick = topHit === ctrl || ctrl.contains(topHit);
          exposedInactiveControls.push({
            inactiveSlide: idx + 1,
            control: ctrl.tagName.toLowerCase() + (ctrl.id ? `#${ctrl.id}` : '') + (ctrl.textContent ? ` "${ctrl.textContent.trim().slice(0, 24)}"` : ''),
            pointerEvents: cs.pointerEvents,
            interceptsClick,
          });
        }
      });
    });
  }

  // 5. Controlled click probe on active slide to detect cross-slide DOM mutation / bleed
  const crossSlideBleeds = [];
  if (hasSlides && slides.length > 1) {
    const inactiveSlides = slides.map((s, idx) => ({ el: s, idx })).filter(x => x.idx !== activeIdx);
    const controls = Array.from(root.querySelectorAll('button, [role="button"], input[type="range"], input[type="checkbox"], input[type="radio"]'))
      .filter(el => {
        if (el.disabled || isHiddenEl(el)) return false;
        if (el.closest('.pager')) return false;
        if (['prevSlideBtn', 'nextSlideBtn', 'replaySlideBtn'].includes(el.id)) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .slice(0, 8);

    for (const ctrl of controls) {
      const mutationsBySlide = new Map();
      const observers = inactiveSlides.map(({ el, idx }) => {
        const obs = new MutationObserver(records => {
          if (!records.length) return;
          if (!mutationsBySlide.has(idx)) mutationsBySlide.set(idx, []);
          const bucket = mutationsBySlide.get(idx);
          for (const rec of records) {
            if (bucket.length < 6) {
              const targetTag = rec.target.nodeType === 1
                ? rec.target.tagName.toLowerCase() + (rec.target.id ? `#${rec.target.id}` : '')
                : '#text';
              bucket.push(`${rec.type}:${rec.attributeName || targetTag}`);
            }
          }
        });
        obs.observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
        return obs;
      });

      const beforeActive = slides.findIndex(s => s.classList.contains('active'));
      try {
        if (ctrl.tagName === 'INPUT' && ctrl.type === 'range') {
          const min = Number(ctrl.min || 0);
          const max = Number(ctrl.max || 100);
          const curVal = Number(ctrl.value || min);
          ctrl.value = String(curVal === max ? min : max);
          ctrl.dispatchEvent(new Event('input', { bubbles: true }));
          ctrl.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          ctrl.click();
        }
      } catch {
        // runtime errors are captured via pageerror listener
      }

      await new Promise(r => setTimeout(r, 70));
      observers.forEach(obs => obs.disconnect());

      const afterActive = slides.findIndex(s => s.classList.contains('active'));
      const ctrlLabel = ctrl.tagName.toLowerCase() + (ctrl.id ? `#${ctrl.id}` : '') + (ctrl.textContent ? ` "${ctrl.textContent.trim().slice(0, 24)}"` : '');

      if (afterActive !== beforeActive) {
        crossSlideBleeds.push({
          triggerControl: ctrlLabel,
          kind: 'unexpected-slide-switch',
          fromSlide: beforeActive + 1,
          toSlide: afterActive + 1,
        });
        // Restore active slide so remaining checks stay on the expected slide
        slides.forEach((s, i) => s.classList.toggle('active', i === beforeActive));
      }

      for (const [affectedIdx, details] of mutationsBySlide.entries()) {
        crossSlideBleeds.push({
          triggerControl: ctrlLabel,
          kind: 'inactive-slide-dom-mutated',
          affectedSlide: affectedIdx + 1,
          mutations: details,
        });
      }
    }
  }

  // 6. Optional parallax stage ([data-parallax-stage] / .px-stage-wrap) integrity & clip overflow
  const parallaxIssues = [];
  const parallaxStages = Array.from(root.querySelectorAll('[data-parallax-stage], .px-stage-wrap'));
  if (parallaxStages.length > 0) {
    const seenPx = new Set();
    const pushPx = issue => {
      const key = `${issue.stage}|${issue.kind}|${issue.target || ''}`;
      if (!seenPx.has(key)) {
        seenPx.add(key);
        parallaxIssues.push(issue);
      }
    };

    for (const stage of parallaxStages) {
      if (isHiddenEl(stage)) continue;
      const stageName = stage.getAttribute('data-parallax-stage');
      const stageDesc = stage.tagName.toLowerCase() +
        (stage.id ? `#${stage.id}` : stageName ? `[data-parallax-stage="${stageName}"]` : '.px-stage-wrap');
      const sr = stage.getBoundingClientRect();

      if (sr.width < 10 || sr.height < 10) {
        pushPx({
          stage: stageDesc,
          kind: 'collapsed-stage',
          message: `${stageDesc} collapsed to ${Math.round(sr.width)}x${Math.round(sr.height)}px`,
        });
        continue;
      }

      const stageImgs = Array.from(stage.querySelectorAll('img'));
      if (stageImgs.length === 0) {
        pushPx({
          stage: stageDesc,
          kind: 'missing-layers',
          message: `${stageDesc} contains 0 <img> layers`,
        });
      }

      for (const img of stageImgs) {
        const layerLabel = img.getAttribute('data-layer') || img.getAttribute('alt') || 'img';
        if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
          pushPx({
            stage: stageDesc,
            kind: 'broken-layer-image',
            target: layerLabel,
            message: `${stageDesc} layer "${layerLabel}" failed to load (naturalWidth=${img.naturalWidth})`,
          });
          continue;
        }
        if (!isHiddenEl(img)) {
          const ir = img.getBoundingClientRect();
          if (ir.width < 1 || ir.height < 1) {
            pushPx({
              stage: stageDesc,
              kind: 'zero-size-layer',
              target: layerLabel,
              message: `${stageDesc} visible layer "${layerLabel}" rendered at 0px`,
            });
          }
        }
      }

      // Check internal scroll/clipping overflow inside stage container
      if (stage.clientWidth > 0 && stage.scrollWidth > stage.clientWidth + 4) {
        pushPx({
          stage: stageDesc,
          kind: 'stage-clip-overflow',
          target: 'horizontal',
          scroll: stage.scrollWidth,
          client: stage.clientWidth,
          message: `${stageDesc} internal horizontal overflow (scrollWidth=${stage.scrollWidth} > clientWidth=${stage.clientWidth})`,
        });
      }
      if (stage.clientHeight > 0 && stage.scrollHeight > stage.clientHeight + 4) {
        pushPx({
          stage: stageDesc,
          kind: 'stage-clip-overflow',
          target: 'vertical',
          scroll: stage.scrollHeight,
          client: stage.clientHeight,
          message: `${stageDesc} internal vertical overflow (scrollHeight=${stage.scrollHeight} > clientHeight=${stage.clientHeight})`,
        });
      }

      // Check visible parallax layers / HUDs / direct decorative overlays extending past the stage box
      const stageChildSet = new Set([
        ...Array.from(stage.children),
        ...Array.from(stage.querySelectorAll('.px-layer, [data-depth], img, .px-hud')),
      ]);
      for (const child of stageChildSet) {
        if (isVisuallyHiddenEl(child)) continue;
        const cr = child.getBoundingClientRect();
        if (cr.width < 1 || cr.height < 1) continue;
        const childLabel = child.getAttribute('data-layer') ||
          (child.id ? `#${child.id}` : child.className && typeof child.className === 'string'
            ? `.${child.className.trim().split(/\s+/).slice(0, 2).join('.')}`
            : child.tagName.toLowerCase());
        const outLeft = sr.left - cr.left;
        const outRight = cr.right - sr.right;
        const outTop = sr.top - cr.top;
        const outBottom = cr.bottom - sr.bottom;
        const maxOut = Math.max(outLeft, outRight, outTop, outBottom);
        if (maxOut > 4) {
          pushPx({
            stage: stageDesc,
            kind: 'layer-clip-overflow',
            target: childLabel,
            overflowPx: Math.round(maxOut),
            message: `${stageDesc} child "${childLabel}" overflows container bounds by ${Math.round(maxOut)}px`,
          });
        }
      }
    }
  }

  // 7. Key readable element & sibling content block collision detection (red blocker [overlap])
  const overlapIssues = [];
  {
    const MIN_OVERLAP_PX = 6;
    const describeEl = el => {
      const tag = el.tagName.toLowerCase();
      if (el.id) return `${tag}#${el.id}`;
      const cls = el.className && typeof el.className === 'string'
        ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.')
        : '';
      return cls ? `${tag}.${cls}` : tag;
    };

    const isTransparentColor = color => {
      if (!color || color === 'transparent') return true;
      const m = color.match(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/i);
      if (m && m[1] !== undefined) return parseFloat(m[1]) <= 0.01;
      return false;
    };

    const hasVisibleBox = (el, cs) => {
      if (!isTransparentColor(cs.backgroundColor)) return true;
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return true;
      if (cs.boxShadow && cs.boxShadow !== 'none') return true;
      const sides = [
        [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor],
        [cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor],
        [cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor],
        [cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor],
      ];
      return sides.some(([w, st, col]) => parseFloat(w) > 0 && st !== 'none' && !isTransparentColor(col));
    };

    const hasHiddenOrDecorativeAncestor = el => {
      if (isHiddenEl(el)) return true;
      let cur = el.parentElement;
      while (cur && cur !== root.parentElement) {
        if (isHiddenEl(cur)) return true;
        cur = cur.parentElement;
      }
      return false;
    };

    const isInlineHeadingDecorationSvg = el => {
      if (!(el instanceof SVGElement) || el.tagName.toLowerCase() !== 'svg') return false;
      if (el.closest('h1, h2, h3, h4, p, button, a, span, em, strong, label')) return true;
      const r = el.getBoundingClientRect();
      return r.width <= 36 && r.height <= 36;
    };

    const getTextLineRects = el => {
      const rects = [];
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          let cur = node.parentElement;
          while (cur && cur !== el) {
            if (isHiddenEl(cur)) return NodeFilter.FILTER_REJECT;
            cur = cur.parentElement;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let node;
      while ((node = tw.nextNode())) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
          if (r.width >= 2 && r.height >= 2) {
            rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
          }
        }
      }
      return rects;
    };

    const getElementVisualRects = (el, isGenericWrapper) => {
      const cs = getComputedStyle(el);
      const tag = el.tagName.toLowerCase();
      const isReplacedOrControl = ['img', 'svg', 'table', 'canvas', 'video', 'button', 'input', 'select', 'textarea'].includes(tag);
      const isBadgeLike = el.matches('[class*="badge"], [class*="pill"], [class*="chip"], [class*="tag"], .px-hud, .prompt-card, .px-stage-wrap, [data-parallax-stage]');
      if (isReplacedOrControl || isBadgeLike || hasVisibleBox(el, cs)) {
        const r = el.getBoundingClientRect();
        return r.width >= 4 && r.height >= 4
          ? [{ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }]
          : [];
      }
      // Transparent text/heading block: use tight per-line text rects + visible styled inline children
      if (!isGenericWrapper || el.matches('h1, h2, h3, h4, p, .csub, .cap, .head-main')) {
        const lineRects = getTextLineRects(el);
        for (const child of el.querySelectorAll('span, em, strong, mark, code, a')) {
          if (isHiddenEl(child)) continue;
          const ccs = getComputedStyle(child);
          if (hasVisibleBox(child, ccs)) {
            const cr = child.getBoundingClientRect();
            if (cr.width >= 4 && cr.height >= 4) {
              lineRects.push({ left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, width: cr.width, height: cr.height });
            }
          }
        }
        if (lineRects.length > 0) return lineRects;
      }
      // Transparent generic layout wrapper: union of its visible content boxes
      const innerRects = getTextLineRects(el);
      for (const child of el.querySelectorAll('img, svg, table, button, input, select, textarea, [class*="card"], [class*="badge"], [class*="pill"], [class*="chip"]')) {
        if (hasHiddenOrDecorativeAncestor(child)) continue;
        if (isInlineHeadingDecorationSvg(child)) continue;
        const cr = child.getBoundingClientRect();
        if (cr.width >= 4 && cr.height >= 4) {
          innerRects.push({ left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, width: cr.width, height: cr.height });
        }
      }
      if (innerRects.length === 0) return [];
      let minL = Infinity, minT = Infinity, maxR = -Infinity, maxB = -Infinity;
      for (const r of innerRects) {
        if (r.left < minL) minL = r.left;
        if (r.top < minT) minT = r.top;
        if (r.right > maxR) maxR = r.right;
        if (r.bottom > maxB) maxB = r.bottom;
      }
      return [{ left: minL, top: minT, right: maxR, bottom: maxB, width: maxR - minL, height: maxB - minT }];
    };

    const keySelector = [
      'h1', 'h2', 'h3', '.head-main',
      'button', 'a[href]', '[role="button"]',
      '[class*="badge"]', '[class*="pill"]', '[class*="chip"]', '[class*="tag"]',
      '.px-hud', 'table', 'img', 'svg',
      '.prompt-card', '.px-stage-wrap', '[data-parallax-stage]',
      '.cmp-col', '.proof-frame', '.proof-notes', '.sim-stage', '.chart',
    ].join(',');

    const keyElements = [];
    const seenKey = new Set();
    const addCandidate = (el, isGenericWrapper = false) => {
      if (!el || el === root || seenKey.has(el)) return;
      if (el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg') return;
      if (el.hasAttribute('data-qa-ignore-overlap')) return;
      if (hasHiddenOrDecorativeAncestor(el)) return;
      if (isInlineHeadingDecorationSvg(el)) return;
      const br = el.getBoundingClientRect();
      if (br.width < 4 || br.height < 4) return;
      const rects = getElementVisualRects(el, isGenericWrapper);
      if (rects.length === 0) return;
      seenKey.add(el);
      keyElements.push({
        el,
        desc: describeEl(el),
        rects,
        stage: el.closest('[data-parallax-stage], .px-stage-wrap'),
        isHeading: el.matches('h1, h2, h3, .head-main'),
        isMedia: ['img', 'video', 'canvas', 'picture'].includes(el.tagName.toLowerCase()),
        position: getComputedStyle(el).position,
      });
    };

    for (const el of root.querySelectorAll(keySelector)) {
      addCandidate(el, false);
    }

    // Collect sibling pairs of major layout containers (e.g. .slide-inner children, flex/grid columns)
    const siblingPairs = [];
    const layoutRoots = new Set();
    const slideInner = root.querySelector('.slide-inner');
    if (slideInner) layoutRoots.add(slideInner);
    else layoutRoots.add(root);
    for (const el of root.querySelectorAll('div, section, header, article, aside, main, nav, ul, ol')) {
      if (hasHiddenOrDecorativeAncestor(el)) continue;
      if (el.closest('[data-parallax-stage], .px-stage-wrap')) continue;
      const cs = getComputedStyle(el);
      if (cs.display.includes('flex') || cs.display.includes('grid')) {
        layoutRoots.add(el);
      }
    }

    const elemMetaMap = new Map();
    for (const item of keyElements) elemMetaMap.set(item.el, item);

    for (const container of layoutRoots) {
      const children = Array.from(container.children).filter(ch => {
        if (ch instanceof SVGElement && ch.tagName.toLowerCase() !== 'svg') return false;
        if (ch.hasAttribute('data-qa-ignore-overlap')) return false;
        if (hasHiddenOrDecorativeAncestor(ch)) return false;
        if (isInlineHeadingDecorationSvg(ch)) return false;
        const r = ch.getBoundingClientRect();
        return r.width >= 20 && r.height >= 12;
      });
      if (children.length < 2) continue;
      for (const ch of children) {
        if (!elemMetaMap.has(ch)) {
          addCandidate(ch, true);
          const added = keyElements[keyElements.length - 1];
          if (added && added.el === ch) elemMetaMap.set(ch, added);
        }
      }
      for (let aIdx = 0; aIdx < children.length; aIdx++) {
        for (let bIdx = aIdx + 1; bIdx < children.length; bIdx++) {
          const ma = elemMetaMap.get(children[aIdx]);
          const mb = elemMetaMap.get(children[bIdx]);
          if (ma && mb) siblingPairs.push([ma, mb]);
        }
      }
    }

    const isIntentionalMediaPinOverlay = (a, b) => {
      // Allow positioned annotation pins/markers sitting on top of an <img> inside a media frame (e.g. .proof-frame)
      if (a.isHeading || b.isHeading) return false;
      const check = (media, overlay) => {
        if (!media.isMedia) return false;
        if (overlay.position !== 'absolute') return false;
        const parent = media.el.parentElement;
        return Boolean(parent && parent.contains(overlay.el));
      };
      return check(a, b) || check(b, a);
    };

    const rawCollisions = [];
    const testedPairs = new Set();
    const checkPair = (a, b) => {
      if (a.el === b.el) return;
      if (a.el.contains(b.el) || b.el.contains(a.el)) return;
      if (a.stage && a.stage === b.stage) return;
      if (isIntentionalMediaPinOverlay(a, b)) return;

      const idxA = keyElements.indexOf(a);
      const idxB = keyElements.indexOf(b);
      const pairKey = idxA < idxB ? `${idxA}:${idxB}` : `${idxB}:${idxA}`;
      if (testedPairs.has(pairKey)) return;
      testedPairs.add(pairKey);

      let bestW = 0;
      let bestH = 0;
      let bestArea = 0;
      let bestRect = null;
      for (const ra of a.rects) {
        for (const rb of b.rects) {
          const iw = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
          const ih = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
          if (iw >= MIN_OVERLAP_PX && ih >= MIN_OVERLAP_PX) {
            const area = iw * ih;
            if (area > bestArea) {
              bestArea = area;
              bestW = iw;
              bestH = ih;
              bestRect = {
                left: Math.round(Math.max(ra.left, rb.left)),
                top: Math.round(Math.max(ra.top, rb.top)),
                width: Math.round(iw),
                height: Math.round(ih),
              };
            }
          }
        }
      }
      if (bestArea > 0) {
        rawCollisions.push({
          aEl: a.el,
          bEl: b.el,
          aDesc: a.desc,
          bDesc: b.desc,
          overlapWidth: Math.round(bestW),
          overlapHeight: Math.round(bestH),
          overlapArea: Math.round(bestArea),
          intersection: bestRect,
        });
      }
    };

    // Check all key readable/interactive element pairs
    for (let i = 0; i < keyElements.length; i++) {
      for (let j = i + 1; j < keyElements.length; j++) {
        checkPair(keyElements[i], keyElements[j]);
      }
    }
    // Also check collected sibling pairs (deduped via testedPairs)
    for (const [a, b] of siblingPairs) {
      checkPair(a, b);
    }

    // Prune coarser ancestor collisions when a more specific descendant collision exists
    const pruned = rawCollisions.filter((c, idx) => {
      return !rawCollisions.some((other, oIdx) => {
        if (idx === oIdx) return false;
        const aContains = c.aEl === other.aEl || c.aEl.contains(other.aEl);
        const bContains = c.bEl === other.bEl || c.bEl.contains(other.bEl);
        const aContainsCross = c.aEl === other.bEl || c.aEl.contains(other.bEl);
        const bContainsCross = c.bEl === other.aEl || c.bEl.contains(other.aEl);
        const strictDirect = aContains && bContains && (c.aEl !== other.aEl || c.bEl !== other.bEl);
        const strictCross = aContainsCross && bContainsCross && (c.aEl !== other.bEl || c.bEl !== other.aEl);
        return strictDirect || strictCross;
      });
    });

    for (const col of pruned) {
      overlapIssues.push({
        elementA: col.aDesc,
        elementB: col.bDesc,
        overlapWidth: col.overlapWidth,
        overlapHeight: col.overlapHeight,
        overlapArea: col.overlapArea,
        intersection: col.intersection,
        message: `${col.aDesc} overlaps ${col.bDesc} by ${col.overlapWidth}x${col.overlapHeight}px`,
      });
    }
  }

  // 8. Abnormal large middle blank void detection (yellow warning [dead_void], non-blocking)
  let voidIssue = null;
  if (maxVoidRatio > 0) {
    const rootRect = root.getBoundingClientRect();
    const rootCs = getComputedStyle(root);
    const padTop = parseFloat(rootCs.paddingTop) || 0;
    const padBottom = parseFloat(rootCs.paddingBottom) || 0;
    let usableTop = Math.max(0, rootRect.top + padTop);
    let usableBottom = Math.min(vh, rootRect.bottom - padBottom);
    if (usableBottom - usableTop < 120) {
      usableTop = 0;
      usableBottom = vh;
    }
    const usableH = usableBottom - usableTop;

    const intervals = [];
    const pushInterval = (top, bottom) => {
      const t = Math.max(usableTop, top);
      const b = Math.min(usableBottom, bottom);
      if (b - t >= 2) intervals.push([t, b]);
    };

    const hasHiddenAncestor = el => {
      if (isHiddenEl(el)) return true;
      let cur = el.parentElement;
      while (cur && cur !== root.parentElement) {
        if (isHiddenEl(cur)) return true;
        cur = cur.parentElement;
      }
      return false;
    };

    // Visible text nodes
    const textWalker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        let cur = node.parentElement;
        while (cur && cur !== root.parentElement) {
          if (isHiddenEl(cur)) return NodeFilter.FILTER_REJECT;
          cur = cur.parentElement;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let textNode;
    while ((textNode = textWalker.nextNode())) {
      const range = document.createRange();
      range.selectNodeContents(textNode);
      for (const r of range.getClientRects()) {
        if (r.width >= 2 && r.height >= 2) pushInterval(r.top, r.bottom);
      }
    }

    // Visible leaf graphic/media/control/styled-leaf elements
    for (const el of root.querySelectorAll('img, canvas, video, svg, button, input, select, textarea, td, th, hr, div, span, li, i')) {
      if (el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg') continue;
      if (hasHiddenAncestor(el)) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === 'svg') {
        const shapes = el.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line, text, image');
        let anyShape = false;
        for (const sh of shapes) {
          const scs = getComputedStyle(sh);
          if (scs.display === 'none' || scs.visibility === 'hidden' || parseFloat(scs.opacity) === 0) continue;
          const sr = sh.getBoundingClientRect();
          if (sr.width >= 2 && sr.height >= 2) {
            pushInterval(sr.top, sr.bottom);
            anyShape = true;
          }
        }
        if (!anyShape) continue;
        continue;
      }
      if (['img', 'canvas', 'video', 'button', 'input', 'select', 'textarea', 'td', 'th', 'hr'].includes(tag)) {
        const r = el.getBoundingClientRect();
        if (r.width >= 2 && r.height >= 2) pushInterval(r.top, r.bottom);
        continue;
      }
      // Styled leaf element (no element children, has visible background/border)
      if (el.children.length === 0) {
        const cs = getComputedStyle(el);
        const bg = cs.backgroundColor;
        const hasBg = bg && bg !== 'transparent' && !/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)/i.test(bg);
        const hasBgImg = cs.backgroundImage && cs.backgroundImage !== 'none';
        const hasBorder = (parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0 || parseFloat(cs.borderRightWidth) > 0);
        if (hasBg || hasBgImg || hasBorder) {
          const r = el.getBoundingClientRect();
          if (r.width >= 4 && r.height >= 4) pushInterval(r.top, r.bottom);
        }
      }
    }

    if (intervals.length === 0) {
      voidIssue = {
        kind: 'empty-slide',
        gapPx: Math.round(usableH),
        gapRatio: 1,
        threshold: maxVoidRatio,
        coveredRatio: 0,
        message: `usable area has 0 visible leaf content blocks (100% blank)`,
      };
    } else {
      intervals.sort((a, b) => a[0] - b[0]);
      const merged = [intervals[0].slice()];
      for (let k = 1; k < intervals.length; k++) {
        const prev = merged[merged.length - 1];
        const cur = intervals[k];
        if (cur[0] <= prev[1] + 1) {
          if (cur[1] > prev[1]) prev[1] = cur[1];
        } else {
          merged.push(cur.slice());
        }
      }

      const coveredH = merged.reduce((acc, [t, b]) => acc + (b - t), 0);
      const coveredRatio = coveredH / usableH;

      // Case A: Continuous empty band strictly between upper content and lower content
      let bestGap = 0;
      let bestStart = 0;
      let bestEnd = 0;
      for (let k = 0; k < merged.length - 1; k++) {
        const g = merged[k + 1][0] - merged[k][1];
        if (g > bestGap) {
          bestGap = g;
          bestStart = merged[k][1];
          bestEnd = merged[k + 1][0];
        }
      }
      const middleRatio = bestGap / usableH;
      if (middleRatio >= maxVoidRatio) {
        voidIssue = {
          kind: 'middle-void',
          gapPx: Math.round(bestGap),
          gapRatio: Number(middleRatio.toFixed(3)),
          threshold: maxVoidRatio,
          startY: Math.round(bestStart),
          endY: Math.round(bestEnd),
          coveredRatio: Number(coveredRatio.toFixed(3)),
          message: `large empty middle band of ${Math.round(bestGap)}px (${Math.round(middleRatio * 100)}% of usable height, threshold ${Math.round(maxVoidRatio * 100)}%) between y=${Math.round(bestStart)}..${Math.round(bestEnd)}px`,
        };
      } else {
        // Case B: Extreme lopsided empty canvas (content pinned to one edge with >65% continuous empty body & very low coverage)
        const topGap = merged[0][0] - usableTop;
        const bottomGap = usableBottom - merged[merged.length - 1][1];
        const topRatio = topGap / usableH;
        const bottomRatio = bottomGap / usableH;
        const lopsidedThresh = Math.max(0.65, maxVoidRatio + 0.25);
        if (coveredRatio < 0.18 && bottomRatio >= lopsidedThresh && topRatio < 0.18) {
          voidIssue = {
            kind: 'low-coverage-void',
            gapPx: Math.round(bottomGap),
            gapRatio: Number(bottomRatio.toFixed(3)),
            threshold: Number(lopsidedThresh.toFixed(2)),
            startY: Math.round(merged[merged.length - 1][1]),
            endY: Math.round(usableBottom),
            coveredRatio: Number(coveredRatio.toFixed(3)),
            message: `low vertical coverage (${Math.round(coveredRatio * 100)}%) with ${Math.round(bottomGap)}px (${Math.round(bottomRatio * 100)}%) continuous empty space below top content`,
          };
        } else if (coveredRatio < 0.18 && topRatio >= lopsidedThresh && bottomRatio < 0.18) {
          voidIssue = {
            kind: 'low-coverage-void',
            gapPx: Math.round(topGap),
            gapRatio: Number(topRatio.toFixed(3)),
            threshold: Number(lopsidedThresh.toFixed(2)),
            startY: Math.round(usableTop),
            endY: Math.round(merged[0][0]),
            coveredRatio: Number(coveredRatio.toFixed(3)),
            message: `low vertical coverage (${Math.round(coveredRatio * 100)}%) with ${Math.round(topGap)}px (${Math.round(topRatio * 100)}%) continuous empty space above bottom content`,
          };
        }
      }
    }
  }

  return {
    slideIndex: expectedIdx + 1,
    activeSlideIndex: activeIdx + 1,
    slideId: root.id || `slide-${expectedIdx + 1}`,
    cueText,
    visibleChars,
    densityExceeded: visibleChars > maxChars,
    overflowIssues: uniqueOverflow.slice(0, 12),
    overlapIssues: overlapIssues.slice(0, 12),
    voidIssue,
    brokenImages,
    exposedInactiveControls: exposedInactiveControls.slice(0, 12),
    crossSlideBleeds: crossSlideBleeds.slice(0, 12),
    parallaxStageCount: parallaxStages.length,
    parallaxIssues: parallaxIssues.slice(0, 12),
  };
}

function scanInlineImages(filePath, maxInlineImageKb) {
  const html = fs.readFileSync(filePath, 'utf8');
  const re = /"(data:image\/[^"]+)"|'(data:image\/[^']+)'|`(data:image\/[^`]+)`|url\(\s*(data:image\/[^)'"\s]+)\s*\)/gi;
  let count = 0;
  let totalBytes = 0;
  for (const m of html.matchAll(re)) {
    const uri = m[1] || m[2] || m[3] || m[4] || '';
    if (!uri) continue;
    count += 1;
    totalBytes += Buffer.byteLength(uri, 'utf8');
  }
  const kb = Number((totalBytes / 1024).toFixed(2));
  return {
    count,
    bytes: totalBytes,
    kb,
    maxKb: maxInlineImageKb,
    exceeded: kb > maxInlineImageKb,
  };
}

function verifyPngFile(filePath) {
  if (!fs.existsSync(filePath)) return { ok: false, bytes: 0 };
  const buf = fs.readFileSync(filePath);
  const validPng = buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  return { ok: validPng, bytes: buf.length };
}

function formatSlideMetricsLines(slides, maxChars, indent = '  ') {
  const lines = [];
  for (const s of slides) {
    const flags = [];
    if (s.overflowIssues.length) flags.push(`RED:overflow(${s.overflowIssues.length})`);
    if (s.overlapIssues && s.overlapIssues.length) flags.push(`RED:overlap(${s.overlapIssues.length})`);
    if (s.brokenImages.length) flags.push(`RED:broken_img(${s.brokenImages.length})`);
    if (s.exposedInactiveControls.length) flags.push(`RED:exposed_ctrl(${s.exposedInactiveControls.length})`);
    if (s.crossSlideBleeds.length) flags.push(`RED:cross_slide(${s.crossSlideBleeds.length})`);
    if (s.parallaxIssues && s.parallaxIssues.length) flags.push(`RED:parallax(${s.parallaxIssues.length})`);
    if (s.densityExceeded) flags.push(`WARN:dense(${s.visibleChars}>${maxChars})`);
    if (s.voidIssue) flags.push(`WARN:dead_void(${Math.round(s.voidIssue.gapRatio * 100)}%)`);
    const badge = flags.length ? flags.join(', ') : 'OK';
    lines.push(
      `${indent}Slide ${String(s.slideIndex).padStart(2, '0')} [${s.slideId}] chars=${s.visibleChars}` +
      ` | mid=${path.basename(s.screenshots.mid)} | end=${path.basename(s.screenshots.end)} | ${badge}`
    );
  }
  return lines;
}

function formatTerminalReport(report) {
  const lines = [];
  const multi = Array.isArray(report.viewportReports) && report.viewportReports.length > 1;
  lines.push('');
  lines.push(`=== Explainer Notebook QA Report ===`);
  lines.push(`File     : ${report.file}`);
  if (multi) {
    lines.push(`Viewports: ${report.viewports.map(formatViewport).join(', ')} | Engine: ${report.engine}`);
  } else {
    lines.push(`Viewport : ${formatViewport(report.viewport)} | Engine: ${report.engine}`);
  }
  lines.push(`Slides   : ${report.slideCount} | InlineImg: ${report.inlineImages.kb} KB (${report.inlineImages.count} items, budget ${report.inlineImages.maxKb} KB) | Screenshots: ${report.outDir}`);
  lines.push('');

  if (multi) {
    for (const vr of report.viewportReports) {
      const vpTag = formatViewport(vr.viewport);
      lines.push(`--- Per-Slide Metrics [${vpTag}] (${vr.outDir}) ---`);
      lines.push(...formatSlideMetricsLines(vr.slides, report.maxChars));
      lines.push('');
    }
  } else {
    lines.push('--- Per-Slide Metrics ---');
    lines.push(...formatSlideMetricsLines(report.slides, report.maxChars));
    lines.push('');
  }

  lines.push(`--- Red Blockers (${report.blockers.length}) ---`);
  if (report.blockers.length === 0) {
    lines.push('  [PASS] 0 blockers found.');
  } else {
    for (const b of report.blockers) {
      const vpPrefix = multi && b.viewport ? `[${b.viewport}] ` : '';
      lines.push(`  [FAIL] [${b.category}] ${vpPrefix}${b.message}`);
    }
  }

  lines.push('');
  lines.push(`--- Yellow Warnings (${report.warnings.length}) ---`);
  if (report.warnings.length === 0) {
    lines.push('  [PASS] 0 warnings.');
  } else {
    for (const w of report.warnings) {
      const vpPrefix = multi && w.viewport ? `[${w.viewport}] ` : '';
      lines.push(`  [WARN] [${w.category}] ${vpPrefix}${w.message}`);
    }
  }

  lines.push('');
  lines.push(`Status: ${report.passed ? 'PASS' : 'FAIL'} (exit ${report.exitCode})`);
  lines.push('');
  return lines.join('\n');
}

async function runViewportAudit({ targetPath, opts, viewport, vpOutDir }) {
  fs.mkdirSync(vpOutDir, { recursive: true });
  const vpLabel = formatViewport(viewport);
  const session = await openBrowserSession({ ...opts, viewport });
  try {
    session.setSlideLabel('slide-01');
    await session.goto(pathToFileURL(targetPath).href);

    const meta = await session.evaluate(probeDeckMeta);
    const slideReports = [];

    for (let i = 0; i < meta.slideCount; i++) {
      const label = `slide-${String(i + 1).padStart(2, '0')}`;
      session.setSlideLabel(label);

      if (i > 0) {
        await session.pressKey('ArrowRight');
        // Fallback: if ArrowRight did not advance, try clicking #nextSlideBtn
        const curActive = await session.evaluate(() => {
          const arr = Array.from(document.querySelectorAll('.slide'));
          return arr.findIndex(s => s.classList.contains('active'));
        });
        if (curActive !== i) {
          await session.evaluate(() => {
            const btn = document.getElementById('nextSlideBtn');
            if (btn) btn.click();
          });
        }
      }

      await sleep(opts.midMs);
      const midPath = path.join(vpOutDir, `${label}-mid.png`);
      await session.screenshot(midPath);

      const waitRemain = Math.max(0, opts.endMs - opts.midMs);
      if (waitRemain > 0) await sleep(waitRemain);
      const endPath = path.join(vpOutDir, `${label}-end.png`);
      await session.screenshot(endPath);

      const midCheck = verifyPngFile(midPath);
      const endCheck = verifyPngFile(endPath);

      const slideData = await session.evaluate(probeActiveSlide, i, opts.maxChars, opts.maxVoidRatio);
      slideData.screenshots = {
        mid: midPath,
        midValid: midCheck.ok,
        midBytes: midCheck.bytes,
        end: endPath,
        endValid: endCheck.ok,
        endBytes: endCheck.bytes,
      };
      slideReports.push(slideData);
    }

    const diag = session.getDiagnostics();
    const blockers = [];
    const warnings = [];

    // Aggregate external CDN violations (network + static DOM/CSS)
    const extSeen = new Set();
    for (const req of diag.externalRequests) {
      const key = `${req.url}`;
      if (!extSeen.has(key)) {
        extSeen.add(key);
        blockers.push({
          category: 'external_cdn',
          viewport: vpLabel,
          slide: req.slide,
          message: `Blocked external ${req.resourceType} request (${req.slide}): ${req.url}`,
          detail: req,
        });
      }
    }
    for (const ref of meta.externalRefs) {
      if (!extSeen.has(ref.url)) {
        extSeen.add(ref.url);
        blockers.push({
          category: 'external_cdn',
          viewport: vpLabel,
          docLevelKey: `external_ref|${ref.tag}|${ref.url}`,
          slide: 'document',
          message: `External URL in <${ref.tag}> (${ref.attr}): ${ref.url}`,
          detail: ref,
        });
      }
    }

    // Aggregate console & page errors
    for (const err of [...diag.consoleErrors, ...diag.pageErrors]) {
      blockers.push({
        category: 'console_error',
        viewport: vpLabel,
        slide: err.slide,
        message: `[${err.type}] (${err.slide}): ${err.text}`,
        detail: err,
      });
    }

    // Aggregate duplicate DOM IDs
    for (const dup of meta.duplicateIds) {
      blockers.push({
        category: 'cross_slide',
        viewport: vpLabel,
        docLevelKey: `dup_id|${dup.id}`,
        slide: 'document',
        message: `Duplicate DOM id="#${dup.id}" appears ${dup.count} times (${dup.locations.map(l => `${l.tag}@slide${l.slide ?? '?'}`).join(', ')})`,
        detail: dup,
      });
    }

    // Aggregate per-slide checks
    const brokenSeen = new Set();
    for (const s of slideReports) {
      if (s.densityExceeded) {
        warnings.push({
          category: 'text_density',
          viewport: vpLabel,
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} (${s.slideId}) has ${s.visibleChars} visible chars (threshold: ${opts.maxChars})`,
          detail: { visibleChars: s.visibleChars, maxChars: opts.maxChars },
        });
      }

      if (s.voidIssue) {
        warnings.push({
          category: 'dead_void',
          viewport: vpLabel,
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} (${s.slideId}) ${s.voidIssue.message}`,
          detail: s.voidIssue,
        });
      }

      for (const ov of s.overflowIssues) {
        blockers.push({
          category: 'overflow',
          viewport: vpLabel,
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} (${s.slideId}) ${ov.axis} overflow on ${ov.scope}`,
          detail: ov,
        });
      }

      for (const col of (s.overlapIssues || [])) {
        blockers.push({
          category: 'overlap',
          viewport: vpLabel,
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} (${s.slideId}) ${col.message}`,
          detail: col,
        });
      }

      for (const img of s.brokenImages) {
        const key = `${s.slideIndex}|${img.srcPreview}`;
        if (!brokenSeen.has(key)) {
          brokenSeen.add(key);
          blockers.push({
            category: 'broken_image',
            viewport: vpLabel,
            slide: s.slideIndex,
            message: `Slide ${s.slideIndex} broken <img> (naturalWidth=${img.naturalWidth}): ${img.srcPreview || '(empty src)'}`,
            detail: img,
          });
        }
      }

      for (const ctrl of s.exposedInactiveControls) {
        blockers.push({
          category: 'cross_slide',
          viewport: vpLabel,
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex}: inactive Slide ${ctrl.inactiveSlide} control ${ctrl.control} remains clickable (pointer-events=${ctrl.pointerEvents})`,
          detail: ctrl,
        });
      }

      for (const bleed of s.crossSlideBleeds) {
        const desc = bleed.kind === 'unexpected-slide-switch'
          ? `clicking ${bleed.triggerControl} unexpectedly jumped from Slide ${bleed.fromSlide} to Slide ${bleed.toSlide}`
          : `clicking ${bleed.triggerControl} mutated inactive Slide ${bleed.affectedSlide} (${bleed.mutations.join(', ')})`;
        blockers.push({
          category: 'cross_slide',
          viewport: vpLabel,
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex}: ${desc}`,
          detail: bleed,
        });
      }

      for (const px of (s.parallaxIssues || [])) {
        blockers.push({
          category: 'parallax_stage',
          viewport: vpLabel,
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} (${s.slideId}): ${px.message}`,
          detail: px,
        });
      }

      if (!s.screenshots.midValid || !s.screenshots.endValid) {
        blockers.push({
          category: 'screenshot',
          viewport: vpLabel,
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} screenshot capture failed or produced invalid PNG`,
          detail: s.screenshots,
        });
      }
    }

    // Also flag any broken image sitting on slides that might not have been reached
    for (const img of meta.allImages) {
      if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
        const key = `${img.slide || 0}|${img.srcPreview}`;
        if (!brokenSeen.has(key)) {
          brokenSeen.add(key);
          blockers.push({
            category: 'broken_image',
            viewport: vpLabel,
            slide: img.slide || 'document',
            message: `Slide ${img.slide || '?'} broken <img> (naturalWidth=${img.naturalWidth}): ${img.srcPreview || '(empty src)'}`,
            detail: img,
          });
        }
      }
    }

    return {
      engine: session.engineName,
      browser: session.executablePath,
      viewport,
      outDir: vpOutDir,
      slideCount: meta.slideCount,
      passed: blockers.length === 0 && (!opts.strictWarnings || warnings.length === 0),
      blockers,
      warnings,
      slides: slideReports,
    };
  } finally {
    await session.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.input) {
    printHelp();
    process.exit(opts.help ? 0 : 2);
  }

  const targetPath = path.resolve(opts.input);
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Input HTML file not found: ${targetPath}`);
  }

  const slug = path.basename(targetPath, path.extname(targetPath)).replace(/[^a-zA-Z0-9_-]+/g, '-');
  const outDir = opts.outDir || fs.mkdtempSync(path.join(os.tmpdir(), `explainer-qa-${slug}-`));
  fs.mkdirSync(outDir, { recursive: true });

  const multi = opts.viewports.length > 1;
  const viewportReports = [];
  for (const vp of opts.viewports) {
    const vpOutDir = multi ? path.join(outDir, formatViewport(vp)) : outDir;
    const res = await runViewportAudit({ targetPath, opts, viewport: vp, vpOutDir });
    viewportReports.push(res);
  }

  const blockers = [];
  const warnings = [];
  const docLevelSeen = new Set();

  for (const vr of viewportReports) {
    for (const b of vr.blockers) {
      if (b.docLevelKey) {
        if (docLevelSeen.has(b.docLevelKey)) continue;
        docLevelSeen.add(b.docLevelKey);
      }
      const { docLevelKey: _ignore, ...clean } = b;
      blockers.push(clean);
    }
    for (const w of vr.warnings) {
      warnings.push(w);
    }
  }

  // Inline data:image/ total byte budget check (document-level yellow warning, non-blocking)
  const inlineImages = scanInlineImages(targetPath, opts.maxInlineImageKb);
  if (inlineImages.exceeded) {
    warnings.push({
      category: 'inline_image_budget',
      slide: 'document',
      message: `Inline data:image/ total size is ${inlineImages.kb} KB across ${inlineImages.count} item(s) (budget: ${opts.maxInlineImageKb} KB)`,
      detail: inlineImages,
    });
  }

  const failed = blockers.length > 0 || (opts.strictWarnings && warnings.length > 0);
  const exitCode = failed ? 1 : 0;
  const first = viewportReports[0];

  const report = {
    passed: !failed,
    exitCode,
    file: targetPath,
    engine: first.engine,
    browser: first.browser,
    viewport: opts.viewports[0],
    viewports: opts.viewports,
    maxChars: opts.maxChars,
    maxInlineImageKb: opts.maxInlineImageKb,
    maxVoidRatio: opts.maxVoidRatio,
    inlineImages,
    outDir,
    slideCount: first.slideCount,
    summary: {
      blockers: blockers.length,
      warnings: warnings.length,
      viewportsPassed: viewportReports.filter(v => v.passed).length,
      viewportsTotal: viewportReports.length,
    },
    blockers,
    warnings,
    slides: first.slides,
    viewportReports: viewportReports.map(vr => ({
      viewport: vr.viewport,
      outDir: vr.outDir,
      passed: vr.passed,
      blockers: vr.blockers.map(({ docLevelKey: _ignore, ...rest }) => rest),
      warnings: vr.warnings,
      slides: vr.slides,
    })),
  };

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatTerminalReport(report));
  }
  process.exitCode = exitCode;
}

main().catch(err => {
  console.error(`[qa_deck] Error: ${err.message}`);
  process.exit(2);
});
