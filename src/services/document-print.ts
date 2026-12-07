/**
 * ค่าที่เอกสารพิมพ์ (PDF) ทุกชนิดใช้ร่วมกัน: ลายน้ำตามสถานะ และรูปแบบของบันทึกการพิจารณา
 */
import 'server-only';
import type { DocumentStatus } from '@/config/reference';
import type { PdfApprovalEntry } from '@/lib/pdf/form-parts';
import type { TimelineEntry } from './approvals';

/**
 * ลายน้ำบนเอกสารที่ยังใช้เป็นฉบับจริงไม่ได้ (null = ไม่มีลายน้ำ)
 *
 * เอกสารที่ส่งเสนอแล้วและรอพิจารณา ไม่มีลายน้ำ: เป็นฉบับที่พิมพ์ไปให้ผู้พิจารณาลงนามจริงบนแบบของโรงเรียน
 * หน้าแบบจึงต้องเหมือนแบบต้นฉบับ — สถานะในระบบอยู่ที่บรรทัดอ้างอิงขอบล่างของหน้า (นอกพื้นที่ของแบบ)
 */
export const STATUS_WATERMARK: Record<DocumentStatus, string | null> = {
  draft: 'ฉบับร่าง',
  returned: 'ส่งกลับแก้ไข',
  submitted: null,
  pending_review: null,
  in_consideration: null,
  approved: null,
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิก',
  archived: null,
};

const ACTION_LABEL: Record<TimelineEntry['action'], string> = {
  submit: 'ส่งเสนอ',
  approve: 'อนุมัติ/ผ่าน',
  reject: 'ไม่อนุมัติ',
  return: 'ส่งกลับแก้ไข',
  cancel: 'ยกเลิก',
  skip: 'ข้ามขั้นตอน',
  comment: 'ให้ความเห็น',
};

/** สถานะที่เนื้อหายังแก้ไขได้ — ผลการพิจารณาของรอบก่อนไม่ใช่ของเนื้อหาที่กำลังแก้ จึงไม่พิมพ์ลงช่องลงนาม */
export const isEditableStatus = (status: DocumentStatus) => status === 'draft' || status === 'returned';

export function toPrintTimeline(timeline: readonly TimelineEntry[]): PdfApprovalEntry[] {
  return timeline.map((entry) => ({
    stepName: entry.stepName ?? '–',
    actorName: entry.actorName
      ? entry.onBehalfOfName
        ? `${entry.actorName} (แทน ${entry.onBehalfOfName})`
        : entry.actorName
      : 'ระบบ',
    actionLabel: ACTION_LABEL[entry.action],
    at: entry.at,
    comment: entry.comment,
  }));
}
