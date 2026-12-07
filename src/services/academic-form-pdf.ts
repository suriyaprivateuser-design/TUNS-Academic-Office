/**
 * รวบรวมข้อมูลของเอกสารตามแบบ วก. สำหรับสร้างเอกสาร (PDF)
 *
 * สิทธิ์: ผู้ที่เห็นเอกสารได้ (เจ้าของ ผู้พิจารณา ผู้มีสิทธิ์ตาม Permission Matrix) และมีสิทธิ์ส่งออก
 * เนื้อหา: ค่าปัจจุบันของเอกสาร — ฉบับที่ส่งแล้วตรงกับสำเนาของเวอร์ชันที่ส่ง
 * ลายน้ำ: เฉพาะฉบับที่ยังใช้เป็นฉบับจริงไม่ได้ (ฉบับร่าง ส่งกลับแก้ไข ไม่อนุมัติ ยกเลิก) — ดู document-print.ts
 */
import 'server-only';
import { getAcademicForm, type AcademicFormDef } from '@/config/academic-forms';
import { DOCUMENT_STATUS_META } from '@/config/reference';
import { forbidden, notFound } from '@/lib/errors';
import type { FormPdfData } from '@/lib/pdf/academic-forms';
import type { Db } from '@/repositories/db';
import { getDocument } from './academic-forms';
import { STATUS_WATERMARK, isEditableStatus, toPrintTimeline } from './document-print';
import { getFormSigners } from './form-signers';
import type { CurrentUser } from './identity';
import { getSchoolIdentity } from './settings';

export interface DocumentPdf {
  def: AcademicFormDef;
  data: FormPdfData;
  /** true = ตัวอย่างของฉบับที่ผู้จัดทำกำลังแก้ไข (ยังไม่ใช่เอกสารที่ส่งแล้ว) */
  isDraftPreview: boolean;
}

export async function getDocumentPdfData(db: Db, user: CurrentUser, id: string): Promise<DocumentPdf> {
  // getDocument โยน NOT_FOUND เมื่อไม่มีสิทธิ์เห็นเอกสาร
  const detail = await getDocument(db, user, id);
  if (!detail.canExport) throw forbidden('ไม่มีสิทธิ์ส่งออกเอกสารนี้');
  const def = getAcademicForm(detail.item.formId);
  if (!def) throw notFound('ไม่พบเอกสาร');

  const status = detail.item.status;
  const editable = isEditableStatus(status);
  const [school, signers] = await Promise.all([
    getSchoolIdentity(db),
    getFormSigners(db, {
      departmentId: detail.departmentId,
      // ฉบับที่กำลังแก้ไข: ผลการพิจารณาของรอบก่อนไม่ใช่ของเนื้อหานี้ จึงพิมพ์เฉพาะชื่อใต้เส้นลงชื่อ
      approvalRequestId: editable ? null : detail.item.approvalRequestId,
    }),
  ]);
  return {
    def,
    isDraftPreview: editable,
    data: {
      schoolName: school.schoolName,
      schoolAddress: school.address,
      referenceNo: detail.item.referenceNo,
      contentVersion: detail.contentVersion,
      statusLabel: DOCUMENT_STATUS_META[status].label,
      watermark: STATUS_WATERMARK[status],
      values: detail.values,
      ownerName: detail.item.ownerName,
      signers,
      approvals: !editable && detail.approval ? toPrintTimeline(detail.approval.timeline) : null,
    },
  };
}
