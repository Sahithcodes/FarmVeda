import React, { useState, useEffect, useCallback } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { Farm, Field } from '../../types';
import { apiClient } from '../../services/apiClient';
import { IrrigationControls } from './IrrigationControls';
import { FieldMoistureStatusCard } from './FieldMoistureStatusCard';
import { TodaysIrrigationSchedule } from './TodaysIrrigationSchedule';
import {
  Droplets, ShieldAlert, Sprout, AlertCircle, Info, CheckCircle, XCircle, Clock,
  Thermometer, Sun, CloudRain, Wind, RefreshCw, Calendar, CheckCircle2,
  AlertTriangle, Phone, Mail, ShieldCheck, Database, LayoutList, ChevronRight,
} from 'lucide-react';

type RecommendationDecision = 'irrigate_now' | 'not_needed' | 'delay_irrigation' | null;

interface FieldWaterStatus {
  field_id: string;
  field_name: string;
  crop_type: string;
  status: string;
  recommendation: string | null;
  probability: number | null;
  suggested_minutes: number | null;
  current_moisture: number | null;
  safety_override: boolean;
  fallback_method: string | null;
  growth_stage?: string;
}

interface IrrigationPageProps {
  farms: Farm[];
  fields: Field[];
  selectedFarmId: string;
  selectedFieldId: string;
  onSelectFarm: (farmId: string) => void;
  onSelectField: (fieldId: string) => void;
  backendMode: boolean;
}

const DECISION_LABEL: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  irrigate_now: { label: 'Irrigation Recommended', color: 'text-[#E45B5B]', icon: AlertCircle },
  not_needed: { label: 'Irrigation Not Required', color: 'text-[#64D995]', icon: CheckCircle },
  delay_irrigation: { label: 'Irrigation Deferred', color: 'text-[#F4B740]', icon: Clock },
};

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  ok: { label: 'Data Current', color: 'text-[#64D995]' },
  limited_data: { label: 'Limited Data', color: 'text-[#F4B740]' },
  no_recent_data: { label: 'No Recent Data', color: 'text-[#A9BDB1]' },
  insufficient_data: { label: 'Insufficient Data', color: 'text-[#A9BDB1]' },
};

const formatDateTime = (iso?: string | null) => {
  if (!iso) return 'Not recorded';
  try { return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return 'Invalid date'; }
};

const formatMinutes = (m: number | null) => m == null ? '—' : `${m} min`;

const formatPercent = (v: number | null) => v == null ? 'Not available' : `${v.toFixed(1)}%`;

const moistureTrendIcon = (change: number | null) => {
  if (change == null) return <MinusIcon className="w-4 h-4 text-[#A9BDB1]" />;
  if (change > 0.5) return <TrendUp className="w-4 h-4 text-[#64D995]" />;
  if (change < -0.5) return <TrendDown className="w-4 h-4 text-[#E45B5B]" />;
  return <MinusIcon className="w-4 h-4 text-[#F4B740]" />;
};

function MinusIcon({ className }: { className?: string }) {
  return (
    <svg className={`w-4 h-4 ${className ?? ''}`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M20 12H4" />
    </svg>
  );
}
function TrendUp({ className }: { className?: string }) {
  return (
    <svg className={`w-4 h-4 ${className ?? ''}`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
    </svg>
  );
}
function TrendDown({ className }: { className?: string }) {
  return (
    <svg className={`w-4 h-4 ${className ?? ''}`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

export const IrrigationPage: React.FC<IrrigationPageProps> = ({
  farms, fields, selectedFarmId, selectedFieldId, onSelectFarm, onSelectField, backendMode,
}) => {
  const { t } = useLanguage();

  const selectedFarm = farms.find((f) => f.id === selectedFarmId);
  const activeFields = fields.filter((f) => f.farmId === selectedFarmId);
  const selectedField = activeFields.find((f) => f.id === selectedFieldId) || activeFields[0];

  const [farmStatus, setFarmStatus] = useState<FieldWaterStatus[]>([]);
  const [fieldDetail, setFieldDetail] = useState<{
    field_id: string; field_name: string; crop_type: string; status: string;
    recommendation: string | null; probability: number | null; suggested_minutes: number | null;
    current_moisture: number | null; safety_override: boolean; fallback_method: string | null;
    growth_stage?: string;
    reasons: string[]; model_version: string | null;
    // Phase 4: Water depth, volume, pump runtime, available-water bar
    water_depth_mm: number | null;
    water_volume_liters: number | null;
    pump_runtime_minutes: number | null;
    wilting_point: number;
    field_capacity: number;
    available_water_pct: number | null;
  } | null>(null);
  const [schedule, setSchedule] = useState<{
    status: string; reason: string; recommendation_source: string | null;
    schedules: Array<{start_at: string; end_at: string; duration_minutes: number; reason: string; confidence: string}>;
    irrigation_probability: number | null; irrigation_required_within_6h: boolean | null;
    predicted_irrigation_minutes: number | null; warnings: string[]; fallback_reason: string | null;
    safety_override: boolean; water_volume_liters: number | null;
  } | null>(null);
  const [persistedSchedules, setPersistedSchedules] = useState<Array<{id: string; field_id: string; mode: string; start_at: string; duration_minutes: number; status: string}>>([]);
  const [history, setHistory] = useState<Array<{id: string; field_id: string; mode: string; start_at: string; end_at: string | null; duration_minutes: number | null; water_usage_liters: number | null; status: string; source: string}>>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [optimizedSchedule, setOptimizedSchedule] = useState<{
    status: string; reason: string; recommendation_source: string | null;
    schedules: Array<{start_at: string; end_at: string; duration_minutes: number; reason: string; confidence: string; strategy: string; water_volume_liters: number | null}>;
    irrigation_probability: number | null; irrigation_required_within_6h: boolean | null;
    predicted_irrigation_minutes: number | null; warnings: string[]; fallback_reason: string | null;
    safety_override: boolean; water_volume_liters: number | null;
    flow_rate_lph: number | null; volume_calculation_note: string | null;
    constraints_used: Record<string, unknown> | null;
    candidate_plans: Array<{strategy: string; score: number; total_duration_minutes: number; total_water_volume_liters: number | null; reason: string; slots: Array<{start_at: string; end_at: string; duration_minutes: number; reason: string; confidence: string}>}>;
    selected_strategy: string | null;
  } | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [constraints, setConstraints] = useState({
    max_session_minutes: 120,
    buffer_minutes: 30,
    daily_water_budget_liters: null as number | null,
    max_lookahead_hours: 24,
    prefer_early_windows: true,
  });

  const loadData = useCallback(async () => {
    if (!selectedFarmId || !backendMode) {
      setFarmStatus([]); setFieldDetail(null); setSchedule(null); setPersistedSchedules([]); setHistory([]);
      setLoading(false); setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [farmRes, detailRes, schedRes, histRes] = await Promise.allSettled([
        apiClient.getFarmIrrigationRecommendations(selectedFarmId),
        apiClient.getFieldIrrigationRecommendation(selectedFarmId, selectedFieldId || activeFields[0]?.id || ''),
        apiClient.getIrrigationSchedule(selectedFarmId, selectedFieldId || activeFields[0]?.id || ''),
        apiClient.getIrrigationHistory(selectedFieldId || activeFields[0]?.id || ''),
      ]);

      if (farmRes.status === 'fulfilled') setFarmStatus(farmRes.value.fields || []);
      else setFarmStatus([]);

      if (detailRes.status === 'fulfilled') setFieldDetail(detailRes.value);
      else setFieldDetail(null);

      if (schedRes.status === 'fulfilled') setSchedule(schedRes.value);
      else setSchedule(null);

      if (histRes.status === 'fulfilled') setHistory(histRes.value || []);
      else setHistory([]);

      // Load persisted schedules for selected field
      if (selectedFieldId) {
        const persRes = await apiClient.listIrrigationSchedules(selectedFarmId, selectedFieldId);
        if (persRes) setPersistedSchedules(persRes);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load irrigation data. Please check the backend connection.');
      setFarmStatus([]); setFieldDetail(null); setSchedule(null); setPersistedSchedules([]); setHistory([]);
    } finally {
      setLoading(false);
    }
  }, [selectedFarmId, selectedFieldId, backendMode, activeFields[0]?.id, refreshKey]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleConfirm = async (scheduleId: string) => {
    if (!selectedFarmId || !selectedFieldId) return;
    setActionLoading(scheduleId);
    try {
      await apiClient.confirmIrrigationSchedule(selectedFarmId, selectedFieldId, scheduleId);
      setRefreshKey((k) => k + 1);
    } catch (err: any) {
      alert(err?.message || 'Failed to confirm schedule.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleCancel = async (scheduleId: string) => {
    if (!selectedFarmId || !selectedFieldId) return;
    setActionLoading(scheduleId);
    try {
      await apiClient.cancelIrrigationSchedule(selectedFarmId, selectedFieldId, scheduleId);
      setRefreshKey((k) => k + 1);
    } catch (err: any) {
      alert(err?.message || 'Failed to cancel schedule.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleComplete = async (scheduleId: string) => {
    if (!selectedFarmId || !selectedFieldId) return;
    const duration = window.prompt('Enter actual irrigation duration (minutes):');
    if (duration === null) return;
    setActionLoading(scheduleId);
    try {
      await apiClient.completeIrrigationSchedule(selectedFarmId, selectedFieldId, scheduleId, parseInt(duration, 10) || undefined);
      setRefreshKey((k) => k + 1);
    } catch (err: any) {
      alert(err?.message || 'Failed to mark schedule complete.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleOptimize = async () => {
    if (!selectedFarmId || !selectedFieldId) return;
    setOptimizing(true);
    setOptimizedSchedule(null);
    try {
      const res = await apiClient.optimizeIrrigationSchedule(
        selectedFarmId,
        selectedFieldId,
        {
          max_session_minutes: constraints.max_session_minutes,
          buffer_minutes: constraints.buffer_minutes,
          daily_water_budget_liters: constraints.daily_water_budget_liters ?? undefined,
          max_lookahead_hours: constraints.max_lookahead_hours,
          prefer_early_windows: constraints.prefer_early_windows,
        }
      );
      setOptimizedSchedule(res);
    } catch (err: any) {
      alert(err?.message || 'Schedule optimization failed.');
    } finally {
      setOptimizing(false);
    }
  };

  const decision = fieldDetail?.recommendation || null;
  const decisionInfo = decision ? DECISION_LABEL[decision] : { label: 'Insufficient Data', color: 'text-[#A9BDB1]', icon: Info };
  const statusInfo = fieldDetail?.status ? STATUS_LABEL[fieldDetail.status] : { label: 'Unknown', color: 'text-[#A9BDB1]' };

  // Today's irrigation slots for the icon-driven schedule cards
  const todaySlots = (schedule?.schedules || []).map((slot, i) => {
    let time = '--:--';
    try {
      const d = new Date(slot.start_at);
      if (!isNaN(d.getTime())) {
        time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      }
    } catch {}
    return {
      id: `slot-${i}`,
      time,
      durationMinutes: slot.duration_minutes ?? 0,
      status: 'upcoming' as const,
      reason: slot.reason ?? undefined,
      fieldName: selectedField?.fieldName ?? selectedField?.name ?? undefined,
    };
  });

  // Empty states
  if (loading) {
    return (
      <div className="bg-[#0B1713] text-[#F4F8F5] min-h-[400px] flex flex-col items-center justify-center p-6">
        <div className="w-14 h-14 rounded-3xl bg-[#10251F] border border-[#244D3F] flex items-center justify-center mb-4 animate-pulse">
          <Droplets className="w-7 h-7 text-[#64D995]" />
        </div>
        <h3 className="font-black text-[#F4F8F5]">{t('irrigationTitle')}</h3>
        <p className="text-xs text-[#A9BDB1] mt-1">Loading irrigation recommendations…</p>
      </div>
    );
  }

  if (!selectedFarmId) {
    return (
      <div className="bg-[#17332A] rounded-3xl p-10 sm:p-16 text-center border border-[#244D3F]">
        <div className="w-16 h-16 rounded-3xl bg-[#10251F] text-[#64D995] border border-[#244D3F] flex items-center justify-center mx-auto mb-4 shadow-inner">
          <Sprout className="w-8 h-8" />
        </div>
        <h3 className="text-xl font-black text-[#F4F8F5] mb-2">{t('selectFarmToBegin') || 'Select a farm to begin'}</h3>
        <p className="text-xs text-[#A9BDB1] mb-6 max-w-sm mx-auto leading-relaxed">
          {t('irrigationFarmHint') || 'Choose a farm from the header to view field-by-field water status and irrigation recommendations.'}
        </p>
      </div>
    );
  }

  if (activeFields.length === 0) {
    return (
      <div className="bg-[#17332A] rounded-3xl p-10 sm:p-16 text-center border border-[#244D3F]">
        <div className="w-16 h-16 rounded-3xl bg-[#10251F] text-[#F4B740] border border-[#244D3F] flex items-center justify-center mx-auto mb-4 shadow-inner">
          <Droplets className="w-8 h-8" />
        </div>
        <h3 className="text-xl font-black text-[#F4F8F5] mb-2">{t('noFieldsRegistered') || 'No fields registered'}</h3>
        <p className="text-xs text-[#A9BDB1] mb-6 max-w-sm mx-auto leading-relaxed">
          {t('irrigationNoFieldsHint') || 'Register fields for this farm in the My Farms section to receive irrigation recommendations.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
            <Droplets className="w-6 h-6 text-[#64D995]" />
            <span>{t('irrigationTitle')}</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
            {selectedFarm ? `${selectedFarm.farmName || selectedFarm.name} — ${activeFields.length} field(s)` : ''}
          </p>
        </div>
        {!backendMode && (
          <div className="bg-[#F4B740]/10 border border-[#F4B740]/30 rounded-xl px-3 py-1.5 text-xs font-bold text-[#F4B740] flex items-center gap-1">
            <Info className="w-3 h-3" />
            <span>{t('offlineMode') || 'Offline mode — local data only'}</span>
          </div>
        )}
      </div>

      {/* API error banner */}
      {error && (
        <div role="alert" className="bg-[#E45B5B]/10 border border-[#E45B5B]/30 rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#E45B5B] flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-[#E45B5B] text-xs mb-1">{t('backendError') || 'Backend error'}</p>
            <p className="text-[#A9BDB1] text-xs leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      {/* Section A: All-fields water status */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-extrabold text-sm text-[#F4F8F5] flex items-center gap-2">
            <LayoutList className="w-4 h-4 text-[#64D995]" />
            <span>{t('allFieldsWaterStatus') || 'All Fields — Water Status'}</span>
          </h3>
          <button
            onClick={() => setRefreshKey((k) => k + 1)}
            className="p-1.5 rounded-xl text-[#A9BDB1] hover:text-[#64D995] hover:bg-[#17332A] transition-colors"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {activeFields.map((field) => {
            const rec = farmStatus.find((f) => f.field_id === field.id);
            const moisture = rec?.current_moisture ?? null;
            const band = moisture == null ? 'offline' : moisture < 45 ? 'critical' : moisture > 75 ? 'warning' : 'healthy';
            return (
              <FieldMoistureStatusCard
                key={field.id}
                fieldName={field.fieldName || field.name}
                cropType={field.cropType}
                moisturePercent={moisture}
                status={band as 'healthy' | 'warning' | 'critical' | 'offline'}
                onPress={() => onSelectField(field.id)}
              />
            );
          })}
        </div>
      </section>

      {/* Today's Schedule — icon-driven cards with irrigation time & duration */}
      <section className="bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl">
        <TodaysIrrigationSchedule
          slots={todaySlots}
          title={t('scheduleTitle')}
          subtitle={t('scheduleSubtitle')}
        />
      </section>

      {/* Section B & C: Detailed field recommendation */}
      <section className="bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
              <Droplets className="w-5 h-5 text-[#64D995]" />
              <span>{selectedField ? `${t('detailedRecommendation') || 'Detailed Recommendation'}: ${selectedField.fieldName || selectedField.name}` : t('selectField') || 'Select a field'}</span>
            </h3>
            <p className="text-xs text-[#A9BDB1] mt-1">
              {selectedField ? `Crop: {selectedField.cropType} · Area: {selectedField.fieldArea ?? selectedField.areaAcres} Acres · Growth: {selectedField.growthStage ? selectedField.growthStage.charAt(0).toUpperCase() + selectedField.growthStage.slice(1) : 'Not set'}` : ''}
            </p>
          </div>
          {!selectedField && (
            <button className="text-xs font-bold text-[#64D995] hover:underline cursor-pointer">
              {t('selectFieldFromHeader') || 'Select a field from the header'}
            </button>
          )}
        </div>

        {!selectedField ? (
          <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
            <Info className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
            <p className="text-sm text-[#A9BDB1]">{t('selectFieldForDetail') || 'Select a field from the cards above or the header to view its detailed irrigation recommendation.'}</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 mb-6">
              <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Current Soil Moisture</p>
                <p className="text-2xl font-black text-[#64D995] mt-1">{formatPercent(fieldDetail?.current_moisture ?? null)}</p>
              </div>
              <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Irrigation Probability</p>
                <p className="text-2xl font-black text-[#F4B740] mt-1">
                  {fieldDetail?.probability != null ? `${(fieldDetail.probability * 100).toFixed(0)}%` : '—'}
                </p>
                <p className="text-[10px] text-[#A9BDB1]/60 mt-1">Probability of irrigation within 6 hours — not a certainty.</p>
              </div>
              <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Predicted Duration</p>
                <p className="text-2xl font-black text-[#64D995] mt-1">{formatMinutes(schedule?.predicted_irrigation_minutes ?? fieldDetail?.suggested_minutes ?? null)}</p>
                <p className="text-[10px] text-[#A9BDB1]/60 mt-1">Advisory estimate only.</p>
              </div>
              {schedule?.water_volume_liters != null && schedule.water_volume_liters > 0 && (
                <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                  <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Estimated Water Volume</p>
                  <p className="text-2xl font-black text-[#64D995] mt-1">{schedule.water_volume_liters.toFixed(0)} litres</p>
                  <p className="text-[10px] text-[#A9BDB1]/60 mt-1">Based on configured flow rate × duration.</p>
                </div>
              )}
              <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Decision Source</p>
                <p className="text-sm font-black text-[#64D995] mt-1 capitalize">
                  {schedule?.recommendation_source ?? fieldDetail?.fallback_method ?? '—'}
                </p>
              </div>
              {fieldDetail?.growth_stage && (
                <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                  <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Growth Stage</p>
                  <p className="text-2xl font-black text-[#64D995] mt-1 capitalize">
                    {fieldDetail.growth_stage}
                  </p>
                </div>
              )}
              {/* Water depth, volume, pump runtime */}
              {fieldDetail?.water_depth_mm != null && fieldDetail.water_depth_mm > 0 && (
                <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                  <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Water Depth</p>
                  <p className="text-2xl font-black text-[#64D995] mt-1">{fieldDetail.water_depth_mm} mm</p>
                  <p className="text-[10px] text-[#A9BDB1]/60 mt-1">Depth to reach field capacity.</p>
                </div>
              )}
              {fieldDetail?.water_volume_liters != null && fieldDetail.water_volume_liters > 0 && (
                <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                  <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Water Volume</p>
                  <p className="text-2xl font-black text-[#64D995] mt-1">{fieldDetail.water_volume_liters.toFixed(0)} L</p>
                  <p className="text-[10px] text-[#A9BDB1]/60 mt-1">Volume = depth × area in m².</p>
                </div>
              )}
              {fieldDetail?.pump_runtime_minutes != null && fieldDetail.pump_runtime_minutes > 0 && (
                <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                  <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Pump Runtime</p>
                  <p className="text-2xl font-black text-[#64D995] mt-1">{Math.round(fieldDetail.pump_runtime_minutes)} min</p>
                  <p className="text-[10px] text-[#A9BDB1]/60 mt-1">Volume ÷ flow rate (L/h ÷ 60).</p>
                </div>
              )}
            </div>

            {/* Available-water bar */}
            {fieldDetail?.current_moisture != null && fieldDetail.field_capacity != null && fieldDetail.wilting_point != null && (
              <div className="mt-6 border border-[#244D3F] rounded-3xl bg-[#10251F] p-5">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold text-[#F4F8F5] flex items-center gap-2">
                    <Droplets className="w-4 h-4 text-[#64D995]" />
                    Available-Water Bar
                  </h4>
                  <span className="text-[10px] text-[#A9BDB1] font-medium">
                    {fieldDetail.available_water_pct != null ? `${fieldDetail.available_water_pct.toFixed(0)}% available` : '—'}
                  </span>
                </div>
                <div className="w-full bg-[#17332A] rounded-full h-3 border border-[#244D3F] mb-2 overflow-hidden">
                  <div
                    className="h-full transition-all duration-500"
                    style={{
                      width: `${Math.max(0, Math.min(100, fieldDetail.available_water_pct ?? 0))}%`,
                      background:
                        (fieldDetail.available_water_pct ?? 0) < 30
                          ? 'linear-gradient(90deg, #E45B5B, #F4B740)'
                          : (fieldDetail.available_water_pct ?? 0) < 70
                          ? 'linear-gradient(90deg, #F4B740, #64D995)'
                          : 'linear-gradient(90deg, #64D995, #2E8B57)',
                    }}
                  />
                </div>
                <div className="flex justify-between text-[10px] text-[#A9BDB1] mb-3">
                  <span>Wilting Point: {fieldDetail.wilting_point}%</span>
                  <span>Current: {fieldDetail.current_moisture.toFixed(1)}%</span>
                  <span>Field Capacity: {fieldDetail.field_capacity}%</span>
                </div>
                <p className="text-[10px] text-[#A9BDB1]/70 leading-relaxed">
                  Available water = (current − wilting point) ÷ (field capacity − wilting point) × 100. Below 30% indicates irrigation is needed.
                </p>
              </div>
            )}

            {/* Main decision card */}
            <div className={`rounded-3xl p-6 mb-6 border shadow-xl bg-[#10251F] border-[#244D3F] ${decision === 'irrigate_now' ? 'border-[#E45B5B]/40' : decision === 'delay_irrigation' ? 'border-[#F4B740]/40' : 'border-[#64D995]/20'}`}>
              <div className="flex items-start gap-4 mb-4">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${decision === 'irrigate_now' ? 'bg-[#E45B5B]/20 border border-[#E45B5B]/40 text-[#E45B5B]' : decision === 'delay_irrigation' ? 'bg-[#F4B740]/20 border border-[#F4B740]/40 text-[#B58900]' : 'bg-[#64D995]/20 border border-[#64D995]/40 text-[#64D995]'}`}>
                  <decisionInfo.icon className="w-6 h-6" />
                </div>
                <div className="flex-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#A9BDB1] mb-1">Irrigation Decision</p>
                  <h3 className="text-xl font-black text-[#F4F8F5]">{decisionInfo.label}</h3>
                  {fieldDetail?.safety_override && (
                    <p className="text-xs text-[#E45B5B] font-bold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> Safety override: soil moisture below crop threshold — irrigation recommended regardless of ML prediction.
                    </p>
                  )}
                </div>
              </div>
              <p className="text-xs text-[#A9BDB1] leading-relaxed mb-4">
                <span className="font-bold text-[#F4F8F5]">Basis:</span> {fieldDetail?.status === 'no_recent_data'
                  ? 'No recent soil moisture data (older than 24 hours). Recommendation cannot be generated.'
                  : fieldDetail?.reasons?.[0] || 'ML-based assessment of current soil moisture, trend, weather, and irrigation history.'}
              </p>

              {/* Schedule slots */}
              {schedule && schedule.schedules && schedule.schedules.length > 0 && (
                <div className="mt-5">
                  <h4 className="text-xs font-bold text-[#F4F8F5] mb-2 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#64D995]" />
                    Suggested Irrigation Time Slots
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {schedule.schedules.map((slot, i) => (
                      <div key={i} className="rounded-xl p-3 border border-[#244D3F] bg-[#0B1713]/40">
                        <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Slot {i + 1}</p>
                        <p className="text-[#F4F8F5] font-black text-sm">{formatDateTime(slot.start_at)}</p>
                        <p className="text-[10px] text-[#64D995] font-bold mt-1">{slot.duration_minutes} min</p>
                        <p className="text-[10px] text-[#A9BDB1]/70 mt-1">{slot.confidence} confidence — {slot.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Warnings */}
              {schedule?.warnings && schedule.warnings.length > 0 && (
                <div className="mt-5 bg-[#E45B5B]/10 border border-[#E45B5B]/30 rounded-2xl p-4">
                  <h4 className="text-xs font-bold text-[#E45B5B] flex items-center gap-1 mb-2">
                    <AlertCircle className="w-3 h-3" /> Data-Quality Warnings
                  </h4>
                  <ul className="text-xs text-[#A9BDB1] space-y-1 list-disc pl-5">
                    {schedule.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
              )}
              {fieldDetail?.fallback_method && (
                <p className="text-[10px] text-[#F4B740]/70 mt-3 font-medium">Using {fieldDetail.fallback_method} — ML model unavailable or insufficient features.</p>
              )}
            </div>

            {/* Schedule Optimizer */}
            <div className="mt-8 border-t border-[#244D3F]/60 pt-6">
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-xs font-bold text-[#F4F8F5] flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#64D995]" />
                  Schedule Optimizer — Time-Slotted Irrigation Plan
                </h4>
                <button
                  onClick={handleOptimize}
                  disabled={optimizing || !selectedFieldId || !schedule?.irrigation_required_within_6h}
                  className="px-4 py-2 rounded-xl bg-[#2E8B57] text-white text-xs font-bold hover:bg-[#359d63] active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  {optimizing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Optimizing…
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" /> Optimize Schedule
                    </>
                  )}
                </button>
              </div>

              {/* Constraint controls */}
              <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F] mb-4">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider mb-3">Optimization Constraints</p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] text-[#A9BDB1]/70">Max session (min)</label>
                    <input
                      type="number"
                      value={constraints.max_session_minutes}
                      onChange={(e) => setConstraints({...constraints, max_session_minutes: parseInt(e.target.value) || 120})}
                      className="bg-[#0B1713] border border-[#244D3F] rounded-xl px-2 py-1.5 text-xs text-[#F4F8F5] focus:outline-none focus:border-[#64D995]"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] text-[#A9BDB1]/70">Buffer (min)</label>
                    <input
                      type="number"
                      value={constraints.buffer_minutes}
                      onChange={(e) => setConstraints({...constraints, buffer_minutes: parseInt(e.target.value) || 30})}
                      className="bg-[#0B1713] border border-[#244D3F] rounded-xl px-2 py-1.5 text-xs text-[#F4F8F5] focus:outline-none focus:border-[#64D995]"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] text-[#A9BDB1]/70">Water budget (L)</label>
                    <input
                      type="number"
                      value={constraints.daily_water_budget_liters ?? ""}
                      onChange={(e) => setConstraints({...constraints, daily_water_budget_liters: e.target.value ? parseFloat(e.target.value) : null})}
                      className="bg-[#0B1713] border border-[#244D3F] rounded-xl px-2 py-1.5 text-xs text-[#F4F8F5] focus:outline-none focus:border-[#64D995]"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] text-[#A9BDB1]/70">Lookahead (h)</label>
                    <input
                      type="number"
                      value={constraints.max_lookahead_hours}
                      onChange={(e) => setConstraints({...constraints, max_lookahead_hours: parseInt(e.target.value) || 24})}
                      className="bg-[#0B1713] border border-[#244D3F] rounded-xl px-2 py-1.5 text-xs text-[#F4F8F5] focus:outline-none focus:border-[#64D995]"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-2">
                  <input
                    type="checkbox"
                    checked={constraints.prefer_early_windows}
                    onChange={(e) => setConstraints({...constraints, prefer_early_windows: e.target.checked})}
                    className="rounded text-[#64D995] bg-[#0B1713] border-[#244D3F] focus:ring-[#64D995]"
                  />
                  <label className="text-[10px] text-[#A9BDB1]">Prefer early-morning windows (less evaporation)</label>
                </div>
              </div>

              {!schedule?.irrigation_required_within_6h && (
                <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                  <p className="text-xs text-[#A9BDB1]">ML model does not predict irrigation is required within 6 hours. Optimization produces no slots.</p>
                </div>
              )}

              {optimizedSchedule && (
                <>
                  <div className="mb-4">
                    <p className="text-xs text-[#F4F8F5] font-bold mb-1">{optimizedSchedule.reason}</p>
                    {optimizedSchedule.water_volume_liters != null && optimizedSchedule.water_volume_liters > 0 && (
                      <p className="text-xs text-[#64D995] font-bold">Estimated water volume: {optimizedSchedule.water_volume_liters.toFixed(0)} litres</p>
                    )}
                    {optimizedSchedule.selected_strategy && (
                      <p className="text-[10px] text-[#A9BDB1]/70">Selected strategy: {optimizedSchedule.selected_strategy} · Source: {optimizedSchedule.recommendation_source}</p>
                    )}
                    {optimizedSchedule.warnings && optimizedSchedule.warnings.length > 0 && (
                      <div className="mt-2 bg-[#E45B5B]/10 border border-[#E45B5B]/30 rounded-xl p-2">
                        <p className="text-[10px] text-[#E45B5B] font-bold mb-1">Warnings</p>
                        <ul className="text-[10px] text-[#A9BDB1] list-disc pl-3 space-y-0.5">
                          {optimizedSchedule.warnings.map((w, i) => <li key={i}>{w}</li>)}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Selected plan slots */}
                  <div className="mb-4">
                    <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider mb-2">Selected Plan — Time Slots</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {optimizedSchedule.schedules.map((slot, i) => (
                        <div key={i} className="rounded-xl p-3 border border-[#244D3F] bg-[#0B1713]/40">
                          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Slot {i + 1}</p>
                          <p className="text-[#F4F8F5] font-black text-sm">{formatDateTime(slot.start_at)}</p>
                          <p className="text-[10px] text-[#64D995] font-bold mt-1">{slot.duration_minutes} min</p>
                          {slot.water_volume_liters != null && (
                            <p className="text-[10px] text-[#64D995]/80 font-bold mt-1">{slot.water_volume_liters.toFixed(0)} L</p>
                          )}
                          <p className="text-[10px] text-[#A9BDB1]/70 mt-1">{slot.confidence} confidence — {slot.reason}</p>
                          <p className="text-[9px] text-[#A9BDB1]/50 italic mt-1">{slot.strategy}</p>
                        </div>
                      ))}
                      {optimizedSchedule.schedules.length === 0 && (
                        <p className="text-xs text-[#A9BDB1]">No suitable time slots found within constraints.</p>
                      )}
                    </div>
                  </div>

                  {/* Candidate plans comparison */}
                  {optimizedSchedule.candidate_plans && optimizedSchedule.candidate_plans.length > 1 && (
                    <div className="mt-4">
                      <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider mb-2">Candidate Plans</p>
                      <div className="overflow-x-auto">
                        <table className="w-full text-[10px] border-collapse">
                          <thead>
                            <tr className="border-b border-[#244D3F]/60">
                              <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">Strategy</th>
                              <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">Score</th>
                              <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">Duration</th>
                              <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">Water (L)</th>
                              <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">Slots</th>
                              <th className="pb-2 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">Note</th>
                            </tr>
                          </thead>
                          <tbody>
                            {optimizedSchedule.candidate_plans.map((plan, i) => (
                              <tr key={i} className={`border-b border-[#244D3F]/40 ${i === 0 ? 'bg-[#2E8B57]/10' : ''}`}>
                                <td className="py-2 text-[#F4F8F5] font-medium">{plan.strategy}</td>
                                <td className="py-2 text-[#A9BDB1]">{plan.score}</td>
                                <td className="py-2 text-[#F4F8F5]">{plan.total_duration_minutes} min</td>
                                <td className="py-2 text-[#A9BDB1]">{plan.total_water_volume_liters != null ? plan.total_water_volume_liters.toFixed(0) : '—'}</td>
                                <td className="py-2 text-[#A9BDB1]">{plan.slots.length}</td>
                                <td className="py-2 text-[#A9BDB1]/70">{plan.reason}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Schedule actions (persisted schedules) */}
            <div className="mb-6">
              <h4 className="text-xs font-bold text-[#F4F8F5] mb-3 flex items-center gap-2">
                <Database className="w-4 h-4 text-[#64D995]" />
                Persisted Irrigation Schedules
              </h4>
              {persistedSchedules.length === 0 ? (
                <p className="text-xs text-[#A9BDB1]">No persisted schedules for this field yet.</p>
              ) : (
                <div className="space-y-2">
                  {persistedSchedules.map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded-xl p-3 border border-[#244D3F] bg-[#0B1713]/40">
                      <div>
                        <p className="text-xs font-bold text-[#F4F8F5]">{s.mode || 'Scheduled irrigation'}</p>
                        <p className="text-[10px] text-[#A9BDB1]">{formatDateTime(s.start_at)} · {s.duration_minutes} min</p>
                        <p className="text-[10px] text-[#A9BDB1]/70">{s.status}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {s.status === 'scheduled' && actionLoading !== s.id ? (
                          <>
                            <button
                              onClick={() => handleConfirm(s.id)}
                              disabled={actionLoading === s.id}
                              className="min-h-[44px] px-3 py-1.5 rounded-xl text-[10px] font-bold text-[#64D995] border border-[#64D995]/40 bg-[#64D995]/10 hover:bg-[#64D995]/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64D995] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1713]"
                            >
                              {actionLoading === s.id ? '…' : 'Confirm'}
                            </button>
                            <button
                              onClick={() => handleCancel(s.id)}
                              disabled={actionLoading === s.id}
                              className="min-h-[44px] px-3 py-1.5 rounded-xl text-[10px] font-bold text-[#A9BDB1] border border-[#A9BDB1]/40 hover:bg-[#1D4033] transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A9BDB1] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1713]"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <span className="text-[10px] text-[#A9BDB1]/70 capitalize">{s.status}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Irrigation history */}
            <div className="mt-8 border-t border-[#244D3F]/60 pt-6">
              <h4 className="text-xs font-bold text-[#F4F8F5] mb-3 flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#64D995]" />
                Irrigation History
              </h4>
              {history.length === 0 ? (
                <p className="text-xs text-[#A9BDB1]">No completed irrigation events recorded for this field.</p>
              ) : (
                <div className="space-y-2">
                  {history.slice(0, 10).map((e) => (
                    <div key={e.id} className="rounded-xl p-3 border border-[#244D3F] bg-[#0B1713]/40">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs font-bold text-[#F4F8F5]">{e.mode || 'Irrigation event'}</p>
                          <p className="text-[10px] text-[#A9BDB1]">{formatDateTime(e.start_at)} · {formatMinutes(e.duration_minutes)}</p>
                          {e.water_usage_liters != null && (
                            <p className="text-[10px] text-[#64D995] font-bold">{e.water_usage_liters} litres</p>
                          )}
                        </div>
                        <span className="text-[10px] text-[#A9BDB1]/70 capitalize">{e.status}</span>
                      </div>
                    </div>
                  ))}
                  {history.length > 10 && (
                    <p className="text-[10px] text-[#A9BDB1]/70 mt-2">Showing 10 of {history.length} events.</p>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* Advisory notice */}
      <div className="bg-[#F4B740]/10 border border-[#F4B740]/30 rounded-2xl p-4 text-xs">
        <div className="flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-[#F4B740] flex-shrink-0 mt-0.5" />
          <p className="text-[#A9BDB1] leading-relaxed">
            <span className="font-bold text-[#F4B740] uppercase tracking-wider">Advisory Only.</span>
            Recommendations help plan watering. This application does not start, stop, or automate a physical pump. Water volume in litres is shown only when real equipment flow-rate data exists; predicted duration is an ML estimate, not actual usage.
          </p>
        </div>
      </div>
    </div>
  );
};
