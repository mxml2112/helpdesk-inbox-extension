/**
 * DOM-to-facts adapters.
 *
 * An adapter is the only code that knows a page's markup. It returns raw
 * strings; core/rules.js decides whether they are readable. Supporting another
 * helpdesk means writing one more object with this shape and adding it to
 * `adapters`. Nothing else changes.
 *
 * Adapter interface:
 *   id                  short name, reported in the summary
 *   observedAttributes  page attributes whose change should trigger a re-read
 *   matches(doc)        true when this adapter understands the page
 *   listRoot(doc)       stable container of the conversation list, or null
 *   readRows(doc)       [{ element, raw }] for every visible row; never throws
 *   readNow(doc)        the page's own clock in ms, or null to use the real one
 *   chipAnchor(row)     element inside the row where the marker may be appended
 *
 * A field the adapter cannot find is returned as null. It is never filled in
 * with a default.
 */

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function fieldReader(row) {
  const find = (name) => row.querySelector(`[data-field="${name}"]`);
  return {
    text(name) {
      const node = find(name);
      if (!node) return null;
      const text = node.textContent.replace(/\s+/g, ' ').trim();
      return text || null;
    },
    // The element is there but the attribute is not: return what the cell
    // shows instead of null, so the rules report the row as unreadable rather
    // than treating the field as absent.
    attr(name, attribute) {
      const node = find(name);
      if (!node) return null;
      const value = (node.getAttribute(attribute) || '').trim();
      if (value) return value;
      return node.textContent.replace(/\s+/g, ' ').trim() || '(empty)';
    },
  };
}

/** Adapter for the mock "Northfield Desk" inbox shipped in this repository. */
export const northfieldAdapter = {
  id: 'northfield-desk',

  observedAttributes: ['datetime', 'data-value', 'data-role', 'data-conversation-id', 'hidden'],

  matches(doc) {
    return Boolean(doc.querySelector('[data-app="northfield-desk"]'));
  },

  listRoot(doc) {
    return doc.querySelector('[data-app="northfield-desk"] [data-region="conversation-list"]');
  },

  readRows(doc) {
    const root = this.listRoot(doc);
    if (!root) return [];
    return Array.from(root.querySelectorAll('[data-conversation-id]'))
      .filter((element) => !element.hidden)
      .map((element) => ({ element, raw: this.readRow(element) }));
  },

  readRow(row) {
    const field = fieldReader(row);
    return {
      id: (row.getAttribute('data-conversation-id') || '').trim() || null,
      customer: field.text('customer'),
      subject: field.text('subject'),
      priority: field.attr('priority', 'data-value'),
      state: field.attr('state', 'data-value'),
      lastAuthorRole: field.attr('last-author', 'data-role'),
      lastAuthorName: field.text('last-author'),
      lastMessageAt: field.attr('last-message-at', 'datetime'),
      followUpAt: field.attr('follow-up', 'datetime'),
      slaDueAt: field.attr('sla-due', 'datetime'),
      escalationKey: field.text('escalation-key'),
      escalationUpdatedAt: field.attr('escalation-updated', 'datetime'),
      assignee: field.text('assignee'),
    };
  },

  // The mock pins its clock so the demo is stable; the rules must use the same
  // clock as the page. A live helpdesk adapter would return null here.
  readNow(doc) {
    const clock = doc.querySelector('[data-app="northfield-desk"] [data-field="page-clock"]');
    const value = clock ? (clock.getAttribute('datetime') || '').trim() : '';
    if (!TIME.test(value)) return null;
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  },

  chipAnchor(row) {
    return row.querySelector('[data-field="conversation"]') || row.firstElementChild || row;
  },
};

export const adapters = [northfieldAdapter];

/** Returns the first adapter that understands the page, or null. */
export function pickAdapter(doc) {
  return adapters.find((adapter) => adapter.matches(doc)) || null;
}
