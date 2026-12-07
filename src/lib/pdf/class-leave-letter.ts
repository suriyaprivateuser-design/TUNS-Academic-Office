/**
 * แบบขออนุญาตนำนักเรียนเข้าร่วมกิจกรรม (วก.3) — สร้างจากคำร้องขอเวลาเรียนในระบบ
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวตั้ง, TH SarabunPSK 16 pt) — ดู form-sheet.ts
 *
 *   หน้า 1  แบบขออนุญาต พร้อมช่องพิจารณาของรองผู้อำนวยการกลุ่มบริหารวิชาการและผู้อำนวยการ
 *   หน้า 2  รายชื่อนักเรียนเข้าร่วมกิจกรรม (รายชื่อที่เกินแถวของแบบได้แถวเพิ่มและขึ้นหน้าใหม่พร้อมหัวตาราง)
 *   ต่อท้าย ข้อมูลประกอบจากระบบ: วัน/คาบที่ขอ คาบเรียนที่ได้รับผลกระทบ และบันทึกการพิจารณา
 *
 * ข้อ 40
 *   - ตราโรงเรียนมาจากไฟล์ใน assets/emblems เท่านั้น ไม่มีลายมือชื่อ: เส้น “ลงชื่อ” เว้นว่างไว้สำหรับลงนามจริงหลังพิมพ์
 *   - ชื่อใต้เส้นลงชื่อมาจากฐานข้อมูล (services/form-signers) ไม่ทราบชื่อ = วงเล็บกับเส้นประให้เขียนเอง
 *   - เครื่องหมายในช่อง อนุญาต/ไม่อนุญาต คือผลที่บันทึกในระบบ (วันเวลาอยู่ในหน้าข้อมูลประกอบ) ไม่ใช่การลงนาม
 */
import 'server-only';
import { formatThaiDate, formatThaiDateFull } from '@/lib/utils/thai-date';
import { dateParts, nameOr, schoolNameLines, spread } from './academic-forms/shared';
import { MUTED, PdfBuilder } from './builder';
import { approvalRecord, continuationSheet, nowrap, thaiClock, type PdfApprovalEntry, type PdfSigner } from './form-parts';
import { FormSheet, f, t, tc, ts, type Part } from './form-sheet';

/** ผลการพิจารณาของผู้ลงนามหนึ่งช่องในแบบฟอร์ม (ที่มา: services/form-signers) */
export type LetterSigner = PdfSigner;

/** หน้าที่ของผู้ขอตามตัวเลือกของแบบ และชื่องานหรือกลุ่มสาระการเรียนรู้ที่กรอกในช่องท้ายบรรทัด */
export interface LetterDuty {
  kind: 'unitHead' | 'departmentHead' | 'teacher';
  unitName: string;
}

export interface ClassLeaveLetterData {
  schoolName: string;
  referenceNo: string;
  requestVersion: number;
  /** ป้ายสถานะภาษาไทย เช่น “ฉบับร่าง” “อนุมัติ” */
  statusLabel: string;
  /** ลายน้ำของฉบับที่ยังใช้เป็นฉบับจริงไม่ได้ (null = ไม่มี: ฉบับที่ส่งเสนอแล้วและฉบับที่อนุมัติแล้ว) */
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
  /** “ปฏิบัติหน้าที่” ตามแบบ (null = ไม่ทราบ: แบบพิมพ์ตัวเลือกครบและเว้นช่องไว้) */
  ownerDuty: LetterDuty | null;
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
  approvals: PdfApprovalEntry[] | null;
  signers: { deputy: LetterSigner; director: LetterSigner };
}

const LEFT = 82.83;
/** ขอบขวาของเนื้อความในแบบ */
const RIGHT = 538.56;
const FLOW = { right: RIGHT, indent: LEFT, pitch: 18.1 } as const;

/** ตัวเลือกหน้าที่ของผู้ขอในแบบ (พิมพ์ติดกันคั่นด้วย “/” — เมื่อรู้หน้าที่แล้วพิมพ์เฉพาะข้อที่เลือก) */
const DUTIES = [
  ['unitHead', 'หัวหน้างาน'],
  ['departmentHead', 'หัวหน้ากลุ่มสาระการเรียนรู้'],
  ['teacher', 'ครูผู้สอนกลุ่มสาระการเรียนรู้'],
] as const;

const LIST_XS = [83.02, 110.63, 363.93, 469.95, 538.58];
/** เส้นของแถวรายชื่อในแบบ: ขอบบนของแถวแรก … ขอบล่างของแถวที่ 15 */
const LIST_YS = [
  153.83, 172.45, 191.05, 209.65, 228.25, 246.85, 265.25, 283.88, 302.47, 321.07, 339.68, 358.28, 376.88, 395.5, 414.1,
  432.5,
];

/** หัวตารางรายชื่อ (พิมพ์ซ้ำเมื่อรายชื่อยาวข้ามหน้า) */
function listHeader(s: FormSheet): void {
  s.hline(135.22, 82.83, 538.78, 0.4);
  s.vlines(LIST_XS, 135.63, 153.83, 0.4);
  s.line(
    149.63,
    t(93.23, 'ที่', undefined, true),
    t(205.08, 'รายชื่อนักเรียน', undefined, true),
    t(386.53, 'ระดับชั้น/ห้อง', undefined, true),
    t(483.15, 'หมายเหตุ', undefined, true),
  );
}

/** เลขสองหลักท้ายของปี พ.ศ. สำหรับช่อง “พ.ศ. 25…” ของแบบ */
const shortYear = (year: string) => (year.startsWith('25') ? year.slice(2) : year);

/** หน้าของแบบ วก.3 (แบบขออนุญาต และรายชื่อนักเรียน) ตามพิกัดของต้นฉบับ */
export function drawClassLeaveForm(s: FormSheet, data: ClassLeaveLetterData): void {
  const { deputy, director } = data.signers;
  const [schoolHead, schoolTail] = schoolNameLines(data.schoolName);
  const documentDate = dateParts(data.documentDate);
  const start = dateParts(data.startDate);
  const end = dateParts(data.endDate ?? data.startDate);
  const studentCount = data.students.length;

  // รหัสแบบและเลขหน้าที่มุมขวาบน: หน้าที่ขึ้นใหม่เมื่อรายชื่อยาว นับเลขหน้าต่อจากหน้าก่อน
  let pageNo = 0;
  const pageHeader = (x: number, b: number) => (sheet: FormSheet) => {
    pageNo += 1;
    sheet.line(b, t(x + 6, 'วก.3', 14));
    sheet.line(b + 15.8, t(x, `(หน้า ${pageNo})`, 14));
  };

  /* ================= หน้า 1: แบบขออนุญาต ================= */
  s.frame({ header: pageHeader(527.78, 27) });
  s.emblem('crest', 281.95, 60.44, 339.45, 117.94);
  s.line(132.02, t(222.48, 'แบบขออนุญาตนำนักเรียนเข้าร่วมกิจกรรม'));
  s.line(
    168.25,
    t(350.7, 'วันที่'),
    f(369.69, 398.24, documentDate.day),
    t(398.24, 'เดือน'),
    f(420.67, 482.97, documentDate.month),
    t(483, 'พ.ศ.'),
    f(504.8, 538.56, documentDate.year),
  );
  s.flowLine(
    204.25,
    { ...FLOW, indent: 118.85 },
    t(LEFT, 'เรื่อง'),
    t(118.85, 'ขออนุญาตนำนักเรียนเข้าร่วมกิจกรรม'),
    f(275.7, 537.48, data.activityName, { align: 'left', label: 'เรื่อง', pattern: '.76 +0.44 .25' }),
  );
  s.line(231.45, t(LEFT, 'เรียน'), t(118.85, `ผู้อำนวยการ${data.schoolName}`));

  // “ปฏิบัติหน้าที่ หัวหน้างาน/หัวหน้ากลุ่มสาระการเรียนรู้/ครูผู้สอนกลุ่มสาระการเรียนรู้”
  // รู้หน้าที่ของผู้ขอแล้ว: พิมพ์เฉพาะข้อที่เลือก ตัดข้ออื่นออก และช่องชื่อกลุ่มสาระ/งานต่อท้ายทันที
  // ยังไม่รู้ (แบบเปล่า): พิมพ์ทุกข้อตามต้นฉบับ
  const chosenDuty = DUTIES.find(([kind]) => kind === data.ownerDuty?.kind)?.[1] ?? null;
  const duty: Part[] = [];
  let dutyX = LEFT;
  for (const text of chosenDuty
    ? [`ปฏิบัติหน้าที่ ${chosenDuty}`]
    : ['ปฏิบัติหน้าที่ ', ...DUTIES.flatMap(([, label], index) => (index > 0 ? ['/', label] : [label]))]) {
    duty.push(t(dutyX, text));
    dutyX += s.measure(text);
  }
  const dutyFieldX = chosenDuty ? Math.min(428.34, dutyX + 4) : 428.34;

  // เนื้อความ: ค่าพิมพ์บนเส้นประของช่อง ช่องที่ค่ายาวกว่าช่องได้พื้นที่จากช่องอื่นในบรรทัดเดียวกัน
  s.flowLines(
    [
      [
        258.65,
        t(154.85, 'ด้วยข้าพเจ้า'),
        f(208.23, 389.62, data.ownerName),
        t(393.06, 'ตำแหน่ง'),
        f(428.63, 537.97, data.ownerPosition, { pattern: '.38 +0.46 .4' }),
      ],
      [276.65, duty, f(dutyFieldX, 537.02, data.ownerDuty?.unitName, { label: 'ปฏิบัติหน้าที่' })],
      [
        294.67,
        t(LEFT, 'มีความประสงค์ขออนุญาตนำนักเรียน จำนวน'),
        f(274.44, 308.09, studentCount > 0 ? studentCount.toLocaleString('th-TH') : ''),
        t(311.5, 'คน ดังรายชื่อแนบท้ายแบบขออนุญาตเข้าร่วมกิจกรรม'),
      ],
      [
        312.88,
        f(LEFT, 295.49, data.activityName, { label: 'เข้าร่วมกิจกรรม' }),
        t(298.9, 'ในวัน'),
        f(321.67, 365.8, start.weekday),
        t(365.8, 'ที่'),
        f(376.04, 383.81, start.day),
        t(387.27, 'เดือน'),
        f(413.04, 470.34, start.month),
        t(473.75, 'พ.ศ. 25'),
        f(507.36, 535.96, shortYear(start.year), { joined: true }),
      ],
      [
        330.88,
        t(LEFT, 'ถึงวัน'),
        f(105.8, 149.77, end.weekday),
        t(149.77, 'ที่'),
        f(159.99, 167.77, end.day),
        t(171.23, 'เดือน'),
        f(197, 243.72, end.month),
        t(247.16, 'พ.ศ. 25'),
        f(280.73, 298.91, shortYear(end.year), { joined: true }),
        t(302.36, 'ระหว่างเวลา'),
        f(354.89, 412.01, thaiClock(data.timeRange?.start)),
        t(415.47, 'น. ถึง เวลา'),
        f(462.01, 524.74, thaiClock(data.timeRange?.end), { pattern: '.9 +0.37 .15' }),
        t(528.15, 'น.'),
      ],
      [349.07, t(LEFT, 'ณ'), f(94.84, 307.43, data.location, { label: 'ณ (สถานที่)' })],
    ],
    FLOW,
  );
  s.line(376.07, t(154.85, 'จึงเรียนมาเพื่อโปรดพิจารณา'));

  // ผู้ขออนุญาต — เส้นลงชื่อเว้นว่างให้ลงนามจริง
  s.keep(398, 453);
  s.line(412.3, t(348.5, 'ลงชื่อ'), f(371.48, 537.52));
  nameOr(s, 430.3, 454.38, 160, data.ownerName, [t(370.93, '('), f(373.97, 534.79), t(534.79, ')')]);
  s.line(448.5, t(370.93, 'ตำแหน่ง'), f(409.91, 536.95, data.ownerPosition));

  // ช่องพิจารณา: วงกลมของแบบเป็นตัวอักษร “O” — ทำเครื่องหมายตามผลที่บันทึกในระบบ
  s.keep(475, 630);
  s.rect(83.25, 475.35, 291.75, 629.7);
  s.rect(308.25, 475.35, 564, 629.7);
  s.line(
    491.9,
    t(90.83, 'เรียน รองผู้อำนวยการกลุ่มบริหารวิชาการ', 14, true),
    spread(s, 315.9, 517.36, `เรียน ผู้อำนวยการ${schoolHead}`, { size: 14, bold: true }),
  );
  s.line(507.72, t(338.3, schoolTail, 14, true));
  const circle = s.measure('O', 20);
  const option = (x: number, b: number, chosen: boolean): Part => {
    if (chosen) s.tickAt(x + 0.6, b - 12.6, x + circle - 0.6, b - 0.4, 1.2);
    return t(x, 'O', 20);
  };
  s.line(
    528.72,
    option(315.9, 528.72, director.decision === 'approved'),
    t(332.5, 'อนุญาต'),
    option(385.53, 528.72, director.decision === 'rejected'),
    t(402.33, 'ไม่อนุญาต'),
  );
  s.line(
    530.92,
    t(90.83, 'เห็นควร'),
    option(140.05, 530.92, deputy.decision === 'approved'),
    t(156.65, 'อนุญาต'),
    option(209.68, 530.92, deputy.decision === 'rejected'),
    t(226.27, 'ไม่อนุญาต'),
  );
  s.line(561.33, t(339.9, 'ลงชื่อ'), f(362.88, 528.89));
  s.line(563.52, t(90.83, 'ลงชื่อ'), f(113.8, 279.85));
  s.name(579.33, 429.46, director.name, 76);
  s.name(581.53, 184.79, deputy.name, 106);
  s.line(597.33, tc(431.53, `ผู้อำนวยการ${schoolHead}`));
  s.line(599.72, t(107.82, 'รองผู้อำนวยการกลุ่มบริหารวิชาการ'));
  s.line(615.53, tc(429.11, schoolTail));

  s.keep(642, 716);
  s.line(656.35, t(LEFT, 'หมายเหตุ', undefined, true));
  s.line(
    674.55,
    t(118.85, '1.'),
    t(132.45, 'ผู้ขออนุญาตต้องส่งแบบขออนุญาตล่วงหน้า อย่างน้อย 1 วันทำการที่กลุ่มบริหารวิชาการ'),
  );
  s.line(
    692.55,
    t(118.85, '2.'),
    t(132.45, 'เมื่อได้รับการอนุญาตแล้ว ให้ถ่ายเอกสารแบบขออนุญาตและนำมอบครูประจำชั้นของนักเรียน'),
  );
  s.line(710.75, ts(132.45, 508.5, 'ที่ไปร่วมกิจกรรมหรือปฏิบัติกิจกรรม ติดในสมุดบันทึกการสอนเพื่อให้ครูประจำวิชารับทราบ'));

  /* ================= หน้า 2: รายชื่อนักเรียน ================= */
  // หน้าที่ขึ้นใหม่เมื่อรายชื่อยาว เริ่มตารางใต้รหัสแบบที่มุมขวาบน
  s.frame({ fresh: true, top: 84, header: pageHeader(527.17, 53.83) });
  s.line(94.83, t(243.68, 'รายชื่อนักเรียนเข้าร่วมกิจกรรม', undefined, true));
  s.flowLine(
    112.83,
    // บรรทัดนี้จัดกึ่งกลางใต้ชื่อเรื่อง: ชื่อกิจกรรมที่ยาวกว่าช่องยังคงอยู่กึ่งกลาง
    { right: 538.78, indent: 83.02, pitch: 18, align: 'center' },
    t(170.45, 'เข้าร่วมกิจกรรม', undefined, true),
    f(243.27, 451.1, data.activityName, { leaderBold: true, bold: true, label: 'เข้าร่วมกิจกรรม', pattern: '…23.1 +0.27 .7' }),
  );
  listHeader(s);
  s.table({
    xs: LIST_XS,
    ys: LIST_YS,
    rows: data.students.map((student, index) => [
      String(index + 1),
      student.name,
      student.classroomName ?? '',
      // ช่องหมายเหตุ: เลขที่ในห้อง เพื่อให้ครูประจำวิชาตรวจรายชื่อได้ตรงคน
      student.studentNo ? nowrap(`เลขที่ ${student.studentNo}`) : '',
    ]),
    align: ['center', 'left', 'center', 'center'],
    nowrap: [true, false, true, true],
    lineWidth: 0.4,
    header: { top: 135.22, draw: listHeader },
  });
  s.keep(469, 524);
  s.line(483.1, t(348.5, 'ลงชื่อ'), f(371.48, 537.52));
  nameOr(s, 501.1, 454.38, 160, data.ownerName, [t(370.93, '('), f(373.97, 534.79), t(534.79, ')')]);
  s.line(519.33, t(370.93, 'ตำแหน่ง'), f(409.91, 536.95, data.ownerPosition));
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
  const sheet = new FormSheet(pdf);
  drawClassLeaveForm(sheet, data);
  continuationSheet(pdf, 'วก.3', sheet.overflow);

  // ── ข้อมูลประกอบจากระบบ ──────────────────────────────────────────────────────
  pdf.newPage({ landscape: false });
  pdf.tag('ข้อมูลประกอบ วก.3');
  pdf.text('ข้อมูลประกอบการพิจารณาจากระบบ', { size: 18, bold: true, align: 'center' });
  pdf.text(`${data.activityName} · ${data.referenceNo}`, { size: 14, color: MUTED, align: 'center', after: 8 });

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
      { size: 12, color: MUTED, after: 4 },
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
  approvalRecord(pdf, data.approvals);

  return pdf.finish({
    footer: `TUNS Academic Office · ${data.referenceNo} · สถานะ: ${data.statusLabel}`,
    watermark: data.watermark,
  });
}
