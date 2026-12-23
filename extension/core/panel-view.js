/**
 * Summary panel view, shared by the extension's side panel and the demo.
 *
 * Builds its DOM with createElement and textContent only: text that came from
 * the helpdesk page is never parsed as HTML.
 */

import { BUCKETS, BUCKET_LABELS, formatUtc } from './rules.js';
import { toMarkdown } from './summary.js';

/**
 * @param {Element} container
 * @param {object}  [options]
 * @param {(id: string) => void} [options.onSelect]  Called when a conversation id is activated.
 * @param {(text: string) => Promise<void>} [options.writeText]  Clipboard writer.
 * @returns {{ update(summary: object): void, showEmpty(message: string): void }}
 */
export function mountPanel(container, options = {}) {
  const doc = container.ownerDocument;
  const writeText = options.writeText ||
    ((text) => doc.defaultView.navigator.clipboard.writeText(text));
  const openSections = new Set();
  let current = null;

  const make = (tag, className, text) => {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  container.replaceChildren();
  container.classList.add('hie-panel');

  const title = make('h2', 'hie-panel-title', 'Whose turn is it');
  const meta = make('p', 'hie-panel-meta');
  const empty = make('p', 'hie-panel-empty');
  const body = make('div', 'hie-panel-body');
  const counts = make('ul', 'hie-counts');
  counts.setAttribute('aria-label', 'Conversations per bucket');
  const sections = make('div', 'hie-sections');

  const actions = make('div', 'hie-actions');
  const copy = make('button', 'hie-copy', 'Copy as Markdown');
  copy.type = 'button';
  const status = make('p', 'hie-status');
  status.setAttribute('role', 'status');
  const preview = make('details', 'hie-preview');
  preview.appendChild(make('summary', '', 'Preview the hand-over note'));
  const previewText = make('pre', 'hie-preview-text');
  previewText.tabIndex = 0;
  preview.appendChild(previewText);
  actions.append(copy, status, preview);

  body.append(counts, sections, actions);
  container.append(title, meta, empty, body);
  body.hidden = true;
  empty.hidden = true;

  copy.addEventListener('click', async () => {
    if (!current) return;
    try {
      await writeText(toMarkdown(current));
      status.textContent = 'Hand-over note copied.';
    } catch (error) {
      preview.open = true;
      status.textContent = 'The browser blocked the copy. Select the note below instead.';
    }
  });

  function countTile(kind, label, value) {
    const item = make('li', 'hie-count');
    item.setAttribute('data-hie-kind', kind);
    const number = make('span', 'hie-count-number', String(value));
    const text = make('span', 'hie-count-label');
    const mark = make('span', 'hie-mark');
    mark.setAttribute('data-hie-kind', kind);
    mark.setAttribute('aria-hidden', 'true');
    text.append(mark, doc.createTextNode(label));
    item.append(number, text);
    return item;
  }

  function line(label, text) {
    const row = make('p', 'hie-item-line');
    row.append(make('span', 'hie-item-key', label), doc.createTextNode(` ${text}`));
    return row;
  }

  function itemNode(result, withWhy) {
    const item = make('li', 'hie-item');
    const head = make('p', 'hie-item-head');
    const idText = result.id || 'No id';
    if (options.onSelect && result.id) {
      const button = make('button', 'hie-item-id', idText);
      button.type = 'button';
      button.setAttribute('aria-label', `Show ${idText} in the list`);
      button.addEventListener('click', () => options.onSelect(result.id));
      head.appendChild(button);
    } else {
      head.appendChild(make('span', 'hie-item-id', idText));
    }
    if (result.customer) head.appendChild(make('span', 'hie-item-customer', result.customer));
    item.appendChild(head);
    if (result.subject) item.appendChild(make('p', 'hie-item-subject', result.subject));
    if (withWhy) {
      item.appendChild(line('Why', `${result.reasons.map((reason) => reason.text).join('. ')}.`));
    }
    item.appendChild(line('Next', result.nextAction));
    return item;
  }

  function foldedSection(key, heading, results, withWhy) {
    const section = make('details', 'hie-section');
    section.open = openSections.has(key);
    section.addEventListener('toggle', () => {
      if (section.open) openSections.add(key);
      else openSections.delete(key);
    });
    section.appendChild(make('summary', 'hie-section-title', `${heading} (${results.length})`));
    const list = make('ul', 'hie-list');
    for (const result of results) list.appendChild(itemNode(result, withWhy));
    section.appendChild(list);
    return section;
  }

  return {
    update(summary) {
      current = summary;
      empty.hidden = true;
      body.hidden = false;
      status.textContent = '';

      const plural = summary.total === 1 ? '' : 's';
      meta.textContent = `${summary.total} conversation${plural} read. Clock: ${formatUtc(summary.now)}.`;

      counts.replaceChildren();
      for (const bucket of BUCKETS) {
        counts.appendChild(countTile(bucket, BUCKET_LABELS[bucket], summary.counts[bucket]));
      }
      if (summary.counts.unreadable > 0) {
        counts.appendChild(countTile('unreadable', 'Unreadable', summary.counts.unreadable));
      }

      sections.replaceChildren();
      const actNow = make('section', 'hie-section hie-section-main');
      actNow.appendChild(
        make('h3', 'hie-section-title', `${BUCKET_LABELS.act_now} (${summary.counts.act_now})`),
      );
      if (summary.counts.act_now === 0) {
        actNow.appendChild(make('p', 'hie-none', 'Nothing needs action right now.'));
      } else {
        const list = make('ol', 'hie-list hie-list-main');
        for (const result of summary.buckets.act_now) list.appendChild(itemNode(result, true));
        actNow.appendChild(list);
      }
      sections.appendChild(actNow);

      for (const bucket of BUCKETS) {
        if (bucket === 'act_now' || summary.counts[bucket] === 0) continue;
        sections.appendChild(
          foldedSection(bucket, BUCKET_LABELS[bucket], summary.buckets[bucket], false),
        );
      }
      if (summary.counts.unreadable > 0) {
        sections.appendChild(foldedSection('unreadable', 'Unreadable', summary.unreadable, true));
      }

      previewText.textContent = toMarkdown(summary);
    },

    showEmpty(message) {
      current = null;
      body.hidden = true;
      empty.hidden = false;
      empty.textContent = message;
      meta.textContent = '';
    },
  };
}
