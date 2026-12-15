import React, { useState, useEffect, useCallback } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { apiClient } from '../../services/apiClient';
import { RefreshCw, BarChart3, Trophy, Cpu, AlertTriangle, CheckCircle2, XCircle, Play, Clock, Timer } from 'lucide-react';

interface MlModel {
  name: string;
  path: string;
  type: string;
  model_version: string | null;
  feature_names: string[] | null;
  trained_at: string | null;
  size_bytes: number | null;
}

interface MlCandidate {
  name: string;
  validation_mae: number | null;
  status: string;
  error: string | null;
}

interface MlComparison {
  status: string;
  models: Array<{ name: string; validation_mae: number | null; status: string }>;
  best_model: string | null;
  config: Record<string, unknown> | null;
}

interface MlTrainResponse {
  trained_models: MlCandidate[];
  best_model: string | null;
  saved_artifact: string | null;
  config: Record<string, unknown> | null;
}

const formatBytes = (bytes: number | null) => {
  if (bytes == null) return '—';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const formatDate = (iso: string | null) => {
  if (!iso) return 'Not available';
  try { return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return 'Invalid date'; }
};

export const ModelComparisonDashboard: React.FC = () => {
  const { t } = useLanguage();

  const [models, setModels] = useState<MlModel[]>([]);
  const [comparison, setComparison] = useState<MlComparison | null>(null);
  const [training, setTraining] = useState<MlTrainResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [trainingLoading, setTrainingLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    try {
      setLoading(true);
      const [modelsRes, comparisonRes] = await Promise.allSettled([
        apiClient.listMlModels(),
        apiClient.mlComparison(),
      ]);
      if (modelsRes.status === 'fulfilled') setModels(modelsRes.value);
      else setModels([]);
      if (comparisonRes.status === 'fulfilled') setComparison(comparisonRes.value);
      else setComparison(null);
    } catch (err: any) {
      setError(err?.message || 'Unable to load ML model data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadModels(); }, [loadModels]);

  const handleTrain = async () => {
    setTrainingLoading(true);
    setTraining(null);
    try {
      const result = await apiClient.trainMlModels();
      setTraining(result);
      await loadModels();
    } catch (err: any) {
      setError(err?.message || 'Training failed.');
    } finally {
      setTrainingLoading(false);
    }
  };

  const bestModelName = comparison?.best_model || training?.best_model || null;
  const hasModels = models.length > 0 || (comparison?.models?.length ?? 0) > 0;

  if (loading) {
    return (
      <div className="bg-[#0B1713] text-[#F4F8F5] min-h-[400px] flex flex-col items-center justify-center p-6">
        <div className="w-14 h-14 rounded-3xl bg-[#10251F] border border-[#244D3F] flex items-center justify-center mb-4 animate-pulse">
          <Cpu className="w-7 h-7 text-[#64D995]" />
        </div>
        <h3 className="font-black text-[#F4F8F5]">{t('mlComparisonTitle')}</h3>
        <p className="text-xs text-[#A9BDB1] mt-1">{t('loadingModelArtifacts')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
            <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
              <Cpu className="w-6 h-6 text-[#64D995]" />
              <span>{t('mlComparisonTitle')}</span>
            </h2>
            <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
              {t('mlComparisonSubtitle')}
            </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadModels}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl text-xs font-bold text-[#A9BDB1] hover:text-[#64D995] hover:bg-[#17332A] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
            <button
              onClick={handleTrain}
              disabled={trainingLoading}
              className="px-4 py-2 rounded-xl bg-[#2E8B57] text-white text-xs font-bold hover:bg-[#359d63] active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Play className="w-3.5 h-3.5 mr-1.5" />
              <span>{trainingLoading ? t('trainingInProgressLabel') : t('trainModelsBtn')}</span>
            </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-[#E45B5B]/10 border border-[#E45B5B]/30 rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#E45B5B] flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-[#E45B5B] text-xs mb-1">{t('backendError') || 'Backend error'}</p>
            <p className="text-[#A9BDB1] text-xs leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      {/* Model Artifacts */}
      <section className="bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#64D995]" />
            <span>{t('availableArtifacts')}</span>
          </h3>
          {models.length === 0 && (
            <span className="text-[10px] text-[#A9BDB1]/70 uppercase tracking-wider">{t('noModelsFound')}</span>
          )}
        </div>
        {models.length === 0 ? (
          <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
            <Cpu className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
            <p className="text-sm text-[#A9BDB1]">
              {t('noArtifactsNote')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#244D3F]/60">
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('nameColumnLabel')}</th>
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('typeColumnLabel')}</th>
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('versionColumnLabel')}</th>
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('sizeColumnLabel')}</th>
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('trainedAtColumnLabel')}</th>
                  <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('featuresColumnLabel')}</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.name} className="border-b border-[#244D3F]/40 hover:bg-[#10251F]/30 transition-colors">
                    <td className="py-3 text-[#F4F8F5] font-medium">{m.name}</td>
                    <td className="py-3 text-[#A9BDB1]">{m.type}</td>
                    <td className="py-3 text-[#A9BDB1]">{m.model_version || '—'}</td>
                    <td className="py-3 text-[#A9BDB1]">{formatBytes(m.size_bytes)}</td>
                    <td className="py-3 text-[#A9BDB1]">{formatDate(m.trained_at)}</td>
                    <td className="py-3 text-[#A9BDB1]">{m.feature_names?.length ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Candidate Comparison */}
      <section className="bg-[#17332A] rounded-3xl p-6 sm:p-8 border border-[#244D3F] shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[#F4B740]" />
            <span>{t('candidateComparisonTitle')}</span>
          </h3>
          {comparison?.status === 'no_training_data' && (
            <span className="text-[10px] text-[#A9BDB1]/70 uppercase tracking-wider">{t('runTrainingToSee')}</span>
          )}
        </div>
        {comparison?.status === 'no_training_data' ? (
          <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
            <Clock className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
            <p className="text-sm text-[#A9BDB1]">
              No training run data available. Click “{t('trainModelsBtn')}” to fit candidate regressors and compare validation MAE.
            </p>
          </div>
        ) : comparison ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
              <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('candidatesWordLabel')}</p>
                <p className="text-2xl font-black text-[#64D995] mt-1">{comparison.models.length}</p>
              </div>
              <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('bestModelLabel')}</p>
                <p className="text-2xl font-black text-[#F4B740] mt-1">{bestModelName || '—'}</p>
              </div>
              <div className="bg-[#10251F] rounded-2xl p-4 border border-[#244D3F]">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('bestMaeLabel')}</p>
                <p className="text-2xl font-black text-[#64D995] mt-1">
                  {comparison.models
                    .filter(m => m.validation_mae != null)
                    .sort((a, b) => (a.validation_mae ?? Infinity) - (b.validation_mae ?? Infinity))[0]?.validation_mae?.toFixed(4) ?? '—'}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#244D3F]/60">
                    <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('modelWordLabel')}</th>
                    <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('validationMaeLabel')}</th>
                    <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('statusWordLabel')}</th>
                    <th className="pb-3 text-[#A9BDB1] font-bold uppercase tracking-wider">{t('bestWordLabel')}</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.models.map((m) => {
                    const isBest = m.name === bestModelName;
                    return (
                      <tr key={m.name} className={`border-b border-[#244D3F]/40 hover:bg-[#10251F]/30 transition-colors ${isBest ? 'bg-[#2E8B57]/10' : ''}`}>
                        <td className="py-3 text-[#F4F8F5] font-medium">{m.name}</td>
                        <td className="py-3 text-[#A9BDB1]">{m.validation_mae != null ? m.validation_mae.toFixed(4) : '—'}</td>
                        <td className="py-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${m.status === 'trained' ? 'text-[#64D995] border-[#64D995]/40 bg-[#64D995]/10' : 'text-[#A9BDB1] border-[#A9BDB1]/40 bg-[#A9BDB1]/10'}`}>
                            {m.status}
                          </span>
                        </td>
                        <td className="py-3 text-center">
                          {isBest ? (
                            <span className="text-[10px] font-bold text-[#F4B740]"><CheckCircle2 className="w-3 h-3 mr-1" /> {t('bestWordLabel')}</span>
                          ) : (
                            <span className="text-[10px] text-[#A9BDB1]/50">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        {/* Training Results (last run) */}
        {training && (
          <div className="mt-6 bg-[#10251F] rounded-2xl p-5 border border-[#244D3F]">
            <h4 className="text-xs font-bold text-[#F4F8F5] mb-3 flex items-center gap-2">
              <Timer className="w-4 h-4 text-[#64D995]" />
              {t('lastTrainingRunLabel')}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="bg-[#0B1713]/40 rounded-xl p-3 border border-[#1F3A2E]/60">
                        <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('bestWordLabel')}</p>
                <p className="text-[#F4B740] font-black">{training.best_model || '—'}</p>
              </div>
              <div className="bg-[#0B1713]/40 rounded-xl p-3 border border-[#1F3A2E]/60">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('savedArtifactLabel')}</p>
                <p className="text-[10px] text-[#64D995] font-bold truncate">{training.saved_artifact || '—'}</p>
              </div>
              <div className="bg-[#0B1713]/40 rounded-xl p-3 border border-[#1F3A2E]/60">
                <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider">{t('modelsTrainedLabel')}</p>
                <p className="text-[#F4F8F5] font-black">{training.trained_models.length}</p>
              </div>
            </div>
            <div className="mt-3">
              <p className="text-[10px] font-bold text-[#A9BDB1] uppercase tracking-wider mb-2">{t('trainingResultsLabel')}</p>
              <div className="space-y-1">
                {training.trained_models.map((m) => {
                  const isBest = m.name === training.best_model;
                  return (
                    <div key={m.name} className="flex items-center justify-between py-1.5 border-b border-[#1F3A2E]/40 last:border-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-bold ${isBest ? 'text-[#F4B740]' : 'text-[#F4F8F5]'}`}>{m.name}</span>
                        {m.validation_mae != null && (
                          <span className="text-xs text-[#A9BDB1]">MAE: {m.validation_mae.toFixed(4)}</span>
                        )}
                      </div>
                      <span className={`text-[10px] font-bold border px-2 py-0.5 rounded ${m.status === 'trained' ? 'text-[#64D995] border-[#64D995]/40 bg-[#64D995]/10' : 'text-[#E45B5B] border-[#E45B5B]/40 bg-[#E45B5B]/10'}`}>
                        {m.status}
                      </span>
                      {m.error && <span className="text-[10px] text-[#E45B5B]/70">{m.error}</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Advisory */}
      <div className="bg-[#F4B740]/10 border border-[#F4B740]/30 rounded-2xl p-4 text-xs">
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#F4B740] flex-shrink-0 mt-0.5" />
          <p className="text-[#A9BDB1] leading-relaxed">
            <span className="font-bold text-[#F4B740] uppercase tracking-wider">{t('modelTrainingWordLabel')}.</span>
            {t('trainingDescText')}
          </p>
        </div>
      </div>
    </div>
  );
};
