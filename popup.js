/**
 * popup.js — runs inside popup.html
 *
 * Responsibilities:
 *   1. Restore the last-used mode from storage (defaults to "tab").
 *   2. Let the user select one of three capture modes via card UI.
 *   3. Support keyboard navigation (Arrow keys, Space, Enter).
 *   4. Show/hide the tab-info footer when "tab" mode is selected.
 *   5. On "Start", send START_CAPTURE to background.js and close.
 */

(async () => {

  // ── Per-mode config ────────────────────────────────────────────────────────

  const MODE_META = {
    tab:     { accent: "#10b981" },
    display: { accent: "#3b82f6" },
    desktop: { accent: "#a855f7" },
  };

  // ── DOM refs ───────────────────────────────────────────────────────────────

  const cards    = Array.from(document.querySelectorAll(".mode-card"));
  const startBtn = document.getElementById("start-btn");
  const tabInfo  = document.getElementById("tab-info");
  const tabTitle = document.getElementById("tab-title");
  const errorMsg = document.getElementById("error-msg");

  // ── Active tab ─────────────────────────────────────────────────────────────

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
    const accent = MODE_META[mode]?.accent ?? MODE_META.display.accent;

    document.documentElement.style.setProperty("--accent", accent);

    cards.forEach((c) => {
      const on = c.dataset.mode === mode;
      c.classList.toggle("selected", on);
      c.setAttribute("aria-checked", String(on));
    });

    startBtn.style.background = accent;
    tabInfo.classList.toggle("hidden", mode !== "tab");
    hideError();
  }

  // Event Delegation for clicks & keyboard shortcuts
  const modesEl = document.querySelector(".modes");

  modesEl.addEventListener("click", (e) => {
    const card = e.target.closest(".mode-card");
    if (card) selectMode(card.dataset.mode);
  });

  modesEl.addEventListener("keydown", (e) => {
    const card = e.target.closest(".mode-card");
    if (!card) return;

    const currentIndex = cards.indexOf(card);

    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      selectMode(card.dataset.mode);
    } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      const nextIndex = (currentIndex + 1) % cards.length;
      cards[nextIndex].focus();
      selectMode(cards[nextIndex].dataset.mode);
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      const prevIndex = (currentIndex - 1 + cards.length) % cards.length;
      cards[prevIndex].focus();
      selectMode(cards[prevIndex].dataset.mode);
    }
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
