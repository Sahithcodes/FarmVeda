import React, { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { SensorReading, Farm, Field } from '../../types';
import { apiClient } from '../../services/apiClient';
import {
  Download, Printer, FileText, Clock, Calendar, File, FileSpreadsheet,
  AlertCircle, CheckCircle2,
} from 'lucide-react';

interface ReportsViewProps {
  readingsHistory: SensorReading[];
  farms: Farm[];
  fields: Field[];
  selectedFarmId: string;
  selectedFieldId: string;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  readingsHistory,
  farms,
  fields,
  selectedFarmId,
  selectedFieldId,
}) => {
  const { language } = useLanguage();
  const [exporting, setExporting] = useState<'csv' | 'word' | 'print' | null>(null);
  const [lastExported, setLastExported] = useState<string | null>(null);

  const field = fields.find((f) => f.id === selectedFieldId);
  const farm = farms.find((f) => f.id === selectedFarmId);

  const filteredReadings = readingsHistory.filter(
    (r) => !selectedFieldId || r.fieldId === selectedFieldId
  );

  const exportCsv = () => {
    setExporting('csv');
    const headers = ['Date','Time','Moisture %','Temperature C','Humidity %','Rainfall Mm','Irrigation'];
    const rows = filteredReadings.map((r) => {
      const d = new Date(r.timestamp);
      return [
        d.toISOString().split('T')[0],
        d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        r.moisturePercent,
        r.temperatureC,
        r.humidityPercent,
        r.rainfallMm,
        r.irrigationActive ? 'ON' : 'OFF',
      ];
    });
    const csv = [headers, ...rows].map((row) => row.map((cell) => `"${cell}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `farmveda-report-${selectedFieldId || 'all'}-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setLastExported('CSV');
    setTimeout(() => { setExporting(null); setLastExported(null); }, 2000);
  };

  const exportWord = () => {
    setExporting('word');
    const html = `
<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>FarmVeda Report</title>
<style>body{font-family:sans-serif;color:#333;}h1{color:#2E8B57;}table{border-collapse:collapse;width:100%;}th,td{border:1px solid #ccc;padding:8px;text-align:left;}th{background:#f4f8f5;}</style></head>
<body>
<h1>FarmVeda Field Report</h1>
<p><strong>Field:</strong> ${field?.name || 'All Fields'}</p>
<p><strong>Farm:</strong> ${farm?.name || 'All Farms'}</p>
<p><strong>Generated:</strong> ${new Date().toLocaleString()}</p>
<table><thead><tr><th>Date</th><th>Time</th><th>Moisture %</th><th>Temp C</th><th>Humidity %</th><th>Rainfall Mm</th><th>Irrigation</th></tr></thead><tbody>
${filteredReadings.map((r) => {
  const d = new Date(r.timestamp);
  return `<tr><td>${d.toISOString().split('T')[0]}</td><td>${d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</td><td>${r.moisturePercent}</td><td>${r.temperatureC}</td><td>${r.humidityPercent}</td><td>${r.rainfallMm}</td><td>${r.irrigationActive ? 'ON' : 'OFF'}</td></tr>`;
}).join('')}
</tbody></table>
</body></html>`;
    const blob = new Blob([html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `farmveda-report-${selectedFieldId || 'all'}-${new Date().toISOString().split('T')[0]}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setLastExported('Word');
    setTimeout(() => { setExporting(null); setLastExported(null); }, 2000);
  };

  const exportPrint = () => {
    setExporting('print');
    setLastExported('Print');
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.document.write(`
<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>FarmVeda Report</title>
<style>
body{font-family:sans-serif;color:#333;padding:20px;}
h1{color:#2E8B57;margin-bottom:10px;}
.sub{color:#666;font-size:12px;margin-bottom:20px;}
table{border-collapse:collapse;width:100%;margin-bottom:20px;}
th,td{border:1px solid #ccc;padding:6px;text-align:left;font-size:12px;}
th{background:#f4f8f5;color:#1a3a2e;}
@media print{body{padding:0;} .no-print{display:none;}}
</style></head>
<body>
<h1>FarmVeda Field Report</h1>
<p class="sub"><strong>Field:</strong> ${field?.name || 'All Fields'} | <strong>Farm:</strong> ${farm?.name || 'All Farms'} | <strong>Generated:</strong> ${new Date().toLocaleString()}</p>
<table><thead><tr><th>Date</th><th>Time</th><th>Moisture %</th><th>Temp C</th><th>Humidity %</th><th>Rainfall Mm</th><th>Irrigation</th></tr></thead><tbody>
${filteredReadings.map((r) => {
  const d = new Date(r.timestamp);
  return `<tr><td>${d.toISOString().split('T')[0]}</td><td>${d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</td><td>${r.moisturePercent}</td><td>${r.temperatureC}</td><td>${r.humidityPercent}</td><td>${r.rainfallMm}</td><td>${r.irrigationActive ? 'ON' : 'OFF'}</td></tr>`;
}).join('')}
</tbody></table>
<button class="no-print" onclick="window.print()" style="padding:8px 16px;background:#2E8B57;color:#fff;border:none;border-radius:6px;cursor:pointer;">Print / Save as PDF</button>
</body></html>`);
    printWindow.document.close();
    setTimeout(() => { setExporting(null); setLastExported(null); }, 2000);
  };

  const totalReadings = filteredReadings.length;
  const avgMoisture = totalReadings > 0
    ? Math.round(filteredReadings.reduce((s, r) => s + r.moisturePercent, 0) / totalReadings)
    : 0;
  const totalRainfall = filteredReadings.reduce((s, r) => s + r.rainfallMm, 0);
  const irrigations = filteredReadings.filter((r) => r.irrigationActive).length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
            <FileText className="w-6 h-6 text-[#64D995]" />
            <span>{language === 'hi' ? 'à¤°à¤¾à¤¸à¥€ à¤¸à¥‡à¤Ÿà¤¿à¤‚à¤—à¥à¤¸' : language === 'kn' ? 'à²°à²¾à²¸à³à²¤à²¾à²ªà²®à³ à²¸à³†à²Ÿà³à²Ÿà²¿à²‚à²—à³â€Œà²—à²³à³' : 'Reports & Exports'}</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
            Generate and export field reports in CSV, Word, or print-to-PDF formats.
          </p>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-[#17332A] rounded-3xl p-5 border border-[#244D3F] shadow-xl">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Readings</p>
          <p className="text-2xl font-black text-[#F4F8F5] mt-1">{totalReadings}</p>
        </div>
        <div className="bg-[#17332A] rounded-3xl p-5 border border-[#244D3F] shadow-xl">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Avg Moisture</p>
          <p className="text-2xl font-black text-[#64D995] mt-1">{avgMoisture}%</p>
        </div>
        <div className="bg-[#17332A] rounded-3xl p-5 border border-[#244D3F] shadow-xl">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Rainfall</p>
          <p className="text-2xl font-black text-[#F4B740] mt-1">{totalRainfall} mm</p>
        </div>
        <div className="bg-[#17332A] rounded-3xl p-5 border border-[#244D3F] shadow-xl">
          <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">Irrigations</p>
          <p className="text-2xl font-black text-[#A9BDB1] mt-1">{irrigations}</p>
        </div>
      </div>

      {/* Export buttons */}
      <div className="bg-[#17332A] rounded-3xl p-6 shadow-xl border border-[#244D3F]">
        <h3 className="font-extrabold text-base text-[#F4F8F5] mb-4 flex items-center gap-2">
          <File className="w-4 h-4 text-[#64D995]" />
          <span>Export Report</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            onClick={exportCsv}
            disabled={exporting === 'csv'}
            className={`flex items-center justify-center gap-2 p-4 rounded-2xl bg-[#10251F] hover:bg-[#1D4033] border border-[#244D3F] text-[#F4F8F5] font-extrabold text-xs sm:text-sm transition-all min-h-[52px] cursor-pointer ${exporting === 'csv' ? 'opacity-60' : ''}`}
          >
            <FileSpreadsheet className="w-4 h-4 text-[#64D995]" />
            <span>{exporting === 'csv' ? 'Exporting CSV…' : 'Export CSV'}</span>
          </button>
          <button
            onClick={exportWord}
            disabled={exporting === 'word'}
            className={`flex items-center justify-center gap-2 p-4 rounded-2xl bg-[#10251F] hover:bg-[#1D4033] border border-[#244D3F] text-[#F4F8F5] font-extrabold text-xs sm:text-sm transition-all min-h-[52px] cursor-pointer ${exporting === 'word' ? 'opacity-60' : ''}`}
          >
            <FileText className="w-4 h-4 text-[#64D995]" />
            <span>{exporting === 'word' ? 'Exporting Word…' : 'Export Word (.doc)'}</span>
          </button>
          <button
            onClick={exportPrint}
            disabled={exporting === 'print'}
            className={`flex items-center justify-center gap-2 p-4 rounded-2xl bg-[#10251F] hover:bg-[#1D4033] border border-[#244D3F] text-[#F4F8F5] font-extrabold text-xs sm:text-sm transition-all min-h-[52px] cursor-pointer ${exporting === 'print' ? 'opacity-60' : ''}`}
          >
            <Printer className="w-4 h-4 text-[#64D995]" />
            <span>{exporting === 'print' ? 'Preparing Print…' : 'Print / Save PDF'}</span>
          </button>
        </div>
      </div>

      {lastExported && (
        <div className="p-4 bg-[#1D4033] border border-[#244D3F] rounded-2xl text-xs sm:text-sm font-extrabold text-[#64D995] flex items-center gap-2 shadow-md animate-fade-in">
          <CheckCircle2 className="w-5 h-5 text-[#64D995] flex-shrink-0" />
          <span>{lastExported} exported successfully</span>
        </div>
      )}

      {/* Preview table */}
      <div className="bg-[#17332A] rounded-3xl p-6 shadow-xl border border-[#244D3F]">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#64D995]" />
            <span>Data Preview</span>
          </h3>
          <span className="text-[10px] text-[#A9BDB1] font-bold">{totalReadings} records{filteredReadings.length !== readingsHistory.length ? ` (filtered)` : ''}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="text-[#A9BDB1] border-b border-[#244D3F]">
                <th className="pb-2 font-bold text-[#F4F8F5]">Date</th>
                <th className="pb-2 font-bold text-[#F4F8F5]">Time</th>
                <th className="pb-2 font-bold text-[#F4F8F5]">Moisture %</th>
                <th className="pb-2 font-bold text-[#F4F8F5]">Temp C</th>
                <th className="pb-2 font-bold text-[#F4F8F5]">Humidity %</th>
                <th className="pb-2 font-bold text-[#F4F8F5]">Rainfall Mm</th>
                <th className="pb-2 font-bold text-[#F4F8F5]">Irrigation</th>
              </tr>
            </thead>
            <tbody>
              {filteredReadings.slice(0, 10).map((r) => {
                const d = new Date(r.timestamp);
                return (
                  <tr key={r.id || r.timestamp} className="border-b border-[#244D3F]/40 hover:bg-[#10251F]/30 transition-colors">
                    <td className="py-2 text-[#F4F8F5]">{d.toISOString().split('T')[0]}</td>
                    <td className="py-2 text-[#F4F8F5]">{d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                    <td className="py-2 text-[#F4F8F5]">{r.moisturePercent}</td>
                    <td className="py-2 text-[#F4F8F5]">{r.temperatureC}</td>
                    <td className="py-2 text-[#F4F8F5]">{r.humidityPercent}</td>
                    <td className="py-2 text-[#F4F8F5]">{r.rainfallMm}</td>
                    <td className="py-2">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${r.irrigationActive ? 'text-[#64D995] bg-[#64D995]/20' : 'text-[#A9BDB1] bg-[#A9BDB1]/20'}`}>
                        {r.irrigationActive ? 'ON' : 'OFF'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {filteredReadings.length === 0 && (
                <tr><td colSpan={7} className="py-4 text-center text-[#A9BDB1]">No data available for the selected field.</td></tr>
              )}
              {filteredReadings.length > 10 && (
                <tr><td colSpan={7} className="py-2 text-center text-[#A9BDB1]/70 text-[10px]">{filteredReadings.length - 10} more records…</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
