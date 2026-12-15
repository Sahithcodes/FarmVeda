import React, { useMemo } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { Farm, Field, SensorReading, WeatherDay } from '../../types';
import {
  ChevronRight,
  CloudSun,
  Cloud,
  Thermometer,
  Droplets as DropletsIcon,
} from 'lucide-react';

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

interface WeatherCardProps {
  latestReading?: SensorReading;
  activeFarm: Farm | undefined;
  activeField: Field | undefined;
  backendMode: boolean;
}

export const WeatherCard: React.FC<WeatherCardProps> = ({
  latestReading,
  activeFarm,
  activeField,
  backendMode,
}) => {
  const { t, language } = useLanguage();

  const hasWeatherData = !backendMode;

  const currentWeather = useMemo(() => ({
    condition: 'partlyCloudy',
    temp: latestReading?.temperatureC ?? 28,
    feelsLike: 31,
    humidity: latestReading?.humidityPercent ?? 68,
    windSpeed: 12,
    windDir: 'SW',
    tempMin: 21,
    tempMax: 33,
    rainfall: latestReading?.rainfallMm ?? 0,
    rainProbability: 15,
    uvIndex: 6,
    sunrise: '06:12',
    sunset: '18:45',
  }), [latestReading, hasWeatherData]);

  const forecast = useMemo(() => [
    { date: new Date().toISOString().slice(0,10), dayName: 'Today', condition: 'clear', tempMax: 33, tempMin: 21, rainfallMm: 0, rainProbability: 15, humidity: 68, windSpeedKmh: 12, farmingAdvisory: 'Suitable for routine field work.', isNight: false },
    { date: new Date(Date.now() + 86400000).toISOString().slice(0,10), dayName: 'Tomorrow', condition: 'rain', tempMax: 28, tempMin: 22, rainfallMm: 12, rainProbability: 85, humidity: 88, windSpeedKmh: 18, farmingAdvisory: 'Postpone surface irrigation and spraying.', isNight: false },
    { date: new Date(Date.now() + 172800000).toISOString().slice(0,10), dayName: 'Day 3', condition: 'cloudy', tempMax: 29, tempMin: 20, rainfallMm: 4, rainProbability: 40, humidity: 76, windSpeedKmh: 14, farmingAdvisory: 'Good for nursery transplantation.', isNight: false },
    { date: new Date(Date.now() + 259200000).toISOString().slice(0,10), dayName: 'Day 4', condition: 'clear', tempMax: 31, tempMin: 19, rainfallMm: 0, rainProbability: 5, humidity: 62, windSpeedKmh: 16, farmingAdvisory: 'Check soil moisture; schedule drip if dry.', isNight: false },
    { date: new Date(Date.now() + 345600000).toISOString().slice(0,10), dayName: 'Day 5', condition: 'partlyCloudy', tempMax: 30, tempMin: 20, rainfallMm: 2, rainProbability: 25, humidity: 58, windSpeedKmh: 11, farmingAdvisory: 'Clear skies. Monitor soil moisture levels.', isNight: false },
  ] as WeatherDay[], [hasWeatherData]);

  const getConditionLabel = (condition: string) => {
    switch (condition) {
      case 'clear': return t('weatherClear');
      case 'partlyCloudy': return t('weatherPartlyCloudy');
      case 'cloudy': return t('weatherCloudy');
      case 'drizzle': return t('weatherDrizzle');
      case 'rain': return t('weatherRain');
      case 'thunderstorm': return t('weatherThunderstorm');
      case 'fog': return t('weatherFog');
      case 'snow': return t('weatherSnow');
      default: return condition;
    }
  };

  if (!hasWeatherData) {
    return (
      <div className="dashboard-card p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              <CloudSun className="w-5 h-5" />
            </div>
            <div>
              <h3 className="card-title">{t('agroWeatherWindow')}</h3>
              <p className="card-subtitle">{t('liveWeatherForFields')}</p>
            </div>
          </div>
        </div>
        <div className="empty-state py-4">
          <div className="empty-state-icon bg-sky-500/15 text-sky-400">
            <Cloud className="w-6 h-6" />
          </div>
          <p className="empty-state-title">{t('weatherUnavailableShort')}</p>
          <p className="empty-state-message">
            {backendMode
              ? 'Configure a weather provider in settings to enable live forecasts.'
              : 'Weather service not configured. Add coordinates to your farm.'}
          </p>
          <button className="empty-state-action text-[#347b4c] bg-transparent border border-[#347b4c] hover:bg-[#347b4c]/10 flex items-center gap-1 mx-auto">
            <span>{t('configureWeather')}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-card p-5 weather-card-compact">
      <div className="weather-header">
        <div className="flex items-center gap-2">
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
            <CloudSun className="w-5 h-5" />
          </div>
          <div>
            <h3 className="card-title">{t('agroWeatherWindow')}</h3>
            <p className="card-subtitle">
              {activeFarm?.village || activeFarm?.location || 'Farm Location'}
            </p>
          </div>
        </div>
        <button className="text-xs font-bold text-[#347b4c] hover:text-[#183d2b] flex items-center gap-1">
          <span>{t('fiveDayShort')}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {currentWeather ? (
        <>
          <div className="weather-main">
            <div className="flex items-center gap-3">
              <div className="w-16 h-16 rounded-xl bg-[#ffffff] border border-[#d9ddd4] flex items-center justify-center shadow-inner">
                <span className="text-3xl">{WEATHER_EMOJI[currentWeather.condition]?.emoji ?? '☀️'}</span>
              </div>
              <div>
                <p className="text-3xl font-black text-[#202a23]">{currentWeather.temp}°C</p>
                <p className="text-xs text-[#917953] capitalize">{getConditionLabel(currentWeather.condition)}</p>
              </div>
            </div>
            <div className="ml-auto text-right">
              <p className="text-xs text-[#917953]">{t('feelsLikeLabel')}</p>
              <p className="font-bold text-[#202a23]">{currentWeather.feelsLike}°C</p>
            </div>
          </div>

          <div className="weather-details">
            <div className="weather-detail-item">
              <DropletsIcon className="w-3.5 h-3.5 text-sky-400" />
              <span className="text-[10px] text-[#917953] font-semibold">{t('metricHumidity')}</span>
              <p className="font-bold text-[#202a23]">{currentWeather.humidity}%</p>
            </div>
            <div className="weather-detail-item">
              <span className="w-3.5 h-3.5 text-[#917953] flex items-center justify-center">💨</span>
              <span className="text-[10px] text-[#917953] font-semibold">{t('windShortLabel')}</span>
              <p className="font-bold text-[#202a23]">{currentWeather.windSpeed} km/h</p>
              <p className="text-[10px] text-[#917953]">{currentWeather.windDir}</p>
            </div>
            <div className="weather-detail-item">
              <Thermometer className="w-3.5 h-3.5 text-[#F4B740]" />
              <span className="text-[10px] text-[#917953] font-semibold">{t('rangeLabel')}</span>
              <p className="font-bold text-[#202a23]">{currentWeather.tempMin}° / {currentWeather.tempMax}°</p>
            </div>
            <div className="weather-detail-item">
              <span className="w-3.5 h-3.5 text-indigo-400 flex items-center justify-center">🌧️</span>
              <span className="text-[10px] text-[#917953] font-semibold">{t('rainShortLabel')}</span>
              <p className="font-bold text-[#202a23]">{currentWeather.rainProbability}%</p>
              <p className="text-[10px] text-[#917953]">{currentWeather.rainfall}mm</p>
            </div>
          </div>
        </>
      ) : (
        <div className="empty-state py-4">
          <div className="empty-state-icon bg-sky-500/15 text-sky-400">
            <Cloud className="w-6 h-6" />
          </div>
          <p className="empty-state-title">{t('weatherUnavailableShort')}</p>
          <p className="empty-state-message">
            {backendMode
              ? 'Configure a weather provider in settings to enable live forecasts.'
              : 'Weather service not configured. Add coordinates to your farm.'}
          </p>
          <button className="empty-state-action text-[#347b4c] bg-transparent border border-[#347b4c] hover:bg-[#347b4c]/10 flex items-center gap-1 mx-auto">
            <span>{t('configureWeather')}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 5-Day Forecast */}
      <div className="space-y-2 pt-2 border-t border-[#d9ddd4]">
          {forecast.map((day) => (
            <div
              key={day.date}
              className="flex items-center justify-between p-2.5 rounded-xl bg-[#f7f6f0] border border-[#d9ddd4] hover:border-[#917953]/50 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-[120px]">
                <div className="w-8 h-8 rounded-xl bg-[#ffffff] border border-[#d9ddd4] flex items-center justify-center">
                  <span className="text-sm">{WEATHER_EMOJI[day.condition]?.emoji ?? '☀️'}</span>
                </div>
                <div>
                  <p className="font-semibold text-sm text-[#202a23]">{day.dayName}</p>
                  <p className="text-[10px] text-[#917953] capitalize">{getConditionLabel(day.condition)}</p>
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="text-[#917953]">{day.tempMax}° / {day.tempMin}°</span>
                <span className="flex items-center gap-1 text-indigo-400 font-semibold">
                  <span className="text-xs">🌧️</span>
                  {day.rainfallMm}mm
                </span>
                <span className={`font-semibold ${day.rainProbability > 50 ? 'text-[#F4B740]' : 'text-[#347b4c]'}`}>
                  {day.rainProbability}%
                </span>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
};
