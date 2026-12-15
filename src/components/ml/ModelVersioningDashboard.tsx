import React, { useState, useEffect, useCallback } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { TranslationKey } from '../../i18n/translations';
import { apiClient } from '../../services/apiClient';
import {
  RefreshCw, BarChart3, Trophy, Clock, Database, Cpu, Play, ChevronRight,
  X, ArrowUpRight, TrendingUp, TrendingDown, AlertTriangle, CheckCircle2,
} from 'lucide-react';

interface MlflowExperiment {
  experiment_id: string;
  name: string;
  lifecycle_stage: string;
  artifact_location: string | null;
  creation_time: string | null;
  last_update_time: string | null;
  run_count: number;
  latest_run: {
    run_id: string;
    run_name: string | null;
    status: string | null;
    start_time: string | null;
  } | null;
}

interface MlflowRun {
  run_id: string;
  experiment_id: string;
  run_name: string | null;
  status: string | null;
  start_time: string | null;
  end_time: string | null;
  artifact_uri: string | null;
  lifecycle_stage: string | null;
  metrics: Record<string, number>;
  params: Record<string, string>;
  tags: Record<string, string>;
  artifacts?: Array<{ key: string; is_dir: boolean; file_size: number | null }>;
  cls_pr_auc: number | null;
  cls_f1: number | null;
  reg_mae: number | null;
}

interface MlflowModelVersion {
  name: string;
  version: string;
  stage: string;
  run_id: string;
  creation_time: string | null;
  last_updated: string | null;
  description: string | null;
  source: string | null;
}

const KEY_METRICS: { key: string; labelKey: TranslationKey; higherIsBetter: boolean }[] = [
  { key: 'cls_pr_auc', labelKey: 'clsPrAucLabel', higherIsBetter: true },
  { key: 'cls_f1', labelKey: 'clsF1Label', higherIsBetter: true },
  { key: 'reg_mae', labelKey: 'regMaeLabel', higherIsBetter: false },
];

const formatDateTime = (iso: string | null | undefined, locale: string, invalidText: string) => {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return invalidText; }
};

const formatMetric = (v: number | null, higherIsBetter: boolean) => {
  if (v == null) return '—';
  return v.toFixed(4);
};

const metricDelta = (a: number | null, b: number | null, higherIsBetter: boolean) => {
  if (a == null || b == null) return '';
  const delta = a - b;
  const better = higherIsBetter ? delta > 0 : delta < 0;
  const sign = delta >= 0 ? '+' : '';
  const cls = better ? 'text-[#64D995]' : 'text-[#E45B5B]';
  return (
    <span className={`text-[10px] font-bold ${cls}`}>
      {sign}{delta.toFixed(4)}
    </span>
  );
};
export const ModelVersioningDashboard: React.FC = () => {
  const { t, locale } = useLanguage();

  const [experiments, setExperiments] = useState<MlflowExperiment[]>([]);
  const [runs, setRuns] = useState<MlflowRun[]>([]);
  const [modelVersions, setModelVersions] = useState<MlflowModelVersion[]>([]);
  const [selectedExperimentId, setSelectedExperimentId] = useState<string>('');
  const [selectedRun, setSelectedRun] = useState<MlflowRun | null>(null);
  const [compareRunIds, setCompareRunIds] = useState<string[]>([]);
  const [comparison, setComparison] = useState<Array<{
    run_id: string;
    run_name: string | null;
    start_time: string | null;
    model_version: string | null;
    metrics: Record<string, number>;
    params: Record<string, string>;
  }> | null>(null);
  const [compareModal, setCompareModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadExperiments = useCallback(async () => {
    try {
      const data = await apiClient.listMlflowExperiments();
      setExperiments(data);
      if (data.length > 0 && !selectedExperimentId) {
        setSelectedExperimentId(data[0].experiment_id);
      }
    } catch (err: any) {
      setError(err?.message || t('loadExperimentsFailedText'));
    } finally {
      setLoading(false);
    }
  }, [selectedExperimentId]);

  const loadRuns = useCallback(async () => {
    if (!selectedExperimentId) return;
    try {
      const data = await apiClient.listMlflowRuns(selectedExperimentId);
      setRuns(data);
    } catch (err: any) {
      setError(err?.message || t('loadRunsFailedText'));
    }
  }, [selectedExperimentId]);

  const loadModelVersions = useCallback(async () => {
    try {
      const data = await apiClient.listMlflowModelVersions();
      setModelVersions(data);
    } catch {
      setModelVersions([]);
    }
  }, []);

  const handleCompareSelected = async () => {
    if (compareRunIds.length === 0) return;
    try {
      const data = await apiClient.compareMlflowRuns(compareRunIds);
      setComparison(data);
      setCompareModal(true);
    } catch (err: any) {
      setError(err?.message || t('compareFailedText'));
    }
  };

  useEffect(() => {
    loadExperiments();
    loadModelVersions();
  }, [loadExperiments, loadModelVersions]);

  useEffect(() => {
    loadRuns();
  }, [loadRuns]);

  const activeExperiment = experiments.find((e) => e.experiment_id === selectedExperimentId);
  const activeRuns = runs.filter((r) => r.experiment_id === selectedExperimentId);

  if (loading) {
    return (
      <div className="bg-[#0B1713] text-[#F4F8F5] min-h-[400px] flex flex-col items-center justify-center p-6">
        <div className="w-14 h-14 rounded-3xl bg-[#10251F] border border-[#244D3F] flex items-center justify-center mb-4 animate-pulse">
          <Cpu className="w-7 h-7 text-[#64D995]" />
        </div>
        <h3 className="font-black text-[#F4F8F5]">{t('mvTitle')}</h3>
        <p className="text-xs text-[#A9BDB1] mt-1">{t('mvLoadingText')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
            <Database className="w-6 h-6 text-[#64D995]" />
            <span>{t('mvTitle')}</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
            {t('mvSubtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { setExperiments([]); setLoading(true); loadExperiments(); }}
            className="px-3 py-1.5 rounded-xl text-xs font-bold text-[#A9BDB1] hover:text-[#64D995] hover:bg-[#17332A] transition-colors disabled:opacity-50"
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-[#E45B5B]/10 border border-[#E45B5B]/30 rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#E45B5B] flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-[#E45B5B] text-xs mb-1">{t('backendErrorLabel')}</p>
            <p className="text-[#A9BDB1] text-xs leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      {/* Experiments */}
      <section className="bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#64D995]" />
            <span>{t('mvExperimentsTitle')}</span>
          </h3>
          {experiments.length === 0 && (
            <span className="text-[10px] text-[#A9BDB1]/70 uppercase tracking-wider">{t('noExperimentsTrackedText')}</span>
          )}
        </div>
        {experiments.length === 0 ? (
          <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
            <Cpu className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
            <p className="text-sm text-[#A9BDB1]">
              {t('noExperimentsFoundText')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#244D3F]/60">
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('experimentWordLabel')}</th>
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('runsWordLabel')}</th>
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('lastUpdatedLabel')}</th>
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('stageWordLabel')}</th>
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider text-right">{t('actionWordLabel')}</th>
                </tr>
              </thead>
              <tbody>
                {experiments.map((exp) => {
                  const isSelected = exp.experiment_id === selectedExperimentId;
                  return (
                    <tr
                      key={exp.experiment_id}
                      onClick={() => setSelectedExperimentId(exp.experiment_id)}
                      className={`border-b border-[#244D3F]/40 hover:bg-[#10251F]/30 transition-colors cursor-pointer ${isSelected
                        ? 'bg-[#2E8B57]/10 border-[#64D995]/40'
                        : 'bg-[#10251F]'}`}
                    >
                      <td className="py-3 text-[#F4F8F5] font-medium">{exp.name}</td>
                      <td className="py-3 text-[#A9BDB1]">{exp.run_count}</td>
                      <td className="py-3 text-[#A9BDB1]">{formatDateTime(exp.last_update_time, locale, t('invalidDateText'))}</td>
                      <td className="py-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          exp.lifecycle_stage === 'active'
                            ? 'text-[#64D995] border-[#64D995]/40 bg-[#64D995]/10'
                            : 'text-[#A9BDB1] border-[#A9BDB1]/40 bg-[#A9BDB1]/10'
                        }`}>
                          {exp.lifecycle_stage}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        {exp.latest_run && (
                          <span className="text-[10px] text-[#A9BDB1]/70">
                            {exp.latest_run.run_name || exp.latest_run.run_id}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Runs for selected experiment */}
      {selectedExperimentId && activeExperiment &&
        <div>
          <section className="bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-[#64D995]" />
                <span>{t('runsForExperimentTitle', undefined, { name: activeExperiment.name })}</span>
              </h3>
              <div className="flex items-center gap-2">
                <select
                  value={compareRunIds.length > 0 ? 'compare' : ''}
                  onChange={(e) => {
                    if (e.target.value === 'compare' && compareRunIds.length > 0) {
                      handleCompareSelected();
                    }
                  }}
                  className="bg-[#0B1713] border border-[#244D3F] rounded-xl px-2 py-1.5 text-xs text-[#A9BDB1] focus:outline-none focus:border-[#64D995]"
                  disabled={compareRunIds.length === 0}
                >
                  <option value="">{compareRunIds.length > 0 ? t('compareSelectedText', undefined, { n: compareRunIds.length }) : t('selectRunsToCompareText')}</option>
                </select>
              </div>
            </div>
            {activeRuns.length === 0 ? (
              <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
                <Clock className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
                <p className="text-sm text-[#A9BDB1]">{t('noRunsTrackedText')}</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#244D3F]/60">
                      <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('runWordLabel')}</th>
                      <th className="pb-3 text-right text-[#A9BDB1] font-bold uppercase tracking-wider">{t('startWordLabel')}</th>
                      <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('statusLabel')}</th>
                      {KEY_METRICS.map((m) => (
                        <th key={m.key} className="pb-3 text-right text-[#A9BDB1] font-bold uppercase tracking-wider">{t(m.labelKey)}</th>
                      ))}
                      <th className="pb-3 text-right text-[#A9BDB1] font-bold uppercase tracking-wider text-right">{t('actionWordLabel')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeRuns.map((run) => {
                      const isSelected = selectedRun?.run_id === run.run_id;
                      const isCompareSelected = compareRunIds.includes(run.run_id);
                      return (
                        <tr
                          key={run.run_id}
                          onClick={() => setSelectedRun(isSelected ? null : run)}
                          className={`border-b border-[#244D3F]/40 hover:bg-[#10251F]/30 transition-colors cursor-pointer ${isSelected
                            ? 'bg-[#2E8B57]/10 border-[#64D995]/40'
                            : 'bg-[#10251F]'}`}
                        >
                          <td className="py-3 text-[#F4F8F5] font-medium truncate max-w-[200px]">
                            {run.run_name || run.run_id}
                            <span className="ml-1 text-[10px] text-[#A9BDB1]/50">({run.run_id.slice(0, 8)})</span>
                          </td>
                          <td className="py-3 text-right text-[#A9BDB1]">{formatDateTime(run.start_time, locale, t('invalidDateText'))}</td>
                          <td className="py-3 text-[#A9BDB1]">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                              run.status === 'FINISHED' || run.status === '3'
                                ? 'text-[#64D995] border-[#64D995]/40 bg-[#64D995]/10'
                                : run.status === 'FAILED' || run.status === '4'
                                  ? 'text-[#E45B5B] border-[#E45B5B]/40 bg-[#E45B5B]/10'
                                  : 'text-[#A9BDB1] border-[#A9BDB1]/40 bg-[#A9BDB1]/10'
                            }`}>
                              {run.status === '3' ? t('runFinishedLabel') : run.status === '4' ? t('runFailedLabel') : run.status || '—'}
                            </span>
                          </td>
                          {KEY_METRICS.map((m) => {
                            const v = run.metrics[m.key];
                            return (
                              <td key={m.key} className="py-3 text-right">
                                <span className={`font-mono text-[#F4F8F5] ${v == null ? 'text-[#A9BDB1]/50' : ''}`}>
                                  {formatMetric(v, m.higherIsBetter)}
                                </span>
                              </td>
                            );
                          })}
                          <td className="py-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <input
                                type="checkbox"
                                checked={isCompareSelected}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setCompareRunIds((prev) => [...prev, run.run_id]);
                                  } else {
                                    setCompareRunIds((prev) => prev.filter((id) => id !== run.run_id));
                                  }
                                }}
                                className="rounded text-[#64D995] bg-[#0B1713] border-[#244D3F] focus:ring-[#64D995]"
                              />
                              <button
                                onClick={(ev) => { ev.stopPropagation(); setSelectedRun(isSelected ? null : run); }}
                                className="p-1.5 rounded text-[#A9BDB1] hover:text-[#64D995] hover:bg-[#17332A] transition-colors"
                                title={t('viewRunDetailsTitle')}
                              >
                                <ChevronRight className={`w-3 h-3 ${isSelected ? 'text-[#64D995]' : 'text-[#A9BDB1]/50'}`} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Run detail panel */}
          {selectedRun && (
            <section className="bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
                    <ChevronRight className="w-4 h-4 text-[#64D995]" />
                    <span>{t('runDetailsTitle', undefined, { name: selectedRun.run_name || selectedRun.run_id })}</span>
                  </h3>
                  <p className="text-xs text-[#A9BDB1] mt-1">
                    {formatDateTime(selectedRun.start_time, locale, t('invalidDateText'))} · {selectedRun.status === '3' ? t('runFinishedLabel') : selectedRun.status || '—'}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedRun(null)}
                  className="p-1.5 rounded text-[#A9BDB1] hover:text-[#E45B5B] hover:bg-[#17332A] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
                <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                  <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('modelVersionWordLabel')}</p>
                  <p className="text-[#F4F8F5] font-mono text-sm">{selectedRun.params.model_version || '—'}</p>
                </div>
                <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                  <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('sequenceLengthLabel')}</p>
                  <p className="text-[#F4F8F5] font-mono text-sm">{selectedRun.params.sequence_length || '—'}</p>
                </div>
                <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                  <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('purgeGapLabel')}</p>
                  <p className="text-[#F4F8F5] font-mono text-sm">{selectedRun.params.purge_gap_hours || '—'}</p>
                </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-xs font-bold text-[#F4F8F5] mb-3 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#64D995]" />
                  {t('keyMetricsTitle')}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {KEY_METRICS.map((m) => {
                    const v = selectedRun.metrics[m.key];
                    return (
                      <div key={m.key} className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                        <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t(m.labelKey)}</p>
                        <p className="text-2xl font-black font-mono text-[#F4F8F5] mt-1">
                          {v == null ? '—' : v.toFixed(4)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4 mt-6">
                <h4 className="text-xs font-bold text-[#F4F8F5] mb-3 flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#64D995]" />
                  {t('parametersTitle')}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {Object.entries(selectedRun.params).map(([k, v]) => (
                    <div key={k} className="flex justify-between items-start bg-[#10251F]/50 rounded-xl p-3 border border-[#244D3F]/50">
                      <span className="text-[10px] text-[#A9BDB1] font-mono">{k}</span>
                      <span className="text-[10px] text-[#F4F8F5] font-mono truncate">{v}</span>
                    </div>
                  ))}
                </div>
              </div>

              {selectedRun.artifacts && selectedRun.artifacts.length > 0 && (
                <div className="mt-6">
                  <h4 className="text-xs font-bold text-[#F4F8F5] mb-3 flex items-center gap-2">
                    <ArrowUpRight className="w-4 h-4 text-[#64D995]" />
                    {t('artifactsTitle')}
                  </h4>
                  <div className="space-y-1">
                    {selectedRun.artifacts.map((a) => (
                      <div key={a.key} className="flex justify-between items-center bg-[#10251F]/50 rounded-xl p-2 border border-[#244D3F]/50">
                        <span className="text-[10px] text-[#F4F8F5]">{a.key}</span>
                        <span className="text-[10px] text-[#A9BDB1]/70">{a.file_size != null ? `${a.file_size} B` : t('dirWordLabel')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      }

      {/* Model Versions */}
      <section className="bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[#F4B740]" />
            <span>{t('registeredModelVersionsTitle')}</span>
          </h3>
        </div>
        {modelVersions.length === 0 ? (
          <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
            <Trophy className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
            <p className="text-sm text-[#A9BDB1]">{t('noRegisteredVersionsText')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#244D3F]/60">
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('modelNameLabel')}</th>
                  <th className="pb-3 text-center text-[#A9BDB1] font-bold uppercase tracking-wider">{t('versionWordLabel')}</th>
                  <th className="pb-3 text-center text-[#A9BDB1] font-bold uppercase tracking-wider">{t('stageWordLabel')}</th>
                  <th className="pb-3 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">{t('runIdLabel')}</th>
                  <th className="pb-3 text-left text-[#A9BDB1] font-bold uppercase tracking-wider">{t('lastUpdatedLabel')}</th>
                </tr>
              </thead>
              <tbody>
                {modelVersions.map((mv) => (
                  <tr key={`${mv.name}-${mv.version}`} className="border-b border-[#244D3F]/40 bg-[#10251F]">
                    <td className="py-3 text-[#F4F8F5] font-medium">{mv.name}</td>
                    <td className="py-3 text-center text-[#F4F8F5] font-mono font-bold">{mv.version}</td>
                    <td className="py-3 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        mv.stage === 'Production'
                          ? 'text-[#64D995] border-[#64D995]/40 bg-[#64D995]/10'
                          : mv.stage === 'Staging'
                            ? 'text-[#F4B740] border-[#F4B740]/40 bg-[#F4B740]/10'
                            : 'text-[#A9BDB1] border-[#A9BDB1]/40 bg-[#A9BDB1]/10'
                      }`}>
                        {mv.stage}
                      </span>
                    </td>
                    <td className="py-3 text-left text-[#A9BDB1]/70 font-mono text-xs truncate max-w-[200px]">{mv.run_id}</td>
                    <td className="py-3 text-left text-[#A9BDB1]">{formatDateTime(mv.last_updated, locale, t('invalidDateText'))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Advisory */}
      <div className="bg-[#F4B740]/10 border border-[#F4B740]/30 rounded-2xl p-4 text-xs">
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#F4B740] flex-shrink-0 mt-0.5" />
          <p className="text-[#A9BDB1] leading-relaxed">
            <span className="font-bold text-[#F4B740] uppercase tracking-wider">{t('mvAdvisoryTitle')}</span>
            {t('mvAdvisoryText')}
          </p>
        </div>
      </div>
    </div>
  );
};
