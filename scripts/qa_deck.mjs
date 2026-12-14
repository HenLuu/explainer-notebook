#!/usr/bin/env node
/**
 * Explainer Notebook — Automated Deck QA Script (v2.2)
 *
 * Checks a single-file HTML explainer deck in a real headless Chromium browser:
 *   1. Single-slide text density warning (yellow)
 *   2. Vertical / horizontal overflow & viewport clipping (red blocker)
 *   3. Broken images, external HTTP(S) CDN resources, console/page errors (red blocker)
 *   4. Duplicate DOM IDs, exposed inactive-slide controls & cross-slide click bleed (red blocker)
 *   5. Mid-animation & end-state screenshots per slide for visual inspection
 *   6. Optional parallax stage ([data-parallax-stage] / .px-stage-wrap) layer integrity & clip overflow (red blocker)
 *   7. Single-file inline data:image/ total byte budget warning (yellow, default 300 KB)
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
const DEFAULT_MAX_CHARS = 240;
const DEFAULT_MAX_INLINE_IMAGE_KB = 300;
const DEFAULT_MID_MS = 400;
const DEFAULT_END_MS = 1000;

function printHelp() {
  console.log(`Usage: node scripts/qa_deck.mjs <deck.html> [options]

Options:
  --viewport <WxH>            Viewport size in pixels (default: 1440x810)
  --max-chars <N>             Warning threshold for visible non-whitespace chars per slide (default: 240)
  --max-inline-image-kb <N>   Warning threshold for total inline data:image/ bytes in KB (default: 300)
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
    maxChars: DEFAULT_MAX_CHARS,
    maxInlineImageKb: DEFAULT_MAX_INLINE_IMAGE_KB,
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
    } else if (a === '--viewport' && argv[i + 1]) {
      const m = argv[++i].match(/^(\d+)x(\d+)$/i);
      if (!m) throw new Error(`Invalid --viewport value: ${argv[i]} (expected WxH, e.g. 1280x720)`);
      opts.viewport = { width: Number(m[1]), height: Number(m[2]) };
    } else if (a === '--max-chars' && argv[i + 1]) {
      opts.maxChars = Math.max(20, Number(argv[++i]));
      if (!Number.isFinite(opts.maxChars)) throw new Error('Invalid --max-chars value');
    } else if (a === '--max-inline-image-kb' && argv[i + 1]) {
      opts.maxInlineImageKb = Math.max(1, Number(argv[++i]));
      if (!Number.isFinite(opts.maxInlineImageKb)) throw new Error('Invalid --max-inline-image-kb value');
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

async function probeActiveSlide(expectedIdx, maxChars) {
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
  const isHiddenEl = el => {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
    if (el.matches('.pager, .cue-badge, .progress-bar, script, style, noscript')) return true;
    const cs = getComputedStyle(el);
    return cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0;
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

      // Check visible parallax layers / HUDs extending past the stage box
      const stageChildren = Array.from(stage.querySelectorAll('.px-layer, [data-depth], img, .px-hud'));
      for (const child of stageChildren) {
        if (isHiddenEl(child)) continue;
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

  return {
    slideIndex: expectedIdx + 1,
    activeSlideIndex: activeIdx + 1,
    slideId: root.id || `slide-${expectedIdx + 1}`,
    cueText,
    visibleChars,
    densityExceeded: visibleChars > maxChars,
    overflowIssues: uniqueOverflow.slice(0, 12),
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

function formatTerminalReport(report) {
  const lines = [];
  lines.push('');
  lines.push(`=== Explainer Notebook QA Report ===`);
  lines.push(`File     : ${report.file}`);
  lines.push(`Viewport : ${report.viewport.width}x${report.viewport.height} | Engine: ${report.engine}`);
  lines.push(`Slides   : ${report.slideCount} | InlineImg: ${report.inlineImages.kb} KB (${report.inlineImages.count} items, budget ${report.inlineImages.maxKb} KB) | Screenshots: ${report.outDir}`);
  lines.push('');

  lines.push('--- Per-Slide Metrics ---');
  for (const s of report.slides) {
    const flags = [];
    if (s.overflowIssues.length) flags.push(`RED:overflow(${s.overflowIssues.length})`);
    if (s.brokenImages.length) flags.push(`RED:broken_img(${s.brokenImages.length})`);
    if (s.exposedInactiveControls.length) flags.push(`RED:exposed_ctrl(${s.exposedInactiveControls.length})`);
    if (s.crossSlideBleeds.length) flags.push(`RED:cross_slide(${s.crossSlideBleeds.length})`);
    if (s.parallaxIssues && s.parallaxIssues.length) flags.push(`RED:parallax(${s.parallaxIssues.length})`);
    if (s.densityExceeded) flags.push(`WARN:dense(${s.visibleChars}>${report.maxChars})`);
    const badge = flags.length ? flags.join(', ') : 'OK';
    lines.push(
      `  Slide ${String(s.slideIndex).padStart(2, '0')} [${s.slideId}] chars=${s.visibleChars}` +
      ` | mid=${path.basename(s.screenshots.mid)} | end=${path.basename(s.screenshots.end)} | ${badge}`
    );
  }

  lines.push('');
  lines.push(`--- Red Blockers (${report.blockers.length}) ---`);
  if (report.blockers.length === 0) {
    lines.push('  [PASS] 0 blockers found.');
  } else {
    for (const b of report.blockers) {
      lines.push(`  [FAIL] [${b.category}] ${b.message}`);
    }
  }

  lines.push('');
  lines.push(`--- Yellow Warnings (${report.warnings.length}) ---`);
  if (report.warnings.length === 0) {
    lines.push('  [PASS] 0 warnings.');
  } else {
    for (const w of report.warnings) {
      lines.push(`  [WARN] [${w.category}] ${w.message}`);
    }
  }

  lines.push('');
  lines.push(`Status: ${report.passed ? 'PASS' : 'FAIL'} (exit ${report.exitCode})`);
  lines.push('');
  return lines.join('\n');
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

  const session = await openBrowserSession(opts);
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
      const midPath = path.join(outDir, `${label}-mid.png`);
      await session.screenshot(midPath);

      const waitRemain = Math.max(0, opts.endMs - opts.midMs);
      if (waitRemain > 0) await sleep(waitRemain);
      const endPath = path.join(outDir, `${label}-end.png`);
      await session.screenshot(endPath);

      const midCheck = verifyPngFile(midPath);
      const endCheck = verifyPngFile(endPath);

      const slideData = await session.evaluate(probeActiveSlide, i, opts.maxChars);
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
        slide: err.slide,
        message: `[${err.type}] (${err.slide}): ${err.text}`,
        detail: err,
      });
    }

    // Aggregate duplicate DOM IDs
    for (const dup of meta.duplicateIds) {
      blockers.push({
        category: 'cross_slide',
        slide: 'document',
        message: `Duplicate DOM id="#${dup.id}" appears ${dup.count} times (${dup.locations.map(l => `${l.tag}@slide${l.slide ?? '?'}`).join(', ')})`,
        detail: dup,
      });
    }

    // Aggregate broken images across document + per-slide checks
    const brokenSeen = new Set();
    for (const s of slideReports) {
      if (s.densityExceeded) {
        warnings.push({
          category: 'text_density',
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} (${s.slideId}) has ${s.visibleChars} visible chars (threshold: ${opts.maxChars})`,
          detail: { visibleChars: s.visibleChars, maxChars: opts.maxChars },
        });
      }

      for (const ov of s.overflowIssues) {
        blockers.push({
          category: 'overflow',
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} (${s.slideId}) ${ov.axis} overflow on ${ov.scope}`,
          detail: ov,
        });
      }

      for (const img of s.brokenImages) {
        const key = `${s.slideIndex}|${img.srcPreview}`;
        if (!brokenSeen.has(key)) {
          brokenSeen.add(key);
          blockers.push({
            category: 'broken_image',
            slide: s.slideIndex,
            message: `Slide ${s.slideIndex} broken <img> (naturalWidth=${img.naturalWidth}): ${img.srcPreview || '(empty src)'}`,
            detail: img,
          });
        }
      }

      for (const ctrl of s.exposedInactiveControls) {
        blockers.push({
          category: 'cross_slide',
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
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex}: ${desc}`,
          detail: bleed,
        });
      }

      for (const px of (s.parallaxIssues || [])) {
        blockers.push({
          category: 'parallax_stage',
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} (${s.slideId}): ${px.message}`,
          detail: px,
        });
      }

      if (!s.screenshots.midValid || !s.screenshots.endValid) {
        blockers.push({
          category: 'screenshot',
          slide: s.slideIndex,
          message: `Slide ${s.slideIndex} screenshot capture failed or produced invalid PNG`,
          detail: s.screenshots,
        });
      }
    }

    // Inline data:image/ total byte budget check (yellow warning, non-blocking)
    const inlineImages = scanInlineImages(targetPath, opts.maxInlineImageKb);
    if (inlineImages.exceeded) {
      warnings.push({
        category: 'inline_image_budget',
        slide: 'document',
        message: `Inline data:image/ total size is ${inlineImages.kb} KB across ${inlineImages.count} item(s) (budget: ${opts.maxInlineImageKb} KB)`,
        detail: inlineImages,
      });
    }

    // Also flag any broken image sitting on slides that might not have been reached
    for (const img of meta.allImages) {
      if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
        const key = `${img.slide || 0}|${img.srcPreview}`;
        if (!brokenSeen.has(key)) {
          brokenSeen.add(key);
          blockers.push({
            category: 'broken_image',
            slide: img.slide || 'document',
            message: `Slide ${img.slide || '?'} broken <img> (naturalWidth=${img.naturalWidth}): ${img.srcPreview || '(empty src)'}`,
            detail: img,
          });
        }
      }
    }

    const failed = blockers.length > 0 || (opts.strictWarnings && warnings.length > 0);
    const exitCode = failed ? 1 : 0;

    const report = {
      passed: !failed,
      exitCode,
      file: targetPath,
      engine: session.engineName,
      browser: session.executablePath,
      viewport: opts.viewport,
      maxChars: opts.maxChars,
      maxInlineImageKb: opts.maxInlineImageKb,
      inlineImages,
      outDir,
      slideCount: meta.slideCount,
      summary: {
        blockers: blockers.length,
        warnings: warnings.length,
      },
      blockers,
      warnings,
      slides: slideReports,
    };

    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatTerminalReport(report));
    }
    process.exitCode = exitCode;
  } finally {
    await session.close();
  }
}

main().catch(err => {
  console.error(`[qa_deck] Error: ${err.message}`);
  process.exit(2);
});
