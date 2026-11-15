from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.audit.models import AuditLog


def list_logs(
    db: Session,
    *,
    action: str | None = None,
    outcome: str | None = None,
    actor_user_id: int | None = None,
    entity_type: str | None = None,
    entity_id: str | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
    offset: int = 0,
    limit: int = 50,
) -> list[AuditLog]:
    statement = select(AuditLog)

    if action:
        statement = statement.where(AuditLog.action == action)
    if outcome:
        statement = statement.where(AuditLog.outcome == outcome)
    if actor_user_id is not None:
        statement = statement.where(AuditLog.actor_user_id == actor_user_id)
    if entity_type:
        statement = statement.where(AuditLog.entity_type == entity_type)
    if entity_id:
        statement = statement.where(AuditLog.entity_id == entity_id)
    if start is not None:
        statement = statement.where(AuditLog.occurred_at >= start)
    if end is not None:
        statement = statement.where(AuditLog.occurred_at <= end)

    statement = (
        statement.order_by(AuditLog.occurred_at.desc(), AuditLog.id.desc())
        .offset(offset)
        .limit(limit)
    )
    return list(db.execute(statement).scalars().all())
