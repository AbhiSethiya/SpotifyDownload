/**
 * SpotDL Chrome Extension — Background Service Worker
 * Handles communication between content script and popup,
 * manages notifications on download completion.
 */

const API_BASE = "http://127.0.0.1:8765";

// ── Listen for messages from popup/content scripts ────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "DOWNLOAD_COMPLETE") {
    // Show Chrome notification
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "SpotDL — Download Complete",
      message: message.message || "Your download has finished!",
      priority: 2,
    });
  }

  if (message.type === "START_DOWNLOAD") {
    // Forward download request to server
    fetch(`${API_BASE}/api/download`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: message.url,
        output_dir: message.outputDir || undefined,
      }),
    })
      .then((res) => res.json())
      .then((data) => sendResponse({ success: true, taskId: data.task_id }))
      .catch((err) => sendResponse({ success: false, error: err.message }));

    return true; // Keep message channel open for async response
  }

  if (message.type === "CHECK_SERVER") {
    fetch(`${API_BASE}/api/health`, { signal: AbortSignal.timeout(3000) })
      .then((res) => res.json())
      .then((data) => sendResponse({ online: true, data }))
      .catch(() => sendResponse({ online: false }));

    return true;
  }
});

// ── Extension install / update ────────────────────────────────
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    console.log("[SpotDL] Extension installed. Make sure the backend server is running!");
  }
});
