import { ArrowUpRight, Building2, FileSearch, UserRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApprovalTimeline } from '@/components/shared/approval-timeline';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { ReferenceChip } from '@/components/shared/reference-chip';
import { ApprovalStateBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getAcademicForm } from '@/config/academic-forms';
import { DecisionPanel } from '@/features/approvals/decision-panel';
import { ClassLeaveDetailSections, RequestFacts } from '@/features/class-leave/detail-sections';
import { FormValuesView } from '@/features/documents/form-values-view';
import { requireUser } from '@/lib/auth/session';
import { isAppError } from '@/lib/errors';
import { getDb } from '@/repositories/db';
import { getDocument, isAcademicFormSubject } from '@/services/academic-forms';
import { APPROVAL_ADAPTERS, adapterFor, subjectPath } from '@/services/approval-subjects';
import { getApprovalDetail } from '@/services/approvals';
import { classLeaveAdapter, getRequestDetail } from '@/services/class-leave';
import { listAttachments } from '@/services/class-leave-files';

export const metadata: Metadata = { title: 'พิจารณาเอกสาร' };

export default async function ApprovalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const db = getDb();
  // ไม่มีคำขอ หรือไม่มีสิทธิ์เห็น → 404 เหมือนกัน (ไม่เปิดเผยว่ารหัสใดมีอยู่จริง)
  const approval = await getApprovalDetail(db, user, APPROVAL_ADAPTERS, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  });
  const { item } = approval;
  const adapter = adapterFor(item.subjectType);
  const sourcePath = subjectPath(item.subjectType, item.subjectId);

  const classLeave =
    item.subjectType === classLeaveAdapter.type
      ? await Promise.all([
          getRequestDetail(db, user, item.subjectId),
          listAttachments(db, user, item.subjectId),
        ]).catch(() => null)
      : null;

  // เอกสารตามแบบ วก.: แสดงสำเนาของเวอร์ชันที่เสนอในคำขอนี้ (ไม่ใช่ร่างที่ผู้จัดทำอาจกำลังแก้ไขอยู่)
  const requestVersion = approval.timeline.find((entry) => entry.action === 'submit')?.subjectVersion ?? null;
  const formDocument = isAcademicFormSubject(item.subjectType)
    ? await getDocument(db, user, item.subjectId, { version: requestVersion }).catch(() => null)
    : null;
  const formDef = formDocument ? getAcademicForm(formDocument.item.formId) : null;
  const form = formDocument && formDef ? { document: formDocument, def: formDef } : null;
  /** คำขอนี้เป็นการเสนอครั้งล่าสุดของเอกสาร และเนื้อหายังไม่ถูกเปิดแก้ไข — เอกสาร PDF ปัจจุบันจึงตรงกับที่แสดง */
  const formIsCurrent =
    form !== null &&
    form.document.item.approvalRequestId === item.id &&
    form.document.item.status !== 'draft' &&
    form.document.item.status !== 'returned';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={item.title}
        meta={
          <>
            {item.refNo ? <ReferenceChip value={item.refNo} /> : null}
            <Badge>{adapter?.label ?? item.subjectType}</Badge>
            <ApprovalStateBadge status={item.status} />
            {item.awaitingMe ? <Badge tone="accent">รอคุณพิจารณา</Badge> : null}
          </>
        }
        actions={
          <>
            {classLeave ? (
              <Button asChild variant="secondary">
                <a href={`/api/class-leave/${item.subjectId}/pdf?inline=1`} target="_blank" rel="noopener noreferrer">
                  <FileSearch className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  เปิดหนังสือ (PDF)
                  <span className="sr-only"> ในแท็บใหม่</span>
                </a>
              </Button>
            ) : null}
            {form && formIsCurrent && form.document.canExport ? (
              <Button asChild variant="secondary">
                <a href={`/api/documents/${item.subjectId}/pdf?inline=1`} target="_blank" rel="noopener noreferrer">
                  <FileSearch className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  เปิดเอกสาร (PDF)
                  <span className="sr-only"> ในแท็บใหม่</span>
                </a>
              </Button>
            ) : null}
            {sourcePath ? (
              <Button asChild variant="ghost">
                <Link href={sourcePath}>
                  หน้าเอกสารต้นทาง
                  <ArrowUpRight className="size-4" strokeWidth={1.75} aria-hidden />
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      {classLeave ? <RequestFacts detail={classLeave[0]} /> : null}
      {form ? (
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-label text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <UserRound className="size-4 shrink-0 text-secondary" strokeWidth={1.75} aria-hidden />
            ผู้จัดทำ {form.document.item.ownerName}
          </li>
          {form.document.departmentName ? (
            <li className="flex items-center gap-1.5">
              <Building2 className="size-4 shrink-0 text-secondary" strokeWidth={1.75} aria-hidden />
              กลุ่มสาระฯ {form.document.departmentName}
            </li>
          ) : null}
        </ul>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="order-2 min-w-0 xl:order-1 xl:col-span-8">
          {classLeave ? (
            <ClassLeaveDetailSections detail={classLeave[0]} attachments={classLeave[1]} />
          ) : form ? (
            <div className="flex flex-col gap-6">
              {!formIsCurrent ? (
                <Notice tone="info" title="เอกสารนี้ถูกแก้ไขหรือส่งใหม่หลังการเสนอครั้งนี้">
                  {form.document.snapshotVersion
                    ? `เนื้อหาด้านล่างคือฉบับที่เสนอในคำขอนี้ (เวอร์ชัน ${form.document.snapshotVersion})`
                    : 'เนื้อหาด้านล่างคือฉบับปัจจุบันของเอกสาร'}{' '}
                  ดูสถานะล่าสุดได้จาก “หน้าเอกสารต้นทาง”
                </Notice>
              ) : null}
              {form.def.paperNote ? (
                <Notice tone="info" title="ส่วนที่ต้องทำบนเอกสารที่พิมพ์">
                  {form.def.paperNote}
                </Notice>
              ) : null}
              <FormValuesView def={form.def} values={form.document.values} />
            </div>
          ) : (
            <Notice tone="warning" title="แสดงเนื้อหาของเอกสารต้นทางไม่ได้">
              เอกสารอาจถูกจัดเก็บหรือคุณไม่มีสิทธิ์เห็นเนื้อหา ดูประวัติการพิจารณาได้จากด้านข้าง
            </Notice>
          )}
        </div>
        <div className="order-1 flex min-w-0 flex-col gap-6 xl:order-2 xl:col-span-4">
          {approval.canDecide || approval.canCancel ? (
            <Card>
              <CardHeader>
                <CardTitle>{approval.canDecide ? 'การพิจารณาของคุณ' : 'เอกสารที่คุณเสนอ'}</CardTitle>
              </CardHeader>
              <CardContent>
                <DecisionPanel
                  requestId={item.id}
                  version={item.version}
                  title={item.title}
                  stepName={item.currentStepName}
                  stepKind={item.currentStepKind}
                  canDecide={approval.canDecide}
                  canCancel={approval.canCancel}
                />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>ขั้นตอนและประวัติการพิจารณา</CardTitle>
            </CardHeader>
            <CardContent>
              <ApprovalTimeline steps={approval.steps} timeline={approval.timeline} />
              <p className="mt-4 border-t border-border/70 pt-3 text-caption text-muted-foreground">
                ผู้เสนอ: {item.requesterName} · การพิจารณาในระบบบันทึกจากบัญชีที่ยืนยันตัวตนแล้ว ไม่ใช่การลงนามอิเล็กทรอนิกส์
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
