'use server';

import { revalidatePath } from 'next/cache';
import type { RoutePreview } from '@/components/shared/approval-route';
import { getAcademicForm } from '@/config/academic-forms';
import { runAction, type ActionResult } from '@/lib/actions';
import { requireUserOrThrow } from '@/lib/auth/session';
import { notFound } from '@/lib/errors';
import { RATE_LIMITS } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import {
  cancelDocument,
  canAuthorForm,
  createDocument,
  getDocument,
  reopenDocument,
  saveDocument,
  submitDocument,
  type DocumentSubmitOutcome,
} from '@/services/academic-forms';
import { previewApprovalRoute } from '@/services/approvals';

function refresh(id?: string) {
  revalidatePath('/documents/memos', 'layout');
  revalidatePath('/documents/approvals', 'layout');
  revalidatePath('/workspace');
  if (id) revalidatePath(`/documents/memos/${id}`);
}

export interface SavedDocument {
  id: string;
  version: number;
  referenceNo: string | null;
}

/**
 * บันทึกฉบับร่าง: ครั้งแรกสร้างเอกสาร (ได้เลขอ้างอิง) ครั้งถัดไปแก้ไขด้วย expectedVersion
 * `idempotencyKey` สร้างครั้งเดียวต่อฟอร์มที่เปิด — กดซ้ำหรือเครือข่ายส่งซ้ำจะไม่ได้เอกสารสองฉบับ
 * ชนิดและความยาวของทุกช่อง รวมถึงสิทธิ์จัดทำแบบนั้น ตรวจที่ Server ทุกครั้ง
 */
export async function saveDocumentAction(
  target: { id: string; expectedVersion: number } | null,
  formId: string,
  input: unknown,
  idempotencyKey: string,
): Promise<ActionResult<SavedDocument>> {
  const user = await requireUserOrThrow().catch(() => null);
  return runAction(
    async () => {
      const current = user ?? (await requireUserOrThrow());
      const db = getDb();
      if (target) {
        const saved = await saveDocument(db, current, String(target.id), input, Number(target.expectedVersion));
        refresh(target.id);
        return { id: target.id, version: saved.version, referenceNo: null };
      }
      const created = await createDocument(db, current, String(formId), input, String(idempotencyKey).slice(0, 80));
      refresh(created.id);
      return { id: created.id, version: created.version, referenceNo: created.referenceNo };
    },
    user ? { rateLimit: { key: `${user.id}:documents.save`, rule: RATE_LIMITS.write } } : {},
  );
}

export async function submitDocumentAction(
  id: string,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<ActionResult<DocumentSubmitOutcome>> {
  const user = await requireUserOrThrow().catch(() => null);
  return runAction(
    async () => {
      const current = user ?? (await requireUserOrThrow());
      const outcome = await submitDocument(
        getDb(),
        current,
        String(id),
        Number(expectedVersion),
        String(idempotencyKey).slice(0, 80),
      );
      refresh(id);
      return outcome;
    },
    user ? { rateLimit: { key: `${user.id}:documents.submit`, rule: RATE_LIMITS.write } } : {},
  );
}

export async function cancelDocumentAction(id: string, reason: string): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await cancelDocument(getDb(), user, String(id), String(reason ?? '').slice(0, 500));
    refresh(id);
  });
}

export async function reopenDocumentAction(id: string, reason: string): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await reopenDocument(getDb(), user, String(id), String(reason ?? '').slice(0, 500));
    refresh(id);
  });
}

/**
 * เส้นทางการพิจารณาที่เอกสารจะผ่านถ้าส่งตอนนี้ (อ่านอย่างเดียว)
 * `steps` ว่าง = แบบนี้ไม่มีขั้นตอนพิจารณา · null = ยังไม่ได้ตั้งค่าขั้นตอนอนุมัติของแบบนี้
 */
export async function previewDocumentRouteAction(
  formId: string,
  documentId: string | null,
): Promise<ActionResult<RoutePreview | null>> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    const db = getDb();
    const def = getAcademicForm(String(formId));
    if (!def) throw notFound('ไม่พบแบบฟอร์มนี้');
    if (def.approval.length === 0) return { workflowName: '', steps: [] };
    if (documentId) {
      // ผู้เสนอของคำขออนุมัติคือเจ้าของเอกสาร (สิทธิ์เห็นเอกสารตรวจใน getDocument)
      const detail = await getDocument(db, user, String(documentId));
      if (detail.item.formId !== def.id) throw notFound('ไม่พบเอกสาร');
      return previewApprovalRoute(db, def.id, { requesterId: detail.item.ownerId, departmentId: detail.departmentId });
    }
    if (!canAuthorForm(user, def)) throw notFound('ไม่พบแบบฟอร์มนี้');
    return previewApprovalRoute(db, def.id, { requesterId: user.id, departmentId: user.departmentId });
  });
}
