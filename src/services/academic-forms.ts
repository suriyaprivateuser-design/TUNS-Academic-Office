/**
 * Academic Forms Service — เอกสารตามแบบฟอร์มวิชาการ วก.1–วก.13 (ระบบย่อย 02.4)
 *
 * เอกสารหนึ่งฉบับ = หนึ่งแถวใน `Documents` (ค่าที่กรอกอยู่ใน `form_data`)
 *   - ฉบับร่าง/ถูกส่งกลับ แก้ไขได้ ตรวจชนิดข้อมูลทุกครั้งที่บันทึก
 *   - “ส่ง” ตรวจความครบถ้วน แล้วบันทึกสำเนาเป็น `DocumentVersions` (ไม่ถูกแก้ไขอีก)
 *   - แบบที่มีช่องลงนามของผู้บริหารเข้าสู่ Approval Workflow กลาง ตามขั้นตอนในช่องลงนามของแบบ
 *   - แบบที่ไม่มีช่องพิจารณา ส่งแล้วถือว่าจัดทำเสร็จ และแจ้งสำนักงานวิชาการ
 *   - แก้ไขหลังส่ง = “ขอแก้ไข” กลับเป็นฉบับร่าง แล้วส่งใหม่เป็นเวอร์ชันถัดไป (เวอร์ชันเดิมยังอยู่ครบ)
 *
 * วก.3 ไม่ผ่านไฟล์นี้ — จัดทำด้วยระบบขอเวลาเรียน (services/class-leave)
 */
import 'server-only';
import {
  ACADEMIC_FORMS,
  getAcademicForm,
  isFormId,
  type AcademicFormDef,
  type FormId,
  type FormValues,
  type PrefillKey,
} from '@/config/academic-forms';
import type { DocumentStatus } from '@/config/reference';
import type { RoleId } from '@/config/roles';
import { conflict, forbidden, notFound, validation } from '@/lib/errors';
import { toBuddhistYear, toSchoolDate } from '@/lib/utils/thai-date';
import type { Db } from '@/repositories/db';
import { ApprovalRequests, DocumentVersions, Documents } from '@/schemas/database/document';
import { Departments, UserRoles, Users } from '@/schemas/database/master';
import type { RowOf } from '@/schemas/database/types';
import { findFormIssues, normalizeForSubmit, parseFormValues } from '@/schemas/forms/academic-forms';
import {
  cancelApproval,
  decide,
  getApprovalDetail,
  submitForApproval,
  type ApprovalDetail,
  type ApprovalSubject,
  type DecisionInput,
  type DecisionResult,
  type SubjectAdapter,
} from './approvals';
import type { CurrentUser } from './identity';
import { addNotifications } from './notifications';
import { getCurrentTerm } from './settings';

export type DocumentRow = RowOf<typeof Documents>;

const EDITABLE: readonly DocumentStatus[] = ['draft', 'returned'];
const PENDING: readonly DocumentStatus[] = ['pending_review', 'in_consideration'];
const HEAD_ROLES: readonly RoleId[] = ['department_head', 'unit_head', 'academic_head'];
const MAX_TITLE = 300;

function adapterOf(def: AcademicFormDef): SubjectAdapter {
  return {
    type: def.id,
    resource: 'documents.approvals',
    label: `${def.code} ${def.title}`,
    linkPath: (requestId) => `/documents/approvals/${requestId}`,
    async applyStatus(db, uow, subject, status, context) {
      uow.add(db.repo(Documents).update(subject.id, { status, approval_request_id: context.requestId }));
      if (status === 'approved') {
        const version = await db
          .repo(DocumentVersions)
          .find((row) => row.document_id === subject.id && row.version_no === subject.version);
        if (version && version.status !== 'approved') {
          uow.add(db.repo(DocumentVersions).update(version.id, { status: 'approved' }));
        }
      }
    },
  };
}

/** adapter ของแบบที่มีขั้นตอนพิจารณา (ชนิดของเอกสารในกระบวนการอนุมัติ = รหัสแบบ เช่น `wk01`) */
export const ACADEMIC_FORM_ADAPTERS: readonly SubjectAdapter[] = ACADEMIC_FORMS.filter(
  (def) => def.approval.length > 0,
).map(adapterOf);

function adapterFor(def: AcademicFormDef): SubjectAdapter | null {
  return ACADEMIC_FORM_ADAPTERS.find((adapter) => adapter.type === def.id) ?? null;
}

function recordContext(row: DocumentRow) {
  return { ownerIds: [row.owner_id], participantIds: [], departmentId: row.department_id, unitId: row.unit_id };
}

function requireForm(formId: string): AcademicFormDef {
  const def = getAcademicForm(formId);
  if (!def) throw notFound('ไม่พบแบบฟอร์มนี้');
  return def;
}

/** แบบของเอกสาร — เอกสารประเภทอื่นในตาราง Documents ไม่อยู่ในความรับผิดชอบของ service นี้ */
function formOf(row: DocumentRow): AcademicFormDef | null {
  return isFormId(row.document_type_id) ? getAcademicForm(row.document_type_id) : null;
}

export function canAuthorForm(user: CurrentUser, def: AcademicFormDef): boolean {
  if (def.linked || !user.permissions.can('documents.memos', 'create')) return false;
  return def.authors === 'staff' || user.roles.some((role) => HEAD_ROLES.includes(role.roleId));
}

function assertCanAuthor(user: CurrentUser, def: AcademicFormDef): void {
  user.permissions.assertCan('documents.memos', 'create');
  if (def.linked) throw validation(`แบบ ${def.code} จัดทำผ่าน “${def.linked.label}”`);
  if (!canAuthorForm(user, def)) {
    throw forbidden(`แบบ ${def.code} จัดทำโดยหัวหน้ากลุ่มสาระการเรียนรู้หรือหัวหน้างาน`);
  }
}

function parseOrThrow(def: AcademicFormDef, input: unknown): FormValues {
  const parsed = parseFormValues(def, input);
  if (!parsed.ok) throw validation('ข้อมูลในฟอร์มไม่ถูกต้อง', parsed.fieldErrors);
  return parsed.values;
}

const titleOf = (def: AcademicFormDef, values: FormValues) =>
  (def.subject(values).trim() || def.title).slice(0, MAX_TITLE);

/** ค่าที่ระบบเติมให้ในฟอร์มใหม่ จากบัญชีของผู้จัดทำและปีการศึกษาปัจจุบัน */
export async function getFormPrefill(
  db: Db,
  user: CurrentUser,
  now: Date = new Date(),
): Promise<Record<PrefillKey, string>> {
  const term = await getCurrentTerm(db);
  const today = toSchoolDate(now);
  const [year = 0, month = 0] = today.split('-').map(Number);
  return {
    displayName: user.displayName,
    position: user.position ?? '',
    departmentName: user.departmentName ?? '',
    academicYear: term?.year ?? '',
    semester: term?.semester ?? '',
    today,
    thisMonth: String(month),
    thisYear: String(toBuddhistYear(year)),
  };
}

// ── ฉบับร่าง ───────────────────────────────────────────────────────────────────

export async function createDocument(
  db: Db,
  user: CurrentUser,
  formId: string,
  input: unknown,
  idempotencyKey?: string,
): Promise<{ id: string; referenceNo: string; version: number }> {
  const def = requireForm(formId);
  assertCanAuthor(user, def);
  const values = parseOrThrow(def, input);
  const term = await getCurrentTerm(db);
  if (!term) throw validation('ยังไม่ได้ตั้งค่าปีการศึกษาปัจจุบัน กรุณาติดต่อผู้ดูแลระบบ');

  const uow = db.unitOfWork({ action: 'documents.createDraft', actorId: user.id, idempotencyKey });
  const sequenceKey = `${def.id.toUpperCase()}-${term.year}`;
  const referenceNo = `${sequenceKey}-${uow.sequence('ref', sequenceKey, 4)}`;
  const created = db.repo(Documents).insert({
    reference_no: referenceNo,
    document_type_id: def.id,
    title: titleOf(def, values),
    academic_year_id: term.academicYearId,
    semester_id: term.semesterId,
    department_id: user.departmentId,
    unit_id: null,
    owner_id: user.id,
    status: 'draft',
    current_version: 1,
    official_number: null,
    official_date: null,
    urgency: 'normal',
    secrecy: 'normal',
    form_data: values,
    template_id: null,
    template_version: null,
    source_type: null,
    source_id: null,
    approval_request_id: null,
  });
  uow.add(created).data('id', created.id).data('referenceNo', referenceNo);
  uow.audit({
    action: 'documents.createDraft',
    category: 'create',
    resource: 'documents.memos',
    entityType: def.id,
    entityId: created.id,
    summary: `สร้างฉบับร่าง ${def.code} ${def.title}`,
  });
  const result = await uow.commit();
  // กรณีเรียกซ้ำด้วยคีย์เดิม ใช้ id และเลขอ้างอิงของครั้งแรก
  return {
    id: result.data.id ?? created.id,
    referenceNo: result.data.referenceNo ?? referenceNo,
    version: 1,
  };
}

async function loadOwned(db: Db, user: CurrentUser, id: string, action: 'edit' | 'submit' | 'cancel') {
  const row = await db.repo(Documents).byId(id);
  const def = row ? formOf(row) : null;
  // ไม่แยก "ไม่มี" กับ "ไม่มีสิทธิ์" เพื่อไม่ให้เดารหัสเอกสารได้
  if (!row || !def || !user.permissions.canOnRecord('documents.memos', 'view', recordContext(row))) {
    throw notFound('ไม่พบเอกสาร');
  }
  if (!user.permissions.canOnRecord('documents.memos', action, recordContext(row))) throw forbidden();
  return { row, def };
}

export async function saveDocument(
  db: Db,
  user: CurrentUser,
  id: string,
  input: unknown,
  expectedVersion: number,
): Promise<{ version: number }> {
  const { row, def } = await loadOwned(db, user, id, 'edit');
  if (!EDITABLE.includes(row.status)) {
    throw conflict('เอกสารนี้ส่งแล้ว ไม่สามารถแก้ไขได้ หากต้องการแก้ไขให้ใช้ “ขอแก้ไข” จากหน้ารายละเอียด');
  }
  const values = parseOrThrow(def, input);
  const uow = db.unitOfWork({ action: 'documents.saveDraft', actorId: user.id });
  uow.add(db.repo(Documents).update(id, { form_data: values, title: titleOf(def, values) }, expectedVersion));
  const result = await uow.commit();
  return { version: result.versions[`${Documents.key}:${id}`] ?? expectedVersion + 1 };
}

export interface DocumentSubmitOutcome {
  status: DocumentStatus;
  /** null = แบบนี้ไม่มีขั้นตอนพิจารณา */
  approvalRequestId: string | null;
  waitingAt: string | null;
  contentVersion: number;
}

/** ส่งเอกสาร: ตรวจความครบถ้วน → บันทึกสำเนาของเวอร์ชันนี้ → เปิดคำขออนุมัติ (ถ้าแบบมีช่องพิจารณา) ในคำสั่งเขียนเดียว */
export async function submitDocument(
  db: Db,
  user: CurrentUser,
  id: string,
  expectedVersion: number,
  idempotencyKey?: string,
): Promise<DocumentSubmitOutcome> {
  const { row, def } = await loadOwned(db, user, id, 'submit');
  if (!EDITABLE.includes(row.status)) throw conflict('เอกสารนี้ถูกส่งไปแล้ว');
  if (row.version !== expectedVersion) throw conflict();
  const values = parseOrThrow(def, row.form_data ?? {});
  const issues = findFormIssues(def, values);
  if (issues.length > 0) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of issues) fieldErrors[issue.field] ??= issue.message;
    throw validation(issues[0]?.message ?? 'ข้อมูลยังไม่ครบ', fieldErrors);
  }
  const submitted = normalizeForSubmit(def, values);
  const title = titleOf(def, submitted);

  const versions = db.repo(DocumentVersions);
  const earlier = await versions.filter((version) => version.document_id === id);
  // ส่งครั้งแรกใช้เวอร์ชัน 1 ส่งใหม่หลังแก้ไขเพิ่มเวอร์ชัน (สำเนาของเวอร์ชันก่อนยังอยู่ครบ)
  const contentVersion = earlier.length > 0 ? row.current_version + 1 : row.current_version;
  const adapter = adapterFor(def);

  const uow = db.unitOfWork({ action: 'documents.submit', actorId: user.id, idempotencyKey });
  for (const version of earlier) {
    if (version.status !== 'superseded') uow.add(versions.update(version.id, { status: 'superseded' }));
  }
  uow.add(
    versions.insert({
      document_id: id,
      version_no: contentVersion,
      file_id: null,
      form_data: submitted,
      change_note: null,
      status: 'submitted',
    }),
  );
  uow.add(
    db
      .repo(Documents)
      .update(id, { form_data: submitted, title, current_version: contentVersion, status: 'submitted' }, expectedVersion),
  );
  uow.audit({
    action: 'documents.submit',
    category: 'submit',
    resource: 'documents.memos',
    entityType: def.id,
    entityId: id,
    summary: `ส่ง ${def.code} ${row.reference_no} (เวอร์ชัน ${contentVersion})`,
  });

  let outcome: DocumentSubmitOutcome = {
    status: 'submitted',
    approvalRequestId: null,
    waitingAt: null,
    contentVersion,
  };
  if (adapter) {
    const subject: ApprovalSubject = {
      type: def.id,
      id,
      version: contentVersion,
      refNo: row.reference_no,
      title,
      requesterId: row.owner_id,
      departmentId: row.department_id,
      unitId: row.unit_id,
    };
    // applyStatus ของ adapter แก้แถวเอกสารเดียวกัน — UnitOfWork รวมเข้ากับคำสั่ง update ด้านบนให้เอง
    const approval = await submitForApproval(db, uow, adapter, subject);
    outcome = { ...outcome, status: approval.status, approvalRequestId: approval.requestId, waitingAt: approval.waitingAt };
  } else {
    // แบบที่ไม่มีช่องพิจารณา: แจ้งเจ้าหน้าที่สำนักงานวิชาการว่ามีเอกสารส่งมา (ข้อความไม่มีเนื้อหาของเอกสาร)
    const [roles, users] = await Promise.all([db.repo(UserRoles).all(), db.repo(Users).all()]);
    const active = new Set(users.filter((item) => item.status === 'active').map((item) => item.id));
    const staff = new Set(
      roles
        .filter((role) => role.status === 'active' && role.role_id === 'office_staff' && active.has(role.user_id))
        .map((role) => role.user_id),
    );
    staff.delete(user.id);
    await addNotifications(
      db,
      uow,
      Array.from(staff).map((userId) => ({
        userId,
        type: 'new_document' as const,
        title: `${def.code} ส่งถึงสำนักงานวิชาการ`,
        body: `${row.reference_no} · ${title}`,
        linkPath: `/documents/memos/${id}`,
        entityType: def.id,
        entityId: id,
        dedupeKey: `document:${id}:submitted:v${contentVersion}`,
      })),
    );
  }
  await uow.commit();
  return outcome;
}

/** ยกเลิกเอกสาร: ฉบับร่างและเอกสารที่ไม่มีขั้นตอนพิจารณายกเลิกได้ทันที เอกสารที่รอพิจารณายกเลิกผ่านกระบวนการอนุมัติ */
export async function cancelDocument(db: Db, user: CurrentUser, id: string, reason: string): Promise<void> {
  const { row, def } = await loadOwned(db, user, id, 'cancel');
  if (row.status === 'cancelled') return;
  const adapter = adapterFor(def);
  if (EDITABLE.includes(row.status) || (!adapter && row.status === 'submitted')) {
    if (row.status === 'submitted' && reason.trim().length < 3) throw validation('กรุณาระบุเหตุผลที่ยกเลิก');
    const uow = db.unitOfWork({ action: 'documents.cancel', actorId: user.id });
    uow.add(db.repo(Documents).update(id, { status: 'cancelled' }, row.version));
    uow.audit({
      action: 'documents.cancel',
      category: 'cancel',
      resource: 'documents.memos',
      entityType: def.id,
      entityId: id,
      summary: `ยกเลิก ${def.code} ${row.reference_no}`,
      metadata: { reason: reason.trim().slice(0, 500) },
    });
    await uow.commit();
    return;
  }
  const approval = await db.repo(ApprovalRequests).byId(row.approval_request_id);
  if (!adapter || !approval || approval.status !== 'pending') {
    throw conflict('เอกสารนี้พิจารณาเสร็จแล้ว ไม่สามารถยกเลิกจากหน้านี้ได้');
  }
  await cancelApproval(db, user, adapter, 'documents.memos', {
    requestId: approval.id,
    reason,
    expectedVersion: approval.version,
  });
}

/** ขอแก้ไขเอกสารที่ส่ง/พิจารณาเสร็จแล้ว: กลับเป็นฉบับร่างเพื่อแก้ไขและส่งใหม่เป็นเวอร์ชันถัดไป */
export async function reopenDocument(db: Db, user: CurrentUser, id: string, reason: string): Promise<void> {
  const { row, def } = await loadOwned(db, user, id, 'edit');
  const finished = row.status === 'approved' || row.status === 'rejected';
  if (!finished && !(row.status === 'submitted' && !adapterFor(def))) {
    throw conflict('ขอแก้ไขได้เฉพาะเอกสารที่ส่งแล้วหรือพิจารณาเสร็จแล้ว');
  }
  if (reason.trim().length < 3) throw validation('กรุณาระบุเหตุผลที่ขอแก้ไข');
  const uow = db.unitOfWork({ action: 'documents.reopen', actorId: user.id });
  uow.add(db.repo(Documents).update(id, { status: 'draft' }, row.version));
  uow.audit({
    action: 'documents.reopen',
    category: 'update',
    resource: 'documents.memos',
    entityType: def.id,
    entityId: id,
    summary: `ขอแก้ไข ${def.code} ${row.reference_no} หลังส่ง (เวอร์ชัน ${row.current_version})`,
    metadata: { reason: reason.trim().slice(0, 500) },
  });
  await uow.commit();
}

// ── การพิจารณา ─────────────────────────────────────────────────────────────────

export function isAcademicFormSubject(subjectType: string): boolean {
  return ACADEMIC_FORM_ADAPTERS.some((adapter) => adapter.type === subjectType);
}

export async function decideDocument(
  db: Db,
  user: CurrentUser,
  subjectType: string,
  input: DecisionInput,
): Promise<DecisionResult> {
  const adapter = ACADEMIC_FORM_ADAPTERS.find((item) => item.type === subjectType);
  if (!adapter) throw notFound('ไม่พบคำขออนุมัติ');
  return decide(db, user, adapter, input);
}

// ── การอ่าน ────────────────────────────────────────────────────────────────────

export interface DocumentListItem {
  id: string;
  version: number;
  referenceNo: string;
  formId: FormId;
  formCode: string;
  formTitle: string;
  title: string;
  status: DocumentStatus;
  ownerId: string;
  ownerName: string;
  isMine: boolean;
  updatedAt: string;
  approvalRequestId: string | null;
}

function toListItem(row: DocumentRow, def: AcademicFormDef, ownerName: string, userId: string): DocumentListItem {
  return {
    id: row.id,
    version: row.version,
    referenceNo: row.reference_no,
    formId: def.id,
    formCode: def.code,
    formTitle: def.title,
    title: row.title,
    status: row.status,
    ownerId: row.owner_id,
    ownerName,
    isMine: row.owner_id === userId,
    updatedAt: row.updated_at ?? row.created_at,
    approvalRequestId: row.approval_request_id,
  };
}

/** เอกสารตามแบบ วก. ที่ผู้ใช้มีสิทธิ์เห็นตาม Permission Matrix (กรองที่ Server) */
export async function listDocuments(db: Db, user: CurrentUser): Promise<DocumentListItem[]> {
  const [rows, users] = await Promise.all([db.repo(Documents).all(), db.repo(Users).all()]);
  const nameById = new Map(users.map((item) => [item.id, item.display_name]));
  const items: DocumentListItem[] = [];
  for (const row of user.permissions.filter('documents.memos', 'view', rows, recordContext)) {
    const def = formOf(row);
    if (!def || row.archived_at) continue;
    items.push(toListItem(row, def, nameById.get(row.owner_id) ?? 'ไม่ทราบชื่อ', user.id));
  }
  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export interface DocumentDetail {
  item: DocumentListItem;
  values: FormValues;
  /** เวอร์ชันของสำเนาที่ `values` มาจาก — null = ฉบับปัจจุบันของเอกสาร (อาจเป็นร่างที่กำลังแก้ไข) */
  snapshotVersion: number | null;
  contentVersion: number;
  departmentId: string | null;
  departmentName: string | null;
  /** วันเวลาที่ส่งเวอร์ชันปัจจุบัน (null = ยังไม่เคยส่ง) */
  submittedAt: string | null;
  /** กระบวนการพิจารณาของการส่งครั้งล่าสุด (null = ยังไม่ส่ง หรือแบบนี้ไม่มีขั้นตอนพิจารณา) */
  approval: ApprovalDetail | null;
  /** ความเห็นของผู้ส่งกลับ เมื่อเอกสารถูกส่งกลับแก้ไข */
  returnedComment: string | null;
  canEdit: boolean;
  canSubmit: boolean;
  canCancel: boolean;
  canReopen: boolean;
  canExport: boolean;
}

/**
 * รายละเอียดเอกสาร — เห็นได้เมื่อมีสิทธิ์ตาม Permission Matrix (เจ้าของ หัวหน้ากลุ่มสาระ สำนักงาน ผู้บริหาร)
 * หรือเป็นผู้ที่เห็นคำขออนุมัติของเอกสารนี้ได้ (ผู้พิจารณาในขั้นตอน รวมผู้พิจารณาแทน)
 *
 * `options.version` = ขอเนื้อหาจากสำเนาของเวอร์ชันที่ส่งแล้ว (ไม่ถูกแก้ไขหลังส่ง) — หน้าพิจารณาใช้แสดงเอกสาร
 * ตามที่เสนอในคำขอนั้น แม้ผู้จัดทำจะแก้ไขฉบับร่างหรือส่งเวอร์ชันใหม่ไปแล้ว ถ้าไม่มีสำเนาของเวอร์ชันนั้นจะได้ฉบับปัจจุบัน
 */
export async function getDocument(
  db: Db,
  user: CurrentUser,
  id: string,
  options: { version?: number | null } = {},
): Promise<DocumentDetail> {
  const row = await db.repo(Documents).byId(id);
  const def = row ? formOf(row) : null;
  if (!row || !def) throw notFound('ไม่พบเอกสาร');
  const context = recordContext(row);
  const adapter = adapterFor(def);
  const approval =
    adapter && row.approval_request_id
      ? await getApprovalDetail(db, user, ACADEMIC_FORM_ADAPTERS, row.approval_request_id, 'documents.memos').catch(
          () => null,
        )
      : null;
  if (!user.permissions.canOnRecord('documents.memos', 'view', context) && !approval) {
    throw notFound('ไม่พบเอกสาร');
  }
  const [owner, department, versions] = await Promise.all([
    db.repo(Users).byId(row.owner_id),
    row.department_id ? db.repo(Departments).byId(row.department_id) : null,
    db.repo(DocumentVersions).filter((version) => version.document_id === id),
  ]);
  const editable = EDITABLE.includes(row.status);
  const can = (action: 'edit' | 'submit' | 'cancel' | 'export') =>
    user.permissions.canOnRecord('documents.memos', action, context);
  const finished = row.status === 'approved' || row.status === 'rejected' || (!adapter && row.status === 'submitted');
  const latest = versions.find((version) => version.version_no === row.current_version);
  const snapshot = options.version ? versions.find((version) => version.version_no === options.version) : undefined;
  const parsed = parseFormValues(def, (snapshot ? snapshot.form_data : row.form_data) ?? {});
  return {
    item: toListItem(row, def, owner?.display_name ?? 'ไม่ทราบชื่อ', user.id),
    // ข้อมูลที่บันทึกผ่านระบบผ่านการตรวจแล้วเสมอ — ถ้านิยามของแบบถูกเปลี่ยนภายหลังจนค่าบางช่องไม่ตรง ให้เริ่มจากค่าว่าง
    values: parsed.ok ? parsed.values : (parseFormValues(def, {}) as { ok: true; values: FormValues }).values,
    snapshotVersion: snapshot ? snapshot.version_no : null,
    contentVersion: row.current_version,
    departmentId: row.department_id,
    departmentName: department?.name_th ?? null,
    submittedAt: latest?.created_at ?? null,
    approval,
    returnedComment:
      row.status === 'returned'
        ? (approval?.timeline.filter((entry) => entry.action === 'return').at(-1)?.comment ?? null)
        : null,
    canEdit: editable && can('edit'),
    canSubmit: editable && can('submit'),
    canCancel:
      (editable || (!adapter && row.status === 'submitted') || (PENDING.includes(row.status) && approval !== null)) &&
      can('cancel'),
    canReopen: finished && can('edit'),
    canExport: can('export') || approval !== null,
  };
}
