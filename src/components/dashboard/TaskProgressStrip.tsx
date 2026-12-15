import React from 'react';
import { Plus, CheckCircle2, Clock, ClipboardList } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';

interface TaskProgressStripProps {
  completed: number;
  pending: number;
  onAddTask: () => void;
}

export const TaskProgressStrip: React.FC<TaskProgressStripProps> = ({
  completed,
  pending,
  onAddTask,
}) => {
  const { t } = useLanguage();
  const total = completed + pending;
  const progress = total > 0 ? (completed / total) * 100 : 0;
  const hasTasks = total > 0;

  return (
    <div className="dashboard-card task-progress-strip p-4 lg:p-5">
      {/* Progress Visualization */}
      <div className="progress-visual flex-1 min-w-0">
        {hasTasks ? (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#347b4c]" />
                  <span className="text-sm font-semibold text-[#202a23]">{t('completedWordLabel')}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#F4B740]" />
                  <span className="text-sm font-semibold text-[#F4B740]">{t('pendingWordLabel')}</span>
                </div>
              </div>
              <span className="text-sm font-bold text-[#202a23] whitespace-nowrap">{completed} / {total}</span>
            </div>

            {/* Segmented Progress Pill */}
            <div className="progress-pill mb-2">
              <div
                className="progress-pill-fill"
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between text-xs text-[#917953] gap-1">
              <span>{t('taskProgressLabel')}</span>
              <span className="font-semibold text-[#347b4c]">{Math.round(progress)}%</span>
            </div>
          </>
        ) : (
          /* Empty State - No Tasks */
          <div className="empty-state py-6">
            <div className="empty-state-icon bg-[#f4b740]/15 text-[#F4B740]">
              <ClipboardList className="w-5 h-5" />
            </div>
            <p className="empty-state-title">{t('noTasksScheduledText')}</p>
            <p className="empty-state-message">
              {t('noTasksMessageText')}
            </p>
            <button
              onClick={onAddTask}
              className="empty-state-action"
              aria-label={t('addNewTaskLabel')}
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>{t('addNewTaskLabel')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Add Task Button - Only show when there are tasks */}
      {hasTasks && (
        <div className="progress-actions">
          <button
            onClick={onAddTask}
            className="flex items-center gap-2 px-5 py-3 bg-gradient-to-r from-[#347b4c] to-[#183d2b] text-[#f7f6f0] rounded-xl font-bold text-sm hover:from-[#347b4c]/90 hover:to-[#183d2b]/90 active:scale-[0.98] transition-all shadow-lg shadow-[#183d2b]/30 flex-shrink-0 whitespace-nowrap"
            aria-label={t('addNewTaskLabel')}
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            <span>{t('addNewTaskLabel')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
