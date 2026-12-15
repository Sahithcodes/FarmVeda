import React, { useMemo } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { Farm, Field, Sensor, SensorReading, IrrigationSchedule, DailyActivity, Recommendation } from '../../types';
import { TrendingUp, Target, Award, ChevronRight, AlertTriangle, CheckCircle2 } from 'lucide-react';

interface FarmPerformanceCardProps {
  farms: Farm[];
  fields: Field[];
  sensors: Sensor[];
  latestReading?: SensorReading;
  irrigationSchedule?: IrrigationSchedule;
  activities: DailyActivity[];
  backendMode: boolean;
}

export const FarmPerformanceCard: React.FC<FarmPerformanceCardProps> = ({
  farms,
  fields,
  sensors,
  latestReading,
  irrigationSchedule,
  activities,
  backendMode,
}) => {
  const { t, language } = useLanguage();

  const performanceData = useMemo(() => {
    if (backendMode) return null;

    // Calculate performance metrics based on actual data
    const totalFields = fields.length;
    const onlineSensors = sensors.filter((s) => s.status === 'online' || s.status === 'active').length;
    const totalSensors = sensors.length;
    const sensorHealth = totalSensors > 0 ? Math.round((onlineSensors / totalSensors) * 100) : 0;

    const moisture = latestReading?.moisturePercent ?? 68;
    const moistureScore = moisture >= 50 && moisture <= 75 ? 100 : moisture < 50 ? Math.max(40, Math.round(moisture * 1.5)) : Math.max(40, Math.round(100 - (moisture - 75) * 2));

    const completedActivities = activities.filter((a) => a.status === 'completed').length;
    const totalActivities = activities.length;
    const activityScore = totalActivities > 0 ? Math.round((completedActivities / totalActivities) * 100) : 75;

    const irrigationEfficiency = irrigationSchedule?.mode === 'auto' ? 85 : 65;

    const overallScore = Math.round(
      (sensorHealth * 0.25) +
      (moistureScore * 0.30) +
      (activityScore * 0.25) +
      (irrigationEfficiency * 0.20)
    );

    return {
      overallScore,
      sensorHealth,
      moistureScore,
      activityScore,
      irrigationEfficiency,
      dimensions: [
        { label: 'Sensor Health', value: sensorHealth, color: 'text-[#347b4c]', bg: 'bg-[#e4ebe1]' },
        { label: 'Moisture Management', value: moistureScore, color: 'text-[#347b4c]', bg: 'bg-[#e4ebe1]' },
        { label: 'Task Completion', value: activityScore, color: 'text-[#347b4c]', bg: 'bg-[#e4ebe1]' },
        { label: 'Irrigation Efficiency', value: irrigationEfficiency, color: 'text-[#347b4c]', bg: 'bg-[#e4ebe1]' },
      ],
    };
  }, [backendMode, fields, sensors, latestReading, irrigationSchedule, activities]);

  if (backendMode) {
    return (
      <div className="dashboard-card p-5">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-[#f4b740]/15 text-[#F4B740] flex items-center justify-center">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h3 className="card-title">{t('farmPerformanceScore')}</h3>
              <p className="card-subtitle">{t('overallHealthMetrics')}</p>
            </div>
          </div>
        </div>
        <div className="empty-state py-4">
          <div className="empty-state-icon bg-[#f4b740]/15 text-[#F4B740]">
            <Award className="w-6 h-6" />
          </div>
          <p className="empty-state-title">{t('performanceUnavailable')}</p>
          <p className="empty-state-message">
            {t('performanceUnavailableNote')}
          </p>
          <button className="empty-state-action text-[#347b4c] bg-transparent border border-[#347b4c] hover:bg-[#347b4c]/10 flex items-center gap-1 mx-auto">
            <span>{t('viewAnalyticsLabel')}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const { overallScore, dimensions } = performanceData!;

  return (
    <div className="dashboard-card dark p-5 relative overflow-hidden">
      <div className="absolute top-0 right-0 w-48 h-48 bg-[#347b4c]/10 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2E8B57] to-[#1F6B41] flex items-center justify-center shadow-inner">
              <Award className="w-5 h-5 text-[#F4B740]" />
            </div>
            <div>
              <h3 className="card-title text-[#f7f6f0]">{t('farmPerformanceScore')}</h3>
              <p className="card-subtitle text-[#e4d5a6]/70">{t('overallFarmHealthIndex')}</p>
            </div>
          </div>
        </div>

        {/* Main Score Donut */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 mb-6">
          {/* Donut Chart */}
          <div className="flex flex-col items-center justify-center p-4 rounded-2xl bg-[#0B1713] border border-[#244D3F]/60">
            <div className="relative w-32 h-32 flex items-center justify-center">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  className="text-[#0B1713]"
                  strokeWidth="9"
                  stroke="currentColor"
                  fill="transparent"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  className="text-[#64D995] transition-all duration-1000 ease-out"
                  strokeWidth="9"
                  strokeDasharray={251.2}
                  strokeDashoffset={251.2 - (251.2 * overallScore) / 100}
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="transparent"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-3xl font-black text-[#f7f6f0] tracking-tight">{overallScore}</span>
                <span className="text-[10px] font-bold text-[#A9BDB1] uppercase">{t('overallLabel')}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 mt-3">
              <TrendingUp className="w-4 h-4 text-[#64D995]" />
              <span className="text-xs font-bold text-[#64D995]">+8% {t('vsLastMonth')}</span>
            </div>
          </div>

          {/* Dimension Bars */}
          <div className="flex-1 space-y-3">
            {dimensions.map((dim, idx) => (
              <div key={dim.label} className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#64D995]" />
                    <span className="text-sm font-semibold text-[#f7f6f0]">{dim.label}</span>
                  </div>
                  <span className={`text-sm font-bold ${dim.color}`}>{dim.value}%</span>
                </div>
                <div className="w-full bg-[#0B1713] border border-[#244D3F]/40 h-2.5 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-1000 ease-out ${dim.bg}`}
                    style={{ width: `${dim.value}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-[#A9BDB1]">
                  <span>{idx < 2 ? 'Excellent' : idx === 2 ? 'Good' : 'Needs Attention'}</span>
                  <span className="text-[#64D995] font-bold">{t('target90Label')}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Quick Actions */}
        <div className="flex flex-wrap gap-2 pt-4 border-t border-[#244D3F]/30">
          <button className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-[#10251F] border border-[#244D3F] text-xs font-bold text-[#A9BDB1] hover:text-[#f7f6f0] hover:border-[#64D995]/50 transition-all flex items-center justify-center gap-1.5 cursor-pointer">
            <TrendingUp className="w-3.5 h-3.5 text-[#64D995]" />
            <span>{t('viewAnalyticsLabel')}</span>
          </button>
          <button className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-[#10251F] border border-[#244D3F] text-xs font-bold text-[#A9BDB1] hover:text-[#f7f6f0] hover:border-[#64D995]/50 transition-all flex items-center justify-center gap-1.5 cursor-pointer">
            <Target className="w-3.5 h-3.5 text-[#F4B740]" />
            <span>{t('setTargetsLabel')}</span>
          </button>
          <button className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-gradient-to-r from-[#2E8B57] to-[#1F6B41] hover:from-[#359d63] hover:to-[#247c4b] text-white text-xs font-bold cursor-pointer shadow-lg shadow-[#2E8B57]/30 transition-all flex items-center justify-center gap-1.5 active:scale-[0.98]">
            <ChevronRight className="w-3.5 h-3.5" />
            <span>{t('fullReportLabel')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
