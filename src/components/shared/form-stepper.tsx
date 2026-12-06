'use client';

import { Check, CircleAlert } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

export interface StepItem {
  id: number;
  label: string;
  /** complete = กรอกครบ, issue = เคยเข้ามาแล้วแต่ยังขาดข้อมูล, idle = ยังไม่ถึง */
  state: 'complete' | 'issue' | 'idle';
}

/**
 * ตัวบอกขั้นตอนของฟอร์มหลายขั้น (ข้อ 13) — กดข้ามไปขั้นใดก็ได้ ข้อมูลไม่หาย
 * จอกว้าง: แสดงทุกขั้นเชื่อมกันด้วยเส้นประ · จอแคบ: แสดง “ขั้นที่ x จาก y” พร้อมจุดนำทาง
 */
export function FormStepper({
  steps,
  current,
  onSelect,
  label,
}: {
  steps: readonly StepItem[];
  current: number;
  onSelect: (id: number) => void;
  label: string;
}) {
  const active = steps.find((step) => step.id === current);
  return (
    <nav aria-label={label}>
      <p className="mb-2 text-label text-muted-foreground sm:hidden">
        ขั้นที่ {current} จาก {steps.length}:{' '}
        <span className="font-semibold text-foreground">{active?.label}</span>
      </p>
      <ol className="flex items-center sm:items-start">
        {steps.map((step, index) => {
          const isCurrent = step.id === current;
          return (
            <li key={step.id} className={cn('flex items-center sm:items-start', index > 0 && 'flex-1')}>
              {index > 0 ? <span aria-hidden className="thread-x mx-1.5 flex-1 sm:mx-3 sm:mt-[1.125rem]" /> : null}
              <button
                type="button"
                onClick={() => onSelect(step.id)}
                aria-current={isCurrent ? 'step' : undefined}
                className="group flex flex-col items-center gap-1.5 rounded-control outline-offset-4"
              >
                <span
                  className={cn(
                    'grid size-9 place-items-center rounded-full border text-label font-semibold transition-colors duration-150',
                    isCurrent
                      ? 'border-accent bg-accent text-white'
                      : step.state === 'complete'
                        ? 'border-accent bg-accent-soft text-accent group-hover:bg-rose-soft'
                        : step.state === 'issue'
                          ? 'border-warning bg-warning-soft text-warning'
                          : 'border-border-strong bg-surface text-muted-foreground group-hover:border-accent group-hover:text-accent',
                  )}
                >
                  {!isCurrent && step.state === 'complete' ? (
                    <Check className="size-4" strokeWidth={2.5} aria-hidden />
                  ) : !isCurrent && step.state === 'issue' ? (
                    <CircleAlert className="size-4" strokeWidth={2} aria-hidden />
                  ) : (
                    step.id
                  )}
                </span>
                <span
                  className={cn(
                    'hidden max-w-28 text-center text-caption leading-tight sm:block',
                    isCurrent ? 'font-semibold text-accent' : 'text-muted-foreground group-hover:text-foreground',
                  )}
                >
                  {step.label}
                </span>
                <span className="sr-only">
                  {step.label}
                  {isCurrent ? ' (ขั้นปัจจุบัน)' : step.state === 'complete' ? ' (ครบแล้ว)' : step.state === 'issue' ? ' (ยังไม่ครบ)' : ''}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
