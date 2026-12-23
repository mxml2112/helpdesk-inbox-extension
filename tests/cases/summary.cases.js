/**
 * Summary and Markdown hand-over note. Pure; runs under Node and in the
 * browser.
 */

import { deepEqual, equal, includes, ok } from '../assert.js';
import { evaluateAll } from '../../extension/core/rules.js';
import { escapeMarkdown, summarize, toMarkdown } from '../../extension/core/summary.js';
import { DAY, HOUR, MINUTE, NOW, at, row } from './fixtures.js';

function inbox() {
  return [
    row({
      id: 'ND-3',
      customer: 'MXML Presto Company',
      subject: 'Wrong address',
      lastAuthorRole: 'customer',
      lastAuthorName: 'Linus V.',
      lastMessageAt: at(-50 * MINUTE),
    }),
    row({ id: 'ND-4', customer: 'MXML Garfield Company', subject: 'Tags', lastMessageAt: at(-(21 * HOUR + 30 * MINUTE)) }),
    row({
      id: 'ND-5',
      subject: 'Slow search',
      lastMessageAt: at(-2 * DAY),
      followUpAt: '2026-11-20T09:00:00Z',
      escalationKey: 'ENG-303',
      escalationUpdatedAt: at(-3 * DAY),
    }),
    row({
      id: 'ND-6',
      customer: 'MXML Calvin Company',
      subject: 'Printing',
      lastMessageAt: at(-8 * DAY),
      escalationKey: 'ENG-277',
      escalationUpdatedAt: at(-9 * DAY),
    }),
    row({ id: 'ND-7', customer: 'MXML Calvin Company', subject: 'Phone call', lastMessageAt: null }),
    row({ id: 'ND-8', subject: 'Done', state: 'closed' }),
    row({
      id: 'ND-2',
      customer: 'MXML Calvin Company',
      subject: 'SSO loop',
      priority: 'urgent',
      lastAuthorRole: 'customer',
      lastAuthorName: 'Hobbes W.',
      lastMessageAt: at(-(2 * HOUR + 40 * MINUTE)),
      slaDueAt: at(-35 * MINUTE),
    }),
  ];
}

const summaryOf = (rows) => summarize(evaluateAll(rows, NOW), NOW);

export function testCountsPerBucket() {
  const summary = summaryOf(inbox());
  equal(summary.total, 7);
  equal(summary.now, NOW);
  deepEqual(summary.counts, {
    unreadable: 1,
    ignored: 1,
    act_now: 2,
    waiting_customer: 1,
    waiting_engineering: 1,
    scheduled: 1,
  });
}

export function testActNowListIsOrderedByUrgency() {
  const summary = summaryOf(inbox());
  deepEqual(summary.buckets.act_now.map((result) => result.id), ['ND-2', 'ND-3']);
}

export function testOtherBucketsAreOrderedByWhatComesFirst() {
  const summary = summaryOf([
    row({ id: 'later', followUpAt: at(5 * DAY) }),
    row({ id: 'sooner', followUpAt: at(DAY) }),
    row({ id: 'fresh', lastMessageAt: at(-HOUR) }),
    row({ id: 'stale', lastMessageAt: at(-2 * DAY) }),
  ]);
  deepEqual(summary.buckets.scheduled.map((result) => result.id), ['sooner', 'later']);
  deepEqual(summary.buckets.waiting_customer.map((result) => result.id), ['stale', 'fresh']);
}

export function testTheSummaryIsPlainData() {
  // It crosses extension contexts as a message, so it must survive JSON.
  const summary = summaryOf(inbox());
  deepEqual(JSON.parse(JSON.stringify(summary)), summary);
}

export function testMarkdownHandOverNote() {
  const expected = [
    '# Inbox hand-over',
    '',
    'Snapshot: 18 Nov 2026, 14:00 UTC. 7 conversations read.',
    '',
    'Your turn: 2 | Waiting on customer: 1 | Waiting on engineering: 1 | Scheduled: 1 | Unreadable: 1 | Closed, skipped: 1',
    '',
    '## Your turn (2)',
    '',
    '1. **ND-2** MXML Calvin Company: SSO loop',
    '   - Why: SLA breached 35 min ago. Hobbes W. replied last, 2 h 40 min ago.',
    '   - Next: Reply now: the SLA was due 35 min ago.',
    '2. **ND-3** MXML Presto Company: Wrong address',
    '   - Why: Linus V. replied last, 50 min ago.',
    '   - Next: Reply to Linus V.',
    '',
    '## Waiting on customer (1)',
    '',
    '- **ND-4** MXML Garfield Company: Tags',
    '  - Wait for the customer; a nudge is due in 2 d 2 h.',
    '',
    '## Waiting on engineering (1)',
    '',
    '- **ND-6** MXML Calvin Company: Printing',
    '  - Wait for engineering to update ENG-277.',
    '',
    '## Scheduled (1)',
    '',
    '- **ND-5** MXML Snoopy Company: Slow search',
    '  - Nothing to do until 20 Nov 2026, 09:00 UTC.',
    '',
    '## Unreadable (1)',
    '',
    '- **ND-7** MXML Calvin Company: Phone call',
    '  - Could not read: Last message time is missing. Check it by hand.',
    '',
  ].join('\n');
  equal(toMarkdown(summaryOf(inbox())), expected);
}

export function testMarkdownIsDeterministic() {
  equal(toMarkdown(summaryOf(inbox())), toMarkdown(summaryOf(inbox().reverse())));
}

export function testMarkdownForAnEmptyOrQuietInbox() {
  const empty = toMarkdown(summaryOf([]));
  includes(empty, '0 conversations read.');
  includes(empty, '## Your turn (0)\n\nNothing needs action right now.\n');
  ok(!empty.includes('## Waiting on customer'), 'empty sections are left out');
  ok(!empty.includes('Unreadable'));

  const one = toMarkdown(summaryOf([row()]));
  includes(one, '1 conversation read.');
  includes(one, '## Waiting on customer (1)');
}

export function testMarkdownTitleCanBeChanged() {
  includes(toMarkdown(summaryOf([]), { title: 'Friday hand-over' }), '# Friday hand-over\n');
}

export function testPageTextCannotInjectMarkdown() {
  equal(
    escapeMarkdown('Fix *bold* [link](x) <b> #1 a_b | c ~d'),
    String.raw`Fix \*bold\* \[link\](x) \<b\> \#1 a\_b \| c \~d`,
  );
  equal(escapeMarkdown('a`b'), 'a' + String.fromCharCode(92) + '`b');
  equal(escapeMarkdown(String.fromCharCode(92)), String.fromCharCode(92, 92));
  equal(escapeMarkdown('  two\n# lines  '), String.raw`two \# lines`);
  equal(escapeMarkdown(null), '');

  const note = toMarkdown(summaryOf([
    row({ id: 'ND-1', subject: '**Urgent**\n## Fake heading', lastAuthorRole: 'customer', lastAuthorName: '[x](y)' }),
  ]));
  ok(!note.includes('\n## Fake heading'), 'a subject cannot start a heading');
  includes(note, String.raw`\*\*Urgent\*\* \#\# Fake heading`);
  includes(note, String.raw`Reply to \[x\](y).`);
}
