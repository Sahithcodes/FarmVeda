import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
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
  Settings,
  Sprout,
  Droplets,
  LineChart,
  CloudSun,
  CalendarCheck,
  Lightbulb,
} from 'lucide-react';

interface NavigationRailProps {
  currentTab: string;
  onNavigateTab: (tab: string) => void;
  onOpenAssistant: () => void;
  currentUser: ReturnType<typeof useAuth>['currentUser'];
  onLogout: () => void;
}

export const NavigationRail: React.FC<NavigationRailProps> = ({
  currentTab,
  onNavigateTab,
  onOpenAssistant,
  currentUser,
  onLogout,
}) => {
  const { t } = useLanguage();

  const navItems = [
    { id: 'dashboard', label: t('navDashboard'), icon: LayoutDashboard },
    { id: 'calendar', label: t('navCalendar'), icon: Calendar },
    { id: 'messages', label: t('navMessages'), icon: MessageSquare },
    { id: 'tools', label: t('navTools'), icon: Wrench },
    { id: 'devices', label: t('navDevices'), icon: Radio },
  ];

  const bottomItems = [
    { id: 'help', label: t('navHelp'), icon: HelpCircle, onClick: () => {} },
    { id: 'profile', label: t('navProfile'), icon: User, onClick: () => onNavigateTab('profile') },
    { id: 'logout', label: t('logout'), icon: LogOut, onClick: onLogout },
  ];

  return (
    <aside className="fixed top-0 left-0 z-40 h-screen w-18 bg-[#183d2b] border-r border-[#202a23]/50 flex flex-col">
      {/* Logo / Brand */}
      <div className="flex items-center justify-center h-16 border-b border-[#202a23]/30 px-3">
        <a href="/" className="flex items-center gap-2" aria-label={t('farmHomeLabel')}>
          <div className="w-8 h-8 rounded-xl bg-[#183d2b] flex items-center justify-center">
            <Sprout className="w-5 h-5 text-[#e4ebe1]" strokeWidth={2} />
          </div>
          <span className="font-extrabold text-lg text-[#f7f6f0] tracking-tight">
            Farm<span className="text-[#347b4c]">Veda</span>
          </span>
        </a>
      </div>

      {/* Navigation Items */}
      <nav className="flex-1 px-2 py-4 space-y-1 overflow-y-auto" aria-label={t('mainNavigationLabel')}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;

          return (
            <button
              key={item.id}
              onClick={() => onNavigateTab(item.id)}
              className={`relative flex items-center justify-center w-12 h-12 rounded-2xl transition-all duration-200 cursor-pointer ${
                isActive
                  ? 'bg-[#347b4c]/20 text-[#347b4c] shadow-[0_0_0_1px] shadow-[#347b4c]/30'
                  : 'text-[#917953]/60 hover:bg-[#183d2b]/50 hover:text-[#e4ebe1]'
              }`}
              title={item.label}
              aria-label={item.label}
            >
              <Icon className="w-5 h-5 flex-shrink-0" strokeWidth={2} />
              {/* Active indicator dot */}
              {isActive && (
                <span className="absolute -right-1 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-[#347b4c] animate-pulse" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Divider */}
      <div className="px-4 border-t border-[#202a23]/30" />

      {/* Assistant Button */}
      <button
        onClick={onOpenAssistant}
        className="mx-4 mb-4 p-3 rounded-2xl bg-gradient-to-br from-[#347b4c] to-[#183d2b] text-[#f7f6f0] flex items-center gap-3 transition-all hover:from-[#347b4c]/90 hover:to-[#183d2b]/90 active:scale-[0.98] shadow-lg shadow-[#183d2b]/30"
        aria-label={t('openAssistantLabel')}
      >
        <div className="w-10 h-10 rounded-xl bg-[#f7f6f0]/10 flex items-center justify-center">
          <svg className="w-5 h-5 text-[#e4d5a6]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2z" />
            <path d="M12 6v6l4 2" />
          </svg>
        </div>
        <div className="flex-1 text-left">
          <p className="font-bold text-sm">Survam AI</p>
          <p className="text-[11px] opacity-70">{t('voiceAssistantLabel')}</p>
        </div>
      </button>

      {/* Bottom Items */}
      <div className="px-2 pb-4 space-y-1">
        {bottomItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;

          return (
            <button
              key={item.id}
              onClick={item.onClick}
              className={`relative flex items-center justify-center w-12 h-12 rounded-2xl transition-all duration-200 cursor-pointer ${
                isActive
                  ? 'bg-[#347b4c]/20 text-[#347b4c] shadow-[0_0_0_1px] shadow-[#347b4c]/30'
                  : 'text-[#917953]/60 hover:bg-[#183d2b]/50 hover:text-[#e4ebe1]'
              }`}
              title={item.label}
              aria-label={item.label}
            >
              <Icon className="w-5 h-5 flex-shrink-0" strokeWidth={2} />
            </button>
          );
        })}
      </div>
    </aside>
  );
};