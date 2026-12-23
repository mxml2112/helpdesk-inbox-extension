/**
 * Thresholds: changing them changes the outcome, and bad values are refused.
 * Pure; runs under Node and in the browser.
 */

import { deepEqual, equal, ok } from '../assert.js';
import {
  DEFAULT_THRESHOLDS,
  THRESHOLD_LIMITS,
  evaluateRow,
  resolveThresholds,
  validateThresholds,
} from '../../extension/core/rules.js';
import { DAY, MINUTE, NOW, at, row } from './fixtures.js';

export function testDefaults() {
  deepEqual({ ...DEFAULT_THRESHOLDS }, { slaWarningMinutes: 120, nudgeAfterDays: 3 });
}

export function testANarrowerSlaWindowStopsTheRuleFiring() {
  const raw = row({ slaDueAt: at(45 * MINUTE) });
  equal(evaluateRow(raw, NOW).rule, 'sla_at_risk');
  equal(evaluateRow(raw, NOW, { slaWarningMinutes: 30 }).rule, 'awaiting_customer');
  equal(evaluateRow(raw, NOW, { slaWarningMinutes: 45 }).rule, 'sla_at_risk');
}

export function testAWiderSlaWindowCatchesMore() {
  const raw = row({ slaDueAt: at(6 * 60 * MINUTE) });
  equal(evaluateRow(raw, NOW).bucket, 'waiting_customer');
  equal(evaluateRow(raw, NOW, { slaWarningMinutes: 480 }).bucket, 'act_now');
}

export function testNudgeDaysMoveTheNudge() {
  const raw = row({ lastMessageAt: at(-6 * DAY) });
  equal(evaluateRow(raw, NOW).rule, 'nudge_due');
  const patient = evaluateRow(raw, NOW, { nudgeAfterDays: 7 });
  equal(patient.rule, 'awaiting_customer');
  equal(patient.nextAction, 'Wait for the customer; a nudge is due in 1 d.');
  equal(evaluateRow(row({ lastMessageAt: at(-DAY) }), NOW, { nudgeAfterDays: 1 }).rule, 'nudge_due');
}

export function testOneThresholdCanChangeWithoutTheOther() {
  deepEqual(resolveThresholds({ nudgeAfterDays: 5 }), { slaWarningMinutes: 120, nudgeAfterDays: 5 });
}

export function testValidationAcceptsNumbersAndDigitStrings() {
  const result = validateThresholds({ slaWarningMinutes: ' 90 ', nudgeAfterDays: 2 });
  ok(result.ok);
  deepEqual(result.values, { slaWarningMinutes: 90, nudgeAfterDays: 2 });
  deepEqual(result.errors, {});
}

export function testValidationAcceptsTheLimitsThemselves() {
  const low = validateThresholds({
    slaWarningMinutes: THRESHOLD_LIMITS.slaWarningMinutes.min,
    nudgeAfterDays: THRESHOLD_LIMITS.nudgeAfterDays.min,
  });
  const high = validateThresholds({
    slaWarningMinutes: THRESHOLD_LIMITS.slaWarningMinutes.max,
    nudgeAfterDays: THRESHOLD_LIMITS.nudgeAfterDays.max,
  });
  ok(low.ok && high.ok);
}

export function testValidationRefusesBadValues() {
  const bad = [4, 1441, 2.5, -10, NaN, Infinity, '', 'soon', '1e2', '12.0', null, undefined, true, [30]];
  for (const value of bad) {
    const result = validateThresholds({ slaWarningMinutes: value, nudgeAfterDays: 3 });
    ok(!result.ok, `slaWarningMinutes ${String(value)} is refused`);
    ok(typeof result.errors.slaWarningMinutes === 'string' && result.errors.slaWarningMinutes.length > 0);
    equal(result.values.nudgeAfterDays, 3, 'the valid field is still returned');
    ok(!('slaWarningMinutes' in result.values));
  }
  ok(!validateThresholds({ slaWarningMinutes: 120, nudgeAfterDays: 0 }).ok);
  ok(!validateThresholds({ slaWarningMinutes: 120, nudgeAfterDays: 31 }).ok);
  ok(!validateThresholds(null).ok);
}

export function testInvalidStoredValuesFallBackToTheDefaultPerField() {
  deepEqual(resolveThresholds(undefined), { ...DEFAULT_THRESHOLDS });
  deepEqual(resolveThresholds('nonsense'), { ...DEFAULT_THRESHOLDS });
  deepEqual(
    resolveThresholds({ slaWarningMinutes: 99999, nudgeAfterDays: 10 }),
    { slaWarningMinutes: 120, nudgeAfterDays: 10 },
  );
  // A bad threshold never breaks evaluation.
  equal(evaluateRow(row({ slaDueAt: at(45 * MINUTE) }), NOW, { slaWarningMinutes: 'x' }).rule, 'sla_at_risk');
}
