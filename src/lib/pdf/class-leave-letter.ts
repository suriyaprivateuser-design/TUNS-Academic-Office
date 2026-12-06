/**
 * หนังสือขอเวลาเรียน (PDF ที่ระบบสร้างเอง)
 *
 * ใช้แสดงตัวอย่างและพิมพ์ได้ทันทีโดยไม่ต้องพึ่งบริการภายนอก รูปแบบเป็นกลาง ไม่เลียนแบบแบบฟอร์มทางการ:
 *   - ไม่มีตราครุฑ ตราโรงเรียน หรือลายมือชื่อ (ข้อ 40)
 *   - ส่วน “บันทึกการพิจารณา” เป็นข้อมูลจากระบบ (ใคร ทำอะไร เมื่อใด) ไม่ใช่การลงนาม
 *   - เอกสารที่ยังไม่อนุมัติมีลายน้ำบอกสถานะทุกหน้า
 * เมื่อโรงเรียนมอบแม่แบบทางการ (Google Docs Template พร้อมตราที่ได้รับอนุญาต) ให้ใช้แม่แบบนั้นแทน
 */
import 'server-only';
import { formatThaiDate, formatThaiDateFull, formatThaiDateRange, formatThaiDateTime } from '@/lib/utils/thai-date';
import { PdfBuilder } from './builder';

export interface ClassLeaveLetterData {
  schoolName: string;
  unitName: string;
  referenceNo: string;
  requestVersion: number;
  /** ป้ายสถานะภาษาไทย เช่น “ฉบับร่าง” “อนุมัติ” */
  statusLabel: string;
  /** ลายน้ำ (null = ไม่มี ใช้กับเอกสารที่อนุมัติแล้ว) */
  watermark: string | null;
  /** วันที่ของเอกสาร (YYYY-MM-DD ตามปฏิทินโรงเรียน) */
  documentDate: string;
  termLabel: string | null;
  activityName: string;
  activityTypeLabel: string;
  location: string | null;
  rationale: string | null;
  objective: string | null;
  ownerName: string;
  ownerPosition: string | null;
  departmentName: string | null;
  coOwnerNames: string[];
  startDate: string | null;
  endDate: string | null;
  days: { date: string; modeLabel: string; periods: string; time: string | null; note: string | null }[];
  students: { code: string; name: string; classroomName: string | null; studentNo: number | null }[];
  impacts: {
    date: string;
    periodNo: number;
    classroomName: string | null;
    course: string | null;
    teacherName: string | null;
    studentCount: number;
  }[];
  /** true = ตัวอย่างของฉบับที่ผู้จัดทำกำลังแก้ไข (ยังไม่ใช่เอกสารที่ส่งแล้ว) */
  isDraftPreview: boolean;
  /** null = ยังไม่ได้ส่งเสนออนุมัติ */
  approvals:
    | { stepName: string; actorName: string; actionLabel: string; at: string; comment: string | null }[]
    | null;
}

/** ช่องว่างไม่ตัดคำ: วันที่และเวลาในตารางต้องไม่ถูกตัดกลาง */
const nowrap = (text: string) => text.replace(/ /g, '\u00A0');

export async function renderClassLeaveLetter(
  data: ClassLeaveLetterData,
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  const pdf = new PdfBuilder({
    title: `หนังสือขอเวลาเรียน ${data.referenceNo}`,
    subject: data.activityName,
    author: data.ownerName,
    creationDate: options.creationDate,
  });

  pdf.text(data.schoolName, { size: 13, bold: true, align: 'center' });
  pdf.text(data.unitName, { size: 11, align: 'center', after: 4 });
  pdf.text('หนังสือขอเวลาเรียน', { size: 15, bold: true, align: 'center', after: 4 });
  pdf.rule();

  pdf.field('เลขอ้างอิง', `${data.referenceNo}${data.requestVersion > 1 ? ` (แก้ไขครั้งที่ ${data.requestVersion - 1})` : ''}`);
  pdf.field('วันที่', formatThaiDate(data.documentDate));
  if (data.termLabel) pdf.field('ภาคเรียน', data.termLabel);
  pdf.field('เรื่อง', 'ขออนุญาตนำนักเรียนเข้าร่วมกิจกรรมและขอเวลาเรียน');
  pdf.field('เรียน', `ผู้อำนวยการ${data.schoolName}`);
  pdf.space(8);

  const requester = [
    data.ownerName,
    data.ownerPosition ? `ตำแหน่ง${data.ownerPosition}` : null,
    data.departmentName ? `กลุ่มสาระการเรียนรู้${data.departmentName}` : null,
  ]
    .filter(Boolean)
    .join(' ');
  const period = data.startDate ? formatThaiDateRange(data.startDate, data.endDate) : 'ยังไม่ได้กำหนดวัน';
  pdf.text(
    `ด้วยข้าพเจ้า ${requester}${data.coOwnerNames.length > 0 ? ` พร้อมด้วย ${data.coOwnerNames.join(', ')}` : ''} ` +
      `มีความประสงค์นำนักเรียนจำนวน ${data.students.length.toLocaleString('th-TH')} คน เข้าร่วมกิจกรรม “${data.activityName}” ` +
      `(${data.activityTypeLabel})${data.location ? ` ณ ${data.location}` : ''} ในวันที่ ${period} ` +
      `รวม ${data.days.length} วัน`,
    { firstLineIndent: 36, after: 4 },
  );
  if (data.rationale) pdf.text(`เหตุผลและความจำเป็น: ${data.rationale}`, { firstLineIndent: 36, after: 4 });
  if (data.objective) pdf.text(`วัตถุประสงค์: ${data.objective}`, { firstLineIndent: 36, after: 4 });
  pdf.text(
    'จึงเรียนมาเพื่อโปรดพิจารณาอนุญาตให้นักเรียนตามบัญชีรายชื่อแนบท้าย เข้าร่วมกิจกรรมและขอเวลาเรียนตามวันและคาบดังนี้',
    { firstLineIndent: 36, after: 6 },
  );

  pdf.table(
    [
      { header: 'วันที่', width: 32 },
      { header: 'รูปแบบ', width: 14 },
      { header: 'คาบที่ขอ', width: 14 },
      { header: 'เวลา', width: 19 },
      { header: 'หมายเหตุ', width: 21 },
    ],
    data.days.map((day) => [
      formatThaiDateFull(day.date),
      day.modeLabel,
      day.periods,
      day.time ? nowrap(day.time) : '–',
      day.note ?? '',
    ]),
    'ยังไม่ได้กำหนดวันและคาบ',
  );
  pdf.space(14);

  pdf.field('ผู้จัดทำ', [data.ownerName, data.ownerPosition].filter(Boolean).join(' · '));
  pdf.space(10);

  pdf.heading('บันทึกการพิจารณาในระบบ');
  pdf.text(
    'บันทึกจากบัญชีผู้ใช้ที่ยืนยันตัวตนในระบบ เอกสารฉบับนี้ไม่มีลายมือชื่อ และไม่ใช่การลงนามอิเล็กทรอนิกส์ตามกฎหมาย',
    { size: 9.5, color: '#5C4A3D', after: 4 },
  );
  if (data.approvals === null) {
    pdf.text('ยังไม่ได้ส่งเสนออนุมัติ', { size: 10.5, color: '#5C4A3D' });
  } else {
    pdf.table(
      [
        { header: 'ขั้นตอน', width: 27 },
        { header: 'ผู้ดำเนินการ', width: 22 },
        { header: 'ผล', width: 13 },
        { header: 'วันเวลา', width: 21 },
        { header: 'ความเห็น', width: 17 },
      ],
      data.approvals.map((entry) => [
        entry.stepName,
        entry.actorName,
        entry.actionLabel,
        nowrap(formatThaiDateTime(entry.at)),
        entry.comment ?? '',
      ]),
      'ยังไม่มีการพิจารณา',
    );
  }

  pdf.newPage();
  pdf.heading(`บัญชีรายชื่อนักเรียน (${data.students.length.toLocaleString('th-TH')} คน)`, 13);
  pdf.text(`แนบท้ายหนังสือขอเวลาเรียน ${data.referenceNo} · ${data.activityName}`, { size: 10.5, color: '#5C4A3D', after: 6 });
  pdf.table(
    [
      { header: 'ที่', width: 7, align: 'right' },
      { header: 'เลขประจำตัว', width: 15 },
      { header: 'ชื่อ–นามสกุล', width: 48 },
      { header: 'ห้อง', width: 16 },
      { header: 'เลขที่', width: 10, align: 'right' },
    ],
    data.students.map((student, index) => [
      String(index + 1),
      student.code,
      student.name,
      student.classroomName ?? '–',
      student.studentNo ? String(student.studentNo) : '–',
    ]),
    'ยังไม่ได้เลือกนักเรียน',
  );

  if (data.impacts.length > 0) {
    pdf.space(18);
    pdf.heading('คาบเรียนที่ได้รับผลกระทบ', 13);
    pdf.text('คำนวณจากตารางเรียนในระบบ ณ เวลาที่ส่งคำร้อง', { size: 10.5, color: '#5C4A3D', after: 6 });
    pdf.table(
      [
        { header: 'วันที่', width: 22 },
        { header: 'คาบ', width: 8, align: 'right' },
        { header: 'ห้อง', width: 12 },
        { header: 'รายวิชา', width: 32 },
        { header: 'ครูผู้สอน', width: 26 },
        { header: 'นักเรียน', width: 10, align: 'right' },
      ],
      data.impacts.map((impact) => [
        formatThaiDate(impact.date),
        String(impact.periodNo),
        impact.classroomName ?? '–',
        impact.course ?? 'ไม่พบในตารางเรียน',
        impact.teacherName ?? '–',
        String(impact.studentCount),
      ]),
    );
  }

  return pdf.finish({
    footer: `TUNS Academic Office · ${data.referenceNo} · สถานะ: ${data.statusLabel}`,
    watermark: data.watermark,
  });
}
