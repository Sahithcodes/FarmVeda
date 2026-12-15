import { DailyActivity, Recommendation } from '../types';
import { TranslationKey } from './translations';

export type TranslateFn = (
  key: TranslationKey,
  fallback?: string,
  params?: Record<string, string | number>,
) => string;

export function localizedRecommendation(
  rec: Recommendation,
  t: TranslateFn,
): { title: string; message: string; actionText?: string } {
  switch (rec.id) {
    case 'rec-01':
      return {
        title: t('seedRec01Title'),
        message: t('seedRec01Message', undefined, { field: 'North Paddy Block', pct: 68 }),
        actionText: t('seedRec01Action'),
      };
    case 'rec-02':
      return {
        title: t('seedRec02Title'),
        message: t('seedRec02Message', undefined, { field: 'Veggie Polyhouse', pct: 38 }),
        actionText: t('seedRec02Action'),
      };
    case 'rec-03':
      return {
        title: t('seedRec03Title'),
        message: t('seedRec03Message', undefined, { mm: 12 }),
        actionText: t('seedRec03Action'),
      };
    case 'rec-04':
      return {
        title: t('seedRec04Title'),
        message: t('seedRec04Message', undefined, { code: 'SN-WHEAT-04', hours: 16 }),
        actionText: t('seedRec04Action'),
      };
    default:
      return { title: rec.title, message: rec.message, actionText: rec.actionText };
  }
}

export function localizedActivity(
  activity: DailyActivity,
  t: TranslateFn,
): { title: string; description: string } {
  switch (activity.id) {
    case 'act-01':
      return {
        title: t('seedAct01Title'),
        description: t('seedAct01Desc', undefined, { field: 'North Paddy Block' }),
      };
    case 'act-02':
      return { title: t('seedAct02Title'), description: t('seedAct02Desc') };
    case 'act-03':
      return { title: t('seedAct03Title'), description: t('seedAct03Desc') };
    case 'act-04':
      return { title: t('seedAct04Title'), description: t('seedAct04Desc') };
    case 'act-05':
      return { title: t('seedAct05Title'), description: t('seedAct05Desc') };
    case 'act-06':
      return { title: t('seedAct06Title'), description: t('seedAct06Desc') };
    default:
      return { title: activity.title, description: activity.description };
  }
}
