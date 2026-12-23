/**
 * Service worker: toolbar badge per tab, and "click the icon to open the side
 * panel". It holds no state and makes no network requests.
 */

const BADGE_COLOUR = '#a3310a';

function enablePanelOnClick() {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.warn('[Helpdesk Inbox Extension] Side panel setup failed.', error));
}

chrome.runtime.onInstalled.addListener(enablePanelOnClick);
chrome.runtime.onStartup.addListener(enablePanelOnClick);

function badgeText(count) {
  if (count <= 0) return '';
  return count > 99 ? '99+' : String(count);
}

function badgeTitle(counts) {
  const turn = counts.act_now;
  const base = turn === 0
    ? 'No conversation needs action'
    : `${turn} conversation${turn === 1 ? '' : 's'} need${turn === 1 ? 's' : ''} action`;
  return counts.unreadable > 0 ? `${base}; ${counts.unreadable} unreadable` : base;
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.type !== 'hie:summary') return;
  if (sender.id !== chrome.runtime.id || !sender.tab || typeof sender.tab.id !== 'number') return;

  const counts = message.summary && message.summary.counts;
  if (!counts || !Number.isInteger(counts.act_now)) return;

  const tabId = sender.tab.id;
  // The tab may have closed in the meantime; a failed badge update is harmless.
  const ignore = () => {};
  chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOUR }).catch(ignore);
  chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' }).catch(ignore);
  chrome.action.setBadgeText({ tabId, text: badgeText(counts.act_now) }).catch(ignore);
  chrome.action.setTitle({ tabId, title: badgeTitle(counts) }).catch(ignore);
});
