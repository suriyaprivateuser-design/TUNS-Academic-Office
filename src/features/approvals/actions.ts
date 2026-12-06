'use server';

import { revalidatePath } from 'next/cache';
import { runAction, type ActionResult } from '@/lib/actions';
import { requireUserOrThrow } from '@/lib/auth/session';
import { validation } from '@/lib/errors';
import { RATE_LIMITS } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import { cancelSubject, decideSubject, subjectPath } from '@/services/approval-subjects';
import type { ApprovalDecision, DecisionResult } from '@/services/approvals';

const DECISIONS: readonly ApprovalDecision[] = ['approve', 'reject', 'return'];

function refresh(subjectType: string, subjectId: string) {
  revalidatePath('/documents/approvals', 'layout');
  revalidatePath('/class-leave', 'layout');
  revalidatePath('/workspace');
  const path = subjectPath(subjectType, subjectId);
  if (path) revalidatePath(path);
}

export type DecisionOutcome = Pick<DecisionResult, 'requestStatus' | 'subjectStatus' | 'finalApproval'>;

/**
 * พิจารณาเอกสาร (อนุมัติ/ผ่าน ส่งกลับแก้ไข ไม่อนุมัติ)
 * สิทธิ์ ผู้พิจารณาของขั้นปัจจุบัน และเวอร์ชันของคำขอ ตรวจที่ Server ทุกครั้ง —
 * สองคนกดพร้อมกันสำเร็จได้คนเดียว อีกคนได้รับแจ้งว่าคำขอถูกดำเนินการไปแล้ว
 */
export async function decideAction(input: {
  requestId: string;
  decision: ApprovalDecision;
  comment?: string;
  expectedVersion: number;
  idempotencyKey: string;
}): Promise<ActionResult<DecisionOutcome>> {
  const user = await requireUserOrThrow().catch(() => null);
  return runAction(
    async () => {
      const current = user ?? (await requireUserOrThrow());
      if (!DECISIONS.includes(input.decision)) throw validation();
      const comment = String(input.comment ?? '').trim().slice(0, 1000);
      if (input.decision !== 'approve' && comment.length < 3) {
        throw validation('กรุณาระบุเหตุผลหรือสิ่งที่ต้องแก้ไข', { comment: 'กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร' });
      }
      const result = await decideSubject(getDb(), current, {
        requestId: String(input.requestId),
        decision: input.decision,
        comment: comment || null,
        expectedVersion: Number(input.expectedVersion),
        idempotencyKey: String(input.idempotencyKey).slice(0, 80),
      });
      refresh(result.subject.type, result.subject.id);
      return {
        requestStatus: result.requestStatus,
        subjectStatus: result.subjectStatus,
        finalApproval: result.finalApproval,
      };
    },
    user ? { rateLimit: { key: `${user.id}:approvals.decide`, rule: RATE_LIMITS.write } } : {},
  );
}

/** ผู้เสนอ (หรือผู้มีสิทธิ์) ยกเลิกเอกสารที่อยู่ระหว่างพิจารณา */
export async function cancelApprovalAction(input: { requestId: string; reason: string }): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    const reason = String(input.reason ?? '').trim().slice(0, 500);
    if (reason.length < 3) throw validation('กรุณาระบุเหตุผลที่ยกเลิก', { reason: 'กรุณาระบุเหตุผล' });
    const cancelled = await cancelSubject(getDb(), user, { requestId: String(input.requestId), reason });
    refresh(cancelled.subjectType, cancelled.subjectId);
  });
}
