"""Audit trail service.

Call ``record`` from inside the same database transaction as the change it
describes, *before* the caller commits, so the business change and its audit
row succeed or fail together. For events that must survive a rolled-back
request (failed logins, permission denials) call ``record`` and then commit
explicitly.

Never put secrets or clinical content in ``details``: keys that look sensitive
are redacted automatically, but the safest rule is to log identifiers, not
values.
"""

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session
from app.db.models import Role
from app.modules.audit.models import AuditLog

# --- Action names (keep stable: they are queried and reported on) -----------
LOGIN_SUCCESS = "auth.login"
LOGIN_FAILED = "auth.login_failed"
LOGIN_LOCKED = "auth.account_locked"
LOGOUT = "auth.logout"
SESSION_IDLE_EXPIRED = "auth.session_idle_expired"
PERMISSION_DENIED = "auth.permission_denied"
TWO_FACTOR_CHALLENGE_SENT = "auth.2fa_challenge_sent"
TWO_FACTOR_CHALLENGE_FAILED = "auth.2fa_failed"
TWO_FACTOR_VERIFIED = "auth.2fa_verified"
TWO_FACTOR_RESENT = "auth.2fa_resent"
TWO_FACTOR_ENABLED = "auth.2fa_enabled"
TWO_FACTOR_DISABLED = "auth.2fa_disabled"
EMAIL_VERIFICATION_SENT = "auth.email_verification_sent"
EMAIL_VERIFIED = "auth.email_verified"
EMAIL_VERIFICATION_FAILED = "auth.email_verification_failed"
USER_CREATED = "user.created"
USER_UPDATED = "user.updated"
USER_STATUS_CHANGED = "user.status_changed"
USER_UNLOCKED = "user.unlocked"

# Patient management
PATIENT_CREATED = "patient.created"
PATIENT_UPDATED = "patient.updated"
PATIENT_VISITS_VIEWED = "patient.visits_viewed"

# Visit management
VISIT_CREATED = "visit.created"
VISIT_STATUS_CHANGED = "visit.status_changed"

APPOINTMENT_CREATED = "appointment.created"
APPOINTMENT_UPDATED = "appointment.updated"
APPOINTMENT_STATUS_CHANGED = "appointment.status_changed"
APPOINTMENT_ARRIVED = "appointment.arrived"

CONSULTATION_CREATED = "consultation.created"
CONSULTATION_UPDATED = "consultation.updated"
CONSULTATION_COMPLETED = "consultation.completed"

# Billing
BILLING_INVOICE_CREATED = "billing.invoice_created"
BILLING_PAYMENT_RECEIVED = "billing.payment_received"

# Laboratory. Details hold identifiers and statuses only, never clinical values:
# the audit log is readable by Admins, who must not see lab results (BR-9).
LAB_TEST_CREATED = "lab.test_created"
LAB_TEST_UPDATED = "lab.test_updated"
LAB_ORDER_CREATED = "lab.order_created"
LAB_ITEMS_ADDED = "lab.items_added"
LAB_ITEM_CANCELLED = "lab.item_cancelled"
LAB_SAMPLE_COLLECTED = "lab.sample_collected"
LAB_RESULT_SUBMITTED = "lab.result_submitted"
LAB_REVERIFICATION_REQUESTED = "lab.reverification_requested"
LAB_REPORT_FINALIZED = "lab.report_finalized"
LAB_REPORT_VIEWED = "lab.report_viewed"
LAB_CORRECTION_REQUESTED = "lab.correction_requested"
LAB_CORRECTION_COMPLETED = "lab.correction_completed"
LAB_CORRECTION_REJECTED = "lab.correction_rejected"

PHARMACY_PURCHASE_ORDER_CREATED = "pharmacy.purchase_order_created"
PHARMACY_PURCHASE_ORDER_ORDERED = "pharmacy.purchase_order_ordered"
PHARMACY_STOCK_RECEIVED = "pharmacy.stock_received"
PHARMACY_STOCK_ADJUSTED = "pharmacy.stock_adjusted"
PHARMACY_CATEGORY_CREATED = "pharmacy.category_created"
PHARMACY_CATEGORY_UPDATED = "pharmacy.category_updated"
PHARMACY_CATEGORY_DEACTIVATED = "pharmacy.category_deactivated"

PHARMACY_PRESCRIPTION_CREATED = "pharmacy.prescription_created"
PHARMACY_PRESCRIPTION_UPDATED = "pharmacy.prescription_updated"
PHARMACY_PRESCRIPTION_ITEM_ADDED = "pharmacy.prescription_item_added"
PHARMACY_PRESCRIPTION_ITEM_REMOVED = "pharmacy.prescription_item_removed"
PHARMACY_PRESCRIPTION_ISSUED = "pharmacy.prescription_issued"
PHARMACY_PRESCRIPTION_CANCELLED = "pharmacy.prescription_cancelled"

PHARMACY_DISPENSING_CREATED = "pharmacy.dispensing_created"

_CHAIN_LOCK_KEY = 727_001  # arbitrary app-wide advisory lock id
_REDACTED = "[redacted]"
_SENSITIVE_FRAGMENTS = (
    "password",
    "token",
    "secret",
    "csrf",
    "hash",
    "otp",
    "cnic",
    "phone",
)
_MAX_STRING = 500


def _scrub(value: Any, depth: int = 0) -> Any:
    if depth > 4:
        return _REDACTED
    if isinstance(value, dict):
        clean = {}
        for key, item in value.items():
            key_text = str(key)
            if any(f in key_text.lower() for f in _SENSITIVE_FRAGMENTS):
                clean[key_text] = _REDACTED
            else:
                clean[key_text] = _scrub(item, depth + 1)
        return clean
    if isinstance(value, (list, tuple, set)):
        return [_scrub(item, depth + 1) for item in value]
    if isinstance(value, str):
        return value[:_MAX_STRING]
    if isinstance(value, (int, float, bool)) or value is None:
        return value
    return str(value)[:_MAX_STRING]


def _iso(moment: datetime) -> str:
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc).isoformat()


def _canonical(row: dict[str, Any]) -> str:
    return json.dumps(row, sort_keys=True, separators=(",", ":"), default=str)


def _compute_hash(prev_hash: str | None, payload: dict[str, Any]) -> str:
    material = f"{prev_hash or ''}|{_canonical(payload)}"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def _payload(
    *,
    occurred_at: datetime,
    actor_user_id: int | None,
    actor_username: str | None,
    actor_role: str | None,
    action: str,
    outcome: str,
    entity_type: str | None,
    entity_id: str | None,
    ip_address: str | None,
    details: dict | None,
) -> dict[str, Any]:
    return {
        "occurred_at": _iso(occurred_at),
        "actor_user_id": actor_user_id,
        "actor_username": actor_username,
        "actor_role": actor_role,
        "action": action,
        "outcome": outcome,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "ip_address": ip_address,
        "details": details,
    }


def client_ip(request) -> str | None:
    """Best-effort client address (correct behind a proxy only if the server
    is started with trusted proxy headers enabled)."""
    if request is None or request.client is None:
        return None
    return request.client.host[:45]


def record(
    db: Session,
    *,
    action: str,
    outcome: str = "success",
    actor: Any = None,
    actor_username: str | None = None,
    entity_type: str | None = None,
    entity_id: Any = None,
    request: Any = None,
    details: dict | None = None,
) -> AuditLog:
    """Append one audit row. Does not commit."""

    if db.get_bind().dialect.name == "postgresql":
        # Serialise chain writers; released automatically at transaction end.
        db.execute(
            text("SELECT pg_advisory_xact_lock(:key)"),
            {"key": _CHAIN_LOCK_KEY},
        )

    db.flush()  # make earlier pending audit rows visible to the lookup below
    prev_hash = db.execute(
        select(AuditLog.row_hash).order_by(AuditLog.id.desc()).limit(1)
    ).scalar_one_or_none()

    clean_details = (
        json.loads(_canonical(_scrub(details))) if details is not None else None
    )
    occurred_at = datetime.now(timezone.utc)
    actor_id = getattr(actor, "id", None)
    username = getattr(actor, "username", None) or actor_username

    role_id = getattr(actor, "role_id", None)
    role = None

    if role_id is not None:
        role = db.get(Role, role_id)

    actor_role = (
        role.name
        if role is not None
        else getattr(actor, "role", None)
    )

    entity = str(entity_id) if entity_id is not None else None

    payload = _payload(
        occurred_at=occurred_at,
        actor_user_id=actor_id,
        actor_username=(username[:100] if username else None),
        actor_role=actor_role,
        action=action,
        outcome=outcome,
        entity_type=entity_type,
        entity_id=entity,
        ip_address=client_ip(request),
        details=clean_details,
    )

    entry = AuditLog(
        occurred_at=occurred_at,
        actor_user_id=payload["actor_user_id"],
        actor_username=payload["actor_username"],
        actor_role=payload["actor_role"],
        action=action,
        outcome=outcome,
        entity_type=entity_type,
        entity_id=entity,
        ip_address=payload["ip_address"],
        details=clean_details,
        prev_hash=prev_hash,
        row_hash=_compute_hash(prev_hash, payload),
    )
    db.add(entry)
    db.flush()
    return entry


@dataclass(frozen=True)
class ChainVerification:
    ok: bool
    rows_checked: int
    first_bad_id: int | None = None


def verify_chain(db: Session, *, batch_size: int = 1000) -> ChainVerification:
    """Recompute the whole hash chain. Detects edited, inserted or deleted
    rows in the middle of history (not removal of the newest rows)."""

    checked = 0
    prev_hash: str | None = None
    last_id = 0

    while True:
        rows = (
            db.execute(
                select(AuditLog)
                .where(AuditLog.id > last_id)
                .order_by(AuditLog.id)
                .limit(batch_size)
            )
            .scalars()
            .all()
        )
        if not rows:
            return ChainVerification(ok=True, rows_checked=checked)

        for row in rows:
            payload = _payload(
                occurred_at=row.occurred_at,
                actor_user_id=row.actor_user_id,
                actor_username=row.actor_username,
                actor_role=row.actor_role,
                action=row.action,
                outcome=row.outcome,
                entity_type=row.entity_type,
                entity_id=row.entity_id,
                ip_address=row.ip_address,
                details=row.details,
            )
            expected = _compute_hash(prev_hash, payload)
            if row.prev_hash != prev_hash or row.row_hash != expected:
                return ChainVerification(
                    ok=False, rows_checked=checked, first_bad_id=row.id
                )
            prev_hash = row.row_hash
            checked += 1
            last_id = row.id
