import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../services/apiClient';
import {
  Mail, Smartphone, Bell, Wifi, ShieldCheck, RefreshCw, Save, Send,
} from 'lucide-react';
import { deliveryReason, normalizeMobileInput } from './notificationUtils';
import { useLanguage } from '../../i18n/LanguageContext';

interface NotificationPreference {
  email_enabled: boolean;
  sms_enabled: boolean;
  webpush_enabled: boolean;
  in_app_enabled: boolean;
  irrigation_alerts: boolean;
  weather_alerts: boolean;
  threshold_alerts: boolean;
  updated_at: string;
}

type PrefKey = keyof NotificationPreference;

interface PrefItem {
  key: PrefKey;
  label: string;
  desc: string;
  icon: React.ElementType;
}

export const NotificationPreferences: React.FC = () => {
  const { t } = useLanguage();
  const [prefs, setPrefs] = useState<NotificationPreference | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [mobile, setMobile] = useState('');
  const [testBusy, setTestBusy] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [data, me] = await Promise.all([
        apiClient.getNotificationPreferences(),
        apiClient.getMe().catch(() => null),
      ]);
      setPrefs(data);
      setMobile(me?.mobile_number || '');
    } catch (err: any) {
      setError(err?.message || t('unableNotifPrefsText'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <div className="bg-[#0B1713] text-[#F4F8F5] min-h-[300px] flex flex-col items-center justify-center p-6">
        <RefreshCw className="w-8 h-8 text-[#64D995] animate-spin mb-3" />
        <p className="text-xs text-[#A9BDB1]">{t('loadingNotifPrefsText')}</p>
      </div>
    );
  }

  if (!prefs) {
    return (
      <div className="bg-[#17332A] rounded-3xl p-8 text-center border border-[#244D3F]">
        <p className="text-sm text-[#A9BDB1]">{t('unableNotifPrefsText')}</p>
      </div>
    );
  }

  const normalizedMobile = normalizeMobileInput(mobile);
  const smsNeedsNumber = !!prefs?.sms_enabled && normalizedMobile !== null && normalizedMobile !== '' ? false : !!prefs?.sms_enabled;

  const handleSave = async () => {
    if (!prefs) return;
    const normalized = normalizeMobileInput(mobile);
    if (mobile.trim() && normalized === null) {
      setError(t('invalidMobileSaveText'));
      return;
    }
    if (prefs.sms_enabled && !normalized) {
      setError(t('smsOnNoNumberSaveText'));
      return;
    }
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      if (mobile.trim() && normalized) {
        const updated = await apiClient.updateMe({ mobile_number: mobile.trim() });
        if (updated?.mobile_number) setMobile(updated.mobile_number);
      }
      await apiClient.updateNotificationPreferences({
        email_enabled: prefs.email_enabled,
        sms_enabled: prefs.sms_enabled,
        webpush_enabled: prefs.webpush_enabled,
        in_app_enabled: prefs.in_app_enabled,
        irrigation_alerts: prefs.irrigation_alerts,
        weather_alerts: prefs.weather_alerts,
        threshold_alerts: prefs.threshold_alerts,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err: any) {
      setError(err?.message || t('failedSaveNotifPrefsText'));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (key: PrefKey) => {
    setPrefs((p) => ({ ...p!, [key]: !p![key] }));
  };

  const sendTest = async (channel: 'email' | 'sms') => {
    setTestBusy(channel);
    setTestResult(null);
    try {
      const results = await apiClient.sendTestNotification({
        channels: [channel],
        title: t('testAlertTitleText'),
        body: t('testAlertBodyText'),
      });
      const result = results?.[0];
      const label = channel === 'email' ? t('channelEmailWord') : t('channelSmsWord');
      setTestResult(result ? `${label}: ${deliveryReason(result, t)}` : `${label}: ${t('noResultReturnedText')}`);
    } catch (err: any) {
      setTestResult(err?.message || t('failedSendTestText', undefined, { channel }));
    } finally {
      setTestBusy(null);
    }
  };

  const channelItems: PrefItem[] = [
    { key: 'webpush_enabled', label: t('prefWebPushLabel'), icon: Wifi, desc: t('prefWebPushDesc') },
    { key: 'sms_enabled', label: t('prefSmsLabel'), icon: Smartphone, desc: t('prefSmsDesc') },
    { key: 'email_enabled', label: t('prefEmailLabel'), icon: Mail, desc: t('prefEmailDesc') },
    { key: 'in_app_enabled', label: t('prefInAppLabel'), icon: Bell, desc: t('prefInAppDesc') },
  ];

  const toggleSwitch = (key: PrefKey, label: string, desc: string) => (
    <div className="flex items-center justify-between bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
      <div className="flex items-center gap-3">
        <div className="text-sm font-medium text-[#F4F8F5]">{label}</div>
        <div className="text-[10px] text-[#A9BDB1]">{desc}</div>
      </div>
      <button
        onClick={() => toggle(key)}
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#64D995] ${
          prefs[key] ? 'bg-[#64D995]' : 'bg-[#A9BDB1]/40'
        }`}
      >
        <span className={`inline-block h-4 w-4 rounded-full bg-white transform transition-transform ${
          prefs[key] ? 'translate-x-6' : 'translate-x-1'
        }`} />
      </button>
    </div>
  );

  return (
    <section className="fv-dark-surface bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-[#F4F8F5] flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#64D995]" />
            {t('notifPrefsTitle')}
          </h2>
          <p className="text-xs text-[#A9BDB1] mt-1">
            {t('notifPrefsSubtitle')}
          </p>
        </div>
        {error && <div className="text-[10px] text-[#E45B5B] font-medium">{error}</div>}
      </div>

      <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50 space-y-2">
        <label htmlFor="notif-mobile" className="text-sm font-medium text-[#F4F8F5] flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-[#64D995]" />
          {t('mobileForSmsLabel')}
        </label>
        <input
          id="notif-mobile"
          type="tel"
          value={mobile}
          onChange={(e) => setMobile(e.target.value)}
          placeholder={t('mobilePlaceholderText')}
          autoComplete="tel"
          className="w-full px-3 py-2.5 rounded-xl bg-[#0B1713] border border-[#244D3F] text-sm text-[#F4F8F5] placeholder-[#A9BDB1]/60 focus:outline-none focus:border-[#64D995] focus:ring-2 focus:ring-[#64D995]/30"
        />
        <p className="text-[10px] text-[#A9BDB1]">
          {t('mobileNumberHintText')}
        </p>
        {mobile.trim() && normalizedMobile === null && (
          <p className="text-[11px] text-[#F4B740] font-medium">
            {t('mobileInvalidHintText')}
          </p>
        )}
        {smsNeedsNumber && (
          <p className="text-[11px] text-[#F4B740] font-medium">
            {t('smsOnNoNumberHintText')}
          </p>
        )}
      </div>

      <div className="space-y-4">
        {channelItems.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.key} className="flex items-center justify-between bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
              <div className="flex items-center gap-3">
                <Icon className="w-5 h-5 text-[#64D995]" />
                <div>
                  <div className="text-sm font-medium text-[#F4F8F5]">{item.label}</div>
                  <div className="text-[10px] text-[#A9BDB1]">{item.desc}</div>
                </div>
              </div>
              {toggleSwitch(item.key, item.label, item.desc)}
            </div>
          );
        })}
        <div className="border-t border-[#244D3F]/40 pt-4 space-y-3">
          {toggleSwitch('irrigation_alerts', t('irrigationAlertsLabel'), t('irrigationAlertsDesc'))}
          {toggleSwitch('threshold_alerts', t('thresholdAlertsLabel'), t('thresholdAlertsDesc'))}
          {toggleSwitch('weather_alerts', t('weatherAlertsLabel'), t('weatherAlertsDesc'))}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold text-white bg-[#2E8B57] hover:bg-[#1F6B41] disabled:opacity-50 transition-colors"
        >
          <Save className="w-4 h-4" />
          {saving ? t('savingEllipsisLabel') : t('savePreferencesBtn')}
        </button>
        {saved && <span className="text-[10px] text-[#64D995] font-bold">{t('savedWordLabel')}</span>}
      </div>

      <div className="border-t border-[#244D3F]/40 pt-4 space-y-3">
        <div className="text-sm font-medium text-[#F4F8F5]">{t('testDeliveryTitle')}</div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => sendTest('email')}
            disabled={testBusy !== null}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-[#64D995] bg-[#10251F] border border-[#244D3F] hover:bg-[#17332A] disabled:opacity-50 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            {testBusy === 'email' ? t('sendingWordLabel') : t('sendTestEmailBtn')}
          </button>
          <button
            onClick={() => sendTest('sms')}
            disabled={testBusy !== null}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-[#64D995] bg-[#10251F] border border-[#244D3F] hover:bg-[#17332A] disabled:opacity-50 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            {testBusy === 'sms' ? t('sendingWordLabel') : t('sendTestSmsBtn')}
          </button>
        </div>
        {testResult && <p className="text-[11px] text-[#A9BDB1] font-medium">{testResult}</p>}
      </div>
    </section>
  );
};
