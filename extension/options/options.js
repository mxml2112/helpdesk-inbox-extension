/**
 * Options page: two thresholds in chrome.storage.sync, validated with the same
 * function the rules use.
 */

import { DEFAULT_THRESHOLDS, THRESHOLD_LIMITS, resolveThresholds, validateThresholds } from '../core/rules.js';

const KEYS = Object.keys(DEFAULT_THRESHOLDS);
const form = document.getElementById('form');
const status = document.getElementById('status');
const input = (key) => document.getElementById(key);

function fill(values) {
  for (const key of KEYS) input(key).value = String(values[key]);
}

function showErrors(errors) {
  for (const key of KEYS) {
    const message = errors[key] || '';
    document.getElementById(`${key}-error`).textContent = message;
    if (message) input(key).setAttribute('aria-invalid', 'true');
    else input(key).removeAttribute('aria-invalid');
  }
}

for (const key of KEYS) {
  const { min, max } = THRESHOLD_LIMITS[key];
  input(key).min = String(min);
  input(key).max = String(max);
  document.getElementById(`${key}-help`).textContent =
    `Whole number from ${min} to ${max}. Default: ${DEFAULT_THRESHOLDS[key]}.`;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = '';
  const entered = Object.fromEntries(KEYS.map((key) => [key, input(key).value]));
  const result = validateThresholds(entered);
  showErrors(result.errors);
  if (!result.ok) {
    input(KEYS.find((key) => result.errors[key])).focus();
    return;
  }
  try {
    await chrome.storage.sync.set({ thresholds: result.values });
    fill(result.values);
    status.textContent = 'Saved. Open inbox tabs update on their own.';
  } catch (error) {
    status.textContent = 'Could not save the thresholds.';
  }
});

document.getElementById('reset').addEventListener('click', async () => {
  showErrors({});
  try {
    await chrome.storage.sync.remove('thresholds');
    fill(DEFAULT_THRESHOLDS);
    status.textContent = 'Reset to the defaults.';
  } catch (error) {
    status.textContent = 'Could not reset the thresholds.';
  }
});

(async () => {
  let stored = {};
  try {
    stored = await chrome.storage.sync.get('thresholds');
  } catch (error) {
    // The defaults are shown.
  }
  fill(resolveThresholds(stored.thresholds));
})();
