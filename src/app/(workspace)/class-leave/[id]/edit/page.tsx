import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { ClassLeaveForm } from '@/features/class-leave/class-leave-form';
import { requireUser } from '@/lib/auth/session';
import { isAppError } from '@/lib/errors';
import { getDb } from '@/repositories/db';
import { getApprovalDetail } from '@/services/approvals';
import { classLeaveAdapter, getRequestDetail, searchStudents } from '@/services/class-leave';
import { listAttachments } from '@/services/class-leave-files';
import { getFormOptions, getStaffByIds } from '@/services/class-leave-form';

export const metadata: Metadata = { title: 'แก้ไขหนังสือขอเวลาเรียน' };

export default async function EditClassLeavePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const user = await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const db = getDb();
  const detail = await getRequestDetail(db, user, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  });
  // ส่งแล้วหรือไม่มีสิทธิ์แก้ไข → ไปหน้ารายละเอียด (แก้ไขได้เฉพาะฉบับร่างและฉบับที่ถูกส่งกลับ)
  if (!detail.canEdit) redirect(`/class-leave/${id}`);

  const [options, selected, coOwners, attachments, approval] = await Promise.all([
    getFormOptions(db, user),
    searchStudents(db, user, { ids: detail.draft.studentIds, limit: 1000 }),
    getStaffByIds(db, user, detail.draft.coOwnerIds),
    listAttachments(db, user, id),
    detail.item.status === 'returned' && detail.item.approvalRequestId
      ? getApprovalDetail(db, user, [classLeaveAdapter], detail.item.approvalRequestId).catch(() => null)
      : null,
  ]);
  const returned = approval?.timeline.filter((entry) => entry.action === 'return').at(-1) ?? null;
  const dropped = detail.draft.studentIds.length - selected.students.length;
  const requestedStep = Number(query.step);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={detail.item.activityName}
        description="แก้ไขแล้วส่งเสนออนุมัติได้จากขั้นสุดท้าย ระบบบันทึกฉบับร่างให้อัตโนมัติ"
        meta={<StatusBadge status={detail.item.status} />}
      />
      {dropped > 0 ? (
        <Notice tone="warning" title={`นักเรียน ${dropped} คนในฉบับร่างไม่อยู่ในฐานข้อมูลปีการศึกษาปัจจุบันแล้ว`}>
          รายชื่อดังกล่าวถูกนำออกจากฟอร์ม กรุณาตรวจรายชื่อในขั้นที่ 2 อีกครั้ง
        </Notice>
      ) : null}
      <ClassLeaveForm
        // เปลี่ยนคำร้อง = ฟอร์มใหม่ทั้งชุด
        key={detail.item.id}
        options={options}
        initial={{
          saved: { id: detail.item.id, version: detail.item.version, referenceNo: detail.item.referenceNo },
          draft: detail.draft,
          students: selected.students,
          coOwners,
          attachments,
          returnedComment: returned
            ? { by: returned.actorName ?? 'ผู้พิจารณา', comment: returned.comment }
            : null,
          step: Number.isInteger(requestedStep) ? requestedStep : detail.draft.formStep,
        }}
      />
    </div>
  );
}
