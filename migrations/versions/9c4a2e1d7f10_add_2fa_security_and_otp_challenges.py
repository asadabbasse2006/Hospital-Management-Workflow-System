"""add user security settings and auth otp challenges for 2fa

Revision ID: 9c4a2e1d7f10
Revises: 61bab1192f38
Create Date: 2026-12-06 12:55:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "9c4a2e1d7f10"
down_revision: Union[str, Sequence[str], None] = "61bab1192f38"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_security_settings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=True),
        sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("pending_email", sa.String(length=255), nullable=True),
        sa.Column(
            "is_2fa_enabled",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column(
            "two_factor_method",
            sa.String(length=20),
            server_default=sa.text("'email'"),
            nullable=False,
        ),
        sa.Column(
            "two_factor_enabled_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "two_factor_method IN ('email', 'totp')",
            name=op.f("ck_user_security_settings_valid_two_factor_method"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_user_security_settings_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user_security_settings")),
        sa.UniqueConstraint("email", name=op.f("uq_user_security_settings_email")),
        sa.UniqueConstraint("user_id", name=op.f("uq_user_security_settings_user_id")),
    )

    op.create_table(
        "auth_otp_challenges",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("challenge_id", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("purpose", sa.String(length=30), nullable=False),
        sa.Column("target_email", sa.String(length=255), nullable=False),
        sa.Column("otp_salt", sa.String(length=64), nullable=False),
        sa.Column("otp_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "attempt_count",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column("max_attempts", sa.Integer(), nullable=False),
        sa.Column(
            "resend_count",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column("last_sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("invalidated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ip_address", sa.String(length=45), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "attempt_count >= 0",
            name=op.f("ck_auth_otp_challenges_auth_otp_attempt_count_nonnegative"),
        ),
        sa.CheckConstraint(
            "max_attempts >= 1",
            name=op.f("ck_auth_otp_challenges_auth_otp_max_attempts_positive"),
        ),
        sa.CheckConstraint(
            "resend_count >= 0",
            name=op.f("ck_auth_otp_challenges_auth_otp_resend_count_nonnegative"),
        ),
        sa.CheckConstraint(
            "purpose IN ('login_2fa', 'verify_email', 'password_reset')",
            name=op.f("ck_auth_otp_challenges_valid_auth_otp_purpose"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_auth_otp_challenges_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_auth_otp_challenges")),
        sa.UniqueConstraint(
            "challenge_id",
            name=op.f("uq_auth_otp_challenges_challenge_id"),
        ),
    )
    op.create_index(
        "ix_auth_otp_challenges_expires_at",
        "auth_otp_challenges",
        ["expires_at"],
        unique=False,
    )
    op.create_index(
        "ix_auth_otp_challenges_user_purpose_expires",
        "auth_otp_challenges",
        ["user_id", "purpose", "expires_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_auth_otp_challenges_user_purpose_expires",
        table_name="auth_otp_challenges",
    )
    op.drop_index(
        "ix_auth_otp_challenges_expires_at",
        table_name="auth_otp_challenges",
    )
    op.drop_table("auth_otp_challenges")
    op.drop_table("user_security_settings")
