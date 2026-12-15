import React, { useState, useEffect, useCallback, useRef } from 'react';

import { useLanguage } from './i18n/LanguageContext';

import { dbService } from './db/dbService';

import { sensorSimulator } from './services/sensorSimulator';

import {

  Farm,

  Field,

  Sensor,

  SensorReading,

  IrrigationSchedule,

  DailyActivity,

  Recommendation,

  AssistantConversation,

  UserPreferences,

} from './types';



// Common Components

import { Header } from './components/common/Header';

import { InstallPrompt } from './components/common/InstallPrompt';

import { ToastProvider, useToast } from './components/notifications/useToast';



// Navigation

import { Sidebar } from './components/navigation/Sidebar';

import { BottomNav } from './components/navigation/BottomNav';



// Views

import { DashboardView } from './components/dashboard/DashboardView';

import { FarmList } from './components/farms/FarmList';

import { SensorList } from './components/sensors/SensorList';

import { MoistureChart } from './components/analytics/MoistureChart';

import { MoistureBarChart } from './components/analytics/MoistureBarChart';

import { IrrigationPage } from './components/irrigation/IrrigationPage';

import { RainSkipCard } from './components/irrigation/RainSkipCard';

import { ReportsView } from './components/reports/ReportsView';

import { TechnicalView } from './components/technical/TechnicalView';

import { FieldSharing } from './components/sharing/FieldSharing';

import { WeatherOverview } from './components/weather/WeatherOverview';

import { ScheduleTimeline } from './components/schedule/ScheduleTimeline';

import { InsightsList } from './components/insights/InsightsList';

import { ModelComparisonDashboard } from './components/ml/ModelComparisonDashboard';

import { ModelVersioningDashboard } from './components/ml/ModelVersioningDashboard';

import { NotificationsDashboard } from './components/notifications/NotificationsDashboard';

import { SettingsView } from './components/settings/SettingsView';

import { UserProfileView } from './components/profile/UserProfileView';

import { PublicLandingPage } from './components/landing/PublicLandingPage';
import { AuthPage } from './components/auth/AuthPage';

import { useAuth } from './context/AuthContext';



// Assistant & Onboarding

import { SurvamAssistantModal } from './components/assistant/SurvamAssistantModal';

import { FloatingMicButton } from './components/assistant/FloatingMicButton';

import { OnboardingWizard } from './components/onboarding/OnboardingWizard';

import { apiClient } from './services/apiClient';



export const AppContent: React.FC = () => {

  const { t, language } = useLanguage();

  const { currentUser } = useAuth();



  // App Global State

  const [loading, setLoading] = useState(true);

  const [farms, setFarms] = useState<Farm[]>([]);

  const [fields, setFields] = useState<Field[]>([]);

  const [sensors, setSensors] = useState<Sensor[]>([]);

  const [latestReading, setLatestReading] = useState<SensorReading | undefined>();

  const [readingsHistory, setReadingsHistory] = useState<SensorReading[]>([]);

  const [irrigationSchedule, setIrrigationSchedule] = useState<IrrigationSchedule | undefined>();

  const [irrigationRecommendation, setIrrigationRecommendation] = useState<{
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
  } | undefined>();

  const [backendSchedules, setBackendSchedules] = useState<Array<Record<string, any>>>([]);

  const [backendIrrigationHistory, setBackendIrrigationHistory] = useState<Array<Record<string, any>>>([]);

  const [backendIrrigationStatus, setBackendIrrigationStatus] = useState<Record<string, any> | undefined>();

  const [activities, setActivities] = useState<DailyActivity[]>([]);

  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);

  const [assistantHistory, setAssistantHistory] = useState<AssistantConversation[]>([]);

  const [userPrefs, setUserPrefs] = useState<UserPreferences | null>(null);



  // Active selections

  const [selectedFarmId, setSelectedFarmId] = useState<string>('');

  const [selectedFieldId, setSelectedFieldId] = useState<string>('');

  const selectedFarmIdRef = useRef('');
  const selectedFieldIdRef = useRef('');
  const [initialSelection] = useState<{ farmId: string; fieldId: string }>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return { farmId: params.get('farmId') || '', fieldId: params.get('fieldId') || '' };
    } catch {
      return { farmId: '', fieldId: '' };
    }
  });
  const [irrigationRecLoading, setIrrigationRecLoading] = useState(false);
  const [irrigationRecError, setIrrigationRecError] = useState(false);

  const syncSelectionToUrl = (farmId: string, fieldId: string) => {
    try {
      const url = new URL(window.location.href);
      if (farmId) url.searchParams.set('farmId', farmId); else url.searchParams.delete('farmId');
      if (fieldId) url.searchParams.set('fieldId', fieldId); else url.searchParams.delete('fieldId');
      window.history.replaceState({}, '', url);
    } catch { /* URL sync is best-effort */ }
  };

  const applySelection = (farmId: string, fieldId: string) => {
    selectedFarmIdRef.current = farmId;
    selectedFieldIdRef.current = fieldId;
    setSelectedFarmId(farmId);
    setSelectedFieldId(fieldId);
    syncSelectionToUrl(farmId, fieldId);
  };

  const [currentTab, setCurrentTab] = useState<string>('dashboard');

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);



  // Modals

  const [assistantOpen, setAssistantOpen] = useState(false);

  const [onboardingOpen, setOnboardingOpen] = useState(false);

  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  const [apiNotice, setApiNotice] = useState('');



  // Online / Offline state listener

  useEffect(() => {

    const handleOnline = () => setIsOnline(true);

    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);

    window.addEventListener('offline', handleOffline);

    return () => {

      window.removeEventListener('online', handleOnline);

      window.removeEventListener('offline', handleOffline);

    };

  }, []);



  useEffect(() => {

    const handleApiError = (event: Event) => setApiNotice((event as CustomEvent<string>).detail || 'A backend request could not be completed.');

    window.addEventListener('farmveda:api-error', handleApiError);

    return () => window.removeEventListener('farmveda:api-error', handleApiError);

  }, []);



  // Reload all data from local IndexedDB

  const refreshAllData = useCallback(async (requestedFarmId?: string, requestedFieldId?: string) => {

    try {

      await dbService.initializeDatabase();

      const userId = currentUser?.id;



      const [

        loadedFarms,

        loadedFields,

        loadedSensors,

        loadedActivities,

        loadedRecs,

        loadedHistory,

        prefs,

      ] = await Promise.all([

        dbService.getFarms(userId),

        dbService.getFields(undefined, userId),

        dbService.getSensors(undefined, userId),

        dbService.getDailyActivities(undefined, userId),

        dbService.getRecommendations(undefined, userId),

        dbService.getAssistantConversations(userId),

        dbService.getUserPreferences(userId),

      ]);



      let viewFarms=apiClient.configured ? [] : loadedFarms, viewFields=apiClient.configured ? [] : loadedFields, viewSensors=apiClient.configured ? [] : loadedSensors, viewReadings:SensorReading[]=[];

      if (apiClient.configured) {

        try {

          const remoteFarms=await apiClient.request<Array<Record<string,any>>>('/farms');

          const remoteFields=await Promise.all(remoteFarms.map(f=>apiClient.request<Array<Record<string,any>>>(`/farms/${f.id}/fields`)));

          const remoteSensors=await apiClient.request<Array<Record<string,any>>>('/sensors');

          viewFarms=remoteFarms.map(f=>({id:f.id,userId:f.farmer_id,name:f.farm_name,farmName:f.farm_name,ownerName:currentUser?.fullName || '',farmerName:currentUser?.fullName || '',location:f.location,village:f.village,district:f.district,state:f.state,totalArea:f.total_area,areaUnit:f.area_unit,latitude:f.latitude,longitude:f.longitude,createdAt:f.created_at}));

          viewFields=remoteFields.flat().map(f=>({id:f.id,farmId:f.farm_id,name:f.field_name,fieldName:f.field_name,cropType:f.crop_type,soilType:f.soil_type,areaAcres:f.area,fieldArea:f.area,sowingDate:f.planting_date || '',plantingDate:f.planting_date,irrigationType:f.irrigation_type}));

          viewSensors=remoteSensors.map(s=>({id:s.id,sensorCode:s.sensor_code,sensorId:s.sensor_code,sensorName:s.sensor_name,farmId:s.farm_id,fieldId:s.field_id,sensorType:s.sensor_type,type:s.sensor_type,status:s.status==='active'?'online':s.status,batteryLevel:0,installedDate:s.installation_date || '',installationDate:s.installation_date,installationLocation:s.installation_location,lastUpdated:s.last_seen || s.created_at}));

          const histories=await Promise.all(remoteSensors.map(s=>apiClient.request<Array<Record<string,any>>>(`/analytics/sensors/${s.id}/history?limit=500`)));

          viewReadings=histories.flat().map(r=>({id:r.id,sensorId:r.sensor_id,farmId:r.farm_id,fieldId:r.field_id,timestamp:r.recorded_at,moisturePercent:r.soil_moisture,soilMoisture:r.soil_moisture,temperatureC:r.temperature,temperature:r.temperature,humidityPercent:r.humidity,humidity:r.humidity,rainfallMm:r.rainfall,rainfall:r.rainfall,irrigationActive:Boolean(r.irrigation_status),irrigationStatus:r.irrigation_status?'ON':'OFF',source:r.source}));

        } catch { /* Keep API mode empty rather than presenting local demo records as backend data. */ }

      }



      setFarms(viewFarms);

      setFields(viewFields);

      setSensors(viewSensors);

      setActivities(apiClient.configured ? [] : loadedActivities);

      setRecommendations(apiClient.configured ? [] : loadedRecs);

      setAssistantHistory(loadedHistory);

      setUserPrefs(prefs);



      // Check onboarding flag for this user

      const userOnboardingKey = `farmveda_onboarding_done_${userId}`;

      const onboardingDone = localStorage.getItem(userOnboardingKey) || (userId === 'usr-demo-01' ? 'true' : null);

      if (!onboardingDone && (!prefs || !prefs.onboardingCompleted) && viewFarms.length === 0) {

        setOnboardingOpen(true);

      }



      // Set active farm & field (requested > current ref > URL > first)
      const fallbackFarmId = selectedFarmIdRef.current || initialSelection.farmId;

      const activeFarm =

        viewFarms.find((f) => f.id === requestedFarmId) || viewFarms.find((f) => f.id === fallbackFarmId) || viewFarms[0];

      const activeFarmId = activeFarm?.id || '';


      const activeFields = viewFields.filter((f) => f.farmId === activeFarmId);

      const fallbackFieldId = selectedFieldIdRef.current || initialSelection.fieldId;

      const activeField =

        activeFields.find((f) => f.id === requestedFieldId) || activeFields.find((f) => f.id === fallbackFieldId) || activeFields[0];

      const activeFieldId = activeField?.id || '';

      applySelection(activeFarmId, activeFieldId);



      // Load latest reading & history for selected field

      if (activeFieldId || activeFarmId) {

        const latest = await dbService.getLatestReading(activeFieldId, activeFarmId);

        const remoteFieldReadings=viewReadings.filter(r=>r.fieldId===activeFieldId).sort((a,b)=>new Date(b.timestamp).getTime()-new Date(a.timestamp).getTime());

        setLatestReading(apiClient.configured ? remoteFieldReadings[0] : (remoteFieldReadings[0] || latest));



        const history = apiClient.configured ? [] : await dbService.getReadingsHistory(activeFieldId, 30);

        setReadingsHistory(apiClient.configured ? remoteFieldReadings : (remoteFieldReadings.length ? remoteFieldReadings : history));



        // Load active irrigation schedule / backend recommendation for the selected field

        if (activeFieldId) {

          let schedule: IrrigationSchedule | undefined = apiClient.configured ? undefined : await dbService.getIrrigationSchedule(activeFieldId);

          if (apiClient.configured && activeFarmId) {

            setIrrigationRecLoading(true);
            setIrrigationRecError(false);

            try {

              const rec = await apiClient.getIrrigationRecommendation(activeFarmId, activeFieldId);

              schedule = {
                id: rec.field_id,
                farmId: activeFarmId,
                fieldId: activeFieldId,
                mode: 'auto',
                status: 'OFF',
                moistureThreshold: 0,
                durationMinutes: rec.suggested_minutes ?? rec.pump_runtime_minutes ?? 0,
                lastIrrigationTime: rec.last_reading_at || '',
                nextIrrigationTime: '',
                waterUsedLitersToday: 0,
                recommendation_source: rec.recommendation_source || (rec.fallback_method ? 'rule_based' : undefined),
                irrigation_probability: rec.probability,
                irrigation_required_within_6h: rec.recommendation ? rec.recommendation === 'irrigate_now' : null,
                predicted_irrigation_minutes: rec.suggested_minutes,
                warnings: rec.reasons,
                recommendation: rec.recommendation,
                status_code: rec.status,
                water_depth_mm: rec.water_depth_mm,
                water_volume_liters: rec.water_volume_liters,
                pump_runtime_minutes: rec.pump_runtime_minutes,
                current_moisture: rec.current_moisture,
                last_reading_at: rec.last_reading_at,
                last_reading_age_hours: rec.last_reading_age_hours,
                data_source: rec.data_source,
                stale: rec.stale,
                reasons: rec.reasons,
              };

            } catch {

              setIrrigationRecError(true);
              schedule = undefined;

            } finally {

              setIrrigationRecLoading(false);

            }

          }

          setIrrigationSchedule(schedule);

        }

      } else {

        setLatestReading(undefined);

        setReadingsHistory([]);

        setIrrigationSchedule(undefined);

      }

    } catch (e) {

      console.error('Data load error:', e);

    } finally {

      setLoading(false);

    }

  }, [currentUser?.id]);


  // Initial load (once per user; selection changes load explicitly via handlers)
  const initialLoadDoneForRef = useRef<string | null>(null);

  useEffect(() => {

    const key = currentUser?.id || 'anonymous';
    if (initialLoadDoneForRef.current === key) return;
    initialLoadDoneForRef.current = key;
    void refreshAllData(initialSelection.farmId || undefined, initialSelection.fieldId || undefined);

  }, [currentUser?.id, refreshAllData, initialSelection]);

  useEffect(() => {

    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const farmId = params.get('farmId') || undefined;
      const fieldId = params.get('fieldId') || undefined;
      if (farmId || fieldId) void refreshAllData(farmId, fieldId);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);

  }, [refreshAllData]);



  // Periodic subtle sensor simulation pulse (every 40 seconds)

  useEffect(() => {

    const pulseInterval = setInterval(async () => {

      // With the API enabled, use explicit simulated pings so stored history

      // remains attributable; do not mix unpersisted local pulses into API data.

      if (apiClient.configured) return;

      if (selectedFieldId && selectedFarmId) {

        const field = fields.find((f) => f.id === selectedFieldId);

        const sensor = sensors.find(

          (s) => s.id === field?.sensorId || s.fieldId === selectedFieldId

        );

        if (sensor && sensor.status !== 'offline' && sensor.status !== 'inactive') {

          const updated = await sensorSimulator.pulseSensorData(

            selectedFieldId,

            selectedFarmId,

            sensor.id,

            latestReading

          );

          setLatestReading(updated);

        }

      }

    }, 40000);



    return () => clearInterval(pulseInterval);

  }, [selectedFieldId, selectedFarmId, fields, sensors, latestReading]);



  // Handlers for farm & field changes

  const handleSelectFarm = (farmId: string) => {

    const firstFieldId = fields.find((f) => f.farmId === farmId)?.id || '';

    applySelection(farmId, firstFieldId);

    void refreshAllData(farmId, firstFieldId || undefined);

  };



  const handleSelectField = (fieldId: string) => {

    const farmId = selectedFarmIdRef.current;

    applySelection(farmId, fieldId);

    void refreshAllData(farmId || undefined, fieldId);

  };



  // Manual pulse trigger

  const handleSimulatePulse = async () => {

    if (selectedFieldId && selectedFarmId) {

      const field = fields.find((f) => f.id === selectedFieldId);

      const sensor = sensors.find(

        (s) => s.id === field?.sensorId || s.fieldId === selectedFieldId

      );

      const sensorId = sensor ? sensor.id : 'sensor-01';



      if (apiClient.configured && sensor) {

        const simulated = sensorSimulator.generateSimulatedReading(latestReading, sensor.id, selectedFarmId, selectedFieldId);

        await apiClient.request('/ingestion/readings', { method: 'POST', body: JSON.stringify({

          sensor_code: sensor.sensorCode,

          soil_moisture: simulated.moisturePercent,

          temperature: simulated.temperatureC,

          humidity: simulated.humidityPercent,

          rainfall: simulated.rainfallMm,

          irrigation_status: false,

          timestamp: simulated.timestamp,

          source: 'synthetic_demo',

        }) });

        setLatestReading({ ...simulated, source: 'synthetic_demo' } as SensorReading);

        await refreshAllData();

        return;

      }



      const updated = await sensorSimulator.pulseSensorData(

        selectedFieldId,

        selectedFarmId,

        sensorId,

        latestReading

      );

      setLatestReading(updated);



      const newHistory = await dbService.getReadingsHistory(selectedFieldId, 30);

      setReadingsHistory(newHistory);

    }

  };



  // Activity handlers

  const handleUpdateActivity = async (activity: DailyActivity) => {

    await dbService.updateDailyActivity(activity.id, activity);

    setActivities((prev) =>

      prev.map((a) => (a.id === activity.id ? activity : a))

    );

  };



  const handleAddActivity = async (activity: DailyActivity) => {

    await dbService.addDailyActivity(activity);

    setActivities((prev) => [...prev, activity]);

  };



  const handleDeleteActivity = async (id: string) => {

    await dbService.deleteDailyActivity(id);

    setActivities((prev) => prev.filter((a) => a.id !== id));

  };



  // Farm handlers

  const handleAddFarm = async (farm: Farm, newFields?: Field[]) => {

    const userId = currentUser?.id;

    let farmWithUser = { ...farm, userId };

    if (apiClient.configured) {

      const created = await apiClient.request<{id:string}>('/farms', { method:'POST', body:JSON.stringify({

        farm_name:farm.farmName || farm.name, location:farm.location, village:farm.village || '', district:farm.district || '',

        state:farm.state || '', total_area:farm.totalArea, area_unit:farm.areaUnit || 'Acres',

        latitude:farm.latitude, longitude:farm.longitude,

      }) });

      farmWithUser = { ...farmWithUser, id:created.id };

      if (newFields?.length) {

        newFields = await Promise.all(newFields.map(async (field) => {

          const createdField = await apiClient.request<{id:string}>(`/farms/${created.id}/fields`, { method:'POST', body:JSON.stringify({

            field_name:field.fieldName || field.name, crop_type:field.cropType, soil_type:field.soilType,

            area:field.fieldArea ?? field.areaAcres, area_unit:farm.areaUnit || 'Acres',

            planting_date:field.plantingDate || field.sowingDate || null, irrigation_type:field.irrigationType || 'Manual Irrigation',

          }) });

          return { ...field, id:createdField.id, farmId:created.id };

        }));

      }

    }

    if (newFields && newFields.length > 0) {

      await dbService.saveFarmWithFields(farmWithUser, newFields, userId);

    } else {

      await dbService.addFarm(farmWithUser, userId);

    }

    applySelection(farmWithUser.id, '');

    await refreshAllData(farmWithUser.id);

  };



  const handleUpdateFarm = async (farm: Farm) => {

    if (apiClient.configured) await apiClient.request(`/farms/${farm.id}`, { method:'PUT', body:JSON.stringify({

      farm_name:farm.farmName || farm.name, location:farm.location, village:farm.village || '', district:farm.district || '',

      state:farm.state || '', total_area:farm.totalArea, area_unit:farm.areaUnit || 'Acres',

      latitude:farm.latitude, longitude:farm.longitude,

    }) });

    await dbService.updateFarm(farm.id, farm);

    await refreshAllData();

  };

  const handleMapClick = async (lat: number, lng: number) => {

    if (!selectedFarmId) return;

    const farm = farms.find((f) => f.id === selectedFarmId);

    if (!farm) return;

    const updated: Farm = { ...farm, latitude: lat, longitude: lng };

    await handleUpdateFarm(updated);

  };



  const handleDeleteFarm = async (id: string) => {

    if (apiClient.configured) await apiClient.request(`/farms/${id}`, { method:'DELETE' });

    await dbService.deleteFarm(id);

    await refreshAllData();

  };



  // Field handlers

  const handleAddField = async (field: Field) => {

    const userId = currentUser?.id;

    if (apiClient.configured) {

      const created = await apiClient.request<{id:string}>(`/farms/${field.farmId}/fields`, { method:'POST', body:JSON.stringify({

        field_name:field.fieldName || field.name, crop_type:field.cropType, soil_type:field.soilType,

        area:field.fieldArea ?? field.areaAcres, area_unit:farms.find(f=>f.id===field.farmId)?.areaUnit || 'Acres',

        planting_date:field.plantingDate || field.sowingDate || null, irrigation_type:field.irrigationType || 'Manual Irrigation',

      }) });

      field = { ...field, id:created.id };

    }

    await dbService.addField({ ...field, userId });

    applySelection(field.farmId || selectedFarmIdRef.current, field.id);

    await refreshAllData(field.farmId || undefined, field.id);

  };



  const handleUpdateField = async (field: Field) => {

    if (apiClient.configured) await apiClient.request(`/fields/${field.id}`, { method:'PUT', body:JSON.stringify({

      field_name:field.fieldName || field.name, crop_type:field.cropType, soil_type:field.soilType,

      area:field.fieldArea ?? field.areaAcres, area_unit:farms.find(f=>f.id===field.farmId)?.areaUnit || 'Acres',

      planting_date:field.plantingDate || field.sowingDate || null, irrigation_type:field.irrigationType || 'Manual Irrigation',

    }) });

    await dbService.updateField(field.id, field);

    await refreshAllData();

  };



  const handleDeleteField = async (id: string) => {

    if (apiClient.configured) await apiClient.request(`/fields/${id}`, { method:'DELETE' });

    await dbService.deleteField(id);

    await refreshAllData();

  };



  // Sensor Handlers

  const handleAddSensor = async (sensor: Sensor) => {

    const userId = currentUser?.id;

    if (apiClient.configured) {

      const created = await apiClient.request<{id:string}>('/sensors', { method:'POST', body:JSON.stringify({

        sensor_code:sensor.sensorCode, farm_id:sensor.farmId, field_id:sensor.fieldId,

        sensor_name:sensor.sensorName || sensor.sensorCode, sensor_type:sensor.sensorType || 'Multi-Parameter',

        installation_date:sensor.installationDate || sensor.installedDate || null, installation_location:sensor.installationLocation || '', status:sensor.status,

      }) });

      sensor = { ...sensor, id:created.id };

    }

    await dbService.addSensor({ ...sensor, userId }, userId);

    await refreshAllData();

  };



  const handleUpdateSensor = async (sensor: Sensor) => {

    if (apiClient.configured) await apiClient.request(`/sensors/${sensor.id}`, { method:'PUT', body:JSON.stringify({

      sensor_code:sensor.sensorCode, farm_id:sensor.farmId, field_id:sensor.fieldId,

      sensor_name:sensor.sensorName || sensor.sensorCode, sensor_type:sensor.sensorType || 'Multi-Parameter',

      installation_date:sensor.installationDate || sensor.installedDate || null, installation_location:sensor.installationLocation || '', status:sensor.status,

    }) });

    await dbService.updateSensor(sensor.id, sensor);

    await refreshAllData();

  };



  const handleDeleteSensor = async (id: string) => {

    if (apiClient.configured) await apiClient.request(`/sensors/${id}`, { method:'DELETE' });

    await dbService.deleteSensor(id);

    await refreshAllData();

  };



  const handleToggleSensorStatus = async (id: string) => {

    if (apiClient.configured) {

      const sensor=sensors.find(item=>item.id===id);

      if (sensor) await apiClient.request(`/sensors/${sensor.id}`, { method:'PUT', body:JSON.stringify({

        sensor_code:sensor.sensorCode, farm_id:sensor.farmId, field_id:sensor.fieldId,

        sensor_name:sensor.sensorName || sensor.sensorCode, sensor_type:sensor.sensorType || 'Multi-Parameter',

        installation_date:sensor.installationDate || sensor.installedDate || null, installation_location:sensor.installationLocation || '',

        status:(sensor.status==='active' || sensor.status==='online') ? 'inactive' : 'active',

      }) });

    }

    await dbService.toggleSensorStatus(id);

    await refreshAllData();

  };



  // Sensor Manual Reading

  const handleAddManualReading = async (reading: Omit<SensorReading, 'id'>) => {

    const userId = currentUser?.id;

    let savedReading = { ...reading, userId } as SensorReading;

    if (apiClient.configured) {

      const sensor = sensors.find((item) => item.id === reading.sensorId);

      if (!sensor || sensor.farmId !== reading.farmId || sensor.fieldId !== reading.fieldId) {

        throw new Error('The selected sensor does not belong to the selected farm and field. Select the sensor again and retry.');

      }

      const result = await apiClient.request<{accepted:boolean;reading_id:number;sensor_id:string;sensor_code:string;farm_id:string;field_id:string;recorded_at:string}>('/ingestion/readings', { method:'POST', body:JSON.stringify({

        sensor_code:sensor.sensorCode, soil_moisture:reading.soilMoisture ?? reading.moisturePercent,

        sensor_id:sensor.id, farm_id:sensor.farmId, field_id:sensor.fieldId,

        temperature:reading.temperature ?? reading.temperatureC, humidity:reading.humidity ?? reading.humidityPercent,

        rainfall:reading.rainfall ?? reading.rainfallMm, irrigation_status:reading.irrigationActive,

        timestamp:reading.timestamp, source:reading.source || 'manual',

      }) });

      if (!result.accepted || result.sensor_id !== sensor.id || result.farm_id !== sensor.farmId || result.field_id !== sensor.fieldId || result.sensor_code !== sensor.sensorCode) {

        throw new Error('The backend did not confirm the selected sensor and field for this reading. Refresh and verify the sensor before retrying.');

      }

      savedReading = { ...reading, sensorId:result.sensor_id, farmId:result.farm_id, fieldId:result.field_id, timestamp:result.recorded_at, userId } as SensorReading;

    }

    await dbService.addSensorReading(savedReading, userId);

    setLatestReading(savedReading);

    applySelection(savedReading.farmId, savedReading.fieldId);

    const newHistory = await dbService.getReadingsHistory(savedReading.fieldId, 30);

    setReadingsHistory(newHistory);

    await refreshAllData(savedReading.farmId, savedReading.fieldId);

  };



  // Irrigation Schedule update

  // Assistant messages

  const handleAddAssistantMessage = async (msg: AssistantConversation) => {

    const userId = currentUser?.id;

    await dbService.addAssistantMessage({ ...msg, userId }, userId);

    setAssistantHistory((prev) => [...prev, msg]);

  };



  // Onboarding completion

  const handleOnboardingComplete = async (data: {

    farmerName: string;

    villageName: string;

    farm: Farm;

    field: Field;

    sensor?: Sensor;

  }) => {

    const userId = currentUser?.id;

    let farmData=data.farm, fieldData=data.field, sensorData=data.sensor;

    if (apiClient.configured) {

      const farmRecord=await apiClient.request<{id:string}>('/farms', { method:'POST', body:JSON.stringify({

        farm_name:farmData.farmName || farmData.name, location:farmData.location, village:farmData.village || '',

        district:farmData.district || '', state:farmData.state || '', total_area:farmData.totalArea, area_unit:farmData.areaUnit || 'Acres',

        latitude:farmData.latitude, longitude:farmData.longitude,

      }) });

      farmData={...farmData,id:farmRecord.id};

      const fieldRecord=await apiClient.request<{id:string}>(`/farms/${farmRecord.id}/fields`, { method:'POST', body:JSON.stringify({

        field_name:fieldData.fieldName || fieldData.name, crop_type:fieldData.cropType, soil_type:fieldData.soilType,

        area:fieldData.fieldArea ?? fieldData.areaAcres, area_unit:farmData.areaUnit || 'Acres',

        planting_date:fieldData.plantingDate || fieldData.sowingDate || null, irrigation_type:fieldData.irrigationType || 'Manual Irrigation',

      }) });

      fieldData={...fieldData,id:fieldRecord.id,farmId:farmRecord.id};

      if (sensorData) {

        const sensorRecord=await apiClient.request<{id:string}>('/sensors', { method:'POST', body:JSON.stringify({

          sensor_code:sensorData.sensorCode,farm_id:farmRecord.id,field_id:fieldRecord.id,

          sensor_name:sensorData.sensorName || sensorData.sensorCode,sensor_type:sensorData.sensorType || 'Multi-Parameter',

          installation_date:sensorData.installationDate || sensorData.installedDate || null,installation_location:sensorData.installationLocation || '',status:sensorData.status,

        }) });

        sensorData={...sensorData,id:sensorRecord.id,farmId:farmRecord.id,fieldId:fieldRecord.id};

      }

    }

    await dbService.addFarm({ ...farmData, userId }, userId);

    await dbService.addField({ ...fieldData, userId });

    if (sensorData) await dbService.addSensor({ ...sensorData, userId }, userId);

    await dbService.updateUserPreferences({

      farmerName: data.farmerName,

      villageName: data.villageName,

      onboardingCompleted: true,

      activeFarmId: farmData.id,

      activeFieldId: fieldData.id,

    }, userId);

    if (userId) {

      localStorage.setItem(`farmveda_onboarding_done_${userId}`, 'true');

    }

    setOnboardingOpen(false);

    applySelection(farmData.id, fieldData.id);

    await refreshAllData(farmData.id, fieldData.id);

  };



  const selectedField = fields.find((f) => f.id === selectedFieldId);



  if (loading) {

    return (

      <div className="min-h-screen bg-[#0B1713] flex flex-col items-center justify-center p-6 text-center text-[#F4F8F5]">

        <div className="w-16 h-16 rounded-3xl bg-[#10251F] border border-[#244D3F] flex items-center justify-center shadow-2xl animate-bounce">

          <span className="text-3xl">🌱</span>

        </div>

        <h2 className="text-2xl font-black text-[#F4F8F5] mt-4 tracking-tight">

          Farm<span className="text-[#64D995]">Veda</span>

        </h2>

        <p className="text-xs text-[#A9BDB1] font-semibold mt-1">

          {t('loadingWorkspaceTelemetryText')}

        </p>

      </div>

    );

  }



  return (

    <div className="fv-app min-h-screen flex flex-col antialiased selection:bg-[#2E8B57] selection:text-white">

      {apiNotice && <div role="alert" className="fv-status-banner mx-4 mt-3" aria-label={t('backendNoticeLabel')}><span className="fv-wrap">{apiNotice === 'Cannot reach the FarmVeda backend. Check that it is running and try again.' ? t('backendUnreachableText') : apiNotice === 'A backend request could not be completed.' ? t('backendRequestFailedText') : apiNotice}</span><button className="text-xs font-bold" onClick={() => setApiNotice('')} aria-label={t('dismissBackendErrorLabel')} style={{ color: 'var(--fv-leaf)' }}>{t('dismissWordLabel')}</button></div>}

      {/* Offline and Local Persistence Banner */}

      <OfflineBanner backendMode={apiClient.configured} />



      {/* Main Header - Full bleed */}

      <header style={{ zIndex: 40 }}>
        <Header

          farms={farms}

          fields={fields}

          sensors={sensors}

          readingsHistory={readingsHistory}

          irrigationSchedule={irrigationSchedule}

          activities={activities}

          selectedFarmId={selectedFarmId}

          selectedFieldId={selectedFieldId}

          onSelectFarm={handleSelectFarm}

          onSelectField={handleSelectField}

          onOpenAssistant={() => setAssistantOpen(true)}

          onOpenProfile={() => setCurrentTab('profile')}

          onOpenSettings={() => setCurrentTab('settings')}

          onNavigateTab={setCurrentTab}

          isOnline={isOnline}

        />
      </header>


      {/* App Body with Desktop Sidebar + Main View - Sidebar flush left, content centered */}

      <div className="flex-1 flex w-full">
        {/* Sidebar - flush left, full height, sticky */}
        <aside style={{ zIndex: 30 }}>
          <Sidebar

            currentTab={currentTab}

            onSelectTab={setCurrentTab}

            collapsed={sidebarCollapsed}

            onToggleCollapsed={() => setSidebarCollapsed(!sidebarCollapsed)}

          />
        </aside>

        {/* Content Area - centered with max-width */}

        <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 pb-28 md:pb-12 max-w-full overflow-hidden">

          {/* 1. DASHBOARD VIEW */}

          {currentTab === 'dashboard' && (
            <DashboardView
              farms={farms}
              fields={fields}
              sensors={sensors}
              latestReading={latestReading}
              readingsHistory={readingsHistory}
              irrigationSchedule={irrigationSchedule}
              activities={activities}
              recommendations={recommendations}
              selectedFarmId={selectedFarmId}
              selectedFieldId={selectedFieldId}
              onSelectFarm={handleSelectFarm}
              onSelectField={handleSelectField}
              onNavigateTab={setCurrentTab}
              onSimulatePulse={handleSimulatePulse}
              onUpdateActivity={handleUpdateActivity}
              onOpenAssistant={() => setAssistantOpen(true)}
              onMapClick={handleMapClick}
              backendMode={apiClient.configured}
              irrigationRecLoading={irrigationRecLoading}
              irrigationRecError={irrigationRecError}
            />
          )}



          {/* 2. MY FARMS & FIELDS VIEW */}

          {currentTab === 'farms' && (

            <FarmList

              farms={farms}

              fields={fields}

              sensors={sensors}

              selectedFarmId={selectedFarmId}

              onSelectFarm={handleSelectFarm}

              onAddFarm={handleAddFarm}

              onUpdateFarm={handleUpdateFarm}

              onDeleteFarm={handleDeleteFarm}

              onAddField={handleAddField}

              onUpdateField={handleUpdateField}

              onDeleteField={handleDeleteField}

            />

          )}



          {/* 3. SENSOR MONITORING VIEW */}

          {currentTab === 'sensors' && (

            <SensorList

              sensors={sensors}

              farms={farms}

              fields={fields}

              latestReading={latestReading}

              readingsHistory={readingsHistory}

              selectedFarmId={selectedFarmId}

              selectedFieldId={selectedFieldId}

              onAddSensor={handleAddSensor}

              onUpdateSensor={handleUpdateSensor}

              onDeleteSensor={handleDeleteSensor}

              onToggleSensorStatus={handleToggleSensorStatus}

              onAddManualReading={handleAddManualReading}

              onSimulatePulse={handleSimulatePulse}

              backendMode={apiClient.configured}

            />

          )}



          {/* 4. MOISTURE HISTORY & ANALYTICS VIEW */}

          {currentTab === 'analytics' && (

            <div className="space-y-6">
              <MoistureChart
                readingsHistory={readingsHistory}
                currentReading={latestReading}
                fieldName={selectedField?.name}
                backendMode={apiClient.configured}
              />
              <MoistureBarChart readingsHistory={readingsHistory} fieldName={selectedField?.name} />
            </div>

          )}



          {/* 5. IRRIGATION MANAGEMENT VIEW */}

          {currentTab === 'irrigation' && (

            <div className="space-y-6">
              <IrrigationPage
                farms={farms}
                fields={fields}
                selectedFarmId={selectedFarmId}
                selectedFieldId={selectedFieldId}
                onSelectFarm={handleSelectFarm}
                onSelectField={handleSelectField}
                backendMode={apiClient.configured}
              />
              <RainSkipCard readingsHistory={readingsHistory} />
            </div>

          )}



          {/* 6. WEATHER FORECAST VIEW */}

          {currentTab === 'weather' && <WeatherOverview farmId={selectedFarmId} />}



          {/* 7. TODAY'S FARM SCHEDULE VIEW */}

          {currentTab === 'schedule' && (

            <ScheduleTimeline

              activities={activities}

              farmId={selectedFarmId}

              onUpdateActivity={handleUpdateActivity}

              onAddActivity={handleAddActivity}

              onDeleteActivity={handleDeleteActivity}

            />

          )}



          {/* 8. FARM INSIGHTS VIEW */}

          {currentTab === 'insights' && (

            <InsightsList

              recommendations={recommendations}

              onNavigateTab={setCurrentTab}

            />

          )}



          {/* 9. USER PROFILE VIEW */}

          {currentTab === 'profile' && (

            <UserProfileView

              farms={farms}

              onOpenFarmDetails={() => setCurrentTab('farms')}

            />

          )}



          {/* 10. SETTINGS VIEW */}

          {currentTab === 'settings' && (

            <SettingsView

              onDataResetOrCleared={refreshAllData}

              onOpenOnboarding={() => setOnboardingOpen(true)}

            />

          )}

          {/* 11. ML MODEL COMPARISON VIEW */}
          {currentTab === 'ml-models' && (
            <ModelComparisonDashboard />
          )}

          {/* 12. MLFLOW MODEL VERSIONING VIEW */}
          {currentTab === 'ml-versioning' && (
            <ModelVersioningDashboard />
          )}

          {/* 13. ALERTS & NOTIFICATIONS VIEW */}
          {currentTab === 'alerts' && (
            <NotificationsDashboard farmId={selectedFarmId} fieldId={selectedFieldId} />
          )}

          {/* 14. REPORTS & EXPORTS VIEW */}
          {currentTab === 'reports' && (
            <ReportsView
              readingsHistory={readingsHistory}
              farms={farms}
              fields={fields}
              selectedFarmId={selectedFarmId}
              selectedFieldId={selectedFieldId}
            />
          )}

          {/* 15. TECHNICAL VIEW (demo-only) */}
          {currentTab === 'technical' && <TechnicalView />}

          {/* 16. FIELD SHARING */}
          {currentTab === 'sharing' && selectedFieldId && (
            <FieldSharing fieldId={selectedFieldId} />
          )}

        </main>

      </div>



      {/* Mobile Bottom Navigation Bar */}

      <BottomNav currentTab={currentTab} onSelectTab={setCurrentTab} />



      {/* Persistent Floating Survam Voice Assistant Button */}

      <FloatingMicButton onClick={() => setAssistantOpen(true)} />



      {/* Survam AI Voice Assistant Modal */}

      {assistantOpen && (

        <SurvamAssistantModal

          latestReading={latestReading}

          sensors={sensors}

          farms={farms}

          fields={fields}

          irrigationSchedule={irrigationSchedule}

          farmerName={currentUser?.fullName || userPrefs?.farmerName || 'Farmer'}

          fieldName={selectedField?.name}

          conversationHistory={assistantHistory}

          onAddMessage={handleAddAssistantMessage}

          onNavigateTab={(tab) => {

            setCurrentTab(tab);

            setAssistantOpen(false);

          }}

          onClose={() => setAssistantOpen(false)}

        />

      )}



      {/* Onboarding Wizard Modal */}

      {onboardingOpen && (

        <OnboardingWizard

          initialFarmerName={currentUser?.fullName}

          initialVillageName={currentUser?.district ? `${currentUser.district}, ${currentUser.state}` : undefined}

          onComplete={handleOnboardingComplete}

        />

      )}



      {/* PWA Home Screen Install Banner */}

      <InstallPrompt />

    </div>

  );

};



export const App: React.FC = () => {

  const { t } = useLanguage();
  const { isAuthenticated, isLoading, navigateAuth } = useAuth();
  const [showAuth, setShowAuth] = useState<boolean>(false);


  if (isLoading) {

    return (

      <div className="min-h-screen bg-[#06180E] flex flex-col items-center justify-center p-6 text-center text-white">

        <div className="w-16 h-16 rounded-3xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shadow-xl animate-bounce">

          <span className="text-3xl">🌱</span>

        </div>

        <h2 className="text-2xl font-black text-white mt-4 tracking-tight">

          Farm<span className="text-emerald-400">Veda</span>

        </h2>

        <p className="text-xs text-emerald-200/60 font-semibold mt-1">

          {t('loadingWorkspaceText')}

        </p>

      </div>

    );

  }



  if (!isAuthenticated) {
    return showAuth ? <AuthPage /> : <PublicLandingPage onOpenAuth={(screen) => { setShowAuth(true); navigateAuth(screen); }} />;
  }



  return <AppContent />;

};



export default App;



