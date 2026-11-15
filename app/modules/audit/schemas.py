from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict


class AuditLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    occurred_at: datetime
    actor_user_id: int | None
    actor_username: str | None
    actor_role: str | None
    action: str
    outcome: str
    entity_type: str | None
    entity_id: str | None
    ip_address: str | None
    details: dict[str, Any] | None


class ChainVerificationRead(BaseModel):
    ok: bool
    rows_checked: int
    first_bad_id: int | None = None
