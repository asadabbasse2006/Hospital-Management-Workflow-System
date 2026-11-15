from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.audit import repository, service
from app.modules.audit.schemas import AuditLogRead, ChainVerificationRead
from app.modules.auth.dependencies import require_roles
from app.modules.auth.schemas import UserPublic

router = APIRouter(prefix="/audit-logs", tags=["Audit"])

AdminUser = Annotated[UserPublic, Depends(require_roles("Admin"))]


@router.get("", response_model=list[AuditLogRead])
def list_audit_logs(
    _admin: AdminUser,
    db: Session = Depends(get_db),
    action: str | None = Query(default=None, max_length=60),
    outcome: Literal["success", "failure", "denied"] | None = None,
    actor_user_id: int | None = Query(default=None, gt=0),
    entity_type: str | None = Query(default=None, max_length=60),
    entity_id: str | None = Query(default=None, max_length=60),
    start: datetime | None = None,
    end: datetime | None = None,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
):
    return repository.list_logs(
        db,
        action=action,
        outcome=outcome,
        actor_user_id=actor_user_id,
        entity_type=entity_type,
        entity_id=entity_id,
        start=start,
        end=end,
        offset=offset,
        limit=limit,
    )


@router.get("/verify", response_model=ChainVerificationRead)
def verify_audit_chain(
    _admin: AdminUser,
    db: Session = Depends(get_db),
):
    """Recompute the hash chain and report whether history is intact."""
    result = service.verify_chain(db)
    return ChainVerificationRead(
        ok=result.ok,
        rows_checked=result.rows_checked,
        first_bad_id=result.first_bad_id,
    )
