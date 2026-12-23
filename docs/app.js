/**
 * Northfield Desk: a fictional helpdesk inbox used as the target page for the
 * extension. It is a plain static page with synthetic data and knows nothing
 * about the extension.
 *
 * The clock is pinned so the demo never goes stale: `?now=2026-11-18T14:00:00Z`
 * overrides the reference time stored with the data.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const STATE_LABELS = {
  open: 'Open',
  waiting_customer: 'Waiting on customer',
  waiting_engineering: 'Waiting on engineering',
  snoozed: 'Snoozed',
  closed: 'Closed',
};
const PRIORITY_LABELS = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };
const ROLE_LABELS = { customer: 'Customer', agent: 'Agent' };
const NOW_PARAM = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/;

const rowsBody = document.getElementById('nd-rows');
const table = document.getElementById('nd-table');
const emptyNote = document.getElementById('nd-empty');
const countNote = document.getElementById('nd-count');
const detail = document.getElementById('nd-detail');
const filters = document.getElementById('nd-filters');

let conversations = [];
let now = 0;
let selectedId = null;

/* ---------------------------------------------------------------- helpers */

function el(tag, attributes, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name === 'class') node.className = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(child);
  }
  return node;
}

const two = (n) => String(n).padStart(2, '0');

function shortDate(ms) {
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

function longDate(ms) {
  const d = new Date(ms);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ` +
    `${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

function span(ms) {
  const minutes = Math.round(Math.abs(ms) / 60000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} d`;
}

const ago = (ms) => `${span(now - ms)} ago`;

function timeNode(field, iso, text, className) {
  return el('time', { 'data-field': field, datetime: iso, class: className, title: longDate(Date.parse(iso)) }, text);
}

const dash = () => el('span', { class: 'nd-none', 'aria-label': 'None' }, '\u2014');

function readPinnedNow(reference) {
  const requested = new URLSearchParams(window.location.search).get('now');
  if (requested && NOW_PARAM.test(requested) && !Number.isNaN(Date.parse(requested))) {
    return Date.parse(requested);
  }
  return Date.parse(reference);
}

/* ------------------------------------------------------------------- rows */

function activityTime(conversation) {
  return Date.parse(conversation.lastMessage ? conversation.lastMessage.at : conversation.createdAt);
}

function rowNode(conversation) {
  const c = conversation;

  const subject = el('button', { type: 'button', class: 'nd-subject', 'data-field': 'subject' }, c.subject);
  subject.addEventListener('click', () => openDetail(c.id));
  const conversationCell = el('td', { 'data-field': 'conversation' },
    subject,
    el('span', { class: 'nd-meta' },
      el('span', { class: 'nd-id' }, c.id),
      ' \u00b7 ',
      el('span', { 'data-field': 'customer' }, c.customer),
    ),
  );

  const priorityCell = el('td', null,
    el('span', { class: 'nd-priority', 'data-field': 'priority', 'data-value': c.priority },
      PRIORITY_LABELS[c.priority]),
  );

  const stateCell = el('td', null,
    el('span', { class: 'nd-state', 'data-field': 'state', 'data-value': c.state }, STATE_LABELS[c.state]),
  );

  const lastCell = el('td', null);
  if (c.lastMessage) {
    lastCell.append(
      el('span', { class: 'nd-author', 'data-field': 'last-author', 'data-role': c.lastMessage.role },
        c.lastMessage.author),
      el('span', { class: 'nd-sub' },
        `${ROLE_LABELS[c.lastMessage.role]} \u00b7 `,
        timeNode('last-message-at', c.lastMessage.at, ago(Date.parse(c.lastMessage.at))),
      ),
    );
  } else {
    lastCell.append(el('span', { class: 'nd-none' }, 'No messages yet'));
  }

  const followUpCell = el('td', null,
    c.followUpAt ? timeNode('follow-up', c.followUpAt, shortDate(Date.parse(c.followUpAt))) : dash(),
  );

  const slaCell = el('td', null);
  if (c.slaDueAt) {
    const due = Date.parse(c.slaDueAt);
    const overdue = due <= now;
    slaCell.append(timeNode('sla-due', c.slaDueAt,
      overdue ? `Overdue ${span(now - due)}` : `In ${span(due - now)}`,
      overdue ? 'nd-overdue' : null));
  } else {
    slaCell.append(dash());
  }

  const escalationCell = el('td', null);
  if (c.escalation) {
    escalationCell.append(
      el('span', { class: 'nd-key', 'data-field': 'escalation-key' }, c.escalation.key),
      el('span', { class: 'nd-sub' },
        'Updated ',
        timeNode('escalation-updated', c.escalation.updatedAt, ago(Date.parse(c.escalation.updatedAt))),
      ),
    );
  } else {
    escalationCell.append(dash());
  }

  const assigneeCell = el('td', null, el('span', { 'data-field': 'assignee' }, c.assignee));

  return el('tr', { 'data-conversation-id': c.id, class: c.id === selectedId ? 'nd-selected' : null },
    conversationCell, priorityCell, stateCell, lastCell, followUpCell, slaCell, escalationCell, assigneeCell);
}

function matches(conversation, filter) {
  const c = conversation;
  if (filter.status === 'active' && c.state === 'closed') return false;
  if (!['active', 'all'].includes(filter.status) && c.state !== filter.status) return false;
  if (filter.assignee && c.assignee !== filter.assignee) return false;
  if (filter.priority && c.priority !== filter.priority) return false;
  if (filter.q) {
    const haystack = `${c.id} ${c.subject} ${c.customer}`.toLowerCase();
    if (!haystack.includes(filter.q)) return false;
  }
  return true;
}

function render() {
  const form = new FormData(filters);
  const filter = {
    status: form.get('status'),
    assignee: form.get('assignee'),
    priority: form.get('priority'),
    q: String(form.get('q') || '').trim().toLowerCase(),
  };
  const visible = conversations
    .filter((conversation) => matches(conversation, filter))
    .sort((a, b) => activityTime(b) - activityTime(a));

  rowsBody.replaceChildren(...visible.map(rowNode));
  emptyNote.hidden = visible.length > 0;
  countNote.textContent = `${visible.length} conversation${visible.length === 1 ? '' : 's'}`;
  table.setAttribute('data-ready', 'true');
}

/* ----------------------------------------------------------------- detail */

function fact(term, value) {
  return [el('dt', null, term), el('dd', null, value)];
}

function openDetail(id) {
  const c = conversations.find((conversation) => conversation.id === id);
  if (!c) return;
  selectedId = id;
  for (const row of rowsBody.children) {
    row.classList.toggle('nd-selected', row.getAttribute('data-conversation-id') === id);
  }

  const close = el('button', { type: 'button', class: 'nd-close', 'aria-label': 'Close detail' }, 'Close');
  close.addEventListener('click', closeDetail);

  const facts = el('dl', { class: 'nd-facts' },
    ...fact('Customer', c.customer),
    ...fact('Contact', `${c.contact.name} (${c.contact.email})`),
    ...fact('State', STATE_LABELS[c.state]),
    ...fact('Priority', PRIORITY_LABELS[c.priority]),
    ...fact('Assignee', c.assignee),
    ...fact('Opened', longDate(Date.parse(c.createdAt))),
    ...fact('Follow-up', c.followUpAt ? longDate(Date.parse(c.followUpAt)) : 'Not set'),
    ...fact('SLA due', c.slaDueAt ? longDate(Date.parse(c.slaDueAt)) : 'No SLA running'),
    ...fact('Escalation', c.escalation
      ? `${c.escalation.key}, updated ${longDate(Date.parse(c.escalation.updatedAt))}`
      : 'None'),
  );

  const message = c.lastMessage
    ? el('figure', { class: 'nd-message' },
      el('figcaption', null,
        `${c.lastMessage.author} (${ROLE_LABELS[c.lastMessage.role]}), ${longDate(Date.parse(c.lastMessage.at))}`),
      el('blockquote', null, c.lastMessage.preview))
    : el('p', { class: 'nd-none' }, 'No messages yet. The conversation was logged from a phone call.');

  const reply = el('div', { class: 'nd-reply' },
    el('textarea', { rows: '3', disabled: true, 'aria-label': 'Reply', placeholder: 'Replies are disabled in the demo.' }),
    el('button', { type: 'button', disabled: true }, 'Send reply'),
  );

  detail.replaceChildren(
    el('div', { class: 'nd-detail-head' }, el('span', { class: 'nd-id' }, c.id), close),
    el('h2', { tabindex: '-1' }, c.subject),
    facts,
    el('h3', null, 'Latest message'),
    message,
    reply,
  );
  detail.hidden = false;
  detail.querySelector('h2').focus();
}

function closeDetail() {
  const previous = selectedId;
  selectedId = null;
  detail.hidden = true;
  detail.replaceChildren();
  for (const row of rowsBody.children) {
    row.classList.remove('nd-selected');
    if (row.getAttribute('data-conversation-id') === previous) {
      row.querySelector('.nd-subject').focus();
    }
  }
}

/* ------------------------------------------------------------------- boot */

async function main() {
  let data;
  try {
    const response = await fetch('data/conversations.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
  } catch (error) {
    emptyNote.hidden = false;
    emptyNote.textContent =
      'Could not load the demo data. Serve this folder over http (see the README); it does not work from a file URL.';
    return;
  }

  conversations = data.conversations;
  now = readPinnedNow(data.referenceNow);

  const clock = document.getElementById('nd-clock');
  clock.setAttribute('datetime', new Date(now).toISOString());
  clock.textContent = longDate(now);
  document.getElementById('nd-agent').textContent = data.currentAgent;

  const assignee = document.getElementById('nd-assignee');
  for (const name of [...new Set(conversations.map((c) => c.assignee))].sort()) {
    assignee.append(el('option', { value: name }, name === data.currentAgent ? `${name} (me)` : name));
  }

  filters.addEventListener('input', render);
  filters.addEventListener('submit', (event) => event.preventDefault());
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !detail.hidden) closeDetail();
  });

  render();
}

main();
