'use client';

import { CalendarPlus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormField } from '@/components/shared/form-field';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { LEAVE_DAY_MODES, type LeaveDayMode } from '@/config/reference';
import { cn } from '@/lib/utils/cn';
import { eachDate, formatThaiDateFull, schoolWeekday } from '@/lib/utils/thai-date';
import type { ClassLeaveDay } from '@/schemas/database/class-leave';
import { MAX_DAYS_PER_REQUEST } from '@/schemas/forms/class-leave';
import type { PeriodDef } from '@/services/class-leave-impact';
import { ImpactPanel, type ImpactState } from './impact-panel';

/** เลขคาบที่ให้เลือกเมื่อโรงเรียนยังไม่ได้ตั้งค่าคาบเรียนในระบบ */
const FALLBACK_PERIODS = Array.from({ length: 10 }, (_, index) => index + 1);

function PeriodToggles({
  periods,
  value,
  onChange,
  groupLabel,
}: {
  periods: readonly PeriodDef[];
  value: readonly number[];
  onChange: (next: number[]) => void;
  groupLabel: string;
}) {
  const teaching = periods.filter((period) => period.isTeaching);
  const options =
    teaching.length > 0
      ? teaching.map((period) => ({ no: period.periodNo, time: `${period.startTime}–${period.endTime}` }))
      : FALLBACK_PERIODS.map((no) => ({ no, time: null }));
  const selected = new Set(value);
  return (
    <div role="group" aria-label={groupLabel} className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const pressed = selected.has(option.no);
        return (
          <button
            key={option.no}
            type="button"
            aria-pressed={pressed}
            title={option.time ?? undefined}
            onClick={() =>
              onChange(
                pressed
                  ? value.filter((no) => no !== option.no)
                  : [...value, option.no].sort((a, b) => a - b),
              )
            }
            className={cn(
              'flex h-10 min-w-10 flex-col items-center justify-center rounded-control border px-2 text-label leading-none transition-colors duration-150',
              pressed
                ? 'border-accent bg-accent font-semibold text-white'
                : 'border-border-strong bg-surface text-foreground hover:border-accent hover:text-accent',
            )}
          >
            <span className="sr-only">คาบ </span>
            {option.no}
          </button>
        );
      })}
    </div>
  );
}

export function StepSchedule({
  days,
  onChange,
  periods,
  impact,
  cumulativeWarning,
  onRetryImpact,
  error,
}: {
  days: readonly ClassLeaveDay[];
  onChange: (next: ClassLeaveDay[]) => void;
  periods: readonly PeriodDef[];
  impact: ImpactState;
  cumulativeWarning: number | null;
  onRetryImpact: () => void;
  error?: string;
}) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [mode, setMode] = useState<LeaveDayMode>('periods');
  const [periodNos, setPeriodNos] = useState<number[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const hasPeriodSetup = periods.some((period) => period.isTeaching);
  const modes = hasPeriodSetup ? LEAVE_DAY_MODES : LEAVE_DAY_MODES.filter((item) => item.id === 'periods');

  const addDays = () => {
    setFormError(null);
    if (!start) {
      setFormError('กรุณาเลือกวันที่');
      return;
    }
    const last = end && end >= start ? end : start;
    if (end && end < start) {
      setFormError('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
      return;
    }
    if (mode === 'periods' && periodNos.length === 0) {
      setFormError('กรุณาเลือกคาบเรียนอย่างน้อย 1 คาบ');
      return;
    }
    const range = eachDate(start, last, MAX_DAYS_PER_REQUEST + 14);
    // ช่วงหลายวัน: ข้ามเสาร์–อาทิตย์ให้ · วันเดียว: ใช้วันที่ผู้ใช้เลือกตรง ๆ (ระบบจะเตือนถ้าเป็นวันหยุด)
    const dates = range.length > 1 ? range.filter((date) => schoolWeekday(date) <= 5) : range;
    if (dates.length === 0) {
      setFormError('ช่วงวันที่ที่เลือกมีแต่วันเสาร์–อาทิตย์');
      return;
    }
    const merged = new Map(days.map((day) => [day.date, day]));
    for (const date of dates) {
      merged.set(date, { date, mode, periodNos: mode === 'periods' ? [...periodNos] : [] });
    }
    if (merged.size > MAX_DAYS_PER_REQUEST) {
      setFormError(`ขอได้ไม่เกิน ${MAX_DAYS_PER_REQUEST} วันต่อคำร้อง`);
      return;
    }
    const replaced = dates.filter((date) => days.some((day) => day.date === date)).length;
    onChange(Array.from(merged.values()).sort((a, b) => a.date.localeCompare(b.date)));
    if (replaced > 0) toast.message(`ปรับคาบของวันที่มีอยู่แล้ว ${replaced} วัน`);
    setStart('');
    setEnd('');
  };

  const update = (date: string, patch: Partial<ClassLeaveDay>) =>
    onChange(days.map((day) => (day.date === date ? { ...day, ...patch } : day)));

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="cl-add-day" className="flex flex-col gap-4">
        <h3 id="cl-add-day" className="text-subheading font-semibold">
          เพิ่มวันที่ขอเวลาเรียน
        </h3>
        {!hasPeriodSetup ? (
          <Notice tone="warning" title="ยังไม่ได้ตั้งค่าคาบเรียนในระบบ">
            จึงเลือกได้เฉพาะแบบรายคาบโดยระบุเลขคาบเอง การขอครึ่งวันและเต็มวันจะใช้ได้เมื่อผู้ดูแลตั้งค่าคาบเรียนแล้ว
          </Notice>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto] lg:items-end">
          <FormField id="cl-day-start" label="วันที่" required>
            <Input id="cl-day-start" type="date" value={start} onChange={(event) => setStart(event.target.value)} />
          </FormField>
          <FormField id="cl-day-end" label="ถึงวันที่ (ถ้าขอหลายวัน)">
            <Input
              id="cl-day-end"
              type="date"
              value={end}
              min={start || undefined}
              onChange={(event) => setEnd(event.target.value)}
            />
          </FormField>
          <FormField id="cl-day-mode" label="รูปแบบ">
            <Select id="cl-day-mode" value={mode} onChange={(event) => setMode(event.target.value as LeaveDayMode)}>
              {modes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </Select>
          </FormField>
          <Button onClick={addDays}>
            <CalendarPlus className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
            เพิ่มวัน
          </Button>
        </div>
        {mode === 'periods' ? (
          <div className="flex flex-col gap-2">
            <p className="text-label font-medium">คาบที่ขอ</p>
            <PeriodToggles periods={periods} value={periodNos} onChange={setPeriodNos} groupLabel="คาบที่ขอของวันที่จะเพิ่ม" />
          </div>
        ) : null}
        {formError ? (
          <p role="alert" className="text-label font-medium text-danger">
            {formError}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="cl-days" className="flex flex-col gap-3">
        <h3 id="cl-days" className="text-subheading font-semibold">
          วันที่ขอ{' '}
          {days.length > 0 ? <span className="font-normal text-muted-foreground">{days.length} วัน</span> : null}
        </h3>
        {error ? (
          <p role="alert" className="text-label font-medium text-danger">
            {error}
          </p>
        ) : null}
        {days.length === 0 ? (
          <div className="rounded-input border border-dashed border-border-strong">
            <EmptyState compact illustration="empty-calendar" title="ยังไม่ได้เพิ่มวัน" description="เลือกวันที่และคาบด้านบน แล้วกด “เพิ่มวัน”" />
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {days.map((day) => (
              <li key={day.date} className="flex flex-col gap-3 rounded-input border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-body font-semibold">{formatThaiDateFull(day.date)}</p>
                  <div className="flex items-center gap-2">
                    <Select
                      aria-label={`รูปแบบของ${formatThaiDateFull(day.date)}`}
                      value={day.mode}
                      onChange={(event) =>
                        update(day.date, {
                          mode: event.target.value as LeaveDayMode,
                          periodNos: event.target.value === 'periods' ? day.periodNos : [],
                        })
                      }
                      className="h-9 w-40"
                    >
                      {modes.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`นำ${formatThaiDateFull(day.date)}ออก`}
                      onClick={() => onChange(days.filter((item) => item.date !== day.date))}
                    >
                      <Trash2 className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                    </Button>
                  </div>
                </div>
                {day.mode === 'periods' ? (
                  <>
                    <PeriodToggles
                      periods={periods}
                      value={day.periodNos}
                      onChange={(next) => update(day.date, { periodNos: next })}
                      groupLabel={`คาบที่ขอของ${formatThaiDateFull(day.date)}`}
                    />
                    {day.periodNos.length === 0 ? (
                      <p role="alert" className="text-caption font-medium text-danger">
                        เลือกคาบเรียนอย่างน้อย 1 คาบ
                      </p>
                    ) : null}
                  </>
                ) : null}
                <Input
                  aria-label={`หมายเหตุของ${formatThaiDateFull(day.date)}`}
                  value={day.note ?? ''}
                  maxLength={200}
                  onChange={(event) => update(day.date, { note: event.target.value })}
                  placeholder="หมายเหตุ (ไม่บังคับ) เช่น ออกเดินทาง 07.00 น."
                  className="h-9"
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="cl-impact" className="flex flex-col gap-3">
        <div>
          <h3 id="cl-impact" className="text-subheading font-semibold">
            ผลกระทบต่อการเรียน
          </h3>
          <p className="text-label text-muted-foreground">คำนวณจากตารางเรียนของนักเรียนที่เลือก</p>
        </div>
        <ImpactPanel state={impact} cumulativeWarning={cumulativeWarning} onRetry={onRetryImpact} />
      </section>
    </div>
  );
}
