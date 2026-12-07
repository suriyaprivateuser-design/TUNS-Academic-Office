/**
 * ส่วนประกอบที่เอกสารตามแบบ วก. ใช้ร่วมกัน: ข้อมูลของผู้ลงนาม ใบต่อ และตารางบันทึกการพิจารณาในระบบ
 *
 * ข้อ 40: ไม่มีลายมือชื่อในเอกสาร — เส้นลงชื่อเว้นว่างให้ลงนามจริงหลังพิมพ์
 * ผลการพิจารณาที่บันทึกในระบบแสดงในหน้า “ข้อมูลประกอบ” ท้ายเอกสาร พร้อมวันเวลาและผู้บันทึก
 */
import 'server-only';
import { formatThaiDateShort, formatThaiDateTime } from '@/lib/utils/thai-date';
import { MUTED, type PdfBuilder } from './builder';
import type { Overflow } from './form-sheet';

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

/** ช่องว่างไม่ตัดคำ: วันที่ เวลา และรหัส ต้องไม่ถูกตัดกลาง */
export const nowrap = (text: string) => text.replace(/ /g, ' ');

/** เวลาตามแบบราชการ: 08:30 → 08.30 */
export const thaiClock = (time: string | null | undefined) => (time ? time.replace(':', '.') : '');

export interface SlashDate {
  day: string;
  month: string;
  year: string;
}

const NO_DATE: SlashDate = { day: '', month: '', year: '' };

/**
 * วันที่พิจารณาของผู้ลงนาม สำหรับช่อง “……/……/……” ใต้ชื่อ (เช่น 24 / พ.ย. / 2569)
 * มีค่าเมื่อบันทึกผลอนุญาตหรือไม่อนุญาตในระบบแล้วเท่านั้น — เอกสารที่ยังไม่พิจารณาหรือถูกส่งกลับ เว้นว่างให้เขียนเอง
 */
export function signedDate(signer: PdfSigner): SlashDate {
  if (!signer.decidedAt || (signer.decision !== 'approved' && signer.decision !== 'rejected')) return NO_DATE;
  const [day = '', month = '', year = ''] = formatThaiDateShort(signer.decidedAt).split(' ');
  return { day, month, year };
}

/** “ใบต่อ”: ข้อความที่ยาวเกินช่องบรรทัดเดียวของแบบ พิมพ์เต็มต่อท้ายเอกสาร (ในแบบพิมพ์ตัดท้ายด้วย “…”) */
export function continuationSheet(pdf: PdfBuilder, code: string, overflow: readonly Overflow[]): void {
  if (overflow.length === 0) return;
  pdf.newPage({ landscape: false });
  pdf.tag(`ใบต่อ ${code}`);
  pdf.text('ใบต่อ', { size: 18, bold: true, align: 'center' });
  pdf.text('ข้อความที่ยาวเกินช่องของแบบ (ในแบบพิมพ์ย่อและลงท้ายด้วย “…”) พิมพ์เต็มไว้ในหน้านี้', {
    size: 12,
    color: MUTED,
    align: 'center',
    after: 10,
  });
  for (const item of overflow) {
    pdf.heading(item.label || 'ข้อความ', 16);
    pdf.paragraphs(item.text, { indent: 18, after: 6 });
  }
}

/** ตาราง “บันทึกการพิจารณาในระบบ” ท้ายเอกสาร (null = ยังไม่ได้ส่งเสนอ) */
export function approvalRecord(pdf: PdfBuilder, approvals: readonly PdfApprovalEntry[] | null): void {
  pdf.heading('บันทึกการพิจารณาในระบบ');
  pdf.text('บันทึกจากบัญชีผู้ใช้ที่ยืนยันตัวตนในระบบ ไม่ใช่ลายมือชื่อ และไม่ใช่การลงนามอิเล็กทรอนิกส์ตามกฎหมาย', {
    size: 12,
    color: MUTED,
    after: 4,
  });
  if (approvals === null) {
    pdf.text('ยังไม่ได้ส่งเสนออนุมัติ', { size: 14, color: MUTED });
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
