/**
 * background.js — Service Worker (Manifest V3)
 *
 * Single responsibility: open the display window with the correct URL params.
 * All capture API calls (tabCapture, desktopCapture, getDisplayMedia) are
 * made directly by display.js — the display page is a real extension page
 * with a valid chrome-extension:// URL and can call any extension API.
 *
 * There is no stream-id relay, no storage polling, and no DELIVER_PAYLOAD
 * message type.  The service worker is deliberately minimal.
 */

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== "START_CAPTURE") return;

  const params = new URLSearchParams({ mode: msg.mode });
  // targetTabId is only meaningful for tab-capture mode, but we always pass
  // it so display.js can read it straight from the URL without branching.
  if (msg.activeTabId) params.set("targetTabId", String(msg.activeTabId));

  // type:"popup" opens a bare window with no address bar, tab strip, or
  // browser chrome — the viewer appears as a standalone application.
  // The size is a generous default; the user can resize freely afterwards.
  chrome.windows
    .create({
      url:    chrome.runtime.getURL(`display.html?${params}`),
      type:   "popup",
      width:  1280,
      height: 720,
    })
    .then(() => sendResponse({ ok: true }))
    .catch((err) => sendResponse({ ok: false, error: err.message }));

  return true; // keep channel open for the async response
});
