import React, { useMemo } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { localizedActivity } from '../../i18n/seedText';
import { TranslationKey } from '../../i18n/translations';
import { DailyActivity, Field } from '../../types';
import { ChevronRight, Clock, CheckCircle2, AlertTriangle, Droplets, Sun, CloudRain, Sprout, Wrench, MoreHorizontal, MapPin, Plus } from 'lucide-react';

interface TodayActivitiesProps {
  activities: DailyActivity[];
  activeField: Field | undefined;
  onUpdateActivity: (act: DailyActivity) => void;
  onNavigateTab: (tab: string) => void;
}

export const TodayActivities: React.FC<TodayActivitiesProps> = ({
  activities,
  activeField,
  onUpdateActivity,
  onNavigateTab,
}) => {
  const { t, language } = useLanguage();

  const sortedActivities = useMemo(() => {
    return [...activities].sort((a, b) => a.time24.localeCompare(b.time24));
  }, [activities]);

  const upcomingActivities = sortedActivities.filter((a) => a.status === 'upcoming');
  const completedActivities = sortedActivities.filter((a) => a.status === 'completed');

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case 'irrigation': return <Droplets className="w-4 h-4 text-[#347b4c]" />;
      case 'weather': return <CloudRain className="w-4 h-4 text-sky-400" />;
      case 'monitoring': return <Sun className="w-4 h-4 text-[#F4B740]" />;
      case 'fieldwork': return <Sprout className="w-4 h-4 text-[#347b4c]" />;
      default: return <Wrench className="w-4 h-4 text-[#917953]" />;
    }
  };

  const getStatusConfig = (status: string) => {
    switch (status) {
      case 'completed':
        return { bg: 'bg-[#e4ebe1]', text: 'text-[#347b4c]', border: 'border-[#e4ebe1]', icon: CheckCircle2, labelKey: 'completedWordLabel' as TranslationKey };
      case 'upcoming':
        return { bg: 'bg-[#fef3c7]', text: 'text-[#F4B740]', border: 'border-[#fef3c7]', icon: Clock, labelKey: 'taskUpcoming' as TranslationKey };
      case 'missed':
        return { bg: 'bg-[#fef2f2]', text: 'text-[#e5533b]', border: 'border-[#fef2f2]', icon: AlertTriangle, labelKey: 'missedWordLabel' as TranslationKey };
      default:
        return { bg: 'bg-[#f7f6f0]', text: 'text-[#917953]', border: 'border-[#d9ddd4]', icon: Clock, labelKey: 'scheduledWordLabel' as TranslationKey };
    }
  };

  const formatTime = (time24: string) => {
    const [hours, minutes] = time24.split(':');
    const hour = parseInt(hours, 10);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const hour12 = hour % 12 || 12;
    return `${hour12}:${minutes} ${ampm}`;
  };

  if (activities.length === 0) {
    return (
      <div className="dashboard-card p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-[#f4b740]/15 text-[#F4B740] flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="card-title">{t('todaysSchedule')}</h3>
              <p className="card-subtitle">{t('noActivitiesScheduled')}</p>
            </div>
          </div>
        </div>
        <div className="empty-state py-4">
          <div className="empty-state-icon bg-[#f4b740]/15 text-[#F4B740]">
            <Clock className="w-8 h-8" />
          </div>
          <p className="empty-state-title">{t('noActivitiesToday')}</p>
          <p className="empty-state-message">
            {t('addTasksHint')}
          </p>
          <button
            onClick={() => onNavigateTab('schedule')}
            className="empty-state-action"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
            <span>{t('addNewTask')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-card p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="w-10 h-10 rounded-xl bg-[#F4B740]/15 text-[#F4B740] flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h3 className="card-title">{t('todaysSchedule')}</h3>
            <p className="card-subtitle">
              {activities.length} {activities.length === 1 ? 'activity' : 'activities'} planned
            </p>
          </div>
        </div>
        <button
          onClick={() => onNavigateTab('schedule')}
          className="text-xs font-bold text-[#347b4c] hover:text-[#183d2b] flex items-center gap-1"
        >
          <span>{t('viewAllLabel')}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-3 max-h-[400px] overflow-y-auto pr-1">
        {sortedActivities.map((activity, index) => {
          const statusConfig = getStatusConfig(activity.status);
          const activityText = localizedActivity(activity, t);
          const categoryLabelKey: Record<string, TranslationKey> = {
            monitoring: 'categoryMonitoringLabel',
            irrigation: 'categoryIrrigationLabel',
            weather: 'categoryWeatherLabel',
            fieldwork: 'categoryFieldworkLabel',
          };
          const StatusIcon = statusConfig.icon;
          const isLast = index === sortedActivities.length - 1;

          return (
            <div
              key={activity.id}
              className={'relative flex items-start gap-3 p-3 rounded-xl ' + statusConfig.bg + ' border ' + statusConfig.border + ' transition-all hover:shadow-sm ' +
                (activity.status === 'upcoming' ? 'ring-1 ring-[#F4B740]/30' : '')
              }
            >
              {/* Time & Status */}
              <div className="flex-shrink-0 flex flex-col items-center min-w-[70px]">
                <div className={'flex items-center justify-center w-8 h-8 rounded-xl ' + statusConfig.bg + ' ' + statusConfig.text + ' ' + statusConfig.border + ' flex-shrink-0'}>
                  <statusConfig.icon className="w-4 h-4" />
                </div>
                <span className={'text-[10px] font-bold mt-1 ' + statusConfig.text}>{t(statusConfig.labelKey)}</span>
              </div>

              {/* Activity Content */}
              <div className="flex-1 min-w-0 ml-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-bold text-sm text-[#202a23] truncate">{activityText.title}</span>
                      <span className={'px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ' +
                        (activity.status === 'completed' ? 'bg-[#e4ebe1] text-[#347b4c]' : activity.status === 'upcoming' ? 'bg-[#fef3c7] text-[#F4B740]' : 'bg-[#fef2f2] text-[#e5533b]')
                      }>
                        {categoryLabelKey[activity.category] ? t(categoryLabelKey[activity.category]) : activity.category}
                      </span>
                    </div>
                    <p className="text-xs text-[#917953] truncate">{activityText.description}</p>
                    <div className="flex items-center gap-3 mt-2 text-[10px] text-[#917953]">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatTime(activity.time24)}
                      </span>
                      {activity.fieldId && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          <span className="truncate max-w-[120px]">{t('fieldLabel')}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {activity.status === 'upcoming' && (
                      <button
                        onClick={(e) => { e.stopPropagation(); onUpdateActivity({ ...activity, status: 'completed' }); }}
                        className="p-1.5 rounded-xl bg-[#347b4c] text-white hover:bg-[#2E8B57] transition-colors cursor-pointer"
                        title={t('markCompleteTitle')}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button className="p-1.5 rounded-xl text-[#917953] hover:bg-[#f7f6f0] hover:text-[#202a23] transition-colors cursor-pointer" title={t('moreOptionsLabel')}>
                      <MoreHorizontal className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Timeline connector */}
                {!isLast && (
                  <div className="absolute left-[32px] top-[36px] bottom-0 w-0.5 bg-[#d9ddd4]/50" />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* View All Button */}
      <div className="mt-4 text-center">
        <button
          onClick={() => onNavigateTab('schedule')}
          className="text-sm font-bold text-[#347b4c] hover:text-[#183d2b] flex items-center gap-1 mx-auto"
        >
          <span>{t('viewFullSchedule')}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
