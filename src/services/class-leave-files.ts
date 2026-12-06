/**
 * เอกสารประกอบของหนังสือขอเวลาเรียน (ข้อ 13 Step 4)
 *
 * ทุกไฟล์ผ่าน Automated File Routing Engine: ระบบกำหนดโฟลเดอร์ปลายทางและชื่อไฟล์เอง
 * ผู้ใช้ไม่ต้องเลือกโฟลเดอร์ และไฟล์เข้าถึงได้เฉพาะผู้ที่เห็นคำร้องแบบเต็ม (access_level = record)
 */
import 'server-only';
import { z } from 'zod';
import type { DriveAdapter } from '@/lib/drive/types';
import { forbidden, notFound, validation } from '@/lib/errors';
import type { Db } from '@/repositories/db';
import { AcademicYears, Semesters, Users } from '@/schemas/database/master';
import { FileRegistry } from '@/schemas/database/system';
import { ATTACHMENT_EXTENSIONS, MAX_ATTACHMENTS_PER_REQUEST } from '@/schemas/forms/class-leave';
import { canViewRequestFiles, getEditableRequest, type ClassLeaveRow } from './class-leave';
import { isInlinePreviewable } from './files/access';
import { FileRoutingService, type BeginUploadResult, type FileRow } from './files/routing';
import type { CurrentUser } from './identity';

export { ATTACHMENT_EXTENSIONS, MAX_ATTACHMENTS_PER_REQUEST };

export const attachmentUploadSchema = z.object({
  filename: z.string().trim().min(1, 'ไม่พบชื่อไฟล์').max(255, 'ชื่อไฟล์ยาวเกินไป'),
  size: z.number().int().positive('ไฟล์ว่างเปล่า'),
  title: z.string().trim().max(200, 'ยาวเกิน 200 ตัวอักษร').optional(),
});

export interface AttachmentView {
  id: string;
  title: string | null;
  filename: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedByName: string;
  /** แสดงในเบราว์เซอร์ได้อย่างปลอดภัย (PDF/รูปภาพ) */
  previewable: boolean;
}

const isAttachment = (file: FileRow, requestId: string) =>
  file.module_code === 'CL' &&
  file.document_type === 'attachment' &&
  file.record_id === requestId &&
  file.status === 'active' &&
  file.upload_status === 'verified';

function toView(file: FileRow, uploaderName: string): AttachmentView {
  return {
    id: file.id,
    title: file.title,
    filename: file.original_filename,
    mimeType: file.mime_type,
    size: file.file_size,
    uploadedAt: file.uploaded_at,
    uploadedByName: uploaderName,
    previewable: isInlinePreviewable(file.mime_type),
  };
}

/** เอกสารประกอบของคำร้อง — ผู้รับแจ้งที่เห็นเฉพาะส่วนของตนจะได้รายการว่าง */
export async function listAttachments(db: Db, user: CurrentUser, requestId: string): Promise<AttachmentView[]> {
  if (!(await canViewRequestFiles(db, user, requestId))) return [];
  const [files, users] = await Promise.all([
    db.repo(FileRegistry).filter((file) => isAttachment(file, requestId)),
    db.repo(Users).all(),
  ]);
  const nameById = new Map(users.map((row) => [row.id, row.display_name]));
  return files
    .sort((a, b) => a.uploaded_at.localeCompare(b.uploaded_at))
    .map((file) => toView(file, nameById.get(file.uploaded_by) ?? 'ไม่ทราบชื่อ'));
}

/** ปีการศึกษาและภาคเรียน “ของคำร้อง” (ไม่ใช่ของวันนี้) — ไฟล์ต้องเข้าโฟลเดอร์ของภาคเรียนที่คำร้องสังกัด */
async function termOf(db: Db, row: ClassLeaveRow): Promise<{ year: string; semester: string }> {
  const [year, semester] = await Promise.all([
    db.repo(AcademicYears).byId(row.academic_year_id),
    db.repo(Semesters).byId(row.semester_id),
  ]);
  if (!year || !semester) {
    throw validation('ไม่พบปีการศึกษาหรือภาคเรียนของคำร้อง จึงกำหนดโฟลเดอร์จัดเก็บไม่ได้');
  }
  return { year: String(year.year_be), semester: String(semester.term) };
}

export async function beginAttachmentUpload(
  db: Db,
  drive: DriveAdapter,
  user: CurrentUser,
  requestId: string,
  input: unknown,
  origin: string,
): Promise<BeginUploadResult> {
  const parsed = attachmentUploadSchema.safeParse(input);
  if (!parsed.success) throw validation(parsed.error.issues[0]?.message ?? 'ข้อมูลไฟล์ไม่ถูกต้อง');
  const row = await getEditableRequest(db, user, requestId);
  const existing = await db.repo(FileRegistry).count((file) => isAttachment(file, requestId));
  if (existing >= MAX_ATTACHMENTS_PER_REQUEST) {
    throw validation(`แนบเอกสารได้ไม่เกิน ${MAX_ATTACHMENTS_PER_REQUEST} ไฟล์ต่อคำร้อง`);
  }
  const term = await termOf(db, row);
  // CL-2569-0001 → เลขในชื่อไฟล์ 0001-A01, 0001-A02 … (เลขลำดับจองจาก Write Gateway จึงไม่ซ้ำ)
  const serial = row.reference_no.split('-').pop() ?? row.reference_no;
  return new FileRoutingService(db, drive).begin(
    user.id,
    {
      route: {
        moduleCode: 'CL',
        documentType: 'attachment',
        academicYear: term.year,
        semester: term.semester,
        recordRef: row.reference_no,
      },
      filename: parsed.data.filename,
      size: parsed.data.size,
      title: parsed.data.title ?? null,
      recordId: row.id,
      departmentId: row.department_id,
      unitId: row.unit_id,
      accessLevel: 'record',
      referenceId: `${serial}-A{{seq:att:2}}`,
      sequence: { name: 'att', key: `${row.reference_no}-ATT` },
      policy: { allowedExtensions: [...ATTACHMENT_EXTENSIONS] },
    },
    origin,
  );
}

/** ยืนยันว่าไฟล์อยู่ในพื้นที่จัดเก็บจริงและถูกต้อง — ก่อนฟังก์ชันนี้คืนค่า ห้ามแจ้งว่าอัปโหลดสำเร็จ */
export async function completeAttachmentUpload(
  db: Db,
  drive: DriveAdapter,
  user: CurrentUser,
  fileId: string,
): Promise<AttachmentView> {
  const { file } = await new FileRoutingService(db, drive).complete(user.id, fileId);
  return toView(file, user.displayName);
}

export async function cancelAttachmentUpload(
  db: Db,
  drive: DriveAdapter,
  user: CurrentUser,
  fileId: string,
): Promise<void> {
  await new FileRoutingService(db, drive).cancel(user.id, fileId);
}

/** นำเอกสารประกอบออกจากคำร้องที่ยังแก้ไขได้ (ไฟล์ใน Drive ไม่ถูกลบ) */
export async function removeAttachment(
  db: Db,
  drive: DriveAdapter,
  user: CurrentUser,
  fileId: string,
): Promise<void> {
  const file = await db.repo(FileRegistry).byId(fileId);
  if (!file || file.module_code !== 'CL' || file.document_type !== 'attachment' || !file.record_id) {
    throw notFound('ไม่พบไฟล์');
  }
  // ตรวจสิทธิ์กับคำร้องต้นทาง: ต้องแก้ไขคำร้องได้ และคำร้องยังไม่ถูกส่ง
  await getEditableRequest(db, user, file.record_id);
  if (file.status !== 'active') return;
  if (file.upload_status !== 'verified' && file.uploaded_by !== user.id) throw forbidden();
  await new FileRoutingService(db, drive).detach(user.id, fileId);
}
