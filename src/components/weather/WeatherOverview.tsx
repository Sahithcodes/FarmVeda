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
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';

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

const WEATHER_LABELS: Record<string, string> = {
  clear: 'Clear',
  partlyCloudy: 'Partly Cloudy',
  cloudy: 'Cloudy',
  drizzle: 'Drizzle',
  rain: 'Rain',
  thunderstorm: 'Thunderstorm',
  fog: 'Fog',
  snow: 'Snow',
};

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
    if (!farmId) { setBackendWeather({loading:false,error:'Select a farm with a registered location to request weather.'}); return; }
    const controller = new AbortController();
    setBackendWeather({loading:true});
    Promise.all([
      apiClient.request<unknown>(`/weather/current?farm_id=${encodeURIComponent(farmId)}`, {}, controller.signal),
      apiClient.request<unknown>(`/weather/forecast?farm_id=${encodeURIComponent(farmId)}&days=5`, {}, controller.signal),
    ]).then(([current, forecast]) => setBackendWeather({current,forecast,loading:false}))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const status = error instanceof ApiError ? error.status : -1;
        setBackendWeather({loading:false,error:status === 503 ? 'Weather provider is not enabled or has no cached forecast. Configure a provider key and farm coordinates to enable live weather.' : error instanceof Error ? error.message : 'Weather data is unavailable.'});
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

    const description = backendWeather.error || (backendWeather.loading ? 'Loading weather from the configured backend provider…' : 'The backend returned weather data, but its provider response is not available in the current display format.');
    return <div className="space-y-6">
      <div><h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2"><CloudSun className="w-6 h-6 text-[#64D995]" /><span>{t('weatherTitle')}</span></h2><p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">{t('weatherSubtitle')}</p></div>

      {!backendWeather.loading && !backendWeather.error && currentValues && (
        <div className="bg-[#10251F] border border-[#244D3F] rounded-2xl p-3 flex items-center gap-2.5 text-xs text-[#A9BDB1]">
          <ShieldAlert className="w-4 h-4 text-[#64D995] flex-shrink-0" />
          <span className="font-semibold">{t('weatherDisclaimer')}</span>
        </div>
      )}

      <section className="fv-dark-surface bg-[#17332A] rounded-3xl p-6 border border-[#244D3F]" aria-live="polite">
        <div className="flex items-start gap-3"><ShieldAlert className="w-5 h-5 text-[#F4B740] shrink-0 mt-0.5"/><div><h3 className="font-bold text-[#F4F8F5]">{backendWeather.loading ? 'Weather status' : backendWeather.error && !currentValues ? 'Weather unavailable' : 'Weather from configured provider'}</h3><p className="text-sm text-[#A9BDB1] mt-1">{backendWeather.error || (backendWeather.loading ? description : `Provider: ${currentEnvelope?.provider || 'unknown'} · ${currentEnvelope?.data_status || 'response received'}.` )}</p>
          {currentValues && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
            <div className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><span className="text-xs text-[#A9BDB1]">Temperature</span><p className="text-xl font-bold">{currentValues.temperature ?? '—'}°C</p></div>
            <div className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><span className="text-xs text-[#A9BDB1]">Humidity</span><p className="text-xl font-bold">{currentValues.humidity ?? '—'}%</p></div>
            <div className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><span className="text-xs text-[#A9BDB1]">Wind</span><p className="text-xl font-bold">{currentValues.windKmh ?? '—'} km/h</p></div>
            <div className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><span className="text-xs text-[#A9BDB1]">Conditions</span><p className="text-sm font-bold capitalize">{WEATHER_LABELS[currentValues.condition ?? 'cloudy'] ?? '—'}</p></div>
          </div>}
          {forecastRows.length > 0 && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mt-4">{forecastRows.filter((_, i) => i % 8 === 0).slice(0, 5).map((row: any) => <div key={row.date} className="bg-[#10251F] rounded-2xl p-3 border border-[#244D3F]"><p className="text-xs text-[#A9BDB1]">{row.date}</p><WeatherIcon condition={row.condition} isNight={row.isNight} size="w-5 h-5"/><p className="font-bold mt-1">{row.temperature ?? '—'}°C</p><p className="text-xs text-[#A9BDB1] capitalize">{WEATHER_LABELS[row.condition] ?? 'Forecast'}</p><p className="text-xs text-sky-300 mt-1">Rain: {row.rainMm ?? '—'} mm · {row.rainChance ?? '—'}%</p></div>)}</div>}
          {!backendWeather.loading && !backendWeather.error && !currentValues && <p className="text-xs text-[#A9BDB1] mt-3">This provider returned an unsupported response format; no weather estimates are being shown.</p>}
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
                  Min: {todayForecast?.tempMin ?? '—'}°C • {WEATHER_LABELS[todayForecast?.condition ?? 'cloudy'] ?? t('sunnyDay')}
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
              <span className="text-[10px] text-[#A9BDB1]">Threshold: </span>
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
              {language === 'hi' ? 'दैनिक कृषि परामर्श' : language === 'kn' ? 'ದೈನಂದಿನ ಕೃಷಿ ಸಲಹೆ' : 'Daily Agro-Advisory'}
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
                  <span>Rain:</span>
                  <span className="text-indigo-400 font-bold">{day.rainMm} mm</span>
                </div>
                <div className="flex justify-between">
                  <span>Chance:</span>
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
        <div className="bg-[#17332A] rounded-3xl p-4 border border-[#244D3F] h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dailyForecast.map((d, i) => ({
              name: d.dayName ?? d.date,
              high: d.tempMax ?? 0,
              low: d.tempMin ?? 0,
              rainChance: d.rainChance ?? 0,
            }))}>
              <defs>
                <linearGradient id="colorHigh" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#F4B740" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#F4B740" stopOpacity={0.3} />
                </linearGradient>
                <linearGradient id="colorLow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#64D995" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#64D995" stopOpacity={0.3} />
                </linearGradient>
                <linearGradient id="colorRain" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#4F9BD3" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#4F9BD3" stopOpacity={0.3} />
                </linearGradient>
              </defs>
              <XAxis dataKey="name" stroke="#A9BDB1" tickLine={false} axisLine={false} tickFormatter={(value) => value.toString().slice(0, 3)} />
              <YAxis stroke="#A9BDB1" tickLine={false} axisLine={false} label={{ value: 'Temperature (°C)', angle: -90, position: 'insideLeft' }} />
              <Tooltip formatter={(value) => Number(value).toFixed(1)} />
              <Legend />
              <Bar dataKey="high" fill="url(#colorHigh)" radius={[4, 4, 0, 0]} stackId="a" />
              <Bar dataKey="low" fill="url(#colorLow)" radius={[4, 4, 0, 0]} stackId="a" />
              <Bar dataKey="rainChance" fill="url(#colorRain)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-[10px] text-[#A9BDB1] mt-2 font-medium">
          {t('chartLegend')}
        </p>
      </div>
    </div>;
  }

  const forecast = weatherService.get5DayForecast(language);
  const todayWeather = forecast[0];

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
                  Min: {todayWeather.tempMin}°C • {WEATHER_LABELS[todayWeather.condition] ?? t('sunnyDay')}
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
              {language === 'hi' ? 'दैनिक कृषि परामर्श' : language === 'kn' ? 'ದೈನಂದಿನ ಕೃಷಿ ಸಲಹೆ' : 'Daily Agro-Advisory'}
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
                  <span>Rain:</span>
                  <span className="text-indigo-400 font-bold">{day.rainfallMm} mm</span>
                </div>
                <div className="flex justify-between">
                  <span>Chance:</span>
                  <span className="font-bold text-[#F4F8F5]">{day.rainProbability}%</span>
                </div>
                <div className="flex justify-between">
                  <span>Wind:</span>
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
        <div className="bg-[#17332A] rounded-3xl p-4 border border-[#244D3F] h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={forecast.map((d, i) => ({
              name: d.dayName,
              high: d.tempMax,
              low: d.tempMin,
              rainChance: d.rainProbability,
            }))}>
              <defs>
                <linearGradient id="colorHigh" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#F4B740" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#F4B740" stopOpacity={0.3} />
                </linearGradient>
                <linearGradient id="colorLow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#64D995" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#64D995" stopOpacity={0.3} />
                </linearGradient>
                <linearGradient id="colorRain" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#4F9BD3" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#4F9BD3" stopOpacity={0.3} />
                </linearGradient>
              </defs>
              <XAxis dataKey="name" stroke="#A9BDB1" tickLine={false} axisLine={false} tickFormatter={(value) => value.toString().slice(0, 3)} />
              <YAxis stroke="#A9BDB1" tickLine={false} axisLine={false} label={{ value: 'Temperature (°C)', angle: -90, position: 'insideLeft' }} />
              <Tooltip formatter={(value) => Number(value).toFixed(1)} />
              <Legend />
              <Bar dataKey="high" fill="url(#colorHigh)" radius={[4, 4, 0, 0]} stackId="a" />
              <Bar dataKey="low" fill="url(#colorLow)" radius={[4, 4, 0, 0]} stackId="a" />
              <Bar dataKey="rainChance" fill="url(#colorRain)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-[10px] text-[#A9BDB1] mt-2 font-medium">
          {t('chartLegend')}
        </p>
      </div>
    </div>
  );
};
