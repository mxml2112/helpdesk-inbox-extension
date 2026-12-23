/**
 * Browser-only cases for the extension glue: content script, service worker,
 * side panel and options page, each run against a stub of the `chrome` API
 * (tests/cases/fake-chrome.js).
 *
 * These prove the glue logic. They do not prove that a browser loads the
 * extension; that needs "Load unpacked" in a real browser.
 *
 * Extra context from tests/run-browser.js:
 *   context.baseUrl                          URL of the test page
 *   context.loadExtensionPage(path, chrome)  an extension HTML page in an iframe
 *   context.loadExtensionScript(path, chrome) an extension script in an empty iframe
 */

import { deepEqual, equal, includes, ok } from '../assert.js';
import { evaluateAll } from '../../extension/core/rules.js';
import { summarize } from '../../extension/core/summary.js';
import { createFakeChrome } from './fake-chrome.js';
import { NOW, row } from './fixtures.js';

export const environment = 'browser';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition, what) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (condition()) return;
    await wait(25);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Runs extension/content.js inside a page, the way the browser would inject it. */
async function injectContentScript(page, fake, context) {
  page.window.chrome = fake.chrome;
  const script = page.document.createElement('script');
  script.src = new URL('../extension/content.js', context.baseUrl).href;
  const loaded = new Promise((resolve, reject) => {
    script.addEventListener('load', resolve);
    script.addEventListener('error', () => reject(new Error('content.js did not load')));
  });
  page.document.head.appendChild(script);
  await loaded;
}

const self = (fake) => ({ id: fake.chrome.runtime.id });
const rowOf = (doc, id) => doc.querySelector(`[data-conversation-id="${id}"]`);

/* --------------------------------------------------------- content script */

export async function testContentScriptDecoratesPublishesAndAnswers(context) {
  const page = await context.loadMock('?now=2026-11-18T14:00:00Z');
  try {
    const fake = createFakeChrome({ baseUrl: context.baseUrl });
    await injectContentScript(page, fake, context);
    await until(() => fake.callsTo('runtime.sendMessage').length > 0, 'the first summary');

    equal(page.document.querySelectorAll('[data-hie="chip"]').length, 23);
    const [message] = fake.callsTo('runtime.sendMessage')[0];
    equal(message.type, 'hie:summary');
    equal(message.summary.counts.act_now, 9);
    deepEqual(JSON.parse(JSON.stringify(message.summary)), message.summary, 'the message is plain data');

    // The side panel asks for the summary and for a row to be shown.
    const [reply] = fake.deliver({ type: 'hie:get-summary' }, self(fake));
    equal(reply.summary.counts.act_now, 9);
    deepEqual(fake.deliver({ type: 'hie:focus-row', id: 'ND-1017' }, self(fake)), [{ ok: true }]);
    equal(rowOf(page.document, 'ND-1017').getAttribute('data-hie-focus'), 'true');

    // Messages from anything but this extension are not answered.
    deepEqual(fake.deliver({ type: 'hie:get-summary' }, { id: 'another-extension' }), []);
    deepEqual(fake.deliver({ type: 'something-else' }, self(fake)), []);

    // Saving new thresholds in the options page re-evaluates the open tab.
    equal(rowOf(page.document, 'ND-1048').getAttribute('data-hie-rule'), 'customer_replied');
    for (const listener of fake.listeners.storage) {
      listener({ thresholds: { newValue: { slaWarningMinutes: 480, nudgeAfterDays: 3 } } }, 'sync');
    }
    equal(rowOf(page.document, 'ND-1048').getAttribute('data-hie-rule'), 'sla_at_risk');
    for (const listener of fake.listeners.storage) listener({ thresholds: { newValue: undefined } }, 'local');
    equal(rowOf(page.document, 'ND-1048').getAttribute('data-hie-rule'), 'sla_at_risk', 'other storage areas are ignored');
  } finally {
    page.dispose();
  }
}

export async function testContentScriptUsesStoredThresholds(context) {
  const page = await context.loadMock('?now=2026-11-18T14:00:00Z');
  try {
    const fake = createFakeChrome({
      baseUrl: context.baseUrl,
      stored: { thresholds: { slaWarningMinutes: 30, nudgeAfterDays: 3 } },
    });
    await injectContentScript(page, fake, context);
    await until(() => fake.callsTo('runtime.sendMessage').length > 0, 'the first summary');
    deepEqual(fake.callsTo('storage.sync.get'), [['thresholds']]);
    // With a 30 minute window only the breached SLA is still "at risk".
    equal(rowOf(page.document, 'ND-1042').getAttribute('data-hie-rule'), 'customer_replied');
    equal(rowOf(page.document, 'ND-1038').getAttribute('data-hie-rule'), 'sla_at_risk');
  } finally {
    page.dispose();
  }
}

export async function testContentScriptLeavesTheHostedDemoAlone(context) {
  const page = await context.loadMock();
  try {
    page.document.documentElement.setAttribute('data-hie-embedded', 'true');
    const fake = createFakeChrome({ baseUrl: context.baseUrl });
    await injectContentScript(page, fake, context);
    await wait(400);
    equal(page.document.querySelectorAll('[data-hie="chip"]').length, 0);
    deepEqual(fake.callsTo('runtime.sendMessage'), []);
    equal(fake.listeners.message.length, 0);
  } finally {
    page.dispose();
  }
}

export async function testContentScriptDoesNothingOnOtherPages(context) {
  // A page on an allowed host that is not the mock inbox, here an empty one.
  const page = await context.loadExtensionScript(null, null);
  try {
    const body = page.document.body.innerHTML;
    const fake = createFakeChrome({ baseUrl: context.baseUrl });
    await injectContentScript(page, fake, context);
    await wait(400);
    equal(page.document.body.innerHTML, body);
    deepEqual(fake.callsTo('runtime.sendMessage'), []);
    deepEqual(fake.callsTo('storage.sync.get'), [], 'not even the settings are read');
    equal(fake.listeners.message.length, 0);
  } finally {
    page.dispose();
  }
}

export async function testContentScriptUsesOnlyStorageAndMessaging(context) {
  const page = await context.loadMock();
  try {
    const fake = createFakeChrome({ baseUrl: context.baseUrl });
    let requests = 0;
    const realFetch = page.window.fetch;
    page.window.fetch = (...args) => {
      requests += 1;
      return realFetch.apply(page.window, args);
    };
    await injectContentScript(page, fake, context);
    await until(() => fake.callsTo('runtime.sendMessage').length > 0, 'the first summary');
    equal(requests, 0, 'no fetch from the page');
    deepEqual(
      Array.from(new Set(fake.calls.map((call) => call.api))).sort(),
      ['runtime.sendMessage', 'storage.sync.get'],
    );
  } finally {
    page.dispose();
  }
}

/* --------------------------------------------------------- service worker */

export async function testServiceWorkerSetsTheBadgePerTab(context) {
  const fake = createFakeChrome({ baseUrl: context.baseUrl });
  const page = await context.loadExtensionScript('background.js', fake.chrome);
  try {
    equal(fake.listeners.message.length, 1);
    const send = (counts, sender) => fake.deliver({ type: 'hie:summary', summary: { counts } }, sender);
    const fromTab = (id) => ({ id: fake.chrome.runtime.id, tab: { id } });

    send({ act_now: 9, unreadable: 1 }, fromTab(7));
    deepEqual(fake.callsTo('action.setBadgeText'), [[{ tabId: 7, text: '9' }]]);
    deepEqual(fake.callsTo('action.setTitle'), [[{ tabId: 7, title: '9 conversations need action; 1 unreadable' }]]);
    equal(fake.callsTo('action.setBadgeBackgroundColor')[0][0].tabId, 7);

    send({ act_now: 0, unreadable: 0 }, fromTab(8));
    send({ act_now: 1, unreadable: 0 }, fromTab(8));
    send({ act_now: 250, unreadable: 0 }, fromTab(9));
    deepEqual(
      fake.callsTo('action.setBadgeText').slice(1).map(([details]) => details),
      [{ tabId: 8, text: '' }, { tabId: 8, text: '1' }, { tabId: 9, text: '99+' }],
    );
    deepEqual(
      fake.callsTo('action.setTitle').slice(1).map(([details]) => details.title),
      ['No conversation needs action', '1 conversation needs action', '250 conversations need action'],
    );

    // Ignored: another extension, no tab, malformed summary, other message types.
    const before = fake.calls.length;
    send({ act_now: 3, unreadable: 0 }, { id: 'another-extension', tab: { id: 7 } });
    send({ act_now: 3, unreadable: 0 }, { id: fake.chrome.runtime.id });
    send({ act_now: 'many' }, fromTab(7));
    fake.deliver({ type: 'hie:summary' }, fromTab(7));
    fake.deliver({ type: 'hie:get-summary' }, fromTab(7));
    equal(fake.calls.length, before);

    // Clicking the toolbar icon opens the side panel.
    for (const listener of fake.listeners.installed) listener({ reason: 'install' });
    deepEqual(fake.callsTo('sidePanel.setPanelBehavior'), [[{ openPanelOnActionClick: true }]]);
  } finally {
    page.dispose();
  }
}

/* ------------------------------------------------------------- side panel */

export async function testSidePanelShowsTheActiveTabAndFollowsUpdates(context) {
  const summaryOf = (rows) => summarize(evaluateAll(rows, NOW), NOW);
  const first = summaryOf([row({ id: 'ND-1', lastAuthorRole: 'customer' }), row({ id: 'ND-2' })]);
  const second = summaryOf([row({ id: 'ND-1', lastAuthorRole: 'customer' }), row({ id: 'ND-2', lastAuthorRole: 'customer' })]);

  const fake = createFakeChrome({
    baseUrl: context.baseUrl,
    tabId: 7,
    tabReply: (id, message) => (message.type === 'hie:get-summary' ? { summary: first } : { ok: true }),
  });
  const page = await context.loadExtensionPage('panel/panel.html', fake.chrome);
  try {
    const doc = page.document;
    await until(() => doc.querySelector('.hie-count'), 'the panel to render');
    deepEqual(fake.callsTo('tabs.sendMessage')[0], [7, { type: 'hie:get-summary' }]);
    equal(doc.querySelector('.hie-count').textContent, '1Your turn');
    equal(doc.querySelectorAll('.hie-list-main > .hie-item').length, 1);

    // Another tab's update is ignored; this tab's update is shown.
    fake.deliver({ type: 'hie:summary', summary: second }, { id: fake.chrome.runtime.id, tab: { id: 99 } });
    equal(doc.querySelector('.hie-count').textContent, '1Your turn');
    fake.deliver({ type: 'hie:summary', summary: second }, { id: fake.chrome.runtime.id, tab: { id: 7 } });
    equal(doc.querySelector('.hie-count').textContent, '2Your turn');

    // Activating an id asks the content script to show the row.
    doc.querySelector('button.hie-item-id').click();
    deepEqual(fake.callsTo('tabs.sendMessage').at(-1), [7, { type: 'hie:focus-row', id: 'ND-1' }]);

    doc.getElementById('open-options').click();
    equal(fake.callsTo('runtime.openOptionsPage').length, 1);
  } finally {
    page.dispose();
  }
}

export async function testSidePanelExplainsAnUnsupportedTab(context) {
  const fake = createFakeChrome({
    baseUrl: context.baseUrl,
    tabReply: () => {
      throw new Error('Could not establish connection. Receiving end does not exist.');
    },
  });
  const page = await context.loadExtensionPage('panel/panel.html', fake.chrome);
  try {
    const empty = page.document.querySelector('.hie-panel-empty');
    await until(() => empty.textContent !== '', 'the empty state');
    includes(empty.textContent, 'not a supported inbox');
    equal(page.document.querySelector('.hie-panel-body').hidden, true);
  } finally {
    page.dispose();
  }
}

/* ---------------------------------------------------------------- options */

export async function testOptionsPageValidatesSavesAndResets(context) {
  const fake = createFakeChrome({
    baseUrl: context.baseUrl,
    stored: { thresholds: { slaWarningMinutes: 60, nudgeAfterDays: 5 } },
  });
  const page = await context.loadExtensionPage('options/options.html', fake.chrome);
  try {
    const doc = page.document;
    const sla = doc.getElementById('slaWarningMinutes');
    const nudge = doc.getElementById('nudgeAfterDays');
    const status = doc.getElementById('status');
    const submit = () => doc.querySelector('button[type="submit"]').click();

    await until(() => sla.value !== '', 'the stored values');
    equal(sla.value, '60');
    equal(nudge.value, '5');
    includes(doc.getElementById('slaWarningMinutes-help').textContent, 'from 5 to 1440');

    // Out of range: an error next to the field, nothing stored.
    sla.value = '2';
    submit();
    await wait(30);
    equal(sla.getAttribute('aria-invalid'), 'true');
    equal(doc.getElementById('slaWarningMinutes-error').textContent, 'Must be between 5 and 1440.');
    equal(doc.getElementById('nudgeAfterDays-error').textContent, '');
    equal(doc.activeElement, sla, 'focus moves to the first invalid field');
    deepEqual(fake.callsTo('storage.sync.set'), []);

    sla.value = '';
    submit();
    await wait(30);
    includes(doc.getElementById('slaWarningMinutes-error').textContent, 'Enter a whole number');
    deepEqual(fake.callsTo('storage.sync.set'), []);

    // Valid: stored as numbers, error cleared.
    sla.value = '90';
    nudge.value = '2';
    submit();
    await until(() => status.textContent !== '', 'the save confirmation');
    deepEqual(fake.data.thresholds, { slaWarningMinutes: 90, nudgeAfterDays: 2 });
    equal(sla.hasAttribute('aria-invalid'), false);
    includes(status.textContent, 'Saved');

    doc.getElementById('reset').click();
    await until(() => status.textContent.includes('Reset'), 'the reset confirmation');
    ok(!('thresholds' in fake.data), 'the stored value is removed');
    equal(sla.value, '120');
    equal(nudge.value, '3');
  } finally {
    page.dispose();
  }
}
