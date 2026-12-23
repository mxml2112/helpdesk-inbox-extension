/**
 * The read-evaluate-decorate loop, shared by the extension's content script
 * and the static demo.
 *
 * It reads the list through an adapter, applies the pure rules, decorates the
 * rows and reports a summary. It watches the list with a MutationObserver and
 * coalesces bursts of changes into one pass. It never clicks, submits or
 * changes page data.
 */

import { evaluateAll, resolveThresholds } from './rules.js';
import { summarize } from './summary.js';
import { decorateRow, undecorate } from './decorate.js';

/**
 * @param {object}   options
 * @param {Document} options.document
 * @param {object}   options.adapter      See core/extract.js.
 * @param {object}   [options.thresholds] Partial thresholds.
 * @param {() => number} [options.clock]  Used when the adapter has no page clock.
 * @param {(summary: object) => void} [options.onUpdate]
 * @param {number}   [options.debounceMs]
 */
export function createInboxLayer(options) {
  const doc = options.document;
  const adapter = options.adapter;
  const clock = options.clock || (() => Date.now());
  const onUpdate = options.onUpdate || (() => {});
  const debounceMs = options.debounceMs ?? 150;
  const view = doc.defaultView;

  let limits = resolveThresholds(options.thresholds);
  let running = false;
  let observer = null;
  let timer = null;
  let focusTimer = null;
  let summary = null;
  let elementsById = new Map();

  function watch() {
    if (!observer) return;
    const root = adapter.listRoot(doc);
    if (root) {
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: adapter.observedAttributes,
      });
    } else {
      // The list is not on the page yet: wait for it to appear.
      observer.observe(doc.documentElement, { childList: true, subtree: true });
    }
  }

  function schedule() {
    if (!running || timer !== null) return;
    timer = view.setTimeout(refresh, debounceMs);
  }

  function refresh() {
    if (timer !== null) {
      view.clearTimeout(timer);
      timer = null;
    }
    if (!running) return;

    // Stop observing while decorating, so the layer never reacts to itself.
    observer.disconnect();
    try {
      const rows = adapter.readRows(doc);
      const pageNow = adapter.readNow(doc);
      const now = pageNow === null ? clock() : pageNow;
      const results = evaluateAll(rows.map((row) => row.raw), now, limits);

      elementsById = new Map();
      rows.forEach((row, index) => {
        decorateRow(row.element, results[index], adapter.chipAnchor(row.element));
        if (results[index].id) elementsById.set(results[index].id, row.element);
      });

      summary = summarize(results, now);
      summary.adapter = adapter.id;
    } finally {
      watch();
    }
    onUpdate(summary);
  }

  return {
    start() {
      if (running) return;
      running = true;
      observer = new view.MutationObserver(schedule);
      refresh();
    },

    stop() {
      if (!running) return;
      running = false;
      if (timer !== null) view.clearTimeout(timer);
      if (focusTimer !== null) view.clearTimeout(focusTimer);
      timer = null;
      focusTimer = null;
      observer.disconnect();
      observer = null;
      undecorate(adapter.listRoot(doc) || doc.body);
      elementsById = new Map();
      summary = null;
    },

    refresh,

    setThresholds(next) {
      limits = resolveThresholds(next);
      if (running) refresh();
    },

    getSummary() {
      return summary;
    },

    /** Scrolls a row into view and outlines it briefly. Does not click it. */
    focusRow(id) {
      const row = elementsById.get(id);
      if (!row || !row.isConnected) return false;
      const reduced = view.matchMedia && view.matchMedia('(prefers-reduced-motion: reduce)').matches;
      row.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
      for (const other of elementsById.values()) other.removeAttribute('data-hie-focus');
      row.setAttribute('data-hie-focus', 'true');
      if (focusTimer !== null) view.clearTimeout(focusTimer);
      focusTimer = view.setTimeout(() => {
        row.removeAttribute('data-hie-focus');
        focusTimer = null;
      }, 2000);
      return true;
    },
  };
}
