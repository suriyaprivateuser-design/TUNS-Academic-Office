'use client';

import { CircleAlert, CircleCheck, FileSearch, Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { Notice } from '@/components/shared/notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { LEAVE_DAY_MODES, activityTypeLabel } from '@/config/reference';
import { cn } from '@/lib/utils/cn';
import { formatThaiDateFull } from '@/lib/utils/thai-date';
import type { ClassLeaveDraftInput, ClassLeaveIssue } from '@/schemas/forms/class-leave';
import type { StudentOption } from '@/services/class-leave';
import type { AttachmentView } from '@/services/class-leave-files';
import type { StaffOption } from '@/services/class-leave-form';
import type { RoutePreview } from './actions';
import { ImpactPanel, type ImpactState } from './impact-panel';
import { AttachmentList } from './step-attachments';

export type RouteState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: RoutePreview | null };

function Section({
  title,
  step,
  onEdit,
  children,
}: {
  title: string;
  step?: number;
  onEdit?: (step: number) => void;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 border-t border-border/70 pt-5 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-subheading font-semibold">{title}</h3>
        {step && onEdit ? (
          <Button variant="ghost" size="sm" onClick={() => onEdit(step)}>
            <Pencil className="size-4" strokeWidth={1.75} aria-hidden />
            แก้ไข
            <span className="sr-only"> {title}</span>
          </Button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="text-body whitespace-pre-line break-words text-foreground">{children || '–'}</dd>
    </div>
  );
}

/** เส้นทางการพิจารณา — ลูกโซ่ของขั้นตอนเชื่อมด้วยเส้นประ (ลวดลายประจำระบบ) */
export function ApprovalRoute({ state }: { state: RouteState }) {
  if (state.status === 'loading') {
    return (
      <div role="status" aria-label="กำลังโหลดเส้นทางการพิจารณา" className="flex flex-col gap-2">
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    );
  }
  if (state.status === 'error') return <Notice tone="danger">{state.message}</Notice>;
  if (!state.data) {
    return (
      <Notice tone="warning" title="ยังไม่ได้ตั้งค่าขั้นตอนการอนุมัติ">
        จึงยังส่งคำร้องไม่ได้ กรุณาติดต่อเจ้าหน้าที่สำนักงานวิชาการ
      </Notice>
    );
  }
  const { steps } = state.data;
  return (
    <ol className="flex flex-col">
      {steps.map((step, index) => (
        <li key={step.order} className="flex gap-3.5">
          <div className="flex flex-col items-center">
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-full text-caption font-semibold',
                step.state === 'consider'
                  ? 'bg-accent-soft text-accent'
                  : step.state === 'blocked'
                    ? 'bg-danger-soft text-danger'
                    : 'bg-surface-muted/60 text-muted-foreground',
              )}
            >
              {index + 1}
            </span>
            {index < steps.length - 1 ? <span aria-hidden className="thread-y my-1 flex-1" /> : null}
          </div>
          <div className={cn('min-w-0 flex-1', index < steps.length - 1 && 'pb-4')}>
            <p className="flex flex-wrap items-center gap-2 text-label font-semibold">
              {step.name}
              {step.state === 'skipped' ? <Badge>ข้ามขั้นตอนนี้</Badge> : null}
              {step.state === 'blocked' ? <Badge tone="danger">ยังไม่มีผู้พิจารณา</Badge> : null}
            </p>
            <p className="text-caption text-muted-foreground">
              {step.state === 'consider' ? step.approverNames.join(', ') : step.note}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function StepReview({
  draft,
  students,
  coOwners,
  departmentName,
  attachments,
  issues,
  impact,
  route,
  cumulativeWarning,
  pdfHref,
  onEdit,
  onRetryImpact,
}: {
  draft: ClassLeaveDraftInput;
  students: readonly StudentOption[];
  coOwners: readonly StaffOption[];
  departmentName: string | null;
  attachments: readonly AttachmentView[];
  issues: readonly ClassLeaveIssue[];
  impact: ImpactState;
  route: RouteState;
  cumulativeWarning: number | null;
  /** null = ยังไม่มีฉบับร่างที่บันทึกแล้ว จึงยังดูตัวอย่างหนังสือไม่ได้ */
  pdfHref: string | null;
  onEdit: (step: number) => void;
  onRetryImpact: () => void;
}) {
  const rooms = new Map<string, number>();
  for (const student of students) {
    const name = student.classroomName ?? 'ไม่ระบุห้อง';
    rooms.set(name, (rooms.get(name) ?? 0) + 1);
  }
  const blocked = route.status === 'ready' && (!route.data || route.data.steps.some((step) => step.state === 'blocked'));

  return (
    <div className="flex flex-col gap-6">
      {issues.length > 0 ? (
        <Notice tone="warning" title="ข้อมูลยังไม่ครบ จึงยังส่งคำร้องไม่ได้">
          <ul className="mt-1 flex flex-col gap-1">
            {issues.map((issue) => (
              <li key={`${issue.step}-${issue.field}-${issue.message}`} className="flex items-start gap-2">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={2} aria-hidden />
                <button type="button" onClick={() => onEdit(issue.step)} className="text-left underline underline-offset-2">
                  {issue.message}
                </button>
              </li>
            ))}
          </ul>
        </Notice>
      ) : blocked ? null : (
        <Notice tone="success" title="ข้อมูลครบแล้ว พร้อมส่งเสนออนุมัติ">
          ตรวจรายละเอียดด้านล่างอีกครั้ง หลังส่งแล้วจะแก้ไขไม่ได้จนกว่าผู้พิจารณาจะส่งกลับ
        </Notice>
      )}

      <div className="flex flex-col gap-5">
        <Section title="ข้อมูลกิจกรรม" step={1} onEdit={onEdit}>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="ชื่อกิจกรรม">{draft.activityName}</Field>
            <Field label="ประเภทกิจกรรม">{activityTypeLabel(draft.activityType)}</Field>
            <Field label="สถานที่">{draft.location}</Field>
            <Field label="กลุ่มสาระการเรียนรู้/หน่วยงาน">{departmentName}</Field>
            <Field label="เหตุผลและความจำเป็น">{draft.rationale}</Field>
            <Field label="วัตถุประสงค์">{draft.objective}</Field>
            <Field label="ครูผู้ร่วมรับผิดชอบ">{coOwners.map((staff) => staff.name).join(', ')}</Field>
          </dl>
        </Section>

        <Section title={`นักเรียน ${students.length.toLocaleString('th-TH')} คน`} step={2} onEdit={onEdit}>
          {students.length === 0 ? (
            <p className="text-label text-muted-foreground">ยังไม่ได้เลือกนักเรียน</p>
          ) : (
            <>
              <ul className="flex flex-wrap gap-1.5" aria-label="จำนวนนักเรียนแยกตามห้อง">
                {Array.from(rooms.entries()).map(([name, total]) => (
                  <li key={name}>
                    <Badge>
                      {name} · {total} คน
                    </Badge>
                  </li>
                ))}
              </ul>
              <details className="rounded-input border border-border">
                <summary className="cursor-pointer px-4 py-2.5 text-label font-medium select-none">ดูรายชื่อทั้งหมด</summary>
                <ol className="max-h-80 divide-y divide-border/50 overflow-y-auto border-t border-border/70">
                  {students.map((student, index) => (
                    <li key={student.id} className="flex items-center gap-3 px-4 py-1.5 text-label">
                      <span className="w-8 shrink-0 text-right text-caption text-muted-foreground tabular-nums">{index + 1}</span>
                      <span className="w-16 shrink-0 font-mono text-caption text-muted-foreground tabular-nums">{student.code}</span>
                      <span className="min-w-0 flex-1 truncate">{student.name}</span>
                      <span className="shrink-0 text-caption text-muted-foreground">{student.classroomName ?? '–'}</span>
                    </li>
                  ))}
                </ol>
              </details>
            </>
          )}
        </Section>

        <Section title="วันและคาบที่ขอ" step={3} onEdit={onEdit}>
          {draft.days.length === 0 ? (
            <p className="text-label text-muted-foreground">ยังไม่ได้เพิ่มวัน</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {draft.days.map((day) => (
                <li key={day.date} className="flex flex-wrap items-baseline gap-x-3 text-body">
                  <span className="font-medium">{formatThaiDateFull(day.date)}</span>
                  <span className="text-label text-muted-foreground">
                    {day.mode === 'periods'
                      ? day.periodNos.length > 0
                        ? `คาบ ${day.periodNos.join(', ')}`
                        : 'ยังไม่ได้เลือกคาบ'
                      : LEAVE_DAY_MODES.find((mode) => mode.id === day.mode)?.label}
                    {day.note ? ` · ${day.note}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <ImpactPanel state={impact} cumulativeWarning={cumulativeWarning} onRetry={onRetryImpact} />
        </Section>

        <Section title={`เอกสารประกอบ ${attachments.length} ไฟล์`} step={4} onEdit={onEdit}>
          {attachments.length > 0 ? (
            <AttachmentList attachments={attachments} />
          ) : (
            <p className="text-label text-muted-foreground">ไม่มีเอกสารประกอบ</p>
          )}
        </Section>

        <Section title="เส้นทางการพิจารณา">
          <ApprovalRoute state={route} />
        </Section>

        <Section title="ตัวอย่างหนังสือ">
          <div className="flex flex-wrap items-center gap-3">
            {pdfHref ? (
              <Button asChild variant="secondary">
                <a href={pdfHref} target="_blank" rel="noopener noreferrer">
                  <FileSearch className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  เปิดตัวอย่างหนังสือ (PDF)
                  <span className="sr-only"> ในแท็บใหม่</span>
                </a>
              </Button>
            ) : (
              <Button variant="secondary" disabled>
                <FileSearch className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                เปิดตัวอย่างหนังสือ (PDF)
              </Button>
            )}
            <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
              <CircleCheck className="size-4 shrink-0 text-secondary" strokeWidth={1.75} aria-hidden />
              ตัวอย่างมีลายน้ำ “ฉบับร่าง” และไม่มีลายมือชื่อ
            </p>
          </div>
        </Section>
      </div>
    </div>
  );
}
