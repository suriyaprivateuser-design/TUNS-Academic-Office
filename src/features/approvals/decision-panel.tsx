'use client';

import { Check, Undo2, X } from 'lucide-react';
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
import type { ApprovalDecision } from '@/services/approvals';
import { cancelApprovalAction, decideAction } from './actions';

type Mode = ApprovalDecision | 'cancel';

interface Pending {
  mode: Mode;
  /** สร้างครั้งเดียวต่อการเปิดกล่องยืนยัน — กดซ้ำหรือเครือข่ายส่งซ้ำไม่ทำให้พิจารณาสองครั้ง */
  key: string;
}

/**
 * ปุ่มพิจารณาของผู้มีสิทธิ์ในขั้นปัจจุบัน และปุ่มยกเลิกของผู้เสนอ
 * การแสดงปุ่มเป็นเพียงความสะดวก — สิทธิ์และเวอร์ชันของคำขอถูกตรวจที่ Server อีกครั้งเมื่อกด
 */
export function DecisionPanel({
  requestId,
  version,
  title,
  stepName,
  stepKind,
  canDecide,
  canCancel,
}: {
  requestId: string;
  version: number;
  title: string;
  stepName: string | null;
  stepKind: 'review' | 'approve' | null;
  canDecide: boolean;
  canCancel: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [pending, setPending] = useState<Pending | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canDecide && !canCancel) return null;

  const approveLabel = stepKind === 'review' ? 'ผ่านการตรวจสอบ' : 'อนุมัติ';
  const copy: Record<Mode, { title: string; description: string; confirm: string; label: string; required: boolean }> = {
    approve: {
      title: `${approveLabel}เอกสารนี้`,
      description: `“${title}” จะไปยังขั้นตอนถัดไป หรือมีผลทันทีถ้านี่เป็นขั้นสุดท้าย`,
      confirm: approveLabel,
      label: 'ความเห็น (ไม่บังคับ)',
      required: false,
    },
    return: {
      title: 'ส่งกลับให้ผู้เสนอแก้ไข',
      description: 'ผู้เสนอจะได้รับแจ้งพร้อมข้อความนี้ และต้องส่งเสนอใหม่หลังแก้ไข',
      confirm: 'ส่งกลับแก้ไข',
      label: 'สิ่งที่ต้องแก้ไข',
      required: true,
    },
    reject: {
      title: 'ไม่อนุมัติเอกสารนี้',
      description: 'การพิจารณาจะสิ้นสุดที่ขั้นตอนนี้ ผู้เสนอจะได้รับแจ้งพร้อมเหตุผล',
      confirm: 'ไม่อนุมัติ',
      label: 'เหตุผลที่ไม่อนุมัติ',
      required: true,
    },
    cancel: {
      title: 'ยกเลิกเอกสารที่เสนอ',
      description: 'เอกสารจะออกจากกระบวนการพิจารณา ผู้พิจารณาจะได้รับแจ้ง การยกเลิกย้อนกลับไม่ได้',
      confirm: 'ยกเลิกเอกสาร',
      label: 'เหตุผลที่ยกเลิก',
      required: true,
    },
  };
  const active = pending ? copy[pending.mode] : null;

  const open = (mode: Mode) => {
    setComment('');
    setError(null);
    setPending({ mode, key: crypto.randomUUID() });
  };

  const confirm = async () => {
    if (!pending || !active) return;
    if (active.required && comment.trim().length < 3) {
      setError('กรุณาระบุอย่างน้อย 3 ตัวอักษร');
      return;
    }
    setBusy(true);
    setError(null);
    const result =
      pending.mode === 'cancel'
        ? await cancelApprovalAction({ requestId, reason: comment })
        : await decideAction({
            requestId,
            decision: pending.mode,
            comment,
            expectedVersion: version,
            idempotencyKey: pending.key,
          });
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message);
      // มีผู้อื่นดำเนินการไปก่อน: ดึงสถานะล่าสุดมาแสดงใต้กล่องนี้
      if (result.error.code === 'CONFLICT') router.refresh();
      return;
    }
    toast.success(
      pending.mode === 'approve'
        ? `บันทึกการ${approveLabel}แล้ว`
        : pending.mode === 'return'
          ? 'ส่งกลับให้ผู้เสนอแก้ไขแล้ว'
          : pending.mode === 'reject'
            ? 'บันทึกการไม่อนุมัติแล้ว'
            : 'ยกเลิกเอกสารแล้ว',
    );
    setPending(null);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-3">
      {canDecide ? (
        <>
          <p className="text-label text-muted-foreground">
            เอกสารนี้อยู่ที่ขั้นตอน <span className="font-semibold text-foreground">{stepName}</span> และรอคุณพิจารณา
          </p>
          <div className="flex flex-col gap-2">
            <Button size="lg" onClick={() => open('approve')}>
              <Check className="size-[1.125rem]" strokeWidth={2} aria-hidden />
              {approveLabel}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => open('return')}>
                <Undo2 className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                ส่งกลับแก้ไข
              </Button>
              <Button variant="secondary" onClick={() => open('reject')}>
                <X className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                ไม่อนุมัติ
              </Button>
            </div>
          </div>
        </>
      ) : null}
      {canCancel ? (
        <Button variant="ghost" onClick={() => open('cancel')}>
          ยกเลิกเอกสารที่เสนอ
        </Button>
      ) : null}

      <Dialog open={pending !== null} onOpenChange={(next) => (busy || next ? undefined : setPending(null))}>
        <DialogContent size="sm" hideClose={busy}>
          <DialogHeader>
            <DialogTitle>{active?.title}</DialogTitle>
            <DialogDescription>{active?.description}</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-1.5">
            <Label htmlFor={id}>
              {active?.label}
              {active?.required ? <span className="ml-1 text-caption font-normal text-accent">(จำเป็น)</span> : null}
            </Label>
            <Textarea
              id={id}
              rows={3}
              value={comment}
              maxLength={1000}
              onChange={(event) => setComment(event.target.value)}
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
            <Button variant="secondary" onClick={() => setPending(null)} disabled={busy}>
              ย้อนกลับ
            </Button>
            <Button
              variant={pending?.mode === 'reject' || pending?.mode === 'cancel' ? 'danger' : 'primary'}
              loading={busy}
              onClick={() => void confirm()}
            >
              {active?.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
