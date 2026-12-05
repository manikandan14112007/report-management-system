import base64
import hashlib
import os
import re
import secrets
import sqlite3
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import List, Optional

import uvicorn
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
UPLOAD_DIR = BASE_DIR / "uploads"
DB_PATH = BASE_DIR / "complaints.db"

STATIC_DIR.mkdir(exist_ok=True)
UPLOAD_DIR.mkdir(exist_ok=True)

PLATFORMS = {
    "amazon": {
        "id": "amazon",
        "name": "Amazon",
        "tagline": "Amazon India Marketplace",
        "badge_code": "AMZ",
        "accent": "#B45309",
        "bg": "#FFFBEB",
        "border": "#FDE68A",
        "manager_dept": "Amazon Customer Grievance Cell",
    },
    "flipkart": {
        "id": "flipkart",
        "name": "Flipkart",
        "tagline": "Flipkart Wholesale & Retail",
        "badge_code": "FLK",
        "accent": "#1D4ED8",
        "bg": "#EFF6FF",
        "border": "#BFDBFE",
        "manager_dept": "Flipkart Escalation Desk",
    },
    "meesho": {
        "id": "meesho",
        "name": "Meesho",
        "tagline": "Meesho Social Commerce",
        "badge_code": "MSH",
        "accent": "#BE185D",
        "bg": "#FDF2F8",
        "border": "#FBCFE8",
        "manager_dept": "Meesho Seller & Order Audit",
    },
    "ajio": {
        "id": "ajio",
        "name": "Ajio",
        "tagline": "Ajio Fashion & Lifestyle",
        "badge_code": "AJI",
        "accent": "#0F766E",
        "bg": "#F0FDFA",
        "border": "#99F6E4",
        "manager_dept": "Ajio Quality & Returns Team",
    },
    "myntra": {
        "id": "myntra",
        "name": "Myntra",
        "tagline": "Myntra Apparel & Beauty",
        "badge_code": "MYN",
        "accent": "#E11D48",
        "bg": "#FFF1F2",
        "border": "#FECDD3",
        "manager_dept": "Myntra Resolution Authority",
    },
}

PRESET_SUPPORT_MESSAGES = [
    {
        "id": "multi-app",
        "question": "How do I complain across multiple shopping apps at once?",
        "answer": (
            "On the Home page, select one, multiple, or all shopping platforms "
            "(Amazon, Flipkart, Meesho, Ajio, Myntra) and click 'Start Complaint'. "
            "You can enter the order, photo evidence, and bill invoice for every selected "
            "platform in one submission."
        ),
    },
    {
        "id": "quick-response",
        "question": "What is the difference between Normal and ₹149 Quick Response?",
        "answer": (
            "Normal Response is free and routes your complaint for review within 2 days (48 hours). "
            "Paying ₹149/- upgrades your submission to Priority Escalation, alerting the company "
            "manager for a quick response within 7 hours."
        ),
    },
    {
        "id": "company-id",
        "question": "How will I know when the company visits my complaint?",
        "answer": (
            "Whenever an authorized platform manager opens your complaint, their official "
            "Company Identification (Company Name, Manager Name, Official ID Badge, and Visit Timestamp) "
            "is automatically stamped on your complaint in your Customer Dashboard."
        ),
    },
    {
        "id": "edit-complaint",
        "question": "Can I edit or correct my complaint after submitting?",
        "answer": (
            "Yes! Open your Customer Dashboard and click 'Go Back / Edit' on any complaint to "
            "update order details, mobile number, description, photo evidence, or bill invoice."
        ),
    },
]

app = FastAPI(title="Online Shopping Wrong Product Complaint Platform")
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def hash_password(password: str) -> str:
    salt = "mani_complaint_platform_2026"
    return hashlib.sha256(f"{salt}:{password}".encode("utf-8")).hexdigest()


def now_str() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def validate_email(email: str) -> bool:
    return bool(re.match(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$", email.strip()))


def validate_mobile(mobile: str) -> bool:
    return bool(re.match(r"^[6-9]\d{9}$", mobile.strip()))


def save_base64_file(data_url: str, original_name: str, allowed_exts: set, prefix: str) -> tuple[str, str]:
    if not data_url or not original_name:
        raise ValueError("File is required.")

    ext = Path(original_name).suffix.lower()
    if ext not in allowed_exts:
        allowed_label = ", ".join(sorted(allowed_exts))
        raise ValueError(f"Unsupported file format '{ext}'. Allowed: {allowed_label}")

    if "," in data_url:
        _, b64_part = data_url.split(",", 1)
    else:
        b64_part = data_url

    try:
        raw_bytes = base64.b64decode(b64_part)
    except Exception as exc:
        raise ValueError("Uploaded file data is invalid or corrupted.") from exc

    if len(raw_bytes) == 0:
        raise ValueError("Uploaded file cannot be empty.")
    if len(raw_bytes) > 5 * 1024 * 1024:
        raise ValueError("File size must be 5 MB or less.")

    safe_name = f"{prefix}_{uuid.uuid4().hex[:10]}{ext}"
    file_path = UPLOAD_DIR / safe_name
    file_path.write_bytes(raw_bytes)
    return f"/uploads/{safe_name}", original_name


def create_placeholder_evidence_files() -> None:
    """Create tiny valid SVG placeholders for seeded demo complaints."""
    photo_path = UPLOAD_DIR / "demo_wrong_product.svg"
    if not photo_path.exists():
        photo_path.write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240" viewBox="0 0 420 240">'
            '<rect width="420" height="240" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="2"/>'
            '<rect x="30" y="35" width="160" height="150" rx="10" fill="#DBEAFE" stroke="#3B82F6"/>'
            '<text x="110" y="108" font-family="Arial" font-size="14" fill="#1E3A8A" text-anchor="middle">Ordered: Headphones</text>'
            '<rect x="230" y="35" width="160" height="150" rx="10" fill="#FEE2E2" stroke="#EF4444"/>'
            '<text x="310" y="108" font-family="Arial" font-size="14" fill="#991B1B" text-anchor="middle">Received: Wired Earphone</text>'
            '<text x="210" y="215" font-family="Arial" font-size="12" fill="#475569" text-anchor="middle">Sample Evidence Photo</text>'
            "</svg>",
            encoding="utf-8",
        )

    bill_path = UPLOAD_DIR / "demo_bill_invoice.svg"
    if not bill_path.exists():
        bill_path.write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240" viewBox="0 0 420 240">'
            '<rect width="420" height="240" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2"/>'
            '<text x="24" y="40" font-family="Arial" font-size="18" font-weight="bold" fill="#0F172A">TAX INVOICE #INV-88412</text>'
            '<line x1="24" y1="54" x2="396" y2="54" stroke="#E2E8F0"/>'
            '<text x="24" y="84" font-family="Arial" font-size="13" fill="#334155">Item: Wireless Bluetooth Headphones</text>'
            '<text x="24" y="110" font-family="Arial" font-size="13" fill="#334155">Amount Paid: Rs. 2,499.00</text>'
            '<text x="24" y="136" font-family="Arial" font-size="13" fill="#334155">Payment Status: Paid Online</text>'
            '<text x="24" y="190" font-family="Arial" font-size="12" fill="#64748B">Sample Verified Invoice</text>'
            "</svg>",
            encoding="utf-8",
        )


def init_db() -> None:
    create_placeholder_evidence_files()
    conn = get_db()
    cur = conn.cursor()

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            full_name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            mobile TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL,
            platform_code TEXT,
            manager_badge_id TEXT,
            notify_email INTEGER DEFAULT 1,
            notify_sms INTEGER DEFAULT 1,
            created_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS complaints (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ticket_code TEXT UNIQUE NOT NULL,
            batch_id TEXT NOT NULL,
            user_id INTEGER NOT NULL,
            platform TEXT NOT NULL,
            order_id TEXT NOT NULL,
            product_name TEXT NOT NULL,
            order_date TEXT NOT NULL,
            complaint_date TEXT NOT NULL,
            mobile_no TEXT NOT NULL,
            issue_type TEXT NOT NULL,
            app_response_status TEXT NOT NULL,
            description TEXT NOT NULL,
            photo_evidence_path TEXT NOT NULL,
            photo_evidence_name TEXT NOT NULL,
            bill_invoice_no TEXT NOT NULL,
            bill_invoice_path TEXT NOT NULL,
            bill_invoice_name TEXT NOT NULL,
            response_tier TEXT NOT NULL,
            amount_paid INTEGER NOT NULL,
            payment_status TEXT NOT NULL,
            payment_txn_id TEXT,
            sla_hours INTEGER NOT NULL,
            sla_deadline TEXT NOT NULL,
            status TEXT NOT NULL,
            company_visited INTEGER DEFAULT 0,
            visited_by_name TEXT,
            visited_by_badge_id TEXT,
            visited_by_platform TEXT,
            visited_at TEXT,
            company_reply TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            batch_id TEXT NOT NULL,
            ticket_codes TEXT NOT NULL,
            amount INTEGER NOT NULL,
            payment_method TEXT NOT NULL,
            payment_ref TEXT NOT NULL,
            txn_id TEXT UNIQUE NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS support_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            sender TEXT NOT NULL,
            message TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )

    # Seed demo accounts if empty
    existing = cur.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if existing == 0:
        ts = now_str()
        demo_users = [
            ("Manikandan K A", "mani@example.com", "9876543210", hash_password("Mani@123"), "customer", None, None, ts),
            ("Arjun Mehta", "amazon.mgr@company.com", "9000010001", hash_password("Manager@123"), "manager", "amazon", "AMZ-MGR-402", ts),
            ("Priya Nair", "flipkart.mgr@company.com", "9000010002", hash_password("Manager@123"), "manager", "flipkart", "FLK-MGR-218", ts),
            ("Karthik Rao", "meesho.mgr@company.com", "9000010003", hash_password("Manager@123"), "manager", "meesho", "MSH-MGR-115", ts),
            ("Sneha Iyer", "ajio.mgr@company.com", "9000010004", hash_password("Manager@123"), "manager", "ajio", "AJI-MGR-309", ts),
            ("Vikram Das", "myntra.mgr@company.com", "9000010005", hash_password("Manager@123"), "manager", "myntra", "MYN-MGR-507", ts),
        ]
        cur.executemany(
            """
            INSERT INTO users (full_name, email, mobile, password_hash, role, platform_code, manager_badge_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            demo_users,
        )

        customer_id = cur.execute("SELECT id FROM users WHERE email = 'mani@example.com'").fetchone()["id"]
        today = datetime.now().strftime("%Y-%m-%d")
        yesterday = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
        three_days_ago = (datetime.now() - timedelta(days=3)).strftime("%Y-%m-%d")
        quick_deadline = (datetime.now() + timedelta(hours=7)).strftime("%Y-%m-%d %H:%M:%S")
        normal_deadline = (datetime.now() + timedelta(days=2)).strftime("%Y-%m-%d %H:%M:%S")

        cur.execute(
            """
            INSERT INTO payments (user_id, batch_id, ticket_codes, amount, payment_method, payment_ref, txn_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (customer_id, "BATCH-DEMO-1", "CMP-2026-1001", 149, "UPI", "mani@okaxis", "TXN-QR-908149", ts),
        )

        cur.execute(
            """
            INSERT INTO complaints (
                ticket_code, batch_id, user_id, platform, order_id, product_name,
                order_date, complaint_date, mobile_no, issue_type, app_response_status,
                description, photo_evidence_path, photo_evidence_name,
                bill_invoice_no, bill_invoice_path, bill_invoice_name,
                response_tier, amount_paid, payment_status, payment_txn_id,
                sla_hours, sla_deadline, status,
                company_visited, visited_by_name, visited_by_badge_id, visited_by_platform, visited_at,
                company_reply, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "CMP-2026-1001",
                "BATCH-DEMO-1",
                customer_id,
                "flipkart",
                "OD-408-992145",
                "Wireless Bluetooth Headphones",
                three_days_ago,
                today,
                "9876543210",
                "Wrong Product Delivered",
                "Declined by App",
                "Ordered wireless over-ear headphones, received cheap wired earphones inside sealed box. App declined return twice.",
                "/uploads/demo_wrong_product.svg",
                "wrong_headphone_photo.svg",
                "INV-88412",
                "/uploads/demo_bill_invoice.svg",
                "flipkart_invoice.svg",
                "quick",
                149,
                "Paid",
                "TXN-QR-908149",
                7,
                quick_deadline,
                "Approved - Refund/Replacement",
                1,
                "Priya Nair",
                "FLK-MGR-218",
                "Flipkart Escalation Desk",
                ts,
                "Verified photo evidence and tax invoice. Reverse pickup & full refund approved within 7-hour SLA.",
                ts,
                ts,
            ),
        )

        cur.execute(
            """
            INSERT INTO complaints (
                ticket_code, batch_id, user_id, platform, order_id, product_name,
                order_date, complaint_date, mobile_no, issue_type, app_response_status,
                description, photo_evidence_path, photo_evidence_name,
                bill_invoice_no, bill_invoice_path, bill_invoice_name,
                response_tier, amount_paid, payment_status, payment_txn_id,
                sla_hours, sla_deadline, status,
                company_visited, visited_by_name, visited_by_badge_id, visited_by_platform, visited_at,
                company_reply, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "CMP-2026-1002",
                "BATCH-DEMO-2",
                customer_id,
                "amazon",
                "402-7781234-5561",
                "Smart Fitness Watch",
                three_days_ago,
                yesterday,
                "9876543210",
                "Defective / Damaged Product",
                "Ignored / No Reply",
                "Display screen does not power on even after 3 hours of charging. No reply from in-app support.",
                "/uploads/demo_wrong_product.svg",
                "watch_defect_photo.svg",
                "AMZ-INV-4421",
                "/uploads/demo_bill_invoice.svg",
                "amazon_invoice.svg",
                "normal",
                0,
                "Free",
                None,
                48,
                normal_deadline,
                "Submitted",
                0,
                None,
                None,
                None,
                None,
                None,
                ts,
                ts,
            ),
        )

    conn.commit()
    conn.close()


init_db()


def get_current_user(authorization: Optional[str]) -> sqlite3.Row:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Please login to continue.")
    token = authorization.replace("Bearer ", "", 1).strip()
    conn = get_db()
    row = conn.execute(
        """
        SELECT u.*
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token = ?
        """,
        (token,),
    ).fetchone()
    conn.close()
    if not row:
        raise HTTPException(status_code=401, detail="Session expired. Please login again.")
    return row


def serialize_user(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "full_name": row["full_name"],
        "email": row["email"],
        "mobile": row["mobile"],
        "role": row["role"],
        "platform_code": row["platform_code"],
        "manager_badge_id": row["manager_badge_id"],
        "notify_email": bool(row["notify_email"]),
        "notify_sms": bool(row["notify_sms"]),
        "created_at": row["created_at"],
    }


def serialize_complaint(row: sqlite3.Row) -> dict:
    plat = PLATFORMS.get(row["platform"], {"name": row["platform"].title(), "badge_code": "APP"})
    return {
        "id": row["id"],
        "ticket_code": row["ticket_code"],
        "batch_id": row["batch_id"],
        "user_id": row["user_id"],
        "platform": row["platform"],
        "platform_name": plat["name"],
        "order_id": row["order_id"],
        "product_name": row["product_name"],
        "order_date": row["order_date"],
        "complaint_date": row["complaint_date"],
        "mobile_no": row["mobile_no"],
        "issue_type": row["issue_type"],
        "app_response_status": row["app_response_status"],
        "description": row["description"],
        "photo_evidence_path": row["photo_evidence_path"],
        "photo_evidence_name": row["photo_evidence_name"],
        "bill_invoice_no": row["bill_invoice_no"],
        "bill_invoice_path": row["bill_invoice_path"],
        "bill_invoice_name": row["bill_invoice_name"],
        "response_tier": row["response_tier"],
        "amount_paid": row["amount_paid"],
        "payment_status": row["payment_status"],
        "payment_txn_id": row["payment_txn_id"],
        "sla_hours": row["sla_hours"],
        "sla_deadline": row["sla_deadline"],
        "status": row["status"],
        "company_visited": bool(row["company_visited"]),
        "visited_by_name": row["visited_by_name"],
        "visited_by_badge_id": row["visited_by_badge_id"],
        "visited_by_platform": row["visited_by_platform"],
        "visited_at": row["visited_at"],
        "company_reply": row["company_reply"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


class RegisterPayload(BaseModel):
    full_name: str = ""
    email: str = ""
    mobile: str = ""
    password: str = ""
    confirm_password: str = ""
    role: str = "customer"
    platform_code: Optional[str] = None


class LoginPayload(BaseModel):
    email: str = ""
    password: str = ""


class ProfileUpdatePayload(BaseModel):
    full_name: str = ""
    email: str = ""
    mobile: str = ""
    notify_email: bool = True
    notify_sms: bool = True


class PasswordUpdatePayload(BaseModel):
    current_password: str = ""
    new_password: str = ""
    confirm_new_password: str = ""


class PlatformComplaintItem(BaseModel):
    platform: str = ""
    order_id: str = ""
    product_name: str = ""
    order_date: str = ""
    issue_type: str = ""
    app_response_status: str = ""
    description: str = ""
    bill_invoice_no: str = ""
    photo_data_url: str = ""
    photo_file_name: str = ""
    bill_data_url: str = ""
    bill_file_name: str = ""


class ComplaintBatchCreatePayload(BaseModel):
    complaint_date: str = ""
    mobile_no: str = ""
    response_tier: str = "normal"
    payment_method: str = ""
    payment_ref: str = ""
    items: List[PlatformComplaintItem] = []


class ComplaintUpdatePayload(BaseModel):
    order_id: str = ""
    product_name: str = ""
    order_date: str = ""
    complaint_date: str = ""
    mobile_no: str = ""
    issue_type: str = ""
    app_response_status: str = ""
    description: str = ""
    bill_invoice_no: str = ""
    photo_data_url: Optional[str] = None
    photo_file_name: Optional[str] = None
    bill_data_url: Optional[str] = None
    bill_file_name: Optional[str] = None


class ManagerActionPayload(BaseModel):
    status: str = ""
    company_reply: str = ""


class SupportMessagePayload(BaseModel):
    message: str = ""


def validation_error(errors: dict):
    return JSONResponse(
        status_code=422,
        content={"message": "Please fix the highlighted validation errors.", "errors": errors},
    )


@app.get("/")
def serve_index():
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/api/platforms")
def get_platforms():
    conn = get_db()
    stats = {}
    for code, info in PLATFORMS.items():
        total = conn.execute("SELECT COUNT(*) FROM complaints WHERE platform = ?", (code,)).fetchone()[0]
        visited = conn.execute(
            "SELECT COUNT(*) FROM complaints WHERE platform = ? AND company_visited = 1", (code,)
        ).fetchone()[0]
        resolved = conn.execute(
            "SELECT COUNT(*) FROM complaints WHERE platform = ? AND status IN ('Approved - Refund/Replacement', 'Resolved')",
            (code,),
        ).fetchone()[0]
        stats[code] = {**info, "total_complaints": total, "visited_count": visited, "resolved_count": resolved}
    conn.close()
    return {"platforms": list(stats.values())}


@app.post("/api/auth/register")
def register(payload: RegisterPayload):
    errors = {}
    if len(payload.full_name.strip()) < 3:
        errors["full_name"] = "Full name must be at least 3 characters."
    if not validate_email(payload.email):
        errors["email"] = "Enter a valid email address (e.g. name@example.com)."
    if not validate_mobile(payload.mobile):
        errors["mobile"] = "Enter a valid 10-digit Indian mobile number starting with 6-9."
    if len(payload.password) < 6:
        errors["password"] = "Password must be at least 6 characters long."
    if payload.password != payload.confirm_password:
        errors["confirm_password"] = "Passwords do not match."
    if payload.role not in ("customer", "manager"):
        errors["role"] = "Please select Customer or Company Manager."
    if payload.role == "manager" and payload.platform_code not in PLATFORMS:
        errors["platform_code"] = "Select which shopping platform this manager belongs to."

    if errors:
        return validation_error(errors)

    conn = get_db()
    existing = conn.execute("SELECT id FROM users WHERE lower(email) = lower(?)", (payload.email.strip(),)).fetchone()
    if existing:
        conn.close()
        return validation_error({"email": "This email is already registered. Please login instead."})

    ts = now_str()
    badge_id = None
    plat_code = None
    if payload.role == "manager":
        plat_code = payload.platform_code
        code = PLATFORMS[plat_code]["badge_code"]
        badge_id = f"{code}-MGR-{secrets.randbelow(899) + 100}"

    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO users (full_name, email, mobile, password_hash, role, platform_code, manager_badge_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            payload.full_name.strip(),
            payload.email.strip().lower(),
            payload.mobile.strip(),
            hash_password(payload.password),
            payload.role,
            plat_code,
            badge_id,
            ts,
        ),
    )
    user_id = cur.lastrowid
    token = secrets.token_urlsafe(32)
    cur.execute("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)", (token, user_id, ts))
    conn.commit()
    user_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    conn.close()

    return {"token": token, "user": serialize_user(user_row)}


@app.post("/api/auth/login")
def login(payload: LoginPayload):
    errors = {}
    if not validate_email(payload.email):
        errors["email"] = "Enter a valid registered email address."
    if not payload.password.strip():
        errors["password"] = "Password is required."
    if errors:
        return validation_error(errors)

    conn = get_db()
    user = conn.execute(
        "SELECT * FROM users WHERE lower(email) = lower(?)", (payload.email.strip(),)
    ).fetchone()

    if not user or user["password_hash"] != hash_password(payload.password):
        conn.close()
        return validation_error({"password": "Invalid email or password. Please check and try again."})

    token = secrets.token_urlsafe(32)
    conn.execute("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)", (token, user["id"], now_str()))
    conn.commit()
    conn.close()
    return {"token": token, "user": serialize_user(user)}


@app.post("/api/auth/logout")
def logout(authorization: Optional[str] = Header(default=None)):
    if authorization and authorization.startswith("Bearer "):
        token = authorization.replace("Bearer ", "", 1).strip()
        conn = get_db()
        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
        conn.commit()
        conn.close()
    return {"ok": True}


@app.get("/api/me")
def get_me(authorization: Optional[str] = Header(default=None)):
    user = get_current_user(authorization)
    conn = get_db()
    if user["role"] == "customer":
        total = conn.execute("SELECT COUNT(*) FROM complaints WHERE user_id = ?", (user["id"],)).fetchone()[0]
        visited = conn.execute(
            "SELECT COUNT(*) FROM complaints WHERE user_id = ? AND company_visited = 1", (user["id"],)
        ).fetchone()[0]
        payments = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM payments WHERE user_id = ? ORDER BY id DESC", (user["id"],)
            ).fetchall()
        ]
    else:
        total = conn.execute(
            "SELECT COUNT(*) FROM complaints WHERE platform = ?", (user["platform_code"],)
        ).fetchone()[0]
        visited = conn.execute(
            "SELECT COUNT(*) FROM complaints WHERE platform = ? AND company_visited = 1",
            (user["platform_code"],),
        ).fetchone()[0]
        payments = []
    conn.close()
    return {
        "user": serialize_user(user),
        "summary": {"total_complaints": total, "company_visited": visited},
        "payments": payments,
    }


@app.put("/api/me")
def update_me(payload: ProfileUpdatePayload, authorization: Optional[str] = Header(default=None)):
    user = get_current_user(authorization)
    errors = {}
    if len(payload.full_name.strip()) < 3:
        errors["full_name"] = "Full name must be at least 3 characters."
    if not validate_email(payload.email):
        errors["email"] = "Enter a valid email address."
    if not validate_mobile(payload.mobile):
        errors["mobile"] = "Enter a valid 10-digit mobile number."
    if errors:
        return validation_error(errors)

    conn = get_db()
    dup = conn.execute(
        "SELECT id FROM users WHERE lower(email) = lower(?) AND id != ?",
        (payload.email.strip(), user["id"]),
    ).fetchone()
    if dup:
        conn.close()
        return validation_error({"email": "Another account already uses this email."})

    conn.execute(
        """
        UPDATE users
        SET full_name = ?, email = ?, mobile = ?, notify_email = ?, notify_sms = ?
        WHERE id = ?
        """,
        (
            payload.full_name.strip(),
            payload.email.strip().lower(),
            payload.mobile.strip(),
            1 if payload.notify_email else 0,
            1 if payload.notify_sms else 0,
            user["id"],
        ),
    )
    conn.commit()
    updated = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
    conn.close()
    return {"user": serialize_user(updated)}


@app.put("/api/me/password")
def update_password(payload: PasswordUpdatePayload, authorization: Optional[str] = Header(default=None)):
    user = get_current_user(authorization)
    errors = {}
    if user["password_hash"] != hash_password(payload.current_password):
        errors["current_password"] = "Current password is incorrect."
    if len(payload.new_password) < 6:
        errors["new_password"] = "New password must be at least 6 characters."
    if payload.new_password != payload.confirm_new_password:
        errors["confirm_new_password"] = "New passwords do not match."
    if errors:
        return validation_error(errors)

    conn = get_db()
    conn.execute(
        "UPDATE users SET password_hash = ? WHERE id = ?",
        (hash_password(payload.new_password), user["id"]),
    )
    conn.commit()
    conn.close()
    return {"message": "Password updated successfully."}


@app.post("/api/complaints/batch")
def create_complaint_batch(payload: ComplaintBatchCreatePayload, authorization: Optional[str] = Header(default=None)):
    user = get_current_user(authorization)
    if user["role"] != "customer":
        raise HTTPException(status_code=403, detail="Only customers can file complaints.")

    errors = {}
    if not payload.complaint_date.strip():
        errors["complaint_date"] = "Complaint date is required."
    else:
        try:
            comp_dt = datetime.strptime(payload.complaint_date.strip(), "%Y-%m-%d").date()
            if comp_dt > datetime.now().date():
                errors["complaint_date"] = "Complaint date cannot be in the future."
        except ValueError:
            errors["complaint_date"] = "Invalid complaint date format."

    if not validate_mobile(payload.mobile_no):
        errors["mobile_no"] = "Valid 10-digit mobile number is required."

    if payload.response_tier not in ("normal", "quick"):
        errors["response_tier"] = "Select Normal (2 Days) or Quick Response (₹149 / 7 Hrs)."

    if payload.response_tier == "quick":
        if payload.payment_method not in ("UPI", "Card", "NetBanking"):
            errors["payment_method"] = "Select a payment method for the ₹149 Quick Response."
        if len(payload.payment_ref.strip()) < 4:
            errors["payment_ref"] = "Enter your UPI ID / Card last 4 digits / Bank reference."

    if not payload.items:
        errors["items"] = "Select at least one online shopping platform."

    seen_platforms = set()
    for idx, item in enumerate(payload.items):
        prefix = f"item_{idx}"
        if item.platform not in PLATFORMS:
            errors[f"{prefix}_platform"] = "Invalid shopping platform."
        elif item.platform in seen_platforms:
            errors[f"{prefix}_platform"] = "Duplicate platform in submission."
        seen_platforms.add(item.platform)

        if len(item.order_id.strip()) < 4:
            errors[f"{prefix}_order_id"] = "Order ID is required (minimum 4 characters)."
        if len(item.product_name.strip()) < 2:
            errors[f"{prefix}_product_name"] = "Product name is required."
        if not item.order_date.strip():
            errors[f"{prefix}_order_date"] = "Order/Delivery date is required."
        else:
            try:
                ord_dt = datetime.strptime(item.order_date.strip(), "%Y-%m-%d").date()
                if ord_dt > datetime.now().date():
                    errors[f"{prefix}_order_date"] = "Order date cannot be in the future."
            except ValueError:
                errors[f"{prefix}_order_date"] = "Invalid order date."

        if not item.issue_type.strip():
            errors[f"{prefix}_issue_type"] = "Select what issue happened with the product."
        if not item.app_response_status.strip():
            errors[f"{prefix}_app_response_status"] = "Select how the shopping app responded."
        if len(item.description.strip()) < 15:
            errors[f"{prefix}_description"] = "Describe the wrong/defective product (at least 15 characters)."
        if len(item.bill_invoice_no.strip()) < 3:
            errors[f"{prefix}_bill_invoice_no"] = "Bill / Invoice number is required."
        if not item.photo_data_url or not item.photo_file_name:
            errors[f"{prefix}_photo"] = "Photo evidence of wrong/defective product is required."
        if not item.bill_data_url or not item.bill_file_name:
            errors[f"{prefix}_bill"] = "Bill invoice file upload is required."

    if errors:
        return validation_error(errors)

    saved_items = []
    for idx, item in enumerate(payload.items):
        prefix = f"item_{idx}"
        try:
            photo_path, photo_name = save_base64_file(
                item.photo_data_url,
                item.photo_file_name,
                {".jpg", ".jpeg", ".png", ".webp", ".svg"},
                f"photo_{item.platform}",
            )
        except ValueError as exc:
            return validation_error({f"{prefix}_photo": str(exc)})

        try:
            bill_path, bill_name = save_base64_file(
                item.bill_data_url,
                item.bill_file_name,
                {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".svg"},
                f"bill_{item.platform}",
            )
        except ValueError as exc:
            return validation_error({f"{prefix}_bill": str(exc)})

        saved_items.append((item, photo_path, photo_name, bill_path, bill_name))

    ts = now_str()
    batch_id = f"BATCH-{datetime.now().strftime('%y%m%d')}-{secrets.token_hex(3).upper()}"
    is_quick = payload.response_tier == "quick"
    sla_hours = 7 if is_quick else 48
    sla_deadline = (datetime.now() + timedelta(hours=sla_hours)).strftime("%Y-%m-%d %H:%M:%S")
    amount_paid = 149 if is_quick else 0
    payment_status = "Paid" if is_quick else "Free"
    payment_txn_id = f"TXN-QR-{secrets.randbelow(899999) + 100000}" if is_quick else None

    conn = get_db()
    cur = conn.cursor()
    created_tickets = []

    for item, photo_path, photo_name, bill_path, bill_name in saved_items:
        code = PLATFORMS[item.platform]["badge_code"]
        ticket_code = f"CMP-{datetime.now().strftime('%Y')}-{code}-{secrets.randbelow(8999) + 1000}"
        cur.execute(
            """
            INSERT INTO complaints (
                ticket_code, batch_id, user_id, platform, order_id, product_name,
                order_date, complaint_date, mobile_no, issue_type, app_response_status,
                description, photo_evidence_path, photo_evidence_name,
                bill_invoice_no, bill_invoice_path, bill_invoice_name,
                response_tier, amount_paid, payment_status, payment_txn_id,
                sla_hours, sla_deadline, status,
                company_visited, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (
                ticket_code,
                batch_id,
                user["id"],
                item.platform,
                item.order_id.strip(),
                item.product_name.strip(),
                item.order_date.strip(),
                payload.complaint_date.strip(),
                payload.mobile_no.strip(),
                item.issue_type.strip(),
                item.app_response_status.strip(),
                item.description.strip(),
                photo_path,
                photo_name,
                item.bill_invoice_no.strip(),
                bill_path,
                bill_name,
                payload.response_tier,
                amount_paid,
                payment_status,
                payment_txn_id,
                sla_hours,
                sla_deadline,
                "Submitted",
                ts,
                ts,
            ),
        )
        created_tickets.append(ticket_code)

    if is_quick:
        cur.execute(
            """
            INSERT INTO payments (user_id, batch_id, ticket_codes, amount, payment_method, payment_ref, txn_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user["id"],
                batch_id,
                ", ".join(created_tickets),
                149,
                payload.payment_method,
                payload.payment_ref.strip(),
                payment_txn_id,
                ts,
            ),
        )

    conn.commit()
    rows = conn.execute(
        "SELECT * FROM complaints WHERE batch_id = ? ORDER BY id ASC", (batch_id,)
    ).fetchall()
    conn.close()

    return {
        "batch_id": batch_id,
        "ticket_codes": created_tickets,
        "response_tier": payload.response_tier,
        "sla_hours": sla_hours,
        "sla_deadline": sla_deadline,
        "amount_paid": amount_paid,
        "payment_txn_id": payment_txn_id,
        "complaints": [serialize_complaint(r) for r in rows],
    }


@app.get("/api/complaints")
def list_complaints(authorization: Optional[str] = Header(default=None)):
    user = get_current_user(authorization)
    conn = get_db()
    if user["role"] == "customer":
        rows = conn.execute(
            "SELECT * FROM complaints WHERE user_id = ? ORDER BY id DESC", (user["id"],)
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT c.*, u.full_name AS customer_name, u.email AS customer_email
            FROM complaints c
            JOIN users u ON u.id = c.user_id
            WHERE c.platform = ?
            ORDER BY CASE WHEN c.response_tier = 'quick' THEN 0 ELSE 1 END, c.id DESC
            """,
            (user["platform_code"],),
        ).fetchall()
    conn.close()

    result = []
    for r in rows:
        item = serialize_complaint(r)
        if "customer_name" in r.keys():
            item["customer_name"] = r["customer_name"]
            item["customer_email"] = r["customer_email"]
        result.append(item)
    return {"complaints": result}


@app.put("/api/complaints/{complaint_id}")
def update_complaint(
    complaint_id: int,
    payload: ComplaintUpdatePayload,
    authorization: Optional[str] = Header(default=None),
):
    user = get_current_user(authorization)
    conn = get_db()
    row = conn.execute("SELECT * FROM complaints WHERE id = ?", (complaint_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Complaint not found.")
    if row["user_id"] != user["id"]:
        conn.close()
        raise HTTPException(status_code=403, detail="You can only edit your own complaints.")

    errors = {}
    if len(payload.order_id.strip()) < 4:
        errors["order_id"] = "Order ID is required (minimum 4 characters)."
    if len(payload.product_name.strip()) < 2:
        errors["product_name"] = "Product name is required."
    if not payload.order_date.strip():
        errors["order_date"] = "Order date is required."
    if not payload.complaint_date.strip():
        errors["complaint_date"] = "Complaint date is required."
    if not validate_mobile(payload.mobile_no):
        errors["mobile_no"] = "Valid 10-digit mobile number is required."
    if not payload.issue_type.strip():
        errors["issue_type"] = "Issue type is required."
    if not payload.app_response_status.strip():
        errors["app_response_status"] = "Shopping app response status is required."
    if len(payload.description.strip()) < 15:
        errors["description"] = "Description must be at least 15 characters."
    if len(payload.bill_invoice_no.strip()) < 3:
        errors["bill_invoice_no"] = "Bill / Invoice number is required."

    if errors:
        conn.close()
        return validation_error(errors)

    photo_path = row["photo_evidence_path"]
    photo_name = row["photo_evidence_name"]
    bill_path = row["bill_invoice_path"]
    bill_name = row["bill_invoice_name"]

    if payload.photo_data_url and payload.photo_file_name:
        try:
            photo_path, photo_name = save_base64_file(
                payload.photo_data_url,
                payload.photo_file_name,
                {".jpg", ".jpeg", ".png", ".webp", ".svg"},
                f"photo_{row['platform']}",
            )
        except ValueError as exc:
            conn.close()
            return validation_error({"photo": str(exc)})

    if payload.bill_data_url and payload.bill_file_name:
        try:
            bill_path, bill_name = save_base64_file(
                payload.bill_data_url,
                payload.bill_file_name,
                {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".svg"},
                f"bill_{row['platform']}",
            )
        except ValueError as exc:
            conn.close()
            return validation_error({"bill": str(exc)})

    conn.execute(
        """
        UPDATE complaints
        SET order_id = ?, product_name = ?, order_date = ?, complaint_date = ?,
            mobile_no = ?, issue_type = ?, app_response_status = ?, description = ?,
            bill_invoice_no = ?, photo_evidence_path = ?, photo_evidence_name = ?,
            bill_invoice_path = ?, bill_invoice_name = ?, updated_at = ?
        WHERE id = ?
        """,
        (
            payload.order_id.strip(),
            payload.product_name.strip(),
            payload.order_date.strip(),
            payload.complaint_date.strip(),
            payload.mobile_no.strip(),
            payload.issue_type.strip(),
            payload.app_response_status.strip(),
            payload.description.strip(),
            payload.bill_invoice_no.strip(),
            photo_path,
            photo_name,
            bill_path,
            bill_name,
            now_str(),
            complaint_id,
        ),
    )
    conn.commit()
    updated = conn.execute("SELECT * FROM complaints WHERE id = ?", (complaint_id,)).fetchone()
    conn.close()
    return {"complaint": serialize_complaint(updated)}


@app.post("/api/manager/complaints/{complaint_id}/visit")
def manager_visit_complaint(complaint_id: int, authorization: Optional[str] = Header(default=None)):
    user = get_current_user(authorization)
    if user["role"] != "manager":
        raise HTTPException(status_code=403, detail="Only platform company managers can record a company visit.")

    conn = get_db()
    row = conn.execute("SELECT * FROM complaints WHERE id = ?", (complaint_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Complaint not found.")
    if row["platform"] != user["platform_code"]:
        conn.close()
        raise HTTPException(status_code=403, detail="You can only inspect complaints for your assigned platform.")

    ts = now_str()
    dept = PLATFORMS[user["platform_code"]]["manager_dept"]
    new_status = row["status"] if row["status"] not in ("Submitted",) else "Company Visited"

    conn.execute(
        """
        UPDATE complaints
        SET company_visited = 1,
            visited_by_name = ?,
            visited_by_badge_id = ?,
            visited_by_platform = ?,
            visited_at = COALESCE(visited_at, ?),
            status = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (user["full_name"], user["manager_badge_id"], dept, ts, new_status, ts, complaint_id),
    )
    conn.commit()
    updated = conn.execute("SELECT * FROM complaints WHERE id = ?", (complaint_id,)).fetchone()
    conn.close()
    return {"complaint": serialize_complaint(updated)}


@app.post("/api/manager/complaints/{complaint_id}/respond")
def manager_respond_complaint(
    complaint_id: int,
    payload: ManagerActionPayload,
    authorization: Optional[str] = Header(default=None),
):
    user = get_current_user(authorization)
    if user["role"] != "manager":
        raise HTTPException(status_code=403, detail="Only platform company managers can respond.")

    valid_statuses = {
        "Under Review",
        "Approved - Refund/Replacement",
        "Resolved",
        "Rejected",
    }
    errors = {}
    if payload.status not in valid_statuses:
        errors["status"] = "Select a valid resolution status."
    if len(payload.company_reply.strip()) < 5:
        errors["company_reply"] = "Enter an official response message (at least 5 characters)."
    if errors:
        return validation_error(errors)

    conn = get_db()
    row = conn.execute("SELECT * FROM complaints WHERE id = ?", (complaint_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Complaint not found.")
    if row["platform"] != user["platform_code"]:
        conn.close()
        raise HTTPException(status_code=403, detail="This complaint belongs to another platform.")

    ts = now_str()
    dept = PLATFORMS[user["platform_code"]]["manager_dept"]
    conn.execute(
        """
        UPDATE complaints
        SET company_visited = 1,
            visited_by_name = ?,
            visited_by_badge_id = ?,
            visited_by_platform = ?,
            visited_at = COALESCE(visited_at, ?),
            status = ?,
            company_reply = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (
            user["full_name"],
            user["manager_badge_id"],
            dept,
            ts,
            payload.status,
            payload.company_reply.strip(),
            ts,
            complaint_id,
        ),
    )
    conn.commit()
    updated = conn.execute("SELECT * FROM complaints WHERE id = ?", (complaint_id,)).fetchone()
    conn.close()
    return {"complaint": serialize_complaint(updated)}


@app.get("/api/support")
def get_support_info(authorization: Optional[str] = Header(default=None)):
    user_id = None
    if authorization and authorization.startswith("Bearer "):
        try:
            user_id = get_current_user(authorization)["id"]
        except HTTPException:
            user_id = None

    conn = get_db()
    if user_id:
        rows = conn.execute(
            "SELECT * FROM support_messages WHERE user_id = ? ORDER BY id ASC", (user_id,)
        ).fetchall()
        messages = [dict(r) for r in rows]
    else:
        messages = []
    conn.close()
    return {"faqs": PRESET_SUPPORT_MESSAGES, "messages": messages}


@app.post("/api/support/message")
def post_support_message(payload: SupportMessagePayload, authorization: Optional[str] = Header(default=None)):
    msg_text = payload.message.strip()
    if len(msg_text) < 2:
        return validation_error({"message": "Please type a support message before sending."})

    user_id = None
    if authorization and authorization.startswith("Bearer "):
        try:
            user_id = get_current_user(authorization)["id"]
        except HTTPException:
            user_id = None

    lower_q = msg_text.lower()
    if "149" in lower_q or "quick" in lower_q or "pay" in lower_q or "7" in lower_q:
        auto_reply = PRESET_SUPPORT_MESSAGES[1]["answer"]
    elif "visit" in lower_q or "id" in lower_q or "company" in lower_q or "manager" in lower_q:
        auto_reply = PRESET_SUPPORT_MESSAGES[2]["answer"]
    elif "edit" in lower_q or "change" in lower_q or "back" in lower_q or "correct" in lower_q:
        auto_reply = PRESET_SUPPORT_MESSAGES[3]["answer"]
    elif "multi" in lower_q or "all" in lower_q or "amazon" in lower_q or "flipkart" in lower_q:
        auto_reply = PRESET_SUPPORT_MESSAGES[0]["answer"]
    else:
        auto_reply = (
            "Thank you for contacting Help & Support! Our escalation desk has logged your note. "
            "If your shopping app declined or ignored your wrong/defective item, submit all details "
            "with photo proof & bill invoice, and select ₹149 Quick Response if you need a 7-hour turnaround."
        )

    ts = now_str()
    conn = get_db()
    if user_id:
        conn.execute(
            "INSERT INTO support_messages (user_id, sender, message, created_at) VALUES (?, 'user', ?, ?)",
            (user_id, msg_text, ts),
        )
        conn.execute(
            "INSERT INTO support_messages (user_id, sender, message, created_at) VALUES (?, 'support', ?, ?)",
            (user_id, auto_reply, ts),
        )
        conn.commit()
    conn.close()
    return {
        "user_message": {"sender": "user", "message": msg_text, "created_at": ts},
        "support_reply": {"sender": "support", "message": auto_reply, "created_at": ts},
    }


if __name__ == "__main__":
    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=False)
