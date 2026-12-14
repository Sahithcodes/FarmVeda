import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Map, LatLngBounds, divIcon } from 'leaflet';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  CircleMarker,
  useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useLanguage } from '../../i18n/LanguageContext';
import type { Farm, Field, Sensor, SensorReading as BaseSensorReading } from '../../types';
import {
  MapPin,
  Droplets,
  Wifi,
  WifiOff,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  Search,
  Filter,
  Layers,
  Compass,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Sun,
  CloudRain,
  Droplets as DropletsIcon,
  MoreHorizontal,
  ChevronDown,
  X,
  Plus,
  Target,
  Info,
  Satellite,
} from 'lucide-react';

interface MapField extends Field {
  latitude?: number;
  longitude?: number;
}

interface MapSensor extends Sensor {
  latitude?: number;
  longitude?: number;
}

interface FarmMapProps {
  farms: Farm[];
  fields: Field[];
  sensors: Sensor[];
  latestReading?: BaseSensorReading;
  selectedFarmId: string;
  selectedFieldId: string;
  selectedMapFieldId: string | null;
  mapView: 'farm' | 'field' | 'detail';
  mapLayers: Record<string, boolean>;
  fieldFilter: string;
  activeFarm?: Farm | undefined;
  onFieldSelect: (fieldId: string) => void;
  onMapFieldClick: (fieldId: string) => void;
  onViewChange: (view: 'farm' | 'field' | 'detail') => void;
  onLayerToggle: (layer: string, enabled: boolean) => void;
  onFilterChange: (filter: string) => void;
  onFullscreen: () => void;
  onResetView: () => void;
  backendMode: boolean;
  onMapClick?: (lat: number, lng: number) => void;
}

// MapTiler configuration (same pattern as DashboardView.tsx)
const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY ?? '';
const MAPTILER_STREET_URL = `https://api.maptiler.com/maps/streets/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`;
const MAPTILER_SATELLITE_URL = `https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`;
const MAPTILER_ATTRIBUTION =
  '&copy; <a href="https://www.maptiler.com/copyright/" target="_blank">© MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap contributors</a>';

const DEFAULT_CENTER: [number, number] = [20.5937, 78.9629]; // India centre
const ZOOM_FARM = 15;
const ZOOM_ALL = 6;
const MAX_ZOOM = 18;

const TARGET_LOW = 45;
const TARGET_HIGH = 75;

function getFieldMoisture(field: Field, latestReading?: BaseSensorReading): number | null {
  const reading = latestReading && latestReading.fieldId === field.id ? latestReading : null;
  return reading?.soilMoisture ?? reading?.moisturePercent ?? null;
}

function getFieldStatus(moisture: number | null): string {
  if (moisture === null) return 'unknown';
  if (moisture < TARGET_LOW) return 'dry';
  if (moisture > TARGET_HIGH) return 'wet';
  return 'optimal';
}

function getStatusColor(status: string): string {
  switch (status) {
    case 'dry': return '#F4B740';
    case 'wet': return '#3AA86B';
    case 'optimal': return '#347b4c';
    default: return '#917953';
  }
}

function getStatusLabel(status: string): string {
  switch (status) {
    case 'dry': return 'Needs Water';
    case 'wet': return 'Saturated';
    case 'optimal': return 'Optimal';
    default: return 'No Data';
  }
}

function getFieldMarkerIcon(status: string) {
  const color = getStatusColor(status);
  return divIcon({
    className: 'farm-field-marker',
    html: `
      <div style="
        display:flex; align-items:center; justify-content:center;
        width:28px; height:28px; border-radius:50%;
        background:${color}; border:3px solid #ffffff; box-shadow:0 2px 6px rgba(0,0,0,0.3);
      ">
        <div style="width:14px; height:14px; border-radius:50%; background:#ffffff; border:2px solid ${color};"></div>
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

function getSensorIcon(status: string) {
  const isOnline = status === 'online' || status === 'active';
  const color = isOnline ? '#347b4c' : '#E5533B';
  return divIcon({
    className: 'farm-sensor-marker',
    html: `
      <div style="
        display:flex; align-items:center; justify-content:center;
        width:20px; height:20px; border-radius:50%;
        background:${color}; border:2px solid #ffffff; box-shadow:0 1px 4px rgba(0,0,0,0.3);
      ">
        <div style="width:8px; height:8px; border-radius:50%; background:#ffffff;"></div>
      </div>
    `,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    popupAnchor: [0, -10],
  });
}

// Invisible leaflet layer that forwards map click events to a callback prop.
function MapClickListener({ onMapClick }: { onMapClick?: (lat: number, lng: number) => void }) {
  useMapEvents({
    click: (e: any) => {
      if (onMapClick) onMapClick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

export const FarmMap: React.FC<FarmMapProps> = ({
  farms,
  fields,
  sensors,
  latestReading,
  selectedFarmId,
  selectedFieldId,
  selectedMapFieldId,
  mapView,
  mapLayers,
  fieldFilter,
  onFieldSelect,
  onMapFieldClick,
  onViewChange,
  onLayerToggle,
  onFilterChange,
  onFullscreen,
  onResetView,
  backendMode,
  onMapClick,
}) => {
  const { t, language } = useLanguage();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | null>(null);
  const [mapTiles, setMapTiles] = useState<'street' | 'satellite'>('street');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoveredFieldId, setHoveredFieldId] = useState<string | null>(null);

  const activeFarm = farms.find((f) => f.id === selectedFarmId) || farms[0];
  const activeFields = fields.filter(
    (f) => f.farmId === (activeFarm?.id || selectedFarmId)
  );

  const filteredFields = useMemo(() => {
    let result = activeFields;
    if (fieldFilter !== 'all') {
      result = result.filter((f) => f.cropType === fieldFilter);
    }
    return result;
  }, [activeFields, fieldFilter]);

  const cropTypes = useMemo(() => {
    return [...new Set(filteredFields.map((f) => f.cropType))].filter(Boolean);
  }, [filteredFields]);

  const farmCoords: [number, number] | null =
    activeFarm?.latitude != null && activeFarm?.longitude != null
      ? [activeFarm.latitude, activeFarm.longitude]
      : null;
  const mapCenter = farmCoords || DEFAULT_CENTER;
  const mapZoom = farmCoords ? ZOOM_FARM : ZOOM_ALL;

  const mapKey = `${farmCoords?.join(',') ?? 'default'}-${mapTiles}`;

  const hasMapKey = MAPTILER_KEY.length > 0 && !MAPTILER_KEY.includes('replace-with');
  const tileUrl = mapTiles === 'street' ? MAPTILER_STREET_URL : MAPTILER_SATELLITE_URL;

  const fieldsWithCoords = filteredFields.filter(
    (f) => f.latitude != null && f.longitude != null
  );
  const fieldsWithoutCoords = filteredFields.filter(
    (f) => f.latitude == null || f.longitude == null
  );

  const tileAttribution = MAPTILER_ATTRIBUTION;

  // Re-centre + invalidate size on mount and resize
  useEffect(() => {
    const handleResize = () => {
      if (mapRef.current) {
        mapRef.current.invalidateSize();
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [mapKey]);

  // Fullscreen toggle
  const toggleFullscreen = useCallback(() => {
    const el = mapContainerRef.current;
    if (!el) return;
    if (isFullscreen) {
      document.exitFullscreen?.();
    } else {
      el.requestFullscreen?.();
    }
  }, [isFullscreen]);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Locate user
  const locateUser = useCallback(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      const { latitude, longitude } = pos.coords;
      if (mapRef.current) {
        mapRef.current.flyTo([latitude, longitude], 15);
      }
    });
  }, []);

  // Fit all farms/fields with coords
  const fitAllFarms = useCallback(() => {
    if (!mapRef.current) return;
    const coords = fields
      .filter((f) => f.latitude != null && f.longitude != null)
      .map((f) => [f.latitude, f.longitude] as [number, number]);
    if (coords.length > 0) {
      const bounds = new LatLngBounds(coords);
      mapRef.current.fitBounds(bounds.pad(0.15));
    }
  }, [fields]);

  const getFieldPopupContent = (field: Field) => {
    const moisture = getFieldMoisture(field, latestReading);
    const status = getFieldStatus(moisture);
    const statusColor = getStatusColor(status);
    const sensor = sensors.find((s) => s.fieldId === field.id);
    const sensorStatus = sensor?.status || 'offline';

    return (
      <div className="min-w-[200px] p-2 bg-[#ffffff] rounded-xl shadow-xl border border-[#e2e8ea]">
        <div className="flex items-start justify-between mb-2">
          <div>
            <h4 className="font-bold text-sm text-[#1f2a1c] fv-wrap">
              {field.name || field.fieldName || 'Field'}
            </h4>
            <p className="text-[10px] text-[#5e6a57] font-medium uppercase tracking-wider mb-1">
              {field.cropType || '—'}
            </p>
            <p className="text-[10px] text-[#917953]">
              {field.soilType || '—'} • {field.areaAcres ?? field.fieldArea ?? 0} ac
            </p>
          </div>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
              moisture == null
                ? 'border-[#917953]/30 text-[#917953] bg-[#917953]/10'
                : status === 'dry'
                ? 'border-[#f4b740]/30 text-[#f4b740] bg-[#f4b740]/10'
                : status === 'wet'
                ? 'border-[#3aa86b]/30 text-[#3aa86b] bg-[#3aa86b]/10'
                : 'border-[#347b4c]/30 text-[#347b4c] bg-[#347b4c]/10'
            }`}
          >
            {getStatusLabel(status)}
          </span>
        </div>

        {moisture != null && (
          <div className="mb-2">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs text-[#5e6a57] font-semibold">Soil Moisture</span>
              <span className={`text-sm font-bold ${getStatusColor(status)}`}>
                {moisture.toFixed(0)}%
              </span>
            </div>
            <div className="h-1.5 bg-[#e4ebe1] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  backgroundColor: statusColor,
                  width: `${Math.min(100, Math.max(0, moisture))}%`,
                }}
              />
            </div>
          </div>
        )}

        {sensor && (
          <div className="flex items-center gap-2 text-xs text-[#5e6a57]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                sensorStatus === 'online' || sensorStatus === 'active'
                  ? 'bg-[#347b4c]'
                  : 'bg-[#e5533b]'
              }`}
            />
            <span>{sensor.sensorCode || sensor.sensorName || 'Sensor'} • {sensorStatus}</span>
          </div>
        )}

        <div className="mt-2 pt-2 border-t border-[#e2e8ea]/50">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onFieldSelect(field.id);
            }}
            className="w-full py-2 px-3 rounded-lg text-xs font-bold text-[#347b4c] bg-[#e8f3ec] border border-[#347b4c]/20 hover:bg-[#347b4c] hover:text-white transition-colors cursor-pointer"
          >
            View Field Details
          </button>
        </div>
      </div>
    );
  };

  if (filteredFields.length === 0 && fields.length === 0) {
    return (
      <div className="dashboard-card flex-1 flex flex-col overflow-hidden">
        <div className="farm-map-header flex items-center justify-between pb-3 border-b border-[#d9ddd4]">
          <h2 className="farm-map-header-title">Farm Map</h2>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="empty-state text-center">
            <div className="empty-state-icon bg-[#f4b740]/15 text-[#F4B740] mx-auto">
              <MapPin className="w-8 h-8" />
            </div>
            <h3 className="empty-state-title">No Fields Registered</h3>
            <p className="empty-state-message max-w-xs">
              Register a farm and add fields to visualize them on the map.
            </p>
            <button className="empty-state-action mx-auto">
              <Plus className="w-3.5 h-3.5" />
              <span>Register First Farm</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-card flex-1 flex flex-col overflow-hidden">
      {/* Map Header - Toolbar */}
      <div className="farm-map-header flex-shrink-0">
        <div className="farm-map-header-primary flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#d9ddd4]">
          <div className="flex items-center gap-2">
            <h2 className="farm-map-header-title">Farm Map</h2>
            {activeFarm && (
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#e4ebe1] text-[#347b4c]">
                {filteredFields.length} {filteredFields.length === 1 ? 'Field' : 'Fields'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {cropTypes.length > 1 && (
              <div className="relative hidden sm:block">
                <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#917953]" />
                <select
                  value={fieldFilter}
                  onChange={(e) => onFilterChange(e.target.value)}
                  className="pl-9 pr-7 py-1.5 bg-[#f7f6f0] border border-[#d9ddd4] rounded-xl text-xs font-medium text-[#202a23] focus:outline-none focus:border-[#347b4c] focus:ring-2 focus:ring-[#347b4c]/20 appearance-none cursor-pointer min-w-[120px]"
                >
                  <option value="all">All Crops</option>
                  {cropTypes.map((crop) => (
                    <option key={crop} value={crop}>{crop}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Basemap toggle */}
            <div className="flex gap-1">
              <button
                onClick={() => setMapTiles('street')}
                className={`min-h-[36px] min-w-[36px] px-2.5 py-1 rounded-xl text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#347b4c] ${
                  mapTiles === 'street'
                    ? 'bg-[#347b4c] text-white shadow-sm'
                    : 'bg-[#f7f6f0] text-[#917953] border border-[#d9ddd4]'
                }`}
                aria-label="Street view"
              >
                Street
              </button>
              <button
                onClick={() => setMapTiles('satellite')}
                className={`min-h-[36px] min-w-[36px] px-2.5 py-1 rounded-xl text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#347b4c] ${
                  mapTiles === 'satellite'
                    ? 'bg-[#347b4c] text-white shadow-sm'
                    : 'bg-[#f7f6f0] text-[#917953] border border-[#d9ddd4]'
                }`}
                aria-label="Satellite view"
              >
                Satellite
              </button>
            </div>
          </div>
        </div>

        <div className="farm-map-header-secondary flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          {/* Layer Toggles */}
          <div className="farm-map-toolbar-group flex items-center gap-1.5" role="group" aria-label="Map layers">
            {[
              { key: 'sensors', label: 'Sensors', icon: Wifi, activeIcon: WifiOff },
              { key: 'boundaries', label: 'Boundaries', icon: MapPin },
              { key: 'moistureZones', label: 'Moisture', icon: DropletsIcon },
            ].map((layer) => (
              <button
                key={layer.key}
                onClick={() => onLayerToggle(layer.key, !mapLayers[layer.key])}
                className={`farm-map-toolbar-btn px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                  mapLayers[layer.key]
                    ? 'bg-[#347b4c] text-white shadow-sm'
                    : 'bg-[#f7f6f0] text-[#917953] border border-[#d9ddd4]'
                }`}
                title={layer.label}
                aria-pressed={mapLayers[layer.key]}
              >
                <layer.icon className="w-3.5 h-3.5" />
                <span className="ml-1.5 hidden sm:inline">{layer.label}</span>
              </button>
            ))}
          </div>

          {/* View Controls */}
          <div className="farm-map-toolbar-group flex items-center gap-1.5" role="group" aria-label="Map view">
            {[
              { key: 'farm', label: 'Farm', icon: Target },
              { key: 'field', label: 'Field', icon: MapPin },
              { key: 'detail', label: 'Detail', icon: Info },
            ].map((view) => (
              <button
                key={view.key}
                onClick={() => onViewChange(view.key as 'farm' | 'field' | 'detail')}
                className={`farm-map-toolbar-btn px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                  mapView === view.key
                    ? 'bg-[#347b4c] text-white shadow-sm'
                    : 'bg-[#f7f6f0] text-[#917953] border border-[#d9ddd4]'
                }`}
                aria-pressed={mapView === view.key}
              >
                <view.icon className="w-3.5 h-3.5" />
                <span className="ml-1.5 hidden sm:inline">{view.label}</span>
              </button>
            ))}
          </div>

          {/* Map Controls */}
          <div className="farm-map-toolbar-group flex items-center gap-1.5" role="group" aria-label="Map controls">
            <button
              onClick={locateUser}
              className="farm-map-toolbar-btn p-1.5 rounded-xl transition-colors hover:bg-[#e4ebe1] text-[#917953]"
              aria-label="My Location"
              title="My Location"
            >
              <MapPin className="w-4 h-4" />
            </button>
            <button
              onClick={fitAllFarms}
              className="farm-map-toolbar-btn p-1.5 rounded-xl transition-colors hover:bg-[#e4ebe1] text-[#917953]"
              aria-label="Fit All Farms"
              title="Fit All Farms"
            >
              <Compass className="w-4 h-4" />
            </button>
            <button
              onClick={toggleFullscreen}
              className={`farm-map-toolbar-btn p-1.5 rounded-xl transition-colors hover:bg-[#e4ebe1] text-[#917953]`}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              onClick={onResetView}
              className="farm-map-toolbar-btn p-1.5 rounded-xl transition-colors hover:bg-[#e4ebe1] text-[#917953]"
              aria-label="Reset View"
              title="Reset View"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Map Canvas */}
      <div
        ref={mapContainerRef}
        className="farm-map-canvas flex-1 relative overflow-hidden min-h-0"
      >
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

          {/* Farm marker (centre) */}
          {farmCoords && mapLayers.boundaries !== false && (
            <Marker position={farmCoords}>
              <Popup>
                <div className="p-2 bg-[#ffffff] rounded-xl shadow border border-[#e2e8ea]">
                  <h4 className="font-bold text-sm text-[#1f2a1c] fv-wrap mb-1">
                    {activeFarm?.name || activeFarm?.farmName || 'Farm'}
                  </h4>
                  <p className="text-xs text-[#5e6a57] fv-wrap mb-1">
                    {activeFarm?.location || 'Farm location'}
                  </p>
                  <p className="text-[10px] text-[#917953]">
                    {filteredFields.length} field{filteredFields.length !== 1 ? 's' : ''}
                  </p>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Field markers */}
          {mapLayers.boundaries !== false && filteredFields.map((field) => {
            const coords: [number, number] | null =
              field.latitude != null && field.longitude != null
                ? [field.latitude, field.longitude]
                : null;
            if (!coords) return null;
            const moisture = getFieldMoisture(field, latestReading);
            const status = getFieldStatus(moisture);
            const isSelected = selectedMapFieldId === field.id;

            return (
              <Marker
                key={field.id}
                position={coords}
                icon={getFieldMarkerIcon(status)}
                eventHandlers={{
                  click: (e: any) => {
                    e.stopPropagation();
                    onMapFieldClick(field.id);
                  },
                }}
              >
                <Popup>
                  {getFieldPopupContent(field)}
                </Popup>
              </Marker>
            );
          })}

          {/* Sensor markers */}
          {mapLayers.sensors && sensors
            .filter((s) => filteredFields.some((f) => f.id === s.fieldId))
            .map((sensor) => {
              const field = filteredFields.find((f) => f.id === sensor.fieldId);
              if (!field || field.latitude == null || field.longitude == null) return null;
              const coords: [number, number] = [field.latitude, field.longitude];
              const isOnline = sensor.status === 'online' || sensor.status === 'active';

              return (
                <Marker
                  key={sensor.id}
                  position={coords}
                  icon={getSensorIcon(sensor.status)}
                >
                  <Popup>
                    <div className="p-2 bg-[#ffffff] rounded-xl shadow border border-[#e2e8ea]">
                      <h4 className="font-bold text-sm text-[#1f2a1c] fv-wrap mb-1">
                        {sensor.sensorCode || sensor.sensorName || 'Sensor'}
                      </h4>
                      <p className="text-xs text-[#5e6a57] fv-wrap mb-1">
                        {sensor.sensorType || 'Sensor'} •
                        <span className={`font-medium ${isOnline ? 'text-[#347b4c]' : 'text-[#e5533b]'}`}>
                          {isOnline ? 'Online' : 'Offline'}
                        </span>
                      </p>
                      <p className="text-[10px] text-[#917953]">
                        {field.name || field.fieldName || 'Field'}
                      </p>
                    </div>
                  </Popup>
                </Marker>
              );
            })}

          {/* Moisture zone circles */}
          {mapLayers.moistureZones && filteredFields.map((field) => {
            const coords: [number, number] | null =
              field.latitude != null && field.longitude != null
                ? [field.latitude, field.longitude]
                : null;
            if (!coords) return null;
            const moisture = getFieldMoisture(field, latestReading);
            if (moisture === null) return null;
            const status = getFieldStatus(moisture);
            const color = getStatusColor(status);
            const radius = moisture < TARGET_LOW ? 80 : moisture > TARGET_HIGH ? 100 : 60;

            return (
              <CircleMarker
                key={`moisture-${field.id}`}
                center={coords}
                radius={radius}
                color={color}
                fillColor={color}
                fillOpacity={0.15}
                weight={2}
              />
            );
          })}
        </MapContainer>

        {/* Overlay: Missing MapTiler key */}
        {!hasMapKey && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center bg-[#fbf8f1]/95 backdrop-blur-sm">
            <div className="w-14 h-14 rounded-full bg-[#e2daca]/50 flex items-center justify-center text-[#917953] mb-4">
              <MapPin className="w-7 h-7" />
            </div>
            <p className="text-sm font-medium text-[#1f2a1c] fv-wrap mb-1">
              Map tiles unavailable
            </p>
            <p className="text-xs text-[#5e6a57] fv-wrap mb-4 max-w-xs">
              Add a valid MapTiler API key to <code className="text-[#917953] font-mono">VITE_MAPTILER_KEY</code> in your <code className="text-[#917953] font-mono">.env</code> file.
            </p>
            <button
              onClick={onResetView}
              className="px-4 py-2 rounded-xl text-xs font-bold text-[#347b4c] border border-[#347b4c]/30 hover:bg-[#347b4c]/10 transition-colors cursor-pointer"
            >
              Get MapTiler Key
            </button>
          </div>
        )}

        {/* Overlay: No field coordinates */}
        {hasMapKey && fieldsWithCoords.length === 0 && filteredFields.length > 0 && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center bg-[#f6f1e7]/95 backdrop-blur-sm">
            <div className="w-14 h-14 rounded-full bg-[#e2daca]/50 flex items-center justify-center text-[#917953] mb-4">
              <Compass className="w-7 h-7" />
            </div>
            <p className="text-sm font-medium text-[#1f2a1c] fv-wrap mb-1">
              No field coordinates
            </p>
            <p className="text-xs text-[#5e6a57] fv-wrap mb-4 max-w-xs">
              Register farm/field location (latitude & longitude) to see markers on the map.
            </p>
          </div>
        )}

        {/* Overlay: No fields */}
        {filteredFields.length === 0 && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center bg-[#f6f1e7]/95 backdrop-blur-sm">
            <div className="w-14 h-14 rounded-full bg-[#e2daca]/50 flex items-center justify-center text-[#917953] mb-4">
              <Compass className="w-7 h-7" />
            </div>
            <p className="text-sm font-medium text-[#1f2a1c] fv-wrap mb-1">No fields to map</p>
            <p className="text-xs text-[#5e6a57] fv-wrap mb-4">Register fields for this farm to see the map.</p>
          </div>
        )}

        {/* Controls overlay (top-left) */}
        <div className="absolute top-4 left-4 z-40 flex flex-col gap-1.5">
          <div className="flex flex-col gap-1">
            <button
              onClick={() => setMapTiles('street')}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors shadow-sm ${
                mapTiles === 'street'
                  ? 'bg-[#347b4c] text-white'
                  : 'bg-white text-[#1f2a1c] border border-[#d9ddd4]'
              }`}
              aria-label="Street view"
            >
              <Satellite className="w-4 h-4" />
            </button>
            <button
              onClick={() => setMapTiles('satellite')}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors shadow-sm ${
                mapTiles === 'satellite'
                  ? 'bg-[#347b4c] text-white'
                  : 'bg-white text-[#1f2a1c] border border-[#d9ddd4]'
              }`}
              aria-label="Satellite view"
            >
              <CloudRain className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Controls overlay (top-right) */}
        <div className="absolute top-4 right-4 z-40 flex flex-col gap-1.5">
          <button
            onClick={locateUser}
            className="w-10 h-10 rounded-xl flex items-center justify-center bg-white text-[#1f2a1c] shadow-sm border border-[#d9ddd4] transition-colors hover:bg-[#f7f6f0]"
            aria-label="My Location"
          >
              <MapPin className="w-4 h-4" />
            </button>
            <button
              onClick={fitAllFarms}
              className="w-10 h-10 rounded-xl flex items-center justify-center bg-white text-[#1f2a1c] shadow-sm border border-[#d9ddd4] transition-colors hover:bg-[#f7f6f0]"
              aria-label="Fit All Farms"
            >
            <Compass className="w-4 h-4" />
          </button>
          <button
            onClick={toggleFullscreen}
            className={`w-10 h-10 rounded-xl flex items-center justify-center bg-white text-[#1f2a1c] shadow-sm border border-[#d9ddd4] transition-colors hover:bg-[#f7f6f0]`}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>

        {/* Zoom controls (top-right, below map controls) */}
        <div className="absolute top-24 right-4 z-40 flex flex-col gap-1.5">
          <button
            onClick={() => mapRef.current?.zoomIn()}
            className="w-9 h-9 rounded-xl flex items-center justify-center bg-white text-[#1f2a1c] shadow-sm border border-[#d9ddd4] hover:bg-[#f7f6f0]"
            aria-label="Zoom In"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => mapRef.current?.zoomOut()}
            className="w-9 h-9 rounded-xl flex items-center justify-center bg-white text-[#1f2a1c] shadow-sm border border-[#d9ddd4] hover:bg-[#f7f6f0]"
            aria-label="Zoom Out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
        </div>

        {/* Legend (bottom-right) */}
        {filteredFields.length > 0 && (
          <div className="absolute bottom-4 right-4 z-40">
            <div className="bg-white/95 backdrop-blur p-3 rounded-xl shadow-lg border border-[#d9ddd4] min-w-[150px]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-[#202a23] uppercase tracking-wider">
                  Field Status
                </span>
                <button
                  onClick={() => {}}
                  className="p-1 rounded hover:bg-[#e4ebe1] text-[#917953]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              <div className="space-y-1.5">
                {[
                  { status: 'optimal', label: 'Optimal', color: '#347b4c' },
                  { status: 'dry', label: 'Needs Water', color: '#F4B740' },
                  { status: 'wet', label: 'Saturated', color: '#3AA86B' },
                  { status: 'unknown', label: 'No Data', color: '#917953' },
                ].map((item) => {
                  const count = filteredFields.filter((f) => {
                    const m = getFieldMoisture(f, latestReading);
                    return getFieldStatus(m) === item.status;
                  }).length;
                  return (
                    <div key={item.status} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <div
                          className="w-3 h-3 rounded-full border-2"
                          style={{
                            borderColor: item.color,
                            backgroundColor:
                              item.status === 'unknown' ? 'transparent' : item.color + '20',
                          }}
                        />
                        <span className="text-[#202a23]">{item.label}</span>
                      </div>
                      <span className="font-bold text-[#917953]">{count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Attribution (bottom-left) */}
        <div className="absolute bottom-4 left-4 z-40">
          <div className="bg-white/90 backdrop-blur px-2 py-1 rounded text-[10px] text-[#5e6a57] leading-tight border border-[#d9ddd4]/50 max-w-xs">
            <span className="block">© MapTiler</span>
            <span className="block">© OpenStreetMap contributors</span>
          </div>
        </div>
      </div>
    </div>
  );
};
