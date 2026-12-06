'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { runAction, type ActionResult } from '@/lib/actions';
import { requireUserOrThrow } from '@/lib/auth/session';
import { getDrive } from '@/lib/drive';
import { getAppUrl } from '@/lib/env';
import { validation } from '@/lib/errors';
import { RATE_LIMITS } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import { previewApprovalRoute, type DecisionResult, type RoutePreviewStep } from '@/services/approvals';
import {
  acknowledgeRequest,
  cancelRequest,
  classLeaveAdapter,
  createDraft,
  decideClassLeave,
  getEditableRequest,
  previewImpact,
  reopenRequest,
  resolveStudentCodes,
  saveDraft,
  submitRequest,
  type ImpactView,
  type StudentOption,
  type SubmitOutcome,
} from '@/services/class-leave';
import {
  beginAttachmentUpload,
  cancelAttachmentUpload,
  completeAttachmentUpload,
  removeAttachment,
  type AttachmentView,
} from '@/services/class-leave-files';
import type { BeginUploadResult } from '@/services/files/routing';

function refresh(id?: string) {
  revalidatePath('/class-leave', 'layout');
  revalidatePath('/documents/approvals', 'layout');
  revalidatePath('/workspace');
  if (id) revalidatePath(`/class-leave/${id}`);
}

/** origin ของคำขอ — ใช้เปิด upload session (CORS ของ Google resumable upload ผูกกับ origin) */
async function requestOrigin(): Promise<string> {
  const store = await headers();
  const origin = store.get('origin');
  if (origin) return origin;
  const host = store.get('x-forwarded-host') ?? store.get('host');
  return host ? `${store.get('x-forwarded-proto') ?? 'https'}://${host}` : getAppUrl();
}

export interface SavedDraft {
  id: string;
  version: number;
  referenceNo: string | null;
}

/**
 * บันทึกฉบับร่าง: ครั้งแรกสร้างคำร้อง (ได้เลขอ้างอิง) ครั้งถัดไปแก้ไขด้วย expectedVersion
 * `idempotencyKey` สร้างครั้งเดียวต่อฟอร์มที่เปิด — กดซ้ำหรือเครือข่ายส่งซ้ำจะไม่ได้คำร้องสองฉบับ
 */
export async function saveDraftAction(
  target: { id: string; expectedVersion: number } | null,
  input: unknown,
  idempotencyKey: string,
): Promise<ActionResult<SavedDraft>> {
  const user = await requireUserOrThrow().catch(() => null);
  return runAction(
    async () => {
      const current = user ?? (await requireUserOrThrow());
      const db = getDb();
      if (target) {
        const saved = await saveDraft(db, current, String(target.id), input, Number(target.expectedVersion));
        refresh(target.id);
        return { id: target.id, version: saved.version, referenceNo: null };
      }
      const created = await createDraft(db, current, input, String(idempotencyKey).slice(0, 80));
      refresh(created.id);
      return { id: created.id, version: created.version, referenceNo: created.referenceNo };
    },
    user ? { rateLimit: { key: `${user.id}:classLeave.save`, rule: RATE_LIMITS.write } } : {},
  );
}

export async function submitRequestAction(
  id: string,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<ActionResult<SubmitOutcome>> {
  const user = await requireUserOrThrow().catch(() => null);
  return runAction(
    async () => {
      const current = user ?? (await requireUserOrThrow());
      const outcome = await submitRequest(
        getDb(),
        current,
        String(id),
        Number(expectedVersion),
        String(idempotencyKey).slice(0, 80),
      );
      refresh(id);
      return outcome;
    },
    user ? { rateLimit: { key: `${user.id}:classLeave.submit`, rule: RATE_LIMITS.write } } : {},
  );
}

export async function cancelRequestAction(id: string, reason: string): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await cancelRequest(getDb(), user, String(id), String(reason ?? '').slice(0, 500));
    refresh(id);
  });
}

export async function reopenRequestAction(id: string, reason: string): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await reopenRequest(getDb(), user, String(id), String(reason ?? '').slice(0, 500));
    refresh(id);
  });
}

export async function acknowledgeAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await acknowledgeRequest(getDb(), user, String(id));
    refresh(id);
  });
}

export async function decideClassLeaveAction(input: {
  requestId: string;
  decision: 'approve' | 'reject' | 'return';
  comment?: string;
  expectedVersion: number;
}): Promise<ActionResult<Pick<DecisionResult, 'requestStatus' | 'subjectStatus' | 'finalApproval'>>> {
  const user = await requireUserOrThrow().catch(() => null);
  return runAction(
    async () => {
      const current = user ?? (await requireUserOrThrow());
      if (!['approve', 'reject', 'return'].includes(input.decision)) throw validation();
      const result = await decideClassLeave(getDb(), current, {
        requestId: String(input.requestId),
        decision: input.decision,
        comment: input.comment ? String(input.comment).slice(0, 1000) : undefined,
        expectedVersion: Number(input.expectedVersion),
      });
      refresh(result.subject.id);
      return {
        requestStatus: result.requestStatus,
        subjectStatus: result.subjectStatus,
        finalApproval: result.finalApproval,
      };
    },
    user ? { rateLimit: { key: `${user.id}:approvals.decide`, rule: RATE_LIMITS.write } } : {},
  );
}

/** ข้อมูลผลกระทบที่ส่งให้หน้าจอ — ตัดรหัสบัญชีผู้ใช้ของครูออก (หน้าจอใช้แค่ชื่อและจำนวนคาบ) */
export type ImpactPreview = Omit<ImpactView, 'teachers'> & {
  teachers: { teacherId: string; name: string; slotCount: number; hasAccount: boolean }[];
};

export async function previewImpactAction(
  draft: { studentIds: string[]; days: unknown },
  requestId: string | null,
): Promise<ActionResult<ImpactPreview>> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    const { classLeaveDraftSchema } = await import('@/schemas/forms/class-leave');
    const parsed = classLeaveDraftSchema.pick({ studentIds: true, days: true }).safeParse(draft);
    if (!parsed.success) throw validation(parsed.error.issues[0]?.message);
    const impact = await previewImpact(getDb(), user, parsed.data, requestId ? String(requestId) : null);
    return {
      ...impact,
      teachers: impact.teachers.map((teacher) => ({
        teacherId: teacher.teacherId,
        name: teacher.name,
        slotCount: teacher.slotCount,
        hasAccount: teacher.userId !== null,
      })),
    };
  });
}

export interface RoutePreview {
  workflowName: string;
  steps: RoutePreviewStep[];
}

/** เส้นทางการพิจารณาที่คำร้องจะผ่านถ้าส่งตอนนี้ (อ่านอย่างเดียว) — null = ยังไม่ได้ตั้งค่าขั้นตอนอนุมัติ */
export async function previewRouteAction(
  requestId: string | null,
  departmentId: string | null,
): Promise<ActionResult<RoutePreview | null>> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    const db = getDb();
    user.permissions.assertCan('classLeave.requests', 'view');
    // ผู้ร่วมรับผิดชอบแก้ไขคำร้องของผู้อื่นได้ — ผู้เสนอของคำขออนุมัติยังเป็นเจ้าของคำร้อง
    const requesterId = requestId ? (await getEditableRequest(db, user, String(requestId))).owner_id : user.id;
    return previewApprovalRoute(db, classLeaveAdapter.type, {
      requesterId,
      departmentId: departmentId ? String(departmentId) : null,
    });
  });
}

export async function resolveStudentCodesAction(
  codes: string[],
): Promise<ActionResult<{ matched: StudentOption[]; notFound: string[]; duplicates: string[] }>> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    if (!Array.isArray(codes)) throw validation();
    return resolveStudentCodes(getDb(), user, codes.slice(0, 2000).map((code) => String(code).slice(0, 32)));
  });
}

// ── เอกสารประกอบ ────────────────────────────────────────────────────────────────

export async function beginAttachmentAction(
  requestId: string,
  file: { filename: string; size: number; title?: string },
): Promise<ActionResult<BeginUploadResult>> {
  const user = await requireUserOrThrow().catch(() => null);
  return runAction(
    async () => {
      const current = user ?? (await requireUserOrThrow());
      return beginAttachmentUpload(getDb(), getDrive(), current, String(requestId), file, await requestOrigin());
    },
    user ? { rateLimit: { key: `${user.id}:upload`, rule: RATE_LIMITS.upload } } : {},
  );
}

/** ยืนยันผลการอัปโหลด — หน้าจอแสดง “อัปโหลดสำเร็จ” ได้ต่อเมื่อ action นี้คืน ok เท่านั้น */
export async function completeAttachmentAction(fileId: string): Promise<ActionResult<AttachmentView>> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    const attachment = await completeAttachmentUpload(getDb(), getDrive(), user, String(fileId));
    refresh();
    return attachment;
  });
}

export async function cancelAttachmentAction(fileId: string): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await cancelAttachmentUpload(getDb(), getDrive(), user, String(fileId));
  });
}

export async function removeAttachmentAction(fileId: string): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await removeAttachment(getDb(), getDrive(), user, String(fileId));
    refresh();
  });
}
