import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { SensorReading } from '../../types';
import { CloudRain, Clock, Droplets, AlertTriangle } from 'lucide-react';

interface RainSkipCardProps {
  readingsHistory: SensorReading[];
}

export const RainSkipCard: React.FC<RainSkipCardProps> = ({ readingsHistory }) => {
  const { language } = useLanguage();

  const rainDays = React.useMemo(() => {
    const byDay: Record<string, { rainfall: number[]; irrigated: boolean }> = {};
    readingsHistory.forEach((r) => {
      const d = new Date(r.timestamp);
      const dayKey = d.toISOString().split('T')[0];
      if (!byDay[dayKey]) byDay[dayKey] = { rainfall: [], irrigated: false };
      if (r.rainfallMm > 0) byDay[dayKey].rainfall.push(r.rainfallMm);
      if (r.irrigationActive) byDay[dayKey].irrigated = true;
    });
    const skips: { date: string; rainfall: number; skipped: boolean }[] = [];
    Object.entries(byDay).forEach(([day, data]) => {
      if (data.rainfall.length > 0) {
        const totalRain = data.rainfall.reduce((a, b) => a + b, 0);
        skips.push({
          date: day,
          rainfall: Math.round(totalRain * 10) / 10,
          skipped: !data.irrigated,
        });
      }
    });
    return skips.sort((a, b) => b.date.localeCompare(a.date));
  }, [readingsHistory]);

  const totalSkips = rainDays.filter((r) => r.skipped).length;
  const totalRainDays = rainDays.length;
  const totalRainMm = rainDays.reduce((sum, r) => sum + r.rainfall, 0);

  return (
    <div className="bg-[#17332A] rounded-3xl p-6 shadow-xl border border-[#244D3F] space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CloudRain className="w-5 h-5 text-[#64D995]" />
          <h3 className="font-extrabold text-base text-[#F4F8F5]">Rain-Skip Summary</h3>
        </div>
        <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-[#10251F] text-[#64D995] border border-[#244D3F]">
          {totalSkips} skip{totalSkips !== 1 ? 's' : ''}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Rain Days</p>
          <p className="text-2xl font-black text-[#F4F8F5] mt-1">{totalRainDays}</p>
        </div>
        <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Skipped</p>
          <p className="text-2xl font-black text-[#F4B740] mt-1">{totalSkips}</p>
        </div>
        <div className="bg-[#10251F]/50 rounded-2xl p-4 border border-[#244D3F]/50">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Rainfall</p>
          <p className="text-2xl font-black text-[#64D995] mt-1">{totalRainMm} mm</p>
        </div>
      </div>

      {rainDays.length === 0 ? (
        <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
          <Clock className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
          <p className="text-sm text-[#A9BDB1]">No rain days recorded. Rain-skip events appear when rainfall is detected and irrigation is automatically deferred.</p>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider mb-2">Recent Events</p>
          {rainDays.slice(0, 5).map((event) => (
            <div key={event.date} className="flex items-center justify-between bg-[#10251F]/50 rounded-xl p-3 border border-[#244D3F]/50">
              <div className="flex items-center gap-3">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${event.skipped ? 'bg-[#F4B740]/20 border-[#F4B740]/40' : 'bg-[#64D995]/20 border-[#64D995]/40'}`}>
                  {event.skipped ? <AlertTriangle className="w-4 h-4 text-[#F4B740]" /> : <Droplets className="w-4 h-4 text-[#64D995]" />}
                </div>
                <div>
                  <div className="text-xs font-bold text-[#F4F8F5]">{new Date(event.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</div>
                  <div className="text-[10px] text-[#A9BDB1]">{event.rainfall} mm rainfall</div>
                </div>
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${event.skipped ? 'text-[#F4B740] bg-[#F4B740]/20' : 'text-[#64D995] bg-[#64D995]/20'}`}>
                {event.skipped ? 'Irrigation Skipped' : 'Irrigated Despite Rain'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
