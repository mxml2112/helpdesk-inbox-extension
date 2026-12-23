/**
 * Pure summary and hand-over note. No DOM, no browser API.
 */

import { BUCKETS, BUCKET_LABELS, compareUrgency, formatUtc } from './rules.js';

function byOldestMessage(a, b) {
  return a.facts.lastMessageAt - b.facts.lastMessageAt || (a.id < b.id ? -1 : 1);
}

function byFollowUp(a, b) {
  return a.facts.followUpAt - b.facts.followUpAt || (a.id < b.id ? -1 : 1);
}

/**
 * Groups evaluated rows for the badge, the panel and the hand-over note.
 * The result is plain data, so it can be sent between extension contexts.
 */
export function summarize(results, now) {
  const buckets = {};
  for (const bucket of BUCKETS) buckets[bucket] = [];
  const unreadable = [];
  let ignored = 0;

  for (const result of results) {
    if (result.status === 'unreadable') unreadable.push(result);
    else if (result.status === 'ignored') ignored += 1;
    else buckets[result.bucket].push(result);
  }

  buckets.act_now.sort(compareUrgency);
  buckets.waiting_customer.sort(byOldestMessage);
  buckets.waiting_engineering.sort(byOldestMessage);
  buckets.scheduled.sort(byFollowUp);

  const counts = { unreadable: unreadable.length, ignored };
  for (const bucket of BUCKETS) counts[bucket] = buckets[bucket].length;

  return { now, total: results.length, counts, buckets, unreadable };
}

/** Escapes characters that Markdown would treat as formatting. */
export function escapeMarkdown(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\\`*_[\]<>#|~])/g, '\\$1');
}

function titleLine(result) {
  const id = escapeMarkdown(result.id || 'No id');
  const parts = [result.customer, result.subject].map(escapeMarkdown).filter(Boolean);
  return parts.length ? `**${id}** ${parts.join(': ')}` : `**${id}**`;
}

function sentences(reasons) {
  return `${reasons.map((reason) => escapeMarkdown(reason.text)).join('. ')}.`;
}

/**
 * Renders the summary as a Markdown hand-over note. Deterministic: the same
 * summary always gives the same text.
 */
export function toMarkdown(summary, options = {}) {
  const title = options.title || 'Inbox hand-over';
  const { counts, buckets } = summary;
  const lines = [`# ${escapeMarkdown(title)}`, ''];

  const read = `${summary.total} conversation${summary.total === 1 ? '' : 's'} read`;
  lines.push(`Snapshot: ${formatUtc(summary.now)}. ${read}.`, '');

  const tally = BUCKETS.map((bucket) => `${BUCKET_LABELS[bucket]}: ${counts[bucket]}`);
  if (counts.unreadable > 0) tally.push(`Unreadable: ${counts.unreadable}`);
  if (counts.ignored > 0) tally.push(`Closed, skipped: ${counts.ignored}`);
  lines.push(tally.join(' | '), '');

  lines.push(`## ${BUCKET_LABELS.act_now} (${counts.act_now})`, '');
  if (counts.act_now === 0) {
    lines.push('Nothing needs action right now.', '');
  } else {
    buckets.act_now.forEach((result, index) => {
      lines.push(`${index + 1}. ${titleLine(result)}`);
      lines.push(`   - Why: ${sentences(result.reasons)}`);
      lines.push(`   - Next: ${escapeMarkdown(result.nextAction)}`);
    });
    lines.push('');
  }

  for (const bucket of BUCKETS.filter((name) => name !== 'act_now')) {
    if (counts[bucket] === 0) continue;
    lines.push(`## ${BUCKET_LABELS[bucket]} (${counts[bucket]})`, '');
    for (const result of buckets[bucket]) {
      lines.push(`- ${titleLine(result)}`);
      lines.push(`  - ${escapeMarkdown(result.nextAction)}`);
    }
    lines.push('');
  }

  if (counts.unreadable > 0) {
    lines.push(`## Unreadable (${counts.unreadable})`, '');
    for (const result of summary.unreadable) {
      lines.push(`- ${titleLine(result)}`);
      lines.push(`  - Could not read: ${sentences(result.reasons)} Check it by hand.`);
    }
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}
