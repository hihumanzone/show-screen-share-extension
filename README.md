# Screen Share Viewer

A lightweight Chrome extension that allows you to capture your screen, a specific window, or a tab and view the live stream in a clean, standalone window.

## Features

- **Three Capture Modes:**
  - **Current Tab:** Capture and view the content of your active browser tab.
  - **Display:** Select a full display/monitor to share.
  - **Desktop:** Choose specific windows or the entire desktop.
- **Standalone Viewer:** Opens the stream in a dedicated popup window without browser chrome (no address bar or tab strip), perfect for presentations or focused viewing.
- **Modern UI:** Simple, card-based interface for quick mode selection.
- **Persistent Settings:** Remembers your last used capture mode.

## Installation (Developer Mode)

Since this extension is not currently on the Chrome Web Store, you can install it manually:

1. Download or clone this repository to your local machine.
2. Open Google Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** by toggling the switch in the top right corner.
4. Click the **Load unpacked** button.
5. Select the directory containing the extension files (the folder where `manifest.json` is located).

## Usage

1. Click the **Screen Share Viewer** icon in your browser's toolbar.
2. Select your desired capture mode (Tab, Display, or Desktop).
3. Click **Start**.
4. If prompted by the browser, select the specific source (screen, window, or tab) you wish to share.
5. The live stream will open in a new, standalone window.

## Permissions Used

- `desktopCapture`: To capture the desktop or specific windows.
- `tabCapture`: To capture the content of individual browser tabs.
- `tabs`: To identify the active tab for tab-based sharing.
- `storage`: To save your last-used mode preference.
- `activeTab`: To access the current tab when the extension is triggered.
- `windows`: To open the viewer in a standalone popup window.
