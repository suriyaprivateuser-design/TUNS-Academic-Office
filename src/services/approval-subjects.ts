/**
 * ทะเบียนของประเภทเอกสารที่เข้ากระบวนการอนุมัติ (ข้อ 12)
 *
 * หน้าจอ “เสนอและพิจารณาอนุมัติ” ทำงานกับเอกสารทุกประเภทผ่านทะเบียนนี้
 * เมื่อมี Module ใหม่ที่ต้องเสนออนุมัติ ให้เพิ่ม adapter และกรณีใน `decideSubject` / `cancelSubject` ที่นี่ที่เดียว
 */
import 'server-only';
import { AppError, notFound } from '@/lib/errors';
import type { Db } from '@/repositories/db';
import { ApprovalRequests } from '@/schemas/database/document';
import type { DecisionInput, DecisionResult, SubjectAdapter } from './approvals';
import { cancelRequest, classLeaveAdapter, decideClassLeave } from './class-leave';
import type { CurrentUser } from './identity';

export const APPROVAL_ADAPTERS: readonly SubjectAdapter[] = [classLeaveAdapter];

export function adapterFor(subjectType: string): SubjectAdapter | null {
  return APPROVAL_ADAPTERS.find((adapter) => adapter.type === subjectType) ?? null;
}

/** หน้าของเอกสารต้นทาง (ใช้ทำลิงก์จากหน้าพิจารณา) */
export function subjectPath(subjectType: string, subjectId: string): string | null {
  return subjectType === classLeaveAdapter.type ? `/class-leave/${subjectId}` : null;
}

async function subjectTypeOf(db: Db, requestId: string): Promise<{ type: string; subjectId: string }> {
  const request = await db.repo(ApprovalRequests).byId(requestId);
  // ผู้ที่ไม่มีสิทธิ์จะถูกปฏิเสธในขั้นตัดสินของแต่ละ Module — ที่นี่แยกเฉพาะ “ไม่มีคำขอนี้”
  if (!request) throw notFound('ไม่พบคำขออนุมัติ');
  return { type: request.subject_type, subjectId: request.subject_id };
}

export async function decideSubject(db: Db, user: CurrentUser, input: DecisionInput): Promise<DecisionResult> {
  const { type } = await subjectTypeOf(db, input.requestId);
  switch (type) {
    case classLeaveAdapter.type:
      return decideClassLeave(db, user, input);
    default:
      throw new AppError('UNSUPPORTED', 'ยังไม่รองรับการพิจารณาเอกสารประเภทนี้');
  }
}

export async function cancelSubject(
  db: Db,
  user: CurrentUser,
  input: { requestId: string; reason: string },
): Promise<{ subjectType: string; subjectId: string }> {
  const { type, subjectId } = await subjectTypeOf(db, input.requestId);
  switch (type) {
    case classLeaveAdapter.type:
      await cancelRequest(db, user, subjectId, input.reason);
      return { subjectType: type, subjectId };
    default:
      throw new AppError('UNSUPPORTED', 'ยังไม่รองรับการยกเลิกเอกสารประเภทนี้');
  }
}
