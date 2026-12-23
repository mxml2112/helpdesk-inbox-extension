/**
 * Side panel: asks the content script of the active tab for its summary and
 * renders it with the shared panel view.
 */

import { mountPanel } from '../core/panel-view.js';

const NOT_SUPPORTED =
  'This tab is not a supported inbox. Open the Northfield Desk mock inbox from the project to see a summary.';
const READING = 'Reading the conversation list...';

let tabId = null;

const view = mountPanel(document.getElementById('panel'), {
  onSelect(id) {
    if (tabId === null) return;
    chrome.tabs.sendMessage(tabId, { type: 'hie:focus-row', id }).catch(() => {});
  },
});

async function refresh() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab && typeof tab.id === 'number' ? tab.id : null;
  if (tabId === null) {
    view.showEmpty(NOT_SUPPORTED);
    return;
  }
  try {
    const reply = await chrome.tabs.sendMessage(tabId, { type: 'hie:get-summary' });
    if (reply && reply.summary) view.update(reply.summary);
    else view.showEmpty(READING);
  } catch (error) {
    // No content script in this tab.
    view.showEmpty(NOT_SUPPORTED);
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.type !== 'hie:summary') return;
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.tab.id !== tabId) return;
  view.update(message.summary);
});

chrome.tabs.onActivated.addListener(refresh);
chrome.tabs.onUpdated.addListener((updatedTabId, change) => {
  if (updatedTabId === tabId && change.status === 'complete') refresh();
});

document.getElementById('open-options').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

refresh();
