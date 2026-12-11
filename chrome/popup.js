/**
 * SpotDL Chrome Extension — Popup Script
 * Handles UI logic, server communication, and download management.
 */

const API_BASE = "http://127.0.0.1:8765";

// ── DOM Elements ──────────────────────────────────────────────
const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const urlInput = document.getElementById("urlInput");
const downloadBtn = document.getElementById("downloadBtn");
const pageDetect = document.getElementById("pageDetect");
const pageType = document.getElementById("pageType");
const downloadPageBtn = document.getElementById("downloadPageBtn");
const downloadsList = document.getElementById("downloadsList");
const downloadsTitle = document.getElementById("downloadsTitle");
const emptyState = document.getElementById("emptyState");
const settingsToggle = document.getElementById("settingsToggle");
const settingsPanel = document.getElementById("settingsPanel");
const closeSettings = document.getElementById("closeSettings");
const outputDir = document.getElementById("outputDir");
const saveSettings = document.getElementById("saveSettings");

// ── State ─────────────────────────────────────────────────────
let serverOnline = false;
let activeTasks = {}; // { taskId: intervalId }
let currentPageUrl = null;

// ── Init ──────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", async () => {
  await checkServer();
  await loadSettings();
  await detectCurrentPage();
  await loadExistingDownloads();
});

// ── Server Health Check ───────────────────────────────────────
async function checkServer() {
  try {
    const res = await fetch(`${API_BASE}/api/health`, { signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      const data = await res.json();
      serverOnline = true;
      statusDot.className = "status-dot online";
      statusText.textContent = "Server Online";
      if (!data.ffmpeg) {
        statusText.textContent = "FFmpeg Missing";
        statusDot.className = "status-dot offline";
      }
    }
  } catch {
    serverOnline = false;
    statusDot.className = "status-dot offline";
    statusText.textContent = "Server Offline";
  }
}

// ── Detect current Spotify page ───────────────────────────────
async function detectCurrentPage() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) return;

    const url = tab.url;
    let type = null;

    if (url.includes("open.spotify.com/playlist/")) type = "Playlist";
    else if (url.includes("open.spotify.com/album/")) type = "Album";
    else if (url.includes("open.spotify.com/track/")) type = "Track";
    else if (url.includes("open.spotify.com/artist/")) type = "Artist";

    if (type) {
      currentPageUrl = url;
      pageType.textContent = `${type} detected`;
      pageDetect.style.display = "flex";
      emptyState.style.display = "none";
    }
  } catch (e) {
    console.log("Could not detect page:", e);
  }
}

// ── URL Input Handling ────────────────────────────────────────
urlInput.addEventListener("input", () => {
  const val = urlInput.value.trim();
  const isValid = val.includes("spotify.com/") && (
    val.includes("/track/") ||
    val.includes("/playlist/") ||
    val.includes("/album/") ||
    val.includes("/artist/")
  );
  downloadBtn.disabled = !isValid || !serverOnline;
});

downloadBtn.addEventListener("click", () => {
  const url = urlInput.value.trim();
  if (url) startDownload(url);
});

urlInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !downloadBtn.disabled) {
    downloadBtn.click();
  }
});

downloadPageBtn.addEventListener("click", () => {
  if (currentPageUrl) startDownload(currentPageUrl);
});

// ── Download Logic ────────────────────────────────────────────
async function startDownload(url) {
  if (!serverOnline) return;

  try {
    const settings = await getSettings();
    const body = { url };
    if (settings.outputDir) body.output_dir = settings.outputDir;

    const res = await fetch(`${API_BASE}/api/download`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.json();
      alert(`Error: ${err.detail || "Download failed"}`);
      return;
    }

    const data = await res.json();
    const taskId = data.task_id;

    // Start polling for status
    pollTask(taskId);

    // Clear input
    urlInput.value = "";
    downloadBtn.disabled = true;

    // Hide empty state
    emptyState.style.display = "none";
    downloadsTitle.style.display = "flex";

  } catch (e) {
    alert("Failed to connect to SpotDL server. Is it running?");
  }
}

// ── Poll Task Status ──────────────────────────────────────────
function pollTask(taskId) {
  // Create the DOM element immediately
  updateDownloadItem(taskId, {
    task_id: taskId,
    status: "queued",
    message: "Starting...",
    songs_total: 0,
    songs_done: 0,
  });

  const intervalId = setInterval(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/status/${taskId}`);
      if (!res.ok) return;

      const task = await res.json();
      updateDownloadItem(taskId, task);

      if (task.status === "completed" || task.status === "error") {
        clearInterval(intervalId);
        delete activeTasks[taskId];

        // Send notification
        if (task.status === "completed") {
          chrome.runtime.sendMessage({
            type: "DOWNLOAD_COMPLETE",
            message: task.message,
          });
        }
      }
    } catch {
      // Server might be down
    }
  }, 1500);

  activeTasks[taskId] = intervalId;
}

// ── Update Download Item UI ───────────────────────────────────
function updateDownloadItem(taskId, task) {
  let item = document.getElementById(`task-${taskId}`);

  if (!item) {
    item = document.createElement("div");
    item.id = `task-${taskId}`;
    item.className = "download-item";
    downloadsList.prepend(item);
  }

  const progress = task.songs_total > 0
    ? Math.round((task.songs_done / task.songs_total) * 100)
    : 0;

  item.innerHTML = `
    <div class="download-item-header">
      <div class="download-item-status">
        <span class="status-badge ${task.status}">${task.status}</span>
      </div>
      <span class="download-count">${task.songs_done}/${task.songs_total}</span>
    </div>
    <div class="download-item-message" title="${task.message}">${task.message}</div>
    <div class="progress-bar-bg">
      <div class="progress-bar-fill" style="width: ${progress}%"></div>
    </div>
  `;
}

// ── Load Existing Downloads ───────────────────────────────────
async function loadExistingDownloads() {
  try {
    const res = await fetch(`${API_BASE}/api/downloads`);
    if (!res.ok) return;

    const tasks = await res.json();
    if (tasks.length > 0) {
      emptyState.style.display = "none";
      downloadsTitle.style.display = "flex";

      tasks.forEach((task) => {
        updateDownloadItem(task.task_id, task);

        // Resume polling for active tasks
        if (task.status !== "completed" && task.status !== "error") {
          pollTask(task.task_id);
        }
      });
    }
  } catch {
    // Server offline
  }
}

// ── Settings ──────────────────────────────────────────────────
async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["outputDir"], (result) => {
      resolve({ outputDir: result.outputDir || "" });
    });
  });
}

async function loadSettings() {
  const settings = await getSettings();
  outputDir.value = settings.outputDir;
}

settingsToggle.addEventListener("click", () => {
  settingsPanel.style.display = "block";
});

closeSettings.addEventListener("click", () => {
  settingsPanel.style.display = "none";
});

saveSettings.addEventListener("click", () => {
  chrome.storage.local.set({ outputDir: outputDir.value.trim() }, () => {
    settingsPanel.style.display = "none";
  });
});
