import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { weatherService } from '../../services/weatherService';
import { apiClient, ApiError } from '../../services/apiClient';
import {
  CloudSun,
  CloudRain,
  Cloud,
  Wind,
  Droplets,
  Thermometer,
  ShieldAlert,
  Sprout,
} from 'lucide-react';
import { ComposedChart, Area, Line, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, CartesianGrid } from 'recharts';
import { formatLocaleDay, formatLocaleTime } from '../../utils/localeFormat';
import type { TranslationKey } from '../../i18n/translations';

const WEATHER_EMOJI: Record<string, { emoji: string; color: string }> = {
  clear: { emoji: '☀️', color: '#F4B740' },
  partlyCloudy: { emoji: '⛅', color: '#917953' },
  cloudy: { emoji: '☁️', color: '#A9BDB1' },
  drizzle: { emoji: '🌦️', color: '#64D995' },
  rain: { emoji: '🌧️', color: '#4F9BD3' },
  thunderstorm: { emoji: '⛈️', color: '#8B5CF6' },
  fog: { emoji: '🌫️', color: '#CBD5E1' },
  snow: { emoji: '❄️', color: '#E2E8F0' },
};

type WeatherT = (key: TranslationKey, fallback?: string, params?: Record<string, string | number>) => string;

function weatherConditionLabel(condition: string, t: WeatherT): string {
  switch (condition) {
    case 'clear': return t('weatherClear');
    case 'partlyCloudy': return t('weatherPartlyCloudy');
    case 'cloudy': return t('weatherCloudy');
    case 'drizzle': return t('weatherDrizzle');
    case 'rain': return t('weatherRain');
    case 'thunderstorm': return t('weatherThunderstorm');
    case 'fog': return t('weatherFog');
    case 'snow': return t('weatherSnow');
    default: return t('weatherCloudy');
  }
}

interface WeatherChartDay {
  name: string;
  fullDay: string;
  emoji: string;
  high: number | null;
  low: number | null;
  rangeDiff: number | null;
  rainChance: number | null;
  rainMm: number | null;
}

function DayTick(props: any) {
  const { x, y, payload } = props;
  const emoji = payload?.payload?.emoji || '';
  const label = String(payload?.value || '');
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={10} textAnchor="middle" fontSize={16}>{emoji}</text>
      <text x={0} y={28} textAnchor="middle" fontSize={13} fill="#E8F0E9" fontWeight={600}>{label}</text>
    </g>
  );
}

function WeatherComboTooltip({ active, payload, t }: any) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload as WeatherChartDay | undefined;
  if (!d) return null;
  return (
    <div className="bg-[#0B1713] border border-[#244D3F] rounded-xl px-3 py-2 text-xs text-[#F4F8F5] shadow-xl">
      <p className="font-bold mb-1">{d.fullDay}</p>
      <p>{t('tempHighLabel')}: {d.high != null ? `${d.high}°C` : '—'}</p>
      <p>{t('tempLowLabel')}: {d.low != null ? `${d.low}°C` : '—'}</p>
      <p>{t('chanceColumnLabel')}: {d.rainChance != null ? `${d.rainChance}%` : '—'}</p>
      <p>{t('rainAmountLabel')}: {d.rainMm != null ? `${d.rainMm} mm` : '—'}</p>
    </div>
  );
}

const WeatherComboChart: React.FC<{ data: WeatherChartDay[]; t: WeatherT }> = ({ data, t }) => (
  <div>
    <div className="bg-[#17332A] rounded-3xl p-3 sm:p-4 border border-[#244D3F] h-[330px] sm:h-[350px]" role="img" aria-label={t('weatherTableCaption')}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 6, left: 0, bottom: 4 }}>
          <defs>
            <linearGradient id="tempRangeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#F4B740" stopOpacity={0.45} />
              <stop offset="95%" stopColor="#64D995" stopOpacity={0.45} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#244D3F" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: '#244D3F' }} tick={<DayTick />} height={44} interval={0} />
          <YAxis yAxisId="temp" orientation="left" domain={['dataMin - 2', 'dataMax + 2']} tickLine={false} axisLine={false} tick={{ fill: '#E8F0E9', fontSize: 13 }} width={44}
            label={{ value: t('tempAxisLabel'), angle: -90, position: 'insideLeft', fill: '#E8F0E9', fontSize: 13, fontWeight: 700 }} />
          <YAxis yAxisId="rain" orientation="right" domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: '#BFE3F7', fontSize: 13 }} width={44} tickFormatter={(v: number) => `${v}%`}
            label={{ value: t('rainAxisLabel'), angle: 90, position: 'insideRight', fill: '#BFE3F7', fontSize: 13, fontWeight: 700 }} />
          <Tooltip content={<WeatherComboTooltip t={t} />} cursor={{ stroke: '#64D995', strokeOpacity: 0.4 }} />
          <Legend wrapperStyle={{ color: '#E8F0E9', fontSize: 13 }} formatter={(value: string) => <span style={{ color: '#E8F0E9' }}>{value}</span>} />
          <Bar yAxisId="rain" dataKey="rainChance" name={t('chanceColumnLabel')} fill="#4F9BD3" fillOpacity={0.55} radius={[4, 4, 0, 0]} maxBarSize={36} />
          <Area yAxisId="temp" dataKey="low" stackId="tempBand" stroke="none" fill="transparent" legendType="none" name={t('tempRangeLabel')} />
          <Area yAxisId="temp" dataKey="rangeDiff" stackId="tempBand" stroke="none" fill="url(#tempRangeGrad)" legendType="none" name={t('tempRangeLabel')} />
          <Line yAxisId="temp" type="monotone" dataKey="high" name={t('tempHighLabel')} stroke="#F4B740" strokeWidth={3} dot={{ r: 4, fill: '#F4B740' }} />
          <Line yAxisId="temp" type="monotone" dataKey="low" name={t('tempLowLabel')} stroke="#64D995" strokeWidth={3} dot={{ r: 4, fill: '#64D995' }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    <p className="text-[11px] text-[#A9BDB1] mt-2 font-medium">{t('chartLegend')}</p>
    <table className="sr-only">
      <caption>{t('weatherTableCaption')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('dayColumnLabel')}</th>
          <th scope="col">{t('tempHighLabel')} (°C)</th>
          <th scope="col">{t('tempLowLabel')} (°C)</th>
          <th scope="col">{t('chanceColumnLabel')} (%)</th>
          <th scope="col">{t('rainAmountLabel')}</th>
        </tr>
      </thead>
      <tbody>
        {data.map((d) => (
          <tr key={d.fullDay}>
            <th scope="row">{d.fullDay}</th>
            <td>{d.high ?? '—'}</td>
            <td>{d.low ?? '—'}</td>
            <td>{d.rainChance ?? '—'}</td>
            <td>{d.rainMm ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

interface HourlyPoint {
  label: string;
  temperature: number | null;
  rainChance: number | null;
  rainMm: number | null;
}

function HourlyTooltip({ active, payload, t }: any) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload as HourlyPoint | undefined;
  if (!d) return null;
  return (
    <div className="bg-[#0B1713] border border-[#244D3F] rounded-xl px-3 py-2 text-xs text-[#F4F8F5] shadow-xl">
      <p className="font-bold mb-1">{d.label}</p>
      <p>{t('metricTemperature')}: {d.temperature != null ? `${d.temperature}°C` : '—'}</p>
      <p>{t('chanceColumnLabel')}: {d.rainChance != null ? `${d.rainChance}%` : '—'}</p>
      <p>{t('rainAmountLabel')}: {d.rainMm != null ? `${d.rainMm} mm` : '—'}</p>
    </div>
  );
}

function WeatherIcon({ condition, isNight, size = 'w-6 h-6' }: { condition: string; isNight?: boolean; size?: string }) {
  const info = WEATHER_EMOJI[condition] || WEATHER_EMOJI.clear;
  let emoji = info.emoji;
  if (isNight && condition === 'clear') emoji = '🌙';
  return <span className={`${size} text-[${info.color}]`}>{emoji}</span>;
}

function conditionFromProvider(provider: string, data: any): string {
  if (!data) return 'cloudy';
  const desc = String(data.description || data.weatherDescription || data.weatherCodeMax || '').toLowerCase();
  const main = String(data.main || data.weather?.[0]?.main || '').toLowerCase();
  const combined = `${main} ${desc}`;
  if (combined.includes('thunderstorm') || combined.includes('thunder')) return 'thunderstorm';
  if (combined.includes('snow')) return 'snow';
  if (combined.includes('fog') || combined.includes('mist') || combined.includes('haze')) return 'fog';
  if (combined.includes('rain') || combined.includes('drizzle')) {
    if (combined.includes('drizzle') || combined.includes('light rain')) return 'drizzle';
    return 'rain';
  }
  if (combined.includes('cloud') || combined.includes('overcast') || combined.includes('broken')) return 'cloudy';
  if (combined.includes('partly') || combined.includes('scattered')) return 'partlyCloudy';
  if (combined.includes('clear') || combined.includes('sunny')) return 'clear';
  return 'cloudy';
}

function conditionFromCode(cond: string): string {
  const c = String(cond).toLowerCase();
  if (c.includes('thunderstorm') || c.includes('thunder')) return 'thunderstorm';
  if (c.includes('snow')) return 'snow';
  if (c.includes('fog') || c.includes('mist')) return 'fog';
  if (c.includes('drizzle') || c.includes('light rain')) return 'drizzle';
  if (c.includes('rain')) return 'rain';
  if (c.includes('cloud') || c.includes('overcast')) return 'cloudy';
  if (c.includes('partly') || c.includes('scattered')) return 'partlyCloudy';
  if (c.includes('clear') || c.includes('sunny')) return 'clear';
  return 'cloudy';
}

export const WeatherOverview: React.FC<{ farmId?: string }> = ({ farmId }) => {
  const { t, language } = useLanguage();
  const [backendWeather, setBackendWeather] = useState<{current?: unknown; forecast?: unknown; error?: string; loading: boolean}>({loading: true});
  const [rainSkipThreshold, setRainSkipThreshold] = useState<number>(5);

  const isNight = () => {
    const h = new Date().getHours();
    return h < 6 || h >= 18;
  };

  useEffect(() => {
    if (!apiClient.configured) return;
    if (!farmId) { setBackendWeather({loading:false,error:'__wxNoFarm__'}); return; }
    const controller = new AbortController();
    setBackendWeather({loading:true});
    Promise.all([
      apiClient.request<unknown>(`/weather/current?farm_id=${encodeURIComponent(farmId)}`, {}, controller.signal),
      apiClient.request<unknown>(`/weather/forecast?farm_id=${encodeURIComponent(farmId)}&days=5`, {}, controller.signal),
    ]).then(([current, forecast]) => setBackendWeather({current,forecast,loading:false}))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const status = error instanceof ApiError ? error.status : -1;
        setBackendWeather({loading:false,error:status === 503 ? '__wx503__' : '__wxGeneric__'});
      });
    return () => controller.abort();
  }, [farmId]);

  if (apiClient.configured) {
    const currentEnvelope = backendWeather.current as any;
    const currentData = currentEnvelope?.data;
    const forecastData = (backendWeather.forecast as any)?.data;
    const currentValues = currentEnvelope?.provider === 'openweathermap' && currentData?.main ? {
      temperature: currentData.main.temp, humidity: currentData.main.humidity,
      windKmh: typeof currentData.wind?.speed === 'number' ? Math.round(currentData.wind.speed * 3.6) : null,
      description: currentData.weather?.[0]?.description,
      condition: conditionFromProvider(currentEnvelope.provider, currentData.weather?.[0]),
      isNight: isNight(),
    } : currentEnvelope?.provider === 'tomorrow' ? {
      temperature: currentData?.data?.values?.temperature,
      humidity: currentData?.data?.values?.humidity,
      windKmh: typeof currentData?.data?.values?.windSpeed === 'number' ? Math.round(currentData.data.values.windSpeed * 3.6) : null,
      description: String(currentData?.data?.values?.weatherCode),
      condition: conditionFromCode(String(currentData?.data?.values?.weatherCode)),
      isNight: isNight(),
    } : undefined;

    let forecastRows: any[] = [];
    if (currentEnvelope?.provider === 'openweathermap' && Array.isArray(forecastData?.list)) {
      forecastRows = forecastData.list.map((row: any) => ({
        date: row.dt_txt.slice(0, 10),
        datetime: row.dt_txt,
        temperature: row.main?.temp,
        tempMax: row.main?.temp_max,
        tempMin: row.main?.temp_min,
        rainMm: row.rain?.['3h'] ?? 0,
        rainChance: Math.round((row.pop ?? 0) * 100),
        condition: conditionFromProvider(currentEnvelope.provider, row.weather?.[0]),
        description: row.weather?.[0]?.description,
        isNight: row.dt_txt.includes('18:00:00') || row.dt_txt.includes('21:00:00') || row.dt_txt.includes('00:00:00') || row.dt_txt.includes('03:00:00'),
      }));
    } else if (currentEnvelope?.provider === 'tomorrow' && Array.isArray(forecastData?.timelines?.daily)) {
      forecastRows = forecastData.timelines.daily.map((row: any) => ({
        date: row.time?.slice(0, 10),
        temperature: row.values?.temperatureMax,
        tempMax: row.values?.temperatureMax,
        tempMin: row.values?.temperatureMin,
        rainMm: row.values?.rainIntensityMax ?? 0,
        rainChance: row.values?.precipitationProbabilityMax ?? 0,
        condition: conditionFromCode(String(row.values?.weatherCodeMax)),
        description: String(row.values?.weatherCodeMax),
        isNight: false,
      }));
    }

    const dailyMap = new Map<string, { tempMax: number; tempMin: number; rainMm: number; rainChance: number; condition: string; iconEmoji: string; iconColor: string; rainProbability: number; humidity: number; windSpeedKmh: number; farmingAdvisory: string; dayName: string; isNight: boolean }>();
    forecastRows.forEach((row) => {
      const d = row.date;
      if (!dailyMap.has(d)) {
        dailyMap.set(d, { tempMax: row.temperature ?? -100, tempMin: row.temperature ?? 100, rainMm: 0, rainChance: 0, condition: row.condition, iconEmoji: '', iconColor: '', rainProbability: row.rainChance ?? 0, humidity: 70, windSpeedKmh: 10, farmingAdvisory: 'Monitor field conditions.', dayName: d, isNight: row.isNight ?? false });
      }
      const day = dailyMap.get(d)!;
      if (row.temperature != null) {
        day.tempMax = Math.max(day.tempMax, row.temperature);
        day.tempMin = Math.min(day.tempMin, row.temperature);
      }
      day.rainMm += row.rainMm;
      day.rainChance = Math.max(day.rainChance, row.rainChance);
      day.rainProbability = Math.max(day.rainProbability, row.rainChance ?? 0);
      const info = WEATHER_EMOJI[row.condition] || WEATHER_EMOJI.clear;
      day.iconEmoji = info.emoji;
      day.iconColor = info.color;
      day.condition = row.condition;
    });

    const dailyForecast = Array.from(dailyMap.entries()).map(([date, vals]) => ({
      date,
      ...vals,
    })).slice(0, 5);

    const now = new Date();
    const cutoff48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);
    const rain48h = forecastRows
      .filter((row) => {
        const rowTime = new Date(row.datetime || row.date + 'T12:00:00');
        return rowTime >= now && rowTime <= cutoff48h;
      })
      .reduce((sum, row) => sum + (row.rainMm || 0), 0);

    const chartDays: WeatherChartDay[] = dailyForecast.map((d) => ({
      name: formatLocaleDay(language, d.date + 'T12:00:00'),
      fullDay: `${formatLocaleDay(language, d.date + 'T12:00:00')} ${d.date}`,
      emoji: d.iconEmoji || '☁️',
      high: d.tempMax ?? null,
      low: d.tempMin ?? null,
      rangeDiff: d.tempMax != null && d.tempMin != null ? Math.round((d.tempMax - d.tempMin) * 10) / 10 : null,
      rainChance: d.rainChance ?? null,
      rainMm: Math.round((d.rainMm || 0) * 10) / 10,
    }));

    const hourly48: HourlyPoint[] = forecastRows
      .filter((row) => {
        const rowTime = new Date(row.datetime || row.date + 'T12:00:00');
        return rowTime >= now && rowTime <= cutoff48h && row.datetime;
      })
      .sort((a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime())
      .map((row) => ({
        label: formatLocaleTime(language, row.datetime),
        temperature: row.temperature ?? null,
        rainChance: row.rainChance ?? null,
        rainMm: row.rainMm ?? null,
      }));

    const rainSkipAdvice = rain48h >= rainSkipThreshold
      ? t('rainSkipHold', `Hold irrigation — expected ${rain48h.toFixed(1)} mm rain in next 48 hours (threshold ${rainSkipThreshold} mm)`)
      : t('rainSkipProceed', `Rain expected below ${rainSkipThreshold} mm — irrigation may proceed if soil is dry`);

    const todayForecast = dailyForecast[0];
    let et0: number | null = null;
    let et0Label = '';
    if (todayForecast) {
      const Tmax = todayForecast.tempMax;
      const Tmin = todayForecast.tempMin;
      const Tmean = (Tmax + Tmin) / 2;
      const Ra = 7.0;
      if (Tmax > Tmin) {
        et0 = 0.0023 * (Tmean + 17.8) * Math.sqrt(Tmax - Tmin) * Ra;
        et0Label = t('et0Label', `Estimated ET0 (Hargreaves method): ${et0.toFixed(1)} mm/day — advisory only`);
      }
    }

    const wxErrorText = backendWeather.error === '__wx503__'
      ? t('weatherProviderNotReady')
      : backendWeather.error === '__wxNoFarm__'
        ? t('weatherNoFarmSelected')
        : backendWeather.error
          ? t('weatherUnavailableGeneric')
          : '';
    const description = backendWeather.loading ? t('weatherLoadingText') : t('weatherProviderNotReady');
    return <div className="space-y-6">
      <div><h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2"><CloudSun className="w-6 h-6 text-[#64D995]" /><span>{t('weatherTitle')}</span></h2><p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">{t('weatherSubtitle')}</p></div>

      {!backendWeather.loading && !backendWeather.error && currentValues && (
        <div className="bg-[#10251F] border border-[#244D3F] rounded-2xl p-3 flex items-center gap-2.5 text-xs text-[#A9BDB1]">
          <ShieldAlert className="w-4 h-4 text-[#64D995] flex-shrink-0" />
          <span className="font-semibold">{t('weatherDisclaimer')}</span>
        </div>
      )}

      <section className="fv-dark-surface bg-[#17332A] rounded-3xl p-6 border border-[#244D3F]" aria-live="polite">
        <div className="flex items-start gap-3"><ShieldAlert className="w-5 h-5 text-[#F4B740] shrink-0 mt-0.5"/><div><h3 className="font-bold text-[#F4F8F5]">{backendWeather.loading ? t('weatherStatusHeading') : backendWeather.error && !currentValues ? t('weatherUnavailableHeading') : t('weatherProviderHeading')}</h3><p className="text-sm text-[#A9BDB1] mt-1">{wxErrorText || (backendWeather.loading ? description : `${t('weatherServiceLabel')}: ${currentEnvelope?.provider || '—'}` )}</p>
          {currentValues && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
            <div className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><span className="text-xs text-[#A9BDB1]">{t('metricTemperature')}</span><p className="text-xl font-bold">{currentValues.temperature ?? '—'}°C</p></div>
            <div className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><span className="text-xs text-[#A9BDB1]">{t('metricHumidity')}</span><p className="text-xl font-bold">{currentValues.humidity ?? '—'}%</p></div>
            <div className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><span className="text-xs text-[#A9BDB1]">{t('windSpeed')}</span><p className="text-xl font-bold">{currentValues.windKmh ?? '—'} km/h</p></div>
            <div className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><span className="text-xs text-[#A9BDB1]">{t('conditionsLabel')}</span><p className="text-sm font-bold capitalize">{weatherConditionLabel(currentValues.condition ?? 'cloudy', t)}</p></div>
          </div>}
          {forecastRows.length > 0 && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mt-4">{forecastRows.filter((_, i) => i % 8 === 0).slice(0, 5).map((row: any) => <div key={row.date} className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><p className="text-xs text-[#A9BDB1]">{row.date}</p><WeatherIcon condition={row.condition} isNight={row.isNight} size="w-5 h-5"/><p className="font-bold mt-1">{row.temperature ?? '—'}°C</p><p className="text-xs text-[#A9BDB1] capitalize">{weatherConditionLabel(row.condition, t)}</p><p className="text-xs text-sky-300 mt-1">{t('rainShortLabel')}: {row.rainMm ?? '—'} mm · {row.rainChance ?? '—'}%</p></div>)}</div>}
          {!backendWeather.loading && !backendWeather.error && !currentValues && <p className="text-xs text-[#A9BDB1] mt-3">{t('weatherUnsupportedFormat')}</p>}
        </div></div>
      </section>

      <div className="bg-gradient-to-br from-[#10251F] via-[#17332A] to-[#10251F] rounded-3xl p-6 sm:p-8 text-[#F4F8F5] shadow-xl border border-[#244D3F] relative overflow-hidden">
        <div className="absolute right-0 top-0 w-80 h-80 bg-[#2E8B57]/15 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <span className="px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-[#F4B740] text-[#0B1713] inline-block mb-3 shadow-sm">
              {todayForecast ? (todayForecast.date === new Date().toISOString().slice(0,10) ? t('today') : todayForecast.date) : t('today')} • {todayForecast?.date ?? ''}
            </span>

            <div className="flex items-center gap-4">
              <div className="w-20 h-20 rounded-3xl bg-[#10251F] border border-[#244D3F] flex items-center justify-center shadow-inner">
                <WeatherIcon condition={todayForecast?.condition ?? 'cloudy'} isNight={todayForecast?.isNight ?? isNight()} size="w-12 h-12"/>
              </div>
              <div>
                <span className="text-5xl sm:text-6xl font-black tracking-tight text-[#F4F8F5]">
                  {todayForecast?.tempMax ?? '—'}°C
                </span>
                <p className="text-sm font-bold text-[#A9BDB1] mt-0.5">
                  {t('lowestTempLabel')}: {todayForecast?.tempMin ?? '—'}°C • {weatherConditionLabel(todayForecast?.condition ?? 'cloudy', t)}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="bg-[#10251F]/90 backdrop-blur-md p-3.5 rounded-2xl border border-[#244D3F]">
              <span className="text-[11px] text-[#A9BDB1] flex items-center gap-1 font-semibold mb-1">
                <CloudRain className="w-3.5 h-3.5 text-sky-400" />
                <span>{t('rainProbability')}</span>
              </span>
              <span className="text-xl font-black text-[#F4F8F5]">
                {todayForecast?.rainProbability ?? '—'}%
              </span>
            </div>

            <div className="bg-[#10251F]/90 backdrop-blur-md p-3.5 rounded-2xl border border-[#244D3F]">
              <span className="text-[11px] text-[#A9BDB1] flex items-center gap-1 font-semibold mb-1">
                <Droplets className="w-3.5 h-3.5 text-[#64D995]" />
                <span>{t('metricHumidity')}</span>
              </span>
              <span className="text-xl font-black text-[#F4F8F5]">
                {todayForecast?.humidity ?? '—'}%
              </span>
            </div>

            <div className="bg-[#10251F]/90 backdrop-blur-md p-3.5 rounded-2xl border border-[#244D3F] col-span-2 sm:col-span-1">
              <span className="text-[11px] text-[#A9BDB1] flex items-center gap-1 font-semibold mb-1">
                <Wind className="w-3.5 h-3.5 text-[#F4B740]" />
                <span>{t('windSpeed')}</span>
              </span>
              <span className="text-xl font-black text-[#F4F8F5]">
                {todayForecast?.windSpeedKmh ?? '—'} km/h
              </span>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-[#244D3F]/70 bg-[#10251F]/50 rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <Droplets className="w-4 h-4 text-sky-400 flex-shrink-0" />
              <h4 className="font-black text-xs text-[#F4F8F5] uppercase tracking-wider">{t('rain48h')}</h4>
              <span className="ml-auto text-xs font-bold text-[#64D995]">{rain48h.toFixed(1)} mm</span>
            </div>
            <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium leading-relaxed">
              {rainSkipAdvice}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-[10px] text-[#A9BDB1]">{t('thresholdLabel')}</span>
              <input
                type="number"
                value={rainSkipThreshold}
                onChange={(e) => setRainSkipThreshold(Math.max(0, Math.min(50, parseFloat(e.target.value) || 0)))}
                className="w-12 text-xs bg-[#0B1713] border border-[#244D3F] text-[#F4F8F5] rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-[#64D995]"
              />
              <span className="text-[10px] text-[#A9BDB1]">mm</span>
            </div>
          </div>

          {et0 != null && (
            <div className="mt-4 pt-4 border-t border-[#244D3F]/70 bg-[#10251F]/50 rounded-2xl p-4">
              <div className="flex items-center gap-2 mb-2">
                <Thermometer className="w-4 h-4 text-[#F4B740] flex-shrink-0" />
                <h4 className="font-black text-xs text-[#F4F8F5] uppercase tracking-wider">{t('et0')}</h4>
              </div>
              <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium leading-relaxed">
                {et0Label}
              </p>
              <p className="text-[10px] text-[#A9BDB1] mt-1">{t('et0Disclaimer')}</p>
            </div>
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-[#244D3F]/70 flex items-start gap-3">
          <div className="w-8 h-8 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#F4B740] flex items-center justify-center flex-shrink-0 mt-0.5">
            <Sprout className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-[#F4B740]">
              {t('dailyFarmAdvice')}
            </h4>
            <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5 leading-relaxed">
              {todayForecast?.farmingAdvisory ?? t('weatherDisclaimer')}
            </p>
          </div>
        </div>
      </div>

      <div>
        <h3 className="text-lg font-black text-[#F4F8F5] mb-3">
          {t('fiveDayForecast')}
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {dailyForecast.map((day, idx) => (
            <div
              key={day.date}
              className={`bg-[#17332A] rounded-3xl p-4 border transition-all ${
                idx === 0
                  ? 'border-[#64D995] ring-2 ring-[#64D995]/20 shadow-xl'
                  : 'border-[#244D3F] hover:border-[#64D995]/40'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-[#244D3F]/70">
                <span className="font-extrabold text-xs text-[#F4F8F5]">
                  {day.dayName ?? day.date}
                </span>
                <span className="text-[11px] text-[#A9BDB1] font-semibold">
                  {day.date.split('-')[2]}/{day.date.split('-')[1]}
                </span>
              </div>

              <div className="flex items-center justify-center py-4">
                <WeatherIcon condition={day.condition} isNight={day.isNight} size="w-10 h-10"/>
              </div>

              <div className="flex items-baseline justify-center gap-1.5 my-1">
                <span className="text-2xl font-black text-[#F4F8F5]">
                  {day.tempMax}°
                </span>
                <span className="text-sm font-semibold text-[#A9BDB1]">
                  / {day.tempMin}°
                </span>
              </div>

              <div className="space-y-1 text-[11px] text-[#A9BDB1] font-semibold mt-3 pt-2 border-t border-[#244D3F]/70">
                <div className="flex justify-between">
                  <span>{t('rainShortLabel')}:</span>
                  <span className="text-indigo-400 font-bold">{day.rainMm} mm</span>
                </div>
                <div className="flex justify-between">
                  <span>{t('chanceShortLabel')}:</span>
                  <span className="font-bold text-[#F4F8F5]">{day.rainChance}%</span>
                </div>
              </div>

              <p className="text-[11px] text-[#A9BDB1] font-medium mt-3 pt-2 border-t border-[#244D3F]/60 line-clamp-3 leading-snug">
                {day.farmingAdvisory}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-lg font-black text-[#F4F8F5] mb-3">
          {t('tempRainChart')}
        </h3>
        <WeatherComboChart data={chartDays} t={t} />
      </div>

      {hourly48.length >= 2 && (
        <div>
          <h3 className="text-lg font-black text-[#F4F8F5] mb-3">{t('next48HoursTitle')}</h3>
          <div className="bg-[#17332A] rounded-3xl p-3 sm:p-4 border border-[#244D3F] h-[260px]" role="img" aria-label={t('next48HoursTitle')}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={hourly48} margin={{ top: 8, right: 6, left: 0, bottom: 4 }}>
                <CartesianGrid stroke="#244D3F" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#244D3F' }} tick={{ fill: '#E8F0E9', fontSize: 12 }} interval="preserveStartEnd" minTickGap={24} />
                <YAxis yAxisId="temp" orientation="left" domain={['dataMin - 2', 'dataMax + 2']} tickLine={false} axisLine={false} tick={{ fill: '#E8F0E9', fontSize: 12 }} width={40}
                  label={{ value: t('tempAxisLabel'), angle: -90, position: 'insideLeft', fill: '#E8F0E9', fontSize: 12, fontWeight: 700 }} />
                <YAxis yAxisId="rain" orientation="right" domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: '#BFE3F7', fontSize: 12 }} width={40} tickFormatter={(v: number) => `${v}%`}
                  label={{ value: t('rainAxisLabel'), angle: 90, position: 'insideRight', fill: '#BFE3F7', fontSize: 12, fontWeight: 700 }} />
                <Tooltip content={<HourlyTooltip t={t} />} cursor={{ stroke: '#64D995', strokeOpacity: 0.4 }} />
                <Legend wrapperStyle={{ fontSize: 13 }} formatter={(value: string) => <span style={{ color: '#E8F0E9' }}>{value}</span>} />
                <Bar yAxisId="rain" dataKey="rainChance" name={t('chanceColumnLabel')} fill="#4F9BD3" fillOpacity={0.55} radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Line yAxisId="temp" type="monotone" dataKey="temperature" name={t('metricTemperature')} stroke="#F4B740" strokeWidth={3} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>;
  }

  const forecast = weatherService.get5DayForecast(language);
  const todayWeather = forecast[0];

  const localChartDays: WeatherChartDay[] = forecast.map((d: any) => ({
    name: d.dayName,
    fullDay: d.dayName,
    emoji: (WEATHER_EMOJI[d.condition] || WEATHER_EMOJI.clear).emoji,
    high: d.tempMax ?? null,
    low: d.tempMin ?? null,
    rangeDiff: d.tempMax != null && d.tempMin != null ? Math.round((d.tempMax - d.tempMin) * 10) / 10 : null,
    rainChance: d.rainProbability ?? null,
    rainMm: d.rainfallMm ?? null,
  }));

  const getWeatherIcon = (cond: string, className = 'w-6 h-6') => {
    return <WeatherIcon condition={cond} isNight={isNight()} size={className} />;
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
          <CloudSun className="w-6 h-6 text-[#64D995]" />
          <span>{t('weatherTitle')}</span>
        </h2>
        <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
          {t('weatherSubtitle')}
        </p>
      </div>

      <div className="bg-[#10251F] border border-[#244D3F] rounded-2xl p-3 flex items-center gap-2.5 text-xs text-[#A9BDB1]">
        <ShieldAlert className="w-4 h-4 text-[#64D995] flex-shrink-0" />
        <span className="font-semibold">{t('weatherDisclaimer')}</span>
      </div>

      <div className="bg-gradient-to-br from-[#10251F] via-[#17332A] to-[#10251F] rounded-3xl p-6 sm:p-8 text-[#F4F8F5] shadow-xl border border-[#244D3F] relative overflow-hidden">
        <div className="absolute right-0 top-0 w-80 h-80 bg-[#2E8B57]/15 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <span className="px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-[#F4B740] text-[#0B1713] inline-block mb-3 shadow-sm">
              {todayWeather.dayName} • {todayWeather.date}
            </span>

            <div className="flex items-center gap-4">
              <div className="w-20 h-20 rounded-3xl bg-[#10251F] border border-[#244D3F] flex items-center justify-center shadow-inner">
                {getWeatherIcon(todayWeather.condition, 'w-12 h-12')}
              </div>
              <div>
                <span className="text-5xl sm:text-6xl font-black tracking-tight text-[#F4F8F5]">
                  {todayWeather.tempMax}°C
                </span>
                <p className="text-sm font-bold text-[#A9BDB1] mt-0.5">
                  {t('lowestTempLabel')}: {todayWeather.tempMin}°C • {weatherConditionLabel(todayWeather.condition, t)}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="bg-[#10251F]/90 backdrop-blur-md p-3.5 rounded-2xl border border-[#244D3F]">
              <span className="text-[11px] text-[#A9BDB1] flex items-center gap-1 font-semibold mb-1">
                <CloudRain className="w-3.5 h-3.5 text-sky-400" />
                <span>{t('rainProbability')}</span>
              </span>
              <span className="text-xl font-black text-[#F4F8F5]">
                {todayWeather.rainProbability}%
              </span>
            </div>

            <div className="bg-[#10251F]/90 backdrop-blur-md p-3.5 rounded-2xl border border-[#244D3F]">
              <span className="text-[11px] text-[#A9BDB1] flex items-center gap-1 font-semibold mb-1">
                <Droplets className="w-3.5 h-3.5 text-[#64D995]" />
                <span>{t('metricHumidity')}</span>
              </span>
              <span className="text-xl font-black text-[#F4F8F5]">
                {todayWeather.humidity}%
              </span>
            </div>

            <div className="bg-[#10251F]/90 backdrop-blur-md p-3.5 rounded-2xl border border-[#244D3F] col-span-2 sm:col-span-1">
              <span className="text-[11px] text-[#A9BDB1] flex items-center gap-1 font-semibold mb-1">
                <Wind className="w-3.5 h-3.5 text-[#F4B740]" />
                <span>{t('windSpeed')}</span>
              </span>
              <span className="text-xl font-bold text-[#F4F8F5]">
                {todayWeather.windSpeedKmh} km/h
              </span>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-[#244D3F]/70 bg-[#10251F]/50 rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <Droplets className="w-4 h-4 text-sky-400 flex-shrink-0" />
              <h4 className="font-black text-xs text-[#F4F8F5] uppercase tracking-wider">{t('rain48h')}</h4>
              <span className="ml-auto text-xs font-bold text-[#64D995]">{forecast.reduce((s, d) => s + d.rainfallMm, 0).toFixed(1)} mm</span>
            </div>
            <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium leading-relaxed">
              {t('rainSkipDemo', 'Simulated data — configure a weather provider for live 48-hour rain totals and rain-skip advice.')}
            </p>
          </div>

          <div className="mt-4 pt-4 border-t border-[#244D3F]/70 bg-[#10251F]/50 rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <Thermometer className="w-4 h-4 text-[#F4B740] flex-shrink-0" />
              <h4 className="font-black text-xs text-[#F4F8F5] uppercase tracking-wider">{t('et0')}</h4>
            </div>
            <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium leading-relaxed">
              {t('et0Demo', 'Estimated ET0 (Hargreaves method): ~3.5 mm/day — advisory only')}
            </p>
            <p className="text-[10px] text-[#A9BDB1] mt-1">{t('et0Disclaimer')}</p>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-[#244D3F]/70 flex items-start gap-3">
          <div className="w-8 h-8 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#F4B740] flex items-center justify-center flex-shrink-0 mt-0.5">
            <Sprout className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-[#F4B740]">
              {t('dailyFarmAdvice')}
            </h4>
            <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5 leading-relaxed">
              {todayWeather.farmingAdvisory}
            </p>
          </div>
        </div>
      </div>

      <div>
        <h3 className="text-lg font-black text-[#F4F8F5] mb-3">
          {t('fiveDayForecast')}
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {forecast.map((day, idx) => (
            <div
              key={day.date}
              className={`bg-[#17332A] rounded-3xl p-4 border transition-all ${
                idx === 0
                  ? 'border-[#64D995] ring-2 ring-[#64D995]/20 shadow-xl'
                  : 'border-[#244D3F] hover:border-[#64D995]/40'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-[#244D3F]/70">
                <span className="font-extrabold text-xs text-[#F4F8F5]">
                  {day.dayName}
                </span>
                <span className="text-[11px] text-[#A9BDB1] font-semibold">
                  {day.date.split('/')[0]}/{day.date.split('/')[1]}
                </span>
              </div>

              <div className="flex items-center justify-center py-4">
                {getWeatherIcon(day.condition, 'w-10 h-10')}
              </div>

              <div className="flex items-baseline justify-center gap-1.5 my-1">
                <span className="text-2xl font-black text-[#F4F8F5]">
                  {day.tempMax}°
                </span>
                <span className="text-sm font-semibold text-[#A9BDB1]">
                  / {day.tempMin}°
                </span>
              </div>

              <div className="space-y-1 text-[11px] text-[#A9BDB1] font-semibold mt-3 pt-2 border-t border-[#244D3F]/70">
                <div className="flex justify-between">
                  <span>{t('rainShortLabel')}:</span>
                  <span className="text-indigo-400 font-bold">{day.rainfallMm} mm</span>
                </div>
                <div className="flex justify-between">
                  <span>{t('chanceShortLabel')}:</span>
                  <span className="font-bold text-[#F4F8F5]">{day.rainProbability}%</span>
                </div>
                <div className="flex justify-between">
                  <span>{t('windShortLabel')}:</span>
                  <span className="font-bold text-[#F4F8F5]">{day.windSpeedKmh} km/h</span>
                </div>
              </div>

              <p className="text-[11px] text-[#A9BDB1] font-medium mt-3 pt-2 border-t border-[#244D3F]/60 line-clamp-3 leading-snug">
                {day.farmingAdvisory}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-lg font-black text-[#F4F8F5] mb-3">
          {t('tempRainChart')}
        </h3>
        <WeatherComboChart data={localChartDays} t={t} />
      </div>
    </div>
  );
};
