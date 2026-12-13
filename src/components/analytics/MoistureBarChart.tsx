import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { SensorReading } from '../../types';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { Activity } from 'lucide-react';

interface MoistureBarChartProps {
  readingsHistory: SensorReading[];
  fieldName?: string;
}

export const MoistureBarChart: React.FC<MoistureBarChartProps> = ({
  readingsHistory,
  fieldName,
}) => {
  const { t, language } = useLanguage();

  const dailyData = React.useMemo(() => {
    const byDay: Record<string, { moisture: number[]; rainfall: number[] }> = {};
    readingsHistory.forEach((r) => {
      const d = new Date(r.timestamp);
      const dayKey = d.toISOString().split('T')[0];
      if (!byDay[dayKey]) byDay[dayKey] = { moisture: [], rainfall: [] };
      byDay[dayKey].moisture.push(r.moisturePercent);
      byDay[dayKey].rainfall.push(r.rainfallMm);
    });
    const now = Date.now();
    const last7Days: { name: string; moisture: number; rainfall: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * 86400000);
      const dayKey = d.toISOString().split('T')[0];
      const label = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const dayData = byDay[dayKey];
      const avgMoisture = dayData?.moisture.length
        ? Math.round(dayData.moisture.reduce((a, b) => a + b, 0) / dayData.moisture.length)
        : null;
      const totalRainfall = dayData?.rainfall.length
        ? Math.round(dayData.rainfall.reduce((a, b) => a + b, 0) * 10) / 10
        : 0;
      last7Days.push({ name: label, moisture: avgMoisture ?? 0, rainfall: totalRainfall });
    }
    return last7Days;
  }, [readingsHistory]);

  const hasData = dailyData.some((d) => d.moisture > 0 || d.rainfall > 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
            <Activity className="w-6 h-6 text-[#64D995]" />
            <span>{language === 'hi' ? '7-दिन का नमी चार्ट' : language === 'kn' ? '7 ದಿನದಿ ஈರக்க%' : '7-Day Moisture Chart'}</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
            {fieldName ? `Daily average soil moisture for ${fieldName}` : 'Daily average soil moisture over the past 7 days'}
          </p>
        </div>
        {!hasData && (
          <span className="px-2 py-1 rounded text-[10px] font-bold text-[#A9BDB1] bg-[#10251F] border border-[#244D3F]">
            No data available
          </span>
        )}
      </div>

      <div className="bg-[#17332A] rounded-3xl p-5 sm:p-6 shadow-xl border border-[#244D3F]">
        <div className="h-72 w-full">
          {!hasData ? (
            <div className="h-full flex items-center justify-center text-sm text-[#A9BDB1]">
              No moisture readings recorded for the past 7 days.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyData} margin={{ top: 20, right: 20, left: 10, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#244D3F" opacity={0.6} vertical={false} />
                <XAxis dataKey="name" stroke="#A9BDB1" fontSize={11} tickLine={false} tick={{ fill: '#A9BDB1' }} />
                <YAxis domain={[0, 100]} stroke="#A9BDB1" fontSize={11} tickLine={false} tick={{ fill: '#A9BDB1' }} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#10251F',
                    borderRadius: '12px',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                    border: '1px solid #244D3F',
                    fontSize: '12px',
                    color: '#F4F8F5',
                  }}
                  itemStyle={{ color: '#64D995' }}
                  formatter={(value: number) => `${value}%`}
                />
                <Legend verticalAlign="top" align="right" height={36} fill="#64D995" />
                <Bar dataKey="moisture" fill="#64D995" radius={[4, 4, 0, 0]} opacity={0.9} />
                <Bar dataKey="rainfall" fill="#F4B740" radius={[4, 4, 0, 0]} opacity={0.7} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="flex items-center gap-4 text-xs text-[#A9BDB1] mt-3">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#64D995] inline-block" />
            <span>Moisture %</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#F4B740] inline-block" />
            <span>Rainfall mm</span>
          </span>
        </div>
      </div>
    </div>
  );
};
