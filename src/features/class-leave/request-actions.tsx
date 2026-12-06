'use client';

import { Ban, CheckCheck, PencilLine } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { acknowledgeAction, cancelRequestAction, reopenRequestAction } from './actions';

/** กล่องยืนยันที่ต้องระบุเหตุผล (ยกเลิก / ขอแก้ไขหลังการพิจารณา) */
function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  reasonLabel,
  confirmLabel,
  tone = 'primary',
  required,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  reasonLabel: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  required: boolean;
  onConfirm: (reason: string) => Promise<string | null>;
}) {
  const id = useId();
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (required && reason.trim().length < 3) {
      setError('กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร');
      return;
    }
    setPending(true);
    setError(null);
    const message = await onConfirm(reason.trim());
    setPending(false);
    if (message) setError(message);
    else {
      setReason('');
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (pending ? undefined : onOpenChange(next))}>
      <DialogContent size="sm" hideClose={pending}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-1.5">
          <Label htmlFor={id}>
            {reasonLabel}
            {required ? <span className="ml-1 text-caption font-normal text-accent">(จำเป็น)</span> : null}
          </Label>
          <Textarea
            id={id}
            rows={3}
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error` : undefined}
          />
          {error ? (
            <p id={`${id}-error`} role="alert" className="text-caption font-medium text-danger">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
            ไม่ทำรายการ
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={pending} onClick={() => void submit()}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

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
