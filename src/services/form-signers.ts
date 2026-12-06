/**
 * ชื่อใต้เส้นลงชื่อและผลการพิจารณาที่พิมพ์ในแบบฟอร์ม วก.
 *
 * แบบฟอร์มกระดาษของโรงเรียนพิมพ์ชื่อผู้บริหารไว้ใต้เส้นลงชื่อ ระบบไม่เก็บชื่อเหล่านั้นไว้ในโค้ด
 * แต่อ่านจากฐานข้อมูล ณ เวลาที่สร้างเอกสาร:
 *   1. ถ้าขั้นตอนนั้นพิจารณาในระบบแล้ว → ชื่อของผู้พิจารณา (หรือผู้ที่ถูกพิจารณาแทน)
 *   2. ถ้ายังไม่พิจารณา และมีผู้ดำรงตำแหน่งเพียงคนเดียว → ชื่อของผู้นั้น
 *   3. นอกเหนือจากนั้น → ว่าง (เอกสารแสดงเส้นประให้กรอกเอง)
 *
 * ผลการพิจารณาเป็น "บันทึกในระบบ" (ใคร ทำอะไร เมื่อใด) ไม่ใช่ลายมือชื่อ และไม่ใช่การลงนามอิเล็กทรอนิกส์
 * ผู้เรียกต้องตรวจสิทธิ์การเห็นเอกสารของผู้ใช้ก่อนเรียกฟังก์ชันนี้
 */
import 'server-only';
import type { RoleId } from '@/config/roles';
import type { Db } from '@/repositories/db';
import { ApprovalActions, ApprovalRequests, type ApprovalStepSnapshot } from '@/schemas/database/document';
import { UserRoles, Users } from '@/schemas/database/master';
import type { RowOf } from '@/schemas/database/types';

export interface SignerBox {
  /** ชื่อที่พิมพ์ในวงเล็บใต้เส้นลงชื่อ (null = เว้นให้กรอก) */
  name: string | null;
  /** ผลการพิจารณาที่บันทึกในระบบ (null = ยังไม่พิจารณา หรือเอกสารไม่ผ่านขั้นตอนนี้) */
  decision: 'approved' | 'rejected' | 'returned' | null;
  decidedAt: string | null;
  /** ผู้บันทึกผลในระบบ เมื่อเป็นการพิจารณาแทน (null = ผู้ดำรงตำแหน่งบันทึกเอง) */
  actingName: string | null;
  comment: string | null;
}

export interface FormSigners {
  departmentHead: SignerBox;
  deputy: SignerBox;
  director: SignerBox;
}

export const EMPTY_SIGNER: SignerBox = {
  name: null,
  decision: null,
  decidedAt: null,
  actingName: null,
  comment: null,
};

const DECISION = { approve: 'approved', reject: 'rejected', return: 'returned' } as const;

export async function getFormSigners(
  db: Db,
  input: { departmentId: string | null; approvalRequestId: string | null },
): Promise<FormSigners> {
  const requestId = input.approvalRequestId;
  const [users, roles, request, actions] = await Promise.all([
    db.repo(Users).all(),
    db.repo(UserRoles).all(),
    requestId ? db.repo(ApprovalRequests).byId(requestId) : null,
    requestId ? db.repo(ApprovalActions).filter((row) => row.request_id === requestId) : [],
  ]);
  const nameById = new Map(users.map((user) => [user.id, user.display_name]));
  const activeIds = new Set(users.filter((user) => user.status === 'active').map((user) => user.id));

  const holders = (roleId: RoleId, match?: (row: RowOf<typeof UserRoles>) => boolean): string[] =>
    Array.from(
      new Set(
        roles
          .filter((row) => row.status === 'active' && row.role_id === roleId && (!match || match(row)))
          .map((row) => row.user_id),
      ),
    ).filter((id) => activeIds.has(id));

  const box = (holderIds: readonly string[], matchStep: (step: ApprovalStepSnapshot) => boolean): SignerBox => {
    const step = request?.steps.find(matchStep) ?? null;
    const action = step
      ? actions
          .filter(
            (row) =>
              row.step_order === step.order &&
              (row.action === 'approve' || row.action === 'reject' || row.action === 'return'),
          )
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .at(-1)
      : undefined;
    const signerId = action ? (action.on_behalf_of ?? action.actor_id) : null;
    const soleHolder = holderIds.length === 1 ? holderIds[0] : undefined;
    return {
      name: (signerId ? nameById.get(signerId) : undefined) ?? (soleHolder ? nameById.get(soleHolder) : undefined) ?? null,
      decision: action ? DECISION[action.action as keyof typeof DECISION] : null,
      decidedAt: action?.created_at ?? null,
      actingName: action?.on_behalf_of && action.actor_id ? (nameById.get(action.actor_id) ?? null) : null,
      comment: action?.comment ?? null,
    };
  };

  return {
    departmentHead: box(
      input.departmentId ? holders('department_head', (row) => row.department_id === input.departmentId) : [],
      (step) => step.approverType === 'requester_department_head',
    ),
    deputy: box(
      holders('deputy_director'),
      (step) => step.approverType === 'role' && step.approverRef === 'deputy_director',
    ),
    director: box(holders('director'), (step) => step.approverType === 'role' && step.approverRef === 'director'),
  };
}
