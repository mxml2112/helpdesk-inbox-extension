# Helpdesk Inbox Extension

A Manifest V3 browser extension for Chrome and Edge that adds a "whose turn is it" layer to a helpdesk inbox. It reads the conversation list already on the page, works out which conversations need the agent's action now (the customer replied last, a follow-up date was reached, an SLA is close to breach, a linked escalation moved), marks those rows, shows the count on the toolbar badge, and offers a side panel with one suggested next action per conversation. It is read-only: it never clicks, sends or changes anything in the helpdesk.

This is a synthetic, independent portfolio project. It works only on the mock helpdesk shipped in this repository ("Northfield Desk", a fictional product with invented data). It is not affiliated with any helpdesk vendor and is not an implementation for any employer.

**[Open the live demo](https://mxml2112.github.io/helpdesk-inbox-extension/)**

Before: the mock inbox as it is.

![The mock inbox without the extension](docs/img/before.png)

After: rows marked, badge count, and the side panel summary.

![The same inbox with the extension layer on](docs/img/after.png)

## Why it exists

A helpdesk inbox shows the state someone set on a conversation. It does not show whether that state is still true. A conversation marked "waiting on customer" stays that way after the customer answers. A snoozed conversation looks the same the day before and the day after its follow-up date. An escalation gets an update from engineering and nothing changes in the list. The agent ends up opening conversations one by one to find the ones that are actually theirs to move.

Everything needed to answer "is it my turn?" is already on the list page: who wrote last and when, the follow-up date, the SLA due time, the linked escalation and its last update. This extension reads those facts and applies a small set of explicit rules to them.

## Features

- Marks each row with one of four buckets: your turn, waiting on customer, waiting on engineering, scheduled.
- Names the rule that decided and keeps the other reasons that also applied.
- Suggests one next action per conversation.
- Shows the number of conversations that need action on the toolbar badge, per tab.
- Side panel with counts per bucket, the your-turn list ordered by urgency, and a "Copy as Markdown" button that produces a hand-over note.
- Follows the list as it changes (filters, new rows) with a debounced `MutationObserver`.
- Two thresholds on an options page: the SLA warning window and the days before a nudge.
- A row it cannot read with certainty is reported as "Unreadable" with the reason. It is never guessed into a bucket.
- Accessible markers: a text label, a different shape per bucket and an `aria-label`, so colour is never the only signal. The entry animation is skipped under `prefers-reduced-motion`.

## Try it

### Live demo, nothing to install

Open the [live demo](https://mxml2112.github.io/helpdesk-inbox-extension/). It is the mock inbox with the extension's own `core/` modules loaded as ordinary page scripts. Use the "Extension on / off" switch to compare, and change the two thresholds to see rows move between buckets.

### Run it locally

ES modules do not load from `file:` URLs, so the pages need a local web server. Python 3 is enough; nothing is installed.

```
git clone https://github.com/mxml2112/helpdesk-inbox-extension.git
cd helpdesk-inbox-extension
python tools/serve.py
```

This serves the repository on `http://127.0.0.1:8875` only:

| Page | URL |
| --- | --- |
| Mock inbox | `http://127.0.0.1:8875/mock-helpdesk/` |
| Demo (mock inbox plus the layer) | `http://127.0.0.1:8875/docs/` |
| Browser test runner | `http://127.0.0.1:8875/tests/browser.html` |

The mock pins its clock to 18 Nov 2026, 14:00 UTC so the data never goes stale. Add `?now=2026-11-20T09:00:00Z` to either page to move it.

### Load the extension unpacked

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge) and turn on Developer mode.
2. Choose "Load unpacked" and select the `extension/` folder of this repository.
3. With `python tools/serve.py` running, open `http://127.0.0.1:8875/mock-helpdesk/`.
4. The rows are marked and the toolbar icon shows the count. Click the icon to open the side panel.
5. Thresholds: extension details, then "Extension options", or the "Thresholds" button in the side panel.

To try the installed extension against the hosted page instead, open the live demo with `?demo=external` added to the address. That turns the page's built-in layer off and leaves the page to the extension.

## Architecture

```mermaid
flowchart LR
  page["Page DOM<br/>(conversation list)"] --> adapter["Adapter<br/>core/extract.js"]
  adapter -->|"raw strings"| rules["Pure rules<br/>core/rules.js"]
  clock["now + thresholds"] --> rules
  rules -->|"bucket, rule,<br/>reasons, next action"| decorate["Row markers<br/>core/decorate.js"]
  rules --> summary["Summary<br/>core/summary.js"]
  summary --> badge["Toolbar badge<br/>background.js"]
  summary --> panel["Side panel<br/>panel/ + core/panel-view.js"]
  panel --> note["Markdown<br/>hand-over note"]
  decorate -.->|"adds markers only"| page
```

| Path | What it is |
| --- | --- |
| `extension/core/rules.js` | Pure rules. No DOM, no browser API, no clock: `now` is an argument. |
| `extension/core/summary.js` | Pure grouping, ordering and Markdown hand-over note. |
| `extension/core/extract.js` | Adapter: the only code that knows the page's markup. |
| `extension/core/decorate.js`, `decorate.css` | Row markers. |
| `extension/core/controller.js` | The read, evaluate, decorate loop and the `MutationObserver`. |
| `extension/core/panel-view.js`, `panel-view.css` | Summary view, shared by the side panel and the demo. |
| `extension/content.js` | Content script: loads `core/` and reports the summary. |
| `extension/background.js` | Service worker: badge per tab, icon click opens the side panel. |
| `extension/panel/`, `extension/options/` | Side panel page and options page. |
| `mock-helpdesk/` | "Northfield Desk", the fictional inbox with 25 synthetic conversations. |
| `docs/` | The static demo for GitHub Pages, built by `tools/build_demo.py`. |
| `tests/` | One set of test cases, two runners (Node and browser). |
| `tools/` | Python helpers: local server, demo build, repository checks, icons, screenshots. |

The demo is not a second implementation. `tools/build_demo.py` copies `extension/core/` and the mock into `docs/` byte for byte and generates `docs/index.html` from `mock-helpdesk/index.html`. `tools/check_repo.py` fails in CI if any copy differs from its source.

## The rules

Rules are checked in this order. The first one that applies decides the bucket and the suggested action; the others that apply are kept as supporting reasons.

| # | Rule | Applies when | Bucket |
| --- | --- | --- | --- |
| 1 | `sla_at_risk` | The SLA is due within the warning window (default 120 minutes) or is already breached | Your turn |
| 2 | `customer_replied` | The last message is from the customer | Your turn |
| 3 | `follow_up_due` | The follow-up date has been reached | Your turn |
| 4 | `escalation_updated` | The linked escalation was updated after the last message in the conversation | Your turn |
| 5 | `nudge_due` | The agent wrote last, there is no follow-up date and no escalation, and the nudge period has passed (default 3 days) | Your turn |
| 6 | `follow_up_scheduled` | None of 1 to 5, and a follow-up date lies in the future | Scheduled |
| 7 | `escalation_pending` | None of 1 to 6, and an escalation is linked | Waiting on engineering |
| 8 | `awaiting_customer` | None of the above | Waiting on customer |

Closed conversations are skipped. In the your-turn list, SLA items come first by due time, then the rest by priority, then the conversation that has waited longest.

A row is unreadable when its id, state, last author or last message time is missing or not recognised, or when a time is not ISO 8601 with a time zone. A field that is present but broken also makes the row unreadable: if the SLA cell is there and cannot be parsed, "no SLA" would be a guess. The one exception is priority, which only affects ordering and falls back to normal.

## Permissions

| Manifest entry | Value | Why |
| --- | --- | --- |
| `permissions` | `storage` | Saves the two thresholds in `chrome.storage.sync`. Nothing else is stored. |
| `permissions` | `sidePanel` | Shows the summary in the browser's side panel. |
| `content_scripts.matches` | `http://127.0.0.1/*`, `http://localhost/*` | The mock inbox served locally. On any other local page the content script finds no adapter and stops before reading settings or touching the DOM. |
| `content_scripts.matches` | `https://mxml2112.github.io/helpdesk-inbox-extension/*` | The hosted copy of the mock inbox. |
| `web_accessible_resources` | `core/*.js` for the same three origins | Content scripts cannot be declared as ES modules, so `content.js` loads the shared modules with `import()`. This key only accepts whole-origin patterns, which is why the third one is `https://mxml2112.github.io/*`. |

Not requested: `tabs`, `activeTab`, `scripting`, `clipboardWrite`, `host_permissions`, or any optional permission. The side panel finds the active tab's id with `chrome.tabs.query`, which needs no permission as long as the URL and title are not read. "Copy as Markdown" uses the clipboard from a button click, which needs none either. Site access comes only from the three `content_scripts.matches` patterns. `tools/check_repo.py` fails if the manifest asks for anything outside this table.

## Privacy

- It reads only the conversation list of the page it is on, and only on the three address patterns above.
- It stores only the two thresholds, in `chrome.storage.sync`.
- It sends nothing anywhere. There is no network request, no analytics and no remote code in the extension. The summary travels between the content script, the service worker and the side panel inside the browser and is not persisted.
- Page text is never parsed as HTML. Markers and the panel are built with `createElement` and `textContent`.

## Design decisions

- **Read-only.** The value is in knowing what to do next, not in doing it automatically. The extension adds markers and nothing else, and `undecorate()` restores the page markup exactly; a test compares the HTML before and after.
- **Pure core.** The rules take strings, `now` and thresholds and return plain data. That makes every rule testable with a firing case and a near miss, and lets the same file run in the extension, in the demo and under Node.
- **Adapter boundary.** `core/extract.js` is the only file that knows the page's markup, and it returns raw strings without interpreting them. Another helpdesk would need one more adapter object and no change to the rules, the markers or the panel.
- **Unreadable beats guessed.** A wrong "nothing to do" is worse than "check this one by hand".
- **No build step.** Plain ES modules, HTML and CSS. No framework, no bundler, no dependencies. What is in the repository is what the browser runs.
- **Tested without Node locally, with Node in CI.** The cases are written once as plain ES modules with a small assertion helper. `tests/browser.html` runs all of them in a page; `tests/run-node.mjs` runs the pure ones in CI and reports the DOM ones as skipped.

## Tests

```
python tools/run_browser_tests.py   # all cases, in headless Edge or Chrome
node tests/run-node.mjs             # the pure cases; what CI runs
python tools/check_repo.py          # manifest and docs/ copies
```

The browser runner can also be opened by hand at `http://127.0.0.1:8875/tests/browser.html`. It writes a JSON summary into `<pre id="result">`.

| Case file | Runs in | Covers |
| --- | --- | --- |
| `rules.cases.js` | Node, browser | Every rule with a firing case and a near miss, precedence, `now` injection, ordering |
| `thresholds.cases.js` | Node, browser | Threshold changes, validation, fallback to defaults |
| `unreadable.cases.js` | Node, browser | Missing, unknown and untrustworthy fields |
| `summary.cases.js` | Node, browser | Counts, ordering, the exact Markdown note, escaping of page text |
| `dom.cases.js` | Browser | The adapter against the real mock page, markers do not alter page text, the observer, the panel |
| `extension.cases.js` | Browser | Content script, service worker, side panel and options page against a stub of the `chrome` API |

Last local run of the browser runner (headless Edge): 83 passed, 0 failed, 0 skipped.

## Limitations

- One adapter only, for the mock inbox in this repository. It does not work on any real helpdesk product, by design.
- Not published to any extension store.
- The automated tests do not load the extension into a browser: the shared logic and the glue code run in headless Edge, the glue against a stub of the `chrome` API (`tests/cases/fake-chrome.js`). The real check is manual. The extension was loaded unpacked in Chrome and tried on the hosted demo with `?demo=external` (row badges, toolbar count, side panel, thresholds) in December 2026; Edge was not tried.
- Node was not available on the machine this was written on, so `tests/run-node.mjs` had not been executed before the first CI run. The same case files had passed in the browser runner.
- The rules trust what the page shows. If the helpdesk keeps showing an SLA time while its clock is paused, the row is still flagged.
- "Last message" is the last one in the list row. Internal notes are not modelled.
- Times in the panel and the hand-over note are in UTC.

## License

MIT. See [LICENSE](LICENSE).
