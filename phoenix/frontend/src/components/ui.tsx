import { useUi } from '../i18n';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { ComponentProps, ReactNode } from 'react';

const button = cva('button', { variants: { variant: { primary: 'primary', subtle: 'subtle', danger: 'danger' } }, defaultVariants: { variant: 'subtle' } });
export function Button({ asChild, variant, className, ...props }: ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }) {
  const Component = asChild ? Slot : 'button';
  return <Component className={twMerge(clsx(button({ variant }), className))} {...props} />;
}
export const num = (value: number | null | undefined, digits = 0) => value == null ? '—' : new Intl.NumberFormat('ru', { maximumFractionDigits: digits }).format(value);
export const percent = (value: number | null | undefined) => value == null ? '—' : num(value * 100, 1) + '%';
export const money = (value: number | null | undefined) => value == null ? '—' : num(value) + ' сум';
export const statusNames: Record<string, string> = {
  DISCARDED: 'Списано', COMPLETED: 'Завершено', UNFULFILLED: 'Не выполнено', DEFERRED: 'Перенесено',
  WAITING_RELEASE: 'Ожидает поступления', SCHEDULED: 'Запланировано', WAITING: 'В очереди',
  IDLE: 'Ожидание', RUNNING: 'В работе', FAILED: 'Отказ', OFFLINE: 'Вне смены', MAINTENANCE: 'Обслуживание',
  SETUP: 'Переналадка', CLEANING: 'Очистка', FEASIBLE: 'Допустимо', OPTIMAL: 'Оптимально',
  INFEASIBLE: 'Нет решения', UNKNOWN: 'Время истекло', PENDING: 'В ожидании', NO_SOLUTION: 'Очередь не найдена',
};
export function Status({ value }: { value: string }) {
  const t = useUi();
  return <span className={'status ' + value.toLowerCase()}>{t(statusNames[value] ?? value)}</span>;
}
export function Panel({ title, meta, children, className = '' }: { title?: string; meta?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={'panel ' + className}>{(title || meta) && <div className="panel-title"><h2>{title}</h2>{meta}</div>}{children}</section>;
}
export function ErrorBox({ error }: { error: unknown }) {
  return error ? <div className="error" role="alert">{error instanceof Error ? error.message : String(error)}</div> : null;
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
