import { CalendarDays, CircleCheck, MapPin } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AccessDenied } from '@/components/shared/access-denied';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { ReferenceChip } from '@/components/shared/reference-chip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AcknowledgeButton } from '@/features/class-leave/acknowledge-button';
import { requireUser } from '@/lib/auth/session';
import { formatThaiDateRange, formatThaiDateTime } from '@/lib/utils/thai-date';
import { getDb } from '@/repositories/db';
import { listNotices } from '@/services/class-leave';

export const metadata: Metadata = { title: 'แจ้งครูผู้สอน' };

const RELATION = {
  subject_teacher: 'นักเรียนในคาบที่คุณสอน',
  advisor: 'นักเรียนในห้องที่คุณเป็นครูที่ปรึกษา',
} as const;

export default async function ClassLeaveNoticesPage() {
  const user = await requireUser();
  if (!user.permissions.can('classLeave.notices', 'view')) {
    return <AccessDenied what="รายการแจ้งครูผู้สอน" />;
  }
  const notices = await listNotices(getDb(), user);
  const waiting = notices.filter((notice) => !notice.acknowledgedAt);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="แจ้งครูผู้สอน"
        description="กิจกรรมที่ได้รับอนุมัติแล้วและมีนักเรียนในคาบสอนหรือห้องที่ปรึกษาของคุณ"
        meta={waiting.length > 0 ? <Badge tone="accent">รอรับทราบ {waiting.length} รายการ</Badge> : null}
      />
      {notices.length === 0 ? (
        <Card>
          <EmptyState
            illustration="empty-notifications"
            title="ยังไม่มีกิจกรรมที่แจ้งมาถึงคุณ"
            description="เมื่อหนังสือขอเวลาเรียนที่มีนักเรียนของคุณได้รับอนุมัติ ระบบจะแจ้งและแสดงที่นี่ พร้อมรายชื่อและคาบที่เกี่ยวข้อง"
          />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {notices.map((notice) => (
            <li key={notice.requestId}>
              <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
                <div className="min-w-0 flex-1 basis-72">
                  <Link
                    href={`/class-leave/${notice.requestId}`}
                    className="text-subheading font-semibold underline-offset-4 hover:text-accent hover:underline"
                  >
                    {notice.activityName}
                  </Link>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-label text-muted-foreground">
                    <ReferenceChip value={notice.referenceNo} />
                    {notice.startDate ? (
                      <span className="flex items-center gap-1.5">
                        <CalendarDays className="size-4 shrink-0 text-secondary" strokeWidth={1.75} aria-hidden />
                        {formatThaiDateRange(notice.startDate, notice.endDate)}
                      </span>
                    ) : null}
                    {notice.location ? (
                      <span className="flex items-center gap-1.5">
                        <MapPin className="size-4 shrink-0 text-secondary" strokeWidth={1.75} aria-hidden />
                        {notice.location}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-caption text-muted-foreground">
                    {notice.activityTypeLabel} · {RELATION[notice.relation]}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {notice.acknowledgedAt ? (
                    <span className="flex items-center gap-1.5 text-label text-success">
                      <CircleCheck className="size-4 shrink-0" strokeWidth={2} aria-hidden />
                      รับทราบแล้ว {formatThaiDateTime(notice.acknowledgedAt)}
                    </span>
                  ) : (
                    <AcknowledgeButton requestId={notice.requestId} name={notice.activityName} />
                  )}
                  <Button asChild size="sm" variant="secondary">
                    <Link href={`/class-leave/${notice.requestId}`}>ดูรายชื่อและคาบ</Link>
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
