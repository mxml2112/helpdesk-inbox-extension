/**
 * Unreadable rows: a row that cannot be read with certainty is reported, with
 * the reason, and is never put in a bucket. Pure; runs under Node and in the
 * browser.
 */

import { deepEqual, equal, includes, ok } from '../assert.js';
import { evaluateAll, evaluateRow, parseRow } from '../../extension/core/rules.js';
import { summarize } from '../../extension/core/summary.js';
import { HOUR, NOW, at, row } from './fixtures.js';

function unreadable(overrides, expectedProblem) {
  const result = evaluateRow(row(overrides), NOW);
  equal(result.status, 'unreadable', `status for ${JSON.stringify(overrides)}`);
  equal(result.bucket, null);
  equal(result.rule, 'unreadable');
  equal(result.facts, null);
  ok(result.problems.length > 0);
  includes(result.problems.join(' | '), expectedProblem);
  deepEqual(result.reasons.map((reason) => reason.text), result.problems);
  equal(result.nextAction, 'Open the conversation and check it by hand.');
  return result;
}

export function testMissingRequiredFields() {
  unreadable({ id: null }, 'Conversation id is missing');
  unreadable({ id: '   ' }, 'Conversation id is missing');
  unreadable({ state: null }, 'State is missing');
  unreadable({ lastAuthorRole: null }, 'Last message author is missing');
  unreadable({ lastMessageAt: null }, 'Last message time is missing');
  unreadable({ lastMessageAt: '' }, 'Last message time is missing');
}

export function testValuesThatAreNotRecognised() {
  unreadable({ state: 'archived' }, 'State "archived" is not recognised');
  unreadable({ lastAuthorRole: 'bot' }, 'Last message author "bot" is not recognised');
}

export function testTimesThatCannotBeTrusted() {
  unreadable({ lastMessageAt: '2 h ago' }, 'Last message time is not an ISO 8601 time');
  unreadable({ lastMessageAt: '18/11/2026 13:00' }, 'Last message time is not an ISO 8601 time');
  // No time zone: reading it would mean guessing the zone.
  unreadable({ lastMessageAt: '2026-11-18T13:00:00' }, 'Last message time is not an ISO 8601 time');
  unreadable({ lastMessageAt: '2026-13-45T10:00:00Z' }, 'Last message time is not a real date');
}

export function testABrokenOptionalFieldIsNotSilentlyDropped() {
  // If the SLA cell is there but unreadable, "no SLA" would be a guess.
  unreadable({ slaDueAt: 'tomorrow' }, 'SLA due time is not an ISO 8601 time');
  unreadable({ followUpAt: 'next week' }, 'Follow-up date is not an ISO 8601 time');
  unreadable({ escalationKey: 'ENG-1', escalationUpdatedAt: null }, 'Escalation ENG-1 has no last-update time');
  unreadable({ escalationKey: 'ENG-1', escalationUpdatedAt: 'recently' }, 'Escalation update time is not an ISO 8601 time');
  unreadable({ escalationKey: null, escalationUpdatedAt: at(-HOUR) }, 'Escalation update time has no escalation key');
}

export function testEveryProblemIsListed() {
  const result = unreadable({ id: null, state: 'weird', lastMessageAt: null }, 'Conversation id is missing');
  equal(result.problems.length, 3);
  equal(result.id, null);
}

export function testInputThatIsNotARow() {
  for (const raw of [null, undefined, 'text', 42, []]) {
    const result = evaluateRow(raw, NOW);
    equal(result.status, 'unreadable');
    equal(result.id, null);
  }
}

export function testUnknownPriorityOnlyAffectsOrdering() {
  // Documented exception: priority is used for sorting only.
  const parsed = parseRow(row({ priority: 'blocker' }));
  ok(parsed.ok);
  equal(parsed.facts.priority, null);
  ok(parseRow(row({ priority: null })).ok);
}

export function testUnreadableRowsKeepWhatCouldBeRead() {
  const result = evaluateRow(row({ id: 'ND-9', subject: 'Hello', lastMessageAt: null }), NOW);
  equal(result.id, 'ND-9');
  equal(result.subject, 'Hello');
  equal(result.customer, 'MXML Snoopy Company');
}

export function testUnreadableRowsAreCountedApartAndNeverBucketed() {
  const results = evaluateAll(
    [row({ id: 'A', lastAuthorRole: 'customer' }), row({ id: 'B', lastMessageAt: null }), row({ id: 'C' })],
    NOW,
  );
  const summary = summarize(results, NOW);
  equal(summary.total, 3);
  equal(summary.counts.unreadable, 1);
  equal(summary.counts.act_now, 1);
  equal(summary.counts.waiting_customer, 1);
  deepEqual(summary.unreadable.map((result) => result.id), ['B']);
  const bucketed = Object.values(summary.buckets).flat().map((result) => result.id);
  ok(!bucketed.includes('B'));
}
