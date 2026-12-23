/**
 * Pure "whose turn is it" rules.
 *
 * No DOM, no browser API, no clock: every function takes plain values and
 * `now` is always passed in as a millisecond timestamp. This file runs
 * unchanged in the extension, in the static demo and under Node in CI.
 */

export const BUCKETS = Object.freeze([
  'act_now',
  'waiting_customer',
  'waiting_engineering',
  'scheduled',
]);

export const BUCKET_LABELS = Object.freeze({
  act_now: 'Your turn',
  waiting_customer: 'Waiting on customer',
  waiting_engineering: 'Waiting on engineering',
  scheduled: 'Scheduled',
});

/**
 * Rules in precedence order. The first five put a conversation in `act_now`;
 * the last three only apply when none of the first five fired.
 */
export const RULES = Object.freeze([
  { id: 'sla_at_risk', bucket: 'act_now', label: 'SLA at risk' },
  { id: 'customer_replied', bucket: 'act_now', label: 'Customer replied' },
  { id: 'follow_up_due', bucket: 'act_now', label: 'Follow-up due' },
  { id: 'escalation_updated', bucket: 'act_now', label: 'Escalation updated' },
  { id: 'nudge_due', bucket: 'act_now', label: 'Nudge due' },
  { id: 'follow_up_scheduled', bucket: 'scheduled', label: 'Follow-up scheduled' },
  { id: 'escalation_pending', bucket: 'waiting_engineering', label: 'Escalation pending' },
  { id: 'awaiting_customer', bucket: 'waiting_customer', label: 'Awaiting customer' },
]);

export const DEFAULT_THRESHOLDS = Object.freeze({
  /** An SLA due within this many minutes (or already breached) needs action. */
  slaWarningMinutes: 120,
  /** Days without a customer reply before a nudge is suggested. */
  nudgeAfterDays: 3,
});

export const THRESHOLD_LIMITS = Object.freeze({
  slaWarningMinutes: Object.freeze({ min: 5, max: 1440 }),
  nudgeAfterDays: Object.freeze({ min: 1, max: 30 }),
});

const STATES = ['open', 'waiting_customer', 'waiting_engineering', 'snoozed', 'closed'];
const ROLES = ['customer', 'agent'];
const PRIORITIES = ['urgent', 'high', 'normal', 'low'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

// A date, or a date and time that states its time zone. A time without a zone
// would be read in the viewer's local zone, which is a guess, so it is refused.
const ISO_TIME = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

/* ----------------------------------------------------------------------------
 * Thresholds
 * ------------------------------------------------------------------------- */

/**
 * Validates user-supplied thresholds (numbers or digit strings).
 * @returns {{ ok: boolean, values: Record<string, number>, errors: Record<string, string> }}
 */
export function validateThresholds(input) {
  const values = {};
  const errors = {};
  for (const key of Object.keys(DEFAULT_THRESHOLDS)) {
    const { min, max } = THRESHOLD_LIMITS[key];
    const raw = input && typeof input === 'object' ? input[key] : undefined;
    let number = NaN;
    if (typeof raw === 'number') {
      number = raw;
    } else if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
      number = Number(raw.trim());
    }
    if (!Number.isInteger(number)) {
      errors[key] = `Enter a whole number between ${min} and ${max}.`;
    } else if (number < min || number > max) {
      errors[key] = `Must be between ${min} and ${max}.`;
    } else {
      values[key] = number;
    }
  }
  return { ok: Object.keys(errors).length === 0, values, errors };
}

/** Returns usable thresholds: valid fields from `input`, defaults for the rest. */
export function resolveThresholds(input) {
  return { ...DEFAULT_THRESHOLDS, ...validateThresholds(input).values };
}

/* ----------------------------------------------------------------------------
 * Formatting
 * ------------------------------------------------------------------------- */

/** "45 min", "2 h 40 min", "6 d 5 h". Always positive. */
export function formatDuration(ms) {
  const totalMinutes = Math.round(Math.abs(ms) / MINUTE);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? `${days} d ${restHours} h` : `${days} d`;
}

/** "18 Nov 2026, 14:00 UTC". UTC on purpose, so output never depends on the machine. */
export function formatUtc(ms) {
  const date = new Date(ms);
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ` +
    `${two(date.getUTCHours())}:${two(date.getUTCMinutes())} UTC`;
}

/* ----------------------------------------------------------------------------
 * Parsing: raw row (strings read from a page) -> facts, or a list of problems
 * ------------------------------------------------------------------------- */

function clean(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

function clip(text) {
  return text.length > 40 ? `${text.slice(0, 37)}...` : text;
}

function readTime(value, label, required, problems) {
  const text = clean(value);
  if (!text) {
    if (required) problems.push(`${label} is missing`);
    return null;
  }
  if (!ISO_TIME.test(text)) {
    problems.push(`${label} is not an ISO 8601 time with a time zone ("${clip(text)}")`);
    return null;
  }
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) {
    problems.push(`${label} is not a real date ("${clip(text)}")`);
    return null;
  }
  return ms;
}

function readEnum(value, allowed, label, problems) {
  const text = clean(value).toLowerCase();
  if (!text) {
    problems.push(`${label} is missing`);
    return null;
  }
  if (!allowed.includes(text)) {
    problems.push(`${label} "${clip(text)}" is not recognised`);
    return null;
  }
  return text;
}

/**
 * Turns one raw row into typed facts. Anything that cannot be read with
 * certainty becomes a problem; nothing is defaulted or guessed, with one
 * documented exception: priority only affects ordering, so an unknown
 * priority is kept as `null` instead of making the row unreadable.
 *
 * @returns {{ ok: true, facts: object } | { ok: false, id: string|null, subject: string, customer: string, problems: string[] }}
 */
export function parseRow(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const problems = [];

  const id = clean(source.id);
  if (!id) problems.push('Conversation id is missing');

  const subject = clean(source.subject);
  const customer = clean(source.customer);
  const priorityText = clean(source.priority).toLowerCase();
  const priority = PRIORITIES.includes(priorityText) ? priorityText : null;

  const state = readEnum(source.state, STATES, 'State', problems);
  const lastAuthorRole = readEnum(source.lastAuthorRole, ROLES, 'Last message author', problems);
  const lastMessageAt = readTime(source.lastMessageAt, 'Last message time', true, problems);
  const followUpAt = readTime(source.followUpAt, 'Follow-up date', false, problems);
  const slaDueAt = readTime(source.slaDueAt, 'SLA due time', false, problems);

  const escalationKey = clean(source.escalationKey) || null;
  const escalationUpdatedAt = readTime(source.escalationUpdatedAt, 'Escalation update time', false, problems);
  if (escalationKey && escalationUpdatedAt === null && !clean(source.escalationUpdatedAt)) {
    problems.push(`Escalation ${clip(escalationKey)} has no last-update time`);
  }
  if (!escalationKey && clean(source.escalationUpdatedAt)) {
    problems.push('Escalation update time has no escalation key');
  }

  if (problems.length > 0) {
    return { ok: false, id: id || null, subject, customer, problems };
  }
  return {
    ok: true,
    facts: {
      id,
      customer,
      subject,
      priority,
      state,
      lastAuthorRole,
      lastAuthorName: clean(source.lastAuthorName),
      lastMessageAt,
      followUpAt,
      slaDueAt,
      escalationKey,
      escalationUpdatedAt,
      assignee: clean(source.assignee),
    },
  };
}

/* ----------------------------------------------------------------------------
 * Rules
 * ------------------------------------------------------------------------- */

function assertNow(now) {
  if (typeof now !== 'number' || !Number.isFinite(now)) {
    throw new TypeError('The rules need "now" as a finite millisecond timestamp.');
  }
}

function bucketOf(ruleId) {
  return RULES.find((rule) => rule.id === ruleId).bucket;
}

/**
 * Applies the rules to parsed facts.
 *
 * @param {object} facts       Output of parseRow().facts.
 * @param {number} now         Millisecond timestamp. Never read from a clock here.
 * @param {object} [thresholds] Partial thresholds; invalid fields fall back to defaults.
 * @returns {{ id, subject, customer, status: 'ok'|'ignored', bucket, rule, reasons: {rule, text}[], nextAction, facts, problems: string[] }}
 */
export function evaluate(facts, now, thresholds) {
  assertNow(now);
  const limits = resolveThresholds(thresholds);
  const base = {
    id: facts.id,
    subject: facts.subject,
    customer: facts.customer,
    facts,
    problems: [],
  };

  if (facts.state === 'closed') {
    return {
      ...base,
      status: 'ignored',
      bucket: null,
      rule: 'closed',
      reasons: [{ rule: 'closed', text: 'Conversation is closed' }],
      nextAction: 'Nothing to do: the conversation is closed.',
    };
  }

  const fired = [];
  const fire = (rule, text, nextAction) => fired.push({ rule, text, nextAction });
  const sinceLastMessage = now - facts.lastMessageAt;

  // 1. SLA due inside the warning window, or already breached.
  if (facts.slaDueAt !== null && facts.slaDueAt - now <= limits.slaWarningMinutes * MINUTE) {
    const gap = formatDuration(facts.slaDueAt - now);
    if (facts.slaDueAt <= now) {
      fire('sla_at_risk', `SLA breached ${gap} ago`, `Reply now: the SLA was due ${gap} ago.`);
    } else {
      fire('sla_at_risk', `SLA due in ${gap}`, `Reply within ${gap} to keep the SLA.`);
    }
  }

  // 2. The customer wrote last.
  if (facts.lastAuthorRole === 'customer') {
    const who = facts.lastAuthorName || 'the customer';
    fire(
      'customer_replied',
      `${facts.lastAuthorName || 'The customer'} replied last, ${formatDuration(sinceLastMessage)} ago`,
      // Names such as "Linus V." already end with a full stop.
      `Reply to ${who}${who.endsWith('.') ? '' : '.'}`,
    );
  }

  // 3. The follow-up date has been reached.
  if (facts.followUpAt !== null && facts.followUpAt <= now) {
    fire(
      'follow_up_due',
      `Follow-up date reached (${formatUtc(facts.followUpAt)})`,
      'Follow up with the customer: the date you set has been reached.',
    );
  }

  // 4. The linked escalation moved after the last message in the conversation.
  if (facts.escalationKey && facts.escalationUpdatedAt > facts.lastMessageAt) {
    fire(
      'escalation_updated',
      `${facts.escalationKey} was updated after your last message`,
      `Read the update on ${facts.escalationKey} and relay it to the customer.`,
    );
  }

  // 5. Nobody is holding the conversation and the customer has gone quiet.
  if (
    facts.lastAuthorRole === 'agent' &&
    facts.followUpAt === null &&
    !facts.escalationKey &&
    sinceLastMessage >= limits.nudgeAfterDays * DAY
  ) {
    fire(
      'nudge_due',
      `No customer reply for ${formatDuration(sinceLastMessage)}`,
      'Nudge the customer, or close the conversation if it is done.',
    );
  }

  if (fired.length === 0) {
    // Nothing needs action. Say who or what the conversation is waiting for.
    if (facts.followUpAt !== null) {
      const when = formatUtc(facts.followUpAt);
      fire('follow_up_scheduled', `Follow-up set for ${when}`, `Nothing to do until ${when}.`);
    }
    if (facts.escalationKey) {
      fire(
        'escalation_pending',
        `Waiting on ${facts.escalationKey}, no update since your last message`,
        `Wait for engineering to update ${facts.escalationKey}.`,
      );
    }
    if (fired.length === 0) {
      const nudgeIn = formatDuration(facts.lastMessageAt + limits.nudgeAfterDays * DAY - now);
      fire(
        'awaiting_customer',
        `You replied last, ${formatDuration(sinceLastMessage)} ago`,
        `Wait for the customer; a nudge is due in ${nudgeIn}.`,
      );
    }
  }

  const deciding = fired[0];
  return {
    ...base,
    status: 'ok',
    bucket: bucketOf(deciding.rule),
    rule: deciding.rule,
    reasons: fired.map(({ rule, text }) => ({ rule, text })),
    nextAction: deciding.nextAction,
  };
}

/**
 * Parses and evaluates one raw row. A row that cannot be read is returned as
 * `status: 'unreadable'` with the list of problems and no bucket.
 */
export function evaluateRow(raw, now, thresholds) {
  assertNow(now);
  const parsed = parseRow(raw);
  if (!parsed.ok) {
    return {
      id: parsed.id,
      subject: parsed.subject,
      customer: parsed.customer,
      status: 'unreadable',
      bucket: null,
      rule: 'unreadable',
      reasons: parsed.problems.map((text) => ({ rule: 'unreadable', text })),
      nextAction: 'Open the conversation and check it by hand.',
      facts: null,
      problems: parsed.problems,
    };
  }
  return evaluate(parsed.facts, now, thresholds);
}

export function evaluateAll(rawRows, now, thresholds) {
  assertNow(now);
  return rawRows.map((raw) => evaluateRow(raw, now, thresholds));
}

/* ----------------------------------------------------------------------------
 * Ordering
 * ------------------------------------------------------------------------- */

function priorityRank(result) {
  const index = PRIORITIES.indexOf(result.facts.priority);
  return index === -1 ? PRIORITIES.indexOf('normal') : index;
}

/**
 * Sort order for the act-now list, most urgent first: SLA items by due time,
 * then by priority, then the conversation that has waited longest.
 */
export function compareUrgency(a, b) {
  const aSla = a.rule === 'sla_at_risk';
  const bSla = b.rule === 'sla_at_risk';
  if (aSla !== bSla) return aSla ? -1 : 1;
  if (aSla && a.facts.slaDueAt !== b.facts.slaDueAt) return a.facts.slaDueAt - b.facts.slaDueAt;
  const byPriority = priorityRank(a) - priorityRank(b);
  if (byPriority !== 0) return byPriority;
  if (a.facts.lastMessageAt !== b.facts.lastMessageAt) return a.facts.lastMessageAt - b.facts.lastMessageAt;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}
