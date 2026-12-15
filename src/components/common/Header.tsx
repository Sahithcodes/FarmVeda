import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Logo } from './Logo';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { Farm, Field, Language, Sensor, SensorReading, IrrigationSchedule, DailyActivity } from '../../types';
import {
  Globe,
  HelpCircle,
  ChevronDown,
  ChevronRight,
  MapPin,
  LogOut,
  User,
  Settings,
  ShieldCheck,
  Bell,
  Search,
} from 'lucide-react';

interface HeaderProps {
  farms: Farm[];
  fields: Field[];
  sensors: Sensor[];
  readingsHistory: SensorReading[];
  irrigationSchedule?: IrrigationSchedule | undefined;
  activities: DailyActivity[];
  selectedFarmId: string;
  selectedFieldId: string;
  onSelectFarm: (farmId: string) => void;
  onSelectField: (fieldId: string) => void;
  onOpenAssistant: () => void;
  onOpenProfile: () => void;
  onOpenSettings: () => void;
  onNavigateTab: (tab: string) => void;
  isOnline: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  farms,
  fields,
  sensors,
  readingsHistory,
  irrigationSchedule,
  activities,
  selectedFarmId,
  selectedFieldId,
  onSelectFarm,
  onSelectField,
  onOpenAssistant,
  onOpenProfile,
  onOpenSettings,
  onNavigateTab,
  isOnline,
}) => {
  const { language, setLanguage, t, locale } = useLanguage();
  const { currentUser, logout } = useAuth();
  const [fieldMenuOpen, setFieldMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [helpMenuOpen, setHelpMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const fieldMenuRef = useRef<HTMLDivElement>(null);
  const langMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const helpMenuRef = useRef<HTMLDivElement>(null);
  const notificationMenuRef = useRef<HTMLDivElement>(null);

  const selectedFarm = farms.find((f) => f.id === selectedFarmId) || farms[0];
  const activeFields = fields.filter((f) => f.farmId === selectedFarmId);
  const selectedField = activeFields.find((f) => f.id === selectedFieldId) || activeFields[0];

  // Target moisture thresholds (matching DashboardView)
  const TARGET_LOW = 45;
  const TARGET_HIGH = 75;

  // Notification state
  const [notifications, setNotifications] = useState<Array<{
    id: string;
    title: string;
    message: string;
    severity: 'critical' | 'warning' | 'info';
    type: string;
    timestamp: string;
    read: boolean;
    farmId: string;
    fieldId: string;
    actionTab: string;
    code?: string;
    params?: Record<string, string | number>;
  }>>([]);
  const [notificationMenuOpen, setNotificationMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const unreadNotificationCount = notifications.filter((n) => !n.read).length;

  // Generate alerts from current data (local-first)
  const generateAlerts = useCallback(() => {
    const alerts: Array<{
      id: string;
      title: string;
      message: string;
      severity: 'critical' | 'warning' | 'info';
      type: string;
      timestamp: string;
      read: boolean;
      farmId: string;
      fieldId: string;
      actionTab: string;
      code?: string;
      params?: Record<string, string | number>;
    }> = [];

    const now = new Date().toISOString();

    // Check each active field for alert conditions
    activeFields.forEach((field) => {
      const fieldSensors = sensors?.filter((s) => s.fieldId === field.id) || [];
      const fieldReadings = readingsHistory?.filter((r) => r.fieldId === field.id) || [];
      const latestFieldReading = fieldReadings.length > 0 ? fieldReadings[fieldReadings.length - 1] : null;
      const fieldIrrigationSchedule = irrigationSchedule?.fieldId === field.id ? irrigationSchedule : null;
      const fieldActivities = activities?.filter((a) => a.fieldId === field.id) || [];

      // 1. Soil moisture below target range
      if (latestFieldReading?.soilMoisture != null) {
        if (latestFieldReading.soilMoisture < TARGET_LOW) {
          alerts.push({
            id: `alert-moisture-low-${field.id}`,
            title: 'Low Soil Moisture',
            message: `${field.name || field.fieldName}: Soil moisture at ${latestFieldReading.soilMoisture}% (target: ${TARGET_LOW}–${TARGET_HIGH}%)`,
            code: 'localLowMoisture',
            params: { field: field.name || field.fieldName || '', value: latestFieldReading.soilMoisture, low: TARGET_LOW, high: TARGET_HIGH },
            severity: latestFieldReading.soilMoisture < 30 ? 'critical' : 'warning',
            type: 'moisture',
            timestamp: now,
            read: false,
            farmId: selectedFarmId,
            fieldId: field.id,
            actionTab: 'dashboard',
          });
        } else if (latestFieldReading.soilMoisture > TARGET_HIGH) {
          alerts.push({
            id: `alert-moisture-high-${field.id}`,
            title: 'High Soil Moisture',
            message: `${field.name || field.fieldName}: Soil moisture at ${latestFieldReading.soilMoisture}% (target: ${TARGET_LOW}–${TARGET_HIGH}%)`,
            code: 'localHighMoisture',
            params: { field: field.name || field.fieldName || '', value: latestFieldReading.soilMoisture, low: TARGET_LOW, high: TARGET_HIGH },
            severity: 'warning',
            type: 'moisture',
            timestamp: now,
            read: false,
            farmId: selectedFarmId,
            fieldId: field.id,
            actionTab: 'dashboard',
          });
        }
      }

      // 2. Sensor stale or offline
      fieldSensors.forEach((sensor) => {
        if (sensor.status === 'offline' || sensor.status === 'inactive') {
          alerts.push({
            id: `alert-sensor-offline-${sensor.id}`,
            title: 'Sensor Offline',
            message: `${sensor.sensorName || sensor.sensorCode} on ${field.name || field.fieldName} is offline`,
            code: 'localSensorOffline',
            params: { sensor: sensor.sensorName || sensor.sensorCode || '', field: field.name || field.fieldName || '' },
            severity: 'warning',
            type: 'sensor',
            timestamp: now,
            read: false,
            farmId: selectedFarmId,
            fieldId: field.id,
            actionTab: 'sensors',
          });
        } else if (sensor.lastUpdated) {
          const lastUpdate = new Date(sensor.lastUpdated).getTime();
          const hoursSinceUpdate = (Date.now() - lastUpdate) / (1000 * 60 * 60);
          if (hoursSinceUpdate > 24) {
            alerts.push({
              id: `alert-sensor-stale-${sensor.id}`,
              title: 'Sensor Data Stale',
              message: `${sensor.sensorName || sensor.sensorCode} on ${field.name || field.fieldName} hasn't reported in ${Math.round(hoursSinceUpdate)} hours`,
              code: 'localSensorStale',
              params: { sensor: sensor.sensorName || sensor.sensorCode || '', field: field.name || field.fieldName || '', hours: Math.round(hoursSinceUpdate) },
              severity: 'info',
              type: 'sensor',
              timestamp: now,
              read: false,
              farmId: selectedFarmId,
              fieldId: field.id,
              actionTab: 'sensors',
            });
          }
        }
      });

      // 3. Irrigation recommendation "irrigate now" or "irrigate soon"
      if (fieldIrrigationSchedule?.irrigation_required_within_6h) {
        alerts.push({
          id: `alert-irrigation-soon-${field.id}`,
          title: 'Irrigation Recommended',
          message: `${field.name || field.fieldName}: Irrigation needed within 6 hours (${fieldIrrigationSchedule.predicted_irrigation_minutes || '—'} min, ${Math.round((fieldIrrigationSchedule.irrigation_probability || 0) * 100)}% probability)`,
          code: 'localIrrigationSoon',
          params: { field: field.name || field.fieldName || '', minutes: fieldIrrigationSchedule.predicted_irrigation_minutes || '—', probability: Math.round((fieldIrrigationSchedule.irrigation_probability || 0) * 100) },
          severity: 'warning',
          type: 'irrigation',
          timestamp: now,
          read: false,
          farmId: selectedFarmId,
          fieldId: field.id,
          actionTab: 'irrigation',
        });
      }

      // 4. Weather risk - heavy rain
      // Check weather forecast for heavy rain (would need weather data passed in)
      // For now, skip as weather data isn't passed to Header

      // 5. Overdue or due-today scheduled activities
      const today = new Date().toISOString().split('T')[0];
      fieldActivities.forEach((activity) => {
        if (activity.status !== 'completed') {
          const activityDate = activity.time24 ? new Date(`${today}T${activity.time24}`) : null;
          const isOverdue = activityDate && activityDate < new Date();
          const isDueToday = activityDate && activityDate.toISOString().split('T')[0] === today;

          if (isOverdue) {
            alerts.push({
              id: `alert-activity-overdue-${activity.id}`,
              title: 'Activity Overdue',
              message: `${activity.title} for ${field.name || field.fieldName} was due at ${activity.time} and is not completed`,
              code: 'localActivityOverdue',
              params: { activity: activity.title || '', field: field.name || field.fieldName || '', time: activity.time || '' },
              severity: 'warning',
              type: 'schedule',
              timestamp: now,
              read: false,
              farmId: selectedFarmId,
              fieldId: field.id,
              actionTab: 'schedule',
            });
          } else if (isDueToday) {
            alerts.push({
              id: `alert-activity-due-${activity.id}`,
              title: 'Activity Due Today',
              message: `${activity.title} for ${field.name || field.fieldName} is scheduled for ${activity.time}`,
              code: 'localActivityDue',
              params: { activity: activity.title || '', field: field.name || field.fieldName || '', time: activity.time || '' },
              severity: 'info',
              type: 'schedule',
              timestamp: now,
              read: false,
              farmId: selectedFarmId,
              fieldId: field.id,
              actionTab: 'schedule',
            });
          }
        }
      });
    });

    // Deduplicate by (type, fieldId) - keep the most severe
    const deduped = new Map<string, typeof alerts[0]>();
    alerts.forEach((alert) => {
      const key = `${alert.type}-${alert.fieldId}`;
      const existing = deduped.get(key);
      const severityOrder = { critical: 3, warning: 2, info: 1 };
      if (!existing || severityOrder[alert.severity] > severityOrder[existing.severity]) {
        deduped.set(key, alert);
      }
    });

    // Mark alerts as read if they were previously read (persist read state)
    const finalAlerts = Array.from(deduped.values()).map((alert) => {
      const existingRead = notifications.find((n) => n.id === alert.id)?.read;
      return { ...alert, read: existingRead ?? false };
    });

    setNotifications(finalAlerts);
  }, [activeFields, selectedFarmId, sensors, readingsHistory, irrigationSchedule, activities, notifications]);

  // Run alert generation when relevant data changes
  useEffect(() => {
    generateAlerts();
  }, [generateAlerts]);

  const localAlertText = (n: (typeof notifications)[number]): { title: string; message: string } => {
    const p = n.params || {};
    switch (n.code) {
      case 'localLowMoisture':
        return { title: t('localLowMoistureTitle'), message: t('localLowMoistureMessage', undefined, p) };
      case 'localHighMoisture':
        return { title: t('localHighMoistureTitle'), message: t('localHighMoistureMessage', undefined, p) };
      case 'localSensorOffline':
        return { title: t('localSensorOfflineTitle'), message: t('localSensorOfflineMessage', undefined, p) };
      case 'localSensorStale':
        return { title: t('localSensorStaleTitle'), message: t('localSensorStaleMessage', undefined, p) };
      case 'localIrrigationSoon':
        return { title: t('localIrrigationSoonTitle'), message: t('localIrrigationSoonMessage', undefined, p) };
      case 'localActivityOverdue':
        return { title: t('localActivityOverdueTitle'), message: t('localActivityOverdueMessage', undefined, p) };
      case 'localActivityDue':
        return { title: t('localActivityDueTitle'), message: t('localActivityDueMessage', undefined, p) };
      default:
        return { title: n.title, message: n.message };
    }
  };

  // Get user initials
  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map((part) => part[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (fieldMenuRef.current && !fieldMenuRef.current.contains(event.target as Node)) {
        setFieldMenuOpen(false);
      }
      if (langMenuRef.current && !langMenuRef.current.contains(event.target as Node)) {
        setLangMenuOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
      if (helpMenuRef.current && !helpMenuRef.current.contains(event.target as Node)) {
        setHelpMenuOpen(false);
      }
      if (notificationMenuRef.current && !notificationMenuRef.current.contains(event.target as Node)) {
        setNotificationMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFieldMenuOpen(false);
        setLangMenuOpen(false);
        setProfileMenuOpen(false);
        setHelpMenuOpen(false);
        setNotificationMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleFieldSelect = (fieldId: string) => {
    onSelectField(fieldId);
    setFieldMenuOpen(false);
  };

  const handleLanguageChange = (lang: Language) => {
    setLanguage(lang);
    setLangMenuOpen(false);
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleNotificationClick = (notification: { id: string; actionTab: string; read: boolean }) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notification.id ? { ...n, read: true } : n))
    );
    if (notification.actionTab) {
      onNavigateTab(notification.actionTab);
    }
    setNotificationMenuOpen(false);
  };

  const handleLogout = () => {
    setLogoutConfirmOpen(false);
    logout();
  };

  return (
    <header className="sticky top-0 z-30 shadow-lg shadow-black/10 px-4 py-3 md:px-6">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        {/* Left: Logo */}
        <div className="flex items-center gap-3 flex-shrink-0">
          <Logo size="md" showTagline={false} />
        </div>

        {/* Right: Controls in exact order */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* 1. Selected Field Dropdown */}
          <div className="relative" ref={fieldMenuRef}>
            <button
              type="button"
              onClick={() => setFieldMenuOpen(!fieldMenuOpen)}
              className="fv-header-chip"
              aria-expanded={fieldMenuOpen}
              aria-haspopup="listbox"
              aria-label={t('selectField')}
            >
              <MapPin className="w-4 h-4 flex-shrink-0" />
              <span className="fv-wrap max-w-[200px] truncate sm:inline md:max-w-[220px]">
                {selectedField?.name || selectedField?.fieldName || t('selectField')}
              </span>
              <ChevronDown
                className="w-3.5 h-3.5 flex-shrink-0 transition-transform"
                style={{ transform: fieldMenuOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
              />
            </button>

            {fieldMenuOpen && (
              <div
                className="fv-header-menu absolute right-0 mt-2 w-[240px] lg:w-[280px] rounded-2xl shadow-2xl border py-2 z-50 overflow-hidden animate-fade-in"
              >
                {activeFields.length > 0 ? (
                  <ul role="listbox" aria-label={t('selectField')}>
                    {activeFields.map((field) => (
                      <li key={field.id}>
                        <button
                          type="button"
                          onClick={() => handleFieldSelect(field.id)}
                          role="option"
                          aria-selected={field.id === selectedFieldId}
                          className={`fv-header-menu-item ${field.id === selectedFieldId ? 'fv-header-menu-item-active' : ''}`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: field.id === selectedFieldId ? 'var(--fv-leaf)' : 'transparent' }} />
                          <span className="truncate fv-wrap">{field.name || field.fieldName}</span>
                          <span className="text-xs font-normal ml-auto px-2 py-0.5 rounded-full" style={{
                            backgroundColor: 'rgba(47, 107, 58, 0.10)',
                            color: 'var(--fv-leaf)',
                          }}>
                            {field.cropType}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="px-4 py-6 text-center">
                    <p className="text-sm fv-wrap">
                      {t('noFieldsYet') || 'No fields available for this farm'}
                    </p>
                    {farms.length > 0 && (
                      <p className="text-xs mt-1 fv-wrap">
                        {t('addFieldsFromFarms')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Help Button */}
          <div className="relative" ref={helpMenuRef}>
            <button
              type="button"
              onClick={() => setHelpMenuOpen(!helpMenuOpen)}
              className="fv-header-chip p-2"
              aria-expanded={helpMenuOpen}
              aria-haspopup="menu"
              aria-label={t('helpSupport')}
              title={t('helpSupport')}
            >
              <HelpCircle className="w-5 h-5 flex-shrink-0" />
            </button>

            {helpMenuOpen && (
              <div
                className="fv-header-menu absolute right-0 mt-2 w-[280px] rounded-2xl shadow-2xl border py-2 z-50 overflow-hidden animate-fade-in"
              >
                <div className="px-3 py-2 fv-thin-divider mb-2">
                  <h3 className="text-sm font-bold fv-wrap">{t('helpSupport')}</h3>
                </div>
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => { setHelpMenuOpen(false); window.open('/privacy', '_blank'); }}
                    className="fv-header-menu-item fv-wrap"
                  >
                    <ShieldCheck className="w-4 h-4 flex-shrink-0" />
                    <span>{t('privacyInfo')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setHelpMenuOpen(false); window.open('/terms', '_blank'); }}
                    className="fv-header-menu-item fv-wrap"
                  >
                    <ShieldCheck className="w-4 h-4 flex-shrink-0" />
                    <span>{t('termsOfUse')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setHelpMenuOpen(false); window.open('https://github.com/farmveda', '_blank'); }}
                    className="fv-header-menu-item fv-wrap"
                  >
                    <Globe className="w-4 h-4 flex-shrink-0" />
                    <span>{t('githubRepo')}</span>
                  </button>
                </div>
                <div className="px-3 py-2 fv-thin-divider mt-2 text-center">
                  <p className="text-xs fv-wrap">
                    {t('helpDemoNote')}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Search Entry */}
          <div className="relative hidden lg:block" style={{ minWidth: '200px' }}>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5E6A57]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchFarmsFieldsSensors')}
              className="fv-input pl-10 pr-4 w-full md:w-[240px] text-sm"
              aria-label={t('searchFarmsFieldsSensors')}
            />
          </div>

          {/* Notification Bell */}
          <div className="relative" ref={notificationMenuRef}>
            <button
              type="button"
              onClick={() => setNotificationMenuOpen(!notificationMenuOpen)}
              className="fv-header-chip p-2"
              aria-expanded={notificationMenuOpen}
              aria-haspopup="menu"
              aria-label={t('notificationsTitle')}
              title={t('notificationsTitle')}
            >
              <Bell className="w-5 h-5 flex-shrink-0" />
              {unreadNotificationCount > 0 && (
                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#E45B5B] text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                </span>
              )}
            </button>

            {notificationMenuOpen && (
              <div
                className="fv-header-menu absolute right-0 mt-2 w-[320px] rounded-2xl shadow-2xl border py-2 z-50 overflow-hidden animate-fade-in"
              >
                <div className="px-3 py-2 fv-thin-divider mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-bold fv-wrap">{t('notificationsTitle')}</h3>
                  {unreadNotificationCount > 0 && (
                    <button
                      onClick={() => markAllNotificationsRead()}
                      className="text-xs font-bold text-[#2F6B3A] hover:underline"
                    >
                      {t('markAllRead')}
                    </button>
                  )}
                </div>
                <div className="py-1 max-h-[300px] overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-6 text-center">
                      <p className="text-sm fv-wrap text-[#5E6A57]">{t('noNotifications')}</p>
                    </div>
                  ) : (
                    <ul role="listbox" aria-label={t('notificationsTitle')}>
                      {notifications.slice(0, 5).map((n) => (
                        <li key={n.id}>
                          <button
                            type="button"
                            onClick={() => handleNotificationClick(n)}
                            role="option"
                            className={`fv-header-menu-item ${!n.read ? 'fv-header-menu-item-active' : ''}`}
                          >
                            <div className="flex items-start gap-2">
                              <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${n.severity === 'critical' ? 'bg-[#B3412E]' : n.severity === 'warning' ? 'bg-[#C98A1B]' : 'bg-[#2F6B3A]'}`} />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-sm font-medium text-[#1F2A1C] truncate">{localAlertText(n).title}</span>
                                  {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[#2F6B3A]" />}
                                </div>
                                <div className="text-xs text-[#5E6A57] truncate">{localAlertText(n).message}</div>
                                <div className="flex items-center gap-1 mt-1 text-[10px] text-[#5E6A57]">
                                  <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${n.severity === 'critical' ? 'bg-[#B3412E]/20 text-[#B3412E]' : n.severity === 'warning' ? 'bg-[#C98A1B]/20 text-[#C98A1B]' : 'bg-[#2F6B3A]/20 text-[#2F6B3A]'}`}>
                                    {n.severity === 'critical' ? t('severityCriticalWord') : n.severity === 'warning' ? t('severityWarningWord') : t('severityInfoWord')}
                                  </span>
                                  <span>{new Date(n.timestamp).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                </div>
                              </div>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="px-3 py-2 fv-thin-divider mt-2 text-center">
                  <button
                    onClick={() => { setNotificationMenuOpen(false); onNavigateTab('alerts'); }}
                    className="fv-header-menu-item fv-wrap justify-center"
                  >
                    <span>{t('viewAllAlerts')}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 3. Language Selector */}
          <div className="relative" ref={langMenuRef}>
            <button
              type="button"
              onClick={() => setLangMenuOpen(!langMenuOpen)}
              className="fv-header-chip"
              aria-expanded={langMenuOpen}
              aria-haspopup="listbox"
              aria-label={t('languageLabel')}
            >
              <Globe className="w-4 h-4 flex-shrink-0" />
              <span className="fv-wrap hidden md:inline">
                {language === 'en' ? 'EN' : language === 'hi' ? 'हिंदी' : 'कन्नड़'}
              </span>
              <span className="fv-wrap md:hidden text-center w-[40px]">
                {language === 'en' ? 'EN' : language === 'hi' ? 'हिं' : 'कन'}
              </span>
              <ChevronDown
                className="w-3.5 h-3.5 flex-shrink-0 transition-transform"
                style={{ transform: langMenuOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
              />
            </button>

            {langMenuOpen && (
              <div
                className="fv-header-menu absolute right-0 mt-2 w-[160px] rounded-2xl shadow-2xl border py-2 z-50 overflow-hidden animate-fade-in"
              >
                <ul role="listbox" aria-label={t('languageLabel')}>
                  {[
                    { id: 'en', label: 'English' },
                    { id: 'hi', label: 'हिंदी (Hindi)' },
                    { id: 'kn', label: 'कन्नड़ (Kannada)' },
                  ].map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleLanguageChange(item.id as Language)}
                        role="option"
                        aria-selected={language === item.id}
                        className={`fv-header-menu-item ${language === item.id ? 'fv-header-menu-item-active' : ''} fv-wrap`}
                      >
                        <span>{item.label}</span>
                        {language === item.id && (
                          <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: 'var(--fv-leaf)' }} />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* 4. Profile Avatar & Dropdown */}
          {currentUser && (
            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                className="fv-header-chip"
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                aria-label={t('userMenuLabel')}
              >
                <div className="w-8 h-8 rounded-xl flex items-center justify-center text-sm font-bold" style={{
                  backgroundColor: 'var(--fv-surface)',
                  color: 'var(--fv-leaf)',
                  border: '1px solid var(--fv-border)',
                }}>
                  {currentUser.avatarUrl || getInitials(currentUser.fullName)}
                </div>
                <ChevronDown
                  className="w-3.5 h-3.5 hidden md:block transition-transform"
                  style={{ transform: profileMenuOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
                />
              </button>

              {profileMenuOpen && (
                <div
                  className="fv-header-menu absolute right-0 mt-2 w-[260px] rounded-2xl shadow-2xl border py-2 z-50 overflow-hidden animate-fade-in"
                >
                  {/* User Info Header */}
                  <div className="px-3 py-3 fv-thin-divider mb-2">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg font-bold" style={{
                        backgroundColor: 'var(--fv-surface)',
                        color: 'var(--fv-leaf)',
                        border: '1px solid var(--fv-border)',
                      }}>
                        {currentUser.avatarUrl || getInitials(currentUser.fullName)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-sm truncate fv-wrap">
                          {currentUser.fullName}
                        </p>
                        <p className="text-xs truncate fv-wrap" style={{ color: 'var(--fv-muted)' }}>
                          {currentUser.email}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Menu Items */}
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => { setProfileMenuOpen(false); onOpenProfile(); }}
                      className="fv-header-menu-item fv-wrap"
                    >
                      <User className="w-4 h-4 flex-shrink-0" />
                      <span>{t('myProfile')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setProfileMenuOpen(false); onOpenSettings(); }}
                      className="fv-header-menu-item fv-wrap"
                    >
                      <Settings className="w-4 h-4 flex-shrink-0" />
                      <span>{t('accountSettings')}</span>
                    </button>
                  </div>

                  <div className="fv-header-menu-divider" />

                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => { setProfileMenuOpen(false); setLogoutConfirmOpen(true); }}
                      className="fv-header-menu-item fv-wrap"
                      style={{ color: '#C0392B' }}
                    >
                      <LogOut className="w-4 h-4 flex-shrink-0" style={{ color: '#C0392B' }} />
                      <span>{t('logout')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Survam Assistant Button */}
          <button
            type="button"
            onClick={onOpenAssistant}
            className="fv-btn-survam"
            aria-label={t('openAssistantLabel')}
          >
            <span className="w-4 h-4 relative">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-4 h-4" style={{ animationDuration: '6s' }}>
                <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2z" />
                <path d="M12 6v6l4 2" />
              </svg>
            </span>
            <span className="fv-wrap hidden md:inline">{t('aiAssistantName')}</span>
          </button>
        </div>
      </div>

      {/* Logout Confirmation Modal */}
      {logoutConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="rounded-2xl shadow-2xl border p-6 max-w-sm w-full animate-scale-in" style={{
            background: 'var(--fv-surface)',
            borderColor: 'var(--fv-border)',
          }}>
            <div className="w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-4" style={{
              backgroundColor: 'rgba(192, 57, 43, 0.15)',
              border: '1px solid rgba(192, 57, 43, 0.3)',
            }}>
              <LogOut className="w-6 h-6" style={{ color: '#C0392B' }} />
            </div>
            <div className="text-center space-y-1">
              <h3 className="text-base font-bold fv-wrap">
                {t('confirmLogout') || 'Sign Out?'}
              </h3>
              <p className="text-xs fv-wrap" style={{ color: 'var(--fv-muted)' }}>
                {t('logoutDesc') || 'Your farm records will remain securely stored on this device.'}
              </p>
            </div>
            <div className="flex gap-2 mt-6">
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(false)}
                className="flex-1 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--fv-surface)',
                  borderColor: 'var(--fv-border)',
                  color: 'var(--fv-muted)',
                }}
              >
                {t('cancel') || 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white cursor-pointer transition-all shadow-lg"
                style={{
                  background: 'linear-gradient(135deg, #E45B5B, #C0392B)',
                }}
              >
                {t('logout') || 'Sign Out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
