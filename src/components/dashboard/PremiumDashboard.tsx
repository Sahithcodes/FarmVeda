import React, { useState, useMemo } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { Farm, Field, Sensor, SensorReading, IrrigationSchedule, DailyActivity, Recommendation } from '../../types';
import {
  LayoutDashboard,
  Calendar,
  MessageSquare,
  Wrench,
  Radio,
  HelpCircle,
  LogOut,
  User,
  ChevronRight,
  Search,
  Bell,
  Settings,
  Sun,
  CloudRain,
  Wind,
  Droplets,
  Sprout,
  TrendingUp,
  Target,
  CheckCircle2,
  AlertTriangle,
  Clock,
  MapPin,
  Plus,
  ChevronDown,
  Map,
  Maximize,
  Minimize,
  Filter,
  Layers,
  Compass,
  Activity,
  ShieldCheck,
  BarChart3,
} from 'lucide-react';
import { TaskProgressStrip } from './TaskProgressStrip';
import { FarmStatsGrid } from './FarmStatsGrid';
import { WeatherCard } from './WeatherCard';
import { SoilHealthCard } from './SoilHealthCard';
import { FarmPerformanceCard } from './FarmPerformanceCard';
import { TodayActivities } from './TodayActivities';
import { FarmMap } from './FarmMap';

interface PremiumDashboardProps {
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
  backendMode?: boolean;
}

export const PremiumDashboard: React.FC<PremiumDashboardProps> = ({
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
  backendMode = false,
}) => {
  const { t, language } = useLanguage();
  const { currentUser } = useAuth();
  const [selectedMapFieldId, setSelectedMapFieldId] = useState<string | null>(selectedFieldId);
  const [mapView, setMapView] = useState<'farm' | 'field' | 'detail'>('farm');
  const [fieldFilter, setFieldFilter] = useState<string>('all');
  const [mapLayers, setMapLayers] = useState({
    cropRows: false,
    moistureZones: false,
    sensors: true,
    irrigation: false,
    boundaries: true,
  });

  const activeFarm = useMemo(() => farms.find((f) => f.id === selectedFarmId) || farms[0], [farms, selectedFarmId]);
  const activeFields = useMemo(() => fields.filter((f) => f.farmId === activeFarm?.id), [fields, activeFarm]);
  const activeField = useMemo(() => activeFields.find((f) => f.id === selectedFieldId) || activeFields[0], [activeFields, selectedFieldId]);
  const activeSensor = useMemo(() => sensors.find((s) => s.fieldId === activeField?.id), [sensors, activeField]);

  const pendingTasks = activities.filter((a) => a.status === 'upcoming').length;
  const completedTasks = activities.filter((a) => a.status === 'completed').length;

  const handleFieldSelect = (fieldId: string) => {
    onSelectField(fieldId);
    setSelectedMapFieldId(fieldId);
    setMapView('field');
  };

  const handleMapFieldClick = (fieldId: string) => {
    if (mapView === 'farm') {
      setMapView('field');
    } else if (mapView === 'field' && selectedMapFieldId === fieldId) {
      setMapView('detail');
    }
    setSelectedMapFieldId(fieldId);
  };

  return (
    <div className="dashboard-workspace flex h-full w-full flex-col gap-4 lg:gap-6 p-4 lg:p-6 min-h-0">
      {/* Dashboard Grid - Responsive two-column layout */}
      <div className="dashboard-grid flex-1 min-h-0">
        {/* Left Workspace - Information panels (55-58% on desktop, full width on mobile) */}
        <aside className="dashboard-left flex flex-col gap-4 lg:gap-6 min-w-0 min-h-0 overflow-y-auto">
          {/* Task Progress Strip */}
          <TaskProgressStrip
            completed={completedTasks}
            pending={pendingTasks}
            onAddTask={() => onNavigateTab('schedule')}
          />

          {/* Farm Statistics Grid - 2x2 bento grid */}
          <FarmStatsGrid
            farms={farms}
            fields={activeFields}
            sensors={sensors}
            activeFarm={activeFarm}
            activeField={activeField}
          />

          {/* Weather & Soil Health - side by side on desktop */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
            <WeatherCard
              latestReading={latestReading}
              activeFarm={activeFarm}
              activeField={activeField}
              backendMode={backendMode}
            />
            <SoilHealthCard
              latestReading={latestReading}
              activeField={activeField}
              backendMode={backendMode}
            />
          </div>

          {/* Farm Performance Card */}
          <FarmPerformanceCard
            farms={farms}
            fields={activeFields}
            sensors={sensors}
            latestReading={latestReading}
            irrigationSchedule={irrigationSchedule}
            activities={activities}
            backendMode={backendMode}
          />

          {/* Today's Activities */}
          <TodayActivities
            activities={activities}
            activeField={activeField}
            onUpdateActivity={onUpdateActivity}
            onNavigateTab={onNavigateTab}
          />
        </aside>

        {/* Right Workspace - Farm Map (42-45% on desktop, full width on mobile) */}
        <aside className="dashboard-right flex flex-col min-w-0 min-h-0">
          <FarmMap
            farms={farms}
            fields={activeFields}
            sensors={sensors}
            latestReading={latestReading}
            selectedFarmId={selectedFarmId}
            selectedFieldId={selectedFieldId}
            selectedMapFieldId={selectedMapFieldId}
            mapView={mapView}
            mapLayers={mapLayers}
            fieldFilter={fieldFilter}
            activeFarm={activeFarm}
            onFieldSelect={handleFieldSelect}
            onMapFieldClick={handleMapFieldClick}
            onViewChange={setMapView}
            onLayerToggle={(layer: string, enabled: boolean) => setMapLayers(prev => ({ ...prev, [layer]: enabled }))}
            onFilterChange={setFieldFilter}
            onFullscreen={() => {}}
            onResetView={() => { setMapView('farm'); setSelectedMapFieldId(null); }}
            backendMode={backendMode}
          />
        </aside>
      </div>
    </div>
  );
};
