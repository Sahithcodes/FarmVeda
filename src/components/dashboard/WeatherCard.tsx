import React, { useMemo } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { Farm, Field, SensorReading } from '../../types';
import {
  Sun,
  CloudRain,
  Wind,
  Droplets,
  ChevronRight,
  CloudSun,
  Cloud,
  Thermometer,
  Droplets as DropletsIcon,
} from 'lucide-react';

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
    { day: 'Today', condition: 'partlyCloudy', tempMax: 33, tempMin: 21, rainProb: 15, rainfall: 0 },
    { day: 'Tomorrow', condition: 'rainy', tempMax: 28, tempMin: 22, rainProb: 85, rainfall: 12 },
    { day: 'Day 3', condition: 'cloudy', tempMax: 29, tempMin: 20, rainProb: 40, rainfall: 4 },
    { day: 'Day 4', condition: 'sunny', tempMax: 31, tempMin: 19, rainProb: 5, rainfall: 0 },
    { day: 'Day 5', condition: 'partlyCloudy', tempMax: 30, tempMin: 20, rainProb: 25, rainfall: 2 },
  ], [hasWeatherData]);

  const getConditionIcon = (condition: string) => {
    const style = { color: '#F4B740' };
    const cloudyStyle = { color: '#917953' };
    const indigoStyle = { color: 'indigo' };
    switch (condition) {
      case 'sunny': return <Sun className="w-5 h-5" style={style} />;
      case 'rainy': return <CloudRain className="w-5 h-5" style={indigoStyle} />;
      case 'cloudy': return <Cloud className="w-5 h-5" style={cloudyStyle} />;
      case 'partlyCloudy': return <CloudSun className="w-5 h-5" style={style} />;
      default: return <Sun className="w-5 h-5" style={style} />;
    }
  };

  const getConditionLabel = (condition: string) => {
    const labels: Record<string, string> = {
      sunny: 'Sunny',
      rainy: 'Rainy',
      cloudy: 'Cloudy',
      partlyCloudy: 'Partly Cloudy',
    };
    return labels[condition] || condition;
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
              <h3 className="card-title">Agro-Weather Window</h3>
              <p className="card-subtitle">Live weather for your fields</p>
            </div>
          </div>
        </div>
        <div className="empty-state py-4">
          <div className="empty-state-icon bg-sky-500/15 text-sky-400">
            <Cloud className="w-6 h-6" />
          </div>
          <p className="empty-state-title">Weather Unavailable</p>
          <p className="empty-state-message">
            {backendMode
              ? 'Configure a weather provider in settings to enable live forecasts.'
              : 'Weather service not configured. Add coordinates to your farm.'}
          </p>
          <button className="empty-state-action text-[#347b4c] bg-transparent border border-[#347b4c] hover:bg-[#347b4c]/10 flex items-center gap-1 mx-auto">
            <span>Configure Weather</span>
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
            <h3 className="card-title">Agro-Weather Window</h3>
            <p className="card-subtitle">
              {activeFarm?.village || activeFarm?.location || 'Farm Location'}
            </p>
          </div>
        </div>
        <button className="text-xs font-bold text-[#347b4c] hover:text-[#183d2b] flex items-center gap-1">
          <span>5-Day</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {currentWeather ? (
        <>
          <div className="weather-main">
            <div className="flex items-center gap-3">
              <div className="w-16 h-16 rounded-xl bg-[#ffffff] border border-[#d9ddd4] flex items-center justify-center shadow-inner">
                {getConditionIcon(currentWeather.condition)}
              </div>
              <div>
                <p className="text-3xl font-black text-[#202a23]">{currentWeather.temp}°C</p>
                <p className="text-xs text-[#917953] capitalize">{getConditionLabel(currentWeather.condition)}</p>
              </div>
            </div>
            <div className="ml-auto text-right">
              <p className="text-xs text-[#917953]">Feels like</p>
              <p className="font-bold text-[#202a23]">{currentWeather.feelsLike}°C</p>
            </div>
          </div>

          <div className="weather-details">
            <div className="weather-detail-item">
              <DropletsIcon className="w-3.5 h-3.5 text-sky-400" />
              <span className="text-[10px] text-[#917953] font-semibold">Humidity</span>
              <p className="font-bold text-[#202a23]">{currentWeather.humidity}%</p>
            </div>
            <div className="weather-detail-item">
              <Wind className="w-3.5 h-3.5 text-[#917953]" />
              <span className="text-[10px] text-[#917953] font-semibold">Wind</span>
              <p className="font-bold text-[#202a23]">{currentWeather.windSpeed} km/h</p>
              <p className="text-[10px] text-[#917953]">{currentWeather.windDir}</p>
            </div>
            <div className="weather-detail-item">
              <Thermometer className="w-3.5 h-3.5 text-[#F4B740]" />
              <span className="text-[10px] text-[#917953] font-semibold">Range</span>
              <p className="font-bold text-[#202a23]">{currentWeather.tempMin}° / {currentWeather.tempMax}°</p>
            </div>
            <div className="weather-detail-item">
              <CloudRain className="w-3.5 h-3.5 text-indigo-400" />
              <span className="text-[10px] text-[#917953] font-semibold">Rain</span>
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
          <p className="empty-state-title">Weather Unavailable</p>
          <p className="empty-state-message">
            {backendMode
              ? 'Configure a weather provider in settings to enable live forecasts.'
              : 'Weather service not configured. Add coordinates to your farm.'}
          </p>
          <button className="empty-state-action text-[#347b4c] bg-transparent border border-[#347b4c] hover:bg-[#347b4c]/10 flex items-center gap-1 mx-auto">
            <span>Configure Weather</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 5-Day Forecast */}
      <div className="space-y-2 pt-2 border-t border-[#d9ddd4]">
        {forecast.map((day) => (
          <div
            key={day.day}
            className="flex items-center justify-between p-2.5 rounded-xl bg-[#f7f6f0] border border-[#d9ddd4] hover:border-[#917953]/50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-[120px]">
              <div className="w-8 h-8 rounded-xl bg-[#ffffff] border border-[#d9ddd4] flex items-center justify-center">
                {getConditionIcon(day.condition)}
              </div>
              <div>
                <p className="font-semibold text-sm text-[#202a23]">{day.day}</p>
                <p className="text-[10px] text-[#917953] capitalize">{getConditionLabel(day.condition)}</p>
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="text-[#917953]">{day.tempMax}° / {day.tempMin}°</span>
              <span className="flex items-center gap-1 text-indigo-400 font-semibold">
                <CloudRain className="w-3 h-3" />
                {day.rainfall}mm
              </span>
              <span className={`font-semibold ${day.rainProb > 50 ? 'text-[#F4B740]' : 'text-[#347b4c]'}`}>
                {day.rainProb}%
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
