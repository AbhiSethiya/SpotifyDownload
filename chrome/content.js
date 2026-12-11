/**
 * SpotDL Chrome Extension — Content Script
 * Injects download buttons into Spotify's web player.
 */

(() => {
  "use strict";

  const API_BASE = "http://127.0.0.1:8765";
  let lastUrl = "";
  let injectedButtons = new Set();

  // ── Utility ─────────────────────────────────────────────────
  function getPageType(url) {
    if (url.includes("/playlist/")) return "playlist";
    if (url.includes("/album/")) return "album";
    if (url.includes("/track/")) return "track";
    if (url.includes("/artist/")) return "artist";
    return null;
  }

  function getCleanUrl(url) {
    try {
      const u = new URL(url);
      return `${u.origin}${u.pathname}`;
    } catch {
      return url;
    }
  }

  // ── Download Button SVG ─────────────────────────────────────
  const DOWNLOAD_SVG = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
      <polyline points="7 10 12 15 17 10"/>
      <line x1="12" y1="15" x2="12" y2="3"/>
    </svg>
  `;

  const SPINNER_SVG = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" class="spotdl-spinner">
      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
    </svg>
  `;

  const CHECK_SVG = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  `;

  // ── Create Download Button ──────────────────────────────────
  function createDownloadButton(url, size = "normal") {
    const btn = document.createElement("button");
    btn.className = `spotdl-download-btn spotdl-${size}`;
    btn.innerHTML = `${DOWNLOAD_SVG}<span>Download</span>`;
    btn.title = "Download with SpotDL";

    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (btn.classList.contains("spotdl-loading") || btn.classList.contains("spotdl-done")) return;

      btn.classList.add("spotdl-loading");
      btn.innerHTML = `${SPINNER_SVG}<span>Starting...</span>`;

      try {
        // Get output dir from storage
        const settings = await new Promise((resolve) => {
          chrome.storage.local.get(["outputDir"], resolve);
        });

        const body = { url: getCleanUrl(url) };
        if (settings.outputDir) body.output_dir = settings.outputDir;

        const res = await fetch(`${API_BASE}/api/download`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });

        if (res.ok) {
          btn.classList.remove("spotdl-loading");
          btn.classList.add("spotdl-done");
          btn.innerHTML = `${CHECK_SVG}<span>Downloading...</span>`;

          // Reset after 5 seconds
          setTimeout(() => {
            btn.classList.remove("spotdl-done");
            btn.innerHTML = `${DOWNLOAD_SVG}<span>Download</span>`;
          }, 5000);
        } else {
          throw new Error("Server error");
        }
      } catch (err) {
        btn.classList.remove("spotdl-loading");
        btn.innerHTML = `${DOWNLOAD_SVG}<span>Error (retry)</span>`;
        setTimeout(() => {
          btn.innerHTML = `${DOWNLOAD_SVG}<span>Download</span>`;
        }, 3000);
      }
    });

    return btn;
  }

  // ── Inject into Playlist/Album Header ───────────────────────
  function injectHeaderButton() {
    const pageType = getPageType(window.location.href);
    if (!pageType || pageType === "artist") return;

    // Look for the action bar (contains Play, Follow buttons etc.)
    const actionBar = document.querySelector(
      '[data-testid="action-bar-row"]'
    );
    if (!actionBar) return;

    // Don't inject twice
    if (actionBar.querySelector(".spotdl-download-btn")) return;

    const btn = createDownloadButton(window.location.href, "header");
    actionBar.appendChild(btn);
  }

  // ── Inject into Individual Track Rows ───────────────────────
  function injectTrackButtons() {
    // Track rows in playlists/albums
    const trackRows = document.querySelectorAll(
      '[data-testid="tracklist-row"]'
    );

    trackRows.forEach((row) => {
      if (row.querySelector(".spotdl-download-btn")) return;

      // Find the track link
      const trackLink = row.querySelector('a[href*="/track/"]');
      if (!trackLink) return;

      const trackUrl = `https://open.spotify.com${trackLink.getAttribute("href")}`;

      // Find the last column (duration column) and add button before it
      const lastCol = row.querySelector('[data-testid="tracklist-row__duration"]') ||
                      row.lastElementChild;

      if (lastCol) {
        const btn = createDownloadButton(trackUrl, "small");
        lastCol.parentElement.insertBefore(btn, lastCol);
      }
    });
  }

  // ── Floating Action Button (for Track pages) ───────────────
  function injectFAB() {
    const pageType = getPageType(window.location.href);
    if (pageType !== "track") return;

    if (document.querySelector(".spotdl-fab")) return;

    const fab = document.createElement("button");
    fab.className = "spotdl-fab";
    fab.innerHTML = DOWNLOAD_SVG;
    fab.title = "Download this track with SpotDL";

    fab.addEventListener("click", async () => {
      if (fab.classList.contains("spotdl-loading")) return;

      fab.classList.add("spotdl-loading");
      fab.innerHTML = SPINNER_SVG;

      try {
        const settings = await new Promise((resolve) => {
          chrome.storage.local.get(["outputDir"], resolve);
        });

        const body = { url: getCleanUrl(window.location.href) };
        if (settings.outputDir) body.output_dir = settings.outputDir;

        const res = await fetch(`${API_BASE}/api/download`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });

        if (res.ok) {
          fab.classList.remove("spotdl-loading");
          fab.classList.add("spotdl-done");
          fab.innerHTML = CHECK_SVG;
          setTimeout(() => {
            fab.classList.remove("spotdl-done");
            fab.innerHTML = DOWNLOAD_SVG;
          }, 4000);
        } else {
          throw new Error("fail");
        }
      } catch {
        fab.classList.remove("spotdl-loading");
        fab.innerHTML = DOWNLOAD_SVG;
      }
    });

    document.body.appendChild(fab);
  }

  // ── Remove stale buttons on navigation ──────────────────────
  function cleanup() {
    document.querySelectorAll(".spotdl-fab").forEach((el) => el.remove());
  }

  // ── Main injection loop ─────────────────────────────────────
  function inject() {
    const currentUrl = window.location.href;

    if (currentUrl !== lastUrl) {
      cleanup();
      lastUrl = currentUrl;
    }

    injectHeaderButton();
    injectFAB();
    // Track-row buttons can be noisy, only inject on playlist/album pages
    const pt = getPageType(currentUrl);
    if (pt === "playlist" || pt === "album") {
      injectTrackButtons();
    }
  }

  // ── Check server availability ───────────────────────────────
  async function checkServer() {
    try {
      const res = await fetch(`${API_BASE}/api/health`, {
        signal: AbortSignal.timeout(2000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // ── Start ───────────────────────────────────────────────────
  async function init() {
    const online = await checkServer();
    if (!online) {
      console.log("[SpotDL] Server not running at localhost:8765");
      // Still set up observer in case server starts later
    }

    // Inject immediately
    inject();

    // Observe DOM changes (Spotify is an SPA)
    const observer = new MutationObserver(() => {
      inject();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Also listen for URL changes (SPA navigation)
    setInterval(inject, 2000);
  }

  // Wait for page to be ready
  if (document.readyState === "complete") {
    init();
  } else {
    window.addEventListener("load", init);
  }
})();
