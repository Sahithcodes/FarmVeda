import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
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
} from 'lucide-react';
import type { Farm, Field, Sensor, SensorReading as BaseSensorReading } from '../../types';

// Extended types for map visualization
interface MapField extends Field {
  latitude?: number;
  longitude?: number;
  boundary?: Array<{ lat: number; lng: number }>;
  center?: { x: number; y: number };
  isReal?: boolean;
  schematic?: boolean;
}

interface MapSensor extends Sensor {
  latitude?: number;
  longitude?: number;
  x?: number;
  y?: number;
  isReal?: boolean;
}

interface MapSensorReading {
  moisturePercent?: number;
  soilMoisture?: number;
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
  onFieldSelect: (fieldId: string) => void;
  onMapFieldClick: (fieldId: string) => void;
  onViewChange: (view: 'farm' | 'field' | 'detail') => void;
  onLayerToggle: (layer: string, enabled: boolean) => void;
  onFilterChange: (filter: string) => void;
  onFullscreen: () => void;
  onResetView: () => void;
  backendMode: boolean;
}

interface FarmMapViewProps extends FarmMapProps {
  fields: Field[];
  sensors: Sensor[];
  latestReading?: BaseSensorReading;
  activeFarm: Farm | undefined;
}

const FarmMapView: React.FC<FarmMapViewProps> = ({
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
  activeFarm,
  onFieldSelect,
  onMapFieldClick,
  onViewChange,
  onLayerToggle,
  onFilterChange,
  onFullscreen,
  onResetView,
  backendMode,
}) => {
  const { t, language } = useLanguage();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [hoveredFieldId, setHoveredFieldId] = useState<string | null>(null);
  const [showLegend, setShowLegend] = useState(true);
  const [showMoistureSummary, setShowMoistureSummary] = useState(true);

  const filteredFields = useMemo(() => {
    let result = fields;
    if (fieldFilter !== 'all') {
      result = result.filter((f) => f.cropType === fieldFilter);
    }
    return result;
  }, [fields, fieldFilter]);

  const cropTypes = useMemo(() => {
    return [...new Set(fields.map((f) => f.cropType))].filter(Boolean);
  }, [fields]);

  // Generate field geometries (schematic if no real coordinates)
  const fieldGeometries = useMemo(() => {
    return filteredFields.map((field, index) => {
      const fieldMap = field as MapField;
      const hasRealCoords = fieldMap.latitude != null && fieldMap.longitude != null;

      if (hasRealCoords) {
        return {
          ...fieldMap,
          geometry: {
            type: 'Point',
            coordinates: [fieldMap.longitude!, fieldMap.latitude!],
          },
          isReal: true,
        };
      }

      // Generate schematic hexagonal field layouts - better distribution
      const cols = 3;
      const row = Math.floor(index / cols);
      const col = index % cols;
      const baseX = 80 + col * 200;
      const baseY = 80 + row * 160;

      // Create a hexagonal field shape
      const centerX = baseX + 70;
      const centerY = baseY + 55;
      const radius = 50;

      const points: number[][] = [];
      for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI / 3) - Math.PI / 6;
        points.push([
          centerX + radius * Math.cos(angle),
          centerY + radius * Math.sin(angle),
        ]);
      }

      const closedPoints = [...points, points[0]];

      return {
        ...fieldMap,
        geometry: {
          type: 'Polygon',
          coordinates: [closedPoints],
        },
        center: { x: centerX, y: centerY },
        isReal: false,
        schematic: true,
      };
    });
  }, [filteredFields]);

  const sensorMarkers = useMemo(() => {
    return sensors
      .filter((s) => filteredFields.some((f) => f.id === s.fieldId))
      .map((sensor) => {
        const field = filteredFields.find((f) => f.id === sensor.fieldId) as MapField | undefined;
        if (!field) return null;

        const sensorMap = sensor as MapSensor;
        if (sensorMap.latitude != null && sensorMap.longitude != null) {
          return { ...sensorMap, x: sensorMap.longitude!, y: sensorMap.latitude!, isReal: true };
        }

        if (field?.center) {
          return {
            ...sensor,
            x: field.center.x + (Math.random() - 0.5) * 30,
            y: field.center.y + (Math.random() - 0.5) * 30,
            isReal: false,
          };
        }

        return null;
      }).filter(Boolean);
  }, [sensors, filteredFields]);

  // Transform functions for pan/zoom
  const getTransform = () => {
    return `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = mapContainerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
    const newZoom = Math.max(0.3, Math.min(3, zoom * zoomFactor));

    // Zoom towards mouse position
    const newPanX = mouseX - (mouseX - pan.x) * (newZoom / zoom);
    const newPanY = mouseY - (mouseY - pan.y) * (newZoom / zoom);

    setZoom(newZoom);
    setPan({ x: newPanX, y: newPanY });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: MouseEvent) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  useEffect(() => {
    window.addEventListener('mousemove', handleMouseMove as EventListener);
    window.addEventListener('mouseup', handleMouseUp as EventListener);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove as EventListener);
      window.removeEventListener('mouseup', handleMouseUp as EventListener);
    };
  }, [isDragging, dragStart]);

  const getFieldColor = (field: Field) => {
    const cropColors: Record<string, string> = {
      Rice: '#64D995',
      Wheat: '#F4B740',
      Cotton: '#E5533B',
      Maize: '#F4B740',
      Sugarcane: '#347b4c',
      Tomato: '#E5533B',
      Groundnut: '#F4B740',
      default: '#347b4c',
    };
    return cropColors[field.cropType || ''] || cropColors.default;
  }

  const getFieldMoisture = (fieldId: string) => {
    const sensor = sensors.find((s) => s.fieldId === fieldId);
    if (!sensor) return null;
    // In real app, fetch latest reading for this sensor
    return latestReading?.moisturePercent ?? null;
  };

  const getFieldStatus = (field: Field) => {
    const moisture = getFieldMoisture(field.id);
    if (moisture === null) return 'unknown';
    if (moisture < 40) return 'dry';
    if (moisture > 80) return 'wet';
    return 'optimal';
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'dry': return '#F4B740';
      case 'wet': return '#3AA86B';
      case 'optimal': return '#347b4c';
      default: return '#917953';
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'dry': return 'Needs Water';
      case 'wet': return 'Saturated';
      case 'optimal': return 'Optimal';
      default: return 'Unknown';
    }
  };

  const fieldsNeedingAttention = filteredFields.filter(f => {
    const status = getFieldStatus(f);
    return status === 'dry' || status === 'wet';
  }).length;

  if (fields.length === 0) {
    return (
      <div className="dashboard-card flex-1 flex items-center justify-center">
        <div className="empty-state text-center">
          <div className="empty-state-icon bg-[#f4b740]/15 text-[#F4B740] mx-auto">
            <MapPin className="w-8 h-8" />
          </div>
          <h3 className="empty-state-title">No Fields Mapped</h3>
          <p className="empty-state-message max-w-xs">
            Add fields to your farm to visualize them on the map. Fields will appear here with their crop types, soil moisture status, and sensor locations.
          </p>
          <button className="empty-state-action mx-auto">
            <Plus className="w-3.5 h-3.5" />
            <span>Add First Field</span>
          </button>
        </div>
      </div>
    );
  }

  // Determine which field is selected for detail panel
  const selectedFieldData = filteredFields.find(f => f.id === selectedMapFieldId);
  const selectedFieldMoisture = selectedFieldData ? getFieldMoisture(selectedFieldData.id) : null;
  const selectedFieldStatus = selectedFieldData ? getFieldStatus(selectedFieldData) : null;

  return (
    <div className="dashboard-card flex-1 flex flex-col overflow-hidden">
      {/* Map Header - Clean Toolbar */}
      <div className="farm-map-header">
        <div className="farm-map-header-primary">
          <h2 className="farm-map-header-title">Farm Map</h2>
          {activeFarm && (
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#e4ebe1] text-[#347b4c]">
              {filteredFields.length} {filteredFields.length === 1 ? 'Field' : 'Fields'}
            </span>
          )}
          {cropTypes.length > 1 && (
            <div className="relative ml-2">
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
        </div>

        <div className="farm-map-header-secondary">
          <div className="farm-map-toolbar">
            {/* Layer Toggles */}
            <div className="farm-map-toolbar-group" role="group" aria-label="Map layers">
              {[
                { key: 'sensors', label: 'Sensors', icon: Wifi, activeIcon: WifiOff },
                { key: 'moistureZones', label: 'Moisture', icon: DropletsIcon },
                { key: 'cropRows', label: 'Crop Rows', icon: Sun },
                { key: 'boundaries', label: 'Boundaries', icon: MapPin },
              ].map((layer) => (
                <button
                  key={layer.key}
                  onClick={() => onLayerToggle(layer.key, !mapLayers[layer.key])}
                  className={`farm-map-toolbar-btn ${mapLayers[layer.key] ? 'active' : ''}`}
                  title={layer.label}
                  aria-pressed={mapLayers[layer.key]}
                >
                  <layer.icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{layer.label}</span>
                </button>
              ))}
            </div>

            {/* View Controls */}
            <div className="farm-map-toolbar-group" role="group" aria-label="Map view">
              {[
                { key: 'farm', label: 'Farm', icon: Target },
                { key: 'field', label: 'Field', icon: MapPin },
                { key: 'detail', label: 'Detail', icon: Info },
              ].map((view) => (
                <button
                  key={view.key}
                  onClick={() => onViewChange(view.key as 'farm' | 'field' | 'detail')}
                  className={`farm-map-toolbar-btn ${mapView === view.key ? 'active' : ''}`}
                  aria-pressed={mapView === view.key}
                >
                  <view.icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{view.label}</span>
                </button>
              ))}
            </div>

            {/* Zoom Controls */}
            <div className="farm-map-toolbar-group" role="group" aria-label="Zoom controls">
              <button onClick={() => setZoom(Math.max(0.3, zoom - 0.2))} className="farm-map-toolbar-btn p-2" aria-label="Zoom Out">
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-mono text-[#917953]">{Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom(Math.min(3, zoom + 0.2))} className="farm-map-toolbar-btn p-2" aria-label="Zoom In">
                <ZoomIn className="w-4 h-4" />
              </button>
              <button onClick={onResetView} className="farm-map-toolbar-btn p-2" aria-label="Reset View" title="Reset View">
                <RotateCcw className="w-4 h-4" />
              </button>
              <button onClick={onFullscreen} className="farm-map-toolbar-btn p-2" aria-label="Fullscreen" title="Fullscreen">
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Map Canvas */}
      <div
        ref={mapContainerRef}
        className="farm-map-canvas relative"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
      >
        {/* Base Grid Pattern */}
        <div className="absolute inset-0 opacity-5" style={{
          backgroundImage: `
            linear-gradient(45deg, #e4ebe1 25%, transparent 25%),
            linear-gradient(-45deg, #e4ebe1 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #e4ebe1 75%),
            linear-gradient(-45deg, transparent 75%, #e4ebe1 75%)
          `,
          backgroundSize: '40px 40px',
          backgroundPosition: '0 0, 0 20px, 20px -20px, -20px 0px',
        }} />

        {/* SVG Layer for Fields, Sensors, Overlays */}
        <svg className="absolute inset-0" style={{ transform: getTransform(), transformOrigin: '0 0', overflow: 'visible' }}>
          {/* Moisture Zones Overlay (background) */}
          {mapLayers.moistureZones && fieldGeometries.map((fieldGeo) => {
            const moisture = getFieldMoisture(fieldGeo.id);
            if (moisture === null) return null;

            const getMoistureColor = (m: number) => {
              if (m < 30) return '#E5533B';
              if (m < 45) return '#F4B740';
              if (m < 65) return '#347b4c';
              if (m < 80) return '#3AA86B';
              return '#3AA86B';
            };

            const color = getMoistureColor(moisture);

            if (fieldGeo.schematic && fieldGeo.geometry?.coordinates) {
              const coords = fieldGeo.geometry.coordinates[0] as unknown as number[][];
              const points = coords.map(([x, y]) => `${x},${y}`).join(' ');

              return (
                <polygon
                  key={`moisture-${fieldGeo.id}`}
                  points={points}
                  fill={color}
                  fillOpacity={0.12}
                  stroke="transparent"
                  pointerEvents="none"
                />
              );
            }
            return null;
          })}

          {/* Crop Row Patterns */}
          {mapLayers.cropRows && fieldGeometries.map((fieldGeo) => {
            if (!fieldGeo.schematic || !fieldGeo.geometry?.coordinates) return null;

            const centerX = fieldGeo.center?.x || 0;
            const centerY = fieldGeo.center?.y || 0;
            const radius = 45;
            const rows = 7;

            const lines = [];
            for (let i = 0; i < rows; i++) {
              const offset = (i - rows / 2) * 13;
              const y = centerY + offset;
              const x1 = centerX - radius;
              const x2 = centerX + radius;
              lines.push([x1, y, x2, y]);
            }

            return (
              <g key={`crop-${fieldGeo.id}`} pointerEvents="none" opacity="0.25">
                {lines.map(([x1, y, x2], idx) => (
                  <line
                    key={idx}
                    x1={x1}
                    y1={y}
                    x2={x2}
                    y2={y}
                    stroke="#347b4c"
                    strokeWidth="0.5"
                    strokeDasharray="4,10"
                    opacity="0.5"
                  />
                ))}
              </g>
            );
          })}

          {/* Field Geometries */}
          {mapLayers.boundaries && fieldGeometries.map((fieldGeo) => {
            const color = getFieldColor(fieldGeo);
            const status = getFieldStatus(fieldGeo);
            const isSelected = selectedMapFieldId === fieldGeo.id;
            const isHovered = hoveredFieldId === fieldGeo.id;

            const getStatusStyle = () => {
              switch (status) {
                case 'dry': return { stroke: '#F4B740', strokeWidth: 2.5, fill: '#F4B74015', dash: '8,4' };
                case 'wet': return { stroke: '#3AA86B', strokeWidth: 2.5, fill: '#3AA86B15', dash: '8,4' };
                case 'optimal': return { stroke: '#347b4c', strokeWidth: 2, fill: '#347b4c10', dash: '0' };
                default: return { stroke: '#917953', strokeWidth: 1.5, fill: '#91795310', dash: '4,4' };
              }
            };

            const style = getStatusStyle();
            const isActive = isSelected || isHovered;

            if (fieldGeo.schematic && fieldGeo.geometry?.coordinates) {
              const coords = fieldGeo.geometry.coordinates[0] as unknown as number[][];
              const points = coords.map(([x, y]) => `${x},${y}`).join(' ');

              return (
                <g
                  key={fieldGeo.id}
                  onMouseEnter={() => setHoveredFieldId(fieldGeo.id)}
                  onMouseLeave={() => setHoveredFieldId(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMapFieldClick(fieldGeo.id);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <polygon
                    points={points}
                    fill={style.fill}
                    stroke={isSelected ? '#347b4c' : style.stroke}
                    strokeWidth={isSelected ? 3 : style.strokeWidth}
                    strokeDasharray={style.dash}
                    className="map-field-polygon"
                    filter={isHovered ? 'drop-shadow(0 0 8px rgba(52,123,76,0.4))' : 'none'}
                  />
                  {isSelected && (
                    <circle
                      cx={fieldGeo.center?.x || 0}
                      cy={fieldGeo.center?.y || 0}
                      r="8"
                      fill="#347b4c"
                      stroke="#f7f6f0"
                      strokeWidth="2"
                    />
                  )}
                  {/* Field Label */}
                  <text
                    x={fieldGeo.center?.x || 0}
                    y={fieldGeo.center?.y || 0}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize="10"
                    fontWeight="bold"
                    fill="#183d2b"
                    pointerEvents="none"
                  >
                    {fieldGeo.name || fieldGeo.fieldName}
                  </text>
                  {/* Status Indicator Dot */}
                  <circle
                    cx={fieldGeo.center?.x || 0}
                    cy={(fieldGeo.center?.y || 0) - 45}
                    r="5"
                    fill={getStatusColor(status)}
                    stroke="#f7f6f0"
                    strokeWidth="1.5"
                    pointerEvents="none"
                  />
                </g>
              );
            }
            return null;
          })}

          {/* Sensor Markers */}
          {mapLayers.sensors && sensorMarkers.map((sensor) => {
            if (!sensor) return null;
            const isOnline = sensor.status === 'online' || sensor.status === 'active';
            return (
              <g key={sensor.id} className="map-sensor-marker">
                <circle
                  cx={sensor.x}
                  cy={sensor.y}
                  r={sensor.isReal ? 6 : 5}
                  fill={isOnline ? '#347b4c' : '#E5533B'}
                  stroke="#f7f6f0"
                  strokeWidth={2}
                />
                {mapLayers.sensors && (
                  <text
                    x={sensor.x + 12}
                    y={sensor.y - 12}
                    fontSize="8"
                    fontWeight="600"
                    fill="#183d2b"
                    pointerEvents="none"
                  >
                    {sensor.sensorCode}
                  </text>
                )}
              </g>
            );
          })}

          {/* Compass */}
          <g transform="translate(30, 30)" pointerEvents="none" opacity="0.7">
            <circle cx="18" cy="18" r="16" fill="#f7f6f0" stroke="#d9ddd4" strokeWidth="1.5" />
            <path d="M18 4 L18 10 M18 26 L18 32" stroke="#917953" strokeWidth="1.5" />
            <path d="M4 18 L10 18 M26 18 L32 18" stroke="#917953" strokeWidth="1.5" />
            <path d="M18 4 L18 8" stroke="#347b4c" strokeWidth="2" markerEnd="url(#arrowhead)" />
            <defs>
              <marker id="arrowhead" markerWidth="8" markerHeight="8" refX="4" refY="2" orient="auto">
                <path d="M0,0 L0,4 L4,2 Z" fill="#347b4c" />
              </marker>
            </defs>
            <text x="18" y="2" textAnchor="middle" fontSize="7" fontWeight="bold" fill="#347b4c">N</text>
          </g>
        </svg>

        {/* Frosted Glass Overlays */}
        {/* Legend Overlay */}
        {showLegend && filteredFields.length > 0 && (
          <div className="farm-map-overlay farm-map-legend">
            <div className="overlay-card p-3 min-w-[160px]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-[#202a23] uppercase tracking-wider">Field Status</span>
                <button onClick={() => setShowLegend(false)} className="p-1 rounded hover:bg-[#e4ebe1] text-[#917953]">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-2">
                {[
                  { status: 'optimal', label: 'Optimal', color: '#347b4c' },
                  { status: 'dry', label: 'Needs Water', color: '#F4B740' },
                  { status: 'wet', label: 'Saturated', color: '#3AA86B' },
                  { status: 'unknown', label: 'No Data', color: '#917953' },
                ].map((item) => (
                  <div key={item.status} className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full border-2" style={{ borderColor: item.color, backgroundColor: item.status === 'unknown' ? 'transparent' : item.color + '20' }} />
                    <span className="text-xs text-[#917953]">{item.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Moisture Summary Overlay */}
        {showMoistureSummary && filteredFields.length > 0 && (
          <div className="farm-map-overlay farm-map-moisture-summary">
            <div className="overlay-card p-3 min-w-[180px]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-[#202a23] uppercase tracking-wider">Moisture Summary</span>
                <button onClick={() => setShowMoistureSummary(false)} className="p-1 rounded hover:bg-[#e4ebe1] text-[#917953]">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#917953]">Fields Need Attention</span>
                  <span className="font-bold text-[#F4B740]">{fieldsNeedingAttention} / {filteredFields.length}</span>
                </div>
                <div className="h-1.5 bg-[#e4ebe1] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#F4B740] to-[#347b4c] rounded-full"
                    style={{ width: `${filteredFields.length > 0 ? (fieldsNeedingAttention / filteredFields.length) * 100 : 0}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-1 text-[10px] text-[#917953]">
                  <div className="text-center">
                    <div className="font-bold text-[#347b4c]">{filteredFields.filter(f => getFieldStatus(f) === 'optimal').length}</div>
                    <div>Optimal</div>
                  </div>
                  <div className="text-center">
                    <div className="font-bold text-[#F4B740]">{filteredFields.filter(f => getFieldStatus(f) === 'dry').length}</div>
                    <div>Dry</div>
                  </div>
                  <div className="text-center">
                    <div className="font-bold text-[#3AA86B]">{filteredFields.filter(f => getFieldStatus(f) === 'wet').length}</div>
                    <div>Wet</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Selected Field Detail Overlay */}
        {selectedFieldData && (
          <div className="farm-map-overlay farm-map-selected-field">
            <div className="overlay-card p-4">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h4 className="font-bold text-sm text-[#202a23]">{selectedFieldData.name || selectedFieldData.fieldName}</h4>
                  <p className="text-[10px] text-[#917953] uppercase tracking-wider">{selectedFieldData.cropType}</p>
                </div>
                <button onClick={() => onMapFieldClick(selectedFieldData.id)} className="p-1 rounded hover:bg-[#e4ebe1] text-[#917953]" aria-label="Deselect field">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              
              <div className="space-y-3">
                {selectedFieldMoisture !== null && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-[#917953] uppercase tracking-wider">Soil Moisture</span>
                      <span className={`text-sm font-bold ${selectedFieldMoisture < 40 ? 'text-[#F4B740]' : selectedFieldMoisture > 80 ? 'text-[#3AA86B]' : 'text-[#347b4c]'}`}>
                        {selectedFieldMoisture}%
                      </span>
                    </div>
                    <div className="h-2 bg-[#e4ebe1] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${selectedFieldMoisture < 40 ? 'bg-[#F4B740]' : selectedFieldMoisture > 80 ? 'bg-[#3AA86B]' : 'bg-[#347b4c]'}`}
                        style={{ width: `${Math.min(100, Math.max(0, selectedFieldMoisture))}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-[#917953] mt-1">{getStatusLabel(selectedFieldStatus || 'unknown')}</p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#d9ddd4]">
                  <div className="text-center">
                    <p className="text-2xl font-black text-[#202a23]">{selectedFieldData.areaAcres || selectedFieldData.fieldArea || 0}</p>
                    <p className="text-[10px] text-[#917953]">Area (ac)</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-black text-[#202a23]">{selectedFieldData.soilType || '—'}</p>
                    <p className="text-[10px] text-[#917953]">Soil Type</p>
                  </div>
                </div>

                {selectedFieldData.plantingDate && (
                  <div className="flex items-center gap-2 text-xs text-[#917953]">
                    <span>Planted:</span>
                    <span className="font-medium text-[#202a23]">{new Date(selectedFieldData.plantingDate).toLocaleDateString()}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const FarmMap = FarmMapView;
