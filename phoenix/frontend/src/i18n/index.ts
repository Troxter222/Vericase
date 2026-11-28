import { createContext, useContext } from 'react';
import { english } from './en';

export type Locale = 'ru' | 'en';
export const Language = createContext<Locale>('ru');
export const labels = {
  overview: ['Обзор', 'Overview'], twin: ['Цифровой двойник', 'Digital Twin'],
  schedule: ['Расписание', 'Production Schedule'], products: ['Продукты и партии', 'Products & Jobs'],
  equipment: ['Оборудование', 'Equipment'], workforce: ['Персонал', 'Workforce'],
  scenarios: ['Сценарии', 'Scenario Builder'], lab: ['Лаборатория', 'Optimization Lab'],
  diagnostics: ['Диагностика сроков', 'Production Diagnostics'], benchmark: ['Эксперименты', 'Benchmark'], impact: ['Экономика', 'Business Impact'],
  reports: ['Отчёты', 'Reports'], model: ['Математическая модель', 'Mathematical Model'],
  settings: ['Настройки', 'Settings'], demo: ['Демо для жюри', 'Competition Demo'],
} as const;
export function pair(locale: Locale, russian: string, english: string) {
  return locale === 'ru' ? russian : english;
}

export function useUi() {
  const locale = useContext(Language);
  return (text: string) => locale === 'en' ? english[text] ?? text : text;
}
