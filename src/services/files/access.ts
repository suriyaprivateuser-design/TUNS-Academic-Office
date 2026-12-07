/**
 * File Access Control — ตัดสินว่าผู้ใช้เปิดไฟล์ได้หรือไม่ (ข้อ 30)
 *
 * เรียกก่อน Preview / Download / Export ทุกครั้ง ผู้ใช้เข้าถึงไฟล์ผ่าน backend นี้เท่านั้น
 * ไฟล์ใน Google Drive ไม่ถูกเปิดเป็นสาธารณะ และรหัสไฟล์ที่เดาได้ไม่ช่วยให้เข้าถึงได้
 */
import 'server-only';
import { isModuleCode } from '@/config/reference';
import type { Db } from '@/repositories/db';
import { canViewRequestFiles } from '../class-leave';
import type { CurrentUser } from '../identity';
import { MODULE_RESOURCE, type FileRow } from './routing';

/**
 * ผู้ใช้สังกัดกลุ่มสาระ/กลุ่มงานเจ้าของไฟล์หรือไม่ — ดูจากสังกัดของบุคลากรและขอบเขตของบทบาทที่ได้รับ
 * (เช่น หัวหน้ากลุ่มสาระที่ไม่ได้สอนในกลุ่มนั้นเอง)
 */
function belongsToOwningGroup(user: CurrentUser, file: FileRow): boolean {
  if (file.department_id) {
    if (user.departmentId === file.department_id) return true;
    if (user.roles.some((role) => role.departmentId === file.department_id)) return true;
  }
  return !!file.unit_id && user.roles.some((role) => role.unitId === file.unit_id);
}

/**
 * ระดับการเข้าถึงของไฟล์เป็นตัวตัดสิน ไม่ใช่ขอบเขตของสิทธิ์ “ดู” เพียงอย่างเดียว:
 * บุคลากรทุกคนดูคลังเอกสารได้ทั้งคลัง แต่เอกสารระดับ “เฉพาะกลุ่มสาระ” และ “จำกัด” ต้องไม่เปิดให้ทุกคน
 *
 *   staff       ผู้ที่ดู Module นั้นได้
 *   department  บุคลากรของกลุ่มสาระ/กลุ่มงานเจ้าของไฟล์ และผู้จัดการของ Module
 *   record      ผู้ที่เห็น record ต้นทาง (หรือผู้ที่ดู record ของ Module นั้นได้ทั้งหมด)
 *   restricted  ผู้จัดการของ Module
 * ผู้อัปโหลดเปิดไฟล์ของตนเองได้เสมอ
 *
 * ไฟล์ที่จัดเก็บถาวรแล้ว (เอกสารถูกถอนออกจากการใช้งาน) เปิดได้เฉพาะผู้อัปโหลดและผู้จัดการของ Module
 * ไม่ว่าระดับการเข้าถึงเดิมจะเป็นอะไร — ลิงก์ตรงที่เคยส่งต่อกันไว้จึงใช้ไม่ได้อีก
 */
export async function canReadFile(db: Db, user: CurrentUser, file: FileRow): Promise<boolean> {
  // ไฟล์ที่ยังอัปโหลดไม่เสร็จหรือถูกยกเลิก ไม่เปิดให้ใครดาวน์โหลด
  if (file.upload_status !== 'verified' || file.status === 'void') return false;
  if (!isModuleCode(file.module_code)) return false;
  const resource = MODULE_RESOURCE[file.module_code];
  const permissions = user.permissions;

  if (file.uploaded_by === user.id) return true;
  if (file.status === 'archived' || file.archived_at) return permissions.can(resource, 'manage');

  switch (file.access_level) {
    case 'staff':
      return permissions.can(resource, 'view');
    case 'department':
      if (permissions.can(resource, 'manage')) return true;
      return permissions.can(resource, 'view') && belongsToOwningGroup(user, file);
    case 'record':
      if (permissions.canAll(resource, 'view')) return true;
      // สิทธิ์ตาม record ต้นทาง: ผู้ที่เห็น record ได้จึงเห็นไฟล์แนบของ record นั้น
      if (file.module_code === 'CL' && file.record_id) {
        return canViewRequestFiles(db, user, file.record_id);
      }
      return false;
    case 'restricted':
      return permissions.can(resource, 'manage');
  }
}

/** ชนิดไฟล์ที่แสดงในเบราว์เซอร์ได้โดยไม่เสี่ยงต่อการรันสคริปต์ */
export function isInlinePreviewable(mimeType: string): boolean {
  return mimeType === 'application/pdf' || mimeType === 'image/png' || mimeType === 'image/jpeg';
}
