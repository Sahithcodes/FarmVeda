import React, { useState, useRef, useEffect } from 'react';
import { Map } from 'leaflet';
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
import { AlertTriangle, Compass, Clock, ChevronDown, MapPin } from 'lucide-react';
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
}

const MAP_CENTER: [number, number] = [20.5937, 78.9629];
const ZOOM_FARM = 15;
const MAX_ZOOM = 18;
const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY ?? '';
const MAPTILER_STREET_URL = `https://api.maptiler.com/maps/streets/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`;
const MAPTILER_SATELLITE_URL = `https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`;
const MAPTILER_ATTRIBUTION = '&copy; <a href="https://www.maptiler.com/copyright/" target="_blank">© MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap contributors</a>';

const TARGET_LOW = 45;
const TARGET_HIGH = 75;

// Invisible leaflet layer that forwards map click events to a callback prop.
function MapClickListener({ onMapClick }: { onMapClick?: (lat: number, lng: number) => void }) {
  useMapEvents({
    click: (e: any) => {
      if (onMapClick) onMapClick(e.latlng.lat, e.latlng.lng);
    },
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
}) => {
  const { t } = useLanguage();
  const [mapTiles, setMapTiles] = useState<'street' | 'satellite'>('street');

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

  const hasMapKey = MAPTILER_KEY.length > 0;
  const tileUrl = mapTiles === 'street' ? MAPTILER_STREET_URL : MAPTILER_SATELLITE_URL;
  const tileAttribution = MAPTILER_ATTRIBUTION;

  const farmCoords: [number, number] | null =
    activeFarm?.latitude != null && activeFarm?.longitude != null
      ? [activeFarm.latitude, activeFarm.longitude]
      : null;
  const fieldCoords: [number, number] | null =
    selectedField?.latitude != null && selectedField?.longitude != null
      ? [selectedField.latitude, selectedField.longitude]
      : null;
  const mapCenter = farmCoords || MAP_CENTER;
  const mapZoom = farmCoords ? ZOOM_FARM : 5;

  // Re-center on farm change by remounting the map when coordinates change.
  const mapKey = `${farmCoords?.join(',') ?? 'default'}-${fieldCoords?.join(',') ?? 'none'}`;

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
              Register your agricultural land to begin monitoring soil moisture, root telemetry, weather forecasts, and smart irrigation schedules.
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
                  <div className="flex flex-wrap items-center gap-3 w-full">
                    <button
                      onClick={() => activeFarm && onSelectFarm(activeFarm.id)}
                      className="fv-header-chip flex-1 min-w-[180px]"
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5E6A57] block mb-1">Farm</span>
                      <span className="whitespace-normal">{activeFarm?.name || activeFarm?.farmName || t('selectFarm')}</span>
                      <ChevronDown className="w-3 h-3 ml-auto" />
                    </button>
                    {selectedField && (
                      <button
                        onClick={() => onSelectField(selectedField.id)}
                        className="fv-header-chip flex-1 min-w-[180px]"
                      >
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5E6A57] block mb-1">Field</span>
                        <span className="whitespace-normal">{selectedField.name || selectedField.fieldName || t('selectField')}</span>
                        <ChevronDown className="w-3 h-3 ml-auto" />
                      </button>
                    )}
                  </div>
                </div>
                {isDemo && (
                  <div className="mt-3 flex items-center gap-2">
                    <span className="fv-badge-demo">Demo data</span>
                    <span className="text-[11px] text-[#5E6A57] font-medium fv-wrap">
                      Synthetic demonstration records — advisory only.
                    </span>
                  </div>
                )}
              </FvCard>

              {/* Soil Moisture by Field */}
              <FvCard className="min-w-0">
                <div className="fv-section-head flex items-center gap-1 mb-3">
                  <h3 className="fv-section-title">Soil Moisture by Field</h3>
                  <span className="fv-section-subtitle">Target range 45%–75% · Tap a field to view details</span>
                </div>
                <div className="mt-1 space-y-3">
                  {activeFields.length > 0 ? (
                    activeFields.map((field) => {
                      const reading = latestReading && latestReading.fieldId === field.id ? latestReading : null;
                      const moisture = reading?.soilMoisture ?? null;
                      const inTarget = moisture != null && moisture >= TARGET_LOW && moisture <= TARGET_HIGH;
                      const statusColor = moisture == null ? '#9CA3AF' : inTarget ? '#16A34A' : moisture < TARGET_LOW ? '#B3412E' : '#C98A1B';
                      const statusText = moisture == null ? 'No data' : inTarget ? 'Target' : moisture < TARGET_LOW ? 'Low' : 'High';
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
                              <span>Target {TARGET_LOW}–{TARGET_HIGH}%</span>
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
                    <FvEmptyState title="No fields" message="Add fields to see soil moisture status." />
                  )}
                </div>
              </FvCard>

              {/* Irrigation Recommendation */}
              <FvCard className="min-w-0">
                <div className="fv-section-head flex items-center gap-1 mb-3">
                  <h3 className="fv-section-title">Irrigation Recommendation</h3>
                  <span className="fv-section-subtitle">AI-generated · Advisory only — does not activate the pump</span>
                </div>
                <div className="mt-1 space-y-4">
                  {irrigationSchedule && (irrigationSchedule.recommendation_source || irrigationSchedule.irrigation_probability != null || irrigationSchedule.predicted_irrigation_minutes != null) ? (
                    <>
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">Source</p>
                          <p className="text-sm font-medium text-[#1F2A1C]">
                            {irrigationSchedule.recommendation_source || '—'}
                          </p>
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${irrigationSchedule.recommendation_source === 'ml' ? 'border-[#16A34A]/30 text-[#16A34A] bg-[#16A34A]/10' : 'border-[#5E6A57]/30 text-[#5E6A57]'}`}>
                          {irrigationSchedule.recommendation_source === 'ml' ? 'ML Model' : 'Rule-based'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                          <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">Probability</p>
                          <p className="text-lg font-black text-[#1F2A1C] font-serif">
                            {irrigationSchedule.irrigation_probability != null ? (irrigationSchedule.irrigation_probability * 100).toFixed(0) + '%' : '—'}
                          </p>
                        </div>
                        <div className="p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                          <p className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">Duration</p>
                          <p className="text-lg font-black text-[#1F2A1C] font-serif">
                            {irrigationSchedule.predicted_irrigation_minutes != null ? irrigationSchedule.predicted_irrigation_minutes + ' min' : '—'}
                          </p>
                        </div>
                      </div>
                      {irrigationSchedule.irrigation_required_within_6h != null && (
                        <div className="flex items-center gap-2 p-3 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: irrigationSchedule.irrigation_required_within_6h ? '#B3412E' : '#16A34A' }} />
                          <p className="text-sm font-medium text-[#1F2A1C]">
                            {irrigationSchedule.irrigation_required_within_6h ? 'Irrigation needed within 6 hours' : 'No irrigation needed within 6 hours'}
                          </p>
                        </div>
                      )}
                      {irrigationSchedule.warnings && irrigationSchedule.warnings.length > 0 && (
                        <div className="mt-3 p-3 rounded-xl border border-[#C98A1B]/30 bg-[#C98A1B]/10">
                          <p className="text-sm text-[#C98A1B] font-medium fv-wrap">{irrigationSchedule.warnings.join(', ')}</p>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="p-6 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <p className="text-sm text-[#5E6A57] font-medium fv-wrap">No recommendation yet. Needs a recent sensor reading.</p>
                    </div>
                  )}
                </div>
              </FvCard>

              {/* Weather */}
              <FvCard className="min-w-0">
                <div className="fv-section-head flex items-center gap-1 mb-3">
                  <h3 className="fv-section-title">Weather</h3>
                  <span className="fv-section-subtitle">Current conditions</span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-4">
                  <div className="text-center flex-1">
                    <div className="text-4xl font-black text-[#1F2A1C] font-serif">28°C</div>
                    <p className="text-sm text-[#5E6A57] mt-1">Partly Cloudy</p>
                  </div>
                  <div className="flex gap-2">
                    <div className="p-2 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <div className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">Humidity</div>
                      <div className="text-sm font-bold text-[#1F2A1C]">65%</div>
                    </div>
                    <div className="p-2 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <div className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">Wind</div>
                      <div className="text-sm font-bold text-[#1F2A1C]">12 km/h</div>
                    </div>
                    <div className="p-2 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <div className="text-xs text-[#5E6A57] uppercase tracking-wider font-bold">Rain</div>
                      <div className="text-sm font-bold text-[#1F2A1C]">0.0 mm</div>
                    </div>
                  </div>
                </div>
              </FvCard>

              {/* Next Activities */}
              <FvCard className="min-w-0">
                <div className="fv-section-head flex items-center gap-1 mb-3">
                  <h3 className="fv-section-title">Next Activities</h3>
                  <span className="fv-section-subtitle">Today's schedule</span>
                </div>
                <div className="mt-1 space-y-3">
                  {activities.slice(0, 3).map((activity) => (
                    <div key={activity.id} className="flex items-center justify-between p-2.5 rounded-xl border border-[#E2DACA] bg-[#FBF8F1]">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#E2F0EA] text-[#16A34A]">
                          <Clock className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-[#1F2A1C] truncate fv-wrap">{activity.title || 'Activity'}</p>
                          <p className="text-xs text-[#5E6A57]">{activity.time || '—'}</p>
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${activity.status === 'completed' ? 'border-[#16A34A]/30 text-[#16A34A] bg-[#16A34A]/10' : activity.status === 'missed' ? 'border-[#B3412E]/30 text-[#B3412E] bg-[#B3412E]/10' : 'border-[#C98A1B]/30 text-[#C98A1B] bg-[#C98A1B]/10'}`}>
                        {activity.status || 'Upcoming'}
                      </span>
                    </div>
                  ))}
                  {activities.length === 0 && (
                    <div className="p-4 rounded-xl border border-[#E2DACA] bg-[#FBF8F1] text-center">
                      <p className="text-sm text-[#5E6A57] fv-wrap">No activities scheduled for today.</p>
                    </div>
                  )}
                </div>
              </FvCard>
            </div>

            {/* Map column */}
            <div className="min-w-0 flex flex-col h-full self-start">
              <FvCard className="min-w-0 fv-map-card w-full flex flex-col" style={{ isolation: 'isolate', position: 'relative', zIndex: 0 }}>
                <div className="flex items-center justify-between mb-3 flex-shrink-0">
                  <h2 className="text-lg font-semibold text-[#1F2A1C]">Farm Map</h2>
                  <div className="flex gap-1">
                    <button
                      onClick={() => setMapTiles('street')}
                      className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F6B3A] focus-visible:ring-offset-2 ${
                        mapTiles === 'street' ? 'bg-[#2F6B3A] text-white shadow-sm' : 'bg-[#FBF8F1] text-[#5E6A57] border border-[#E2DACA]'
                      }`}
                    >
                      Street
                    </button>
                    <button
                      onClick={() => setMapTiles('satellite')}
                      className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F6B3A] focus-visible:ring-offset-2 ${
                        mapTiles === 'satellite' ? 'bg-[#2F6B3A] text-white shadow-sm' : 'bg-[#FBF8F1] text-[#5E6A57] border border-[#E2DACA]'
                      }`}
                    >
                      Satellite
                    </button>
                  </div>
                </div>
                <div className="relative w-full rounded-2xl overflow-hidden border border-[#E2DACA] flex-1 min-h-0">
                  <MapContainer
                    ref={mapRef}
                    key={mapKey}
                    center={mapCenter}
                    zoom={mapZoom}
                    maxZoom={MAX_ZOOM}
                    style={{ height: '100%', width: '100%' }}
                  >
                    <MapClickListener onMapClick={onMapClick} />
                    <TileLayer url={tileUrl} attribution={tileAttribution} />
                    <Marker position={mapCenter}>
                      <Popup>
                        <div className="p-2">
                          <p className="text-sm font-bold text-[#1F2A1C] fv-wrap">
                            {activeFarm?.name || activeFarm?.farmName}
                          </p>
                          <p className="text-xs text-[#5E6A57] fv-wrap">
                            {activeFarm?.location || 'Farm location'}
                          </p>
                        </div>
                      </Popup>
                    </Marker>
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
                              <p className="text-xs text-[#5E6A57] fv-wrap">{field.cropType || 'Field'}</p>
                            </div>
                          </Popup>
                        </Marker>
                      );
                    })}
                  </MapContainer>
                  {activeFields.length > 0 && activeFields.every((f) => !f.latitude || !f.longitude) && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-[#F6F1E7]/90 backdrop-blur-sm">
                      <div className="w-10 h-10 rounded-full bg-[#E2DACA]/50 flex items-center justify-center text-[#5E6A57] mb-3">
                        <Compass className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-medium text-[#1F2A1C] fv-wrap">No field coordinates</p>
                      <p className="text-xs text-[#5E6A57] mt-1 fv-wrap">Add farm/field location to see markers</p>
                    </div>
                  )}
                  {!hasMapKey && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-[#FBF8F1]/90 backdrop-blur-sm">
                      <div className="w-10 h-10 rounded-full bg-[#E2DACA]/50 flex items-center justify-center text-[#5E6A57] mb-3">
                        <MapPin className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-medium text-[#1F2A1C] fv-wrap">Map tiles unavailable</p>
                      <p className="text-xs text-[#5E6A57] mt-1 fv-wrap">Add VITE_MAPTILER_KEY to .env</p>
                    </div>
                  )}
                  {activeFields.length === 0 && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-[#F6F1E7]/90 backdrop-blur-sm">
                      <div className="w-10 h-10 rounded-full bg-[#E2DACA]/50 flex items-center justify-center text-[#5E6A57] mb-3">
                        <Compass className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-medium text-[#1F2A1C] fv-wrap">No fields to map</p>
                      <p className="text-xs text-[#5E6A57] mt-1 fv-wrap">Register a farm to see the map</p>
                    </div>
                  )}
                </div>
              </FvCard>
            </div>
          </div>

          {fieldsNeedingAttention.length > 0 && (
            <div className="p-4 rounded-xl border border-[#B3412E]/30 bg-[#B3412E]/10 flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-[#B3412E]" />
              <div>
                <p className="text-sm font-bold text-[#1F2A1C] fv-wrap">
                  {fieldsNeedingAttention.length} field{fieldsNeedingAttention.length !== 1 ? 's' : ''} need attention
                </p>
                <p className="text-xs text-[#5E6A57] fv-wrap">Check soil moisture and irrigation status for affected fields.</p>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
