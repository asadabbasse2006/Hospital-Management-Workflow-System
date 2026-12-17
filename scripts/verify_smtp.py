"""Safe SMTP connectivity and designated-mailbox delivery check for HWMS.

Usage:
  1) Connectivity + TLS/SSL + authentication check (sends NO email):
       python scripts/verify_smtp.py

  2) Full delivery check to a designated test mailbox:
       python scripts/verify_smtp.py --send-test --to qa-mailbox@example.com

Never logs SMTP_PASSWORD, OTP_HMAC_SECRET, or OTP codes.
"""

import argparse
from pathlib import Path
import smtplib
import ssl
import sys

from email_validator import EmailNotValidError, validate_email

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.core.email import (
    EmailConfigurationError,
    EmailDeliveryError,
    SmtpEmailService,
)


def check_connectivity(service: SmtpEmailService) -> None:
    """Validate SMTP configuration, negotiate TLS/SSL, authenticate, and NOOP."""
    service.validate_configuration()
    s = settings
    tls_context = ssl.create_default_context()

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
            code, _ = client.noop()
            if code != 250:
                raise EmailDeliveryError(f"Unexpected SMTP NOOP status: {code}")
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
            code, _ = client.noop()
            if code != 250:
                raise EmailDeliveryError(f"Unexpected SMTP NOOP status: {code}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify HWMS SMTP configuration, connectivity, and optional test delivery."
    )
    parser.add_argument(
        "--send-test",
        action="store_true",
        help="Send a single test email to the designated --to mailbox.",
    )
    parser.add_argument(
        "--to",
        dest="to_email",
        default=None,
        help="Designated test mailbox address (required with --send-test).",
    )
    args = parser.parse_args(argv)

    print(f"Environment: {settings.app_env}")
    print(f"OTP_HMAC_SECRET configured: {settings.otp_hmac_secret is not None}")
    if settings.otp_hmac_secret is not None:
        secret_len = len(settings.otp_hmac_secret.get_secret_value())
        print(f"OTP_HMAC_SECRET length >= 32: {secret_len >= 32}")

    if args.send_test and not args.to_email:
        print("ERROR: --to <test-mailbox> is required when --send-test is used.", file=sys.stderr)
        return 2

    service = SmtpEmailService(settings)
    try:
        service.validate_configuration()
    except EmailConfigurationError as exc:
        print(f"SMTP configuration invalid or incomplete: {exc}", file=sys.stderr)
        return 1

    print(
        f"SMTP config valid: host={settings.smtp_host} port={settings.smtp_port} "
        f"tls={settings.smtp_use_tls} ssl={settings.smtp_use_ssl} "
        f"auth={bool(settings.smtp_username)} from={settings.smtp_from_email}"
    )

    try:
        check_connectivity(service)
        print("SMTP connectivity, TLS/SSL negotiation, and authentication succeeded.")
    except (EmailDeliveryError, smtplib.SMTPException, ssl.SSLError, OSError, TimeoutError) as exc:
        print(f"SMTP connectivity check failed ({type(exc).__name__}).", file=sys.stderr)
        return 1

    if args.send_test:
        try:
            target = validate_email(args.to_email, check_deliverability=False).normalized
        except EmailNotValidError as exc:
            print(f"Invalid --to email address: {exc}", file=sys.stderr)
            return 2

        try:
            service.send_account_notification(
                to_email=target,
                recipient_name="SMTP Verification Mailbox",
                title="SMTP Delivery Verification",
                message=(
                    "This is an automated verification message confirming that the "
                    "Hospital Workflow and Management System (HWMS) SMTP configuration "
                    "can deliver HTML and plain-text security emails."
                ),
            )
            print(f"Test verification email sent successfully to {target}.")
        except (EmailConfigurationError, EmailDeliveryError) as exc:
            print(f"Test delivery failed: {exc}", file=sys.stderr)
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
