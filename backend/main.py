import os
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend import database as db
from backend import rag_engine as rag

load_dotenv()

SECRET_KEY = os.getenv("SECRET_KEY", "local-dev-secret-key")
ALGORITHM = "HS256"
TOKEN_EXPIRE_HOURS = 24

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
UPLOADS_DIR = BASE_DIR / "uploads"
LOGOS_DIR = UPLOADS_DIR / "logos"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
LOGOS_DIR.mkdir(parents=True, exist_ok=True)

db.init_db()

app = FastAPI(title="Zero-API-Key Multi-Tenant AI Customer Support SaaS")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

security = HTTPBearer()


class RegisterRequest(BaseModel):
    business_name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=6)


class LoginRequest(BaseModel):
    email: str
    password: str


class WidgetSettingsRequest(BaseModel):
    widget_title: str = Field(..., min_length=1, max_length=80)
    welcome_message: str = Field(..., min_length=1, max_length=300)
    theme_color: str = Field(..., pattern=r"^#[0-9a-fA-F]{6}$")


class ChatRequest(BaseModel):
    business_id: str
    message: str = Field(..., min_length=1, max_length=2000)
    session_id: str = ""
    business_name: str = "Demo Business"


def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def _verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def _create_token(business_id: str) -> str:
    payload = {
        "sub": business_id,
        "exp": datetime.now(timezone.utc) + timedelta(hours=TOKEN_EXPIRE_HOURS),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def _public_business(b: dict) -> dict:
    return {
        "id": b["id"],
        "business_name": b["business_name"],
        "email": b["email"],
        "widget_title": b["widget_title"],
        "welcome_message": b["welcome_message"],
        "theme_color": b["theme_color"],
        "logo_url": b.get("logo_url", ""),
    }


def get_current_business(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> dict:
    token = credentials.credentials
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        business_id = payload.get("sub")
        if not business_id:
            raise HTTPException(status_code=401, detail="Invalid token")
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    business = db.get_business_by_id(business_id)
    if not business:
        raise HTTPException(status_code=401, detail="Business not found")
    return business


@app.post("/api/auth/register")
def register(req: RegisterRequest):
    if db.get_business_by_email(req.email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email already exists.",
        )
    business_id = str(uuid.uuid4())
    pw_hash = _hash_password(req.password)
    business = db.create_business(business_id, req.business_name, req.email, pw_hash)
    token = _create_token(business_id)
    return {"token": token, "business": _public_business(business)}


@app.post("/api/auth/login")
def login(req: LoginRequest):
    business = db.get_business_by_email(req.email)
    if not business or not _verify_password(req.password, business["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    token = _create_token(business["id"])
    return {"token": token, "business": _public_business(business)}


@app.get("/api/auth/me")
def me(business: dict = Depends(get_current_business)):
    return {"business": _public_business(business)}


@app.get("/api/documents")
def list_documents(business: dict = Depends(get_current_business)):
    docs = db.get_documents_by_business(business["id"])
    return {"documents": docs}


@app.post("/api/documents/upload")
async def upload_documents(
    files: List[UploadFile] = File(...),
    business: dict = Depends(get_current_business),
):
    business_id = business["id"]
    biz_upload_dir = UPLOADS_DIR / business_id
    biz_upload_dir.mkdir(parents=True, exist_ok=True)

    uploaded = []
    for file in files:
        if not file.filename or not file.filename.lower().endswith(".pdf"):
            raise HTTPException(
                status_code=400,
                detail=f"Only PDF files are supported. Invalid file: {file.filename}",
            )

        doc_id = str(uuid.uuid4())
        safe_name = Path(file.filename).name
        dest_path = biz_upload_dir / f"{doc_id}_{safe_name}"

        content = await file.read()
        dest_path.write_bytes(content)

        try:
            chunk_count = rag.index_pdf(business_id, doc_id, safe_name, str(dest_path))
        except Exception as exc:
            dest_path.unlink(missing_ok=True)
            raise HTTPException(status_code=500, detail=f"Failed to index PDF: {exc}")

        doc_record = db.add_document(
            doc_id, business_id, safe_name, str(dest_path), chunk_count
        )
        uploaded.append(doc_record)

    return {"uploaded": uploaded}


@app.post("/api/demo/upload")
async def upload_demo_pdf(file: UploadFile = File(...)):
    """Public demo PDF upload for the landing page Quick Try preview."""
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")

    demo_dir = UPLOADS_DIR / "demo"
    demo_dir.mkdir(parents=True, exist_ok=True)
    doc_id = str(uuid.uuid4())
    safe_name = Path(file.filename).name
    dest_path = demo_dir / f"{doc_id}_{safe_name}"
    dest_path.write_bytes(await file.read())

    try:
        chunk_count = rag.index_pdf("demo", doc_id, safe_name, str(dest_path))
    except Exception as exc:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Failed to index demo PDF: {exc}")

    return {"filename": safe_name, "chunk_count": chunk_count}


@app.delete("/api/documents/{doc_id}")
def remove_document(doc_id: str, business: dict = Depends(get_current_business)):
    business_id = business["id"]
    doc = db.get_document(doc_id, business_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    rag.delete_document_vectors(business_id, doc_id)
    Path(doc["file_path"]).unlink(missing_ok=True)
    db.delete_document(doc_id, business_id)
    return {"deleted": True, "id": doc_id}


@app.post("/api/logo/upload")
async def upload_logo(
    file: UploadFile = File(...),
    business: dict = Depends(get_current_business),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="No file provided.")
    ext = Path(file.filename).suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp", ".svg"}:
        raise HTTPException(status_code=400, detail="Unsupported image format.")

    filename = f"{business['id']}_{uuid.uuid4().hex[:8]}{ext}"
    dest = LOGOS_DIR / filename
    dest.write_bytes(await file.read())

    logo_url = f"/uploads/logos/{filename}"
    updated = db.update_logo_url(business["id"], logo_url)
    return {"logo_url": logo_url, "business": _public_business(updated)}


@app.put("/api/widget-settings")
def save_widget_settings(
    req: WidgetSettingsRequest, business: dict = Depends(get_current_business)
):
    updated = db.update_widget_settings(
        business["id"], req.widget_title, req.welcome_message, req.theme_color
    )
    return {"business": _public_business(updated)}


@app.get("/api/widget-config/{business_id}")
def get_widget_config(business_id: str):
    business = db.get_business_by_id(business_id)
    if not business:
        raise HTTPException(status_code=404, detail="Business not found")
    return {
        "business_id": business["id"],
        "business_name": business["business_name"],
        "widget_title": business["widget_title"],
        "welcome_message": business["welcome_message"],
        "theme_color": business["theme_color"],
        "logo_url": business.get("logo_url", ""),
    }


@app.post("/api/chat")
def public_chat(req: ChatRequest):
    if req.business_id == "demo":
        reply = rag.query_and_answer("demo", req.business_name, req.message)
        return {"reply": reply, "session_id": req.session_id}

    business = db.get_business_by_id(req.business_id)
    if not business:
        raise HTTPException(status_code=404, detail="Business not found")

    try:
        reply = rag.query_and_answer(
            req.business_id, business["business_name"], req.message
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Chat error: {exc}")

    return {"reply": reply, "session_id": req.session_id}


@app.get("/widget.js")
def serve_widget():
    return FileResponse(
        FRONTEND_DIR / "widget.js", media_type="application/javascript"
    )


@app.get("/")
def serve_index():
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/dashboard")
def serve_dashboard():
    return FileResponse(FRONTEND_DIR / "dashboard.html")


app.mount("/uploads/logos", StaticFiles(directory=str(LOGOS_DIR)), name="logos")
app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")
