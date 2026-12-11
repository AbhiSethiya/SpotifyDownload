"""
SpotDL Chrome Extension — Local Backend Server

A lightweight FastAPI server that accepts Spotify URLs from the Chrome extension
and downloads songs using spotdl's Python API.
"""

import asyncio
import logging
import os
import re
import sys
import threading
import time
import urllib.request
import uuid
from pathlib import Path
from typing import Dict, Optional

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# Add parent directory to path so we can import spotdl
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from spotdl.download.downloader import Downloader
from spotdl.types.options import DownloaderOptions
from spotdl.utils.config import DOWNLOADER_OPTIONS, create_settings
from spotdl.utils.deno import download_deno, is_deno_installed
from spotdl.utils.ffmpeg import is_ffmpeg_installed
from spotdl.utils.search import get_simple_songs
from spotdl.utils.spotify import SpotifyClient

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("spotdl-server")

# ---------------------------------------------------------------------------
# Data models
# ---------------------------------------------------------------------------

class DownloadRequest(BaseModel):
    url: str
    output_dir: Optional[str] = None


class TaskStatus(BaseModel):
    task_id: str
    status: str  # "queued" | "fetching" | "downloading" | "completed" | "error"
    message: str
    songs_total: int = 0
    songs_done: int = 0
    current_song: str = ""
    output_dir: str = ""


# ---------------------------------------------------------------------------
# In-memory task store
# ---------------------------------------------------------------------------
tasks: Dict[str, TaskStatus] = {}

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
DEFAULT_OUTPUT_DIR = str(Path.home() / "Music" / "SpotDL")


def sanitize_folder_name(name: str) -> str:
    """Sanitize a string for use as a folder name."""
    name = re.sub(r'[<>:"/\\|?*]', '', name)
    name = re.sub(r'\s+', '-', name.strip())
    return name or "unknown-playlist"


def get_playlist_name(url: str) -> str:
    """Try to extract a human-readable name for the URL content by scraping the page title."""
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=10) as response:
            html = response.read().decode('utf-8')
            match = re.search(r'<title>(.*?)</title>', html, re.IGNORECASE)
            if match:
                title = match.group(1)
                title = title.replace(' | Spotify Playlist', '').replace(' | Spotify', '').strip()
                return sanitize_folder_name(title)
    except Exception as e:
        logger.error(f"Error scraping folder name for {url}: {e}")
    return "single-tracks"


# ---------------------------------------------------------------------------
# Download worker (runs in a thread)
# ---------------------------------------------------------------------------
def download_worker(task_id: str, url: str, output_dir: str):
    """Download songs from a Spotify URL in a background thread."""
    task = tasks[task_id]
    try:
        task.status = "fetching"
        task.message = "Fetching song metadata from Spotify..."

        # Determine folder name based on URL type
        folder_name = get_playlist_name(url)
        final_output = str(Path(output_dir) / folder_name)
        os.makedirs(final_output, exist_ok=True)
        task.output_dir = final_output

        # Build downloader settings from defaults
        settings = DOWNLOADER_OPTIONS.copy()
        settings["output"] = str(Path(final_output) / "{artists} - {title}.{output-ext}")
        settings["simple_tui"] = True

        # Fetch song list
        songs = get_simple_songs(
            [url],
            use_ytm_data=settings.get("ytm_data", False),
            playlist_numbering=settings.get("playlist_numbering", False),
        )

        task.songs_total = len(songs)
        task.message = f"Found {len(songs)} song(s). Starting download..."
        task.status = "downloading"

        # Create downloader
        downloader = Downloader(settings)

        for i, song in enumerate(songs, 1):
            task.current_song = f"{song.artist} - {song.name}"
            task.message = f"Downloading ({i}/{len(songs)}): {task.current_song}"
            try:
                downloader.download_song(song)
            except Exception as e:
                logger.warning("Failed to download %s: %s", song.name, e)
            task.songs_done = i

        downloader.progress_handler.close()

        task.status = "completed"
        task.message = f"Done! Downloaded {task.songs_done}/{task.songs_total} song(s)."
        task.current_song = ""

    except Exception as exc:
        logger.exception("Download failed for task %s", task_id)
        task.status = "error"
        task.message = f"Error: {exc}"


# ---------------------------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------------------------
app = FastAPI(
    title="SpotDL Extension Server",
    description="Local backend for the SpotDL Chrome Extension",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Chrome extension origins vary
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Startup: initialize Spotify client & download dependencies
# ---------------------------------------------------------------------------
@app.on_event("startup")
async def startup():
    """Initialize the Spotify client and dependencies on server startup."""
    logger.info("Checking dependencies...")
    if not is_deno_installed():
        logger.info("Deno is missing. Downloading Deno...")
        try:
            download_deno()
            logger.info("Deno downloaded successfully.")
        except Exception as e:
            logger.error("Failed to download Deno: %s", e)
            
    logger.info("Initializing Spotify client...")
    try:
        SpotifyClient.init(
            client_id="5f573c9620494bae87890c0f08a60293",
            client_secret="212476d9b0f3472eaa762d90b19b0ba8",
            user_auth=False,
            no_cache=True,
        )
        logger.info("Spotify client initialized successfully.")
    except Exception as e:
        logger.error("Failed to initialize Spotify client: %s", e)


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health_check():
    """Health check endpoint — used by the extension to detect if the server is running."""
    ffmpeg_ok = is_ffmpeg_installed()
    return {
        "status": "ok",
        "ffmpeg": ffmpeg_ok,
        "version": "1.0.0",
    }


@app.post("/api/download")
def start_download(req: DownloadRequest):
    """Start downloading songs from a Spotify URL."""
    if not req.url or "spotify.com" not in req.url:
        raise HTTPException(status_code=400, detail="Invalid Spotify URL")

    output_dir = req.output_dir or DEFAULT_OUTPUT_DIR
    task_id = str(uuid.uuid4())[:8]

    tasks[task_id] = TaskStatus(
        task_id=task_id,
        status="queued",
        message="Download queued...",
        output_dir=output_dir,
    )

    thread = threading.Thread(
        target=download_worker,
        args=(task_id, req.url, output_dir),
        daemon=True,
    )
    thread.start()

    return {"task_id": task_id, "message": "Download started"}


@app.get("/api/status/{task_id}")
def get_status(task_id: str):
    """Get the status of a download task."""
    task = tasks.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    return task


@app.get("/api/downloads")
def list_downloads():
    """List all download tasks."""
    return list(tasks.values())


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    print("")
    print("  ===================================================")
    print("        SpotDL Chrome Extension Server")
    print("        Running on http://localhost:8765")
    print("        Press Ctrl+C to stop")
    print("  ===================================================")
    uvicorn.run(app, host="127.0.0.1", port=8765, log_level="info")
