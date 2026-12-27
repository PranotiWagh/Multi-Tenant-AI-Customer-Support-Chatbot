import sqlite3
from pathlib import Path
from typing import Optional

DB_PATH = Path(__file__).resolve().parent.parent / "saas_chatbot.db"


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    conn = get_connection()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS businesses (
                id TEXT PRIMARY KEY,
                business_name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                widget_title TEXT NOT NULL DEFAULT 'Customer Support',
                welcome_message TEXT NOT NULL DEFAULT 'Hi! How can I help you today?',
                theme_color TEXT NOT NULL DEFAULT '#2563eb',
                logo_url TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                business_id TEXT NOT NULL,
                filename TEXT NOT NULL,
                file_path TEXT NOT NULL,
                chunk_count INTEGER NOT NULL DEFAULT 0,
                uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
            );
            """
        )
        # Ensure logo_url column exists if upgrading from an older DB
        cols = [r["name"] for r in conn.execute("PRAGMA table_info(businesses)").fetchall()]
        if "logo_url" not in cols:
            conn.execute("ALTER TABLE businesses ADD COLUMN logo_url TEXT NOT NULL DEFAULT ''")
        conn.commit()
    finally:
        conn.close()


def create_business(
    business_id: str, business_name: str, email: str, password_hash: str
) -> dict:
    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO businesses (id, business_name, email, password_hash, widget_title)
            VALUES (?, ?, ?, ?, ?)
            """,
            (business_id, business_name, email.lower(), password_hash, f"{business_name} Support"),
        )
        conn.commit()
        return get_business_by_id(business_id)
    finally:
        conn.close()


def get_business_by_email(email: str) -> Optional[dict]:
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM businesses WHERE email = ?", (email.lower(),)
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def get_business_by_id(business_id: str) -> Optional[dict]:
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM businesses WHERE id = ?", (business_id,)
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def update_widget_settings(
    business_id: str,
    widget_title: str,
    welcome_message: str,
    theme_color: str,
    logo_url: Optional[str] = None,
) -> Optional[dict]:
    conn = get_connection()
    try:
        if logo_url is not None:
            conn.execute(
                """
                UPDATE businesses
                SET widget_title = ?, welcome_message = ?, theme_color = ?, logo_url = ?
                WHERE id = ?
                """,
                (widget_title, welcome_message, theme_color, logo_url, business_id),
            )
        else:
            conn.execute(
                """
                UPDATE businesses
                SET widget_title = ?, welcome_message = ?, theme_color = ?
                WHERE id = ?
                """,
                (widget_title, welcome_message, theme_color, business_id),
            )
        conn.commit()
        return get_business_by_id(business_id)
    finally:
        conn.close()


def update_logo_url(business_id: str, logo_url: str) -> Optional[dict]:
    conn = get_connection()
    try:
        conn.execute(
            "UPDATE businesses SET logo_url = ? WHERE id = ?",
            (logo_url, business_id),
        )
        conn.commit()
        return get_business_by_id(business_id)
    finally:
        conn.close()


def add_document(
    doc_id: str, business_id: str, filename: str, file_path: str, chunk_count: int
) -> dict:
    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO documents (id, business_id, filename, file_path, chunk_count)
            VALUES (?, ?, ?, ?, ?)
            """,
            (doc_id, business_id, filename, file_path, chunk_count),
        )
        conn.commit()
        return get_document(doc_id, business_id)
    finally:
        conn.close()


def get_documents_by_business(business_id: str) -> list[dict]:
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, business_id, filename, chunk_count, uploaded_at FROM documents WHERE business_id = ? ORDER BY uploaded_at DESC",
            (business_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def get_document(doc_id: str, business_id: str) -> Optional[dict]:
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM documents WHERE id = ? AND business_id = ?",
            (doc_id, business_id),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def delete_document(doc_id: str, business_id: str) -> bool:
    conn = get_connection()
    try:
        cur = conn.execute(
            "DELETE FROM documents WHERE id = ? AND business_id = ?",
            (doc_id, business_id),
        )
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()
