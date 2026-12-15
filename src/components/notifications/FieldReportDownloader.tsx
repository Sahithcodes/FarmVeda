import React, { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { apiClient } from '../../services/apiClient';
import { FileText, Download, RefreshCw } from 'lucide-react';

export const FieldReportDownloader: React.FC<{ farmId?: string; fieldId?: string }> = ({ farmId, fieldId }) => {
  const { t } = useLanguage();
  const [format, setFormat] = useState<'csv' | 'pdf'>('csv');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    if (!farmId || !fieldId) return;
    setError(null);
    setGenerating(true);
    try {
      const blob = await apiClient.generateFieldReport(farmId, fieldId, format, fromDate || undefined, toDate || undefined);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `field-report-${fieldId}.${format}`;
        document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err?.message || t('fieldReportFailedText'));
    } finally {
      setGenerating(false);
    }
  };

  if (!farmId || !fieldId) {
    return null;
  }

  return (
    <section className="fv-dark-surface bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-[#F4F8F5] flex items-center gap-2">
            <FileText className="w-6 h-6 text-[#64D995]" />
            {t('fieldReportTitle')}
          </h2>
          <p className="text-xs text-[#A9BDB1] mt-1">
            {t('fieldReportSubtitle')}
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl p-3 border border-[#E45B5B]/30 bg-[#E45B5B]/10 text-[10px] text-[#E45B5B]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <label className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider shrink-0">{t('formatWordLabel')}</label>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as 'csv' | 'pdf')}
            className="flex-1 min-w-0 bg-[#0B1713] border border-[#244D3F] rounded-xl px-2.5 py-1.5 text-xs text-[#A9BDB1] focus:outline-none focus:border-[#64D995]"
          >
            <option value="csv">CSV</option>
            <option value="pdf">PDF</option>
          </select>
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <label className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider shrink-0">{t('fromWordLabel')}</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="flex-1 min-w-0 bg-[#0B1713] border border-[#244D3F] rounded-xl px-2.5 py-1.5 text-xs text-[#A9BDB1] focus:outline-none focus:border-[#64D995]"
          />
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <label className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider shrink-0">{t('toWordLabel')}</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="flex-1 min-w-0 bg-[#0B1713] border border-[#244D3F] rounded-xl px-2.5 py-1.5 text-xs text-[#A9BDB1] focus:outline-none focus:border-[#64D995]"
          />
        </div>
      </div>

      <button
        onClick={generate}
        disabled={generating}
        className="flex items-center justify-center gap-2 w-full px-4 py-3 rounded-xl text-sm font-bold text-white bg-[#2E8B57] hover:bg-[#1F6B41] transition-colors"
      >
        <Download className="w-4 h-4" />
        {t('downloadReportText', undefined, { format: format.toUpperCase() })}
      </button>
    </section>
  );
};
