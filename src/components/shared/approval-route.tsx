import { Notice } from '@/components/shared/notice';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils/cn';
import type { RoutePreviewStep } from '@/services/approvals';

export interface RoutePreview {
  workflowName: string;
  steps: RoutePreviewStep[];
}

export type RouteState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: RoutePreview | null };

/** เส้นทางนี้ส่งไม่ได้: ยังไม่ได้ตั้งค่าขั้นตอน หรือมีขั้นที่ไม่มีผู้พิจารณาและข้ามไม่ได้ */
export function isRouteBlocked(state: RouteState): boolean {
  return state.status === 'ready' && (!state.data || state.data.steps.some((step) => step.state === 'blocked'));
}

/** เส้นทางการพิจารณาที่เอกสารจะผ่านถ้าส่งตอนนี้ — ลูกโซ่ของขั้นตอนเชื่อมด้วยเส้นประ (ลวดลายประจำระบบ) */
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
        จึงยังส่งไม่ได้ กรุณาติดต่อเจ้าหน้าที่สำนักงานวิชาการ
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
