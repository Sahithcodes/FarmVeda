import React, { useState, useRef } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { Farm, Field, UserProfile } from '../../types';
import {
  ChevronDown,
  Search,
  Bell,
  Settings,
  User,
  MapPin,
  Globe,
  X,
  CheckCircle2,
  LogOut,
} from 'lucide-react';

interface TopNavigationBarProps {
  farms: Farm[];
  fields: Field[];
  selectedFarmId: string;
  selectedFieldId: string;
  onSelectFarm: (id: string) => void;
  onSelectField: (id: string) => void;
  onSearch: () => void;
  onFilterChange: () => void;
  onSettings: () => void;
  onNotifications: () => void;
  onProfile: () => void;
  onNavigateTab: (tab: string) => void;
  onLogout: () => void;
  currentUser: UserProfile | null;
}

export const TopNavigationBar: React.FC<TopNavigationBarProps> = ({
  farms,
  fields,
  selectedFarmId,
  selectedFieldId,
  onSelectFarm,
  onSelectField,
  onSearch,
  onFilterChange,
  onSettings,
  onNotifications,
  onProfile,
  onNavigateTab,
  onLogout,
  currentUser,
}) => {
  const { t, language, setLanguage } = useLanguage();
  const { currentUser: authUser } = useAuth();
  const [farmMenuOpen, setFarmMenuOpen] = useState(false);
  const [fieldMenuOpen, setFieldMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const farmMenuRef = useRef<HTMLDivElement>(null);
  const fieldMenuRef = useRef<HTMLDivElement>(null);
  const langMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);

  const activeFarm = farms.find((f) => f.id === selectedFarmId) || farms[0];
  const activeFields = fields.filter((f) => f.farmId === activeFarm?.id);
  const activeField = activeFields.find((f) => f.id === selectedFieldId) || activeFields[0];

  // Close menus on outside click
  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (farmMenuRef.current && !farmMenuRef.current.contains(event.target as Node)) {
        setFarmMenuOpen(false);
      }
      if (fieldMenuRef.current && !fieldMenuRef.current.contains(event.target as Node)) {
        setFieldMenuOpen(false);
      }
      if (langMenuRef.current && !langMenuRef.current.contains(event.target as Node)) {
        setLangMenuOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close on Escape
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFarmMenuOpen(false);
        setFieldMenuOpen(false);
        setLangMenuOpen(false);
        setProfileMenuOpen(false);
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map((part) => part[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <header className="sticky top-0 z-30 h-16 bg-[#f7f6f0]/80 backdrop-blur-xl border-b border-[#d9ddd4] flex items-center justify-between px-4 lg:px-6">
      <div className="flex items-center gap-4 lg:gap-6 min-w-0 flex-1">
        <h1 className="text-xl lg:text-2xl font-extrabold text-[#202a23] tracking-tight hidden sm:block">
          {t('myFarmLabel')}
        </h1>

        {/* Farm Selector */}
        <div className="relative" ref={farmMenuRef}>
          <button
            onClick={() => { setFarmMenuOpen(!farmMenuOpen); setFieldMenuOpen(false); setLangMenuOpen(false); setProfileMenuOpen(false); setNotificationsOpen(false); }}
            className="flex items-center gap-2 px-3 py-2 bg-[#ffffff] border border-[#d9ddd4] rounded-xl text-sm font-semibold text-[#202a23] hover:border-[#917953]/50 transition-all cursor-pointer min-w-[200px] max-w-[280px]"
            aria-expanded={farmMenuOpen}
            aria-haspopup="listbox"
            aria-label={t('selectFarm')}
          >
            <MapPin className="w-4 h-4 text-[#917953] flex-shrink-0" />
            <span className="truncate max-w-[160px]">{activeFarm?.name || activeFarm?.farmName || 'Select Farm'}</span>
            <ChevronDown className={`w-4 h-4 text-[#917953] flex-shrink-0 transition-transform ${farmMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {farmMenuOpen && (
            <div className="absolute top-full right-0 mt-2 w-[280px] bg-[#ffffff] rounded-2xl shadow-xl border border-[#d9ddd4] py-2 z-50 overflow-hidden animate-fade-in">
              {farms.map((farm) => (
                <button
                  key={farm.id}
                  onClick={() => { onSelectFarm(farm.id); setFarmMenuOpen(false); }}
                  className={`w-full px-3 py-2.5 text-left text-sm font-medium transition-colors flex items-center gap-2 ${
                    farm.id === selectedFarmId
                      ? 'bg-[#e4ebe1] text-[#183d2b]'
                      : 'text-[#566259] hover:bg-[#f7f6f0]'
                  }`}
                  role="option"
                  aria-selected={farm.id === selectedFarmId}
                >
                  <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: farm.id === selectedFarmId ? '#347b4c' : 'transparent' }} />
                  <span className="truncate">{farm.name || farm.farmName}</span>
                  {farm.id === selectedFarmId && <span className="ml-auto text-[10px] font-bold text-[#347b4c]">{t('statusActive')}</span>}
                </button>
              ))}
              <div className="border-t border-[#d9ddd4] my-1" />
              <button
                onClick={() => { setFarmMenuOpen(false); onNavigateTab('farms'); }}
                className="w-full px-3 py-2.5 text-left text-sm font-medium text-[#347b4c] hover:bg-[#e4ebe1] flex items-center gap-2"
              >
                <span>+</span>
                <span>{t('addNewFarm')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Field Selector */}
        <div className="relative hidden lg:block" ref={fieldMenuRef}>
          <button
            onClick={() => { setFieldMenuOpen(!fieldMenuOpen); setFarmMenuOpen(false); setLangMenuOpen(false); setProfileMenuOpen(false); setNotificationsOpen(false); }}
            className="flex items-center gap-2 px-3 py-2 bg-[#ffffff] border border-[#d9ddd4] rounded-xl text-sm font-semibold text-[#202a23] hover:border-[#917953]/50 transition-all cursor-pointer min-w-[180px] max-w-[240px]"
            aria-expanded={fieldMenuOpen}
            aria-haspopup="listbox"
            aria-label={t('selectField')}
          >
            <span className="w-2 h-2 rounded-full bg-[#347b4c] flex-shrink-0" />
            <span className="truncate max-w-[140px]">{activeField?.name || activeField?.fieldName || 'Select Field'}</span>
            <ChevronDown className={`w-4 h-4 text-[#917953] flex-shrink-0 transition-transform ${fieldMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {fieldMenuOpen && (
            <div className="absolute top-full right-0 mt-2 w-[260px] bg-[#ffffff] rounded-2xl shadow-xl border border-[#d9ddd4] py-2 z-50 overflow-hidden animate-fade-in">
              {activeFields.length > 0 ? (
                <ul role="listbox" aria-label={t('selectField')}>
                  {activeFields.map((field) => (
                    <li key={field.id}>
                      <button
                        onClick={() => { onSelectField(field.id); setFieldMenuOpen(false); }}
                        role="option"
                        aria-selected={field.id === selectedFieldId}
                        className={`w-full px-3 py-2.5 text-left text-sm font-medium transition-colors flex items-center gap-2 ${
                          field.id === selectedFieldId
                            ? 'bg-[#e4ebe1] text-[#183d2b]'
                            : 'text-[#566259] hover:bg-[#f7f6f0]'
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: field.id === selectedFieldId ? '#347b4c' : 'transparent' }} />
                        <span className="truncate">{field.name || field.fieldName}</span>
                        <span className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{
                          backgroundColor: field.cropType === 'Rice' ? '#e8f5e9' : field.cropType === 'Wheat' ? '#fef3c7' : field.cropType === 'Tomato' ? '#fef2f2' : '#e4ebe1',
                          color: field.cropType === 'Rice' ? '#2e7d32' : field.cropType === 'Wheat' ? '#b45309' : field.cropType === 'Tomato' ? '#c62828' : '#566259'
                        }}>
                          {field.cropType}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-4 py-6 text-center">
                  <p className="text-sm text-[#566259]">{t('noFieldsYet')}</p>
                  <p className="text-xs text-[#917953] mt-1">{t('addFieldsFromFarms')}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Search, Notifications, Language, Profile */}
      <div className="flex items-center gap-2 lg:gap-3">
        {/* Search */}
        <div className="relative hidden lg:block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#917953]" />
          <input
            type="search"
            placeholder={t('searchFieldsSensorsActivities')}
            onClick={onSearch}
            className="w-64 pl-10 pr-4 py-2 bg-[#ffffff] border border-[#d9ddd4] rounded-xl text-sm text-[#202a23] placeholder:text-[#917953] focus:outline-none focus:border-[#347b4c] focus:ring-2 focus:ring-[#347b4c]/20 transition-all"
            aria-label={t('searchFieldsSensorsActivities')}
          />
        </div>

        {/* Notifications */}
        <div className="relative" ref={notificationsRef}>
          <button
            onClick={() => { setNotificationsOpen(!notificationsOpen); setFarmMenuOpen(false); setFieldMenuOpen(false); setLangMenuOpen(false); setProfileMenuOpen(false); }}
            className="relative p-2.5 rounded-xl bg-[#ffffff] border border-[#d9ddd4] text-[#566259] hover:bg-[#f7f6f0] hover:border-[#917953]/50 transition-all cursor-pointer"
            aria-expanded={notificationsOpen}
            aria-haspopup="menu"
            aria-label={t('notificationsTitle')}
          >
            <Bell className="w-5 h-5" />
            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#e5533d] text-[#ffffff] text-[10px] font-bold flex items-center justify-center">3</span>
          </button>

          {notificationsOpen && (
            <div className="absolute top-full right-0 mt-2 w-[360px] bg-[#ffffff] rounded-2xl shadow-xl border border-[#d9ddd4] z-50 overflow-hidden animate-fade-in">
              <div className="px-4 py-3 border-b border-[#d9ddd4] flex items-center justify-between">
                <h3 className="font-bold text-[#202a23]">{t('notificationsTitle')}</h3>
                <button onClick={() => setNotificationsOpen(false)} className="p-1 rounded-lg hover:bg-[#f7f6f0] text-[#917953]">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="max-h-[300px] overflow-y-auto">
                {[
                  { id: 1, title: t('demoNotifLowMoistureTitle'), message: t('demoNotifLowMoistureMessage'), time: t('timeAgo10MinLabel'), type: 'warning' },
                  { id: 2, title: t('demoNotifIrrigationDoneTitle'), message: t('demoNotifIrrigationDoneMessage'), time: t('timeAgo1HourLabel'), type: 'success' },
                  { id: 3, title: t('demoNotifWeatherTitle'), message: t('demoNotifWeatherMessage'), time: t('timeAgo3HoursLabel'), type: 'info' },
                ].map((notif) => (
                  <button
                    key={notif.id}
                    className="w-full px-4 py-3 hover:bg-[#f7f6f0] border-b border-[#d9ddd4]/50 text-left transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 ${
                        notif.type === 'warning' ? 'bg-[#F4B740]/15 text-[#F4B740]' :
                        notif.type === 'success' ? 'bg-[#64D995]/15 text-[#64D995]' :
                        'bg-sky-500/15 text-sky-400'
                      }`}>
                        {notif.type === 'warning' && <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>}
                        {notif.type === 'success' && <CheckCircle2 className="w-4 h-4" />}
                        {notif.type === 'info' && <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm text-[#202a23]">{notif.title}</p>
                        <p className="text-xs text-[#566259] mt-0.5 truncate">{notif.message}</p>
                        <p className="text-[10px] text-[#917953] mt-1">{notif.time}</p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              <div className="px-3 py-2 border-t border-[#d9ddd4]">
                <button onClick={() => setNotificationsOpen(false)} className="w-full text-center text-sm font-semibold text-[#347b4c] hover:text-[#183d2b]">
                  {t('viewAllNotifications')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Language Selector */}
        <div className="relative hidden lg:block" ref={langMenuRef}>
          <button
            onClick={() => { setLangMenuOpen(!langMenuOpen); setFarmMenuOpen(false); setFieldMenuOpen(false); setProfileMenuOpen(false); setNotificationsOpen(false); }}
            className="flex items-center gap-2 px-3 py-2 bg-[#ffffff] border border-[#d9ddd4] rounded-xl text-sm font-semibold text-[#202a23] hover:border-[#917953]/50 transition-all cursor-pointer"
            aria-expanded={langMenuOpen}
            aria-haspopup="listbox"
            aria-label={t('languageLabel')}
          >
            <Globe className="w-4 h-4 text-[#917953]" />
            <span className="hidden sm:inline">{language === 'en' ? 'EN' : language === 'hi' ? 'हिंदी' : 'ಕನ್ನಡ'}</span>
            <ChevronDown className={`w-4 h-4 text-[#917953] transition-transform ${langMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {langMenuOpen && (
            <div className="absolute top-full right-0 mt-2 w-[160px] bg-[#ffffff] rounded-2xl shadow-xl border border-[#d9ddd4] py-2 z-50 overflow-hidden animate-fade-in">
              <ul role="listbox" aria-label={t('languageLabel')}>
                {[
                  { id: 'en', label: 'English', native: 'English' },
                  { id: 'hi', label: 'हिंदी (Hindi)', native: 'हिंदी' },
                  { id: 'kn', label: 'ಕನ್ನಡ (Kannada)', native: 'ಕನ್ನಡ' },
                ].map((lang) => (
                  <li key={lang.id}>
                    <button
                      onClick={() => { setLanguage(lang.id as any); setLangMenuOpen(false); }}
                      role="option"
                      aria-selected={language === lang.id}
                      className={`w-full px-3 py-2.5 text-left text-sm font-medium transition-colors flex items-center justify-between ${
                        language === lang.id
                          ? 'bg-[#e4ebe1] text-[#183d2b]'
                          : 'text-[#566259] hover:bg-[#f7f6f0]'
                      }`}
                    >
                      <span>{lang.label}</span>
                      {language === lang.id && <span className="w-1.5 h-1.5 rounded-full bg-[#347b4c] flex-shrink-0" />}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Settings */}
        <button
          onClick={onSettings}
          className="p-2.5 rounded-xl bg-[#ffffff] border border-[#d9ddd4] text-[#566259] hover:bg-[#f7f6f0] hover:border-[#917953]/50 transition-all cursor-pointer"
          aria-label={t('navSettings')}
        >
          <Settings className="w-5 h-5" />
        </button>

        {/* Profile */}
        <div className="relative" ref={profileMenuRef}>
          <button
            onClick={() => { setProfileMenuOpen(!profileMenuOpen); setFarmMenuOpen(false); setFieldMenuOpen(false); setLangMenuOpen(false); setNotificationsOpen(false); }}
            className="flex items-center gap-2 px-2 py-1.5 bg-[#ffffff] border border-[#d9ddd4] rounded-xl transition-all cursor-pointer"
            aria-expanded={profileMenuOpen}
            aria-haspopup="menu"
            aria-label={t('userMenuLabel')}
          >
            <div className="w-8 h-8 rounded-xl bg-[#183d2b] flex items-center justify-center text-sm font-bold text-[#e4d5a6] flex-shrink-0">
              {currentUser?.avatarUrl || getInitials(currentUser?.fullName || authUser?.fullName || 'Farmer')}
            </div>
            <span className="hidden sm:block text-sm font-semibold text-[#202a23] truncate max-w-[120px]">
              {currentUser?.fullName || authUser?.fullName || 'Farmer'}
            </span>
            <ChevronDown className={`w-4 h-4 text-[#917953] hidden sm:block transition-transform ${profileMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {profileMenuOpen && (
            <div className="absolute top-full right-0 mt-2 w-[260px] bg-[#ffffff] rounded-2xl shadow-xl border border-[#d9ddd4] z-50 overflow-hidden animate-fade-in">
              {/* User Info Header */}
              <div className="px-4 py-4 border-b border-[#d9ddd4]">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-[#183d2b] flex items-center justify-center text-xl font-bold text-[#e4d5a6] flex-shrink-0">
                    {currentUser?.avatarUrl || getInitials(currentUser?.fullName || authUser?.fullName || 'Farmer')}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-sm text-[#202a23] truncate">
                      {currentUser?.fullName || authUser?.fullName || 'Farmer'}
                    </p>
                    <p className="text-xs text-[#566259] truncate">
                      {currentUser?.email || authUser?.email || 'farmer@farmveda.com'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Menu Items */}
              <div className="py-1">
                <button
                  onClick={() => { setProfileMenuOpen(false); onNavigateTab('profile'); }}
                  className="w-full px-4 py-2.5 text-left text-sm font-medium text-[#202a23] hover:bg-[#f7f6f0] flex items-center gap-3 transition-colors"
                >
                  <User className="w-4 h-4 text-[#917953]" />
                  <span>{t('myProfile')}</span>
                </button>
                <button
                  onClick={() => { setProfileMenuOpen(false); onNavigateTab('settings'); }}
                  className="w-full px-4 py-2.5 text-left text-sm font-medium text-[#202a23] hover:bg-[#f7f6f0] flex items-center gap-3 transition-colors"
                >
                  <Settings className="w-4 h-4 text-[#917953]" />
                  <span>{t('accountSettings')}</span>
                </button>
              </div>

              <div className="border-t border-[#d9ddd4] mx-2" />

              <div className="py-1">
                <button
                  onClick={onLogout}
                  className="w-full px-4 py-2.5 text-left text-sm font-medium text-[#e5533b] hover:bg-[#fef2f2] flex items-center gap-3 transition-colors"
                >
                  <LogOut className="w-4 h-4 text-[#e5533b]" />
                  <span>{t('logout')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

function cn(...classes: (string | boolean | undefined | null)[]) {
  return classes.filter(Boolean).join(' ');
}