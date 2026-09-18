# ShortsCraft 🎬✨

> **Open-Source AI Video Studio & 9:16 Shorts Generator**  
> Turn long-form YouTube videos, podcasts, and recordings into viral, high-engagement vertical shorts (9:16) with active speaker face tracking, dynamic side-caption punch-in, kinetic subtitles, and AI hook curation.

---

## 🚀 Key Features

- **🎯 Smart AI Face Tracking (9:16 Reframe):** MediaPipe & YOLOv8 detect active speakers with cinematic smooth camera panning and framing.
- **👥 Multi-Layout Support:**
  - **Active Speaker Lock:** Locks directly onto the active speaker.
  - **Split-Screen 2 People:** Smart stacked dual-camera layout optimized for podcast dialogs.
  - **Side Caption Punch-In:** Alternates camera punch angles and positions kinetic captions in open side space.
- **⚡ Kinetic Word-Level Captions:** Multi-style dynamic subtitles (Classic, Kinetic, Minimalist, Impact) rendered with ASS / Remotion.
- **🪝 AI Viral Hook Generation:** Gemini / OpenAI / Groq LLM curates high-tension hooks and overlays headlines in the first 5 seconds.
- **📥 Long-to-Short Ingestion:** Paste any YouTube URL or upload raw MP4/MOV files directly.
- **🔌 Native MCP Server (Model Context Protocol):** Control the entire video production pipeline directly from AI agents (Antigravity, Claude Code, Cursor) via streamable HTTP (`:8001/mcp`).
- **🔒 Privacy First & BYOK:** Zero vendor lock-in. Bring your own free Gemini API key or connect your self-hosted local LLM.

---

## 🗺️ System Architecture & Ports

| Service | Port | Description |
|---|---|---|
| **Frontend Dashboard** | `http://localhost:5173` / `5175` | React 18 + Vite studio interface |
| **FastAPI Backend & MCP** | `http://localhost:8001` | REST API, async queue, Whisper & MCP server |
| **Remotion Renderer** | `http://localhost:3100` | Headless Remotion composition renderer container |
| **MinIO Storage** | `http://localhost:9002` (API) / `9003` (Console) | S3-compatible local video asset storage |

---

## ⚡ Quick Start

### Method 1: Docker Compose (Recommended)

Requires [Docker Desktop](https://www.docker.com/products/docker-desktop/) installed and running.

```bash
# 1. Clone repository
git clone https://github.com/Fahmidayanto/ShortsCraft.git
cd ShortsCraft

# 2. Create your environment file from template
cp .env.example .env

# 3. Start all containers (MinIO, Backend, Frontend, Renderer)
docker compose up -d
```

Open your browser at **`http://localhost:5175`** (or `http://localhost:5173`).

---

### Method 2: Local Installation (Manual)

#### Prerequisites
- **Python 3.10+**
- **Node.js 18+** & **npm**
- **FFmpeg** installed and added to your system `PATH`

#### 1. Backend Setup
```bash
cd backend
python -m venv .venv

# Activate virtual environment:
# Windows (PowerShell):
.venv\Scripts\Activate.ps1
# Linux / macOS:
source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Start FastAPI backend server
python -m uvicorn app:app --host 0.0.0.0 --port 8001
```

#### 2. Frontend Setup
In a new terminal window:
```bash
cd frontend
npm install
npm run dev
```

Open your browser at **`http://localhost:5173`**.

---

### Method 3: Windows All-in-One Launcher

If you are on Windows using VS Code:
1. Open the project root in VS Code.
2. Press `Ctrl + Shift + B` (or run `shortscraft.bat`).
3. Services will launch automatically in dedicated terminal tabs.

---

## 🔑 Bringing Your API Key (BYOK)

ShortsCraft works out of the box with **free tier Google Gemini API keys**:
1. Get a free API key from [Google AI Studio](https://aistudio.google.com/).
2. When you open the ShortsCraft dashboard, paste your key into the API Key popup modal (or specify `GEMINI_API_KEY=your_key` in your `.env` file).
3. You can also connect custom OpenAI-compatible endpoints, Groq Cloud, ElevenLabs, or fal.ai via the **Settings** tab.

---

## 🤖 Model Context Protocol (MCP) Integration

ShortsCraft includes a built-in MCP server for coding agents:

- **Streamable HTTP Endpoint:** `http://localhost:8001/mcp`
- **Available Tools:**
  - `process_video`: Ingest YouTube URL or file upload with custom targets.
  - `get_job_status`: Poll progress and receive live pipeline logs.
  - `list_clips`: Retrieve all rendered 9:16 clips and virality scores.
  - `add_subtitles`: Re-style subtitle typography, positions, and colors.
  - `recut_clip`: Re-render custom timestamp windows.

Add to your `mcp_config.json`:
```json
{
  "mcpServers": {
    "shortscraft": {
      "command": "python",
      "args": ["b:/Project AI video/ShortsCraft/backend/mcp_stdio_proxy.py"]
    }
  }
}
```

---

## 🛠️ Tech Stack

- **Frontend:** React 18, Vite, Tailwind CSS, Lucide Icons, GSAP
- **Video Composition:** Remotion (React for video), FFmpeg, OpenCV
- **AI & Vision:** MediaPipe Face Mesh, Ultralytics YOLOv8, faster-whisper
- **Backend:** FastAPI, Uvicorn, Pydantic, asyncio PriorityQueue
- **Storage & Database:** MinIO (S3 compatible), PostgreSQL (Alembic)

---

## 📄 License

Distributed under the MIT License. See `LICENSE` for more information.

