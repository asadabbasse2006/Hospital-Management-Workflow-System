"""Reusable production SMTP email service for HWMS."""

from datetime import datetime
from email.message import EmailMessage
from email.utils import formataddr
import logging
import smtplib
import ssl

from email_validator import EmailNotValidError, validate_email

from app.core.config import Settings, settings as default_settings
from app.core.email_templates import (
    RenderedEmail,
    render_account_notification_email,
    render_email_verification_email,
    render_login_otp_email,
    render_password_reset_email,
    render_security_alert_email,
)

logger = logging.getLogger("hospital.email")


class EmailError(Exception):
    """Base error for email configuration or delivery failures."""


class EmailConfigurationError(EmailError):
    """Raised when SMTP settings are missing or invalid."""


class EmailDeliveryError(EmailError):
    """Raised when the SMTP server rejects or fails to deliver a message."""


def _mask_email_for_log(email_address: str) -> str:
    local, _, domain = email_address.partition("@")
    if not domain:
        return "***"
    prefix = local[:1] if local else "*"
    return f"{prefix}***@{domain}"


class SmtpEmailService:
    """Thread-safe, per-send SMTP delivery service with TLS/SSL validation."""

    def __init__(self, settings: Settings | None = None) -> None:
        self._settings = settings or default_settings

    def validate_configuration(self) -> None:
        s = self._settings
        if not s.smtp_host or not s.smtp_host.strip():
            raise EmailConfigurationError("SMTP_HOST is not configured.")
        if not s.smtp_from_email or not s.smtp_from_email.strip():
            raise EmailConfigurationError("SMTP_FROM_EMAIL is not configured.")
        if s.smtp_use_tls and s.smtp_use_ssl:
            raise EmailConfigurationError(
                "SMTP_USE_TLS and SMTP_USE_SSL cannot both be enabled."
            )
        if not (1 <= s.smtp_port <= 65535):
            raise EmailConfigurationError("SMTP_PORT must be between 1 and 65535.")
        has_user = bool(s.smtp_username)
        has_pass = s.smtp_password is not None
        if has_user != has_pass:
            raise EmailConfigurationError(
                "SMTP_USERNAME and SMTP_PASSWORD must both be provided."
            )
        try:
            validate_email(s.smtp_from_email, check_deliverability=False)
        except EmailNotValidError as exc:
            raise EmailConfigurationError(
                f"Invalid SMTP_FROM_EMAIL configuration: {exc}"
            ) from exc

    def _build_message(
        self,
        *,
        to_email: str,
        rendered: RenderedEmail,
    ) -> tuple[str, EmailMessage]:
        s = self._settings
        try:
            normalized_to = validate_email(
                to_email,
                check_deliverability=False,
            ).normalized
        except EmailNotValidError as exc:
            raise EmailConfigurationError("Invalid recipient email address.") from exc

        msg = EmailMessage()
        msg["Subject"] = " ".join(
            rendered.subject.replace("\r", " ").replace("\n", " ").split()
        )
        msg["From"] = formataddr((s.smtp_from_name, s.smtp_from_email or ""))
        msg["To"] = normalized_to
        msg.set_content(rendered.text_body, subtype="plain", charset="utf-8")
        msg.add_alternative(rendered.html_body, subtype="html", charset="utf-8")
        return normalized_to, msg

    def send_rendered(
        self,
        *,
        to_email: str,
        rendered: RenderedEmail,
        email_kind: str = "notification",
    ) -> None:
        self.validate_configuration()
        s = self._settings
        normalized_to, msg = self._build_message(
            to_email=to_email,
            rendered=rendered,
        )

        tls_context = ssl.create_default_context()
        masked_to = _mask_email_for_log(normalized_to)

        try:
            if s.smtp_use_ssl:
                with smtplib.SMTP_SSL(
                    host=s.smtp_host,
                    port=s.smtp_port,
                    timeout=s.smtp_timeout_seconds,
                    context=tls_context,
                ) as client:
                    client.ehlo()
                    if s.smtp_username and s.smtp_password is not None:
                        client.login(
                            s.smtp_username,
                            s.smtp_password.get_secret_value(),
                        )
                    client.send_message(msg)
            else:
                with smtplib.SMTP(
                    host=s.smtp_host,
                    port=s.smtp_port,
                    timeout=s.smtp_timeout_seconds,
                ) as client:
                    client.ehlo()
                    if s.smtp_use_tls:
                        client.starttls(context=tls_context)
                        client.ehlo()
                    if s.smtp_username and s.smtp_password is not None:
                        client.login(
                            s.smtp_username,
                            s.smtp_password.get_secret_value(),
                        )
                    client.send_message(msg)
        except smtplib.SMTPAuthenticationError as exc:
            logger.error(
                "smtp_auth_failed kind=%s to=%s host=%s port=%s",
                email_kind,
                masked_to,
                s.smtp_host,
                s.smtp_port,
            )
            raise EmailDeliveryError(
                "SMTP authentication failed while sending email."
            ) from exc
        except (
            smtplib.SMTPException,
            ssl.SSLError,
            OSError,
            TimeoutError,
        ) as exc:
            logger.error(
                "smtp_delivery_failed kind=%s to=%s host=%s port=%s error_type=%s",
                email_kind,
                masked_to,
                s.smtp_host,
                s.smtp_port,
                type(exc).__name__,
            )
            raise EmailDeliveryError(
                "Unable to deliver email through SMTP server."
            ) from exc

        logger.info(
            "smtp_sent kind=%s to=%s host=%s",
            email_kind,
            masked_to,
            s.smtp_host,
        )

    def send_login_otp(
        self,
        *,
        to_email: str,
        recipient_name: str,
        otp_code: str,
        expiry_minutes: int | None = None,
        ip_address: str | None = None,
    ) -> None:
        rendered = render_login_otp_email(
            recipient_name=recipient_name,
            otp_code=otp_code,
            expiry_minutes=expiry_minutes or self._settings.otp_expiry_minutes,
            app_base_url=self._settings.app_base_url,
            ip_address=ip_address,
        )
        self.send_rendered(
            to_email=to_email,
            rendered=rendered,
            email_kind="login_otp",
        )

    def send_email_verification(
        self,
        *,
        to_email: str,
        recipient_name: str,
        otp_code: str,
        expiry_minutes: int | None = None,
    ) -> None:
        rendered = render_email_verification_email(
            recipient_name=recipient_name,
            otp_code=otp_code,
            expiry_minutes=expiry_minutes or self._settings.otp_expiry_minutes,
            app_base_url=self._settings.app_base_url,
        )
        self.send_rendered(
            to_email=to_email,
            rendered=rendered,
            email_kind="email_verification",
        )

    def send_password_reset(
        self,
        *,
        to_email: str,
        recipient_name: str,
        reset_token_or_code: str,
        expiry_minutes: int | None = None,
        reset_url: str | None = None,
    ) -> None:
        rendered = render_password_reset_email(
            recipient_name=recipient_name,
            reset_token_or_code=reset_token_or_code,
            expiry_minutes=expiry_minutes or self._settings.otp_expiry_minutes,
            app_base_url=self._settings.app_base_url,
            reset_url=reset_url,
        )
        self.send_rendered(
            to_email=to_email,
            rendered=rendered,
            email_kind="password_reset",
        )

    def send_security_alert(
        self,
        *,
        to_email: str,
        recipient_name: str,
        event_title: str,
        event_summary: str,
        occurred_at: datetime | None = None,
        ip_address: str | None = None,
    ) -> None:
        rendered = render_security_alert_email(
            recipient_name=recipient_name,
            event_title=event_title,
            event_summary=event_summary,
            app_base_url=self._settings.app_base_url,
            occurred_at=occurred_at,
            ip_address=ip_address,
        )
        self.send_rendered(
            to_email=to_email,
            rendered=rendered,
            email_kind="security_alert",
        )

    def send_account_notification(
        self,
        *,
        to_email: str,
        recipient_name: str,
        title: str,
        message: str,
    ) -> None:
        rendered = render_account_notification_email(
            recipient_name=recipient_name,
            title=title,
            message=message,
            app_base_url=self._settings.app_base_url,
        )
        self.send_rendered(
            to_email=to_email,
            rendered=rendered,
            email_kind="account_notification",
        )


email_service = SmtpEmailService()


def validate_smtp_on_startup(settings: Settings | None = None) -> bool:
    """Validate SMTP configuration on startup without logging secrets.

    Returns True when SMTP is fully configured and valid, False when SMTP is
    intentionally unconfigured in local dev/test, and raises EmailConfigurationError
    only if partially/invalidly configured.
    """
    active = settings or default_settings
    if active.app_env == "production":
        if active.otp_hmac_secret is None:
            logger.warning(
                "otp_hmac_secret_unset message='OTP_HMAC_SECRET is not set in production; configure a dedicated secret key.'"
            )
        if active.forwarded_allow_ips.strip() == "*":
            logger.warning(
                "forwarded_allow_ips_wildcard message='FORWARDED_ALLOW_IPS is set to *; restrict to the exact reverse-proxy IP or CIDR subnet.'"
            )
        if active.app_base_url.startswith("http://"):
            logger.warning(
                "app_base_url_non_https message='APP_BASE_URL uses http:// in production; use an https:// origin.'"
            )
        if any(
            origin.startswith("http://")
            or "localhost" in origin
            or "127.0.0.1" in origin
            for origin in active.cors_allowed_origins
        ):
            logger.warning(
                "cors_non_https_or_loopback message='CORS_ALLOWED_ORIGINS contains http:// or loopback origins in production.'"
            )
        if active.rate_limit_storage_uri.startswith("memory://"):
            logger.info(
                "rate_limit_in_memory message='Using in-memory per-IP rate limiting (DB account/OTP lockouts remain shared); set RATE_LIMIT_STORAGE_URI=redis://... if running multiple workers.'"
            )

    if (
        active.otp_hmac_secret is not None
        and len(active.otp_hmac_secret.get_secret_value()) < 32
    ):
        logger.warning(
            "otp_hmac_secret_short message='OTP_HMAC_SECRET should be at least 32 characters of cryptographically random material.'"
        )

    if not active.smtp_host:
        logger.warning(
            "smtp_not_configured message='SMTP_HOST is not set; email delivery and 2FA challenge emails will fail until configured.'"
        )
        return False

    service = SmtpEmailService(active)
    service.validate_configuration()
    logger.info(
        "smtp_configured host=%s port=%s tls=%s ssl=%s auth=%s",
        active.smtp_host,
        active.smtp_port,
        active.smtp_use_tls,
        active.smtp_use_ssl,
        bool(active.smtp_username),
    )
    return True
