import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import type { TranslationKey } from '../../i18n/translations';
import { useAuth } from '../../context/AuthContext';
import {
  LayoutDashboard,
  Sprout,
  Radio,
  LineChart,
  Droplets,
  CloudSun,
  CalendarCheck,
  Lightbulb,
  Settings,
  ChevronLeft,
  ChevronRight,
  User,
  LogOut,
  Bell,
} from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

const GROUP_LABEL_KEYS: Record<string, TranslationKey> = {
  today: 'today',
  field: 'navGroupFieldLabel',
  understand: 'navGroupUnderstandLabel',
  account: 'navGroupAccountLabel',
};

const GROUPS = [
  {
    id: 'today',
    items: ['dashboard', 'alerts', 'schedule'],
  },
  {
    id: 'field',
    items: ['farms', 'sensors', 'irrigation', 'weather'],
  },
  {
    id: 'understand',
    items: ['analytics', 'insights'],
  },
  {
    id: 'account',
    items: ['profile', 'settings'],
  },
];

const ITEM_META = {
  dashboard: { labelKey: 'navDashboard', icon: LayoutDashboard },
  farms: { labelKey: 'navFarms', icon: Sprout },
  sensors: { labelKey: 'navSensors', icon: Radio },
  analytics: { labelKey: 'navAnalytics', icon: LineChart },
  irrigation: { labelKey: 'navIrrigation', icon: Droplets },
  weather: { labelKey: 'navWeather', icon: CloudSun },
  schedule: { labelKey: 'navSchedule', icon: CalendarCheck },
  insights: { labelKey: 'navInsights', icon: Lightbulb },
  profile: { labelKey: 'navProfile', icon: User },
  settings: { labelKey: 'navSettings', icon: Settings },
  alerts: { labelKey: 'navAlerts', icon: Bell },
} as const;

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  collapsed,
  onToggleCollapsed,
}) => {
  const { t } = useLanguage();
  const { currentUser, logout } = useAuth();

  const getItem = (id: string) => {
    const meta = ITEM_META[id as keyof typeof ITEM_META];
    return {
      id,
      label: t(meta.labelKey),
      Icon: meta.icon,
    };
  };

  return (
    <aside
      className={`fv-sidebar hidden md:flex flex-col border-r border-white/20 transition-all duration-300 select-none shadow-xl shadow-black/20 z-20 ${collapsed ? 'w-20 collapsed' : 'w-64'}`}
    >
      {/* Toggle button */}
      <div className="p-3 flex justify-end border-b border-white/30">
        <button
          onClick={onToggleCollapsed}
          className="p-1.5 rounded-xl text-white/80 hover:bg-white/20 hover:text-white transition-colors"
          title={collapsed ? t('expandSidebarLabel') : t('collapseWordLabel')}
        >
          {collapsed ? (
            <ChevronRight className="w-5 h-5 text-[#A7F3D0]" />
          ) : (
            <div className="flex items-center gap-1 text-xs font-semibold text-white/80">
              <ChevronLeft className="w-4 h-4 text-[#A7F3D0]" />
              <span className="fv-wrap">{t('collapseWordLabel')}</span>
            </div>
          )}
        </button>
      </div>

      {/* Nav List */}
      <nav className="flex-1 px-3 py-3 overflow-y-auto min-h-0">
        {GROUPS.map((group) => (
          <div key={group.id} className="mb-2">
            {!collapsed && (
              <span className="fv-group-label">{t(GROUP_LABEL_KEYS[group.id])}</span>
            )}
            {group.items.map((id) => {
              const item = getItem(id);
              const Icon = item.Icon;
              const isActive = currentTab === item.id;

              return (
                <button
                  key={id}
                  onClick={() => onSelectTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-all min-h-[44px] cursor-pointer relative ${isActive ? 'fv-sidebar-item-active text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}
                  title={collapsed ? item.label : undefined}
                >
                  <Icon
                    className={`w-5 h-5 flex-shrink-0 transition-colors ${isActive ? 'text-[#A7F3D0]' : 'text-white/60'}`}
                  />
                  {!collapsed && (
                    <span className="truncate fv-wrap leading-tight">{item.label}</span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Section - Compact User Row & Slim Status */}
      <div className="border-t border-white/30 p-3 space-y-2 flex-shrink-0">
        {currentUser && (
          <div className="flex items-center gap-2.5 min-h-[44px]">
            <button
              onClick={() => onSelectTab('profile')}
              className="flex items-center gap-2 p-1.5 rounded-xl bg-white/10 border border-white/20 hover:bg-white/15 hover:opacity-80 transition-all cursor-pointer text-left flex-1 min-w-0 min-h-[40px]"
              aria-label={currentUser.fullName}
            >
              <div className="w-7 h-7 rounded-xl bg-white/20 border border-white/30 flex items-center justify-center text-sm flex-shrink-0">
                {currentUser.avatarUrl || '🌾'}
              </div>
              <span className="text-xs font-semibold text-white truncate">{currentUser.fullName}</span>
            </button>
            <button
              onClick={logout}
              className="p-1.5 rounded-xl text-white/70 hover:text-[#FCA5A5] hover:bg-red-500/20 transition-colors cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center flex-shrink-0"
              title={t('logout')}
              aria-label={t('logout')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
        {/* Slim one-line app status */}
        {!collapsed && (
          <div className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-center">
            <p className="text-[9px] font-semibold text-[#A7F3D0] flex items-center justify-center gap-1">
              <span className="w-1 h-1 rounded-full bg-[#64D995]" />
              {t('sidebarLocalStatusText')}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
};
