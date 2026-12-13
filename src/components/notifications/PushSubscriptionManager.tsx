import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../services/apiClient';
import {
  Wifi, RefreshCw, BellOff, Bell, X, CheckCircle2, AlertTriangle, Play,
} from 'lucide-react';

const VAPID_APPLICATION_SERVER_KEY_URL = '/api/v1/notifications/vapid-public-key';

export const PushSubscriptionManager: React.FC = () => {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [subscriptions, setSubscriptions] = useState<Array<{ id: string; endpoint: string; created_at: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const swSupported = typeof window !== 'undefined'
        && 'serviceWorker' in navigator
        && 'PushManager' in window;
      setSupported(swSupported);
      if (!swSupported) {
        setSubscribed(false);
        return;
      }
      const subs = await apiClient.listPushSubscriptions();
      setSubscriptions(subs);
      setSubscribed(subs.length > 0);
    } catch (err: any) {
      setError(err?.message || 'Unable to load push subscriptions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const urlBase64ToUint8Array = (base64String: string) => {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = window.atob(base64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  };

  const subscribe = async () => {
    if (!supported) return;
    setError(null);
    setStatus('Requesting permission…');
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await registration.update();

      const { public_key } = await apiClient.getVapidPublicKey();
      if (!public_key) {
        throw new Error('VAPID public key not configured on the backend.');
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        throw new Error('Notification permission was not granted.');
      }

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(public_key),
      });

      const subJson = subscription.toJSON();
      const endpoint = subJson.endpoint;
      if (!endpoint) throw new Error('Push subscription endpoint is missing.');
      const keys = subJson.keys || {};
      await apiClient.subscribePush({
        endpoint,
        p256dh: keys.p256dh || '',
        auth: keys.auth || '',
      });

      await load();
      setSubscribed(true);
      setStatus('Subscribed to push notifications.');
    } catch (err: any) {
      setError(err?.message || 'Failed to subscribe to push notifications.');
      setStatus(null);
    } finally {
      setStatus(null);
    }
  };

  const unsubscribe = async (endpoint: string) => {
    setError(null);
    try {
      await apiClient.unsubscribePush(endpoint);
      await load();
      setStatus('Unsubscribed from push notifications.');
    } catch (err: any) {
      setError(err?.message || 'Failed to unsubscribe.');
    } finally {
      setStatus(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-[#0B1713] text-[#F4F8F5] min-h-[300px] flex flex-col items-center justify-center p-6">
        <RefreshCw className="w-8 h-8 text-[#64D995] animate-spin mb-3" />
        <p className="text-xs text-[#A9BDB1]">Loading push subscription status…</p>
      </div>
    );
  }

  return (
    <section className="fv-dark-surface bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-[#F4F8F5] flex items-center gap-2">
            <Wifi className="w-6 h-6 text-[#64D995]" />
            Web Push Notifications
          </h2>
          <p className="text-xs text-[#A9BDB1] mt-1">
            Receive alerts on Android Chrome via the browser Push API — no native app required.
          </p>
        </div>
        {error && (
          <div className="flex items-center gap-1 text-[10px] text-[#E45B5B]">
            <AlertTriangle className="w-3 h-3" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {supported === false && (
        <div className="bg-[#10251F] rounded-2xl p-6 text-center border border-[#244D3F]">
          <BellOff className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
          <div className="text-sm font-medium text-[#F4F8F5] mb-1">Push notifications not supported</div>
          <p className="text-xs text-[#A9BDB1]">
            Your browser or device does not support the Push API or service workers. Use in-app, SMS, or email instead.
          </p>
        </div>
      )}

      {supported && (
        <div className="space-y-4">
          {!subscribed && (
            <button
              onClick={subscribe}
              disabled={status === 'Requesting permission…'}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold text-white bg-[#2E8B57] hover:bg-[#1F6B41] disabled:opacity-60 transition-colors"
            >
              <Play className="w-4 h-4" />
              {status === 'Requesting permission…' ? 'Subscribing…' : 'Subscribe to Push Alerts'}
            </button>
          )}
          {subscribed && (
            <div className="flex items-center justify-between bg-[#10251F]/50 rounded-xl p-3 border border-[#244D3F]/50">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#64D995]" />
                <span className="text-sm text-[#F4F8F5] font-medium">Push alerts enabled</span>
              </div>
              <span className="text-[10px] text-[#64D995] font-bold">Active</span>
            </div>
          )}
          <div>
            <h3 className="text-xs font-bold text-[#A9BDB1] uppercase tracking-wider mb-2">Registered Subscriptions</h3>
            {subscriptions.length === 0 ? (
              <p className="text-xs text-[#A9BDB1]/60">No push subscriptions registered.</p>
            ) : (
              <div className="space-y-2">
                {subscriptions.map((sub) => (
                  <div key={sub.id} className="flex items-center justify-between bg-[#10251F]/40 rounded-xl p-3 border border-[#244D3F]/40">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded bg-[#2E8B57]/20 flex items-center justify-center text-[9px] text-[#64D995] font-mono">
                        {sub.id.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="text-xs text-[#F4F8F5] truncate max-w-[200px]">{sub.endpoint}</div>
                    </div>
                    <button
                      onClick={() => unsubscribe(sub.endpoint)}
                      className="p-1.5 rounded text-[#A9BDB1] hover:text-[#E45B5B] hover:bg-[#E45B5B]/10 transition-colors"
                      title="Unsubscribe"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          {status && (
            <div className="flex items-center gap-2 text-[10px] text-[#64D995]">
              <CheckCircle2 className="w-3 h-3" />
              <span>{status}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
