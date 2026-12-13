import React, { useMemo } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { Farm, Field, Sensor } from '../../types';
import { MapPin, Sprout, Maximize, Radio } from 'lucide-react';

interface FarmStatsGridProps {
  farms: Farm[];
  fields: Field[];
  sensors: Sensor[];
  activeFarm: Farm | undefined;
  activeField: Field | undefined;
}

export const FarmStatsGrid: React.FC<FarmStatsGridProps> = ({
  farms,
  fields,
  sensors,
  activeFarm,
  activeField,
}) => {
  const { t, language } = useLanguage();

  const stats = useMemo(() => {
    const totalFields = fields.length;
    const cropTypes = new Set(fields.map((f) => f.cropType)).size;
    const totalArea = fields.reduce((sum, f) => sum + (f.fieldArea || f.areaAcres || 0), 0);
    const totalAreaAcres = totalArea;
    const totalAreaHectares = totalAreaAcres * 0.404686;

    // Calculate total plants estimate (rough approximation based on crop type and area)
    let totalPlants = 0;
    fields.forEach((field) => {
      const area = field.fieldArea || field.areaAcres || 0;
      switch (field.cropType) {
        case 'Rice':
          totalPlants += area * 150000;
          break;
        case 'Wheat':
          totalPlants += area * 1200000;
          break;
        case 'Tomato':
          totalPlants += area * 10000;
          break;
        case 'Sugarcane':
          totalPlants += area * 40000;
          break;
        case 'Maize':
          totalPlants += area * 30000;
          break;
        case 'Cotton':
          totalPlants += area * 50000;
          break;
        case 'Groundnut':
          totalPlants += area * 200000;
          break;
        default:
          totalPlants += area * 100000;
      }
    });

    return {
      totalPlots: totalFields,
      cropTypes,
      totalAreaAcres: Math.round(totalAreaAcres * 10) / 10,
      totalAreaHectares: Math.round(totalAreaHectares * 100) / 100,
      totalPlants: Math.round(totalPlants / 1000) * 1000,
    };
  }, [fields]);

  const statItems = [
    {
      key: 'totalPlots',
      label: 'Total Plots',
      value: stats.totalPlots,
      icon: MapPin,
      color: 'text-[#347b4c]',
      bg: 'bg-[#e4ebe1]',
      trend: '+2 this season',
      trendColor: 'text-[#347b4c]',
    },
    {
      key: 'cropTypes',
      label: 'Crop Types',
      value: stats.cropTypes,
      icon: Sprout,
      color: 'text-[#347b4c]',
      bg: 'bg-[#e4ebe1]',
      trend: '+1 new crop',
      trendColor: 'text-[#347b4c]',
    },
    {
      key: 'totalArea',
      label: 'Total Area',
      value: language === 'en' ? `${stats.totalAreaAcres} ac` : `${stats.totalAreaHectares} ha`,
      icon: Maximize,
      color: 'text-[#347b4c]',
      bg: 'bg-[#e4ebe1]',
      trend: '+0.5 ac added',
      trendColor: 'text-[#347b4c]',
    },
    {
      key: 'totalPlants',
      label: 'Total Plants',
      value: stats.totalPlants >= 1000000
        ? `${(stats.totalPlants / 1000000).toFixed(1)}M`
        : stats.totalPlants >= 1000
          ? `${(stats.totalPlants / 1000).toFixed(1)}k`
          : stats.totalPlants.toString(),
      icon: Radio,
      color: 'text-[#347b4c]',
      bg: 'bg-[#e4ebe1]',
      trend: 'Healthy growth',
      trendColor: 'text-[#347b4c]',
    },
  ];

  return (
    <div className="farm-stats-grid gap-4">
      {statItems.map((stat) => (
        <div
          key={stat.key}
          className="dashboard-card p-4 lg:p-5"
        >
          <div className="flex items-start justify-between mb-3">
            <div className={`w-10 h-10 rounded-xl ${stat.bg} flex items-center justify-center`}>
              <stat.icon className={`w-5 h-5 ${stat.color}`} strokeWidth={2} />
            </div>
            <span className="stat-trend {stat.trendColor}">
              {stat.trend}
            </span>
          </div>
          <div className="space-y-1">
            <p className="stat-value">
              {stat.value}
            </p>
            <p className="stat-label">
              {stat.label}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
};
