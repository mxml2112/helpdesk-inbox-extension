/**
 * The rules: every rule with a firing case and a near miss, precedence, and
 * `now` injection. Pure; runs under Node and in the browser.
 */

import { deepEqual, equal, includes, ok, throws } from '../assert.js';
import {
  BUCKETS,
  RULES,
  compareUrgency,
  evaluate,
  evaluateAll,
  evaluateRow,
  formatDuration,
  formatUtc,
  parseRow,
} from '../../extension/core/rules.js';
import { DAY, HOUR, MINUTE, NOW, at, row } from './fixtures.js';

const run = (overrides, now = NOW, thresholds) => evaluateRow(row(overrides), now, thresholds);
const rulesOf = (result) => result.reasons.map((reason) => reason.rule);

/* ------------------------------------------------------------- parsing */

export function testParseRowTurnsStringsIntoFacts() {
  const parsed = parseRow(row({
    priority: 'High',
    followUpAt: '2026-11-19',
    slaDueAt: '2026-11-18T16:30:00+02:00',
    escalationKey: ' ENG-311 ',
    escalationUpdatedAt: at(-2 * HOUR),
  }));
  ok(parsed.ok, 'row is readable');
  equal(parsed.facts.priority, 'high');
  equal(parsed.facts.lastMessageAt, NOW - HOUR);
  equal(parsed.facts.followUpAt, Date.UTC(2026, 10, 19), 'a date alone means 00:00 UTC');
  equal(parsed.facts.slaDueAt, Date.UTC(2026, 10, 18, 14, 30), 'the stated offset is honoured');
  equal(parsed.facts.escalationKey, 'ENG-311');
}

/* -------------------------------------------------------- 1. sla_at_risk */

export function testSlaFiresInsideTheWarningWindow() {
  const result = run({ slaDueAt: at(45 * MINUTE) });
  equal(result.bucket, 'act_now');
  equal(result.rule, 'sla_at_risk');
  equal(result.reasons[0].text, 'SLA due in 45 min');
  equal(result.nextAction, 'Reply within 45 min to keep the SLA.');
}

export function testSlaFiresExactlyAtTheWindowEdge() {
  equal(run({ slaDueAt: at(120 * MINUTE) }).rule, 'sla_at_risk');
}

export function testSlaNearMissOneMinuteOutsideTheWindow() {
  const result = run({ slaDueAt: at(121 * MINUTE) });
  equal(result.bucket, 'waiting_customer');
  equal(result.rule, 'awaiting_customer');
}

export function testSlaBreachedIsReportedAsBreached() {
  const result = run({ slaDueAt: at(-35 * MINUTE) });
  equal(result.rule, 'sla_at_risk');
  equal(result.reasons[0].text, 'SLA breached 35 min ago');
  equal(result.nextAction, 'Reply now: the SLA was due 35 min ago.');
}

/* --------------------------------------------------- 2. customer_replied */

export function testCustomerRepliedFires() {
  const result = run({ lastAuthorRole: 'customer', lastAuthorName: 'Linus V.', lastMessageAt: at(-50 * MINUTE) });
  equal(result.bucket, 'act_now');
  equal(result.rule, 'customer_replied');
  equal(result.reasons[0].text, 'Linus V. replied last, 50 min ago');
  equal(result.nextAction, 'Reply to Linus V.');
}

export function testCustomerRepliedNearMissAgentWroteLast() {
  const result = run({ lastAuthorRole: 'agent' });
  equal(result.bucket, 'waiting_customer');
  equal(result.rule, 'awaiting_customer');
}

export function testCustomerRepliedBeatsAWaitingState() {
  // The page says "waiting on customer", the facts say the customer answered.
  equal(run({ state: 'waiting_customer', lastAuthorRole: 'customer' }).bucket, 'act_now');
}

export function testCustomerRepliedWithoutANameStaysGeneric() {
  const result = run({ lastAuthorRole: 'customer', lastAuthorName: null });
  includes(result.reasons[0].text, 'The customer replied last');
  equal(result.nextAction, 'Reply to the customer.');
}

/* ------------------------------------------------------ 3. follow_up_due */

export function testFollowUpDueFiresWhenTheDateIsReached() {
  const result = run({ state: 'snoozed', followUpAt: at(0) });
  equal(result.bucket, 'act_now');
  equal(result.rule, 'follow_up_due');
  equal(result.reasons[0].text, 'Follow-up date reached (18 Nov 2026, 14:00 UTC)');
}

export function testFollowUpNearMissOneMinuteInTheFuture() {
  const result = run({ state: 'snoozed', followUpAt: at(MINUTE) });
  equal(result.bucket, 'scheduled');
  equal(result.rule, 'follow_up_scheduled');
  equal(result.nextAction, 'Nothing to do until 18 Nov 2026, 14:01 UTC.');
}

export function testFollowUpDateWithoutATimeCountsFromMidnightUtc() {
  equal(run({ followUpAt: '2026-11-18' }).rule, 'follow_up_due');
  equal(run({ followUpAt: '2026-11-19' }).rule, 'follow_up_scheduled');
}

/* ------------------------------------------------- 4. escalation_updated */

export function testEscalationUpdatedFiresAfterTheLastMessage() {
  const result = run({
    state: 'waiting_engineering',
    lastMessageAt: at(-2 * DAY),
    escalationKey: 'ENG-298',
    escalationUpdatedAt: at(-2 * DAY + MINUTE),
  });
  equal(result.bucket, 'act_now');
  equal(result.rule, 'escalation_updated');
  equal(result.nextAction, 'Read the update on ENG-298 and relay it to the customer.');
}

export function testEscalationNearMissUpdatedAtTheSameMomentOrBefore() {
  for (const updated of [at(-2 * DAY), at(-2 * DAY - MINUTE)]) {
    const result = run({
      state: 'waiting_engineering',
      lastMessageAt: at(-2 * DAY),
      escalationKey: 'ENG-298',
      escalationUpdatedAt: updated,
    });
    equal(result.bucket, 'waiting_engineering');
    equal(result.rule, 'escalation_pending');
    equal(result.nextAction, 'Wait for engineering to update ENG-298.');
  }
}

/* ---------------------------------------------------------- 5. nudge_due */

export function testNudgeFiresAfterTheQuietPeriod() {
  const result = run({ state: 'waiting_customer', lastMessageAt: at(-3 * DAY) });
  equal(result.bucket, 'act_now');
  equal(result.rule, 'nudge_due');
  equal(result.reasons[0].text, 'No customer reply for 3 d');
}

export function testNudgeNearMissOneMinuteEarly() {
  const result = run({ state: 'waiting_customer', lastMessageAt: at(-3 * DAY + MINUTE) });
  equal(result.bucket, 'waiting_customer');
  equal(result.rule, 'awaiting_customer');
  equal(result.nextAction, 'Wait for the customer; a nudge is due in 1 min.');
}

export function testNudgeDoesNotFireWhenSomethingElseHoldsTheConversation() {
  const quiet = { lastMessageAt: at(-10 * DAY) };
  equal(run({ ...quiet, followUpAt: at(DAY) }).rule, 'follow_up_scheduled');
  equal(
    run({ ...quiet, escalationKey: 'ENG-277', escalationUpdatedAt: at(-11 * DAY) }).rule,
    'escalation_pending',
  );
}

/* ------------------------------------------------------------ precedence */

export function testPrecedenceFollowsTheDocumentedOrder() {
  // Each fact below makes exactly one act-now rule fire.
  const facts = {
    sla_at_risk: { slaDueAt: at(10 * MINUTE) },
    customer_replied: { lastAuthorRole: 'customer' },
    follow_up_due: { followUpAt: at(-HOUR) },
    escalation_updated: { escalationKey: 'ENG-1', escalationUpdatedAt: at(-MINUTE) },
  };
  const order = Object.keys(facts);
  deepEqual(order, RULES.slice(0, 4).map((rule) => rule.id), 'test order matches RULES');

  for (let first = 0; first < order.length; first += 1) {
    const active = order.slice(first);
    const result = run(Object.assign({}, ...active.map((id) => facts[id])));
    equal(result.bucket, 'act_now');
    equal(result.rule, active[0], `deciding rule with ${active.join(' + ')}`);
    deepEqual(rulesOf(result), active, 'supporting reasons keep precedence order');
  }
}

export function testNudgeIsTheLastActNowRule() {
  // An old agent message with an SLA: both fire, the SLA decides.
  const result = run({ lastMessageAt: at(-5 * DAY), slaDueAt: at(-MINUTE) });
  deepEqual(rulesOf(result), ['sla_at_risk', 'nudge_due']);
}

export function testScheduledBeatsWaitingOnEngineering() {
  const result = run({
    followUpAt: at(2 * DAY),
    escalationKey: 'ENG-303',
    escalationUpdatedAt: at(-3 * DAY),
    lastMessageAt: at(-2 * DAY),
  });
  equal(result.bucket, 'scheduled');
  deepEqual(rulesOf(result), ['follow_up_scheduled', 'escalation_pending']);
}

export function testClosedConversationsAreIgnored() {
  const result = run({ state: 'closed', lastAuthorRole: 'customer', slaDueAt: at(-HOUR) });
  equal(result.status, 'ignored');
  equal(result.bucket, null);
  equal(result.rule, 'closed');
}

export function testEveryBucketIsReachable() {
  const results = evaluateAll(
    [
      row({ lastAuthorRole: 'customer' }),
      row(),
      row({ escalationKey: 'ENG-1', escalationUpdatedAt: at(-DAY) }),
      row({ followUpAt: at(DAY) }),
    ],
    NOW,
  );
  deepEqual(results.map((result) => result.bucket), BUCKETS);
  ok(results.every((result) => result.status === 'ok' && result.nextAction.length > 0));
}

/* ------------------------------------------------------- `now` injection */

export function testTheSameRowChangesBucketAsNowMoves() {
  const raw = row({ lastMessageAt: at(0), followUpAt: at(2 * DAY) });
  equal(evaluateRow(raw, NOW + DAY).bucket, 'scheduled');
  equal(evaluateRow(raw, NOW + 2 * DAY).bucket, 'act_now');

  const quiet = row({ lastMessageAt: at(0) });
  equal(evaluateRow(quiet, NOW + 3 * DAY - 1).bucket, 'waiting_customer');
  equal(evaluateRow(quiet, NOW + 3 * DAY).bucket, 'act_now');
}

export function testNowIsRequiredAndMustBeANumber() {
  const facts = parseRow(row()).facts;
  throws(() => evaluate(facts), /now/);
  throws(() => evaluate(facts, new Date(NOW)), /now/);
  throws(() => evaluateRow(row(), NaN), /now/);
  throws(() => evaluateAll([row()], '2026-11-18'), /now/);
}

export function testTheRulesNeverReadTheSystemClock() {
  const realNow = Date.now;
  Date.now = () => {
    throw new Error('the rules read the system clock');
  };
  try {
    const results = evaluateAll(
      [row(), row({ lastAuthorRole: 'customer', slaDueAt: at(HOUR), followUpAt: at(-HOUR) })],
      NOW,
    );
    equal(results.length, 2);
  } finally {
    Date.now = realNow;
  }
}

/* ---------------------------------------------------- ordering, formatting */

export function testUrgencyOrder() {
  const results = evaluateAll(
    [
      row({ id: 'low-old', priority: 'low', lastAuthorRole: 'customer', lastMessageAt: at(-9 * HOUR) }),
      row({ id: 'normal-new', lastAuthorRole: 'customer', lastMessageAt: at(-HOUR) }),
      row({ id: 'normal-old', lastAuthorRole: 'customer', lastMessageAt: at(-5 * HOUR) }),
      row({ id: 'urgent', priority: 'urgent', lastAuthorRole: 'customer' }),
      row({ id: 'sla-later', priority: 'low', slaDueAt: at(HOUR) }),
      row({ id: 'sla-breached', priority: 'low', slaDueAt: at(-HOUR) }),
      row({ id: 'no-priority', priority: null, lastAuthorRole: 'customer', lastMessageAt: at(-7 * HOUR) }),
    ],
    NOW,
  );
  deepEqual(
    results.sort(compareUrgency).map((result) => result.id),
    ['sla-breached', 'sla-later', 'urgent', 'no-priority', 'normal-old', 'normal-new', 'low-old'],
  );
}

export function testFormatting() {
  equal(formatDuration(0), '0 min');
  equal(formatDuration(59 * MINUTE), '59 min');
  equal(formatDuration(HOUR), '1 h');
  equal(formatDuration(-(2 * HOUR + 40 * MINUTE)), '2 h 40 min');
  equal(formatDuration(DAY), '1 d');
  equal(formatDuration(6 * DAY + 5 * HOUR + 10 * MINUTE), '6 d 5 h');
  equal(formatUtc(NOW), '18 Nov 2026, 14:00 UTC');
  equal(formatUtc(Date.UTC(2027, 0, 3, 9, 5)), '3 Jan 2027, 09:05 UTC');
}
