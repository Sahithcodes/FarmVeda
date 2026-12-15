import React, { useState, useEffect, useCallback } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { apiClient } from '../../services/apiClient';
import {
  Wifi, RefreshCw, BellOff, Bell, X, CheckCircle2, AlertTriangle, Play,
} from 'lucide-react';

const VAPID_APPLICATION_SERVER_KEY_URL = '/api/v1/notifications/vapid-public-key';

export const PushSubscriptionManager: React.FC = () => {
  const { t } = useLanguage();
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
      setError(err?.message || t('pushLoadFailedText'));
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
    setStatus(t('pushRequestingPermissionText'));
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await registration.update();

      const { public_key } = await apiClient.getVapidPublicKey();
      if (!public_key) {
        throw new Error(t('vapidMissingText'));
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        throw new Error(t('pushPermissionDeniedText'));
      }

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(public_key),
      });

      const subJson = subscription.toJSON();
      const endpoint = subJson.endpoint;
      if (!endpoint) throw new Error(t('pushEndpointMissingText'));
      const keys = subJson.keys || {};
      await apiClient.subscribePush({
        endpoint,
        p256dh: keys.p256dh || '',
        auth: keys.auth || '',
      });

      await load();
      setSubscribed(true);
      setStatus(t('pushSubscribedText'));
    } catch (err: any) {
      setError(err?.message || t('pushSubscribeFailedText'));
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
      setStatus(t('pushUnsubscribedText'));
    } catch (err: any) {
      setError(err?.message || t('pushUnsubscribeFailedText'));
    } finally {
      setStatus(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-[#0B1713] text-[#F4F8F5] min-h-[300px] flex flex-col items-center justify-center p-6">
        <RefreshCw className="w-8 h-8 text-[#64D995] animate-spin mb-3" />
        <p className="text-xs text-[#A9BDB1]">{t('pushLoadingText')}</p>
      </div>
    );
  }

  return (
    <section className="fv-dark-surface bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-[#F4F8F5] flex items-center gap-2">
            <Wifi className="w-6 h-6 text-[#64D995]" />
            {t('webPushTitle')}
          </h2>
          <p className="text-xs text-[#A9BDB1] mt-1">
            {t('webPushSubtitle')}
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
          <div className="text-sm font-medium text-[#F4F8F5] mb-1">{t('pushNotSupportedTitle')}</div>
          <p className="text-xs text-[#A9BDB1]">
            {t('pushNotSupportedText')}
          </p>
        </div>
      )}

      {supported && (
        <div className="space-y-4">
          {!subscribed && (
            <button
              onClick={subscribe}
              disabled={status === t('pushRequestingPermissionText')}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold text-white bg-[#2E8B57] hover:bg-[#1F6B41] disabled:opacity-60 transition-colors"
            >
              <Play className="w-4 h-4" />
              {status === t('pushRequestingPermissionText') ? t('subscribingWordLabel') : t('subscribePushAlertsLabel')}
            </button>
          )}
          {subscribed && (
            <div className="flex items-center justify-between bg-[#10251F]/50 rounded-xl p-3 border border-[#244D3F]/50">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#64D995]" />
                <span className="text-sm text-[#F4F8F5] font-medium">{t('pushAlertsEnabledText')}</span>
              </div>
              <span className="text-[10px] text-[#64D995] font-bold">{t('activeWordLabel')}</span>
            </div>
          )}
          <div>
            <h3 className="text-xs font-bold text-[#A9BDB1] uppercase tracking-wider mb-2">{t('registeredSubscriptionsTitle')}</h3>
            {subscriptions.length === 0 ? (
              <p className="text-xs text-[#A9BDB1]/60">{t('noPushSubscriptionsText')}</p>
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
                      title={t('unsubscribeTitleLabel')}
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
