'use client';

import { Ban, CheckCheck, PencilLine } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ReasonDialog } from '@/components/shared/reason-dialog';
import { Button } from '@/components/ui/button';
import { acknowledgeAction, cancelRequestAction, reopenRequestAction } from './actions';

export function RequestActions({
  requestId,
  activityName,
  status,
  canCancel,
  canReopen,
  canAcknowledge,
}: {
  requestId: string;
  activityName: string;
  status: string;
  canCancel: boolean;
  canReopen: boolean;
  canAcknowledge: boolean;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<'cancel' | 'reopen' | null>(null);
  const [acknowledging, setAcknowledging] = useState(false);

  const acknowledge = async () => {
    setAcknowledging(true);
    const result = await acknowledgeAction(requestId);
    setAcknowledging(false);
    if (result.ok) toast.success('บันทึกการรับทราบแล้ว');
    else toast.error(result.error.message);
  };

  return (
    <>
      {canAcknowledge ? (
        <Button onClick={() => void acknowledge()} loading={acknowledging}>
          <CheckCheck className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
          รับทราบ
        </Button>
      ) : null}
      {canReopen ? (
        <Button variant="secondary" onClick={() => setDialog('reopen')}>
          <PencilLine className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
          ขอแก้ไข
        </Button>
      ) : null}
      {canCancel ? (
        <Button variant="secondary" onClick={() => setDialog('cancel')}>
          <Ban className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
          ยกเลิกคำร้อง
        </Button>
      ) : null}

      <ReasonDialog
        open={dialog === 'cancel'}
        onOpenChange={(open) => setDialog(open ? 'cancel' : null)}
        title="ยกเลิกคำร้อง"
        description={`“${activityName}” จะถูกยกเลิก${status === 'draft' || status === 'returned' ? '' : ' และผู้พิจารณาจะได้รับแจ้ง'} การยกเลิกย้อนกลับไม่ได้`}
        reasonLabel="เหตุผลที่ยกเลิก"
        confirmLabel="ยกเลิกคำร้อง"
        tone="danger"
        // ฉบับร่างยกเลิกได้โดยไม่ต้องให้เหตุผล เอกสารที่อยู่ระหว่างพิจารณาต้องระบุ
        required={status !== 'draft' && status !== 'returned'}
        onConfirm={async (reason) => {
          const result = await cancelRequestAction(requestId, reason);
          if (!result.ok) return result.error.message;
          toast.success('ยกเลิกคำร้องแล้ว');
          router.refresh();
          return null;
        }}
      />
      <ReasonDialog
        open={dialog === 'reopen'}
        onOpenChange={(open) => setDialog(open ? 'reopen' : null)}
        title="ขอแก้ไขคำร้องที่พิจารณาแล้ว"
        description="คำร้องจะกลับเป็นฉบับร่างเพื่อแก้ไข และต้องเสนอพิจารณาใหม่ทั้งกระบวนการ ครูที่ได้รับแจ้งไปแล้วจะได้รับแจ้งว่ามีการเปลี่ยนแปลง ฉบับเดิมยังถูกเก็บไว้"
        reasonLabel="เหตุผลที่ขอแก้ไข"
        confirmLabel="ขอแก้ไข"
        required
        onConfirm={async (reason) => {
          const result = await reopenRequestAction(requestId, reason);
          if (!result.ok) return result.error.message;
          toast.success('เปิดให้แก้ไขแล้ว');
          router.push(`/class-leave/${requestId}/edit`);
          return null;
        }}
      />
    </>
  );
}
