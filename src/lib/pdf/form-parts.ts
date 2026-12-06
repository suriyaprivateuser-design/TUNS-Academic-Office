/**
 * ส่วนประกอบที่แบบฟอร์ม วก. ใช้ร่วมกัน: ช่องวันที่ บันทึกผลการพิจารณา และตารางบันทึกการพิจารณาในระบบ
 *
 * ข้อ 40: ไม่มีลายมือชื่อในเอกสาร — ผลการพิจารณาพิมพ์เป็น “บันทึกในระบบ” พร้อมวันเวลาเสมอ
 */
import 'server-only';
import { formatThaiDateTime, thaiDateParts } from '@/lib/utils/thai-date';
import type { Inline, PdfBuilder } from './builder';

/** ชื่อใต้เส้นลงชื่อและผลการพิจารณาของหนึ่งช่องลงนาม (ที่มา: services/form-signers) */
export interface PdfSigner {
  /** null = เว้นเส้นประให้กรอกเอง */
  name: string | null;
  decision: 'approved' | 'rejected' | 'returned' | null;
  decidedAt: string | null;
  /** ผู้บันทึกผลในระบบเมื่อเป็นการพิจารณาแทน */
  actingName: string | null;
  comment: string | null;
}

export interface PdfApprovalEntry {
  stepName: string;
  actorName: string;
  actionLabel: string;
  at: string;
  comment: string | null;
}

export const MUTED = '#5C4A3D';

/** ช่องว่างไม่ตัดคำ: วันที่ เวลา และรหัส ต้องไม่ถูกตัดกลาง */
export const nowrap = (text: string) => text.replace(/ /g, ' ');

/** เวลาตามแบบราชการ: 08:30 → 08.30 */
export const thaiClock = (time: string | null | undefined) => (time ? time.replace(':', '.') : '');

/** ช่องวันที่ของแบบ: “วันที่ … เดือน … พ.ศ. …” หรือ “วัน…ที่ … เดือน … พ.ศ. …” (weekday) */
export function dateFields(date: string | null | undefined, options: { weekday?: boolean } = {}): Inline[] {
  const parts = thaiDateParts(date);
  const rest: Inline[] = [
    { value: parts?.day, min: 24 },
    'เดือน',
    { value: parts?.month, min: 62 },
    'พ.ศ.',
    { value: parts?.year, min: 34 },
  ];
  return options.weekday ? ['วัน', { value: parts?.weekday, min: 46 }, 'ที่', ...rest] : ['วันที่', ...rest];
}

/** บันทึกผลการพิจารณาใต้ช่องลงชื่อ — บอกชัดว่าเป็นข้อมูลจากระบบ ไม่ใช่การลงนาม */
export function decisionNote(pdf: PdfBuilder, signer: PdfSigner): void {
  if (!signer.decidedAt) return;
  const result =
    signer.decision === 'approved' ? 'ผ่านการพิจารณา' : signer.decision === 'rejected' ? 'ไม่อนุญาต' : 'ส่งกลับแก้ไข';
  pdf.space(3);
  pdf.text(
    `บันทึกในระบบ: ${result} ${nowrap(formatThaiDateTime(signer.decidedAt))}` +
      (signer.actingName ? ` โดย ${signer.actingName} (พิจารณาแทน)` : ''),
    { size: 8.5, color: MUTED, align: 'center' },
  );
}

/** ตาราง “บันทึกการพิจารณาในระบบ” ท้ายเอกสาร (null = ยังไม่ได้ส่งเสนอ) */
export function approvalRecord(pdf: PdfBuilder, approvals: readonly PdfApprovalEntry[] | null): void {
  pdf.heading('บันทึกการพิจารณาในระบบ');
  pdf.text('บันทึกจากบัญชีผู้ใช้ที่ยืนยันตัวตนในระบบ ไม่ใช่ลายมือชื่อ และไม่ใช่การลงนามอิเล็กทรอนิกส์ตามกฎหมาย', {
    size: 9.5,
    color: MUTED,
    after: 4,
  });
  if (approvals === null) {
    pdf.text('ยังไม่ได้ส่งเสนออนุมัติ', { size: 10.5, color: MUTED });
    return;
  }
  pdf.table(
    [
      { header: 'ขั้นตอน', width: 27 },
      { header: 'ผู้ดำเนินการ', width: 22 },
      { header: 'ผล', width: 13 },
      { header: 'วันเวลา', width: 21 },
      { header: 'ความเห็น', width: 17 },
    ],
    approvals.map((entry) => [
      entry.stepName,
      entry.actorName,
      entry.actionLabel,
      nowrap(formatThaiDateTime(entry.at)),
      entry.comment ?? '',
    ]),
    'ยังไม่มีการพิจารณา',
  );
}
