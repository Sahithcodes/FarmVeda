import React, { useState, useEffect, useCallback } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../services/apiClient';
import {
  AlertTriangle, CheckCircle2, Clock, Plus, RefreshCw, Trash2, UserPlus, ShieldAlert,
  Save, Mail, Smartphone,
} from 'lucide-react';

interface ValidationLogItem {
  id: number;
  sensor_id: string;
  farm_id: string;
  field_id: string;
  recorded_at: string;
  soil_moisture: number | null;
  temperature: number | null;
  humidity: number | null;
  rainfall: number | null;
  quality_status: string;
  rejection_reason: string | null;
  validation_rules: string | null;
  created_at: string;
}

const STATUS_STYLE: Record<string, { color: string; bg: string; label: string }> = {
  accepted: { color: '#64D995', bg: '#64D995/20', label: 'Accepted' },
  flagged: { color: '#F4B740', bg: '#F4B740/20', label: 'Flagged' },
  rejected: { color: '#E45B5B', bg: '#E45B5B/20', label: 'Rejected' },
};

export const TechnicalView: React.FC = () => {
  const { t, language } = useLanguage();
  const { currentUser } = useAuth();
  const isDemo = currentUser?.email === 'demo@farmveda.com' || currentUser?.email === 'farmveda@demo.com';

  const [logs, setLogs] = useState<ValidationLogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [injecting, setInjecting] = useState(false);
  const [injectError, setInjectError] = useState<string | null>(null);
  const [injectSuccess, setInjectSuccess] = useState<string | null>(null);

  // Inject form state
  const [sensorCode, setSensorCode] = useState('');
  const [soilMoisture, setSoilMoisture] = useState('');
  const [temperature, setTemperature] = useState('');
  const [humidity, setHumidity] = useState('');
  const [rainfall, setRainfall] = useState('');
  const [recordedAt, setRecordedAt] = useState(new Date().toISOString());

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.listSensorValidationLogs({ limit: 100 });
      setLogs(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load validation logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (isDemo) loadLogs(); }, [isDemo, loadLogs]);

  const statusStyle = (s: string) => STATUS_STYLE[s] ?? STATUS_STYLE.accepted;

  const handleInject = async (e: React.FormEvent) => {
    e.preventDefault();
    setInjecting(true);
    setInjectError(null);
    setInjectSuccess(null);
    try {
      const payload: any = {
        sensor_code: sensorCode.trim(),
        recorded_at: recordedAt,
        source: 'test_injector',
      };
      if (soilMoisture.trim()) payload.soil_moisture = parseFloat(soilMoisture);
      if (temperature.trim()) payload.temperature = parseFloat(temperature);
      if (humidity.trim()) payload.humidity = parseFloat(humidity);
      if (rainfall.trim()) payload.rainfall = parseFloat(rainfall);

      const result = await apiClient.injectTestReading(payload);
      if (result.accepted) {
        setInjectSuccess(`Reading injected — quality: ${result.quality_status}`);
        setSoilMoisture(''); setTemperature(''); setHumidity(''); setRainfall('');
        loadLogs();
      } else {
        setInjectError(result.rejection_reason || 'Reading was rejected.');
      }
    } catch (err: any) {
      setInjectError(err?.message || 'Failed to inject reading.');
    } finally {
      setInjecting(false);
    }
  };

  if (!isDemo) {
    return (
      <div className="bg-[#17332A] rounded-3xl p-8 text-center border border-[#244D3F] shadow-xl">
        <ShieldAlert className="w-12 h-12 text-[#F4B740] mx-auto mb-4" />
        <h2 className="text-xl font-black text-[#F4F8F5] mb-2">{t('technicalViewTitle')}</h2>
        <p className="text-xs text-[#A9BDB1]">
          {t('technicalDemoOnly')}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
            <ShieldAlert className="w-6 h-6 text-[#64D995]" />
            <span>{t('technicalViewTitle')}</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
            {t('sensorValidationDemo')}
          </p>
        </div>
      </div>

      {/* {t('testReadingInjector')} */}
      <div className="bg-[#17332A] rounded-3xl p-6 shadow-xl border border-[#244D3F] space-y-5">
        <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
          <Plus className="w-4 h-4 text-[#64D995]" />
          <span>{t('testReadingInjector')}</span>
        </h3>
        <p className="text-xs text-[#A9BDB1] mb-4">
          {t('injectorDesc')}
        </p>

        <form onSubmit={handleInject} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="text-[10px] text-[#A9BDB1] block mb-1">{t('sensorCode')}</label>
            <input
              value={sensorCode}
              onChange={(e) => setSensorCode(e.target.value)}
              placeholder={`${t('exampleWordLabel')} SENSOR-001`}
              className="w-full px-3 py-2 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#F4F8F5] text-xs focus:border-[#64D995] outline-none"
            />
          </div>
          <div>
            <label className="text-[10px] text-[#A9BDB1] block mb-1">{t('soilMoisturePercent')}</label>
            <input
              value={soilMoisture}
              onChange={(e) => setSoilMoisture(e.target.value)}
              placeholder={`${t('exampleWordLabel')} 45`}
              className="w-full px-3 py-2 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#F4F8F5] text-xs focus:border-[#64D995] outline-none"
            />
          </div>
          <div>
            <label className="text-[10px] text-[#A9BDB1] block mb-1">{t('temperatureDegree')}</label>
            <input
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
              placeholder={`${t('exampleWordLabel')} 28`}
              className="w-full px-3 py-2 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#F4F8F5] text-xs focus:border-[#64D995] outline-none"
            />
          </div>
          <div>
            <label className="text-[10px] text-[#A9BDB1] block mb-1">{t('recordedAtLabel')}</label>
            <input
              value={recordedAt}
              onChange={(e) => setRecordedAt(e.target.value)}
              type="datetime-local"
              className="w-full px-3 py-2 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#F4F8F5] text-xs focus:border-[#64D995] outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={injecting}
            className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-bold text-white bg-[#2E8B57] hover:bg-[#1F6B41] disabled:opacity-50 transition-colors"
          >
            <Clock className="w-4 h-4" />
            {injecting ? 'Injecting…' : 'Inject Reading'}
          </button>
        </form>

        {injectError && (
          <div className="p-3 rounded-xl bg-[#E45B5B]/20 border border-[#E45B5B]/40 text-[11px] text-[#E45B5B] font-medium">
            {injectError}
          </div>
        )}
        {injectSuccess && (
          <div className="p-3 rounded-xl bg-[#64D995]/20 border border-[#64D995]/40 text-[11px] text-[#64D995] font-medium">
            {injectSuccess}
          </div>
        )}
      </div>

      {/* Validation Log */}
      <div className="bg-[#17332A] rounded-3xl p-6 shadow-xl border border-[#244D3F] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#64D995]" />
              <span>{t('validationLogTitle')}</span>
            </h3>
            <p className="text-xs text-[#A9BDB1] mt-1">
              {t('validationLogDesc')}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={loadLogs}
              disabled={loading}
              className="p-2 rounded-xl text-[#A9BDB1] hover:text-[#64D995] hover:bg-[#10251F] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {loading && (
          <div className="h-64 flex items-center justify-center text-sm text-[#A9BDB1]">
            <RefreshCw className="w-5 h-5 text-[#64D995] animate-spin mr-2" />
            {t('loadingValidationLog')}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-[#E45B5B]/20 border border-[#E45B5B]/40 text-[11px] text-[#E45B5B] font-medium">
            {error}
          </div>
        )}

        {!loading && !error && (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-[#A9BDB1] border-b border-[#244D3F]">
                  <th className="pb-2 font-bold text-[#F4F8F5] text-left">{t('activityTime')}</th>
                  <th className="pb-2 font-bold text-[#F4F8F5] text-left">{t('sensorWordLabel')}</th>
                  <th className="pb-2 font-bold text-[#F4F8F5] text-left">{t('soilMoisturePercent')}</th>
                  <th className="pb-2 font-bold text-[#F4F8F5] text-left">{t('temperatureDegree')}</th>
                  <th className="pb-2 font-bold text-[#F4F8F5] text-left">{t('humidityPercent')}</th>
                  <th className="pb-2 font-bold text-[#F4F8F5] text-left">{t('rainAmountLabel')}</th>
                  <th className="pb-2 font-bold text-[#F4F8F5] text-left">{t('resultColumnLabel')}</th>
                  <th className="pb-2 font-bold text-[#F4F8F5] text-left">{t('rulesColumnLabel')}</th>
                </tr>
              </thead>
              <tbody>
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[#A9BDB1]">
                      {t('noValidationEntries')}
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => {
                    const style = statusStyle(log.quality_status);
                    const rules = log.validation_rules ? log.validation_rules.split(',').filter(Boolean) : [];
                    return (
                      <tr key={log.id} className="border-b border-[#244D3F]/40 hover:bg-[#10251F]/30 transition-colors">
                        <td className="py-2 text-[#F4F8F5]">{new Date(log.recorded_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                        <td className="py-2 text-[#F4F8F5] truncate max-w-[120px]">{log.sensor_id}</td>
                        <td className="py-2 text-[#F4F8F5]">{log.soil_moisture ?? '—'}</td>
                        <td className="py-2 text-[#F4F8F5]">{log.temperature ?? '—'}</td>
                        <td className="py-2 text-[#F4F8F5]">{log.humidity ?? '—'}</td>
                        <td className="py-2 text-[#F4F8F5]">{log.rainfall ?? '—'}</td>
                        <td className="py-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${style.color} ${style.bg}`}>
                            {style.label}
                          </span>
                        </td>
                        <td className="py-2 text-[#A9BDB1] truncate max-w-[160px]">
                          {rules.length > 0 ? rules.join(', ') : '—'}
                          {log.rejection_reason && <br />}
                          {log.rejection_reason && <span className="text-[#E45B5B] text-[10px]">{log.rejection_reason}</span>}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
