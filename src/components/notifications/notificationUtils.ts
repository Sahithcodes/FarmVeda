import type { TranslationKey } from '../../i18n/translations';

export type TranslateFn = (
  key: TranslationKey,
  fallback?: string,
  params?: Record<string, string | number>,
) => string;

export interface DeliveryLike {
  id: string;
  channel: string;
  status: string;
  error?: string | null;
  provider_message_id?: string | null;
}

export function channelLabel(channel: string, t?: TranslateFn): string {
  switch (channel) {
    case 'sms':
      return t ? t('channelSmsWord') : 'SMS';
    case 'email':
      return t ? t('channelEmailWord') : 'Email';
    case 'web_push':
      return t ? t('channelWebPushWord') : 'Web push';
    case 'in_app':
      return t ? t('channelInAppWord') : 'In-app';
    default:
      return channel;
  }
}

/** Normalise a phone input the way the backend does. Returns "" for empty,
 * the normalised +number, or null when the input is not a plausible number. */
export function normalizeMobileInput(value: string): string | null {
  const raw = (value || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  const repeated = (s: string) => s.length > 0 && [...s].every((c) => c === s[0]);
  if (raw.startsWith('+')) {
    return digits.length >= 7 && digits.length <= 15 && !repeated(digits) ? `+${digits}` : null;
  }
  if (digits.length === 10 && !repeated(digits)) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith('0') && !repeated(digits.slice(1))) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91') && !repeated(digits.slice(2))) return `+${digits}`;
  return null;
}

/** Plain-language explanation of a delivery attempt for end users. */
export function deliveryReason(delivery: DeliveryLike, t?: TranslateFn): string {
  const error = (delivery.error || '').trim();
  const twilioStatus = (delivery as any).twilio_status?.toLowerCase();

  // Show Twilio status if available
  if (twilioStatus) {
    if (twilioStatus === 'delivered') return t ? t('deliveryDeliveredWord') : 'Delivered';
    if (twilioStatus === 'sent' || twilioStatus === 'queued') return t ? t('deliverySentWord') : 'Sent';
    if (twilioStatus === 'failed' || twilioStatus === 'undelivered') {
      const twilioError = (delivery as any).twilio_error_message || (delivery as any).twilio_error_code || 'Unknown Twilio error';
      return t ? t('deliveryTwilioFailedText', undefined, { error: twilioError }) : `Twilio failed: ${twilioError}`;
    }
    if (twilioStatus === 'sending' || twilioStatus === 'accepted') {
      return t ? t('deliverySendingWord') : 'Sending...';
    }
  }

  if (delivery.status === 'sent') return t ? t('deliveryDeliveredWord') : 'Delivered';
  const lower = error.toLowerCase();
  if (lower.includes('403') || lower.includes('forbidden') || lower.includes('rejected the sender')) {
    return t ? t('deliveryEmailSenderRejectedText') : 'Email provider rejected the sender — verify the sender address in SendGrid (Single Sender Verification / domain authentication).';
  }
  if (lower.includes('401') || lower.includes('unauthorized')) {
    return t ? t('deliveryEmailKeyRejectedText') : 'Email provider rejected the API key — check the SendGrid API key on the server.';
  }
  if (lower.includes('unverified') || lower.includes('21608')) {
    return t ? t('deliveryTwilioUnverifiedText') : 'Twilio trial account: this number is not verified. Verify it in the Twilio console or upgrade the account.';
  }
  if (lower.includes('no mobile number')) {
    return t ? t('deliveryNoMobileText') : 'No mobile number on your profile — add one above to receive SMS alerts.';
  }
  if (lower.includes('invalid mobile number')) {
    return t ? t('deliveryInvalidMobileText') : 'The mobile number on your profile is not valid — update it to +91XXXXXXXXXX format.';
  }
  if (lower.includes('twilio credentials not configured')) {
    return t ? t('deliverySmsNotConfiguredText') : 'SMS provider is not configured on the server.';
  }
  if (lower.includes('sendgrid api key not configured')) {
    return t ? t('deliveryEmailKeyNotConfiguredText') : 'Email provider API key is not configured on the server.';
  }
  if (lower.includes('sendgrid sender not configured')) {
    return t ? t('deliveryEmailSenderNotConfiguredText') : 'Email sender address is not configured on the server.';
  }
  if (lower.includes('no push subscriptions')) {
    return t ? t('deliveryNoPushText') : 'No browser push subscription on this device — enable push notifications in the browser.';
  }
  if (lower.includes('not configured')) {
    return t ? t('deliveryChannelNotConfiguredText') : 'This channel is not configured on the server.';
  }
  if (error) return error;
  if (delivery.status === 'skipped') return t ? t('deliveryNotSentWord') : 'Not sent';
  return t ? t('deliveryFailedWord') : 'Failed';
}
