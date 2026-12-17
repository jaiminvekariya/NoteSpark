import os
import shutil
from pathlib import Path

# Force writable directories in /tmp if running inside a Linux Docker container (like on Render)
is_in_docker = os.path.exists('/.dockerenv') or Path('/app').exists() or os.environ.get("RENDER") == "true"
is_readonly = False
try:
    test_dir = Path("./.write_test_dir")
    test_dir.mkdir(exist_ok=True)
    (test_dir / "test.txt").write_text("test")
    (test_dir / "test.txt").unlink()
    test_dir.rmdir()
except Exception:
    is_readonly = True

if (is_in_docker or is_readonly) and os.name != "nt":
    os.environ["DOCS_DIR"] = "/tmp/docs"
    os.environ["CHROMA_DIR"] = "/tmp/chroma_db"
    os.environ["FASTEMBED_CACHE"] = "/tmp/fastembed_cache"

import re

from fastapi import FastAPI, UploadFile, File, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from fastapi.staticfiles import StaticFiles
import rag


from dotenv import load_dotenv
load_dotenv()

DOCS_DIR = os.environ.get("DOCS_DIR", "docs")
app = FastAPI(title="NoteSpark")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

_user_stores = {}

def sanitize_user_id(uid: str | None) -> str:
    if not uid:
        return "default"
    cleaned = re.sub(r'[^a-zA-Z0-9_-]', '', str(uid))
    return cleaned if cleaned else "default"

def get_user_docs_dir(uid: str | None) -> Path:
    safe_uid = sanitize_user_id(uid)
    p = Path(DOCS_DIR) / safe_uid
    p.mkdir(parents=True, exist_ok=True)
    return p

def get_user_chroma_dir(uid: str | None) -> str:
    safe_uid = sanitize_user_id(uid)
    p = Path(rag.CHROMA_DIR) / safe_uid
    return str(p)


@app.on_event("startup")
def warm_up():
    # If on Render, copy pre-baked model cache from read-only image space (/app) to writable /tmp
    if os.environ.get("RENDER") == "true" or os.environ.get("FASTEMBED_CACHE") == "/tmp/fastembed_cache":
        src_cache = Path("/app/fastembed_cache")
        dest_cache = Path("/tmp/fastembed_cache")
        if src_cache.exists() and not dest_cache.exists():
            print(f"Copying pre-baked FastEmbed model cache from {src_cache} to {dest_cache}...")
            try:
                shutil.copytree(src_cache, dest_cache)
                print("Model cache copy completed.")
            except Exception as e:
                print(f"Warning: Failed to copy model cache: {e}")
            
    rag.get_embeddings()

def get_store(uid: str | None = "default"):
    safe_id = sanitize_user_id(uid)
    store = _user_stores.get(safe_id)
    if store is None:
        user_chroma = get_user_chroma_dir(safe_id)
        user_docs = get_user_docs_dir(safe_id)
        try:
            store = rag.load_index(user_chroma)
            _user_stores[safe_id] = store
        except Exception:
            # Check if source documents exist in user's docs dir and rebuild on the fly
            if user_docs.exists():
                valid_files = [f for f in user_docs.glob("*") if f.suffix.lower() in (".pdf", ".txt", ".md")]
                if valid_files:
                    try:
                        print(f"Found existing documents for user {safe_id}. Rebuilding vector index...")
                        store = rag.build_index(str(user_docs), user_chroma)
                        _user_stores[safe_id] = store
                    except Exception as e:
                        print(f"Failed to auto-rebuild index for user {safe_id}: {e}")
                        store = None
    return store


@app.get("/api/status")
def status(x_user_id: str | None = Header(None)):
    safe_uid = sanitize_user_id(x_user_id)
    files = []
    user_docs = get_user_docs_dir(safe_uid)
    if user_docs.exists():
        files = [f.name for f in user_docs.glob("*") if f.suffix.lower() in (".pdf", ".txt", ".md")]
        
    has_llm_key = bool(
        os.environ.get("GROQ_API_KEY", "").strip() or 
        os.environ.get("GEMINI_API_KEY", "").strip() or 
        os.environ.get("GOOGLE_API_KEY", "").strip() or 
        os.environ.get("MISTRAL_API_KEY", "").strip() or
        os.environ.get("OPENAI_API_KEY", "").strip()
    )
    
    return {
        "index_ready": get_store(safe_uid) is not None,
        "groq_key_set": has_llm_key,
        "current_files": files,
    }

@app.get("/api/ping")
def ping():
    return {"status": "ok"}

@app.post("/api/upload")
async def upload(files: list[UploadFile] = File(...), x_user_id: str | None = Header(None)):
    safe_uid = sanitize_user_id(x_user_id)
    docs_dir = get_user_docs_dir(safe_uid)
    user_chroma = get_user_chroma_dir(safe_uid)
    
    saved_files = []
    for file in files:
        if Path(file.filename).suffix.lower() not in (".pdf", ".txt", ".md"):
            raise HTTPException(400, f"Unsupported file type: {file.filename}")
        dest = docs_dir / file.filename
        dest.write_bytes(await file.read())
        saved_files.append((file.filename, dest))

    def _do_index():
        store = get_store(safe_uid)
        if store is None:
            _user_stores[safe_uid] = rag.build_index(str(docs_dir), user_chroma)
        else:
            for filename, dest in saved_files:
                rag.remove_file_from_index(store, dest)
                rag.add_file_to_index(store, dest)

    try:
        import anyio
        await anyio.to_thread.run_sync(_do_index)
    except ValueError as e:
        for filename, dest in saved_files:
            if dest.exists():
                dest.unlink()
        raise HTTPException(400, str(e))
        
    return {"ok": True, "filenames": [f[0] for f in saved_files]}

@app.post("/api/clear")
def clear_all(x_user_id: str | None = Header(None)):
    safe_uid = sanitize_user_id(x_user_id)
    _user_stores.pop(safe_uid, None)
    import gc
    gc.collect()
    
    # Clear user documents directory
    docs_dir = get_user_docs_dir(safe_uid)
    if docs_dir.exists():
        shutil.rmtree(docs_dir)
        docs_dir.mkdir(parents=True, exist_ok=True)
        
    # Delete user chroma DB directory
    chroma_dir = Path(get_user_chroma_dir(safe_uid))
    if chroma_dir.exists():
        try:
            shutil.rmtree(chroma_dir)
        except Exception as e:
            print(f"Warning: Failed to delete chroma directory for user {safe_uid}: {e}")
            
    return {"ok": True}

class RemoveRequest(BaseModel):
    filename: str

@app.post("/api/remove_file")
def remove_file(req: RemoveRequest, x_user_id: str | None = Header(None)):
    safe_uid = sanitize_user_id(x_user_id)
    docs_dir = get_user_docs_dir(safe_uid)
    user_chroma = get_user_chroma_dir(safe_uid)
    target = docs_dir / req.filename
    
    if not target.exists():
        raise HTTPException(404, "file not found")
        
    target.unlink()
    
    remaining = [f for f in docs_dir.glob("*") if f.suffix.lower() in (".pdf", ".txt", ".md")]
    store = get_store(safe_uid)
    
    if not remaining:
        _user_stores.pop(safe_uid, None)
        import gc
        gc.collect()
        
        chroma_dir = Path(user_chroma)
        if chroma_dir.exists():
            try:
                shutil.rmtree(chroma_dir)
            except Exception as e:
                print(f"Warning: Failed to delete chroma directory for user {safe_uid}: {e}")
    else:
        if store is not None:
            try:
                rag.remove_file_from_index(store, target)
            except Exception as e:
                print(f"Warning: Incremental deletion failed, rebuilding index for {safe_uid}: {e}")
                _user_stores.pop(safe_uid, None)
                import gc
                gc.collect()
                _user_stores[safe_uid] = rag.build_index(str(docs_dir), user_chroma)
            
    return {"ok": True}

class ChatRequest(BaseModel):
    question: str

@app.post("/api/chat")
def chat(req: ChatRequest, x_user_id: str | None = Header(None)):
    import json
    safe_uid = sanitize_user_id(x_user_id)
    store = get_store(safe_uid)
    if store is None:
        raise HTTPException(
            400, 
            "No active documents loaded. Please click or drag a PDF, TXT, or MD document into the left sidebar to start querying!"
        )

    docs, token_gen = rag.answer(store, req.question)
    def event_stream():
        try:
            sources = [
                {"source": Path(d.metadata.get("source", "?")).name, "preview": d.page_content[:300]} for d in docs
            ]
            yield f"event: sources\ndata: {json.dumps(sources)}\n\n"
            for t in token_gen:
                yield f"data: {json.dumps(t)}\n\n"
            yield "event: done\ndata: {}\n\n"
        except Exception as e:
            print(f"Error during LLM stream generation: {e}")
            yield f"event: error\ndata: {json.dumps(str(e))}\n\n"
    return StreamingResponse(event_stream(), media_type="text/event-stream", headers={
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
    },)



app.mount("/", StaticFiles(directory="static", html=True), name="static")