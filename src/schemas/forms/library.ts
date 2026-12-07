/**
 * ข้อมูลนำเข้าของการอัปโหลดเอกสารเข้าคลังเอกสารกลาง (ข้อ 17 / 07.1)
 * ใช้ร่วมกันทั้งหน้าจอ (ตรวจเบื้องต้นเพื่อบอกผู้ใช้ทันที) และ Server (ตรวจจริงทุกข้อ)
 */
import { z } from 'zod';

/** ชนิดไฟล์ที่รับเข้าคลัง — Server ตรวจซ้ำจากเนื้อไฟล์จริง (SVG ต้องผ่านการตรวจที่ Server จึงไม่รับผ่านช่องทางนี้) */
export const LIBRARY_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'pptx', 'jpg', 'jpeg', 'png'] as const;

export const LIBRARY_ACCESS_LEVELS = [
  { id: 'staff', label: 'บุคลากรทุกคน', description: 'ทุกคนที่เข้าสู่ระบบได้ เปิดดูและดาวน์โหลดได้' },
  {
    id: 'department',
    label: 'เฉพาะกลุ่มสาระ',
    description: 'บุคลากรของกลุ่มสาระที่เลือก ผู้นำเข้า และผู้ดูแลคลังเอกสาร',
  },
  { id: 'restricted', label: 'จำกัด', description: 'เฉพาะผู้นำเข้าและผู้ดูแลคลังเอกสาร' },
] as const;

export type LibraryAccessLevel = (typeof LIBRARY_ACCESS_LEVELS)[number]['id'];

export const LIBRARY_TITLE_MAX = 200;
export const LIBRARY_DESCRIPTION_MAX = 500;

export const libraryUploadSchema = z.object({
  filename: z.string().min(1).max(255),
  size: z.number().int().positive(),
  title: z
    .string()
    .trim()
    .min(2, 'กรุณาระบุชื่อเอกสาร')
    .max(LIBRARY_TITLE_MAX, `ยาวเกิน ${LIBRARY_TITLE_MAX} ตัวอักษร`),
  description: z.string().trim().max(LIBRARY_DESCRIPTION_MAX, `ยาวเกิน ${LIBRARY_DESCRIPTION_MAX} ตัวอักษร`),
  categoryId: z.string().min(1, 'กรุณาเลือกหมวดหมู่').max(64),
  accessLevel: z.enum(['staff', 'department', 'restricted']),
  /** กลุ่มสาระเจ้าของเอกสาร (จำเป็นเมื่อระดับการเข้าถึงเป็น “เฉพาะกลุ่มสาระ”) */
  departmentId: z.string().max(64).nullable(),
  /** ระบุเมื่ออัปโหลด “เวอร์ชันใหม่” ของเอกสารเดิม */
  libraryId: z.string().max(64).nullable(),
});

export type LibraryUploadInput = z.infer<typeof libraryUploadSchema>;
