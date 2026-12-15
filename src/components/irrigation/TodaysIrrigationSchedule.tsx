import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { Calendar, Clock, Droplets, AlertTriangle, CheckCircle2 } from 'lucide-react';

interface TodaysIrrigationSlot {
  id: string;
  time: string; // e.g. "06:00 AM"
  durationMinutes: number;
  status: 'upcoming' | 'active' | 'completed' | 'skipped';
  reason?: string;
  fieldName?: string;
}

interface TodaysIrrigationScheduleProps {
  slots: TodaysIrrigationSlot[];
  onPressSlot?: (slot: TodaysIrrigationSlot) => void;
  title?: string;
  subtitle?: string;
}

const SLOT_STYLE: Record<TodaysIrrigationSlot['status'], {
  labelKey: 'taskUpcoming' | 'taskCompleted' | 'taskMissed';
  color: string;
  bg: string;
  border: string;
  dot: string;
  icon: React.ElementType;
}> = {
  upcoming: {
    labelKey: 'taskUpcoming',
    color: 'text-[#F4B740]',
    bg: 'bg-[#F4B740]/10',
    border: 'border-[#F4B740]/30',
    dot: 'bg-[#F4B740]',
    icon: Clock,
  },
  active: {
    labelKey: 'taskCompleted',
    color: 'text-[#15803d]',
    bg: 'bg-[#15803d]/10',
    border: 'border-[#15803d]/30',
    dot: 'bg-[#15803d]',
    icon: Droplets,
  },
  completed: {
    labelKey: 'taskCompleted',
    color: 'text-[#15803d]',
    bg: 'bg-[#15803d]/10',
    border: 'border-[#15803d]/30',
    dot: 'bg-[#15803d]',
    icon: CheckCircle2,
  },
  skipped: {
    labelKey: 'taskMissed',
    color: 'text-[#dc2626]',
    bg: 'bg-[#dc2626]/10',
    border: 'border-[#dc2626]/30',
    dot: 'bg-[#dc2626]',
    icon: AlertTriangle,
  },
};

export const TodaysIrrigationSchedule: React.FC<TodaysIrrigationScheduleProps> = ({
  slots,
  onPressSlot,
  title,
  subtitle,
}) => {
  const { t } = useLanguage();

  const upcomingCount = slots.filter((s) => s.status === 'upcoming').length;
  const activeCount = slots.filter((s) => s.status === 'active').length;
  const totalDuration = slots.reduce((acc, s) => acc + (s.durationMinutes || 0), 0);

  const now = new Date();
  const currentTime = now.getHours() * 60 + now.getMinutes();
  const activeSlot = slots.find((s) => {
    const [h, m] = s.time.split(':').map(Number);
    const slotStart = h * 60 + m;
    const slotEnd = slotStart + (s.durationMinutes || 0);
    return currentTime >= slotStart && currentTime < slotEnd;
  });

  const formatTime = (time24: string) => {
    const [h, m] = time24.split(':').map(Number);
    if (h == null || m == null) return '--:--';
    const ampm = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 || 12;
    const displayM = String(m).padStart(2, '0');
    return `${displayH}:${displayM} ${ampm}`;
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
            <Calendar className="w-6 h-6 text-[#64D995]" />
            <span>{title || t('scheduleTitle')}</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
            {subtitle || t('scheduleSubtitle')}
          </p>
        </div>
      </div>

      {/* Today summary chips */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('taskUpcoming')}</p>
          <p className="text-2xl font-black text-[#F4B740] mt-1">{upcomingCount}</p>
        </div>
        <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('activeWordLabel')}</p>
          <p className="text-2xl font-black text-[#15803d] mt-1">{activeCount}</p>
        </div>
        <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('totalDurationLabel')}</p>
          <p className="text-2xl font-black text-[#64D995] mt-1">{totalDuration} {t('minutesWordLabel')}</p>
        </div>
      </div>

      {/* Icon-driven schedule cards */}
      <div className="space-y-3">
        {slots.length === 0 ? (
          <div className="bg-[#10251F] rounded-3xl p-10 sm:p-16 text-center border border-[#244D3F]">
            <Clock className="w-12 h-12 text-[#A9BDB1] mx-auto mb-4" />
            <p className="text-sm text-[#A9BDB1]">{t('noIrrigationSlotsTodayText')}</p>
          </div>
        ) : (
          slots.map((slot) => {
            const style = SLOT_STYLE[slot.status];
            const Icon = style.icon;
            const isActiveNow = slot.status === 'active';
            const timeLabel = formatTime(slot.time);

            return (
              <button
                key={slot.id}
                onClick={() => onPressSlot?.(slot)}
                role="button"
                aria-label={t('irrigationSlotAriaLabel', undefined, { time: timeLabel, minutes: slot.durationMinutes, status: t(style.labelKey) })}
                className={`min-h-[80px] rounded-3xl p-4 sm:p-5 border transition-all active:scale-[0.98] cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${style.bg} ${style.border} ${
                  isActiveNow ? 'shadow-lg shadow-[#15803d]/20 ring-1 ring-[#15803d]' : ''
                }`}
              >
                {/* Icon + time column */}
                <div className="flex items-center gap-3 sm:flex-none sm:flex-col sm:items-start">
                  <div className={`w-11 h-11 rounded-2xl flex items-center justify-center ${style.bg} border ${style.border} shrink-0`}>
                    <Icon className={`w-6 h-6 ${style.color}`} />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xl font-black text-[#F4F8F5] leading-none">
                      {timeLabel.split(' ')[0]}
                    </span>
                    <span className="text-[10px] font-bold {style.color} uppercase tracking-wider">
                      {timeLabel.split(' ')[1]}
                    </span>
                  </div>
                  <p className="text-[10px] font-bold text-[#A9BDB1] mt-1 sm:mt-0">
                    {slot.durationMinutes} {t('minutesWordLabel')}
                  </p>
                </div>

                {/* Status + reason column */}
                <div className="flex items-center justify-between w-full sm:w-full sm:justify-end gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full {style.dot}" />
                    <span className={`text-[10px] font-bold ${style.color} uppercase tracking-wider`}>
                      {t(style.labelKey)}
                    </span>
                  </div>
                  {slot.reason && (
                    <span className="text-[10px] text-[#A9BDB1]/70 italic max-w-xs sm:max-w-none truncate">
                      {slot.reason}
                    </span>
                  )}
                  <ChevronIcon />
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Active-now highlight banner */}
      {activeSlot && (
        <div className="bg-[#15803d]/10 border border-[#15803d]/30 rounded-2xl p-3 flex items-start gap-2">
          <Droplets className="w-4 h-4 text-[#15803d] flex-shrink-0 mt-0.5" />
          <p className="text-xs text-[#15803d] font-bold leading-relaxed">
            {activeSlot.fieldName
              ? t('irrigationActiveNowFieldText', undefined, { time: activeSlot.time, minutes: activeSlot.durationMinutes, field: activeSlot.fieldName })
              : t('irrigationActiveNowText', undefined, { time: activeSlot.time, minutes: activeSlot.durationMinutes })}
          </p>
        </div>
      )}
    </section>
  );
};

const ChevronIcon: React.FC = () => (
  <svg className="w-3.5 h-3.5 text-[#A9BDB1]/40" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
  </svg>
);
