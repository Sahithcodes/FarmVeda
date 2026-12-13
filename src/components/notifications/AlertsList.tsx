import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../services/apiClient';
import {
  Bell, Clock, X, CheckCircle2, RefreshCw, ChevronRight,
} from 'lucide-react';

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

export const AlertsList: React.FC<{ farmId?: string; fieldId?: string }> = ({ farmId, fieldId }) => {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      if (!farmId || !fieldId) {
        setNotifications([]);
        const count = await apiClient.getUnreadNotificationCount();
        setUnreadCount(count.unread_count);
        return;
      }
      const [list, count] = await Promise.all([
        apiClient.request<NotificationItem[]>(`/farms/${encodeURIComponent(farmId)}/fields/${encodeURIComponent(fieldId)}/alerts`, {}),
        apiClient.getUnreadNotificationCount(),
      ]);
      setNotifications(list);
      setUnreadCount(count.unread_count);
    } catch (err: any) {
      setError(err?.message || 'Unable to load alerts.');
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
      setError(err?.message || 'Failed to mark alert as read.');
    }
  };

  const severityColor = (p: string) => PRIORITY_STYLE[p] ?? PRIORITY_STYLE.normal;

  if (loading) {
    return (
      <div className="bg-[#0B1713] text-[#F4F8F5] min-h-[300px] flex flex-col items-center justify-center p-6">
        <RefreshCw className="w-8 h-8 text-[#64D995] animate-spin mb-3" />
        <p className="text-xs text-[#A9BDB1]">Loading alerts…</p>
      </div>
    );
  }

  return (
    <section className="fv-dark-surface bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-[#F4F8F5] flex items-center gap-2">
            <Bell className="w-6 h-6 text-[#64D995]" />
            Alerts
          </h2>
          <p className="text-xs text-[#A9BDB1] mt-1">
            Rule-based and ML-driven alerts for drought risk, over-watering, and sensor failure.
          </p>
        </div>
        {unreadCount > 0 && (
          <span className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-white bg-[#E45B5B]">
            {unreadCount} unread
          </span>
        )}
      </div>

      {error && (
        <div className="text-[10px] text-[#E45B5B] font-medium">{error}</div>
      )}

      <div className="space-y-3">
        {notifications.length === 0 ? (
          <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
            <Bell className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
            <p className="text-sm text-[#A9BDB1]">No alerts tracked yet. Alerts are generated when sensor readings cross configured field thresholds.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {notifications.map((n) => {
              const style = severityColor(n.priority);
              let fieldId = '';
              try {
                const d = JSON.parse(n.data || '{}');
                fieldId = d.field_id || '';
              } catch {}
              return (
                <div
                  key={n.id}
                  className={`flex items-center justify-between bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50 transition-colors ${n.read ? 'bg-[#10251F]/20' : 'border-[#64D995]/30'}`}
                  onClick={() => !n.read && markRead(n.id)}
                >
                  <div className="flex items-center gap-3 flex-1">
                    <div className={`w-2 h-2 rounded-full ${style.color}`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium text-[#F4F8F5] truncate">{n.title}</span>
                        {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[#64D995]" />}
                      </div>
                      <div className="text-[10px] text-[#A9BDB1] truncate max-w-[260px]">{n.body}</div>
                      <div className="flex items-center gap-2 mt-2 text-[9px]">
                        <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${style.bg} ${style.color}`}>{n.priority}</span>
                        <span className="text-[#A9BDB1]/70">{n.type}</span>
                        {fieldId && <span className="text-[#A9BDB1]/50">· {fieldId.slice(0, 6)}</span>}
                        <span className="text-[#A9BDB1]/50">{new Date(n.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!n.read && (
                      <button onClick={(e) => { e.stopPropagation(); markRead(n.id); }} className="p-1.5 rounded text-[#64D995] hover:bg-[#17332A] transition-colors" title="Mark read">
                        <CheckCircle2 className="w-3 h-3" />
                      </button>
                    )}
                    <button className="p-1.5 rounded text-[#A9BDB1]/60 hover:text-[#F4F8F5] hover:bg-[#17332A] transition-colors" title="Details">
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
