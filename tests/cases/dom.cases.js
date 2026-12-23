/**
 * Browser-only cases: the adapter against the real mock page markup, the
 * decoration, the controller and the panel view.
 *
 * Each test receives a context from tests/run-browser.js:
 *   context.document        the test page's document
 *   context.loadMock(query) loads mock-helpdesk/index.html in an iframe and
 *                           resolves to { document, window, dispose } once
 *                           the list has rendered
 *
 * Nothing at the top level of this file touches a browser global, so Node can
 * import it, count the tests and report them as skipped.
 */

import { deepEqual, equal, includes, ok } from '../assert.js';
import { evaluateAll, evaluateRow } from '../../extension/core/rules.js';
import { summarize, toMarkdown } from '../../extension/core/summary.js';
import { northfieldAdapter, pickAdapter } from '../../extension/core/extract.js';
import { decorateRow, undecorate } from '../../extension/core/decorate.js';
import { createInboxLayer } from '../../extension/core/controller.js';
import { mountPanel } from '../../extension/core/panel-view.js';

export const environment = 'browser';

const PINNED = '2026-11-18T14:00:00Z';
const PINNED_MS = Date.UTC(2026, 10, 18, 14, 0, 0);
const HOSTILE = '<img src=x onerror="document.title=1"> & <b>bold</b>';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withMock(context, body, query = `?now=${PINNED}`) {
  const page = await context.loadMock(query);
  try {
    return await body(page.document, page.window);
  } finally {
    page.dispose();
  }
}

const rowOf = (doc, id) => doc.querySelector(`[data-conversation-id="${id}"]`);

function readAndEvaluate(doc) {
  const rows = northfieldAdapter.readRows(doc);
  const now = northfieldAdapter.readNow(doc);
  const results = evaluateAll(rows.map((row) => row.raw), now);
  return { rows, now, results, summary: summarize(results, now) };
}

function decorateAll(doc) {
  const read = readAndEvaluate(doc);
  read.rows.forEach((row, index) => {
    decorateRow(row.element, read.results[index], northfieldAdapter.chipAnchor(row.element));
  });
  return read;
}

/** The markup with everything the extension added taken out again. */
function withoutDecoration(root) {
  const clone = root.cloneNode(true);
  for (const node of clone.querySelectorAll('[data-hie]')) node.remove();
  for (const element of [clone, ...clone.querySelectorAll('*')]) {
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.name.startsWith('data-hie')) element.removeAttribute(attribute.name);
    }
  }
  return clone.outerHTML;
}

/* ---------------------------------------------------------------- adapter */

export async function testAdapterRecognisesOnlyTheMockPage(context) {
  await withMock(context, (doc) => {
    equal(pickAdapter(doc), northfieldAdapter);
    equal(northfieldAdapter.listRoot(doc), doc.getElementById('nd-table'));
  });
  equal(pickAdapter(context.document), null, 'the test page is not an inbox');
  deepEqual(northfieldAdapter.readRows(context.document), []);
  equal(northfieldAdapter.readNow(context.document), null);
}

export async function testAdapterReadsEveryVisibleRow(context) {
  await withMock(context, (doc) => {
    const rows = northfieldAdapter.readRows(doc);
    equal(rows.length, 23, 'the default view hides the two closed conversations');
    equal(new Set(rows.map((row) => row.raw.id)).size, 23);
    for (const row of rows) {
      equal(row.element.getAttribute('data-conversation-id'), row.raw.id);
    }
  });
}

export async function testAdapterReadsTheFieldsOfAKnownRow(context) {
  await withMock(context, (doc) => {
    deepEqual(northfieldAdapter.readRow(rowOf(doc, 'ND-1038')), {
      id: 'ND-1038',
      customer: 'MXML Calvin Company',
      subject: 'SSO login loops back to the sign-in page',
      priority: 'urgent',
      state: 'open',
      lastAuthorRole: 'customer',
      lastAuthorName: 'Hobbes W.',
      lastMessageAt: '2026-11-18T11:20:00Z',
      followUpAt: null,
      slaDueAt: '2026-11-18T13:25:00Z',
      escalationKey: 'ENG-311',
      escalationUpdatedAt: '2026-11-18T09:00:00Z',
      assignee: 'Velma D.',
    });
    const scheduled = northfieldAdapter.readRow(rowOf(doc, 'ND-1039'));
    equal(scheduled.followUpAt, '2026-11-19T09:00:00Z');
    equal(scheduled.slaDueAt, null);
    equal(scheduled.escalationKey, null);
  });
}

export async function testAdapterReadsThePinnedClock(context) {
  await withMock(context, (doc) => equal(northfieldAdapter.readNow(doc), PINNED_MS));
  await withMock(
    context,
    (doc) => equal(northfieldAdapter.readNow(doc), Date.UTC(2026, 10, 20, 9, 0, 0)),
    '?now=2026-11-20T09:00:00Z',
  );
}

export async function testMockRowsLandInTheExpectedBuckets(context) {
  await withMock(context, (doc) => {
    const { summary } = readAndEvaluate(doc);
    deepEqual(summary.counts, {
      unreadable: 1,
      ignored: 0,
      act_now: 9,
      waiting_customer: 5,
      waiting_engineering: 4,
      scheduled: 4,
    });
    deepEqual(
      summary.buckets.act_now.map((result) => `${result.id} ${result.rule}`),
      [
        'ND-1038 sla_at_risk',
        'ND-1042 sla_at_risk',
        'ND-1045 sla_at_risk',
        'ND-1017 escalation_updated',
        'ND-1029 follow_up_due',
        'ND-1033 customer_replied',
        'ND-1051 customer_replied',
        'ND-1048 customer_replied',
        'ND-1009 nudge_due',
      ],
    );
    deepEqual(summary.buckets.scheduled.map((result) => result.id), ['ND-1039', 'ND-1034', 'ND-1023', 'ND-1015']);
  });
}

export async function testClosedRowsAreReadButIgnored(context) {
  await withMock(context, async (doc, win) => {
    const status = doc.querySelector('select[name="status"]');
    status.value = 'all';
    status.dispatchEvent(new win.Event('input', { bubbles: true }));
    const { summary, results } = readAndEvaluate(doc);
    equal(summary.total, 25);
    equal(summary.counts.ignored, 2);
    equal(summary.counts.act_now, 9, 'a closed conversation where the customer wrote last is not flagged');
    equal(results.find((result) => result.id === 'ND-1002').status, 'ignored');
  });
}

export async function testMovingThePinnedClockChangesTheOutcome(context) {
  await withMock(
    context,
    (doc) => {
      const { results } = readAndEvaluate(doc);
      const byId = Object.fromEntries(results.map((result) => [result.id, result]));
      equal(byId['ND-1039'].rule, 'follow_up_due', 'its follow-up date has now been reached');
      equal(byId['ND-1040'].rule, 'awaiting_customer');
      equal(byId['ND-1031'].rule, 'nudge_due', 'three days have now passed');
    },
    '?now=2026-11-20T09:00:00Z',
  );
}

export async function testTheRowTheMockCannotDateIsUnreadable(context) {
  await withMock(context, (doc) => {
    const { summary } = readAndEvaluate(doc);
    equal(summary.unreadable.length, 1);
    const result = summary.unreadable[0];
    equal(result.id, 'ND-1049');
    equal(result.bucket, null);
    deepEqual(result.problems, ['Last message author is missing', 'Last message time is missing']);
  });
}

export async function testAMissingOrBrokenCellIsReportedNotGuessed(context) {
  await withMock(context, (doc) => {
    const row = rowOf(doc, 'ND-1042');
    equal(evaluateRow(northfieldAdapter.readRow(row), PINNED_MS).status, 'ok');

    // The SLA cell is still there but lost its machine-readable time.
    row.querySelector('[data-field="sla-due"]').removeAttribute('datetime');
    let result = evaluateRow(northfieldAdapter.readRow(row), PINNED_MS);
    equal(result.status, 'unreadable');
    includes(result.problems.join(' | '), 'SLA due time is not an ISO 8601 time');

    // The whole last-message time is gone.
    const other = rowOf(doc, 'ND-1040');
    other.querySelector('[data-field="last-message-at"]').remove();
    result = evaluateRow(northfieldAdapter.readRow(other), PINNED_MS);
    equal(result.status, 'unreadable');
    deepEqual(result.problems, ['Last message time is missing']);
  });
}

export async function testAdapterToleratesMarkupItDoesNotKnow(context) {
  await withMock(context, (doc) => {
    const bare = doc.createElement('tr');
    bare.setAttribute('data-conversation-id', ' ND-9999 ');
    const raw = northfieldAdapter.readRow(bare);
    equal(raw.id, 'ND-9999');
    deepEqual(Object.values(raw).filter((value) => value !== null), ['ND-9999']);
    equal(evaluateRow(raw, PINNED_MS).status, 'unreadable');

    bare.setAttribute('data-conversation-id', '');
    equal(northfieldAdapter.readRow(bare).id, null);
    equal(northfieldAdapter.chipAnchor(bare), bare, 'a row without cells is its own anchor');

    // A hidden row is not part of what the agent sees.
    rowOf(doc, 'ND-1042').hidden = true;
    equal(northfieldAdapter.readRows(doc).length, 22);
  });
}

/* ------------------------------------------------------------- decoration */

export async function testDecorationDoesNotAlterPageText(context) {
  await withMock(context, (doc) => {
    const root = northfieldAdapter.listRoot(doc);
    const before = root.outerHTML;
    const leafFields = Array.from(root.querySelectorAll('[data-field]:not([data-field="conversation"])'));
    const textBefore = leafFields.map((node) => node.textContent);
    const headBefore = root.tHead.textContent;

    decorateAll(doc);

    ok(root.outerHTML !== before, 'the decoration is in the DOM');
    equal(withoutDecoration(root), before, 'page markup is byte-identical once the markers are set aside');
    deepEqual(leafFields.map((node) => node.textContent), textBefore, 'no page field changed its text');
    ok(leafFields.every((node) => node.isConnected), 'no page node was replaced');
    equal(root.tHead.textContent, headBefore);

    undecorate(root);
    equal(root.outerHTML, before, 'undecorate restores the markup exactly');
  });
}

export async function testDecorationMarksRowsWithTextShapeAndAnAccessibleName(context) {
  await withMock(context, (doc) => {
    decorateAll(doc);
    const root = northfieldAdapter.listRoot(doc);
    equal(root.querySelectorAll('[data-hie="chip"]').length, 23, 'one marker per row');
    equal(root.querySelectorAll('[data-hie-bucket="act_now"]').length, 9);
    equal(root.querySelectorAll('[data-hie-bucket="unreadable"]').length, 1);

    const row = rowOf(doc, 'ND-1038');
    equal(row.getAttribute('data-hie-bucket'), 'act_now');
    equal(row.getAttribute('data-hie-rule'), 'sla_at_risk');
    const chip = row.querySelector('[data-hie="chip"]');
    equal(chip.parentElement, row.querySelector('[data-field="conversation"]'));
    equal(chip.getAttribute('role'), 'note');
    equal(
      chip.getAttribute('aria-label'),
      'Your turn. SLA breached 35 min ago. Hobbes W. replied last, 2 h 40 min ago. ' +
        'Next: Reply now: the SLA was due 35 min ago.',
    );
    // Not colour alone: a text label, a rule name and a shape per bucket.
    equal(chip.querySelector('.hie-chip-label').textContent, 'Your turn');
    equal(chip.querySelector('.hie-chip-detail').textContent, 'SLA at risk');
    equal(chip.querySelector('.hie-mark').getAttribute('data-hie-kind'), 'act_now');
    equal(chip.querySelector('.hie-chip-inner').getAttribute('aria-hidden'), 'true');

    const kinds = new Set(Array.from(root.querySelectorAll('.hie-mark'), (mark) => mark.getAttribute('data-hie-kind')));
    deepEqual(
      Array.from(kinds).sort(),
      ['act_now', 'scheduled', 'unreadable', 'waiting_customer', 'waiting_engineering'],
    );
    includes(rowOf(doc, 'ND-1049').querySelector('[data-hie="chip"]').getAttribute('aria-label'), 'Unreadable row.');
  });
}

export async function testDecorationIsIdempotentAndFollowsTheResult(context) {
  await withMock(context, (doc) => {
    const first = decorateAll(doc);
    const row = rowOf(doc, 'ND-1042');
    const chip = row.querySelector('[data-hie="chip"]');
    const html = northfieldAdapter.listRoot(doc).outerHTML;

    decorateAll(doc);
    equal(northfieldAdapter.listRoot(doc).outerHTML, html);
    equal(row.querySelector('[data-hie="chip"]'), chip, 'the marker node was left alone');

    // A different result replaces the marker; an ignored row loses it.
    const waiting = first.results.find((result) => result.bucket === 'waiting_customer');
    decorateRow(row, waiting, northfieldAdapter.chipAnchor(row));
    equal(row.querySelectorAll('[data-hie="chip"]').length, 1);
    equal(row.getAttribute('data-hie-bucket'), 'waiting_customer');
    equal(row.querySelector('.hie-chip-detail'), null);

    decorateRow(row, { status: 'ignored' }, northfieldAdapter.chipAnchor(row));
    equal(row.querySelectorAll('[data-hie="chip"]').length, 0);
    equal(row.hasAttribute('data-hie-bucket'), false);
  });
}

export async function testPageTextIsNeverParsedAsHtml(context) {
  await withMock(context, (doc) => {
    // The page itself shows a hostile subject and author as plain text.
    const row = rowOf(doc, 'ND-1042');
    row.querySelector('[data-field="subject"]').textContent = HOSTILE;
    row.querySelector('[data-field="last-author"]').textContent = HOSTILE;
    row.querySelector('[data-field="customer"]').textContent = HOSTILE;

    const { summary } = decorateAll(doc);
    const chip = row.querySelector('[data-hie="chip"]');
    equal(chip.querySelector('img, b'), null);
    includes(chip.getAttribute('aria-label'), HOSTILE);

    const host = context.document.createElement('div');
    context.document.body.appendChild(host);
    try {
      mountPanel(host).update(summary);
      equal(host.querySelector('img, b'), null, 'the panel created no element from page text');
      includes(host.textContent, HOSTILE);
    } finally {
      host.remove();
    }
    ok(doc.title !== '1' && context.document.title !== '1', 'the hostile handler never ran');
  });
}

/* ------------------------------------------------------------- controller */

export async function testLayerDecoratesReportsAndCleansUp(context) {
  await withMock(context, (doc) => {
    const root = northfieldAdapter.listRoot(doc);
    const before = root.outerHTML;
    const updates = [];
    const layer = createInboxLayer({
      document: doc,
      adapter: northfieldAdapter,
      clock: () => {
        throw new Error('the page clock must be used when the page has one');
      },
      onUpdate: (summary) => updates.push(summary),
    });

    layer.start();
    equal(updates.length, 1, 'the first pass is synchronous');
    equal(updates[0].now, PINNED_MS);
    equal(updates[0].adapter, 'northfield-desk');
    equal(updates[0].counts.act_now, 9);
    equal(layer.getSummary(), updates[0]);
    equal(root.querySelectorAll('[data-hie="chip"]').length, 23);

    layer.stop();
    equal(root.outerHTML, before, 'stopping removes every trace');
    equal(layer.getSummary(), null);
  });
}

export async function testLayerReactsToListChangesAndNotToItself(context) {
  await withMock(context, async (doc, win) => {
    const updates = [];
    const layer = createInboxLayer({
      document: doc,
      adapter: northfieldAdapter,
      debounceMs: 40,
      onUpdate: (summary) => updates.push(summary),
    });
    layer.start();
    await wait(300);
    equal(updates.length, 1, 'its own decoration did not trigger another pass');

    // Three changes in a row are handled in one pass.
    rowOf(doc, 'ND-1042').remove();
    rowOf(doc, 'ND-1038').remove();
    rowOf(doc, 'ND-1040').remove();
    equal(updates.length, 1, 'changes are debounced, not handled synchronously');
    await wait(300);
    equal(updates.length, 2);
    equal(updates[1].total, 20);
    equal(updates[1].counts.act_now, 7);
    equal(updates[1].counts.waiting_customer, 4);

    // The page's own filter re-renders the list.
    const status = doc.querySelector('select[name="status"]');
    status.value = 'closed';
    status.dispatchEvent(new win.Event('input', { bubbles: true }));
    await wait(300);
    equal(updates.length, 3);
    equal(updates[2].total, 2);
    equal(updates[2].counts.ignored, 2);
    equal(updates[2].counts.act_now, 0);
    equal(doc.querySelectorAll('[data-hie="chip"]').length, 0, 'closed rows get no marker');

    // A field changing in place is noticed too.
    status.value = 'active';
    status.dispatchEvent(new win.Event('input', { bubbles: true }));
    await wait(300);
    equal(updates[3].counts.act_now, 9);
    rowOf(doc, 'ND-1047').querySelector('[data-field="last-author"]').setAttribute('data-role', 'customer');
    await wait(300);
    equal(updates.length, 5);
    equal(updates[4].counts.act_now, 10);
    equal(rowOf(doc, 'ND-1047').getAttribute('data-hie-rule'), 'customer_replied');

    layer.stop();
    rowOf(doc, 'ND-1047').remove();
    await wait(300);
    equal(updates.length, 5, 'a stopped layer no longer observes');
  });
}

export async function testLayerUsesItsClockWhenThePageHasNone(context) {
  await withMock(context, (doc) => {
    doc.querySelector('[data-field="page-clock"]').removeAttribute('datetime');
    const later = Date.UTC(2026, 10, 25, 9, 0, 0);
    const layer = createInboxLayer({ document: doc, adapter: northfieldAdapter, clock: () => later });
    layer.start();
    equal(layer.getSummary().now, later);
    equal(rowOf(doc, 'ND-1015').getAttribute('data-hie-rule'), 'follow_up_due');
    layer.stop();
  });
}

export async function testThresholdChangesAreAppliedToThePage(context) {
  await withMock(context, (doc) => {
    const layer = createInboxLayer({ document: doc, adapter: northfieldAdapter });
    layer.start();
    equal(rowOf(doc, 'ND-1048').getAttribute('data-hie-rule'), 'customer_replied');
    equal(rowOf(doc, 'ND-1009').getAttribute('data-hie-rule'), 'nudge_due');

    layer.setThresholds({ slaWarningMinutes: 480, nudgeAfterDays: 10 });
    equal(rowOf(doc, 'ND-1048').getAttribute('data-hie-rule'), 'sla_at_risk');
    equal(rowOf(doc, 'ND-1009').getAttribute('data-hie-bucket'), 'waiting_customer');
    equal(layer.getSummary().counts.act_now, 8);
    layer.stop();
  });
}

export async function testFocusRowOutlinesARowWithoutClickingIt(context) {
  await withMock(context, (doc) => {
    const layer = createInboxLayer({ document: doc, adapter: northfieldAdapter });
    layer.start();
    equal(layer.focusRow('ND-1017'), true);
    equal(rowOf(doc, 'ND-1017').getAttribute('data-hie-focus'), 'true');
    equal(layer.focusRow('ND-1042'), true);
    equal(doc.querySelectorAll('[data-hie-focus]').length, 1);
    equal(doc.getElementById('nd-detail').hidden, true, 'the conversation was not opened');
    equal(layer.focusRow('ND-0000'), false);
    layer.stop();
    equal(doc.querySelectorAll('[data-hie-focus]').length, 0);
  });
}

/* ------------------------------------------------------------------ panel */

export async function testPanelShowsCountsOrderAndCopiesTheNote(context) {
  await withMock(context, async (doc) => {
    const { summary } = readAndEvaluate(doc);
    const host = context.document.createElement('div');
    context.document.body.appendChild(host);
    try {
      const copied = [];
      const selected = [];
      let blocked = false;
      const panel = mountPanel(host, {
        onSelect: (id) => selected.push(id),
        writeText: async (text) => {
          if (blocked) throw new Error('blocked');
          copied.push(text);
        },
      });

      panel.showEmpty('Nothing here yet.');
      equal(host.querySelector('.hie-panel-empty').textContent, 'Nothing here yet.');
      equal(host.querySelector('.hie-panel-body').hidden, true);

      panel.update(summary);
      equal(host.querySelector('.hie-panel-body').hidden, false);
      deepEqual(
        Array.from(host.querySelectorAll('.hie-count'), (tile) => tile.textContent),
        ['9Your turn', '5Waiting on customer', '4Waiting on engineering', '4Scheduled', '1Unreadable'],
      );
      const main = host.querySelectorAll('.hie-list-main > .hie-item');
      equal(main.length, 9);
      equal(main[0].querySelector('.hie-item-id').textContent, 'ND-1038');
      includes(main[0].textContent, 'SLA breached 35 min ago');
      includes(main[0].textContent, 'Reply now: the SLA was due 35 min ago.');
      includes(host.querySelector('.hie-panel-meta').textContent, '23 conversations read');

      main[2].querySelector('button.hie-item-id').click();
      deepEqual(selected, ['ND-1045']);

      host.querySelector('.hie-copy').click();
      await wait(20);
      deepEqual(copied, [toMarkdown(summary)]);
      equal(host.querySelector('.hie-status').textContent, 'Hand-over note copied.');
      equal(host.querySelector('.hie-preview-text').textContent, toMarkdown(summary));

      blocked = true;
      host.querySelector('.hie-copy').click();
      await wait(20);
      equal(host.querySelector('.hie-preview').open, true, 'the note is shown when the clipboard is blocked');
      includes(host.querySelector('.hie-status').textContent, 'blocked the copy');
    } finally {
      host.remove();
    }
  });
}
