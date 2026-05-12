/**
 * popup.js — runs inside popup.html
 *
 * Responsibilities:
 *   1. Restore the last-used mode from storage (defaults to "tab").
 *   2. Let the user select one of three capture modes via card UI.
 *   3. Show/hide the tab-info footer when "tab" mode is selected.
 *   4. On "Start", send START_CAPTURE to background.js and close.
 *
 * All capture API work is handled by display.js — popup.js only needs to
 * know the active tab id (for tab mode) and the chosen mode.
 */

(async () => {

  // ── Per-mode config ────────────────────────────────────────────────────────

  const MODE_META = {
    tab:     { accent: "#3ecf8e" },
    display: { accent: "#5b8dee" },
    desktop: { accent: "#c084fc" },
  };

  // ── DOM refs ───────────────────────────────────────────────────────────────

  const cards    = document.querySelectorAll(".mode-card");
  const startBtn = document.getElementById("start-btn");
  const tabInfo  = document.getElementById("tab-info");
  const tabTitle = document.getElementById("tab-title");
  const errorMsg = document.getElementById("error-msg");

  // ── Active tab ─────────────────────────────────────────────────────────────
  //
  // Query now — by the time background.js opens display.html, the active tab
  // will have changed to the viewer window and this query returns wrong data.

  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab) {
    tabTitle.textContent = activeTab.title || activeTab.url || "Unknown tab";
    tabTitle.title       = activeTab.url ?? "";
  }

  // ── Restore last selection ─────────────────────────────────────────────────

  const { lastMode = "tab" } = await chrome.storage.local.get("lastMode");

  // ── Mode selection ─────────────────────────────────────────────────────────

  let selectedMode = lastMode;

  function selectMode(mode) {
    selectedMode = mode;
    cards.forEach((c) => {
      const on = c.dataset.mode === mode;
      c.classList.toggle("selected", on);
      c.setAttribute("aria-checked", String(on));
    });
    startBtn.style.background = MODE_META[mode]?.accent ?? MODE_META.display.accent;
    tabInfo.classList.toggle("hidden", mode !== "tab");
    hideError();
  }

  // Single delegated listener for clicks and keyboard on the cards container.
  const modesEl = document.querySelector(".modes");
  modesEl.addEventListener("click", (e) => {
    const card = e.target.closest(".mode-card");
    if (card) selectMode(card.dataset.mode);
  });
  modesEl.addEventListener("keydown", (e) => {
    if (e.key !== " " && e.key !== "Enter") return;
    const card = e.target.closest(".mode-card");
    if (card) { e.preventDefault(); selectMode(card.dataset.mode); }
  });

  selectMode(selectedMode); // apply initial selection

  // ── Start ──────────────────────────────────────────────────────────────────

  startBtn.addEventListener("click", async () => {
    if (selectedMode === "tab" && !activeTab?.id) {
      showError("No capturable tab found. Switch to the tab you want to share first.");
      return;
    }

    startBtn.disabled = true;

    const sent = await trySendMessage({
      type:        "START_CAPTURE",
      mode:        selectedMode,
      activeTabId: activeTab?.id ?? null,
    });

    if (!sent) {
      showError("Could not reach the extension. Please try again.");
      startBtn.disabled = false;
      return;
    }

    chrome.storage.local.set({ lastMode: selectedMode });
    window.close();
  });

  // ── Helpers ────────────────────────────────────────────────────────────────

  // MV3 service workers can be idle and need one round-trip to wake up.
  // We retry once on failure before giving up.
  async function trySendMessage(payload) {
    for (let i = 0; i < 2; i++) {
      try { await chrome.runtime.sendMessage(payload); return true; } catch { /* retry */ }
    }
    return false;
  }

  function showError(msg) {
    errorMsg.textContent   = "⚠ " + msg;
    errorMsg.style.display = "block";
  }

  function hideError() {
    errorMsg.textContent   = "";
    errorMsg.style.display = "none";
  }

})();
