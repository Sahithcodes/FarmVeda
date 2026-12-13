import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { LayoutDashboard, Sprout, Radio, LineChart, Droplets, CloudSun, CalendarCheck, Lightbulb, User, Settings, MoreHorizontal } from 'lucide-react';

interface BottomNavigationProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
}

const navItems = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'farms', label: 'Farms', icon: Sprout },
  { id: 'sensors', label: 'Sensors', icon: Radio },
  { id: 'analytics', label: 'Analytics', icon: LineChart },
  { id: 'irrigation', label: 'Irrigation', icon: Droplets },
  { id: 'weather', label: 'Weather', icon: CloudSun },
  { id: 'schedule', label: 'Schedule', icon: CalendarCheck },
  { id: 'insights', label: 'Insights', icon: Lightbulb },
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const BottomNavigation: React.FC<BottomNavigationProps> = ({
  currentTab,
  onSelectTab,
}) => {
  const { t } = useLanguage();

  const visibleItems = [
    { id: 'dashboard', label: t('navDashboard'), icon: LayoutDashboard },
    { id: 'farms', label: t('navFarms'), icon: Sprout },
    { id: 'sensors', label: t('navSensors'), icon: Radio },
    { id: 'more', label: 'More', icon: MoreHorizontal },
  ];

  return (
    <nav className="bg-[#f7f6f0] border-t border-[#d9ddd4] px-2 py-2 safe-bottom">
      <div className="flex items-center justify-around max-w-[600px] mx-auto">
        {visibleItems.map((item) => {
          const isActive = currentTab === item.id;
          const Icon = item.icon;

          if (item.id === 'more') {
            return (
              <button
                key={item.id}
                onClick={() => {}}
                className={`flex flex-col items-center gap-1 px-3 py-2 rounded-xl transition-all min-w-[60px] ${
                  isActive
                    ? 'bg-[#347b4c]/10 text-[#347b4c]'
                    : 'text-[#917953] hover:text-[#202a23] hover:bg-[#e4ebe1]'
                }`}
              >
                <Icon className={`w-6 h-6 ${isActive ? 'text-[#347b4c]' : 'text-[#917953]'}`} strokeWidth={2.5} />
                <span className="text-[10px] font-semibold">{item.label}</span>
              </button>
            );
          }

          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center gap-1 px-3 py-2 rounded-xl transition-all min-w-[60px] ${
                isActive
                  ? 'bg-[#347b4c]/10 text-[#347b4c]'
                  : 'text-[#917953] hover:text-[#202a23] hover:bg-[#e4ebe1]'
              }`}
            >
              <Icon className={`w-6 h-6 ${isActive ? 'text-[#347b4c]' : 'text-[#917953]'}`} strokeWidth={2.5} />
              <span className="text-[10px] font-semibold">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};