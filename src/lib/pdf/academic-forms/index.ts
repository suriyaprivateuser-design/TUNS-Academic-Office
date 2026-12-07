/**
 * สร้างเอกสาร PDF ตามแบบฟอร์มวิชาการ (วก.) จากข้อมูลที่กรอกในระบบ
 *
 *   - แต่ละแบบมีตัวจัดหน้าของตัวเอง (wk01.ts … wk13.ts) ซึ่งวางข้อความ เส้นประ ช่องทำเครื่องหมาย เส้นตาราง และตรา
 *     ตามพิกัดของไฟล์ต้นฉบับของโรงเรียน แล้วพิมพ์ค่าที่กรอกลงบนเส้นประของช่องนั้น (ดู form-sheet.ts)
 *   - ข้อความที่ยาวเกินช่องบรรทัดเดียวของแบบ พิมพ์เต็มใน “ใบต่อ” ท้ายแบบ
 *   - แบบที่มีขั้นตอนพิจารณาและส่งเสนอแล้ว มีหน้า “ข้อมูลประกอบ” ต่อท้าย แสดงบันทึกการพิจารณาในระบบ
 *     (หน้าของระบบ ไม่ใช่ส่วนของแบบต้นฉบับ)
 *   - วก.3 สร้างจากคำร้องขอเวลาเรียน (lib/pdf/class-leave-letter) ไม่ผ่านไฟล์นี้
 */
import 'server-only';
import type { AcademicFormDef, FormId } from '@/config/academic-forms';
import { MUTED, PdfBuilder } from '../builder';
import { approvalRecord, continuationSheet } from '../form-parts';
import { FormSheet } from '../form-sheet';
import { createContext, type FormPdfData, type FormRenderer } from './shared';
import { wk01 } from './wk01';
import { wk02 } from './wk02';
import { wk04 } from './wk04';
import { wk05 } from './wk05';
import { wk06 } from './wk06';
import { wk07 } from './wk07';
import { wk08 } from './wk08';
import { wk09 } from './wk09';
import { wk10 } from './wk10';
import { wk11 } from './wk11';
import { wk12 } from './wk12';
import { wk13 } from './wk13';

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

/** วาดหน้าของแบบตามต้นฉบับลงบน sheet (ไม่รวมใบต่อและหน้าข้อมูลประกอบของระบบ) */
export function drawAcademicForm(sheet: FormSheet, def: AcademicFormDef, data: FormPdfData): void {
  const renderer = RENDERERS[def.id];
  if (!renderer) throw new Error(`ไม่มีตัวจัดหน้าของแบบ ${def.code}`);
  renderer(sheet, createContext(def, data));
}

export async function renderAcademicForm(
  def: AcademicFormDef,
  data: FormPdfData,
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  if (!hasFormRenderer(def.id)) throw new Error(`ไม่มีตัวจัดหน้าของแบบ ${def.code}`);
  const title = def.subject(data.values).trim() || def.title;
  const pdf = new PdfBuilder({
    title: `${def.code} ${def.title} ${data.referenceNo}`,
    subject: title,
    author: data.ownerName,
    creationDate: options.creationDate,
  });

  // ── แบบของโรงเรียน ───────────────────────────────────────────────────────────
  const sheet = new FormSheet(pdf);
  drawAcademicForm(sheet, def, data);
  continuationSheet(pdf, def.code, sheet.overflow);

  // ── ข้อมูลประกอบจากระบบ ──────────────────────────────────────────────────────
  if (def.approval.length > 0 && data.approvals !== null) {
    pdf.newPage({ landscape: false });
    pdf.tag(`ข้อมูลประกอบ ${def.code}`);
    pdf.text('ข้อมูลประกอบการพิจารณาจากระบบ', { size: 18, bold: true, align: 'center' });
    pdf.text(`${def.code} ${def.title}`, { size: 14, color: MUTED, align: 'center', after: 8 });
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
