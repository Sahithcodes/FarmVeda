import type { Language } from '../types';

export function localeFor(language: Language): string {
  return language === 'hi' ? 'hi-IN' : language === 'kn' ? 'kn-IN' : 'en-IN';
}

function toDate(value: string | number | Date): Date | null {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatLocaleDate(language: Language, value: string | number | Date, options?: Intl.DateTimeFormatOptions): string {
  const d = toDate(value);
  if (!d) return '';
  return new Intl.DateTimeFormat(localeFor(language), options || { day: 'numeric', month: 'short' }).format(d);
}

export function formatLocaleTime(language: Language, value: string | number | Date): string {
  const d = toDate(value);
  if (!d) return '';
  return new Intl.DateTimeFormat(localeFor(language), { hour: 'numeric', minute: '2-digit' }).format(d);
}

export function formatLocaleDateTime(language: Language, value: string | number | Date): string {
  const d = toDate(value);
  if (!d) return '';
  return new Intl.DateTimeFormat(localeFor(language), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(d);
}

export function formatLocaleNumber(language: Language, value: number, options?: Intl.NumberFormatOptions): string {
  if (!Number.isFinite(value)) return '';
  return new Intl.NumberFormat(localeFor(language), options).format(value);
}

export function formatLocaleDay(language: Language, value: string | number | Date): string {
  const d = toDate(value);
  if (!d) return '';
  return new Intl.DateTimeFormat(localeFor(language), { weekday: 'short' }).format(d);
}
