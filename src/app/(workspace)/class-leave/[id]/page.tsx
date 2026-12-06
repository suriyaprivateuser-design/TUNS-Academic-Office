import { Download, FileSearch, FilePen, Gavel } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ApprovalTimeline } from '@/components/shared/approval-timeline';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { ReferenceChip } from '@/components/shared/reference-chip';
import { StatusBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ClassLeaveDetailSections, RequestFacts } from '@/features/class-leave/detail-sections';
import { RequestActions } from '@/features/class-leave/request-actions';
import { requireUser } from '@/lib/auth/session';
import { isAppError } from '@/lib/errors';
import { formatThaiDateTime } from '@/lib/utils/thai-date';
import { getDb } from '@/repositories/db';
import { APPROVAL_ADAPTERS } from '@/services/approval-subjects';
import { getApprovalDetail } from '@/services/approvals';
import { getRequestDetail } from '@/services/class-leave';
import { listAttachments } from '@/services/class-leave-files';

export const metadata: Metadata = { title: 'หนังสือขอเวลาเรียน' };

export default async function ClassLeaveDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const db = getDb();
  const detail = await getRequestDetail(db, user, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  });
  const { item } = detail;
  // ฉบับร่างที่ยังไม่เคยส่ง: ไม่มีสำเนาให้แสดง พาไปแก้ไขต่อ
  if (item.status === 'draft' && detail.canEdit && !detail.submittedAt) redirect(`/class-leave/${id}/edit`);

  const [attachments, approval] = await Promise.all([
    listAttachments(db, user, id),
    item.approvalRequestId
      ? getApprovalDetail(db, user, APPROVAL_ADAPTERS, item.approvalRequestId, 'classLeave.requests').catch(() => null)
      : null,
  ]);
  const returned = approval?.timeline.filter((entry) => entry.action === 'return').at(-1) ?? null;
  const rejected = approval?.timeline.filter((entry) => entry.action === 'reject').at(-1) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={item.activityName}
        meta={
          <>
            <ReferenceChip value={item.referenceNo} />
            <StatusBadge status={item.status} />
            {detail.requestVersion > 1 ? <Badge>แก้ไขครั้งที่ {detail.requestVersion - 1}</Badge> : null}
          </>
        }
        actions={
          <>
            {approval?.canDecide ? (
              <Button asChild>
                <Link href={`/documents/approvals/${approval.item.id}`}>
                  <Gavel className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  พิจารณาเอกสารนี้
                </Link>
              </Button>
            ) : null}
            {detail.canEdit ? (
              <Button asChild>
                <Link href={`/class-leave/${id}/edit`}>
                  <FilePen className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  {item.status === 'returned' ? 'แก้ไขและส่งใหม่' : 'แก้ไขต่อ'}
                </Link>
              </Button>
            ) : null}
            {!detail.scopedToViewer ? (
              <>
                <Button asChild variant="secondary">
                  <a href={`/api/class-leave/${id}/pdf?inline=1`} target="_blank" rel="noopener noreferrer">
                    <FileSearch className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                    เปิดหนังสือ (PDF)
                    <span className="sr-only"> ในแท็บใหม่</span>
                  </a>
                </Button>
                <Button asChild variant="secondary" size="icon" aria-label="ดาวน์โหลดหนังสือเป็น PDF">
                  <a href={`/api/class-leave/${id}/pdf`} download>
                    <Download className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  </a>
                </Button>
              </>
            ) : null}
            <RequestActions
              requestId={id}
              activityName={item.activityName}
              status={item.status}
              canCancel={detail.canCancel}
              canReopen={detail.canReopen}
              canAcknowledge={detail.canAcknowledge}
            />
          </>
        }
      />
      <RequestFacts detail={detail} />

      {item.status === 'returned' && returned ? (
        <Notice tone="warning" title={`ถูกส่งกลับแก้ไขโดย ${returned.actorName ?? 'ผู้พิจารณา'}`}>
          {returned.comment ?? 'ไม่มีความเห็นเพิ่มเติม'}
        </Notice>
      ) : null}
      {item.status === 'rejected' && rejected ? (
        <Notice tone="danger" title={`ไม่อนุมัติโดย ${rejected.actorName ?? 'ผู้พิจารณา'}`}>
          {rejected.comment ?? 'ไม่มีความเห็นเพิ่มเติม'}
        </Notice>
      ) : null}
      {detail.canAcknowledge ? (
        <Notice tone="accent" title="โปรดตรวจรายชื่อนักเรียนและคาบที่เกี่ยวข้องกับคุณ แล้วกด “รับทราบ”">
          การรับทราบช่วยให้ผู้จัดทำรู้ว่าคุณได้รับแจ้งแล้ว ไม่ใช่การอนุมัติและไม่ใช่การบันทึกเวลาเรียน
        </Notice>
      ) : detail.acknowledgedAt ? (
        <Notice tone="success" title="คุณรับทราบแล้ว">
          เมื่อ {formatThaiDateTime(detail.acknowledgedAt)}
        </Notice>
      ) : null}
      {detail.acknowledgement ? (
        <Notice tone="info" title={`แจ้งครูที่เกี่ยวข้องแล้ว ${detail.acknowledgement.total} คน`}>
          รับทราบแล้ว {detail.acknowledgement.acknowledged} คน
          {detail.acknowledgement.total === 0 ? ' — ไม่มีครูผู้สอนหรือครูที่ปรึกษาที่มีบัญชีในระบบ' : ''}
        </Notice>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <ClassLeaveDetailSections detail={detail} attachments={attachments} />
        </div>
        <div className="min-w-0 xl:col-span-4">
          <Card className="xl:sticky xl:top-24">
            <CardHeader>
              <CardTitle>การพิจารณา</CardTitle>
            </CardHeader>
            <CardContent>
              {approval ? (
                <ApprovalTimeline steps={approval.steps} timeline={approval.timeline} />
              ) : (
                <p className="text-label text-muted-foreground">
                  {detail.scopedToViewer
                    ? 'คำร้องนี้ได้รับอนุมัติแล้ว'
                    : item.approvalRequestId
                      ? 'คุณไม่มีสิทธิ์ดูรายละเอียดการพิจารณา'
                      : 'ยังไม่ได้ส่งเสนออนุมัติ'}
                </p>
              )}
              {detail.submittedAt ? (
                <p className="mt-4 border-t border-border/70 pt-3 text-caption text-muted-foreground">
                  ส่งล่าสุด {formatThaiDateTime(detail.submittedAt)}
                  {detail.approvedAt ? ` · อนุมัติ ${formatThaiDateTime(detail.approvedAt)}` : ''}
                </p>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
