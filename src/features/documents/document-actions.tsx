'use client';

import { Ban, PencilLine } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ReasonDialog } from '@/components/shared/reason-dialog';
import { Button } from '@/components/ui/button';
import type { DocumentStatus } from '@/config/reference';
import { cancelDocumentAction, reopenDocumentAction } from './actions';

/**
 * “ขอแก้ไข” และ “ยกเลิก” ของเอกสารตามแบบ วก.
 * ปุ่มแสดงตามสิทธิ์ที่ Server คำนวณไว้ (canCancel / canReopen) และ Server ตรวจสิทธิ์ซ้ำทุกครั้งที่ทำรายการ
 */
export function DocumentActions({
  documentId,
  title,
  status,
  canCancel,
  canReopen,
}: {
  documentId: string;
  title: string;
  status: DocumentStatus;
  canCancel: boolean;
  canReopen: boolean;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<'cancel' | 'reopen' | null>(null);
  // ฉบับร่างและฉบับที่ถูกส่งกลับยกเลิกได้โดยไม่ต้องให้เหตุผล เอกสารที่ส่งแล้วต้องระบุ (ตรงกับที่ Server ตรวจ)
  const editable = status === 'draft' || status === 'returned';
  const underReview = status === 'pending_review' || status === 'in_consideration';
  const cancelLabel = editable ? 'ยกเลิกฉบับร่าง' : 'ยกเลิกเอกสาร';

  if (!canCancel && !canReopen) return null;

  return (
    <>
      {canReopen ? (
        <Button variant="secondary" onClick={() => setDialog('reopen')}>
          <PencilLine className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
          ขอแก้ไข
        </Button>
      ) : null}
      {canCancel ? (
        <Button variant="secondary" onClick={() => setDialog('cancel')}>
          <Ban className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
          {cancelLabel}
        </Button>
      ) : null}

      <ReasonDialog
        open={dialog === 'cancel'}
        onOpenChange={(open) => setDialog(open ? 'cancel' : null)}
        title={cancelLabel}
        description={`“${title}” จะถูกยกเลิก${underReview ? ' และผู้พิจารณาจะได้รับแจ้ง' : ''} การยกเลิกย้อนกลับไม่ได้`}
        reasonLabel="เหตุผลที่ยกเลิก"
        confirmLabel={cancelLabel}
        tone="danger"
        required={!editable}
        onConfirm={async (reason) => {
          const result = await cancelDocumentAction(documentId, reason);
          if (!result.ok) return result.error.message;
          toast.success('ยกเลิกเอกสารแล้ว');
          // จากหน้าแก้ไข: เอกสารที่ยกเลิกแล้วแก้ไขไม่ได้ จึงไปหน้ารายละเอียด
          router.replace(`/documents/memos/${documentId}`);
          router.refresh();
          return null;
        }}
      />
      <ReasonDialog
        open={dialog === 'reopen'}
        onOpenChange={(open) => setDialog(open ? 'reopen' : null)}
        title="ขอแก้ไขเอกสารที่ส่งแล้ว"
        description="เอกสารจะกลับเป็นฉบับร่างเพื่อแก้ไข และต้องส่งใหม่ทั้งกระบวนการ ฉบับที่ส่งไปแล้วยังถูกเก็บไว้เป็นเวอร์ชันเดิม"
        reasonLabel="เหตุผลที่ขอแก้ไข"
        confirmLabel="ขอแก้ไข"
        required
        onConfirm={async (reason) => {
          const result = await reopenDocumentAction(documentId, reason);
          if (!result.ok) return result.error.message;
          toast.success('เปิดให้แก้ไขแล้ว');
          router.push(`/documents/memos/${documentId}/edit`);
          return null;
        }}
      />
    </>
  );
}
