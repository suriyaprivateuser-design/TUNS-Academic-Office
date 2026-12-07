/**
 * วก.8 แบบแสดงข้อมูลรายวิชา
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวนอน, TH SarabunPSK 16 pt)
 */
import 'server-only';
import { formatDecimal, fromScaled, sumScaled, toScaled } from '@/lib/utils/decimal';
import { t, ts, u, w, type FormSheet } from '../form-sheet';
import { spread, type FormRenderer } from './shared';

const XS = [50.52, 76.44, 127.82, 176.9, 319.97, 384.29, 441.67, 498.43, 568.87, 653.38, 725.38, 791.5];
/** เส้นของแถวรายวิชาในแบบ: ขอบบนของแถวแรก … ขอบล่างของแถวที่ 14 */
const YS = [169.61, 188.21, 206.69, 225.29, 243.89, 262.49, 281.11, 299.71, 318.19, 336.79, 355.39, 373.99, 392.62, 411.22, 429.7];
const RULE = 0.48;

/** ชั่วโมงสอนเก็บทศนิยม 1 ตำแหน่ง */
const HOUR_SCALE = 1;
const hours = (value: string | undefined) => (value ? formatDecimal(value, HOUR_SCALE) : '');
const hoursTotal = (scaled: number | null) => (scaled === null ? '' : fromScaled(scaled, HOUR_SCALE));

/** หัวตาราง (พิมพ์ซ้ำเมื่อรายวิชายาวข้ามหน้า) */
function tableHeader(s: FormSheet): void {
  s.hline(117.02, 50.28, 791.74, RULE);
  s.vlines([50.52, 76.44, 127.82, 176.9, 319.97, 384.29, 441.67, 498.43, 791.5], 117.26, 169.61, RULE);
  s.line(131.42, ts(555.79, 733.92, 'เฉพาะกลุ่มสาระฯ ที่มีครูต่างชาติสอนร่วม', undefined, true));
  s.line(139.34, t(335.69, 'ชั่วโมง/', undefined, true), t(397.13, 'จำนวน', undefined, true));
  s.line(139.82, t(448.39, 'รวมจำนวน', 14.04, true));
  s.line(
    148.34,
    t(60, 'ที่', undefined, true),
    t(83.16, 'ระดับชั้น', undefined, true),
    t(133.94, 'รหัสวิชา', undefined, true),
    t(230.9, 'รายวิชา', undefined, true),
  );
  s.hline(135.62, 498.19, 791.74, RULE);
  s.vlines([568.87, 653.38, 725.38], 135.87, 169.61, RULE);
  s.line(
    149.54,
    t(511.15, 'จำนวนชั่วโมง', 12, true),
    t(588.55, 'จำนวนชั่วโมง', 12, true),
    t(666.82, 'จำนวนชั่วโมง', 12, true),
    t(740.74, 'ห้องเรียนที่', 12, true),
  );
  s.line(155.66, t(457.51, 'ชั่วโมง', 14.04, true));
  s.line(157.46, t(335.93, 'สัปดาห์', undefined, true), t(392.93, 'ห้องเรียน', undefined, true));
  s.line(
    163.13,
    t(509.23, 'ครูไทยสอนจริง', 12, true),
    t(576.19, 'ครูไทยสังเกตการสอน', 12, true),
    t(664.3, 'ครูต่างชาติสอน', 12, true),
    t(743.5, 'เกี่ยวข้อง', 12, true),
  );
}

export const wk08: FormRenderer = (s, { data, v, rows }) => {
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
  const filled = { leaderBold: true, bold: true } as const;
  const centered = { align: 'center' } as const;

  s.frame({ landscape: true, size: 15.96, header: (sheet) => sheet.line(49.56, t(751.54, 'วก.'), t(765.7, '8', 12)) });
  s.line(67.58, spread(s, 314.09, 527.68, data.schoolName, { bold: true, centered: true }));
  s.line(
    85.7,
    ts(233.66, 454.08, 'แบบแสดงข้อมูลรายวิชา กลุ่มสาระการเรียนรู้ /งาน', undefined, true),
    u(457.75, 608.19, v('unitName'), filled),
  );
  s.line(
    103.82,
    t(316.01, 'ภาคเรียนที่', undefined, true),
    u(367.01, 403.01, v('semester'), filled),
    t(406.61, 'ปีการศึกษา', undefined, true),
    u(459.67, 525.78, v('academicYear'), filled),
  );

  // ตารางรายวิชา: แถวว่างของแบบคงไว้ รายวิชาที่เกินได้แถวเพิ่มและขึ้นหน้าใหม่พร้อมหัวตาราง
  tableHeader(s);
  s.table({
    xs: XS,
    ys: YS,
    rows: courses.map((row, index) => [
      String(index + 1),
      row.level,
      row.code,
      row.name,
      hours(row.hoursPerWeek),
      hours(row.rooms),
      hoursTotal(totals[index] ?? null),
      hours(row.thaiTeach),
      hours(row.thaiObserve),
      hours(row.foreignTeach),
      row.relatedRooms,
    ]),
    align: ['center', 'center', 'center', 'left', 'center', 'center', 'center', 'center', 'center', 'center', 'left'],
    nowrap: [true, true, true, false, true, true, true, true, true, true, false],
    base: 14.4,
    lineWidth: RULE,
    header: { top: 117.02, draw: tableHeader },
  });

  // สองแถวท้ายตาราง: ชั่วโมงกิจกรรมพัฒนาผู้เรียน และผลรวม (ระบบคำนวณจากรายวิชาที่กรอก)
  s.keep(429.7, 467);
  s.hlines([448.3, 466.9], 50.28, 791.74, RULE);
  s.vlines([50.52, 441.67, 498.43, 568.87, 653.38, 725.38, 791.5], 429.7, 466.66, RULE);
  s.line(
    444.1,
    ts(83.28, 408.6, 'จำนวนชั่วโมงกิจกรรมพัฒนาผู้เรียน (จำนวนครู x 3 ไม่รวมชั่วโมงแนะแนว)', undefined, true),
    w(441.67, 498.43, hoursTotal(activity), centered),
  );
  s.line(
    462.7,
    t(237.02, 'รวม', undefined, true),
    w(441.67, 498.43, hoursTotal(grandTotal), { align: 'center', bold: true }),
    w(498.43, 568.87, column('thaiTeach'), { align: 'center', bold: true }),
    w(568.87, 653.38, column('thaiObserve'), { align: 'center', bold: true }),
    w(653.38, 725.38, column('foreignTeach'), { align: 'center', bold: true }),
  );
};
