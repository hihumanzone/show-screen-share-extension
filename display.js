/**
 * display.js — viewer window (display.html)
 *
 * Owns the entire capture lifecycle for all three modes. No messaging with
 * background.js is needed after the window opens — every capture API works
 * directly from this extension page.
 *
 *  ┌───────────┬──────────────────────────────────────────────────────┐
 *  │ mode      │ how capture starts                                   │
 *  ├───────────┼──────────────────────────────────────────────────────┤
 *  │ tab       │ Start → tabCapture.getMediaStreamId() → getUserMedia  │
 *  │ display   │ Start → getDisplayMedia() (needs user gesture)        │
 *  │ desktop   │ Start → desktopCapture.chooseDesktopMedia()           │
 *  └───────────┴──────────────────────────────────────────────────────┘
 *
 * WHY all capture calls live here (not in background.js or popup.js):
 *
 *   tabCapture.getMediaStreamId() — requires a caller tab with a real URL.
 *     Service workers have no URL → "Caller tab.url is not a valid URL".
 *     This extension page has a chrome-extension:// URL, which is accepted.
 *     chrome.tabs.getCurrent() returns our own tab so we can supply
 *     consumerTabId without any message round-trip.
 *
 *   desktopCapture.chooseDesktopMedia() — the optional tab-scoping argument
 *     rejects chrome-extension:// URLs → "targetTab.url is not a valid URL".
 *     Omitting it is safe: the streamId is consumed immediately by
 *     getUserMedia in the same page, so no scoping is needed.
 *
 *   getDisplayMedia() — requires a user gesture in the calling page.
 *     Service workers cannot call it at all.
 */

(async () => {

  // ── URL params ─────────────────────────────────────────────────────────────

  const params      = new URLSearchParams(location.search);
  const mode        = params.get("mode") ?? "desktop";
  const targetTabId = Number(params.get("targetTabId") || 0);

  // ── DOM refs ───────────────────────────────────────────────────────────────

  const $overlay         = document.getElementById("overlay");
  const $video           = document.getElementById("video");
  const $toolbar         = document.getElementById("toolbar");
  const $spinner         = document.getElementById("spinner");
  const $statusText      = document.getElementById("status-text");
  const $modeLabel       = document.getElementById("mode-label");
  const $streamLabel     = document.getElementById("stream-label");
  const $audioBadge      = document.getElementById("audio-badge");
  const $muteTabBtn      = document.getElementById("mute-tab-btn");
  const $stopBtn         = document.getElementById("stop-btn");
  const $startCaptureBtn = document.getElementById("start-capture-btn");
  const $retryBtn        = document.getElementById("retry-btn");

  // ── Per-mode config ────────────────────────────────────────────────────────

  const MODE_META = {
    tab:     { label: "tabCapture",      accent: "#3ecf8e" },
    display: { label: "getDisplayMedia", accent: "#5b8dee" },
    desktop: { label: "desktopCapture",  accent: "#c084fc" },
  };
  const meta = MODE_META[mode] ?? MODE_META.desktop;

  document.documentElement.style.setProperty("--accent", meta.accent);
  $modeLabel.textContent = meta.label;

  // ── Visibility helpers ─────────────────────────────────────────────────────

  const show = (...els) => els.forEach((el) => el.classList.remove("hidden"));
  const hide = (...els) => els.forEach((el) => el.classList.add("hidden"));

  // ── Status helper ──────────────────────────────────────────────────────────
  //
  //  state: "busy"    → show spinner, neutral text
  //         "idle"    → hide spinner, neutral text
  //         "error"   → hide spinner, danger text
  //         "success" → hide spinner, success text

  function setStatus(msg, state = "busy") {
    $statusText.textContent = msg;
    $statusText.className   = state === "error"   ? "error"
                            : state === "success" ? "success"
                            : "";
    state === "busy" ? show($spinner) : hide($spinner);
  }

  // ── Initial state ──────────────────────────────────────────────────────────

  setStatus("Click the button below to start.", "idle");
  showStartBtn();

  // ── Start / retry button management ───────────────────────────────────────
  //
  // Using { once: true } on every listener ensures only one handler fires per
  // click, even when the button is re-shown after a stream ends or errors.

  function showStartBtn() {
    show($startCaptureBtn);
    $startCaptureBtn.addEventListener("click", onStartClick, { once: true });
  }

  function onStartClick() {
    hide($startCaptureBtn, $retryBtn);
    startCapture();
  }

  // ── Capture dispatcher ─────────────────────────────────────────────────────

  async function startCapture() {
    setStatus("Starting capture…");

    let stream;
    try {
      if      (mode === "tab")     stream = await captureTab();
      else if (mode === "display") stream = await captureDisplay();
      else                         stream = await captureDesktop();
    } catch (err) {
      setStatus(friendlyError(err), "error");
      show($retryBtn);
      $retryBtn.addEventListener("click", () => {
        hide($retryBtn);
        startCapture();
      }, { once: true });
      return;
    }

    await attachAndPlay(stream);
  }

  // ── Mode 1 · chrome.tabCapture ────────────────────────────────────────────
  //
  // Called from this extension page (chrome-extension:// URL), which is a
  // valid caller. chrome.tabs.getCurrent() gives us our own tab id without
  // any message round-trip.

  async function captureTab() {
    if (!targetTabId) {
      throw new Error(
        "Missing target tab ID. Re-open the extension popup from the tab you want to capture."
      );
    }

    const self = await chrome.tabs.getCurrent();
    if (!self?.id) throw new Error("Could not determine the viewer tab ID.");

    const streamId = await new Promise((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId(
        { targetTabId, consumerTabId: self.id },
        (id) => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else if (!id)                 reject(new Error("tabCapture returned an empty stream ID."));
          else                          resolve(id);
        }
      );
    });

    return navigator.mediaDevices.getUserMedia({
      video: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
      audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
    });
  }

  // ── Mode 2 · getDisplayMedia ───────────────────────────────────────────────
  //
  // The Start button click already satisfies the user-gesture requirement.

  async function captureDisplay() {
    return navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 30 },
        width:     { ideal: screen.width  * devicePixelRatio },
        height:    { ideal: screen.height * devicePixelRatio },
      },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl:  false,
      },
      preferCurrentTab:   false,
      selfBrowserSurface: "exclude",
      surfaceSwitching:   "include",
    });
  }

  // ── Mode 3 · chrome.desktopCapture ────────────────────────────────────────
  //
  // Tab-scoping argument omitted — chrome-extension:// URLs are rejected by
  // that argument. Safe to omit: the streamId is consumed immediately below.

  async function captureDesktop() {
    const { streamId, options } = await new Promise((resolve, reject) => {
      chrome.desktopCapture.chooseDesktopMedia(
        ["screen", "window", "tab", "audio"],
        (id, opts) => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else                          resolve({ streamId: id || null, options: opts || {} });
        }
      );
    });

    if (!streamId) throw new Error("Selection cancelled.");

    const canAudio = options.canRequestAudioTrack ?? false;

    return navigator.mediaDevices.getUserMedia({
      video: {
        mandatory: {
          chromeMediaSource:   "desktop",
          chromeMediaSourceId: streamId,
          maxWidth:            screen.width  * devicePixelRatio,
          maxHeight:           screen.height * devicePixelRatio,
          maxFrameRate:        30,
        },
      },
      audio: canAudio
        ? { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: streamId } }
        : false,
    });
  }

  // ── Stream player ──────────────────────────────────────────────────────────

  async function attachAndPlay(stream) {
    const hasAudio   = stream.getAudioTracks().length > 0;
    const trackLabel = stream.getVideoTracks()[0]?.label?.toLowerCase() ?? "";

    $streamLabel.textContent =
      trackLabel.includes("screen") ? "Entire screen" :
      trackLabel.includes("window") ? "Window"        :
      trackLabel.includes("tab")    ? "Browser tab"   :
      "Live stream";

    hide($overlay);
    show($video, $toolbar);

    if (hasAudio) {
      show($audioBadge);
      initMuteButton();
    } else {
      hide($audioBadge, $muteTabBtn);
    }

    $video.srcObject = stream;
    $video.muted     = false;

    try {
      await $video.play();
    } catch {
      // Autoplay blocked — mute, retry, prompt user to click for audio.
      $video.muted = true;
      try {
        await $video.play();
      } catch (err) {
        stopStream(stream);
        setStatus("Playback failed: " + err.message, "error");
        return;
      }
      $video.addEventListener("click", () => { $video.muted = false; }, { once: true });
    }

    // Auto-hide starts only after playback is confirmed.
    startToolbarAutoHide();

    // Chrome's OS-level "Stop sharing" bar
    stream.getVideoTracks().forEach((t) =>
      t.addEventListener("ended", () => stopStream(stream), { once: true })
    );

    $stopBtn.addEventListener("click", () => stopStream(stream), { once: true });
  }

  // ── Mute Toggle Logic ─────────────────────────────────────────────────────

  async function initMuteButton() {
    const tab = await chrome.tabs.getCurrent();
    if (!tab) return;

    function updateMuteBtnUI(isMuted) {
      $muteTabBtn.textContent = isMuted ? "🔇 Unmute App" : "🔊 Mute App";
      $muteTabBtn.classList.toggle("muted", isMuted);
    }

    // Initial state
    updateMuteBtnUI(tab.mutedInfo?.muted ?? false);
    show($muteTabBtn);

    // Toggle handler
    $muteTabBtn.onclick = async () => {
      const currentTab = await chrome.tabs.getCurrent();
      const newMuted   = !currentTab.mutedInfo?.muted;
      await chrome.tabs.update(currentTab.id, { muted: newMuted });
      updateMuteBtnUI(newMuted);
    };
  }

  // ── Toolbar auto-hide ──────────────────────────────────────────────────────
  //
  // The toolbar fades after HIDE_DELAY ms of cursor inactivity and reappears
  // on any mouse movement. State is kept in plain closure variables — no
  // function-property tricks.

  const HIDE_DELAY = 3000;
  let _hideTimer    = null;
  let _hideListener = null;

  function startToolbarAutoHide() {
    stopToolbarAutoHide(); // clear any previous session cleanly

    function onActivity() {
      $toolbar.classList.remove("toolbar-hidden");
      clearTimeout(_hideTimer);
      _hideTimer = setTimeout(() => $toolbar.classList.add("toolbar-hidden"), HIDE_DELAY);
    }

    _hideListener = onActivity;
    window.addEventListener("mousemove", onActivity);
    $toolbar.addEventListener("mouseenter", onActivity);
    onActivity(); // start the initial countdown immediately
  }

  function stopToolbarAutoHide() {
    clearTimeout(_hideTimer);
    _hideTimer = null;
    if (_hideListener) {
      window.removeEventListener("mousemove", _hideListener);
      $toolbar.removeEventListener("mouseenter", _hideListener);
      _hideListener = null;
    }
    $toolbar.classList.remove("toolbar-hidden"); // ensure visible on teardown
  }

  // ── Stream teardown ────────────────────────────────────────────────────────

  function stopStream(stream) {
    stopToolbarAutoHide();
    stream.getTracks().forEach((t) => t.stop());
    $video.srcObject = null;
    hide($video, $toolbar);
    show($overlay);
    setStatus("Sharing ended. Click the extension icon to start again.", "success");
    showStartBtn(); // re-arm with a fresh { once: true } listener
  }

  // ── Error formatting ───────────────────────────────────────────────────────

  function friendlyError(err) {
    switch (err?.name) {
      case "NotAllowedError":   return "Capture was blocked or cancelled.";
      case "AbortError":        return "Capture was interrupted.";
      case "NotFoundError":     return "The selected source is no longer available.";
      case "NotReadableError":  return "The source is in use or unavailable.";
      case "InvalidStateError": return "Unexpected state — please try again.";
    }
    return err?.message || "Unable to start capture.";
  }

})();
