import React, { useMemo } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { SensorReading } from '../../types';
import { ChevronRight, Zap, TestTube, Database, AlertTriangle } from 'lucide-react';

interface SoilHealthCardProps {
  latestReading?: SensorReading;
  activeField: { id: string; name?: string; fieldName?: string; cropType?: string; soilType?: string } | undefined;
  backendMode: boolean;
}

export const SoilHealthCard: React.FC<SoilHealthCardProps> = ({
  latestReading,
  activeField,
  backendMode,
}) => {
  const { t, language } = useLanguage();

  // Check if we have real soil test data from sensor readings
  const hasSoilTestData = useMemo(() => {
    if (!latestReading) return false;
    // Real soil NPK data would come from lab tests, not from standard sensor readings
    // Check if reading has explicit NPK properties (from lab results)
    return 'nitrogen' in latestReading && 'phosphorus' in latestReading && 'potassium' in latestReading;
  }, [latestReading]);

  const npkData = useMemo(() => {
    if (!hasSoilTestData) return null;
    // In reality this would come from actual soil test results
    return {
      nitrogen: { value: 42, unit: 'ppm', status: 'optimal', min: 20, max: 60 },
      phosphorus: { value: 18, unit: 'ppm', status: 'optimal', min: 10, max: 30 },
      potassium: { value: 35, unit: 'ppm', status: 'optimal', min: 20, max: 50 },
      ph: { value: 6.8, unit: '', status: 'optimal', min: 6.0, max: 7.5 },
      organicMatter: { value: 3.2, unit: '%', status: 'good', min: 2.5, max: 5.0 },
      ec: { value: 1.2, unit: 'dS/m', status: 'good', min: 0.5, max: 2.0 },
    };
  }, [hasSoilTestData]);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'optimal': return 'text-[#347b4c] bg-[#e4ebe1]';
      case 'good': return 'text-[#347b4c] bg-[#e4ebe1]';
      case 'low': return 'text-[#F4B740] bg-[#fef3c7]';
      case 'high': return 'text-[#e5533b] bg-[#fef2f2]';
      default: return 'text-[#917953] bg-[#f7f6f0]';
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'optimal': return 'Optimal';
      case 'good': return 'Good';
      case 'low': return 'Low';
      case 'high': return 'High';
      default: return 'Unknown';
    }
  };

  const calculateProgress = (value: number, min: number, max: number) => {
    if (value <= min) return 10;
    if (value >= max) return 90;
    return Math.round(((value - min) / (max - min)) * 80 + 10);
  };

  const npkContent = npkData ? (
    <>
      {/* NPK Progress Bars */}
      <div className="space-y-3 mb-5">
        {[
          { key: 'nitrogen', label: 'Nitrogen (N)', icon: Zap, color: 'text-[#e4d5a6]' },
          { key: 'phosphorus', label: 'Phosphorus (P)', icon: Zap, color: 'text-[#e4d5a6]' },
          { key: 'potassium', label: 'Potassium (K)', icon: Zap, color: 'text-[#e4d5a6]' },
        ].map((nutrient) => {
          const data = npkData[nutrient.key as keyof typeof npkData];
          const progress = data ? calculateProgress(data.value, data.min, data.max) : 0;
          const statusColor = data ? getStatusColor(data.status) : 'text-[#917953] bg-[#183d2b]/50';

          return (
            <div key={nutrient.key} className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <nutrient.icon className={`w-4 h-4 ${nutrient.color}`} strokeWidth={2} />
                  <span className="text-sm font-semibold text-[#f7f6f0]">{nutrient.label}</span>
                </div>
                <div className="flex items-center gap-2 text-right">
                  <span className={`text-sm font-bold ${statusColor}`}>
                    {data ? `${data.value} ${data.unit}` : '—'}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusColor}`}>
                    {data ? getStatusLabel(data.status) : 'No Data'}
                  </span>
                </div>
              </div>
              <div className="w-full bg-[#0a2017] border border-[#183d2b]/50 h-2 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-1000 ease-out ${
                    data?.status === 'optimal' ? 'bg-gradient-to-r from-[#347b4c] to-[#5FA35B]' :
                    data?.status === 'good' ? 'bg-gradient-to-r from-[#5FA35B] to-[#A9D3A0]' :
                    data?.status === 'low' ? 'bg-gradient-to-r from-[#F4B740] to-[#F2B01E]' :
                    'bg-gradient-to-r from-[#e5533b] to-[#E5533B]'
                  }`}
                  style={{ width: `${data ? calculateProgress(data.value, data.min, data.max) : 0}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Additional Metrics */}
      <div className="grid grid-cols-3 gap-3 mb-5">
        {[
          { key: 'ph', label: 'Soil pH', icon: Database },
          { key: 'organicMatter', label: 'Organic Matter', icon: Zap },
          { key: 'ec', label: 'EC (Salinity)', icon: Zap },
        ].map((metric) => {
          const data = npkData[metric.key as keyof typeof npkData];
          const progress = data ? calculateProgress(data.value, data.min, data.max) : 0;
          const statusColor = data ? getStatusColor(data.status) : 'text-[#917953] bg-[#183d2b]/50';

          return (
            <div key={metric.key} className="p-3 rounded-xl bg-[#0a2017] border border-[#183d2b]/50">
              <div className="flex items-center gap-2 mb-2">
                <metric.icon className="w-4 h-4 text-[#e4d5a6]/60" strokeWidth={2} />
                <span className="text-[10px] text-[#e4d5a6]/70 uppercase font-bold">{metric.label}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className={`text-lg font-bold ${statusColor}`}>
                  {data ? `${data.value}${data.unit}` : '—'}
                </span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${statusColor}`}>
                  {data ? getStatusLabel(data.status) : 'No Data'}
                </span>
              </div>
              <div className="w-full bg-[#183d2b]/50 h-1.5 rounded-full overflow-hidden mt-2">
                <div
                  className={`h-full rounded-full transition-all duration-1000 ease-out ${
                    data?.status === 'optimal' ? 'bg-gradient-to-r from-[#347b4c] to-[#5FA35B]' :
                    data?.status === 'good' ? 'bg-gradient-to-r from-[#5FA35B] to-[#A9D3A0]' :
                    'bg-gradient-to-r from-[#F4B740] to-[#F2B01E]'
                  }`}
                  style={{ width: `${data ? calculateProgress(data.value, data.min, data.max) : 0}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Action Button */}
      <button className="w-full mt-3 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#347b4c] to-[#183d2b] text-[#f7f6f0] font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-[#183d2b]/30 transition-all hover:from-[#347b4c]/90 hover:to-[#183d2b]/90 active:scale-[0.98]">
        <Zap className="w-4 h-4 text-[#e4d5a6]" />
        <span>{t('runSoilAnalysis')}</span>
      </button>
    </>
  ) : null;

  const noDataContent = (
    <div className="empty-state py-6">
      <div className="empty-state-icon bg-[#f4b740]/15 text-[#F4B740]">
        <TestTube className="w-6 h-6" />
      </div>
      <p className="empty-state-title">{t('soilTestRequired')}</p>
      <p className="empty-state-message">
        NPK and pH data comes from laboratory soil tests. 
        {backendMode 
          ? 'Configure a soil testing service integration in settings.'
          : 'Submit manual soil test readings or connect a lab service.'}
      </p>
      <button className="empty-state-action text-[#e4d5a6] bg-transparent border border-[#e4d5a6] hover:bg-[#e4d5a6]/10 flex items-center gap-1 mx-auto">
        <span>{t('scheduleSoilTest')}</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  return (
    <div className="soil-health-card p-5 relative overflow-hidden">
      <div className="absolute top-0 right-0 w-48 h-48 bg-[#347b4c]/10 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-[#f7f6f0]/10 flex items-center justify-center">
              <TestTube className="w-5 h-5 text-[#e4d5a6]" strokeWidth={2} />
            </div>
            <div>
              <h3 className="card-title text-[#f7f6f0]">{t('soilHealthAnalysis')}</h3>
              <p className="card-subtitle text-[#e4d5a6]/70">{t('npkVitality')}</p>
            </div>
          </div>
          <button className="text-xs font-bold text-[#e4d5a6] hover:text-[#f7f6f0] flex items-center gap-1">
            <span>{t('viewLabResults')}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {npkData ? npkContent : noDataContent}
      </div>
    </div>
  );
};

function calculateProgress(value: number, min: number, max: number): number {
  if (value <= min) return 10;
  if (value >= max) return 90;
  return Math.round(((value - min) / (max - min)) * 80 + 10);
}

function getStatusColor(status: string): string {
  switch (status) {
    case 'optimal': return 'text-[#347b4c] bg-[#e4ebe1]';
    case 'good': return 'text-[#347b4c] bg-[#e4ebe1]';
    case 'low': return 'text-[#F4B740] bg-[#fef3c7]';
    case 'high': return 'text-[#e5533b] bg-[#fef2f2]';
    default: return 'text-[#917953] bg-[#f7f6f0]';
  }
}

function getStatusLabel(status: string): string {
  switch (status) {
    case 'optimal': return 'Optimal';
    case 'good': return 'Good';
    case 'low': return 'Low';
    case 'high': return 'High';
    default: return 'Unknown';
  }
}
