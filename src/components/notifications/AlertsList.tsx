import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiClient } from '../../services/apiClient';
import {
  Bell, Clock, X, CheckCircle2, RefreshCw, ChevronRight, ChevronDown, AlertCircle, Archive,
} from 'lucide-react';
import { channelLabel, deliveryReason, type DeliveryLike, type TranslateFn } from './notificationUtils';
import { useLanguage } from '../../i18n/LanguageContext';

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  channel: string;
  type: string;
  priority: string;
  data: string | null;
  read: boolean;
  resolved: boolean;
  resolved_at: string | null;
  created_at: string;
}

const PRIORITY_STYLE: Record<string, { color: string; bg: string }> = {
  urgent: { color: '#E45B5B', bg: '#E45B5B/10' },
  high: { color: '#F4B740', bg: '#F4B740/10' },
  normal: { color: '#64D995', bg: '#64D995/10' },
  low: { color: '#A9BDB1', bg: '#A9BDB1/10' },
};

const CONDITION_BY_TYPE: Record<string, string> = {
  moisture_low: 'low_moisture',
  moisture_critical: 'critical_moisture',
  moisture_decline: 'rapid_decline',
  ml_irrigation: 'ml_irrigation_probability',
  stale_sensor: 'stale_sensor',
  temperature_low: 'temperature_low',
  temperature_high: 'temperature_high',
};

interface AlertPayload {
  condition?: string;
  measured_value?: number | null;
  configured_threshold?: number | null;
  start_moisture?: number | null;
  end_moisture?: number | null;
  window_hours?: number | null;
  field_id?: string;
  [key: string]: unknown;
}

// Extend DeliveryLike to include Twilio status fields
interface DeliveryWithTwilio extends DeliveryLike {
  provider_message_id?: string | null;
  twilio_status?: string;
  twilio_error_code?: string | null;
  twilio_error_message?: string | null;
  date_sent?: string | null;
  date_updated?: string | null;
}

function parseAlertData(raw: string | null): AlertPayload {
  try {
    return JSON.parse(raw || '{}') as AlertPayload;
  } catch {
    return {};
  }
}

function fmt1(v: number | null | undefined): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '—';
}

function localizedAlert(n: NotificationItem, t: TranslateFn): { title: string; body: string } {
  const data = parseAlertData(n.data);
  const condition = data.condition || CONDITION_BY_TYPE[n.type] || '';
  const params = {
    value: fmt1(data.measured_value),
    threshold: fmt1(data.configured_threshold),
  };
  switch (condition) {
    case 'low_moisture':
      return { title: t('alertLowMoistureTitle'), body: t('alertLowMoistureBody', undefined, params) };
    case 'critical_moisture':
      return { title: t('alertCriticalMoistureTitle'), body: t('alertCriticalMoistureBody', undefined, params) };
    case 'rapid_decline': {
      const drop = typeof data.start_moisture === 'number' && typeof data.end_moisture === 'number'
        ? (data.start_moisture - data.end_moisture).toFixed(1)
        : '—';
      return {
        title: t('alertRapidDeclineTitle'),
        body: t('alertRapidDeclineBody', undefined, {
          drop,
          hours: fmt1(data.window_hours),
          from: fmt1(data.start_moisture),
          to: fmt1(data.end_moisture),
        }),
      };
    }
    case 'ml_irrigation_probability': {
      const pct = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v * 100)) : '—');
      return {
        title: t('alertMlIrrigationTitle'),
        body: t('alertMlIrrigationBody', undefined, { value: pct(data.measured_value), threshold: pct(data.configured_threshold) }),
      };
    }
    case 'stale_sensor': {
      const mins = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v)) : '—');
      return {
        title: t('alertStaleSensorTitle'),
        body: t('alertStaleSensorBody', undefined, { value: mins(data.measured_value), threshold: mins(data.configured_threshold) }),
      };
    }
    case 'temperature_low':
      return { title: t('alertTempLowTitle'), body: t('alertTempLowBody', undefined, params) };
    case 'temperature_high':
      return { title: t('alertTempHighTitle'), body: t('alertTempHighBody', undefined, params) };
    default:
      return { title: n.title, body: n.body };
  }
}

function priorityWord(priority: string, t: TranslateFn): string {
  switch (priority) {
    case 'urgent': return t('priorityUrgentWord');
    case 'high': return t('priorityHighWord');
    case 'low': return t('priorityLowWord');
    default: return t('priorityNormalWord');
  }
}

export const AlertsList: React.FC<{ farmId?: string; fieldId?: string }> = ({ farmId, fieldId }) => {
  const { t, locale } = useLanguage();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [resolvedCount, setResolvedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deliveriesById, setDeliveriesById] = useState<Record<string, DeliveryLike[]>>({});
  const [deliveriesLoadingId, setDeliveriesLoadingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      if (!farmId || !fieldId) {
        setNotifications([]);
        const count = await apiClient.getUnreadNotificationCount();
        setUnreadCount(count.unread_count);
        setResolvedCount(0);
        return;
      }
      const [list, count] = await Promise.all([
        apiClient.request<NotificationItem[]>(`/farms/${encodeURIComponent(farmId)}/fields/${encodeURIComponent(fieldId)}/alerts`, {}),
        apiClient.getUnreadNotificationCount(),
      ]);
      setNotifications(list);
      setUnreadCount(count.unread_count);
      setResolvedCount(list.filter((n) => n.resolved).length);
    } catch (err: any) {
      setError(err?.message || t('unableLoadAlertsText'));
    } finally {
      setLoading(false);
    }
  }, [farmId, fieldId]);

  useEffect(() => { load(); }, [load]);

  const markRead = async (id: string) => {
    try {
      await apiClient.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (err: any) {
      setError(err?.message || t('failedMarkReadText'));
    }
  };

  const markResolved = async (id: string) => {
    try {
      await apiClient.markNotificationResolved(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, resolved: true, resolved_at: new Date().toISOString() } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
      setResolvedCount((c) => c + 1);
    } catch (err: any) {
      setError(err?.message || t('failedResolveAlertText'));
    }
  };

  const toggleDeliveries = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (deliveriesById[id]) return;
    setDeliveriesLoadingId(id);
    try {
      const rows = await apiClient.listNotificationDeliveries(id);
      setDeliveriesById((prev) => ({ ...prev, [id]: rows }));

      // For SMS deliveries, check Twilio status
      const smsRows = rows.filter((r) => r.channel === 'sms' && r.provider_message_id);
      if (smsRows.length > 0) {
        // Poll Twilio status for each SMS delivery
        for (const smsRow of smsRows) {
          if (smsRow.provider_message_id) {
            try {
              const status = await apiClient.checkSmsDeliveryStatus(smsRow.id);
              // Update the delivery with Twilio status
              setDeliveriesById((prev) => ({
                ...prev,
                [id]: prev[id].map((d) =>
                  d.id === smsRow.id
                    ? { ...d, twilio_status: status.twilio_status, twilio_error_code: status.twilio_error_code, twilio_error_message: status.twilio_error_message, date_sent: status.date_sent, date_updated: status.date_updated, error: status.error || d.error }
                    : d
                ),
              }));
            } catch {
              // Ignore errors, keep original delivery
            }
          }
        }
      }
    } catch (err: any) {
      setDeliveriesById((prev) => ({ ...prev, [id]: [] }));
      setError(err?.message || t('failedLoadDeliveryText'));
    } finally {
      setDeliveriesLoadingId(null);
    }
  };

  const severityColor = (p: string) => PRIORITY_STYLE[p] ?? PRIORITY_STYLE.normal;

  if (loading) {
    return (
      <div className="bg-[#0B1713] text-[#F4F8F5] min-h-[300px] flex flex-col items-center justify-center p-6">
        <RefreshCw className="w-8 h-8 text-[#64D995] animate-spin mb-3" />
        <p className="text-xs text-[#A9BDB1]">{t('loadingAlertsLabel')}</p>
      </div>
    );
  }

  const totalCount = notifications.length;
  const activeCount = totalCount - resolvedCount;

  return (
    <section className="fv-dark-surface bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-[#F4F8F5] flex items-center gap-2">
            <Bell className="w-6 h-6 text-[#64D995]" />
            {t('alertsTitleWord')}
          </h2>
          <p className="text-xs text-[#A9BDB1] mt-1">
            {t('alertsIntroText')}
          </p>
        </div>
        <div className="flex gap-2">
          {unreadCount > 0 && (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-white bg-[#E45B5B]">
              {t('unreadCountLabel', undefined, { n: unreadCount })}
            </span>
          )}
          {resolvedCount > 0 && (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-[#F4F8F5] bg-[#64D995]/20 border border-[#64D995]/40">
              {t('resolvedCountLabel', undefined, { n: resolvedCount })}
            </span>
          )}
        </div>
      </div>

      {/* Alert Counts Dashboard */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-2">
        <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
          <div className="text-[10px] text-[#A9BDB1] font-bold uppercase mb-1">{t('totalWordLabel')}</div>
          <div className="text-lg font-black text-[#F4F8F5]">{totalCount}</div>
        </div>
        <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
          <div className="text-[10px] text-[#A9BDB1] font-bold uppercase mb-1">{t('activeWordLabel')}</div>
          <div className="text-lg font-black text-[#64D995]">{activeCount}</div>
        </div>
        <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
          <div className="text-[10px] text-[#A9BDB1] font-bold uppercase mb-1">{t('resolvedWordLabel')}</div>
          <div className="text-lg font-black text-[#A9BDB1]">{resolvedCount}</div>
        </div>
      </div>

      {error && (
        <div className="text-[10px] text-[#E45B5B] font-medium">{error}</div>
      )}

      <div className="space-y-3">
        {notifications.length === 0 ? (
          <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
            <Bell className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
            <p className="text-sm text-[#A9BDB1]">{t('noAlertsText')}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {notifications.map((n) => {
              const style = severityColor(n.priority);
              const payload = parseAlertData(n.data);
              const fieldId = payload.field_id || '';
              const alertText = localizedAlert(n, t);
              const typeTitleKey = (Object.keys(CONDITION_BY_TYPE).find((k) => CONDITION_BY_TYPE[k] === (payload.condition || CONDITION_BY_TYPE[n.type] || '')) || '');
              return (
                <React.Fragment key={n.id}>
                <div
                  className={`flex items-center justify-between bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50 transition-colors ${n.read ? 'bg-[#10251F]/20' : 'border-[#64D995]/30'} ${n.resolved ? 'opacity-60' : ''}`}
                  onClick={() => !n.read && !n.resolved && markRead(n.id)}
                >
                  <div className="flex items-center gap-3 flex-1">
                    <div className={`w-2 h-2 rounded-full ${style.color}`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium text-[#F4F8F5] truncate">{alertText.title}</span>
                        {!n.read && !n.resolved && <span className="w-1.5 h-1.5 rounded-full bg-[#64D995]" />}
                        {n.resolved && <span className="w-1.5 h-1.5 rounded-full bg-[#A9BDB1]"><Archive className="w-2 h-2" /></span>}
                      </div>
                      <div className="text-[10px] text-[#A9BDB1] truncate max-w-[260px]">{alertText.body}</div>
                      <div className="flex items-center gap-2 mt-2 text-[9px]">
                        <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${style.bg} ${style.color}`}>{priorityWord(n.priority, t)}</span>
                        <span className="text-[#A9BDB1]/70">{alertText.title !== n.title || typeTitleKey ? alertText.title : n.type}</span>
                        {fieldId && <span className="text-[#A9BDB1]/50">· {fieldId.slice(0, 6)}</span>}
                        <span className="text-[#A9BDB1]/50">{new Date(n.created_at).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {!n.read && !n.resolved && (
                      <button onClick={(e) => { e.stopPropagation(); markRead(n.id); }} className="p-1.5 rounded text-[#64D995] hover:bg-[#17332A] transition-colors" title={t('markReadLabel')}>
                        <CheckCircle2 className="w-3 h-3" />
                      </button>
                    )}
                    {!n.resolved && (
                      <button onClick={(e) => { e.stopPropagation(); markResolved(n.id); }} className="p-1.5 rounded text-[#F4B740] hover:bg-[#17332A] transition-colors" title={t('resolveLabel')}>
                        <AlertCircle className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); toggleDeliveries(n.id); }}
                      className="p-1.5 rounded text-[#A9BDB1]/60 hover:text-[#F4F8F5] hover:bg-[#17332A] transition-colors"
                      title={t('deliveryStatusTitle')}
                      aria-expanded={expandedId === n.id}
                    >
                      {expandedId === n.id ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
                {expandedId === n.id && (
                  <div className="bg-[#10251F]/30 rounded-2xl px-4 py-3 border border-[#244D3F]/60 space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#A9BDB1]">{t('deliveryStatusTitle')}</div>
                    {deliveriesLoadingId === n.id && !deliveriesById[n.id] ? (
                      <p className="text-[11px] text-[#A9BDB1]">{t('loadingDeliveryStatusText')}</p>
                    ) : (deliveriesById[n.id]?.length ?? 0) === 0 ? (
                      <p className="text-[11px] text-[#A9BDB1]">{t('noDeliveryAttemptsText')}</p>
                    ) : (
                      deliveriesById[n.id].map((delivery) => (
                        <div key={delivery.channel} className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="font-bold text-[#F4F8F5] w-16">{channelLabel(delivery.channel, t)}</span>
                          <span className={`px-1.5 py-0.5 rounded font-bold ${
                            delivery.status === 'sent'
                              ? 'bg-[#64D995]/15 text-[#64D995] border border-[#64D995]/30'
                              : delivery.status === 'failed'
                                ? 'bg-[#E45B5B]/15 text-[#E45B5B] border border-[#E45B5B]/30'
                                : 'bg-[#F4B740]/15 text-[#F4B740] border border-[#F4B740]/30'
                          }`}>
                            {delivery.status === 'sent' ? t('deliveryDeliveredWord') : delivery.status === 'skipped' ? t('deliveryNotSentWord') : t('deliveryFailedWord')}
                          </span>
                          <span className="text-[#A9BDB1]">{deliveryReason(delivery, t)}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
