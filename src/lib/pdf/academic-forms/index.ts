/**
 * สร้างเอกสาร PDF ตามแบบฟอร์มวิชาการ (วก.) จากข้อมูลที่กรอกในระบบ
 *
 *   - รูปแบบของแต่ละแบบอยู่ในไฟล์ของกลุ่ม (permission/report/record) ถ้อยคำตาม docs/ACADEMIC_FORMS.md
 *   - แบบที่มีขั้นตอนพิจารณาและส่งเสนอแล้ว มีหน้า “ข้อมูลประกอบ” ต่อท้าย แสดงบันทึกการพิจารณาในระบบ
 *   - วก.3 สร้างจากคำร้องขอเวลาเรียน (lib/pdf/class-leave-letter) ไม่ผ่านไฟล์นี้
 */
import 'server-only';
import type { AcademicFormDef, FormId } from '@/config/academic-forms';
import { PdfBuilder } from '../builder';
import { MUTED, approvalRecord } from '../form-parts';
import { wk01, wk02, wk04, wk05, wk07 } from './permission-forms';
import { wk08, wk09, wk11 } from './record-forms';
import { wk06, wk10, wk12, wk13 } from './report-forms';
import { createContext, type FormPdfData, type FormRenderer } from './shared';

export type { FormPdfData } from './shared';

const RENDERERS: Partial<Record<FormId, FormRenderer>> = {
  wk01,
  wk02,
  wk04,
  wk05,
  wk06,
  wk07,
  wk08,
  wk09,
  wk10,
  wk11,
  wk12,
  wk13,
};

export function hasFormRenderer(formId: string): boolean {
  return formId in RENDERERS;
}

export async function renderAcademicForm(
  def: AcademicFormDef,
  data: FormPdfData,
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  const renderer = RENDERERS[def.id];
  if (!renderer) throw new Error(`ไม่มีตัวจัดหน้าของแบบ ${def.code}`);
  const title = def.subject(data.values).trim() || def.title;
  const pdf = new PdfBuilder(
    {
      title: `${def.code} ${def.title} ${data.referenceNo}`,
      subject: title,
      author: data.ownerName,
      creationDate: options.creationDate,
    },
    { landscape: renderer.landscape === true },
  );
  renderer.render(pdf, createContext(def, data));

  if (def.approval.length > 0 && data.approvals !== null) {
    pdf.newPage();
    pdf.tag(`ข้อมูลประกอบ ${def.code}`);
    pdf.text('ข้อมูลประกอบการพิจารณาจากระบบ', { size: 14, bold: true, align: 'center' });
    pdf.text(`${def.code} ${def.title}`, { size: 10.5, color: MUTED, align: 'center', after: 8 });
    pdf.field(
      'เลขอ้างอิง',
      `${data.referenceNo}${data.contentVersion > 1 ? ` (แก้ไขครั้งที่ ${data.contentVersion - 1})` : ''}`,
    );
    pdf.field('เรื่อง', title);
    pdf.field('ผู้จัดทำ', data.ownerName);
    pdf.field('สถานะ', data.statusLabel);
    pdf.space(10);
    approvalRecord(pdf, data.approvals);
  }

  return pdf.finish({
    footer: `TUNS Academic Office · ${data.referenceNo} · สถานะ: ${data.statusLabel}`,
    watermark: data.watermark,
  });
}
