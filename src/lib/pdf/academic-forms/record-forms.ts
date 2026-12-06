/**
 * ตัวจัดหน้าของแบบกลุ่ม “บันทึกและติดตาม”: วก.8 วก.9 วก.11
 * ถ้อยคำและลำดับช่องตามแบบของโรงเรียน (docs/ACADEMIC_FORMS.md)
 */
import 'server-only';
import { formatDecimal, fromScaled, sumScaled, toScaled } from '@/lib/utils/decimal';
import { blankRows, shortDate, signerBlock, type FormRenderer } from './shared';

const DEPUTY = 'รองผู้อำนวยการกลุ่มบริหารวิชาการ';
const DIRECTOR = 'ผู้อำนวยการโรงเรียน';

/** ชั่วโมงสอนเก็บทศนิยม 1 ตำแหน่ง */
const HOUR_SCALE = 1;
const hours = (value: string | undefined) => (value ? formatDecimal(value, HOUR_SCALE) : '');
const hoursTotal = (scaled: number | null) => (scaled === null ? '' : fromScaled(scaled, HOUR_SCALE));

// ── วก.8 แบบแสดงข้อมูลรายวิชา ───────────────────────────────────────────────────

export const wk08: FormRenderer = {
  landscape: true,
  render(pdf, { data, v, rows }) {
    const courses = rows('courses');
    /** รวมจำนวนชั่วโมงของรายวิชา: ใช้ค่าที่กรอก ถ้าเว้นไว้คิดจาก ชั่วโมง/สัปดาห์ × จำนวนห้องเรียน */
    const courseTotal = (row: Record<string, string>): number | null => {
      const typed = toScaled(row.totalHours, HOUR_SCALE);
      if (typed !== null) return typed;
      const perWeek = toScaled(row.hoursPerWeek, HOUR_SCALE);
      const rooms = toScaled(row.rooms, 0);
      return perWeek === null || rooms === null ? null : perWeek * rooms;
    };
    const totals = courses.map(courseTotal);
    const activity = toScaled(v('activityHours'), HOUR_SCALE);
    const known = [...totals, activity].filter((value): value is number => value !== null);
    const grandTotal = known.length > 0 ? known.reduce((sum, value) => sum + value, 0) : null;
    const column = (key: string) => hoursTotal(sumScaled(courses.map((row) => row[key]), HOUR_SCALE));

    pdf.tag('วก.8');
    pdf.text(data.schoolName, { size: 13, bold: true, align: 'center' });
    pdf.flow([{ bold: 'แบบแสดงข้อมูลรายวิชา' }, '  กลุ่มสาระการเรียนรู้/งาน', { value: v('unitName'), min: 220 }], {
      size: 13,
      align: 'center',
    });
    pdf.flow(['ภาคเรียนที่', { value: v('semester'), min: 30 }, 'ปีการศึกษา', { value: v('academicYear'), min: 50 }], {
      align: 'center',
      after: 6,
    });
    pdf.table(
      [
        { header: 'ที่', width: 4, align: 'center' },
        { header: 'ระดับชั้น', width: 7, align: 'center' },
        { header: 'รหัสวิชา', width: 8, align: 'center' },
        { header: 'รายวิชา', width: 20 },
        { header: 'ชั่วโมง/สัปดาห์', width: 7, align: 'center' },
        { header: 'จำนวนห้องเรียน', width: 7, align: 'center' },
        { header: 'รวมจำนวนชั่วโมง', width: 8, align: 'center' },
        { header: 'จำนวนชั่วโมงครูไทยสอนจริง', width: 9, align: 'center' },
        { header: 'จำนวนชั่วโมงครูไทยสังเกตการสอน', width: 10, align: 'center' },
        { header: 'จำนวนชั่วโมงครูต่างชาติสอน', width: 9, align: 'center' },
        { header: 'ห้องเรียนที่เกี่ยวข้อง', width: 11 },
      ],
      courses.map((row, index) => [
        String(index + 1),
        row.level ?? '',
        row.code ?? '',
        row.name ?? '',
        hours(row.hoursPerWeek),
        hours(row.rooms),
        hoursTotal(totals[index] ?? null),
        hours(row.thaiTeach),
        hours(row.thaiObserve),
        hours(row.foreignTeach),
        row.relatedRooms ?? '',
      ]),
      {
        grid: true,
        size: 9.5,
        minRows: blankRows(courses, 5),
        groups: [
          { label: '', span: 7 },
          { label: 'เฉพาะกลุ่มสาระฯ ที่มีครูต่างชาติสอนร่วม', span: 4 },
        ],
        footer: [
          [
            {
              text: 'จำนวนชั่วโมงกิจกรรมพัฒนาผู้เรียน (จำนวนครู x 3 ไม่รวมชั่วโมงแนะแนว)',
              span: 6,
              align: 'right',
              bold: false,
            },
            { text: hoursTotal(activity), align: 'center', bold: false },
            { text: '', span: 4 },
          ],
          [
            { text: 'รวม', span: 6, align: 'right' },
            { text: hoursTotal(grandTotal), align: 'center' },
            { text: column('thaiTeach'), align: 'center' },
            { text: column('thaiObserve'), align: 'center' },
            { text: column('foreignTeach'), align: 'center' },
            { text: '' },
          ],
        ],
      },
    );
  },
};

// ── วก.9 แบบบันทึกการสอนแทน ─────────────────────────────────────────────────────

export const wk09: FormRenderer = {
  landscape: true,
  render(pdf, { data, v, rows, label }) {
    const { departmentHead, deputy, director } = data.signers;
    const entries = rows('entries');

    pdf.tag('วก.9');
    pdf.text('แบบบันทึกการสอนแทน', { size: 15, bold: true, align: 'center', after: 2 });
    pdf.flow(
      [
        'กลุ่มสาระการเรียนรู้/งาน',
        { value: v('unitName'), min: 220 },
        'เดือน',
        { value: label('month'), min: 90 },
        'พ.ศ.',
        { value: v('year'), min: 50 },
      ],
      { align: 'center', after: 6 },
    );
    pdf.table(
      [
        { header: 'วันที่สอนแทน', width: 11, align: 'center' },
        { header: 'รายชื่อครู', width: 20 },
        { header: 'รหัสวิชา', width: 9, align: 'center' },
        { header: 'ระดับชั้น', width: 8, align: 'center' },
        { header: 'คาบที่สอน', width: 8, align: 'center' },
        { header: 'ห้อง', width: 8, align: 'center' },
        { header: 'รายชื่อครูที่เข้าสอนแทน', width: 20 },
        { header: 'ลายมือชื่อ', width: 16 },
      ],
      entries.map((row) => [
        shortDate(row.date),
        row.teacher ?? '',
        row.courseCode ?? '',
        row.level ?? '',
        row.period ?? '',
        row.room ?? '',
        row.substitute ?? '',
        // ครูที่เข้าสอนแทนลงชื่อบนเอกสารที่พิมพ์
        '',
      ]),
      { grid: true, size: 10.5, minRows: blankRows(entries, 6) },
    );
    pdf.space(10);
    pdf.columns(
      [
        (column) => signerBlock(column, departmentHead, { role: 'หัวหน้ากลุ่มสาระฯ/งาน' }),
        (column) => signerBlock(column, deputy, { role: DEPUTY }),
        (column) => signerBlock(column, director, { role: DIRECTOR }),
      ],
      { gap: 12, height: 96 },
    );
  },
};

// ── วก.11 แบบติดตามการบันทึกสมุดบันทึกการสอน ─────────────────────────────────────

export const wk11: FormRenderer = {
  render(pdf, { v, rows }) {
    const entries = rows('entries');

    pdf.tag('วก.11');
    pdf.text('แบบติดตามการบันทึกสมุดบันทึกการสอน', { size: 15, bold: true, align: 'center', after: 2 });
    pdf.flow(['กลุ่มสาระการเรียนรู้/งาน', { value: v('unitName'), min: 240 }], { align: 'center', after: 6 });
    pdf.table(
      [
        { header: 'รายชื่อครู\nที่ไม่บันทึกการสอน', width: 23 },
        { header: 'วัน เดือน ปี\nที่ไม่บันทึกการสอน', width: 20, align: 'center' },
        { header: 'ชั้น/ห้อง', width: 9, align: 'center' },
        { header: 'รหัสวิชา', width: 10, align: 'center' },
        { header: 'เหตุผล\nที่ไม่บันทึกการสอน', width: 23 },
        { header: 'ลายมือชื่อ', width: 15 },
      ],
      entries.map((row) => [
        row.teacher ?? '',
        shortDate(row.date),
        row.classroom ?? '',
        row.courseCode ?? '',
        row.reason ?? '',
        // ครูลงชื่อรับทราบบนเอกสารที่พิมพ์
        '',
      ]),
      { grid: true, size: 10.5, minRows: blankRows(entries, 8) },
    );
    pdf.space(10);
    pdf.columns(
      [
        () => undefined,
        (column) =>
          column.signature({
            name: v('headName'),
            role: `หัวหน้ากลุ่มสาระการเรียนรู้/งาน\n${v('unitName')}`,
          }),
      ],
      { gap: 0, height: 96 },
    );
  },
};
