import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { AccessDenied } from '@/components/shared/access-denied';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { getAcademicForm } from '@/config/academic-forms';
import { DocumentActions } from '@/features/documents/document-actions';
import { FormEditor } from '@/features/documents/form-editor';
import { requireUser } from '@/lib/auth/session';
import { isAppError } from '@/lib/errors';
import { getDb } from '@/repositories/db';
import { getDocument } from '@/services/academic-forms';
import { getCurrentTerm } from '@/services/settings';

export const metadata: Metadata = { title: 'แก้ไขเอกสาร' };

export default async function EditMemoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ send?: string }>;
}) {
  const user = await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!user.permissions.can('documents.memos', 'edit')) {
    return <AccessDenied what="การแก้ไขเอกสารตามแบบ วก." />;
  }
  const db = getDb();
  const detail = await getDocument(db, user, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  });
  // ส่งแล้วหรือไม่มีสิทธิ์แก้ไข → ไปหน้ารายละเอียด (แก้ไขได้เฉพาะฉบับร่างและฉบับที่ถูกส่งกลับ)
  if (!detail.canEdit) redirect(`/documents/memos/${id}`);
  const def = getAcademicForm(detail.item.formId);
  if (!def) notFound();
  const term = await getCurrentTerm(db);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={def.title}
        description={def.summary}
        meta={<StatusBadge status={detail.item.status} />}
        actions={
          <DocumentActions
            documentId={id}
            title={detail.item.title}
            status={detail.item.status}
            canCancel={detail.canCancel}
            canReopen={false}
          />
        }
      />
      <FormEditor
        // เปลี่ยนเอกสาร = ฟอร์มใหม่ทั้งชุด
        key={detail.item.id}
        formId={def.id}
        termLabel={term?.label ?? null}
        initial={{
          saved: { id: detail.item.id, version: detail.item.version, referenceNo: detail.item.referenceNo },
          values: detail.values,
          returnedComment: detail.returnedComment,
          returned: detail.item.status === 'returned',
          sendNow: query.send === '1' && detail.canSubmit,
        }}
      />
    </div>
  );
}
