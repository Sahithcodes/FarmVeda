import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../services/apiClient';
import {
  Mail, Smartphone, Bell, Wifi, ShieldCheck, RefreshCw, Save,
} from 'lucide-react';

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
  const [prefs, setPrefs] = useState<NotificationPreference | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const data = await apiClient.getNotificationPreferences();
      setPrefs(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load notification preferences.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <div className="bg-[#0B1713] text-[#F4F8F5] min-h-[300px] flex flex-col items-center justify-center p-6">
        <RefreshCw className="w-8 h-8 text-[#64D995] animate-spin mb-3" />
        <p className="text-xs text-[#A9BDB1]">Loading notification preferences…</p>
      </div>
    );
  }

  if (!prefs) {
    return (
      <div className="bg-[#17332A] rounded-3xl p-8 text-center border border-[#244D3F]">
        <p className="text-sm text-[#A9BDB1]">Unable to load notification preferences.</p>
      </div>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    try {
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
      setError(err?.message || 'Failed to save notification preferences.');
    } finally {
      setSaving(false);
    }
  };

  const toggle = (key: PrefKey) => {
    setPrefs((p) => ({ ...p!, [key]: !p![key] }));
  };

  const channelItems: PrefItem[] = [
    { key: 'webpush_enabled', label: 'Web Push', icon: Wifi, desc: 'Browser push notifications (works on Android Chrome without an app)' },
    { key: 'sms_enabled', label: 'SMS', icon: Smartphone, desc: 'Text alerts via Twilio for farmers without reliable internet' },
    { key: 'email_enabled', label: 'Email', icon: Mail, desc: 'Email notifications for supervisors via SendGrid' },
    { key: 'in_app_enabled', label: 'In-App', icon: Bell, desc: 'Notifications shown inside the FarmVeda app' },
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
            Notification Preferences
          </h2>
          <p className="text-xs text-[#A9BDB1] mt-1">
            Choose how FarmVeda delivers alerts to you. In-app notifications are always on.
          </p>
        </div>
        {error && <div className="text-[10px] text-[#E45B5B] font-medium">{error}</div>}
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
          {toggleSwitch('irrigation_alerts', 'Irrigation Alerts', 'Drought risk, over-watering, and ML irrigation recommendations')}
          {toggleSwitch('threshold_alerts', 'Threshold Alerts', 'Per-field soil moisture and sensor-staleness thresholds')}
          {toggleSwitch('weather_alerts', 'Weather Alerts', 'Forecast-based irrigation advisories')}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold text-white bg-[#2E8B57] hover:bg-[#1F6B41] disabled:opacity-50 transition-colors"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving…' : 'Save Preferences'}
        </button>
        {saved && <span className="text-[10px] text-[#64D995] font-bold">Saved</span>}
      </div>
    </section>
  );
};
