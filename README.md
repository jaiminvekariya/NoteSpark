# ✨ NoteSpark — AI Document & Notes Chat Assistant

**NoteSpark** is an AI-powered document assistant that lets you upload your own **PDF**, **TXT**, or **Markdown (`.md`)** files and ask questions about them in natural language. Instead of guessing, NoteSpark searches your uploaded files for the most relevant passages and gives you clear, formatted answers with **expandable source citations** showing exactly where the information came from.

---

## 💡 How NoteSpark Works (In Simple Terms)

When you upload a document, NoteSpark uses **Retrieval-Augmented Generation (RAG)**:

1. **Read & Split**: Your PDF, TXT, or Markdown file is read and broken into small, overlapping paragraphs (`1000` characters with `120`-character overlap) so context is never lost.
2. **Convert to Meaning (Embeddings)**: Each paragraph is turned into a numeric vector using **FastEmbed** (`BAAI/bge-small-en-v1.5`) running locally on your CPU—no paid embedding API required (or Mistral cloud embeddings if `MISTRAL_API_KEY` is set).
3. **Store Locally**: Vectors are saved in **ChromaDB** inside a per-user folder so multiple browser sessions stay isolated.
4. **Search & Answer**: When you ask a question, NoteSpark finds the top matching chunks from your documents, sends them as context to your chosen AI model (Groq, Gemini, Mistral, or OpenAI), and streams the answer back live with clickable source previews.

---

## ✨ Key Features

- **Drag-and-Drop Multi-File Upload**: Upload `.pdf`, `.txt`, and `.md` files directly from the sidebar, and remove individual files or clear your workspace anytime.
- **Live Streaming Answers**: Responses stream word-by-word using Server-Sent Events (SSE) with full Markdown rendering (headings, lists, tables, and code blocks).
- **Verified Source Citations**: Every AI answer includes a collapsible **Context verified from N document chunks** panel showing the source filename and text excerpt used.
- **Conversation History**: Recent chats are saved locally in your browser (`localStorage`), with **New Chat**, session switching, and per-chat delete controls.
- **Multi-Provider LLM Support**: Works with **Groq** (default), **Google Gemini**, **Mistral AI**, or **OpenAI**—just set whichever API key you have.
- **Browser Isolation**: Each browser gets a unique `X-User-Id` so uploaded files and vector indexes stay separated per user.
- **Web UI + Terminal CLI**: Use the modern web interface or chat directly from your terminal using `main.py`.
- **Docker & Render Ready**: Includes a `Dockerfile` and `render.yaml` for one-click cloud deployment.

---

## 🗂️ Project Structure

```text
NoteSpark/
├── backend.py          # FastAPI server, file upload/delete APIs, and SSE chat endpoint
├── rag.py              # Document loading, text splitting, ChromaDB indexing, and LLM routing
├── main.py             # Optional CLI tool to index a folder and chat in the terminal
├── requirements.txt    # Python dependencies
├── Dockerfile          # Container image with pre-cached FastEmbed model
├── render.yaml         # Render Blueprint deployment config
└── static/
    ├── index.html      # Web UI layout, sidebar, and NoteSpark SVG logo
    ├── style.css       # Dark-space & sunset-orange UI theme
    └── script.js       # Frontend upload, SSE streaming, Markdown rendering, and history
```

---

## 🚀 Quickstart (Run Locally)

### 1. Prerequisites
- **Python 3.12+** installed on your computer.
- At least one LLM API key (recommended free tier: [Groq Console](https://console.groq.com/), or [Google AI Studio](https://aistudio.google.com/), [Mistral](https://console.mistral.ai/), or OpenAI).

### 2. Clone the Repository
```bash
git clone https://github.com/jaiminvekariya/NoteSpark.git
cd NoteSpark
```

### 3. Create a Virtual Environment & Install Dependencies

**Windows (PowerShell):**
```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

**macOS / Linux:**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 4. Configure Your API Key (`.env`)
Create a file named `.env` in the project root folder and add **one** of the following keys:

```env
# Option 1: Groq (default provider)
GROQ_API_KEY=gsk_your_groq_api_key_here
# Optional: override default Groq model (defaults to openai/gpt-oss-120b)
# GROQ_MODEL=llama-3.1-8b-instant

# Option 2: Google Gemini
# GEMINI_API_KEY=your_gemini_api_key_here

# Option 3: Mistral AI (also enables Mistral cloud embeddings)
# MISTRAL_API_KEY=your_mistral_api_key_here

# Option 4: OpenAI
# OPENAI_API_KEY=sk-your_openai_api_key_here
```

> **Tip:** Never commit your `.env` file—`.gitignore` automatically keeps it private.

### 5. Start the Application
```bash
uvicorn backend:app --reload
```
Open your browser and go to: **`http://127.0.0.1:8000`**

> **First-run note:** If you are using local FastEmbed embeddings (without `MISTRAL_API_KEY`), NoteSpark downloads `BAAI/bge-small-en-v1.5` (~130 MB) into `fastembed_cache/` on startup. Subsequent starts are instant.

---

## 💬 Using the Optional CLI (`main.py`)

If you prefer chatting from the command line:

1. Put your `.pdf`, `.txt`, or `.md` files inside a `docs/` folder.
2. Build the local vector index:
   ```bash
   python main.py index --docs docs
   ```
3. Start the interactive chat:
   ```bash
   python main.py chat
   ```

---

## 🐳 Running with Docker

```bash
# Build the image (pre-downloads the FastEmbed model into the image)
docker build -t notespark .

# Run the container with your .env file
docker run -p 8000:8000 --env-file .env notespark
```

Then open **`http://localhost:8000`**.

---

## ☁️ Deploying to Render

This repository includes [`render.yaml`](render.yaml) for automatic setup on **Render's Free Tier**:

1. Log in to the [Render Dashboard](https://dashboard.render.com/).
2. Click **New +** → **Blueprint** and connect your GitHub repository.
3. Enter your `GROQ_API_KEY` (or `MISTRAL_API_KEY`) when prompted for environment secrets.
4. Click **Apply** to build and deploy.
5. *(Optional)* Point an uptime monitor (like UptimeRobot or Cron-job.org) at `https://<your-app>.onrender.com/api/ping` every 10–14 minutes to prevent free-tier cold starts.

---

## 🛠️ Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | HTML5, CSS3, Vanilla JavaScript, Tailwind CSS (CDN), Lucide Icons, Marked.js |
| **Backend** | Python 3.12, FastAPI, Uvicorn, Server-Sent Events (SSE) |
| **RAG & Splitting** | LangChain (`langchain-text-splitters`, `langchain-community`, `langchain-chroma`) |
| **Vector Database** | ChromaDB (local persistent storage) |
| **Embeddings** | FastEmbed (`BAAI/bge-small-en-v1.5`, local CPU) or Mistral AI (`mistral-embed`) |
| **LLM Providers** | Groq, Google Gemini, Mistral AI, OpenAI |

---

## ❓ Troubleshooting

- **Status pill says `API key missing`**: Create a `.env` file in the root directory with `GROQ_API_KEY` (or Gemini/Mistral/OpenAI key) and restart `uvicorn`.
- **Upload says unsupported file type**: Only `.pdf`, `.txt`, and `.md` files are supported.
- **Port 8000 already in use**: Run on another port, e.g. `uvicorn backend:app --port 8001`.
