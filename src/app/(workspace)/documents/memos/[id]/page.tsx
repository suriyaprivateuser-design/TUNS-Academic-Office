import { Building2, Download, FilePen, FileSearch, FileText, Gavel, UserRound, type LucideIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AccessDenied } from '@/components/shared/access-denied';
import { ApprovalTimeline } from '@/components/shared/approval-timeline';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { ReferenceChip } from '@/components/shared/reference-chip';
import { StatusBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getAcademicForm } from '@/config/academic-forms';
import { DocumentActions } from '@/features/documents/document-actions';
import { FormValuesView } from '@/features/documents/form-values-view';
import { requireUser } from '@/lib/auth/session';
import { isAppError } from '@/lib/errors';
import { formatThaiDateTime } from '@/lib/utils/thai-date';
import { getDb } from '@/repositories/db';
import { getDocument } from '@/services/academic-forms';

export const metadata: Metadata = { title: 'รายละเอียดเอกสาร' };

export default async function MemoDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  // ผู้พิจารณาเปิดเอกสารที่ตนต้องพิจารณาได้แม้ไม่ได้เป็นเจ้าของ — สิทธิ์รายฉบับตรวจใน getDocument
  if (!user.permissions.can('documents.memos', 'view') && !user.permissions.can('documents.approvals', 'view')) {
    return <AccessDenied what="เอกสารตามแบบ วก." />;
  }
  // ไม่มีเอกสาร หรือไม่มีสิทธิ์เห็น → 404 เหมือนกัน (ไม่เปิดเผยว่ารหัสใดมีอยู่จริง)
  const detail = await getDocument(getDb(), user, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  });
  const { item, approval } = detail;
  const def = getAcademicForm(item.formId);
  if (!def) notFound();
  // ฉบับร่างที่ยังไม่เคยส่ง: ยังไม่มีฉบับที่ส่งให้แสดง พาไปกรอกต่อ
  if (item.status === 'draft' && detail.canEdit && !detail.submittedAt) redirect(`/documents/memos/${id}/edit`);

  const hasApproval = def.approval.length > 0;
  const returned = approval?.timeline.filter((entry) => entry.action === 'return').at(-1) ?? null;
  const rejected = approval?.timeline.filter((entry) => entry.action === 'reject').at(-1) ?? null;
  const facts: [LucideIcon, string][] = [
    [UserRound, `ผู้จัดทำ ${item.ownerName}`],
    ...(detail.departmentName ? [[Building2, `กลุ่มสาระฯ ${detail.departmentName}`] as [LucideIcon, string]] : []),
    [FileText, `${def.code} ${def.title}`],
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={item.title}
        meta={
          <>
            <ReferenceChip value={item.referenceNo} />
            <Badge tone="accent">{def.code}</Badge>
            <StatusBadge status={item.status} />
            {detail.contentVersion > 1 ? <Badge>แก้ไขครั้งที่ {detail.contentVersion - 1}</Badge> : null}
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
                <Link href={`/documents/memos/${id}/edit`}>
                  <FilePen className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  {item.status === 'returned' ? 'แก้ไขและส่งใหม่' : 'แก้ไขต่อ'}
                </Link>
              </Button>
            ) : null}
            {detail.canExport ? (
              <>
                <Button asChild variant="secondary">
                  <a href={`/api/documents/${id}/pdf?inline=1`} target="_blank" rel="noopener noreferrer">
                    <FileSearch className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                    เปิดเอกสาร (PDF)
                    <span className="sr-only"> ในแท็บใหม่</span>
                  </a>
                </Button>
                <Button asChild variant="secondary" size="icon" aria-label="ดาวน์โหลดเอกสารเป็น PDF">
                  <a href={`/api/documents/${id}/pdf`} download>
                    <Download className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  </a>
                </Button>
              </>
            ) : null}
            <DocumentActions
              documentId={id}
              title={item.title}
              status={item.status}
              canCancel={detail.canCancel}
              canReopen={detail.canReopen}
            />
          </>
        }
      />
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-label text-muted-foreground">
        {facts.map(([Icon, text]) => (
          <li key={text} className="flex items-center gap-1.5">
            <Icon className="size-4 shrink-0 text-secondary" strokeWidth={1.75} aria-hidden />
            {text}
          </li>
        ))}
      </ul>

      {item.status === 'returned' ? (
        <Notice tone="warning" title={`ถูกส่งกลับแก้ไขโดย ${returned?.actorName ?? 'ผู้พิจารณา'}`}>
          {returned?.comment ?? detail.returnedComment ?? 'ไม่มีความเห็นเพิ่มเติม'}
        </Notice>
      ) : null}
      {item.status === 'rejected' && rejected ? (
        <Notice tone="danger" title={`ไม่อนุมัติโดย ${rejected.actorName ?? 'ผู้พิจารณา'}`}>
          {rejected.comment ?? 'ไม่มีความเห็นเพิ่มเติม'}
        </Notice>
      ) : null}
      {item.status === 'draft' ? (
        <Notice tone="info" title="เอกสารนี้กลับเป็นฉบับร่างเพื่อแก้ไข">
          เนื้อหาด้านล่างคือฉบับร่างล่าสุด ยังไม่ได้ส่งใหม่ ฉบับที่ส่งไปก่อนหน้ายังถูกเก็บไว้เป็นเวอร์ชันเดิม
        </Notice>
      ) : null}
      {def.paperNote ? (
        <Notice tone="info" title="ส่วนที่ต้องทำบนเอกสารที่พิมพ์">
          {def.paperNote}
        </Notice>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <FormValuesView def={def} values={detail.values} />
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
                  {!hasApproval
                    ? `แบบ ${def.code} ไม่มีขั้นตอนพิจารณาในระบบ ${
                        item.status === 'submitted'
                          ? 'เอกสารนี้ส่งถึงสำนักงานวิชาการแล้ว'
                          : 'เมื่อส่งแล้วระบบจะแจ้งสำนักงานวิชาการ'
                      }`
                    : item.approvalRequestId
                      ? 'คุณไม่มีสิทธิ์ดูรายละเอียดการพิจารณา'
                      : 'ยังไม่ได้ส่งเสนอพิจารณา'}
                </p>
              )}
              {detail.submittedAt ? (
                <p className="mt-4 border-t border-border/70 pt-3 text-caption text-muted-foreground">
                  ส่งล่าสุด {formatThaiDateTime(detail.submittedAt)}
                  {hasApproval ? ' · การพิจารณาในระบบบันทึกจากบัญชีที่ยืนยันตัวตนแล้ว ไม่ใช่การลงนามอิเล็กทรอนิกส์' : ''}
                </p>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
