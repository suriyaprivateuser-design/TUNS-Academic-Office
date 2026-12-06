/**
 * ตัวจัดหน้าของแบบกลุ่ม “ขออนุญาต”: วก.1 วก.2 วก.4 วก.5 วก.7
 * ถ้อยคำและลำดับช่องตามแบบของโรงเรียน (docs/ACADEMIC_FORMS.md)
 */
import 'server-only';
import { getAcademicForm, type FormOption } from '@/config/academic-forms';
import { bahtText } from '@/lib/utils/baht-text';
import type { Inline, PdfBuilder } from '../builder';
import { dateFields, decisionNote, thaiClock } from '../form-parts';
import {
  blankRows,
  longDate,
  memoHeader,
  rightSignature,
  shortDate,
  signerBlock,
  type FormRenderer,
} from './shared';

const DEPUTY = 'รองผู้อำนวยการกลุ่มบริหารวิชาการ';
const DIRECTOR = 'ผู้อำนวยการโรงเรียน';

/** ตัวเลือกของช่องแบบเลือกหลายข้อ ตามนิยามของแบบ (ป้ายอยู่ที่เดียวกับฟอร์มบนจอ) */
function optionsOf(formId: string, key: string): readonly FormOption[] {
  const field = getAcademicForm(formId)
    ?.sections.flatMap((section) => section.fields)
    .find((item) => item.key === key);
  return field?.type === 'checks' || field?.type === 'choice' ? field.options : [];
}

/** รายการช่องทำเครื่องหมายแบบหนึ่งข้อต่อหนึ่งบรรทัด */
function checkLines(
  pdf: PdfBuilder,
  options: readonly FormOption[],
  isChecked: (value: string) => boolean,
  indent = 0,
): void {
  for (const option of options) pdf.flow([{ check: isChecked(option.value) }, ` ${option.label}`], { size: 10.5, indent });
}

// ── วก.1 แบบรายงานการขอแลกเปลี่ยนคาบสอน ─────────────────────────────────────────

export const wk01: FormRenderer = {
  landscape: true,
  render(pdf, { data, v, n, rows }) {
    const { departmentHead, deputy, director } = data.signers;
    const reason = v('reason');
    const exchanges = rows('exchanges');
    const duties = rows('duties');
    const period = (active: boolean): Inline[] => [
      'ระหว่าง',
      ...dateFields(active ? v('startDate') : null),
      'ถึง',
      ...dateFields(active ? v('endDate') : null),
      'รวมเวลา',
      { value: active ? n('totalDays') : null, min: 30 },
      'วัน',
    ];

    pdf.tag('วก.1');
    pdf.text('แบบรายงานการขอแลกเปลี่ยนคาบสอน', { size: 15, bold: true, align: 'center', after: 4 });
    pdf.flow(
      [
        'เนื่องจากข้าพเจ้า',
        { value: v('requesterName'), min: 220 },
        'กลุ่มสาระการเรียนรู้',
        { value: v('departmentName'), min: 200 },
        'มีความจำเป็นต้อง',
      ],
      { firstLineIndent: 36 },
    );
    pdf.flow(
      [
        { check: reason === 'official' },
        ' ไปราชการ เรื่อง',
        { value: reason === 'official' ? v('topic') : null, min: 200 },
        'ณ',
        { value: reason === 'official' ? v('place') : null, min: 170 },
        ...period(reason === 'official'),
      ],
      { indent: 36 },
    );
    pdf.flow(['หรือ ', { check: reason === 'leave' }, ' ลาราชการ', ...period(reason === 'leave')], { indent: 36 });
    pdf.text('จึงขอแลกเปลี่ยนคาบสอน ดังรายการต่อไปนี้', { after: 4 });
    pdf.table(
      [
        { header: 'รายวิชา', width: 10 },
        { header: 'วัน/เดือน/ปี\nที่มอบ', width: 9, align: 'center' },
        { header: 'คาบที่/\nช.ม.ที่', width: 6, align: 'center' },
        { header: 'ชั้น', width: 5, align: 'center' },
        { header: 'สถานที่', width: 7.5 },
        { header: 'รายวิชา', width: 10 },
        { header: 'วัน/เดือน/ปี\nที่ปฏิบัติ\nแทนกัน', width: 9, align: 'center' },
        { header: 'คาบที่/\nช.ม.ที่', width: 6, align: 'center' },
        { header: 'ชั้น', width: 5, align: 'center' },
        { header: 'สถานที่', width: 7.5 },
        { header: 'ชื่อครูผู้รับ\nแลกเปลี่ยน', width: 10.5 },
        { header: 'ผู้รับ\nแลกเปลี่ยน\nรับทราบ', width: 7.5 },
        { header: 'หมายเหตุ', width: 7 },
      ],
      exchanges.map((row) => [
        row.fromCourse ?? '',
        shortDate(row.fromDate),
        row.fromPeriod ?? '',
        row.fromClass ?? '',
        row.fromPlace ?? '',
        row.toCourse ?? '',
        shortDate(row.toDate),
        row.toPeriod ?? '',
        row.toClass ?? '',
        row.toPlace ?? '',
        row.partnerName ?? '',
        // ช่องรับทราบเว้นไว้ให้ผู้รับแลกเปลี่ยนลงชื่อบนเอกสารที่พิมพ์
        '',
        row.note ?? '',
      ]),
      {
        grid: true,
        size: 9.5,
        minRows: blankRows(exchanges, 3),
        groups: [
          { label: 'ผู้ขอแลกเปลี่ยน', span: 5 },
          { label: 'ผู้รับแลกเปลี่ยน', span: 5 },
          { label: '', span: 3 },
        ],
      },
    );
    pdf.space(8);
    pdf.text('กรณีมีภาระงานที่นอกเหนือจากคาบสอน', { bold: true, after: 2 });
    pdf.table(
      [
        { header: 'ที่', width: 6, align: 'center' },
        { header: 'ภาระงานที่ได้รับมอบ', width: 36 },
        { header: 'ผู้ปฏิบัติหน้าที่แทน', width: 24 },
        { header: 'ลายมือชื่อรับทราบ\nของผู้ปฏิบัติหน้าที่แทน', width: 20 },
        { header: 'หมายเหตุ', width: 14 },
      ],
      duties.map((row, index) => [String(index + 1), row.duty ?? '', row.substitute ?? '', '', row.note ?? '']),
      { grid: true, size: 10, minRows: blankRows(duties, 2) },
    );
    pdf.space(8);

    const approved = deputy.decision === 'approved';
    pdf.columns(
      [
        (column) => {
          column.space(18);
          column.signature({ suffix: 'ผู้ขอแลกเปลี่ยน', name: v('requesterName'), date: true, size: 10.5 });
        },
        (column) => {
          column.text('ความเห็นของหัวหน้ากลุ่มสาระการเรียนรู้', { size: 10.5, bold: true, after: 1 });
          column.flow(
            [
              'ได้ตรวจสอบการแลกคาบสอนของ',
              { value: v('requesterName'), min: 90 },
              'ดำเนินการแล้ว ข้อมูลถูกต้อง สมควรให้ไปราชการได้',
            ],
            { size: 10.5 },
          );
          signerBlock(column, departmentHead, { role: 'หัวหน้ากลุ่มสาระการเรียนรู้', date: true, size: 10.5 });
        },
        (column) => {
          column.text(`ความเห็นของ${DEPUTY}`, { size: 10.5, bold: true, after: 1 });
          column.flow([{ check: approved && exchanges.length > 0 }, ' สมควรอนุญาตให้แลกเปลี่ยนคาบสอนได้'], { size: 10.5 });
          column.flow([{ check: approved && duties.length > 0 }, ' สมควรอนุญาตให้มอบหมายงานได้'], { size: 10.5 });
          column.flow(
            [
              { check: deputy.decision === 'rejected' || deputy.decision === 'returned' },
              ' ',
              { value: approved ? null : deputy.comment, min: 110 },
            ],
            { size: 10.5 },
          );
          signerBlock(column, deputy, { role: DEPUTY, date: true, size: 10.5 });
        },
        (column) => {
          column.flow([{ check: director.decision === 'approved' }, ' อนุญาต'], { size: 10.5 });
          column.flow(
            [
              { check: director.decision === 'rejected' || director.decision === 'returned' },
              ' ',
              { value: director.decision === 'approved' ? null : director.comment, min: 110 },
            ],
            { size: 10.5 },
          );
          column.space(17);
          signerBlock(column, director, { role: DIRECTOR, date: true, size: 10.5 });
        },
      ],
      { border: true, gap: 8, padding: 7, height: 200 },
    );
  },
};

// ── วก.2 บันทึกข้อความ ขออนุญาตไปราชการ / พานักเรียนไปนอกสถานศึกษา ──────────────────

export const wk02: FormRenderer = {
  render(pdf, context) {
    const { data, v, n, has } = context;
    const { departmentHead, deputy, director } = data.signers;
    const purpose = v('purpose');

    memoHeader(pdf, context, {
      no: v('memoNo'),
      date: v('memoDate'),
      subject: [
        { check: purpose === 'official' },
        ' ขออนุญาตไปราชการ    ',
        { check: purpose === 'students' },
        ' ขออนุญาตพานักเรียนไปนอกสถานศึกษา',
      ],
    });
    pdf.flow(
      [
        'ด้วยข้าพเจ้า',
        { value: v('requesterName'), min: 170 },
        'ตำแหน่ง',
        { value: v('position'), min: 110 },
        'พร้อมด้วยครู',
        { value: n('teacherCount'), min: 30 },
        'คน ได้แก่',
        { value: v('teacherNames'), min: 250 },
        'ขออนุญาต ',
        { check: purpose === 'official' },
        ' ไปราชการ  ',
        { check: purpose === 'students' },
        ' พานักเรียน',
        { value: purpose === 'students' ? n('studentCount') : null, min: 34 },
        'คน ร่วมกิจกรรม',
        { value: v('activity'), min: 220 },
        'ของ',
        { value: v('organizer'), min: 170 },
        'ณ',
        { value: v('place'), min: 170 },
        'จังหวัด',
        { value: v('province'), min: 90 },
        'ในระหว่าง',
        ...dateFields(v('startDate'), { weekday: true }),
        'ถึง',
        ...dateFields(v('endDate'), { weekday: true }),
        'ตั้งแต่เวลา',
        { value: thaiClock(v('startTime')), min: 40 },
        'น. ถึงเวลา',
        { value: thaiClock(v('endTime')), min: 40 },
        'น. โดยพาหนะ',
        { value: v('vehicle'), min: 120 },
        'เดินทางตามเส้นทาง',
        { value: v('route'), min: 220, fill: true },
      ],
      { firstLineIndent: 36, after: 2 },
    );
    pdf.text(
      'การไปครั้งนี้ได้ปฏิบัติตามระเบียบกระทรวงศึกษาธิการว่าด้วยการพานักเรียนและนักศึกษาไปนอกสถานที่ โดยมีเอกสารแนบดังนี้',
      { firstLineIndent: 36, after: 2 },
    );
    // แบบของโรงเรียนจัดรายการเอกสารแนบเป็นสองคอลัมน์
    const attachments = optionsOf('wk02', 'attachments');
    pdf.columns(
      [
        (column) => {
          checkLines(column, attachments.slice(0, 2), (value) => has('attachments', value), 24);
          column.text('เอกสารกรณีใช้รถรับจ้าง', { size: 10.5, bold: true, indent: 24 });
          column.text('ประเภทไม่ค้างคืน', { size: 10.5, indent: 24 });
          checkLines(column, optionsOf('wk02', 'hireDay'), (value) => has('hireDay', value), 36);
        },
        (column) => {
          checkLines(column, attachments.slice(2), (value) => has('attachments', value));
          column.text('ประเภทค้างคืน', { size: 10.5 });
          checkLines(column, optionsOf('wk02', 'hireOvernight'), (value) => has('hireOvernight', value), 12);
        },
      ],
      { gap: 10, height: 160 },
    );
    pdf.space(2);
    pdf.text('จึงเรียนมาเพื่อโปรดพิจารณา', { firstLineIndent: 36 });
    pdf.columns(
      [
        (column) => column.signature({ suffix: 'ผู้ขออนุญาต', name: v('requesterName') }),
        (column) =>
          column.signature({ name: departmentHead.name, role: `หัวหน้ากลุ่มสาระ/งาน ${v('unitName')}`.trim() }),
      ],
      { gap: 12, height: 80 },
    );
    decisionLine(pdf, departmentHead);
    pdf.space(6);
    pdf.columns(
      [
        (column) => {
          column.text('ดำเนินการถูกต้องตามระเบียบสมควรอนุญาต', { size: 11, align: 'center' });
          signerBlock(column, deputy, { role: DEPUTY });
        },
        (column) => {
          column.flow(
            [
              { check: director.decision === 'approved' },
              ' อนุญาต      ',
              { check: director.decision === 'rejected' },
              ' ไม่อนุญาต',
            ],
            { size: 11, align: 'center' },
          );
          signerBlock(column, director, { role: DIRECTOR });
        },
      ],
      { border: true, gap: 12, height: 108 },
    );
  },
};

/** บันทึกผลของหัวหน้ากลุ่มสาระฯ ใต้ช่องลงชื่อคู่ (จัดไว้ครึ่งขวาใต้ชื่อของหัวหน้า) */
function decisionLine(pdf: PdfBuilder, signer: Parameters<typeof decisionNote>[1]): void {
  if (!signer.decidedAt) return;
  pdf.columns([() => undefined, (column) => decisionNote(column, signer)], { gap: 12, height: 18 });
}

// ── วก.4 บัญชีรายชื่อครู และนักเรียนที่ร่วมกิจกรรม ─────────────────────────────────

export const wk04: FormRenderer = {
  render(pdf, { data, v, rows }) {
    const { departmentHead, deputy, director } = data.signers;
    const members = rows('members');

    pdf.tag('วก.4');
    pdf.text('บัญชีรายชื่อครู และนักเรียนที่ร่วมกิจกรรม', { size: 15, bold: true, align: 'center', after: 6 });
    pdf.flow([
      'อ้างถึงคำสั่ง/หนังสือราชการที่',
      { value: v('refNo'), min: 130 },
      'เรื่อง',
      { value: v('refSubject'), min: 170, fill: true },
    ]);
    pdf.flow(['โครงการ/กิจกรรม', { value: v('activity'), min: 210 }, 'ณ', { value: v('place'), min: 160, fill: true }]);
    pdf.flow(
      [
        'ระหว่าง',
        ...dateFields(v('startDate')),
        'ถึง',
        ...dateFields(v('endDate')),
        'ตั้งแต่เวลา',
        { value: thaiClock(v('startTime')), min: 44 },
        'ถึงเวลา',
        { value: thaiClock(v('endTime')), min: 44 },
      ],
      { after: 6 },
    );
    pdf.table(
      [
        { header: 'เลขที่', width: 8, align: 'center' },
        { header: 'ชื่อ - สกุล', width: 38 },
        { header: 'ตำแหน่ง/นักเรียนชั้น', width: 22 },
        { header: 'ค่าเบี้ยเลี้ยง (ถ้ามี)', width: 15, align: 'right' },
        { header: 'หมายเหตุ', width: 17 },
      ],
      members.map((row, index) => [
        String(index + 1),
        row.name ?? '',
        row.role ?? '',
        row.allowance ?? '',
        row.note ?? '',
      ]),
      { grid: true, size: 10.5, minRows: blankRows(members, 8) },
    );
    pdf.space(6);
    pdf.columns(
      [
        (column) => column.signature({ suffix: 'ครูผู้ควบคุม', name: v('controllerName') }),
        (column) => signerBlock(column, departmentHead, { suffix: 'หัวหน้ากลุ่มสาระ/งาน' }),
      ],
      { gap: 12, height: 80 },
    );
    pdf.space(8);
    pdf.columns(
      [
        (column) => {
          column.text('เห็นชอบ', { size: 11.5, bold: true, align: 'center' });
          signerBlock(column, deputy, { role: DEPUTY, date: true });
        },
        (column) => {
          column.text('อนุญาต', { size: 11.5, bold: true, align: 'center' });
          signerBlock(column, director, { role: DIRECTOR, date: true });
        },
      ],
      { border: true, gap: 12, height: 140 },
    );
  },
};

// ── วก.5 หนังสือถึงผู้ปกครอง การพานักเรียนไปนอกสถานศึกษา ───────────────────────────

const FOODS = ['หมู', 'ไก่', 'เนื้อวัว', 'ปลา', 'อาหารทะเล'];

export const wk05: FormRenderer = {
  render(pdf, { data, v, n }) {
    const { schoolName, schoolAddress, signers } = data;
    const subject = 'การพานักเรียนไปนอกสถานศึกษา';

    // ── ส่วนที่ 1 หนังสือถึงผู้ปกครอง (พื้นที่ตราครุฑกลางหัวกระดาษเว้นว่างไว้) ──
    pdf.tag('วก.5');
    pdf.space(44);
    pdf.columns(
      [
        (column) => column.flow([{ bold: 'ที่' }, '  ', { value: v('letterNo'), min: 130 }]),
        (column) => {
          column.text(schoolName);
          // ระบบไม่สมมติที่อยู่ของโรงเรียน — พิมพ์เมื่อผู้ดูแลตั้งค่าไว้ มิฉะนั้นเว้นให้กรอก
          column.filled(schoolAddress, 1);
        },
      ],
      { gap: 70, height: 50 },
    );
    pdf.columns([() => undefined, (column) => column.flow([{ value: longDate(v('letterDate')), min: 170 }])], {
      gap: 0,
      height: 24,
    });
    pdf.space(4);
    pdf.flow([{ bold: 'เรื่อง' }, `  ${subject}`]);
    pdf.flow([{ bold: 'เรียน' }, '  ผู้ปกครองนักเรียน'], { after: 6 });
    pdf.flow(
      [
        `ด้วย${schoolName} มีความประสงค์จะขออนุญาตนำ (ด.ช.,ด.ญ.,นาย,น.ส.)`,
        // ชื่อนักเรียนเว้นไว้ให้เขียนบนฉบับที่แจกแต่ละคน (ระบบไม่ผูกรายชื่อนักเรียนกับหนังสือฉบับนี้)
        { value: null, min: 190 },
        'ไปศึกษานอกสถานศึกษา เพื่อ',
        { value: v('purpose'), min: 220 },
        ...dateFields(v('activityDate')),
        'ณ',
        { value: v('place'), min: 170 },
        'จังหวัด',
        { value: v('province'), min: 90 },
        'ในการไปครั้งนี้มีนักเรียน จำนวน',
        { value: n('studentCount'), min: 34 },
        'คน มีครู',
        { value: n('teacherCount'), min: 30 },
        'คน โดยมี',
        { value: v('controllerName'), min: 170 },
        'หมายเลขโทรศัพท์',
        { value: v('controllerPhone'), min: 90 },
        'เป็นผู้ควบคุม เริ่มออกเดินทาง',
        ...dateFields(v('departDate')),
        'เวลา',
        { value: thaiClock(v('departTime')), min: 40 },
        'น. และจะไปตามเส้นทาง',
        { value: v('route'), min: 220 },
        '(กรณีพักค้างนอกสถานที่) จะพักค้างที่',
        { value: v('lodging'), min: 200 },
        'กลับถึงสถานศึกษา ใน',
        ...dateFields(v('returnDate')),
        'เวลา',
        { value: thaiClock(v('returnTime')), min: 40 },
        'น.',
      ],
      { firstLineIndent: 36, after: 4 },
    );
    pdf.flow(['จึงเรียนมาเพื่อขออนุญาตนำนักเรียนไป', { value: v('purpose'), min: 200 }, 'ในครั้งนี้'], {
      firstLineIndent: 36,
      after: 10,
    });
    pdf.columns(
      [
        () => undefined,
        (column) => {
          column.text('ขอแสดงความนับถือ', { align: 'center' });
          column.signature({ bare: true, name: signers.director.name, role: `ผู้อำนวยการ${schoolName}` });
        },
      ],
      { gap: 0, height: 120 },
    );

    // ── ส่วนที่ 2 แบบตอบรับ และส่วนที่ 3 ประวัตินักเรียน (ผู้ปกครองกรอกด้วยมือ — ระบบไม่จัดเก็บ) ──
    pdf.newPage();
    pdf.text('แบบตอบรับ อนุญาตนักเรียนร่วมกิจกรรม', { size: 14, bold: true, align: 'center', after: 2 });
    pdf.flow(['กิจกรรม', { value: v('purpose'), min: 320 }], { align: 'center', after: 4 });
    pdf.flow(
      [
        'ข้าพเจ้า (นาย/นาง/น.ส.)',
        { value: null, min: 200 },
        'เป็นผู้ปกครองของ (ด.ช.,ด.ญ.,นาย,น.ส.)',
        { value: null, min: 200 },
        'นักเรียนชั้นมัธยมศึกษาปีที่',
        { value: null, min: 30 },
        '/',
        { value: null, min: 30 },
        'ได้รับทราบหนังสือของโรงเรียน เรื่อง',
        { value: subject },
        'ที่',
        { value: v('letterNo'), min: 110 },
        'ลงวันที่',
        { value: longDate(v('letterDate')), min: 120 },
        'แล้ว และได้พิจารณาแล้ว  ',
        { check: false },
        ' อนุญาต  ',
        { check: false },
        ' ไม่อนุญาต  ให้นักเรียนในปกครองของข้าพเจ้าร่วมกิจกรรมดังกล่าว',
      ],
      { firstLineIndent: 36 },
    );
    rightSignature(pdf, { suffix: 'ผู้ปกครอง' }, 60);
    pdf.space(4);
    pdf.flow(
      [
        { bold: 'หมายเหตุ' },
        '  ส่งใบตอบรับคืนที่ คุณครู',
        { value: v('replyTo'), min: 150 },
        'กลุ่มสาระ',
        { value: v('replyDepartment'), min: 90, fill: true },
      ],
      { size: 10.5 },
    );
    pdf.space(10);
    pdf.rule();
    pdf.text('ประวัตินักเรียน', { size: 14, bold: true, align: 'center', after: 4 });
    // ช่องสุดท้ายของแต่ละบรรทัดยาวจนสุดขอบขวาตามแบบกระดาษ
    const blank = (min: number): Inline => ({ value: null, min });
    const rest = (min = 40): Inline => ({ value: null, min, fill: true });
    pdf.flow(['๑  ชื่อ', blank(150), 'สกุล', blank(150), 'ชื่อเล่น', rest()]);
    pdf.flow(['๒  วัน/เดือน/ปีเกิด', blank(86), 'อายุ', blank(32), 'เพศ', blank(40), 'ศาสนา', blank(52), 'กรุ๊ปเลือด', rest(24)]);
    pdf.flow(['๓  ที่อยู่ปัจจุบัน', rest(300)]);
    pdf.flow(['โทรศัพท์บ้าน', blank(150), 'โทรศัพท์มือถือ', rest()], { indent: 17 });
    pdf.flow(['๔  ชื่อ–สกุล บิดา', blank(190), 'โทรศัพท์มือถือ', rest()]);
    pdf.flow(['๕  ชื่อ–สกุล มารดา', blank(183), 'โทรศัพท์มือถือ', rest()]);
    pdf.flow(['๖  โรคประจำตัว', blank(170), 'ประวัติแพ้ยา', rest()]);
    pdf.flow([
      '๗  อาหารที่รับประทานไม่ได้/แพ้  ',
      ...FOODS.flatMap((food): Inline[] => [{ check: false }, ` ${food}  `]),
      'อื่น ๆ คือ',
      rest(24),
    ]);
    pdf.flow(['๘  ว่ายน้ำ  ', { check: false }, ' เป็น   ', { check: false }, ' ไม่เป็น']);
    pdf.flow(['๙  ในกรณีเร่งด่วนให้ติดต่อ', rest(200)]);
    rightSignature(pdf, { suffix: 'ผู้ปกครอง' }, 60);
  },
};

// ── วก.7 บันทึกข้อความ ขออนุญาตส่งนักเรียนเข้าร่วมการแข่งขัน และอนุมัติงบประมาณ ──────────

export const wk07: FormRenderer = {
  render(pdf, context) {
    const { data, v, n } = context;
    const { deputy } = data.signers;

    memoHeader(pdf, context, {
      no: v('memoNo'),
      date: v('memoDate'),
      subject: ['ขออนุญาตส่งนักเรียนเข้าร่วมการแข่งขัน', { value: v('competition'), min: 150 }, 'และอนุมัติงบประมาณ'],
    });
    pdf.flow(['ด้วย งาน/กลุ่มสาระ', { value: v('unitName'), min: 180 }, 'มีความประสงค์ส่งนักเรียนเข้าร่วมการแข่งขัน'], {
      firstLineIndent: 36,
    });
    pdf.filled(v('details'), 4, { indent: 0, firstLineIndent: 36 });
    pdf.flow(
      [
        'จึงขออนุญาตส่งนักเรียนเข้าแข่งขัน และขอใช้งบประมาณในการดำเนินการจำนวน',
        { value: n('budgetAmount', 2), min: 70 },
        'บาท (',
        { value: bahtText(v('budgetAmount')), min: 150 },
        ') ตามแผนปฏิบัติการกิจกรรมการส่งเสริมและสนับสนุนให้นักเรียนแสดงออกซึ่งความสามารถเพื่อพัฒนาศักยภาพของตน ' +
          '(เงินรายได้สถานศึกษา) โดยมีรายละเอียด ดังนี้',
      ],
      { firstLineIndent: 36 },
    );
    pdf.filled(v('budgetDetails'), 3, { firstLineIndent: 36 });
    pdf.text('จึงเรียนมาเพื่อโปรดพิจารณาอนุญาตและอนุมัติงบประมาณในการดำเนินการ', { firstLineIndent: 36 });
    rightSignature(pdf, { name: v('requesterName'), role: `ตำแหน่ง ${v('position') || '..............................'}` });
    pdf.space(8);
    pdf.columns(
      [
        (column) => {
          column.flow([{ check: deputy.decision === 'approved' }, ' เห็นสมควรให้ดำเนินการ'], { size: 11 });
          column.flow(
            [
              { check: deputy.decision === 'returned' },
              ' เห็นสมควรปรับปรุง/เปลี่ยนแปลง',
              { value: deputy.decision === 'returned' ? deputy.comment : null, min: 150 },
            ],
            { size: 11 },
          );
          signerBlock(column, deputy, { role: DEPUTY });
        },
        (column) => {
          // ช่องของกลุ่มบริหารงบประมาณลงนามบนเอกสารที่พิมพ์ — ระบบนี้ไม่มีระบบงบประมาณ จึงไม่กรอกแทน
          column.flow([{ check: false }, ' เห็นควรให้ใช้งบประมาณในการดำเนินการ'], { size: 11 });
          column.flow(['จำนวนเงิน', { value: null, min: 110 }, 'บาท'], { size: 11, indent: 14 });
          column.signature({ role: 'รองผู้อำนวยการกลุ่มบริหารงบประมาณ' });
        },
      ],
      { border: true, gap: 12, height: 150 },
    );
  },
};
