/**
 * แบบขออนุญาตนำนักเรียนเข้าร่วมกิจกรรม (วก.3) — สร้างจากคำร้องขอเวลาเรียนในระบบ
 *
 * ถ้อยคำและลำดับช่องกรอกตามแบบฟอร์มของโรงเรียน (docs/ACADEMIC_FORMS.md)
 *   หน้า 1  แบบขออนุญาต พร้อมช่องพิจารณาของรองผู้อำนวยการกลุ่มบริหารวิชาการและผู้อำนวยการ
 *   หน้า 2  รายชื่อนักเรียนเข้าร่วมกิจกรรม
 *   ต่อท้าย ข้อมูลประกอบจากระบบ: วัน/คาบที่ขอ คาบเรียนที่ได้รับผลกระทบ และบันทึกการพิจารณา
 *
 * ข้อ 40: ไม่มีตราครุฑ ตราโรงเรียน หรือลายมือชื่อ — เส้น “ลงชื่อ” เว้นว่างไว้สำหรับลงนามจริงหลังพิมพ์
 * เครื่องหมายในช่อง อนุญาต/ไม่อนุญาต คือผลที่บันทึกในระบบ (มีวันเวลากำกับ) ไม่ใช่การลงนาม
 * เอกสารที่ยังไม่อนุมัติมีลายน้ำบอกสถานะทุกหน้า
 */
import 'server-only';
import {
  formatThaiDate,
  formatThaiDateFull,
  formatThaiDateTime,
  thaiDateParts,
} from '@/lib/utils/thai-date';
import { PdfBuilder, type Inline } from './builder';

/** ผลการพิจารณาของผู้ลงนามหนึ่งช่องในแบบฟอร์ม (ที่มา: services/form-signers) */
export interface LetterSigner {
  name: string | null;
  decision: 'approved' | 'rejected' | 'returned' | null;
  decidedAt: string | null;
  actingName: string | null;
  comment: string | null;
}

export interface ClassLeaveLetterData {
  schoolName: string;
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
  /** “ปฏิบัติหน้าที่” ตามแบบ: หัวหน้างาน… / หัวหน้ากลุ่มสาระการเรียนรู้… / ครูผู้สอนกลุ่มสาระการเรียนรู้… */
  ownerDuty: string | null;
  departmentName: string | null;
  coOwnerNames: string[];
  startDate: string | null;
  endDate: string | null;
  /** ช่วงเวลาของกิจกรรม (เวลาเริ่มของคาบแรกสุด – เวลาเลิกของคาบท้ายสุด) null = ยังไม่ทราบ */
  timeRange: { start: string; end: string } | null;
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
  signers: { deputy: LetterSigner; director: LetterSigner };
}

const MUTED = '#5C4A3D';

/** ช่องว่างไม่ตัดคำ: วันที่และเวลาในตารางต้องไม่ถูกตัดกลาง */
const nowrap = (text: string) => text.replace(/ /g, ' ');

function dateFields(date: string | null): Inline[] {
  const parts = thaiDateParts(date);
  return [
    'วัน',
    { value: parts?.weekday, min: 46 },
    'ที่',
    { value: parts?.day, min: 24 },
    'เดือน',
    { value: parts?.month, min: 62 },
    'พ.ศ.',
    { value: parts?.year, min: 34 },
  ];
}

/** บันทึกผลการพิจารณาใต้ช่องลงชื่อ — บอกชัดว่าเป็นข้อมูลจากระบบ */
function decisionNote(pdf: PdfBuilder, signer: LetterSigner): void {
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

export async function renderClassLeaveLetter(
  data: ClassLeaveLetterData,
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  const pdf = new PdfBuilder({
    title: `แบบขออนุญาตนำนักเรียนเข้าร่วมกิจกรรม (วก.3) ${data.referenceNo}`,
    subject: data.activityName,
    author: data.ownerName,
    creationDate: options.creationDate,
  });
  const studentCount = data.students.length;
  const documentDate = thaiDateParts(data.documentDate);
  const requesterSignature = () =>
    pdf.columns(
      [
        () => undefined,
        (column) =>
          column.signature({
            name: data.ownerName,
            role: `ตำแหน่ง ${data.ownerPosition ?? '..............................'}`,
          }),
      ],
      { gap: 0, height: 80 },
    );

  // ── หน้า 1: แบบขออนุญาต ─────────────────────────────────────────────────────
  pdf.tag('วก.3 (หน้า 1)');
  pdf.text('แบบขออนุญาตนำนักเรียนเข้าร่วมกิจกรรม', { size: 15, bold: true, align: 'center', after: 6 });
  pdf.flow(
    [
      'วันที่',
      { value: documentDate?.day, min: 26 },
      'เดือน',
      { value: documentDate?.month, min: 70 },
      'พ.ศ.',
      { value: documentDate?.year, min: 36 },
    ],
    { align: 'right', after: 4 },
  );
  pdf.flow([{ bold: 'เรื่อง' }, '  ขออนุญาตนำนักเรียนเข้าร่วมกิจกรรม', { value: data.activityName, min: 160 }]);
  pdf.flow([{ bold: 'เรียน' }, `  ผู้อำนวยการ${data.schoolName}`], { after: 6 });
  pdf.flow(
    [
      'ด้วยข้าพเจ้า',
      { value: data.ownerName, min: 170 },
      'ตำแหน่ง',
      { value: data.ownerPosition, min: 110 },
      'ปฏิบัติหน้าที่',
      { value: data.ownerDuty, min: 230 },
      'มีความประสงค์ขออนุญาตนำนักเรียน จำนวน',
      { value: studentCount > 0 ? studentCount.toLocaleString('th-TH') : null, min: 34 },
      'คน ดังรายชื่อแนบท้ายแบบขออนุญาตเข้าร่วมกิจกรรม',
      { value: data.activityName, min: 200 },
      'ใน',
      ...dateFields(data.startDate),
      'ถึง',
      ...dateFields(data.endDate ?? data.startDate),
      'ระหว่างเวลา',
      { value: data.timeRange?.start, min: 40 },
      'น. ถึง เวลา',
      { value: data.timeRange?.end, min: 40 },
      'น. ณ',
      { value: data.location, min: 190 },
    ],
    { firstLineIndent: 36, after: 4 },
  );
  pdf.text('จึงเรียนมาเพื่อโปรดพิจารณา', { firstLineIndent: 36 });
  requesterSignature();
  pdf.space(10);

  const { deputy, director } = data.signers;
  pdf.columns(
    [
      (column) => {
        column.text('เรียน รองผู้อำนวยการกลุ่มบริหารวิชาการ', { size: 11, bold: true, after: 2 });
        column.flow(
          [
            'เห็นควร  ',
            { check: deputy.decision === 'approved', round: true },
            ' อนุญาต    ',
            { check: deputy.decision === 'rejected', round: true },
            ' ไม่อนุญาต',
          ],
          { size: 11 },
        );
        column.signature({ name: deputy.name, role: 'รองผู้อำนวยการกลุ่มบริหารวิชาการ' });
        decisionNote(column, deputy);
      },
      (column) => {
        column.text(`เรียน ผู้อำนวยการ${data.schoolName}`, { size: 11, bold: true, after: 2 });
        column.flow(
          [
            { check: director.decision === 'approved', round: true },
            ' อนุญาต    ',
            { check: director.decision === 'rejected', round: true },
            ' ไม่อนุญาต',
          ],
          { size: 11 },
        );
        column.signature({ name: director.name, role: `ผู้อำนวยการ${data.schoolName}` });
        decisionNote(column, director);
      },
    ],
    { border: true, gap: 12, height: 150 },
  );
  pdf.space(10);

  pdf.text('หมายเหตุ', { size: 10.5, bold: true });
  pdf.text('1. ผู้ขออนุญาตต้องส่งแบบขออนุญาตล่วงหน้า อย่างน้อย 1 วันทำการที่กลุ่มบริหารวิชาการ', {
    size: 10.5,
    indent: 12,
  });
  pdf.text(
    '2. เมื่อได้รับการอนุญาตแล้ว ให้ถ่ายเอกสารแบบขออนุญาตและนำมอบครูประจำชั้นของนักเรียนที่ไปร่วมกิจกรรมหรือปฏิบัติกิจกรรม ' +
      'ติดในสมุดบันทึกการสอนเพื่อให้ครูประจำวิชารับทราบ',
    { size: 10.5, indent: 12 },
  );

  // ── หน้า 2: รายชื่อนักเรียน ──────────────────────────────────────────────────
  pdf.newPage();
  pdf.tag('วก.3 (หน้า 2)');
  pdf.text('รายชื่อนักเรียนเข้าร่วมกิจกรรม', { size: 15, bold: true, align: 'center', after: 4 });
  pdf.flow(['เข้าร่วมกิจกรรม', { value: data.activityName, min: 320 }], { align: 'center', after: 8 });
  pdf.table(
    [
      { header: 'ที่', width: 8, align: 'center' },
      { header: 'รายชื่อนักเรียน', width: 47 },
      { header: 'ระดับชั้น/ห้อง', width: 21, align: 'center' },
      { header: 'หมายเหตุ', width: 24 },
    ],
    data.students.map((student, index) => [
      String(index + 1),
      student.name,
      student.classroomName ?? '',
      // แบบกระดาษเว้นช่องนี้ไว้ให้เขียน — ระบบพิมพ์เลขประจำตัวและเลขที่ เพื่อให้ครูประจำวิชาตรวจรายชื่อได้ตรงคน
      nowrap(`${student.code}${student.studentNo ? ` เลขที่ ${student.studentNo}` : ''}`),
    ]),
    { grid: true, size: 10.5, emptyText: 'ยังไม่ได้เลือกนักเรียน' },
  );
  pdf.space(6);
  requesterSignature();

  // ── ข้อมูลประกอบจากระบบ ──────────────────────────────────────────────────────
  pdf.newPage();
  pdf.tag('ข้อมูลประกอบ วก.3');
  pdf.text('ข้อมูลประกอบการพิจารณาจากระบบ', { size: 14, bold: true, align: 'center' });
  pdf.text(`${data.activityName} · ${data.referenceNo}`, { size: 10.5, color: MUTED, align: 'center', after: 8 });

  pdf.field('เลขอ้างอิง', `${data.referenceNo}${data.requestVersion > 1 ? ` (แก้ไขครั้งที่ ${data.requestVersion - 1})` : ''}`);
  pdf.field('ประเภทกิจกรรม', data.activityTypeLabel);
  if (data.termLabel) pdf.field('ภาคเรียน', data.termLabel);
  if (data.departmentName) pdf.field('กลุ่มสาระฯ', data.departmentName);
  if (data.coOwnerNames.length > 0) pdf.field('ผู้ร่วมรับผิดชอบ', data.coOwnerNames.join(', '));
  if (data.rationale) pdf.field('เหตุผล', data.rationale);
  if (data.objective) pdf.field('วัตถุประสงค์', data.objective);
  pdf.space(8);

  pdf.heading('วันและคาบที่ขอเวลาเรียน');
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

  if (data.impacts.length > 0) {
    pdf.space(14);
    pdf.heading('คาบเรียนที่ได้รับผลกระทบ');
    pdf.text(
      data.isDraftPreview
        ? 'คำนวณจากตารางเรียนในระบบ ณ เวลาที่สร้างเอกสารฉบับนี้'
        : 'คำนวณจากตารางเรียนในระบบ ณ เวลาที่ส่งคำร้อง',
      { size: 10, color: MUTED, after: 4 },
    );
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

  pdf.space(14);
  pdf.heading('บันทึกการพิจารณาในระบบ');
  pdf.text(
    'บันทึกจากบัญชีผู้ใช้ที่ยืนยันตัวตนในระบบ ไม่ใช่ลายมือชื่อ และไม่ใช่การลงนามอิเล็กทรอนิกส์ตามกฎหมาย',
    { size: 9.5, color: MUTED, after: 4 },
  );
  if (data.approvals === null) {
    pdf.text('ยังไม่ได้ส่งเสนออนุมัติ', { size: 10.5, color: MUTED });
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

  return pdf.finish({
    footer: `TUNS Academic Office · ${data.referenceNo} · สถานะ: ${data.statusLabel}`,
    watermark: data.watermark,
  });
}
