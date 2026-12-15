import React, { useState, useRef, useEffect } from 'react';
import { Map, Icon, LatLngBounds } from 'leaflet';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  Farm,
  Field,
  Sensor,
  SensorReading,
  IrrigationSchedule,
  DailyActivity,
  Recommendation,
} from '../../types';
import { MapContainer, TileLayer, Marker, Popup, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { MAP_TILES, type MapTileStyle } from '../../config/mapTiles';
import { formatLocaleDateTime, formatLocaleNumber } from '../../utils/localeFormat';

// Import Leaflet marker icons
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

// Fix default marker icons
Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

import { AlertTriangle, Compass, Clock, Droplets, Timer, MapPin, Maximize2, Minimize2, RotateCcw, Target } from 'lucide-react';
import { FvCard, FvButton, FvSectionHead, FvEmptyState } from '../common';

interface DashboardViewProps {
  farms: Farm[];
  fields: Field[];
  sensors: Sensor[];
  latestReading?: SensorReading;
  readingsHistory: SensorReading[];
  irrigationSchedule?: IrrigationSchedule;
  activities: DailyActivity[];
  recommendations: Recommendation[];
  selectedFarmId: string;
  selectedFieldId: string;
  onSelectFarm: (id: string) => void;
  onSelectField: (id: string) => void;
  onNavigateTab: (tab: string) => void;
  onSimulatePulse: () => void;
  onUpdateActivity: (act: DailyActivity) => void;
  onOpenAssistant: () => void;
  onMapClick?: (lat: number, lng: number) => void;
  backendMode?: boolean;
  irrigationRecLoading?: boolean;
  irrigationRecError?: boolean;
}

const MAP_CENTER: [number, number] = [22.5, 79.0]; // India centre
const ZOOM_FARM = 14;
const ZOOM_INDIA = 5;

const TARGET_LOW = 45;
const TARGET_HIGH = 75;

// Tile load error listener - sets tileLoadFailed when any tile fails to load.
function TileErrorListener({ onTileError }: { onTileError: () => void }) {
  useMapEvents({
    tileerror: () => onTileError(),
  });
  return null;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  farms,
  fields,
  sensors,
  latestReading,
  readingsHistory,
  irrigationSchedule,
  activities,
  recommendations,
  selectedFarmId,
  selectedFieldId,
  onSelectFarm,
  onSelectField,
  onNavigateTab,
  onSimulatePulse,
  onUpdateActivity,
  onOpenAssistant,
  onMapClick,
  backendMode = false,
  irrigationRecLoading = false,
  irrigationRecError = false,
}) => {
  const { t, language } = useLanguage();
  const [mapTiles, setMapTiles] = useState<MapTileStyle>('street');
  const [tileLoadFailed, setTileLoadFailed] = useState(false);

  const activeFarm = farms.find((f) => f.id === selectedFarmId) || farms[0];
  const activeFields = fields.filter((f) => f.farmId === (activeFarm?.id || selectedFarmId));
  const selectedField = activeFields.find((f) => f.id === selectedFieldId) || activeFields[0];
  const activeSensors = sensors.filter((s) => s.fieldId === (selectedField?.id || ''));

  const fieldsNeedingAttention = activeFields.filter((field) => {
    const rec = recommendations.find((r) => r.fieldId === field.id);
    if (rec?.severity === 'critical' || rec?.severity === 'warning') return true;
    if (latestReading && latestReading.soilMoisture != null && latestReading.soilMoisture < 35) return true;
    return false;
  });

  const isDemo =
    activeFarm?.id?.includes('demo') ||
    activeFarm?.id?.includes('synthetic') ||
    selectedField?.id?.includes('demo') ||
    selectedField?.id?.includes('synthetic');

  const sched = irrigationSchedule;
  const recReasonsRaw = sched?.reasons || sched?.warnings || [];
  const translateReason = (reason: string): string => {
    if (/no recent soil moisture/i.test(reason)) return t('recWaitingReading');
    const oldMatch = reason.match(/is ([\d.]+)h old/i);
    if (oldMatch) return t('recStaleMessage', undefined, { hours: oldMatch[1] });
    if (/soil moisture reading is stale/i.test(reason)) return t('recStaleReason');
    if (/rule-based fallback/i.test(reason)) return t('recRuleFallbackReason');
    if (/weather data is stale/i.test(reason)) return t('weatherStaleReason');
    return reason;
  };
  const recReasons = Array.from(new Set(recReasonsRaw.map(translateReason)));
  const isStaleRec = !!sched?.stale || sched?.status_code === 'no_recent_data';
  const hasRecData = !!sched && (sched.recommendation != null || sched.irrigation_required_within_6h != null || sched.irrigation_probability != null || sched.predicted_irrigation_minutes != null);
  const lastReadingAt = sched?.last_reading_at || latestReading?.timestamp || null;
  const computedAgeHours = lastReadingAt ? Math.max(0, (Date.now() - new Date(lastReadingAt).getTime()) / 3600000) : null;
  const lastReadingAgeHours = sched?.last_reading_age_hours ?? computedAgeHours;
  const isStaleReading = isStaleRec || (lastReadingAgeHours != null && lastReadingAgeHours > 24);
  const isDemoReading = isDemo || latestReading?.source === 'synthetic_demo' || latestReading?.source === 'simulated' || sched?.data_source === 'synthetic_demo' || sched?.data_source === 'simulated';
  const lastKnownMoisture = sched?.current_moisture ?? latestReading?.soilMoisture ?? null;
  const recHeadline = irrigationRecLoading
    ? 'loading'
    : irrigationRecError
      ? 'error'
      : isStaleReading
        ? 'nodata'
        : sched?.recommendation === 'irrigate_now' || sched?.irrigation_required_within_6h === true
          ? 'water'
          : hasRecData
            ? 'wait'
            : 'nodata';

  const farmCoords: [number, number] | null =
    activeFarm?.latitude != null && activeFarm?.longitude != null
      ? [activeFarm.latitude, activeFarm.longitude]
      : null;

  const tile = MAP_TILES[mapTiles];
  const tileUrl = tile.url;
  const tileAttribution = tile.attribution;
  const tileMaxZoom = tile.maxZoom;

  const mapCenter = farmCoords || MAP_CENTER;
  const mapZoom = farmCoords ? ZOOM_FARM : ZOOM_INDIA;

  const anyFieldHasCoords = activeFields.some((f) => f.latitude != null && f.longitude != null);

  // Re-center on farm change by remounting the map when coordinates change.
  const mapKey = `${farmCoords?.join(',') ?? 'india'}-${mapTiles}`;

  const mapRef = useRef<Map | null>(null);

  // Invalidate map size on mount and resize
  useEffect(() => {
    const handleResize = () => {
      if (mapRef.current) {
        mapRef.current.invalidateSize();
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#1F2A1C] tracking-tight">
            {t('navDashboard')}
          </h1>
          <p className="text-xs sm:text-sm text-[#5E6A57] font-medium mt-0.5">
            {t('dashboardSubtitle')}
          </p>
        </div>
        {farms.length > 0 && (
          <div className="flex items-center gap-2 p-1 rounded-xl border border-[#E2DACA]/60 bg-[#FBF8F1] self-start sm:self-auto">
            <button
              onClick={() => onNavigateTab('farms')}
              className="fv-quick-link"
            >
              <span>🏔️</span>
              <span className="hidden sm:inline fv-wrap">{t('navFarms')}</span>
            </button>
            <button
              onClick={() => onNavigateTab('sensors')}
              className="fv-quick-link"
            >
              <span>📡</span>
              <span className="hidden sm:inline fv-wrap">{t('navSensors')}</span>
            </button>
          </div>
        )}
      </div>

      {farms.length === 0 && (
        <div className="bg-[#FBF8F1] rounded-3xl p-8 sm:p-12 text-center border-2 border-dashed border-[#E2DACA] space-y-4 my-6">
          <div className="w-20 h-20 rounded-3xl bg-[#F6F1E7] text-[#2F6B3A] border border-[#E2DACA] flex items-center justify-center mx-auto">
            <span className="w-10 h-10">🌱</span>
          </div>
          <div className="max-w-md mx-auto">
            <h3 className="text-2xl font-semibold text-[#1F2A1C] tracking-tight">
              {t('farmJourneyStartsHere')}
            </h3>
            <p className="text-xs sm:text-sm text-[#5E6A57] mt-2 font-medium leading-relaxed fv-wrap">
              {t('dashboardIntroRegister')}
            </p>
          </div>
          <button
            onClick={() => onNavigateTab('farms')}
            className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#2F6B3A] text-white font-semibold text-sm shadow-sm active:scale-95 transition-all cursor-pointer"
          >
            <span className="w-5 h-5">+</span>
            <span>{t('registerFirstFarm')}</span>
          </button>
        </div>
      )}

      {farms.length > 0 && (
        <>
          <div className="dashboard-grid h-full min-h-0">
            <div className="space-y-6 min-w-0 h-full">
              {/* Farm header card with Farm + Field selector chips */}
              <FvCard className="min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="min-w-0 w-full sm:pr-4">
                    <h2 className="text-xl sm:text-2xl font-semibold text-[#1F2A1C] tracking-tight fv-wrap">
                      {activeFarm?.name || activeFarm?.farmName || t('selectFarm')}
                    </h2>
                    {activeFarm?.location && (
                      <p className="text-sm text-[#5E6A57] mt-1 fv-wrap">{activeFarm.location}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-end gap-3 w-full sm:w-auto sm:flex-1">
                    <label className="flex-1 min-w-[160px] min-w-0">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5E6A57] block mb-1">{t('farmLabel')}</span>
                      <select
                        aria-label={t('selectFarm')}
                        value={activeFarm?.id || ''}
                        onChange={(e) => onSelectFarm(e.target.value)}
                        className="fv-select w-full min-w-0"
                      >
                        {farms.map((farm) => (
                          <option key={farm.id} value={farm.id}>
                            {farm.name || farm.farmName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex-1 min-w-[160px] min-w-0">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5E6A57] block mb-1">{t('fieldLabel')}</span>
                      <select
                        aria-label={t('selectField')}
                        value={selectedField?.id || ''}
                        disabled={activeFields.length === 0}
                        onChange={(e) => onSelectField(e.target.value)}
                        className="fv-select w-full min-w-0"
                      >
                        {activeFields.length === 0 ? (
                          <option value="">{t('noFieldsYet')}</option>
                        ) : (
                          activeFields.map((field) => (
                            <option key={field.id} value={field.id}>
                              {field.name || field.fieldName}
                            </option>
                          ))
                        )}
                      </select>
                    </label>
                  </div>
                </div>
                {isDemo && (
                  <div className="mt-3 flex items-center gap-2">
                    <span className="fv-badge-demo">{t('demoDataLabel')}</span>
                    <span className="text-[11px] text-[#5E6A57] font-medium fv-wrap">
                      {t('sampleDataNote')}
                    </span>
                  </div>
                )}
              </FvCard>

              {/* Soil Moisture by Field */}
              <FvCard className="min-w-0">
                <div className="fv-section-head flex items-center gap-1 mb-3">
                  <h3 className="fv-section-title">{t('soilMoistureByField')}</h3>
                  <span className="fv-section-subtitle">{t('healthyRangeCaption')}</span>
                </div>
                <div className="mt-1 space-y-3">
                  {activeFields.length > 0 ? (
                    activeFields.map((field) => {
                      const reading = latestReading && latestReading.fieldId === field.id ? latestReading : null;
                      const moisture = reading?.soilMoisture ?? null;
                      const inTarget = moisture != null && moisture >= TARGET_LOW && moisture <= TARGET_HIGH;
                      const statusColor = moisture == null ? '#9CA3AF' : inTarget ? '#16A34A' : moisture < TARGET_LOW ? '#B3412E' : '#C98A1B';
                      const statusText = moisture == null ? t('moistureNoData') : inTarget ? t('moistureTarget') : moisture < TARGET_LOW ? t('moistureLow') : t('moistureHigh');
                      const statusBadge = moisture == null
                        ? 'border-[#9CA3AF]/30 text-[#9CA3AF]'
                        : inTarget
                          ? 'border-[#16A34A]/30 text-[#16A34A]'
                          : moisture < TARGET_LOW
                            ? 'border-[#B3412E]/30 text-[#B3412E]'
                            : 'border-[#C98A1B]/30 text-[#C98A1B]';
                      const markerPct = moisture == null ? 0 : Math.max(0, Math.min(100, moisture));
                      return (
                        <div
                          key={field.id}
                          onClick={() => onSelectField(field.id)}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectField(field.id); } }}
                          className="flex flex-col gap-3 p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] cursor-pointer transition-colors hover:bg-[#F3EFE3]"
                          role="button"
                          tabIndex={0}
                        >
                          <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-[#1F2A1C] truncate">{field.name || field.fieldName}</p>
                              <p className="text-xs text-[#5E6A57]">{field.cropType || '—'}</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 min-w-[150px] sm:flex-nowrap">
                              <div className="flex items-end gap-1">
                                <span className="text-2xl font-black text-[#1F2A1C] font-serif leading-none">
                                  {moisture == null ? '—' : moisture.toFixed(0)}
                                </span>
                                <span className="text-xs text-[#5E6A57] font-medium">%</span>
                              </div>
                              <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${statusBadge}`}>
                                {statusText}
                              </span>
                            </div>
                          </div>
                          <div className="w-full pt-2 border-t border-[#E2DACA]/60">
                            <div className="flex justify-between text-[10px] font-semibold text-[#5E6A57] mb-1">
                              <span>0%</span>
                              <span>{t('targetRangeChip', undefined, { low: TARGET_LOW, high: TARGET_HIGH })}</span>
                              <span>100%</span>
                            </div>
                            <div className="fv-moisture-band">
                              <div className="fv-moisture-target" style={{ left: '45%', width: '30%' }} />
                              {moisture != null && (
                                <div className="fv-moisture-marker" style={{ left: `${markerPct}%` }} />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <FvEmptyState title={t('noFieldsMoistureTitle')} message={t('noFieldsMoistureMessage')} />
                  )}
                </div>
              </FvCard>

              {/* Irrigation Recommendation */}
              <FvCard className="min-w-0">
                <div className="fv-section-head flex items-center gap-1 mb-3">
                  <h3 className="fv-section-title">{t('irrigationRecommendationTitle')}</h3>
                  <span className="fv-section-subtitle">{t('irrigationRecommendationSubtitle')}</span>
                </div>
                {isDemoReading && (
                  <div className="mb-3 flex items-center gap-2">
                    <span className="fv-badge-demo">{t('recDemoBadge')}</span>
                    <span className="text-[11px] text-[#5E6A57] font-medium fv-wrap">{t('sampleDataNote')}</span>
                  </div>
                )}
                <div className="mt-1 space-y-4">
                  {recHeadline === 'loading' ? (
                    <div className="p-6 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <p className="text-sm text-[#5E6A57] font-medium fv-wrap">{t('recLoading')}</p>
                    </div>
                  ) : recHeadline === 'error' ? (
                    <div className="p-6 rounded-xl border border-[#B3412E]/30 bg-[#B3412E]/10 text-center flex items-center justify-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#B3412E] flex-shrink-0" />
                      <p className="text-sm text-[#B3412E] font-medium fv-wrap">{t('recError')}</p>
                    </div>
                  ) : (
                    <>
                      <div className={`flex items-center gap-3 p-4 rounded-xl border ${
                        recHeadline === 'water'
                          ? 'border-[#B3412E]/40 bg-[#B3412E]/10 text-[#B3412E]'
                          : recHeadline === 'wait'
                            ? 'border-[#16A34A]/40 bg-[#16A34A]/10 text-[#16A34A]'
                            : 'border-[#C98A1B]/40 bg-[#C98A1B]/10 text-[#C98A1B]'
                      }`}>
                        {recHeadline === 'water' ? <Droplets className="w-6 h-6 flex-shrink-0" /> : recHeadline === 'wait' ? <Timer className="w-6 h-6 flex-shrink-0" /> : <AlertTriangle className="w-6 h-6 flex-shrink-0" />}
                        <p className="text-base font-black fv-wrap">
                          {recHeadline === 'water' ? t('recHeadlineWaterNow') : recHeadline === 'wait' ? t('recHeadlineWait') : t('recHeadlineNoData')}
                        </p>
                      </div>

                      {isStaleReading && lastReadingAt ? (
                        <div className="p-3 rounded-xl border border-[#C98A1B]/30 bg-[#C98A1B]/10 space-y-1">
                          <div className="flex items-center gap-2">
                            <Clock className="w-4 h-4 text-[#C98A1B] flex-shrink-0" />
                            <p className="text-sm font-bold text-[#1F2A1C] fv-wrap">
                              {t('recStaleMessage', undefined, { hours: lastReadingAgeHours != null ? formatLocaleNumber(language, lastReadingAgeHours, { maximumFractionDigits: 1 }) : '—' })}
                            </p>
                          </div>
                          <p className="text-xs text-[#5E6A57] font-medium fv-wrap">{t('recOldDataNote')}</p>
                        </div>
                      ) : !hasRecData ? (
                        <div className="p-4 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                          <p className="text-sm text-[#5E6A57] font-medium fv-wrap">{t('recWaitingReading')}</p>
                        </div>
                      ) : null}

                      {(hasRecData || lastKnownMoisture != null) && (
                        <div className="grid grid-cols-2 gap-3">
                          {lastKnownMoisture != null && (
                            <div className="p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                              <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('moistureNowLabel')}</p>
                              <p className="text-lg font-black text-[#1F2A1C] font-serif">
                                {formatLocaleNumber(language, lastKnownMoisture, { maximumFractionDigits: 0 })}%
                              </p>
                            </div>
                          )}
                          {sched?.water_depth_mm != null && (
                            <div className="p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                              <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('waterDepthLabel')}</p>
                              <p className="text-lg font-black text-[#1F2A1C] font-serif">{formatLocaleNumber(language, sched.water_depth_mm, { maximumFractionDigits: 1 })} mm</p>
                            </div>
                          )}
                          {sched?.water_volume_liters != null && (
                            <div className="p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                              <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('waterVolumeLabel')}</p>
                              <p className="text-lg font-black text-[#1F2A1C] font-serif">{formatLocaleNumber(language, sched.water_volume_liters, { maximumFractionDigits: 0 })} L</p>
                            </div>
                          )}
                          {(sched?.pump_runtime_minutes ?? sched?.predicted_irrigation_minutes) != null && (
                            <div className="p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                              <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('pumpRuntimeLabel')}</p>
                              <p className="text-lg font-black text-[#1F2A1C] font-serif">
                                {formatLocaleNumber(language, (sched?.pump_runtime_minutes ?? sched?.predicted_irrigation_minutes) as number, { maximumFractionDigits: 0 })} {t('minutesShort')}
                              </p>
                            </div>
                          )}
                          {sched?.irrigation_probability != null && (
                            <div className="p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                              <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('chanceNeededLabel')}</p>
                              <p className="text-lg font-black text-[#1F2A1C] font-serif">{formatLocaleNumber(language, sched.irrigation_probability * 100, { maximumFractionDigits: 0 })}%</p>
                            </div>
                          )}
                          {sched?.predicted_irrigation_minutes != null && sched?.pump_runtime_minutes == null && (
                            <div className="p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                              <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('wateringTimeLabel')}</p>
                              <p className="text-lg font-black text-[#1F2A1C] font-serif">{formatLocaleNumber(language, sched.predicted_irrigation_minutes, { maximumFractionDigits: 0 })} {t('minutesShort')}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {sched?.recommendation_source && (
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('recSourceTitle')}</p>
                            <p className="text-sm font-medium text-[#1F2A1C] fv-wrap">
                              {sched.recommendation_source === 'ml' ? t('recSourceML') : t('recSourceRule')}
                            </p>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${sched.recommendation_source === 'ml' ? 'border-[#16A34A]/30 text-[#16A34A] bg-[#16A34A]/10' : 'border-[#5E6A57]/30 text-[#5E6A57]'}`}>
                            {sched.recommendation_source === 'ml' ? t('recSourceML') : t('recSourceRule')}
                          </span>
                        </div>
                      )}

                      {!isStaleReading && sched?.irrigation_required_within_6h != null && (
                        <div className="flex items-center gap-2 p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: sched.irrigation_required_within_6h ? '#B3412E' : '#16A34A' }} />
                          <p className="text-sm font-medium text-[#1F2A1C] fv-wrap">
                            {sched.irrigation_required_within_6h ? t('neededWithin6h') : t('notNeededWithin6h')}
                          </p>
                        </div>
                      )}

                      {recReasons.length > 0 && (
                        <div className="p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                          <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold mb-1">{t('whySuggestionTitle')}</p>
                          <ul className="list-disc pl-5 space-y-1">
                            {recReasons.map((reason) => (
                              <li key={reason} className="text-sm text-[#1F2A1C] font-medium fv-wrap">{reason}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="flex items-center gap-2 text-xs text-[#5E6A57] font-medium">
                        <Clock className="w-3.5 h-3.5 flex-shrink-0" />
                        <span className="fv-wrap">
                          {t('recLastReadingLabel')}: {lastReadingAt ? formatLocaleDateTime(language, lastReadingAt) : t('recNoReadingYet')}
                        </span>
                      </div>

                      <p className="text-[11px] text-[#5E6A57] font-medium fv-wrap">{t('recAdvisoryOnly')}</p>
                    </>
                  )}
                </div>
              </FvCard>

              {/* Weather */}
              <FvCard className="min-w-0">
                <div className="fv-section-head flex items-center gap-1 mb-3">
                  <h3 className="fv-section-title">{t('navWeather')}</h3>
                  <span className="fv-section-subtitle">{t('weatherTodayCaption')}</span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-4">
                  <div className="text-center flex-1">
                    <div className="text-4xl font-black text-[#1F2A1C] font-serif">28°C</div>
                    <p className="text-sm text-[#5E6A57] mt-1">{t('partlyCloudyLabel')}</p>
                  </div>
                  <div className="flex gap-2">
                    <div className="p-2 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <div className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('metricHumidity')}</div>
                      <div className="text-sm font-bold text-[#1F2A1C]">65%</div>
                    </div>
                    <div className="p-2 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <div className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('windShortLabel')}</div>
                      <div className="text-sm font-bold text-[#1F2A1C]">12 km/h</div>
                    </div>
                    <div className="p-2 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <div className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">{t('rainShortLabel')}</div>
                      <div className="text-sm font-bold text-[#1F2A1C]">0.0 mm</div>
                    </div>
                  </div>
                </div>
              </FvCard>

              {/* Next Activities */}
              <FvCard className="min-w-0">
                <div className="fv-section-head flex items-center gap-1 mb-3">
                  <h3 className="fv-section-title">{t('nextActivitiesTitle')}</h3>
                  <span className="fv-section-subtitle">{t('todayScheduleCaption')}</span>
                </div>
                <div className="mt-1 space-y-3">
                  {activities.slice(0, 3).map((activity) => (
                    <div key={activity.id} className="flex items-center justify-between p-2.5 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#E2F0EA] text-[#16A34A]">
                          <Clock className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-[#1F2A1C] truncate fv-wrap">{activity.title || t('activityTitle')}</p>
                          <p className="text-xs text-[#5E6A57]">{activity.time || '—'}</p>
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${activity.status === 'completed' ? 'border-[#16A34A]/30 text-[#16A34A] bg-[#16A34A]/10' : activity.status === 'missed' ? 'border-[#B3412E]/30 text-[#B3412E] bg-[#B3412E]/10' : 'border-[#C98A1B]/30 text-[#C98A1B] bg-[#C98A1B]/10'}`}>
                        {activity.status || t('nextUpcomingActivity')}
                      </span>
                    </div>
                  ))}
                  {activities.length === 0 && (
                    <div className="p-4 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <p className="text-sm text-[#5E6A57] fv-wrap">{t('noActivitiesToday')}</p>
                    </div>
                  )}
                </div>
              </FvCard>
            </div>

             {/* Map column */}
            <div className="min-w-0 flex flex-col h-full self-start">
              <FvCard className="min-w-0 fv-map-card w-full flex flex-col" style={{ isolation: 'isolate', position: 'relative', zIndex: 0 }}>
                <div className="flex items-center justify-between mb-3 flex-shrink-0">
                  <h2 className="text-lg font-semibold text-[#1F2A1C]">{t('farmMapTitle')}</h2>
                  <div className="flex gap-1">
                    <button
                      onClick={() => setMapTiles('street')}
                      className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F6B3A] focus-visible:ring-offset-2 ${
                        mapTiles === 'street' ? 'bg-[#2F6B3A] text-white shadow-sm' : 'bg-[#FBF8F1] text-[#5E6A57] border border-[#E2DACA]'
                      }`}
                    >
                      {t('streetMapLabel')}
                    </button>
                    <button
                      onClick={() => setMapTiles('satellite')}
                      className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F6B3A] focus-visible:ring-offset-2 ${
                        mapTiles === 'satellite' ? 'bg-[#2F6B3A] text-white shadow-sm' : 'bg-[#FBF8F1] text-[#5E6A57] border border-[#E2DACA]'
                      }`}
                    >
                      {t('satelliteMapLabel')}
                    </button>
                    <button
                      onClick={() => {
                        if (mapRef.current) {
                          if (farmCoords) {
                            mapRef.current.flyTo(farmCoords, ZOOM_FARM);
                          } else {
                            mapRef.current.flyTo(MAP_CENTER, ZOOM_INDIA);
                          }
                        }
                      }}
                      className="w-9 h-9 rounded-xl flex items-center justify-center bg-white text-[#1F2A1C] shadow-sm border border-[#D9DDD4] hover:bg-[#F7F6F0]"
                      aria-label={t('recenterMapLabel')}
                      title={t('recenterMapLabel')}
                    >
                      <Target className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="relative w-full rounded-2xl overflow-hidden border border-[#E2DACA] h-[420px] lg:h-[560px]">
                  <MapContainer
                    ref={mapRef}
                    key={mapKey}
                    center={mapCenter}
                    zoom={mapZoom}
                    maxZoom={tileMaxZoom}
                    style={{ height: '100%', width: '100%' }}
                  >
                    <TileLayer url={tileUrl} attribution={tileAttribution} />
                    <TileErrorListener onTileError={() => setTileLoadFailed(true)} />
                    {/* Farm marker only if farm has real coordinates */}
                    {farmCoords && (
                      <Marker position={farmCoords}>
                        <Popup>
                          <div className="p-2">
                            <p className="text-sm font-bold text-[#1F2A1C] fv-wrap">
                              {activeFarm?.name || activeFarm?.farmName}
                            </p>
                            <p className="text-xs text-[#5E6A57] fv-wrap">
                              {activeFarm?.location || t('farmLocationFallback')}
                            </p>
                          </div>
                        </Popup>
                      </Marker>
                    )}
                    {/* Field markers */}
                    {activeFields.map((field) => {
                      const coords: [number, number] | null =
                        field.latitude != null && field.longitude != null
                          ? [field.latitude, field.longitude]
                          : null;
                      if (!coords) return null;
                      return (
                        <Marker key={field.id} position={coords}>
                          <Popup>
                            <div className="p-2">
                              <p className="text-sm font-bold text-[#1F2A1C] fv-wrap">
                                {field.name || field.fieldName}
                              </p>
                              <p className="text-xs text-[#5E6A57] fv-wrap">{field.cropType || t('fieldLabel')}</p>
                            </div>
                          </Popup>
                        </Marker>
                      );
                    })}
                  </MapContainer>
                  {/* Overlay: tile load failure */}
                  {tileLoadFailed && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-[#FBF8F1]/90 backdrop-blur-sm">
                      <div className="w-10 h-10 rounded-full bg-[#E2DACA]/50 flex items-center justify-center text-[#5E6A57] mb-3">
                        <AlertTriangle className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-medium text-[#1F2A1C] fv-wrap">{t('mapTilesLoadFail')}</p>
                      <p className="text-xs text-[#5E6A57] mt-1 fv-wrap">{t('mapTilesLoadFailHint')}</p>
                    </div>
                  )}
                  {!tileLoadFailed && activeFields.length > 0 && !farmCoords && !anyFieldHasCoords && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-[#F6F1E7]/90 backdrop-blur-sm">
                      <div className="w-10 h-10 rounded-full bg-[#E2DACA]/50 flex items-center justify-center text-[#5E6A57] mb-3">
                        <Compass className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-medium text-[#1F2A1C] fv-wrap">{t('mapNoCoordsTitle')}</p>
                      <p className="text-xs text-[#5E6A57] mt-1 fv-wrap">{t('mapNoCoordsHint')}</p>
                    </div>
                  )}
                  {!tileLoadFailed && activeFields.length === 0 && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-[#F6F1E7]/90 backdrop-blur-sm">
                      <div className="w-10 h-10 rounded-full bg-[#E2DACA]/50 flex items-center justify-center text-[#5E6A57] mb-3">
                        <Compass className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-medium text-[#1F2A1C] fv-wrap">{t('mapNoFieldsTitle')}</p>
                      <p className="text-xs text-[#5E6A57] mt-1 fv-wrap">{t('mapNoFieldsHint')}</p>
                    </div>
                  )}
                  {/* Map controls overlay */}
                  <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
                    <button
                      onClick={() => mapRef.current?.zoomIn()}
                      className="w-9 h-9 rounded-xl flex items-center justify-center bg-white text-[#1F2A1C] shadow-sm border border-[#D9DDD4] hover:bg-[#F7F6F0]"
                      aria-label={t('zoomInLabel')}
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => mapRef.current?.zoomOut()}
                      className="w-9 h-9 rounded-xl flex items-center justify-center bg-white text-[#1F2A1C] shadow-sm border border-[#D9DDD4] hover:bg-[#F7F6F0]"
                      aria-label={t('zoomOutLabel')}
                    >
                      <Minimize2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => {
                        if (mapRef.current) {
                          if (farmCoords) {
                            mapRef.current.flyTo(farmCoords, ZOOM_FARM);
                          } else {
                            mapRef.current.flyTo(MAP_CENTER, ZOOM_INDIA);
                          }
                        }
                      }}
                      className="w-9 h-9 rounded-xl flex items-center justify-center bg-white text-[#1F2A1C] shadow-sm border border-[#D9DDD4] hover:bg-[#F7F6F0]"
                      aria-label={t('resetViewLabel')}
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => {
                        if (mapRef.current) {
                          const coords = activeFields
                            .filter((f) => f.latitude != null && f.longitude != null)
                            .map((f) => [f.latitude, f.longitude] as [number, number]);
                          if (coords.length > 0) {
                            const b = new LatLngBounds(coords);
                            mapRef.current.fitBounds(b.pad(0.15));
                          }
                        }
                      }}
                      className="w-9 h-9 rounded-xl flex items-center justify-center bg-white text-[#1F2A1C] shadow-sm border border-[#D9DDD4] hover:bg-[#F7F6F0]"
                      aria-label={t('fitFieldsLabel')}
                    >
                      <Compass className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => {
                        if (navigator.geolocation) {
                          navigator.geolocation.getCurrentPosition((pos) => {
                            const { latitude, longitude } = pos.coords;
                            if (mapRef.current) {
                              mapRef.current.flyTo([latitude, longitude], 15);
                            }
                          });
                        }
                      }}
                      className="w-9 h-9 rounded-xl flex items-center justify-center bg-white text-[#1F2A1C] shadow-sm border border-[#D9DDD4] hover:bg-[#F7F6F0]"
                      aria-label={t('myLocationLabel')}
                    >
                      <Target className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </FvCard>
            </div>
          </div>

          {fieldsNeedingAttention.length > 0 && (
            <div className="p-4 rounded-xl border border-[#B3412E]/30 bg-[#B3412E]/10 flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-[#B3412E]" />
              <div>
                <p className="text-sm font-bold text-[#1F2A1C] fv-wrap">
                  {fieldsNeedingAttention.length === 1
                    ? t('fieldsNeedAttentionOne')
                    : t('fieldsNeedAttentionMany', undefined, { count: fieldsNeedingAttention.length })}
                </p>
                <p className="text-xs text-[#5E6A57] fv-wrap">{t('checkFieldsCaption')}</p>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
