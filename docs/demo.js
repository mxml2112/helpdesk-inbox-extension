/**
 * Demo glue. Runs the extension's own modules (copied into docs/core by
 * tools/build_demo.py) as ordinary page scripts, so a visitor can see the
 * layer without installing anything.
 *
 *   ?demo=off       start with the layer off
 *   ?demo=external  do not run the built-in layer; use this to try the
 *                   installed extension against this hosted page
 */

import { pickAdapter } from './core/extract.js';
import { createInboxLayer } from './core/controller.js';
import { mountPanel } from './core/panel-view.js';
import { DEFAULT_THRESHOLDS, validateThresholds } from './core/rules.js';

const root = document.documentElement;
const mode = new URLSearchParams(window.location.search).get('demo');

const toggle = document.getElementById('demo-toggle');
const toggleState = document.getElementById('demo-toggle-state');
const badge = document.getElementById('demo-badge');
const badgeCount = document.getElementById('demo-badge-count');
const thresholdBox = document.getElementById('demo-thresholds');
const note = document.getElementById('demo-note');
const inputs = {
  slaWarningMinutes: document.getElementById('demo-sla'),
  nudgeAfterDays: document.getElementById('demo-nudge'),
};

function startExternalMode() {
  // Hand the page over to the installed extension, which skips pages that
  // carry this attribute.
  root.removeAttribute('data-hie-embedded');
  toggle.hidden = true;
  badge.hidden = true;
  thresholdBox.hidden = true;
  note.hidden = false;
  note.textContent =
    'Built-in layer disabled. If the extension is installed, it is now reading this page.';
}

function startBuiltInMode() {
  const adapter = pickAdapter(document);

  const panelHost = document.createElement('aside');
  panelHost.className = 'demo-panel';
  panelHost.setAttribute('aria-label', 'Extension side panel (simulated)');
  const panelChrome = document.createElement('p');
  panelChrome.className = 'demo-panel-chrome';
  panelChrome.textContent = 'Side panel';
  const panelBody = document.createElement('div');
  panelHost.append(panelChrome, panelBody);
  document.body.appendChild(panelHost);

  let layer = null;
  const panel = mountPanel(panelBody, { onSelect: (id) => layer.focusRow(id) });

  const showBadge = (summary) => {
    const count = summary.counts.act_now;
    badgeCount.textContent = count > 99 ? '99+' : String(count);
    badgeCount.hidden = count === 0;
    badgeCount.setAttribute('aria-label', `${count} conversations need action`);
  };

  layer = createInboxLayer({
    document,
    adapter,
    thresholds: DEFAULT_THRESHOLDS,
    onUpdate(summary) {
      panel.update(summary);
      showBadge(summary);
    },
  });

  for (const [key, input] of Object.entries(inputs)) {
    input.value = String(DEFAULT_THRESHOLDS[key]);
    input.addEventListener('input', () => {
      const entered = Object.fromEntries(
        Object.entries(inputs).map(([name, field]) => [name, field.value]),
      );
      const result = validateThresholds(entered);
      for (const [name, field] of Object.entries(inputs)) {
        if (result.errors[name]) {
          field.setAttribute('aria-invalid', 'true');
          field.title = result.errors[name];
        } else {
          field.removeAttribute('aria-invalid');
          field.removeAttribute('title');
        }
      }
      if (result.ok) layer.setThresholds(result.values);
    });
  }

  const setOn = (on) => {
    toggle.setAttribute('aria-checked', String(on));
    toggleState.textContent = on ? 'on' : 'off';
    root.classList.toggle('demo-on', on);
    badgeCount.hidden = !on;
    for (const input of Object.values(inputs)) input.disabled = !on;
    if (on) layer.start();
    else layer.stop();
  };

  toggle.addEventListener('click', () => {
    const on = toggle.getAttribute('aria-checked') !== 'true';
    setOn(on);
    const url = new URL(window.location.href);
    if (on) url.searchParams.delete('demo');
    else url.searchParams.set('demo', 'off');
    window.history.replaceState(null, '', url);
  });

  setOn(mode !== 'off');
}

if (mode === 'external') startExternalMode();
else startBuiltInMode();
