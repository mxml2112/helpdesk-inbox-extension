/**
 * Content script.
 *
 * Content scripts cannot be declared as ES modules, so this small classic
 * script loads the shared modules from the extension package with dynamic
 * import(). They are the same files the demo and the tests use.
 *
 * What it does: picks an adapter for the page, starts the read-evaluate-
 * decorate loop, and reports the summary to the badge and the side panel.
 * What it never does: click, type, submit, navigate, make a network request,
 * or write page text into HTML.
 */

(async () => {
  const load = (path) => import(chrome.runtime.getURL(path));
  let extract;
  let controller;
  let rules;
  try {
    [extract, controller, rules] = await Promise.all([
      load('core/extract.js'),
      load('core/controller.js'),
      load('core/rules.js'),
    ]);
  } catch (error) {
    console.warn('[Helpdesk Inbox Extension] Could not load the core modules.', error);
    return;
  }

  // Not a page an adapter understands: do nothing at all.
  const adapter = extract.pickAdapter(document);
  if (!adapter) return;

  // The hosted demo runs the same layer as page scripts. Leave it alone unless
  // the page asks for the installed extension (see docs/demo.js).
  if (document.documentElement.hasAttribute('data-hie-embedded')) return;

  let stored = {};
  try {
    stored = await chrome.storage.sync.get('thresholds');
  } catch (error) {
    // Sync storage unavailable: the defaults apply.
  }

  let latest = null;
  const publish = (summary) => {
    latest = summary;
    // Nobody may be listening (worker asleep, panel closed): that is fine.
    chrome.runtime.sendMessage({ type: 'hie:summary', summary }).catch(() => {});
  };

  const layer = controller.createInboxLayer({
    document,
    adapter,
    thresholds: rules.resolveThresholds(stored.thresholds),
    clock: () => Date.now(),
    onUpdate: publish,
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || sender.id !== chrome.runtime.id) return;
    if (message.type === 'hie:get-summary') {
      sendResponse({ summary: latest });
    } else if (message.type === 'hie:focus-row') {
      sendResponse({ ok: layer.focusRow(String(message.id)) });
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.thresholds) {
      layer.setThresholds(rules.resolveThresholds(changes.thresholds.newValue));
    }
  });

  layer.start();
})();
