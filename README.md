# SpotDL — Spotify Downloader Chrome Extension

Download songs, playlists, and albums directly from Spotify's web player (`open.spotify.com`) using a local `spotdl` backend server.

## Requirements

- **Google Chrome** (or any Chromium-based browser: Edge, Brave, etc.)
- **Python 3.9+**
- **FFmpeg** (must be installed and available in your system `PATH`)

## Installation

### 1. Install FFmpeg
- **Windows:** `winget install Gyan.FFmpeg` (or download from [ffmpeg.org](https://ffmpeg.org/download.html) and add to `PATH`)
- **macOS:** `brew install ffmpeg`
- **Linux (Ubuntu/Debian):** `sudo apt install ffmpeg`

### 2. Install Python Dependencies
Open a terminal in this folder and run:
```bash
pip install -r requirements.txt
```

### 3. Load the Chrome Extension
1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked**
4. Select the `chrome` folder inside this directory

## Usage

### 1. Start the Local Server
- **Windows (visible console):** Double-click `start_server.bat`
- **Windows (hidden/background):** Double-click `run_silent.vbs`
- **macOS / Linux:** Run `python server.py`

The server runs on `http://localhost:8765`.

### Auto-Start on Boot (Windows)
1. Press `Win + R`, type `shell:startup`, and press **Enter**.
2. Right-click `run_silent.vbs` → **Copy**.
3. In the Startup folder, right-click → **Paste shortcut** (make sure to paste a shortcut, not the file itself).

### 2. Download from Spotify
1. Open [open.spotify.com](https://open.spotify.com) in Chrome.
2. Navigate to any song, album, or playlist.
3. Click the **SpotDL** download button injected on the page, or click the extension icon in your Chrome toolbar.
