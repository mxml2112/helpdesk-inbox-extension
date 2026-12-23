/**
 * Browser runner. Runs the same case files as the Node runner, plus the ones
 * that need a DOM, and writes a JSON summary into <pre id="result">:
 *
 *   { environment, passed, failed, skipped, skippedFiles, failures: [{ test, message }] }
 *
 * tools/run_browser_tests.py reads that element from a headless browser.
 */

import { caseFiles } from './cases/index.js';
import { runCases } from './harness.js';

const resultNode = document.getElementById('result');
const logNode = document.getElementById('log');
const verdict = document.getElementById('verdict');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Loads the real mock inbox in an iframe and waits until its list has rendered. */
async function loadMock(query = '') {
  const frame = document.createElement('iframe');
  frame.title = 'Mock inbox under test';
  frame.style.cssText = 'position:absolute;left:-10000px;top:0;width:1300px;height:900px;border:0';
  frame.src = `../mock-helpdesk/index.html${query}`;
  document.body.appendChild(frame);

  for (let attempt = 0; attempt < 400; attempt += 1) {
    const doc = frame.contentDocument;
    if (doc && doc.querySelector('[data-region="conversation-list"][data-ready="true"]')) {
      return { document: doc, window: frame.contentWindow, dispose: () => frame.remove() };
    }
    await wait(25);
  }
  frame.remove();
  throw new Error('The mock inbox did not render. Is the repository root being served over http?');
}

/**
 * Loads HTML in an iframe with `window.chrome` replaced by a stub before any
 * of the page's scripts run. `base` makes relative URLs resolve as they would
 * inside the extension package.
 */
async function loadWithChrome(html, base, fakeChrome) {
  const frame = document.createElement('iframe');
  frame.title = 'Extension page under test';
  frame.style.cssText = 'position:absolute;left:-10000px;top:0;width:420px;height:700px;border:0';
  frame.hieChrome = fakeChrome;
  const setup = `<base href="${base}"><script>window.chrome = window.frameElement.hieChrome;</script>`;
  frame.srcdoc = html.includes('<head>') ? html.replace('<head>', `<head>${setup}`) : setup + html;
  const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
  document.body.appendChild(frame);
  await loaded;
  return { document: frame.contentDocument, window: frame.contentWindow, dispose: () => frame.remove() };
}

const extensionUrl = (path) => new URL(`../extension/${path}`, window.location.href).href;

/** An extension HTML page (side panel, options) with a stubbed chrome API. */
async function loadExtensionPage(path, fakeChrome) {
  const response = await fetch(extensionUrl(path));
  if (!response.ok) throw new Error(`Could not fetch extension/${path}`);
  return loadWithChrome(await response.text(), extensionUrl(path), fakeChrome);
}

/** An extension script (the service worker) in an otherwise empty page; null gives just the page. */
async function loadExtensionScript(path, fakeChrome) {
  const body = path ? `<script src="${extensionUrl(path)}"></script>` : '<p>Some other page.</p>';
  return loadWithChrome(`<!doctype html><html><head></head><body>${body}</body></html>`, extensionUrl(''), fakeChrome);
}

const lines = [];
let summary;
try {
  summary = await runCases({
    files: caseFiles,
    load: (file) => import(`./cases/${file}`),
    environment: 'browser',
    context: {
      document,
      baseUrl: window.location.href,
      loadMock,
      loadExtensionPage,
      loadExtensionScript,
    },
    log: (line) => {
      lines.push(line);
      logNode.textContent = lines.join('\n');
    },
  });
} catch (error) {
  summary = {
    environment: 'browser',
    passed: 0,
    failed: 1,
    skipped: 0,
    skippedFiles: [],
    failures: [{ test: 'runner', message: String(error && error.message ? error.message : error) }],
  };
}

const status = summary.failed === 0 && summary.passed > 0 ? 'passed' : 'failed';
resultNode.textContent = JSON.stringify(summary, null, 2);
resultNode.setAttribute('data-status', status);
verdict.setAttribute('data-status', status);
verdict.querySelector('strong').textContent =
  `${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped`;
document.title = `Tests: ${status} (${summary.passed}/${summary.passed + summary.failed})`;
