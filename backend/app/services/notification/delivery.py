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
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SKIPPED, error="no destination number")
    try:
        from twilio.base.exceptions import TwilioRestException  # type: ignore
        from twilio.rest import Client  # type: ignore
    except Exception as exc:
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SKIPPED, error=f"twilio not installed: {exc}")
    if not (settings.twilio_account_sid and settings.twilio_auth_token and settings.twilio_from_number):
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SKIPPED, error="twilio credentials not configured")
    try:
        client = Client(settings.twilio_account_sid, settings.twilio_auth_token)
        message = client.messages.create(body=f"{title}\n{body}", from_=settings.twilio_from_number, to=to_number)
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_SENT, provider_message_id=message.sid)
    except TwilioRestException as exc:
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_FAILED, error=str(exc))
    except Exception as exc:
        return DeliveryResult(CHANNEL_SMS, DELIVERY_STATUS_FAILED, error=str(exc))


# --- Channel: email (SendGrid) ---

def _deliver_email(title: str, body: str, to_email: str) -> DeliveryResult:
    if not to_email:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error="no destination email")
    try:
        from sendgrid import SendGridAPIClient  # type: ignore
        from sendgrid.helpers.mail import Mail  # type: ignore
    except Exception as exc:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error=f"sendgrid not installed: {exc}")
    if not settings.sendgrid_api_key:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SKIPPED, error="sendgrid api key not configured")
    try:
        mail = Mail(
            from_email=(settings.sendgrid_from_email, settings.sendgrid_from_name),
            to_emails=to_email,
            subject=title,
            html_content=f"<p>{body}</p>",
        )
        sg = SendGridAPIClient(settings.sendgrid_api_key)
        resp = sg.send(mail)
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_SENT, provider_message_id=str(getattr(resp, "status_code", "")))
    except Exception as exc:
        return DeliveryResult(CHANNEL_EMAIL, DELIVERY_STATUS_FAILED, error=str(exc))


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
