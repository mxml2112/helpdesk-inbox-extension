/**
 * Row decoration.
 *
 * Adds one marker element and a few `data-hie-*` attributes to a row and
 * nothing else. Page text and page attributes are never changed, text is set
 * with `textContent` only, and `undecorate()` puts the markup back exactly as
 * it was.
 */

import { BUCKET_LABELS, RULES } from './rules.js';

const ROW_ATTRIBUTES = ['data-hie-bucket', 'data-hie-rule', 'data-hie-sig', 'data-hie-focus'];
const RULE_LABELS = Object.fromEntries(RULES.map((rule) => [rule.id, rule.label]));

/**
 * What the marker says for one result, or null when the row gets no marker
 * (closed conversations).
 */
export function chipView(result) {
  if (!result || result.status === 'ignored') return null;

  if (result.status === 'unreadable') {
    const problems = result.problems.join('. ');
    return {
      kind: 'unreadable',
      label: 'Unreadable',
      detail: '',
      aria: `Unreadable row. ${problems}. Check this conversation by hand.`,
      title: `${problems}. Check this conversation by hand.`,
    };
  }

  const label = BUCKET_LABELS[result.bucket];
  const why = result.reasons.map((reason) => reason.text).join('. ');
  return {
    kind: result.bucket,
    label,
    detail: result.bucket === 'act_now' ? RULE_LABELS[result.rule] : '',
    aria: `${label}. ${why}. Next: ${result.nextAction}`,
    title: `${why}. ${result.nextAction}`,
  };
}

function clearRow(row) {
  for (const chip of row.querySelectorAll('[data-hie="chip"]')) chip.remove();
  for (const name of ROW_ATTRIBUTES) row.removeAttribute(name);
}

/**
 * Decorates one row. Idempotent: calling it again with the same result leaves
 * the DOM untouched.
 *
 * @param {Element} row     The row element.
 * @param {object}  result  Output of evaluateRow().
 * @param {Element} [anchor] Element inside the row that receives the marker.
 */
export function decorateRow(row, result, anchor) {
  const view = chipView(result);
  if (!view) {
    clearRow(row);
    return;
  }

  const signature = [view.kind, view.detail, view.aria].join('|');
  if (row.getAttribute('data-hie-sig') === signature && row.querySelector('[data-hie="chip"]')) {
    return;
  }
  const focused = row.getAttribute('data-hie-focus');
  clearRow(row);

  row.setAttribute('data-hie-bucket', view.kind);
  row.setAttribute('data-hie-rule', result.rule);
  row.setAttribute('data-hie-sig', signature);
  if (focused !== null) row.setAttribute('data-hie-focus', focused);

  const doc = row.ownerDocument;
  const chip = doc.createElement('span');
  chip.className = 'hie-chip';
  chip.setAttribute('data-hie', 'chip');
  chip.setAttribute('data-hie-kind', view.kind);
  chip.setAttribute('role', 'note');
  chip.setAttribute('aria-label', view.aria);
  chip.setAttribute('title', view.title);

  // The visible part repeats the accessible name, so it is hidden from
  // assistive technology. The shape differs per bucket: colour is never the
  // only signal.
  const visible = doc.createElement('span');
  visible.setAttribute('aria-hidden', 'true');
  visible.className = 'hie-chip-inner';

  const mark = doc.createElement('span');
  mark.className = 'hie-mark';
  mark.setAttribute('data-hie-kind', view.kind);
  visible.appendChild(mark);

  const label = doc.createElement('span');
  label.className = 'hie-chip-label';
  label.textContent = view.label;
  visible.appendChild(label);

  if (view.detail) {
    const detail = doc.createElement('span');
    detail.className = 'hie-chip-detail';
    detail.textContent = view.detail;
    visible.appendChild(detail);
  }

  chip.appendChild(visible);
  (anchor || row.firstElementChild || row).appendChild(chip);
}

/** Removes every marker and attribute this module added under `root`. */
export function undecorate(root) {
  if (!root) return;
  for (const chip of root.querySelectorAll('[data-hie="chip"]')) chip.remove();
  const selector = ROW_ATTRIBUTES.map((name) => `[${name}]`).join(',');
  for (const element of root.querySelectorAll(selector)) {
    for (const name of ROW_ATTRIBUTES) element.removeAttribute(name);
  }
}
