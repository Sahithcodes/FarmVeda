import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { Droplets, AlertCircle, CheckCircle, Clock, Sun, Thermometer } from 'lucide-react';

interface FieldMoistureStatusCardProps {
  fieldName: string;
  cropType?: string;
  moisturePercent: number | null;
  status?: 'healthy' | 'warning' | 'critical' | 'offline';
  onPress?: () => void;
}

const MOISTURE_STATUS: Record<'healthy' | 'warning' | 'critical' | 'offline', {
  labelKey: 'statusHealthy' | 'statusWarning' | 'statusCritical' | 'statusOffline';
  color: string;
  bg: string;
  border: string;
  icon: React.ElementType;
  iconColor: string;
}> = {
  healthy: {
    labelKey: 'statusHealthy',
    color: 'text-[#15803d]',
    bg: 'bg-[#15803d]/10',
    border: 'border-[#15803d]/30',
    icon: CheckCircle,
    iconColor: 'text-[#15803d]',
  },
  warning: {
    labelKey: 'statusWarning',
    color: 'text-[#b45309]',
    bg: 'bg-[#b45309]/10',
    border: 'border-[#b45309]/30',
    icon: Clock,
    iconColor: 'text-[#b45309]',
  },
  critical: {
    labelKey: 'statusCritical',
    color: 'text-[#dc2626]',
    bg: 'bg-[#dc2626]/10',
    border: 'border-[#dc2626]/30',
    icon: AlertCircle,
    iconColor: 'text-[#dc2626]',
  },
  offline: {
    labelKey: 'statusOffline',
    color: 'text-[#6b7280]',
    bg: 'bg-[#6b7280]/10',
    border: 'border-[#6b7280]/30',
    icon: Clock,
    iconColor: 'text-[#6b7280]',
  },
};

const moistureBand = (v: number | null): 'healthy' | 'warning' | 'critical' | 'offline' => {
  if (v == null) return 'offline';
  if (v < 45) return 'critical';
  if (v > 75) return 'warning';
  return 'healthy';
};

export const FieldMoistureStatusCard: React.FC<FieldMoistureStatusCardProps> = ({
  fieldName,
  cropType,
  moisturePercent,
  status: overrideStatus,
  onPress,
}) => {
  const { t } = useLanguage();
  const band = overrideStatus ?? moistureBand(moisturePercent);
  const style = MOISTURE_STATUS[band];
  const Icon = style.icon;
  const moistureText = moisturePercent == null ? '—' : `${moisturePercent.toFixed(0)}%`;

  return (
    <button
      onClick={onPress}
      role="button"
      aria-label={`${fieldName} soil moisture ${moistureText}, ${t(style.labelKey)}`}
      className={`min-h-[96px] rounded-3xl p-5 sm:p-6 border transition-all active:scale-[0.98] cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${style.bg} ${style.border}`}
    >
      <div className="flex items-center gap-3">
        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${style.bg} border ${style.border}`}>
          <Icon className={`w-6 h-6 ${style.iconColor}`} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#A9BDB1] mb-0.5">
            {fieldName}
          </p>
          {cropType && (
            <p className="text-[10px] text-[#64D995]/80 font-medium uppercase tracking-wider mb-1">
              {cropType}
            </p>
          )}
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-black text-[#F4F8F5] leading-none">{moistureText}</span>
            <span className="text-xs text-[#A9BDB1] align-top">moisture</span>
          </div>
          <p className={`text-xs font-bold ${style.color} mt-1.5 capitalize`}>
            {t(style.labelKey)}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3 sm:justify-end">
        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${style.bg} border ${style.border}`}>
          <Droplets className="w-4.5 h-4.5 ${style.iconColor}" />
        </div>
        <span className="text-[10px] font-bold text-[#A9BDB1]/70 uppercase tracking-wider">
          {t('statusOnline')}
        </span>
      </div>
    </button>
  );
};

export const FieldMoistureStatusCardFromReading: React.FC<{
  fieldName: string;
  cropType?: string;
  reading: { soilMoisture?: number | null; moisturePercent?: number | null } | null;
  onPress?: () => void;
}> = ({ fieldName, cropType, reading, onPress }) => {
  const moisture = reading?.soilMoisture ?? reading?.moisturePercent ?? null;
  return (
    <FieldMoistureStatusCard
      fieldName={fieldName}
      cropType={cropType}
      moisturePercent={moisture}
      onPress={onPress}
    />
  );
};
