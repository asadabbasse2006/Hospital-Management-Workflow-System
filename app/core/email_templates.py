"""Email templates (HTML and plain-text) for HWMS security & account emails.

Never include patient identifiers or clinical information in any email template.
"""

from dataclasses import dataclass
from datetime import datetime, timezone
from html import escape


BRAND_NAME = "Hospital Workflow and Management System (HWMS)"
SHORT_BRAND = "HWMS"


@dataclass(frozen=True)
class RenderedEmail:
    subject: str
    text_body: str
    html_body: str


def _safe_header_text(value: str) -> str:
    return " ".join(value.replace("\r", " ").replace("\n", " ").split())


def _wrap_html(*, title: str, preheader: str, body_html: str, app_base_url: str) -> str:
    safe_title = escape(title)
    safe_preheader = escape(preheader)
    safe_base_url = escape(app_base_url.rstrip("/"))
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{safe_title}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f8fc;font-family:'Segoe UI',Arial,sans-serif;color:#0f2a43;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">{safe_preheader}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f8fc;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #d9e6f2;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="background-color:#0f2a43;padding:20px 28px;color:#ffffff;">
              <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#9fb9d0;font-weight:700;">{SHORT_BRAND} Security</div>
              <div style="font-size:18px;font-weight:700;margin-top:4px;">{escape(BRAND_NAME)}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              {body_html}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f4f8fc;padding:18px 28px;border-top:1px solid #d9e6f2;font-size:12px;line-height:1.5;color:#5d7387;">
              <p style="margin:0 0 6px 0;">
                If you did not initiate this request, you can safely ignore this message. If you suspect unauthorized access, contact your system administrator immediately.
              </p>
              <p style="margin:0;">
                Automated security message from {escape(BRAND_NAME)} &bull; <a href="{safe_base_url}" style="color:#1f6fb5;text-decoration:none;">Staff Portal</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def render_login_otp_email(
    *,
    recipient_name: str,
    otp_code: str,
    expiry_minutes: int,
    app_base_url: str,
    ip_address: str | None = None,
) -> RenderedEmail:
    subject = _safe_header_text(f"[{SHORT_BRAND}] Your Login Verification Code")
    safe_name = escape(recipient_name)
    safe_otp = escape(otp_code)
    ip_line_text = f"\nRequest IP address: {ip_address}" if ip_address else ""
    ip_line_html = (
        f'<p style="margin:8px 0 0 0;font-size:13px;color:#5d7387;">Request IP address: <strong>{escape(ip_address)}</strong></p>'
        if ip_address
        else ""
    )

    text_body = (
        f"{BRAND_NAME}\n"
        f"{'=' * len(BRAND_NAME)}\n\n"
        f"Hello {recipient_name},\n\n"
        f"Use the verification code below to complete your sign-in to {BRAND_NAME}:\n\n"
        f"    {otp_code}\n\n"
        f"This code expires in {expiry_minutes} minute(s) and can only be used once."
        f"{ip_line_text}\n\n"
        "SECURITY WARNING: Never share this code with anyone. Hospital IT or administrative staff "
        "will never ask you for your verification code.\n\n"
        "If you did not try to sign in, ignore this email and report the attempt to your system administrator.\n"
    )

    body_html = f"""
      <h1 style="margin:0 0 12px 0;font-size:20px;color:#0f2a43;">Two-Factor Login Verification</h1>
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">Hello {safe_name},</p>
      <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;">
        Enter the one-time verification code below to finish signing in to your staff account:
      </p>
      <div style="background-color:#eaf4fd;border:1px solid #d4eafa;border-radius:10px;padding:18px;text-align:center;margin:0 0 18px 0;">
        <div style="font-size:30px;font-weight:700;letter-spacing:0.28em;color:#0f2a43;font-family:'Courier New',monospace;">{safe_otp}</div>
        <div style="margin-top:8px;font-size:13px;color:#164f84;">Expires in {expiry_minutes} minute(s) &bull; Single use only</div>
      </div>
      {ip_line_html}
      <div style="margin-top:18px;padding:12px 14px;background-color:#fdf1dc;border:1px solid #f0d6a2;border-radius:8px;font-size:13px;line-height:1.5;color:#7a4d05;">
        <strong>Security notice:</strong> Never share this code with anyone. System administrators will never ask for your one-time code.
      </div>
    """
    html_body = _wrap_html(
        title=subject,
        preheader=f"Your {SHORT_BRAND} verification code expires in {expiry_minutes} minutes.",
        body_html=body_html,
        app_base_url=app_base_url,
    )
    return RenderedEmail(subject=subject, text_body=text_body, html_body=html_body)


def render_email_verification_email(
    *,
    recipient_name: str,
    otp_code: str,
    expiry_minutes: int,
    app_base_url: str,
) -> RenderedEmail:
    subject = _safe_header_text(f"[{SHORT_BRAND}] Verify Your Email Address")
    safe_name = escape(recipient_name)
    safe_otp = escape(otp_code)

    text_body = (
        f"{BRAND_NAME}\n"
        f"{'=' * len(BRAND_NAME)}\n\n"
        f"Hello {recipient_name},\n\n"
        f"You requested to verify this email address for your {BRAND_NAME} account.\n\n"
        f"Verification code: {otp_code}\n\n"
        f"This code expires in {expiry_minutes} minute(s) and can only be used once.\n\n"
        "Security warning: Do not share this verification code with anyone.\n"
        "If you did not request this email verification, please ignore this message.\n"
    )

    body_html = f"""
      <h1 style="margin:0 0 12px 0;font-size:20px;color:#0f2a43;">Verify Your Email Address</h1>
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">Hello {safe_name},</p>
      <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;">
        Please enter the verification code below in your HWMS profile to confirm this email address for security notifications and two-factor authentication:
      </p>
      <div style="background-color:#eaf4fd;border:1px solid #d4eafa;border-radius:10px;padding:18px;text-align:center;margin:0 0 18px 0;">
        <div style="font-size:30px;font-weight:700;letter-spacing:0.28em;color:#0f2a43;font-family:'Courier New',monospace;">{safe_otp}</div>
        <div style="margin-top:8px;font-size:13px;color:#164f84;">Expires in {expiry_minutes} minute(s) &bull; Single use only</div>
      </div>
      <div style="padding:12px 14px;background-color:#fdf1dc;border:1px solid #f0d6a2;border-radius:8px;font-size:13px;line-height:1.5;color:#7a4d05;">
        <strong>Security notice:</strong> If you did not add or change this email address, ignore this message and notify your administrator.
      </div>
    """
    html_body = _wrap_html(
        title=subject,
        preheader=f"Confirm your email address with your {SHORT_BRAND} verification code.",
        body_html=body_html,
        app_base_url=app_base_url,
    )
    return RenderedEmail(subject=subject, text_body=text_body, html_body=html_body)


def render_password_reset_email(
    *,
    recipient_name: str,
    reset_token_or_code: str,
    expiry_minutes: int,
    app_base_url: str,
    reset_url: str | None = None,
) -> RenderedEmail:
    subject = _safe_header_text(f"[{SHORT_BRAND}] Password Reset Instructions")
    safe_name = escape(recipient_name)
    safe_code = escape(reset_token_or_code)
    action_text = f"Reset link: {reset_url}\n" if reset_url else ""
    action_html = (
        f'<p style="margin:0 0 18px 0;"><a href="{escape(reset_url)}" style="display:inline-block;background-color:#1f6fb5;color:#ffffff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:700;">Reset Password</a></p>'
        if reset_url
        else ""
    )

    text_body = (
        f"{BRAND_NAME}\n"
        f"{'=' * len(BRAND_NAME)}\n\n"
        f"Hello {recipient_name},\n\n"
        "A password reset was requested for your staff account.\n\n"
        f"{action_text}"
        f"Verification code / token: {reset_token_or_code}\n\n"
        f"This reset request expires in {expiry_minutes} minute(s).\n\n"
        "Security warning: Never share password reset links or codes with anyone.\n"
        "If you did not request a password reset, you can safely ignore this email.\n"
    )

    body_html = f"""
      <h1 style="margin:0 0 12px 0;font-size:20px;color:#0f2a43;">Password Reset Request</h1>
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">Hello {safe_name},</p>
      <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;">
        We received a request to reset the password for your {escape(BRAND_NAME)} account.
      </p>
      {action_html}
      <div style="background-color:#eaf4fd;border:1px solid #d4eafa;border-radius:10px;padding:16px;text-align:center;margin:0 0 18px 0;">
        <div style="font-size:22px;font-weight:700;letter-spacing:0.14em;color:#0f2a43;font-family:'Courier New',monospace;">{safe_code}</div>
        <div style="margin-top:6px;font-size:13px;color:#164f84;">Expires in {expiry_minutes} minute(s)</div>
      </div>
      <div style="padding:12px 14px;background-color:#fde8e8;border:1px solid #f4c2c2;border-radius:8px;font-size:13px;line-height:1.5;color:#8f2424;">
        <strong>Security notice:</strong> Never share this reset code or link. If you did not request a password reset, ignore this email and contact your system administrator.
      </div>
    """
    html_body = _wrap_html(
        title=subject,
        preheader=f"Password reset instructions (expires in {expiry_minutes} minutes).",
        body_html=body_html,
        app_base_url=app_base_url,
    )
    return RenderedEmail(subject=subject, text_body=text_body, html_body=html_body)


def render_security_alert_email(
    *,
    recipient_name: str,
    event_title: str,
    event_summary: str,
    app_base_url: str,
    occurred_at: datetime | None = None,
    ip_address: str | None = None,
) -> RenderedEmail:
    subject = _safe_header_text(f"[{SHORT_BRAND}] Security Alert: {event_title}")
    when = (occurred_at or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime(
        "%Y-%m-%d %H:%M:%S UTC"
    )
    safe_name = escape(recipient_name)
    safe_event = escape(event_title)
    safe_summary = escape(event_summary)

    ip_text = f"\nSource IP address: {ip_address}" if ip_address else ""
    ip_html = (
        f"<li><strong>Source IP:</strong> {escape(ip_address)}</li>"
        if ip_address
        else ""
    )

    text_body = (
        f"{BRAND_NAME}\n"
        f"{'=' * len(BRAND_NAME)}\n\n"
        f"Hello {recipient_name},\n\n"
        f"Security Alert: {event_title}\n"
        f"{event_summary}\n\n"
        f"Time: {when}{ip_text}\n\n"
        "If you performed this action, no further action is needed.\n"
        "If you do not recognize this activity, contact your system administrator immediately.\n"
    )

    body_html = f"""
      <h1 style="margin:0 0 12px 0;font-size:20px;color:#0f2a43;">Security Alert: {safe_event}</h1>
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">Hello {safe_name},</p>
      <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;">{safe_summary}</p>
      <div style="background-color:#f4f8fc;border:1px solid #d9e6f2;border-radius:10px;padding:14px 18px;margin:0 0 18px 0;font-size:13px;">
        <ul style="margin:0;padding-left:18px;line-height:1.7;">
          <li><strong>Event:</strong> {safe_event}</li>
          <li><strong>Time:</strong> {escape(when)}</li>
          {ip_html}
        </ul>
      </div>
      <div style="padding:12px 14px;background-color:#fde8e8;border:1px solid #f4c2c2;border-radius:8px;font-size:13px;line-height:1.5;color:#8f2424;">
        If you did not authorize this change, contact your system administrator immediately to lock your account and audit recent sessions.
      </div>
    """
    html_body = _wrap_html(
        title=subject,
        preheader=f"Security notification for your {SHORT_BRAND} account: {event_title}",
        body_html=body_html,
        app_base_url=app_base_url,
    )
    return RenderedEmail(subject=subject, text_body=text_body, html_body=html_body)


def render_account_notification_email(
    *,
    recipient_name: str,
    title: str,
    message: str,
    app_base_url: str,
) -> RenderedEmail:
    subject = _safe_header_text(f"[{SHORT_BRAND}] {title}")
    safe_name = escape(recipient_name)
    safe_title = escape(title)
    safe_message = escape(message)

    text_body = (
        f"{BRAND_NAME}\n"
        f"{'=' * len(BRAND_NAME)}\n\n"
        f"Hello {recipient_name},\n\n"
        f"{title}\n\n"
        f"{message}\n\n"
        "If you were not expecting this notification, please ignore it or contact your system administrator.\n"
    )

    body_html = f"""
      <h1 style="margin:0 0 12px 0;font-size:20px;color:#0f2a43;">{safe_title}</h1>
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">Hello {safe_name},</p>
      <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;">{safe_message}</p>
    """
    html_body = _wrap_html(
        title=subject,
        preheader=title,
        body_html=body_html,
        app_base_url=app_base_url,
    )
    return RenderedEmail(subject=subject, text_body=text_body, html_body=html_body)
