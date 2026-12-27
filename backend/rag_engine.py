from pathlib import Path
from typing import List, Optional

import chromadb
import httpx
from pypdf import PdfReader
from sentence_transformers import SentenceTransformer

CHROMA_DIR = Path(__file__).resolve().parent.parent / "chroma_db"
_chroma_client = chromadb.PersistentClient(path=str(CHROMA_DIR))

_embed_model: Optional[SentenceTransformer] = None

OLLAMA_URL = "http://localhost:11434/api/chat"
OLLAMA_MODEL = "llama3.2"


def _get_embed_model() -> SentenceTransformer:
    global _embed_model
    if _embed_model is None:
        _embed_model = SentenceTransformer("all-MiniLM-L6-v2", device="cpu")
    return _embed_model


def get_business_collection(business_id: str):
    """Return the strictly isolated ChromaDB collection for a business."""
    collection_name = f"collection_{business_id}"
    return _chroma_client.get_or_create_collection(name=collection_name)


def extract_text_from_pdf(file_path: str) -> str:
    reader = PdfReader(file_path)
    pages_text: List[str] = []
    for page in reader.pages:
        text = page.extract_text() or ""
        if text.strip():
            pages_text.append(text.strip())
    return "\n\n".join(pages_text)


def chunk_text(text: str, chunk_size: int = 700, overlap: int = 100) -> List[str]:
    """Split text into overlapping chunks of ~500-800 characters."""
    cleaned = " ".join(text.split())
    if not cleaned:
        return []

    chunks: List[str] = []
    start = 0
    text_len = len(cleaned)
    while start < text_len:
        end = min(start + chunk_size, text_len)
        chunk = cleaned[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= text_len:
            break
        start += chunk_size - overlap
    return chunks


def embed_texts(texts: List[str]) -> List[List[float]]:
    model = _get_embed_model()
    embeddings = model.encode(texts, convert_to_numpy=True)
    return [emb.tolist() for emb in embeddings]


def index_pdf(business_id: str, doc_id: str, filename: str, file_path: str) -> int:
    text = extract_text_from_pdf(file_path)
    chunks = chunk_text(text, chunk_size=700, overlap=100)
    if not chunks:
        return 0

    embeddings = embed_texts(chunks)
    collection = get_business_collection(business_id)

    ids = [f"{doc_id}_{i}" for i in range(len(chunks))]
    metadatas = [
        {"doc_id": doc_id, "filename": filename, "chunk_index": i}
        for i in range(len(chunks))
    ]
    collection.add(
        ids=ids,
        embeddings=embeddings,
        documents=chunks,
        metadatas=metadatas,
    )
    return len(chunks)


def delete_document_vectors(business_id: str, doc_id: str) -> None:
    collection = get_business_collection(business_id)
    collection.delete(where={"doc_id": doc_id})


def _format_extractive_fallback(docs: List[str], business_name: str) -> str:
    excerpts = "\n\n".join(f"• {doc}" for doc in docs[:2])
    return (
        f"Here is the most relevant information from {business_name}'s documents:\n\n"
        f"{excerpts}"
    )


def query_and_answer(business_id: str, business_name: str, message: str) -> str:
    collection = get_business_collection(business_id)
    if collection.count() == 0:
        return (
            f"No knowledge base PDFs have been uploaded for {business_name} yet. "
            "Please upload a PDF first or contact the business directly."
        )

    query_embedding = embed_texts([message])[0]
    results = collection.query(
        query_embeddings=[query_embedding],
        n_results=min(4, collection.count()),
    )

    docs = results.get("documents", [[]])[0]
    if not docs:
        return (
            f"I couldn't find relevant information in {business_name}'s documents. "
            "Please contact the business directly for further help."
        )

    context_block = "\n\n---\n\n".join(docs)
    system_prompt = (
        f"You are a helpful customer support assistant for {business_name}. "
        "Answer the customer's question ONLY using the provided PDF context below. "
        "If the answer is not present in the context, politely state that the information "
        f"is not available in the documentation and suggest contacting {business_name} directly."
    )

    try:
        resp = httpx.post(
            OLLAMA_URL,
            json={
                "model": OLLAMA_MODEL,
                "stream": False,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {
                        "role": "user",
                        "content": f"PDF Context:\n{context_block}\n\nCustomer Question: {message}",
                    },
                ],
            },
            timeout=25.0,
        )
        if resp.status_code == 200:
            data = resp.json()
            content = data.get("message", {}).get("content", "").strip()
            if content:
                return content
    except Exception:
        pass

    # Smart fallback when Ollama is not running or unreachable
    return _format_extractive_fallback(docs, business_name)
