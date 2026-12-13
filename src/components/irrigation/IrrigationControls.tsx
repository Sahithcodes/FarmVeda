import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { Field } from '../../types';
import { Droplets, ShieldAlert, Sprout, AlertCircle, Info, CheckCircle, XCircle, Clock } from 'lucide-react';

interface MLRecommendation {
  field_id: string;
  generated_at: string;
  recommendation_source: string;
  irrigation_probability: number | null;
  irrigation_required_within_6h: boolean | null;
  predicted_irrigation_minutes: number | null;
  model_version: string | null;
  schedules: Array<{
    start_at: string;
    end_at: string;
    duration_minutes: number;
    reason: string;
    confidence: string;
  }>;
  status: string;
  reason: string;
  warnings: string[];
  fallback_reason: string | null;
  safety_override: boolean;
  water_volume_liters: number | null;
  flow_rate_lph: number | null;
  volume_calculation_note: string | null;
  // Legacy fields for backward compatibility
  field_name?: string;
  crop_type?: string;
  method?: string;
  advisory_only?: boolean;
  prediction_horizon_hours?: number;
  predicted_moisture_percent?: number | null;
  data_label?: string;
  model_disclaimer?: string;
  irrigation_recommended?: boolean | null;
  recommendation?: string | null;
  current_moisture?: number | null;
  threshold?: number;
  probability?: number;
  suggested_minutes?: number;
  feature_data_quality?: Record<string, unknown>;
  unavailable_features?: Array<{feature: string; reason: string}>;
  weather_consideration?: string | null;
  recommended_action?: string | null;
}

interface IrrigationControlsProps {
  field?: Field;
  recommendation?: MLRecommendation;
  backendMode?: boolean;
  schedules?: Array<Record<string, any>>;
  history?: Array<Record<string, any>>;
  status?: Record<string, any>;
}

export const IrrigationControls: React.FC<IrrigationControlsProps> = ({ field, recommendation, backendMode = false, schedules = [], history = [], status }) => {
  const { t } = useLanguage();

  const getRecommendationIcon = () => {
    if (!recommendation || recommendation.irrigation_recommended === null) {
      return <Info className="w-6 h-6 text-[#F4B740]" />;
    }
    if (recommendation.irrigation_recommended) {
      return <CheckCircle className="w-6 h-6 text-[#64D995]" />;
    }
    return <XCircle className="w-6 h-6 text-[#A9BDB1]" />;
  };

  const getRecommendationText = () => {
    if (!recommendation) return t('noData');
    if (recommendation.irrigation_recommended === null) return t('insufficientData');
    if (recommendation.irrigation_recommended) return t('irrigateNow');
    return t('notNeeded');
  };

  const getSourceLabel = () => {
    if (!recommendation || !recommendation.recommendation_source) return null;
    if (recommendation.recommendation_source === 'ml') {
      return { label: 'ML Model', color: 'text-[#64D995]', icon: <Sprout className="w-3 h-3" /> };
    }
    if (recommendation.recommendation_source === 'rule_based') {
      return { label: 'Rule-based Fallback', color: 'text-[#F4B740]', icon: <AlertCircle className="w-3 h-3" /> };
    }
    return null;
  };

  const formatTime = (isoString?: string) => {
    if (!isoString) return 'Time unavailable';
    try {
      return new Date(isoString).toLocaleString();
    } catch {
      return 'Invalid date';
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
          <Droplets className="w-6 h-6 text-[#64D995]" />
          <span>{t('irrigationTitle')}</span>
        </h2>
        <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
          {field ? `${field.name}` : t('irrigationSubtitle')}
        </p>
      </div>

      <div className="bg-[#F4B740]/15 border border-[#F4B740]/30 rounded-2xl p-4 flex items-start gap-3 text-xs text-[#F4F8F5]">
        <ShieldAlert className="w-5 h-5 text-[#F4B740] flex-shrink-0 mt-0.5" />
        <div>
          <span className="font-extrabold uppercase tracking-wider block text-[#F4B740] mb-0.5">Advisory Only</span>
          <p className="font-medium text-[#A9BDB1] leading-relaxed">
            Recommendations help plan watering. This application does not start, stop, or automate a physical pump.
          </p>
        </div>
      </div>

      <section className="bg-[#17332A] rounded-3xl p-6 sm:p-8 shadow-xl border border-[#244D3F] text-[#F4F8F5]">
        <div className="flex flex-col sm:flex-row sm:items-start gap-5">
          <div className="w-16 h-16 rounded-2xl bg-[#10251F] border border-[#244D3F] text-[#64D995] flex items-center justify-center shrink-0">
            {getRecommendationIcon()}
          </div>
          <div className="flex-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[#64D995]">Crop-aware watering advice</p>
            {recommendation ? (
              <>
                <div className="flex items-center gap-3 mt-2">
                  <h3 className="text-xl sm:text-2xl font-black">{getRecommendationText()}</h3>
                  {(() => {
                    const src = getSourceLabel();
                    return src && (
                      <span className="text-xs font-bold px-2 py-1 rounded-full bg-[#10251F] border border-[#244D3F] flex items-center gap-1 ">
                        {src.icon}
                        {src.label}
                      </span>
                    );
                  })()}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
                  <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                    <p className="text-xs font-bold text-[#A9BDB1]">Current Soil Moisture</p>
                    <p className="text-2xl font-black text-[#64D995] mt-1">
                      {recommendation.current_moisture != null ? `${recommendation.current_moisture.toFixed(1)}%` : 'Not available'}
                    </p>
                  </div>
                  <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                    <p className="text-xs font-bold text-[#A9BDB1]">Crop Moisture Threshold</p>
                    <p className="text-2xl font-black text-[#F4B740] mt-1">
                      {recommendation.threshold != null ? `${recommendation.threshold}%` : 'Not available'}
                    </p>
                  </div>
                  <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                    <p className="text-xs font-bold text-[#A9BDB1]">6-hr Moisture Estimate</p>
                    <p className="text-2xl font-black text-[#64D995] mt-1">
                      {recommendation.predicted_moisture_percent != null ? `${recommendation.predicted_moisture_percent.toFixed(1)}%` : 'Not available'}
                    </p>
                  </div>
                </div>
                
                {/* ML-specific fields */}
                {(recommendation.recommendation_source === 'ml' || recommendation.irrigation_probability !== undefined) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                    {recommendation.irrigation_probability != null && (
                      <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                        <p className="text-xs font-bold text-[#A9BDB1]">Irrigation Probability</p>
                        <p className="text-2xl font-black text-[#64D995] mt-1">
                          {(recommendation.irrigation_probability * 100).toFixed(1)}%
                        </p>
                      </div>
                    )}
                    {recommendation.predicted_irrigation_minutes != null && (
                      <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                        <p className="text-xs font-bold text-[#A9BDB1]">Predicted Duration</p>
                        <p className="text-2xl font-black text-[#F4B740] mt-1">
                          {recommendation.predicted_irrigation_minutes} min
                        </p>
                      </div>
                    )}
                    {recommendation.model_version && (
                      <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F] sm:col-span-2">
                        <p className="text-xs font-bold text-[#A9BDB1]">Model Version</p>
                        <p className="text-sm font-mono text-[#64D995] mt-1">{recommendation.model_version}</p>
                      </div>
                    )}
                  </div>
                )}

                {/* Rule-based fallback info */}
                {recommendation.recommendation_source === 'rule_based' && recommendation.fallback_reason && (
                  <div className="bg-[#F4B740]/10 border border-[#F4B740]/30 rounded-2xl p-3 mt-4">
                    <p className="text-xs font-bold text-[#F4B740] flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" />
                      Rule-based fallback: {recommendation.fallback_reason}
                    </p>
                  </div>
                )}

                {/* Data quality warnings */}
                {recommendation.warnings && recommendation.warnings.length > 0 && (
                  <div className="bg-[#E45B5B]/10 border border-[#E45B5B]/30 rounded-2xl p-3 mt-4">
                    <p className="text-xs font-bold text-[#E45B5B] flex items-center gap-1 mb-1">
                      <AlertCircle className="w-3 h-3" />
                      Data Quality Warnings
                    </p>
                    <ul className="text-xs text-[#A9BDB1] space-y-0.5 pl-4 list-disc">
                      {recommendation.warnings.map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  </div>
                )}

                {/* Unavailable features */}
                {recommendation.unavailable_features && recommendation.unavailable_features.length > 0 && (
                  <div className="bg-[#F4B740]/10 border border-[#F4B740]/30 rounded-2xl p-3 mt-4">
                    <p className="text-xs font-bold text-[#F4B740] flex items-center gap-1 mb-1">
                      <Info className="w-3 h-3" />
                      Unavailable Features
                    </p>
                    <ul className="text-xs text-[#A9BDB1] space-y-0.5 pl-4 list-disc">
                      {recommendation.unavailable_features.map((u, i) => <li key={i}><span className="font-mono">{u.feature}</span>: {u.reason}</li>)}
                    </ul>
                  </div>
                )}

                {/* Reason and recommendations */}
                <div className="mt-4 space-y-2 text-xs text-[#A9BDB1] leading-relaxed">
                  {recommendation.reason && (
                    <p><span className="font-bold text-[#F4F8F5]">Reason:</span> {recommendation.reason}</p>
                  )}
                  {recommendation.weather_consideration && (
                    <p><span className="font-bold text-[#F4F8F5]">Weather:</span> {recommendation.weather_consideration}</p>
                  )}
                  {recommendation.recommended_action && (
                    <p><span className="font-bold text-[#F4F8F5]">Action:</span> {recommendation.recommended_action}</p>
                  )}
                  {recommendation.safety_override && (
                    <p className="text-[#E45B5B]"><span className="font-bold">Safety Override:</span> Critically low soil moisture detected - irrigation recommended regardless of ML prediction.</p>
                  )}
                  <p className="text-[#A9BDB1]/70">
                    {recommendation.model_disclaimer || 'ML-assisted recommendation; not yet calibrated to this field.'}
                  </p>
                </div>
              </>
            ) : (
              <p className="text-sm text-[#A9BDB1] mt-2">
                A recommendation will appear after this field has backend sensor history. Register a sensor and submit readings, or load the synthetic demo dataset.
              </p>
            )}
          </div>
        </div>
      </section>
      
      {backendMode && <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#17332A] rounded-3xl p-5 border border-[#244D3F]">
          <h3 className="font-black text-[#F4F8F5]">Irrigation Status & Schedules</h3>
          <p className="text-xs text-[#A9BDB1] mt-1">Status: {status?.status || 'Unavailable'} · Hardware control: disabled</p>
          {schedules.length ? <ul className="mt-3 space-y-2">{schedules.map((item) => <li key={item.id} className="rounded-xl bg-[#10251F] p-3 text-sm"><span className="font-bold">{item.mode || 'Scheduled irrigation'}</span><span className="text-[#A9BDB1]"> · {formatTime(item.start_at)} · {item.duration_minutes ?? '—'} min · {item.status || 'unknown'}</span></li>)}</ul> : <p className="text-sm text-[#A9BDB1] mt-3">No irrigation schedules are recorded for this field.</p>}
        </div>
        <div className="bg-[#17332A] rounded-3xl p-5 border border-[#244D3F]">
          <h3 className="font-black text-[#F4F8F5]">Irrigation History</h3>
          {history.length ? <ul className="mt-3 space-y-2">{history.slice(0,10).map((item) => <li key={item.id} className="rounded-xl bg-[#10251F] p-3 text-sm"><span className="font-bold">{item.mode || 'Irrigation event'}</span><span className="text-[#A9BDB1]"> · {formatTime(item.start_at)} · {item.duration_minutes ?? '—'} min · {item.status || 'unknown'}{item.source === 'synthetic_demo' ? ' · Synthetic demo event' : ''}</span></li>)}</ul> : <p className="text-sm text-[#A9BDB1] mt-3">No irrigation events are recorded for this field.</p>}
        </div>
      </section>}
    </div>
  );
};
