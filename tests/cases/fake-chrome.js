/**
 * A stand-in for the `chrome` extension API, just large enough for the glue
 * code (content script, service worker, side panel, options page) to run in an
 * ordinary page. It records every call, so a test can check that the glue
 * asked the browser for the right thing.
 *
 * This is a stub, not a browser: it proves the glue logic, not that a real
 * browser accepts the extension.
 */

export function createFakeChrome({ baseUrl, stored = {}, tabId = 7, tabReply } = {}) {
  const calls = [];
  const data = { ...stored };
  const listeners = { message: [], storage: [], installed: [], startup: [], activated: [], updated: [] };

  const event = (list) => ({ addListener: (listener) => list.push(listener) });
  const record = (api, reply) => (...args) => {
    calls.push({ api, args });
    return Promise.resolve(reply ? reply(...args) : undefined);
  };

  const chrome = {
    runtime: {
      id: 'fake-extension-id',
      getURL: (path) => new URL(`../extension/${path}`, baseUrl).href,
      sendMessage: record('runtime.sendMessage'),
      openOptionsPage: record('runtime.openOptionsPage'),
      onMessage: event(listeners.message),
      onInstalled: event(listeners.installed),
      onStartup: event(listeners.startup),
    },
    storage: {
      sync: {
        get: record('storage.sync.get', (key) => (key in data ? { [key]: data[key] } : {})),
        set: record('storage.sync.set', (items) => {
          Object.assign(data, items);
        }),
        remove: record('storage.sync.remove', (key) => {
          delete data[key];
        }),
      },
      onChanged: event(listeners.storage),
    },
    action: {
      setBadgeText: record('action.setBadgeText'),
      setBadgeBackgroundColor: record('action.setBadgeBackgroundColor'),
      setBadgeTextColor: record('action.setBadgeTextColor'),
      setTitle: record('action.setTitle'),
    },
    sidePanel: {
      setPanelBehavior: record('sidePanel.setPanelBehavior'),
    },
    tabs: {
      query: record('tabs.query', () => [{ id: tabId }]),
      sendMessage: (id, message) => {
        calls.push({ api: 'tabs.sendMessage', args: [id, message] });
        try {
          return Promise.resolve(tabReply ? tabReply(id, message) : undefined);
        } catch (error) {
          return Promise.reject(error);
        }
      },
      onActivated: event(listeners.activated),
      onUpdated: event(listeners.updated),
    },
  };

  return {
    chrome,
    calls,
    data,
    listeners,
    /** Arguments of every recorded call to one API, e.g. 'action.setBadgeText'. */
    callsTo: (api) => calls.filter((call) => call.api === api).map((call) => call.args),
    /** Delivers a runtime message to the registered listeners; returns the responses. */
    deliver(message, sender) {
      const responses = [];
      for (const listener of listeners.message) {
        listener(message, sender, (response) => responses.push(response));
      }
      return responses;
    },
  };
}
