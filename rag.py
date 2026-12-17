import os 
from pathlib import Path
os.environ.setdefault("ANONYMOUS_TELEMETRY", "false")
import logging
logging.getLogger("chromadb.telemetry").setLevel(logging.CRITICAL)

from langchain_community.document_loaders import PyPDFLoader, TextLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_chroma import Chroma
from langchain_community.embeddings import FastEmbedEmbeddings
from langchain_groq import ChatGroq
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser


import itertools

PROMPT = ChatPromptTemplate.from_template("""You are an advanced, articulate, and friendly AI assistant (like ChatGPT and Claude) helping the user analyze and query their uploaded notes and documents.

CORE INSTRUCTIONS:
1. Deliver polished, engaging, and easy-to-read answers in natural, professional language. Avoid dry, robotic, or repetitive phrases.
2. Structure your responses beautifully using clean Markdown:
   - Use clear descriptive section headings (e.g. `### Summary`, `### Key Takeaways`, `### ATS Evaluation Breakdown`).
   - Use bullet points and bold key terms for readability.
   - Use numbered lists when explaining ranked items or sequential steps.
3. Ground your answers in the provided CONTEXT. Explain insights smoothly in your own words—do NOT clutter sentences with repetitive raw filenames like `(*document.pdf*)` or `***source***`.
4. For evaluative or advisory queries (such as calculating an estimated ATS resume score, critiquing notes, or suggesting improvements):
   - Provide an insightful, constructive breakdown based on the document's content (e.g., assessing action verbs, quantified achievements, technical skills, formatting, and relevance).
   - Give actionable, high-value advice and recommendations.
5. If a specific detail is not covered in the notes, answer helpfully using your expert AI knowledge while maintaining a clear and helpful distinction.

CONTEXT:
{context}

QUESTION:
{question}

ANSWER:
""")
    


CHROMA_DIR = os.environ.get("CHROMA_DIR", ".chroma_db")
EMB_CACHE = os.environ.get("FASTEMBED_CACHE","fastembed_cache")

_key_iterators = {}

def _extract_keys(val: str | None) -> list[str]:
    if not val:
        return []
    keys = []
    for part in val.replace("\r", "\n").replace(",", "\n").split("\n"):
        cleaned = part.strip().strip("'\"")
        if cleaned:
            keys.append(cleaned)
    return keys

def _get_active_key(env_var_name: str) -> str | None:
    raw = os.environ.get(env_var_name)
    keys = _extract_keys(raw)
    if not keys:
        return None
    if len(keys) == 1:
        return keys[0]
    if env_var_name not in _key_iterators:
        _key_iterators[env_var_name] = itertools.cycle(keys)
    return next(_key_iterators[env_var_name])

def _clean_key(val: str | None) -> str | None:
    keys = _extract_keys(val)
    return keys[0] if keys else None

def get_embeddings():
    if not hasattr(get_embeddings, "_model") or get_embeddings._model is None:
        mistral_key = _clean_key(os.environ.get("MISTRAL_API_KEY"))
        if mistral_key:
            from langchain_mistralai import MistralAIEmbeddings
            print("Using Mistral AI Cloud Embeddings (Mistral API)...")
            get_embeddings._model = MistralAIEmbeddings(model="mistral-embed", api_key=mistral_key)
        else:
            print("Using Local FastEmbed Embeddings (CPU)...")
            from langchain_community.embeddings import FastEmbedEmbeddings
            get_embeddings._model = FastEmbedEmbeddings(
                model_name='BAAI/bge-small-en-v1.5',
                cache_dir=EMB_CACHE,
                threads=2,
                batch_size=64
            )
    return get_embeddings._model

def get_llm(model: str | None = None):
    groq_key = _get_active_key("GROQ_API_KEY")
    gemini_key = _get_active_key("GEMINI_API_KEY") or _get_active_key("GOOGLE_API_KEY")
    mistral_key = _get_active_key("MISTRAL_API_KEY")
    openai_key = _get_active_key("OPENAI_API_KEY")

    groq_default_model = os.environ.get("GROQ_MODEL", "openai/gpt-oss-120b")

    # Determine default model and provider based on available keys
    if model:
        model_name = model
    elif groq_key:
        model_name = groq_default_model
    elif gemini_key:
        model_name = "gemini-2.0-flash"
    elif mistral_key:
        model_name = "mistral-large-latest"
    elif openai_key:
        model_name = "gpt-4o-mini"
    else:
        model_name = groq_default_model

    # Route based on model name or available keys
    if model_name.startswith("gemini") or (gemini_key and not groq_key and not model):
        if not gemini_key:
            raise ValueError("GEMINI_API_KEY / GOOGLE_API_KEY environment variable is not set.")
        from langchain_google_genai import ChatGoogleGenerativeAI
        return ChatGoogleGenerativeAI(model=model_name if model_name.startswith("gemini") else "gemini-2.0-flash", temperature=0, google_api_key=gemini_key)

    is_mistral = (
        model_name.startswith("mistral") or 
        model_name.startswith("open-mixtral") or 
        "mixtral" in model_name or 
        "pixtral" in model_name
    )
    if is_mistral or (mistral_key and not groq_key and not model):
        if not mistral_key:
            raise ValueError("MISTRAL_API_KEY environment variable is not set.")
        from langchain_mistralai import ChatMistralAI
        return ChatMistralAI(model=model_name if is_mistral else "mistral-large-latest", temperature=0, api_key=mistral_key)

    if model_name.startswith("gpt-4") or model_name.startswith("gpt-3") or (openai_key and not groq_key and not model):
        if not openai_key:
            raise ValueError("OPENAI_API_KEY environment variable is not set.")
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(model=model_name if model_name.startswith("gpt-") else "gpt-4o-mini", temperature=0, api_key=openai_key)

    if not groq_key:
        raise ValueError("No LLM API key found! Please set GROQ_API_KEY (or GEMINI_API_KEY / MISTRAL_API_KEY) in your environment variables.")
    
    return ChatGroq(model=model_name, temperature=0, groq_api_key=groq_key)


def build_index(doc: str = "docs", chroma_dir: str | None = None) -> Chroma:
    import shutil
    target_chroma = chroma_dir or CHROMA_DIR
    paths = [p for p in sorted(Path(doc).rglob("*"))
             if p.suffix.lower() in (".pdf", ".txt", ".md")]
             
    if not paths:
        raise ValueError(f"No documents found in {doc}.")
    if Path(target_chroma).exists():
        shutil.rmtree(target_chroma)
        
    splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=120)
    all_chunks = []
    
    for p in paths:
        loader = PyPDFLoader(str(p)) if p.suffix.lower() == ".pdf" else TextLoader(str(p), encoding="utf-8")
        all_chunks.extend(splitter.split_documents(loader.load()))
        
    store = Chroma.from_documents(
        all_chunks, 
        embedding=get_embeddings(), 
        persist_directory=target_chroma
    )
    return store


def load_index(chroma_dir: str | None = None) -> Chroma:
    target_chroma = chroma_dir or CHROMA_DIR
    if not Path(target_chroma).exists():
        raise FileNotFoundError(f"No index found at {target_chroma}")
    return Chroma(persist_directory=target_chroma, embedding=get_embeddings())

def add_file_to_index(store: Chroma, file_path: Path):
    splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=120)
    loader = PyPDFLoader(str(file_path)) if file_path.suffix.lower() == ".pdf" else TextLoader(str(file_path), encoding="utf-8")
    chunks = splitter.split_documents(loader.load())
    if chunks:
        store.add_documents(chunks)

def remove_file_from_index(store: Chroma, file_path: Path):
    store._collection.delete(where={"source": str(file_path)})

def format_docs(docs)->str:
    parts = []
    for doc in docs:
        src = Path(doc.metadata.get("source","Unknown")).name
        parts.append(f"""{src}\n{doc.page_content}""")
    return "\n\n---\n\n".join(parts)

def answer(store: Chroma, question: str, k: int = 4, model: str | None = None) -> tuple:
    retriever = store.as_retriever(search_kwargs={"k": k})
    docs = retriever.invoke(question)

    context = format_docs(docs)
    llm = get_llm(model)

    chain = PROMPT | llm | StrOutputParser()

    token_gen = chain.stream({"context": context, "question": question})
    return docs, token_gen
    
    