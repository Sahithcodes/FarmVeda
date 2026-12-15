"""Multi-channel notification delivery for FarmVeda alerts.

Channels:
  - web_push: browser Push API via VAPID (pywebpush) - works on Android Chrome
    without a native app.
  - sms: Twilio REST API - for farmers without reliable internet.
  - email: SendGrid REST API - for supervisors.
  - in_app: persisted Notification record (handled by the alert engine).

All provider calls are lazy-imported and degrade gracefully: if a provider
package or credentials are missing, delivery is recorded as skipped rather
than raising, so the alert engine never fails because of notification churn.
Delivery attempts are persisted in NotificationDelivery for observability.
"""

from __future__ import annotations

import html
import json
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.main import (
    Notification,
    NotificationDelivery,
    PushSubscription,
    normalize_mobile_number,
    settings,
)

log = logging.getLogger(__name__)

CHANNEL_WEB_PUSH = "web_push"
CHANNEL_SMS = "sms"
CHANNEL_EMAIL = "email"
CHANNEL_IN_APP = "in_app"

ALL_CHANNELS = [CHANNEL_WEB_PUSH, CHANNEL_SMS, CHANNEL_EMAIL, CHANNEL_IN_APP]

DELIVERY_STATUS_SENT = "sent"
DELIVERY_STATUS_SKIPPED = "skipped"
DELIVERY_STATUS_FAILED = "failed"


@dataclass
class DeliveryResult:
    channel: str
    status: str
    provider_message_id: Optional[str] = None
    error: Optional[str] = None


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _vapid_claims() -> dict[str, str]:
    return {"sub": settings.vapid_subject}


# --- Channel: web push (browser Push API, VAPID) ---

def _deliver_web_push(subscription: PushSubscription, title: str, body: str, data: dict[str, Any]) -> DeliveryResult:
    try:
        from pywebpush import WebPushException, webpush  # type: ignore
    except Exception as exc:  # package not installed
        return DeliveryResult(CHANNEL_WEB_PUSH, DELIVERY_STATUS_SKIPPED, error=f"pywebpush not installed: {exc}")
    if not settings.vapid_private_key:
        return DeliveryResult(CHANNEL_WEB_PUSH, DELIVERY_STATUS_SKIPPED, error="VAPID private key not configured")
    payload = json.dumps(
        {
            "title": title,
            "body": body,
            "data": data or {},
            "url": (data or {}).get("url"),
        }
    )
    try:
        webpush(
            subscription_info={
                "endpoint": subscription.endpoint,
                "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
            },
            data=payload,
            vapid_private_key=settings.vapid_private_key,
            vapid_claims=_vapid_claims(),
            vapid_public_key=settings.vapid_public_key or "",
        )
        return DeliveryResult(CHANNEL_WEB_PUSH, DELIVERY_STATUS_SENT)
    except WebPushException as exc:
        return DeliveryResult(CHANNEL_WEB_PUSH, DELIVERY_STATUS_FAILED, error=str(exc))
    except Exception as exc:
        return DeliveryResult(CHANNEL_WEB_PUSH, DELIVERY_STATUS_FAILED, error=str(exc))


# --- Channel: sms (Twilio) ---

def _deliver_sms(title: str, body: str, to_number: str) -> DeliveryResult:
    if not to_number:
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SKIPPED, error="No mobile number on the user's profile.")
    try:
        to_number = normalize_mobile_number(to_number)
    except ValueError as exc:
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_FAILED, error=f"Invalid mobile number: {exc}")
    if not to_number:
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SKIPPED, error="No mobile number on the user's profile.")
    try:
        from twilio.base.exceptions import TwilioRestException  # type: ignore
        from twilio.rest import Client  # type: ignore
    except Exception as exc:  # package not installed
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SKIPPED, error=f"twilio not installed: {exc}")
    if not (settings.twilio_account_sid and settings.twilio_auth_token and settings.twilio_from_number):
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SKIPPED, error="Twilio credentials not configured on the server (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER).")
    text = f"{title}\n{body}"
    if len(text) > 160:
        text = text[:157] + "..."
    try:
        client = Client(settings.twilio_account_sid, settings.twilio_auth_token)
        message = client.messages.create(body=text, from_=settings.twilio_from_number, to=to_number)

        # Check message status after sending
        status = message.status
        provider_id = message.sid

        # Determine if status indicates success
        if status in ("queued", "sent", "delivered"):
            return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SENT, provider_message_id=provider_id)
        elif status in ("failed", "undelivered"):
            return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_FAILED, provider_message_id=provider_id, error=f"Twilio message status: {status}")
        else:
            # For other statuses (e.g., "sending", "accepted"), treat as sent but note the status
            return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SENT, provider_message_id=provider_id)

    except TwilioRestException as exc:
        code = getattr(exc, "code", None)
        msg = getattr(exc, "msg", None) or str(exc)
        if code == 21608 or "unverified" in msg.lower():
            hint = "Twilio trial account: this number is not verified. Verify it in the Twilio console, or upgrade the account to send to any number."
        elif code in (21211, 21614):
            hint = "Twilio rejected the destination number as invalid/not a mobile number. Check the number format (+91XXXXXXXXXX)."
        elif code == 21610:
            hint = "Recipient has unsubscribed from SMS (replied STOP). They must opt in again to receive alerts."
        else:
            hint = f"Twilio error {code}: {msg}" if code else msg
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_FAILED, error=hint)
    except Exception as exc:
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_FAILED, error=str(exc))
    except Exception as exc:
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_FAILED, error=str(exc))


# --- Channel: email (SendGrid or SMTP) ---

def _deliver_email(title: str, body: str, to_email: str) -> DeliveryResult:
    if not to_email:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error="No email address on the user's profile.")

    provider = (getattr(settings, "email_provider", "sendgrid") or "sendgrid").lower()

    if provider == "smtp":
        return _deliver_email_smtp(title, body, to_email)
    else:
        return _deliver_email_sendgrid(title, body, to_email)


def _deliver_email_sendgrid(title: str, body: str, to_email: str) -> DeliveryResult:
    try:
        from sendgrid import SendGridAPIClient  # type: ignore
        from sendgrid.helpers.mail import Mail  # type: ignore
    except Exception as exc:  # package not installed
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error=f"sendgrid not installed: {exc}")
    if not settings.sendgrid_api_key:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error="SendGrid API key not configured on the server (SENDGRID_API_KEY).")
    if not settings.sendgrid_from_email:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error="SendGrid sender not configured on the server (SENDGRID_FROM_EMAIL).")
    subject = html.unescape(title)
    plain_text = f"{subject}\n\n{html.unescape(body)}"
    html_body = "<p>" + html.escape(html.unescape(body)).replace("\n", "<br>") + "</p>"
    try:
        mail = Mail(
            from_email=(settings.sendgrid_from_email, settings.sendgrid_from_name),
            to_emails=to_email,
            subject=subject,
            plain_text_content=plain_text,
            html_content=html_body,
        )
        sg = SendGridAPIClient(settings.sendgrid_api_key)
        resp = sg.send(mail)
        status_code = getattr(resp, "status_code", None)
        if status_code and int(status_code) >= 400:
            if int(status_code) == 403:
                return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error="SendGrid rejected the sender (HTTP 403): verify SENDGRID_FROM_EMAIL in SendGrid via Single Sender Verification or domain authentication.")
            return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error=f"SendGrid returned HTTP {status_code}.")
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SENT, provider_message_id=str(status_code or ""))
    except Exception as exc:
        text = str(exc)
        if "403" in text or "Forbidden" in text:
            return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error="SendGrid rejected the sender (HTTP 403): verify SENDGRID_FROM_EMAIL in SendGrid via Single Sender Verification or domain authentication.")
        if "401" in text or "Unauthorized" in text:
            return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error="SendGrid rejected the API key (HTTP 401): check SENDGRID_API_KEY.")
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error=text)


def _deliver_email_smtp(title: str, body: str, to_email: str) -> DeliveryResult:
    import smtplib
    from email.mime.text import MIMEText
    from email.mime.multipart import MIMEMultipart

    if not settings.smtp_host:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error="SMTP host not configured on the server (SMTP_HOST).")
    if not settings.smtp_user:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error="SMTP username not configured on the server (SMTP_USER).")
    if not settings.smtp_password:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error="SMTP password not configured on the server (SMTP_PASSWORD).")
    if not settings.smtp_from:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error="SMTP sender not configured on the server (SMTP_FROM).")

    subject = html.unescape(title)
    plain_text = f"{subject}\n\n{html.unescape(body)}"
    html_body = "<p>" + html.escape(html.unescape(body)).replace("\n", "<br>") + "</p>"

    try:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        from_name = settings.smtp_from_name or "FarmVeda"
        msg["From"] = f"{from_name} <{settings.smtp_from}>"
        msg["To"] = to_email
        msg.attach(MIMEText(plain_text, "plain"))
        msg.attach(MIMEText(html_body, "html"))

        with smtplib.SMTP(settings.smtp_host, settings.smtp_port) as server:
            server.starttls()
            server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(msg)

        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SENT)
    except smtplib.SMTPAuthenticationError:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error="SMTP authentication failed: check SMTP_USER and SMTP_PASSWORD.")
    except smtplib.SMTPConnectError:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error="Could not connect to SMTP server: check SMTP_HOST and SMTP_PORT.")
    except smtplib.SMTPRecipientsRefused:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error="Recipient email address was refused by SMTP server.")
    except Exception as exc:
        text = str(exc)
        if "403" in text or "Forbidden" in text:
            return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error="SMTP server rejected the sender: verify SMTP_FROM is authorized.")
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error=text)


def _delivery_channels_for(prefs: Optional[Any]) -> list[str]:
    """Resolve the enabled delivery channels for a user's preferences."""
    if prefs is None:
        return [CHANNEL_IN_APP, CHANNEL_WEB_PUSH]
    channels: list[str] = []
    if getattr(prefs, "webpush_enabled", False):
        channels.append(CHANNEL_WEB_PUSH)
    if getattr(prefs, "sms_enabled", False):
        channels.append(CHANNEL_SMS)
    if getattr(prefs, "email_enabled", False):
        channels.append(CHANNEL_EMAIL)
    if getattr(prefs, "in_app_enabled", True):
        channels.append(CHANNEL_IN_APP)
    return channels or [CHANNEL_IN_APP]


def deliver_notification(
    db: Session,
    notification: Notification,
    user: Any,
    channels: Optional[list[str]] = None,
) -> list[DeliveryResult]:
    """Deliver a notification across the requested channels.

    Writes a NotificationDelivery row per channel. Never raises: failures are
    recorded so the alert engine can continue regardless of provider issues.
    """
    if channels is None:
        prefs = getattr(user, "notification_preferences", None)
        channels = _delivery_channels_for(prefs)

    results: list[DeliveryResult] = []
    data: dict[str, Any] = {}
    try:
        data = json.loads(notification.data or "{}")
    except Exception:
        data = {}

    title = notification.title
    body = notification.body

    for channel in channels:
        if channel == CHANNEL_WEB_PUSH:
            subs = list(db.scalars(select(PushSubscription).where(PushSubscription.user_id == user.id)))
            if not subs:
                results.append(DeliveryResult(CHANNEL_WEB_PUSH, DELIVERY_STATUS_SKIPPED, error="no push subscriptions"))
                continue
            sent_any = False
            last_error: Optional[str] = None
            for sub in subs:
                res = _deliver_web_push(sub, title, body, data)
                results.append(res)
                if res.status == DELIVERY_STATUS_SENT:
                    sent_any = True
                elif res.error:
                    last_error = res.error
            status = (
                DELIVERY_STATUS_SENT
                if sent_any
                else (DELIVERY_STATUS_FAILED if last_error else DELIVERY_STATUS_SKIPPED)
            )
            results.append(
                DeliveryResult(CHANNEL_WEB_PUSH, status, error=None if sent_any else last_error)
            )
        elif channel == CHANNEL_SMS:
            results.append(_deliver_sms(title, body, getattr(user, "mobile_number", "") or ""))
        elif channel == CHANNEL_EMAIL:
            results.append(_deliver_email(title, body, getattr(user, "email", "") or ""))
        elif channel == CHANNEL_IN_APP:
            # in_app is satisfied by the persisted Notification record itself
            results.append(DeliveryResult(CHANNEL_IN_APP, DELIVERY_STATUS_SENT))
        else:
            results.append(DeliveryResult(channel, DELIVERY_STATUS_SKIPPED, error=f"unknown channel {channel}"))

    # persist delivery rows
    for res in results:
        try:
            db.add(
                NotificationDelivery(
                    id=str(uuid4()),
                    notification_id=notification.id,
                    channel=res.channel,
                    status=res.status,
                    provider_message_id=res.provider_message_id,
                    error=res.error,
                )
            )
        except Exception as exc:
            log.warning("Failed to persist delivery row for channel %s: %s", res.channel, exc)

    try:
        db.flush()
    except Exception as exc:
        log.warning("Failed to flush delivery rows: %s", exc)

    return results
