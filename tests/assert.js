/**
 * A tiny assertion helper, so the same test cases run under Node and in a
 * browser page without any dependency.
 */

export class AssertionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AssertionError';
  }
}

function show(value) {
  if (typeof value === 'string') return JSON.stringify(value);
  try {
    const text = JSON.stringify(value);
    return text === undefined ? String(value) : text;
  } catch (error) {
    return String(value);
  }
}

function fail(message, detail) {
  throw new AssertionError(message ? `${message}: ${detail}` : detail);
}

export function ok(value, message) {
  if (!value) fail(message, `expected a truthy value, got ${show(value)}`);
}

export function equal(actual, expected, message) {
  if (!Object.is(actual, expected)) fail(message, `expected ${show(expected)}, got ${show(actual)}`);
}

function sameDeep(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && sameDeep(a[key], b[key]));
}

export function deepEqual(actual, expected, message) {
  if (!sameDeep(actual, expected)) fail(message, `expected ${show(expected)}, got ${show(actual)}`);
}

export function includes(text, part, message) {
  if (typeof text !== 'string' || !text.includes(part)) {
    fail(message, `expected ${show(text)} to include ${show(part)}`);
  }
}

export function throws(fn, pattern, message) {
  let thrown = null;
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  if (!thrown) fail(message, 'expected the function to throw');
  if (pattern && !pattern.test(String(thrown.message))) {
    fail(message, `expected the error to match ${pattern}, got ${show(String(thrown.message))}`);
  }
}
