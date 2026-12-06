import { Ban, Check, CircleDashed, Hourglass, Minus, Send, Undo2, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { formatThaiDateTime } from '@/lib/utils/thai-date';
import type { ApprovalStepSnapshot } from '@/schemas/database/document';
import type { TimelineEntry } from '@/services/approvals';

type StepState = ApprovalStepSnapshot['state'];

const STEP_STYLE: Record<StepState, { icon: LucideIcon; dot: string; label: string }> = {
  approved: { icon: Check, dot: 'bg-success text-white', label: 'ผ่านแล้ว' },
  current: { icon: Hourglass, dot: 'bg-accent text-white', label: 'กำลังพิจารณา' },
  waiting: { icon: CircleDashed, dot: 'bg-surface text-muted-foreground ring-1 ring-border-strong ring-inset', label: 'รอถึงลำดับ' },
  skipped: { icon: Minus, dot: 'bg-surface-muted/70 text-muted-foreground', label: 'ข้าม' },
  returned: { icon: Undo2, dot: 'bg-warning text-white', label: 'ส่งกลับแก้ไข' },
  rejected: { icon: X, dot: 'bg-danger text-white', label: 'ไม่อนุมัติ' },
};

const ACTION_LABEL: Record<TimelineEntry['action'], string> = {
  submit: 'ส่งเสนอ',
  approve: 'อนุมัติ/ผ่าน',
  reject: 'ไม่อนุมัติ',
  return: 'ส่งกลับแก้ไข',
  cancel: 'ยกเลิก',
  skip: 'ข้ามขั้นตอน',
  comment: 'ให้ความเห็น',
};

function Entry({ entry }: { entry: TimelineEntry }) {
  return (
    <div className="mt-1.5 rounded-[0.625rem] bg-surface-subtle px-3 py-2">
      <p className="text-caption text-muted-foreground">
        <span className="font-semibold text-foreground">{entry.actorName ?? 'ระบบ'}</span>
        {entry.onBehalfOfName ? ` (แทน ${entry.onBehalfOfName})` : ''} · {ACTION_LABEL[entry.action]} ·{' '}
        <time dateTime={entry.at}>{formatThaiDateTime(entry.at)}</time>
      </p>
      {entry.comment ? <p className="mt-0.5 text-label whitespace-pre-line break-words">{entry.comment}</p> : null}
    </div>
  );
}

/**
 * เส้นทางและประวัติการพิจารณา — ขั้นตอนเรียงต่อกันด้วยเส้นประ (ลวดลายประจำระบบ)
 * สถานะของแต่ละขั้นสื่อด้วยไอคอน + ข้อความ ไม่ใช้สีอย่างเดียว
 */
export function ApprovalTimeline({
  steps,
  timeline,
}: {
  steps: readonly (ApprovalStepSnapshot & { approverNames: string[] })[];
  timeline: readonly TimelineEntry[];
}) {
  const submit = timeline.filter((entry) => entry.stepOrder === 0 && entry.action === 'submit');
  const cancel = timeline.filter((entry) => entry.action === 'cancel');
  const rows: {
    key: string;
    icon: LucideIcon;
    dot: string;
    title: string;
    state: string | null;
    detail: string | null;
    entries: readonly TimelineEntry[];
  }[] = [
    {
      key: 'submit',
      icon: Send,
      dot: 'bg-accent-soft text-accent',
      title: 'ส่งเสนอ',
      state: null,
      detail: null,
      entries: submit,
    },
    ...steps.map((step) => {
      const style = STEP_STYLE[step.state];
      const entries = timeline.filter(
        (entry) => entry.stepOrder === step.order && entry.action !== 'submit' && entry.action !== 'cancel',
      );
      return {
        key: `step-${step.order}`,
        icon: style.icon,
        dot: style.dot,
        title: step.name,
        state: style.label,
        detail:
          step.state === 'skipped'
            ? (step.skippedReason ?? null)
            : step.state === 'current' || step.state === 'waiting'
              ? step.approverNames.length > 0
                ? `ผู้พิจารณา: ${step.approverNames.join(', ')}`
                : null
              : null,
        entries,
      };
    }),
    ...(cancel.length > 0
      ? [
          {
            key: 'cancel',
            icon: Ban,
            dot: 'bg-surface-muted/70 text-muted-foreground',
            title: 'ยกเลิกเอกสาร',
            state: null,
            detail: null,
            entries: cancel,
          },
        ]
      : []),
  ];

  return (
    <ol className="flex flex-col" aria-label="ขั้นตอนการพิจารณา">
      {rows.map((row, index) => (
        <li key={row.key} className="flex gap-3.5">
          <div className="flex flex-col items-center">
            <span className={cn('grid size-8 shrink-0 place-items-center rounded-full', row.dot)}>
              <row.icon className="size-4" strokeWidth={2} aria-hidden />
            </span>
            {index < rows.length - 1 ? <span aria-hidden className="thread-y my-1 flex-1" /> : null}
          </div>
          <div className={cn('min-w-0 flex-1 pt-1', index < rows.length - 1 && 'pb-4')}>
            <p className="flex flex-wrap items-baseline gap-x-2 text-label font-semibold">
              {row.title}
              {row.state ? <span className="text-caption font-normal text-muted-foreground">{row.state}</span> : null}
            </p>
            {row.detail ? <p className="text-caption text-muted-foreground">{row.detail}</p> : null}
            {row.entries.map((entry) => (
              <Entry key={entry.id} entry={entry} />
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}
