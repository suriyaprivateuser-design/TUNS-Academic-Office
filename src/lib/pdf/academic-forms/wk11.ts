/**
 * วก.11 แบบติดตามการบันทึกสมุดบันทึกการสอน
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวนอน, TH SarabunPSK 16 pt)
 */
import 'server-only';
import { f, t, type FormSheet } from '../form-sheet';
import { nameOr, shortDate, type FormRenderer } from './shared';

const XS = [72.24, 279.05, 378.05, 414.05, 463.63, 679.66, 769.78];
/** เส้นของแถวในแบบ: ขอบบนของแถวแรก … ขอบล่างของแถวที่ 14 */
const YS = [138.38, 159.26, 180.05, 200.93, 221.81, 242.57, 263.45, 284.35, 305.11, 325.99, 346.87, 367.63, 388.54, 409.42, 430.3];
const RULE = 0.48;

/** หัวตาราง (พิมพ์ซ้ำเมื่อรายการยาวข้ามหน้า) */
function tableHeader(s: FormSheet): void {
  s.hline(101.78, 72, 770.02, RULE);
  s.vlines(XS, 102.02, 138.38, RULE);
  s.line(116.06, t(303.29, 'วัน เดือน ปี', undefined, true), t(387.05, 'ชั้น/', undefined, true));
  s.line(
    125.18,
    t(114.14, 'รายชื่อครูที่ไม่บันทึกการสอน', undefined, true),
    t(420.41, 'รหัสวิชา', undefined, true),
    t(515.83, 'เหตุผลที่ไม่บันทึกการสอน', undefined, true),
    t(702.7, 'ลายมือชื่อ', undefined, true),
  );
  s.line(134.18, t(287.69, 'ที่ไม่บันทึกการสอน', undefined, true), t(386.81, 'ห้อง', undefined, true));
}

export const wk11: FormRenderer = (s, { v, rows }) => {
  s.frame({ landscape: true, size: 15.96, header: (sheet) => sheet.line(34.8, t(747.58, 'วก.11', 14.04)) });
  s.line(67.58, t(319.97, 'แบบติดตามการบันทึกสมุดบันทึกการสอน', 18, true));
  s.line(
    87.86,
    t(264.65, 'กลุ่มสาระการเรียนรู้/งาน', 18, true),
    f(385.43, 577.18, v('unitName'), { size: 18, leaderBold: true, bold: true }),
  );

  // ตารางติดตาม: ช่องลายมือชื่อเว้นไว้ให้ครูลงชื่อรับทราบบนเอกสารที่พิมพ์
  tableHeader(s);
  s.table({
    xs: XS,
    ys: YS,
    rows: rows('entries').map((row) => [row.teacher, shortDate(row.date), row.classroom, row.courseCode, row.reason, '']),
    align: ['left', 'center', 'center', 'center', 'left', 'left'],
    nowrap: [false, true, true, true, false, false],
    lineWidth: RULE,
    header: { top: 101.78, draw: tableHeader },
  });

  // ผู้ติดตาม — เส้นลงชื่อเว้นว่างให้ลงนามจริง
  s.keep(448, 505);
  s.line(462.7, t(322.85, 'ลงชื่อ', undefined, true), f(350.57, 518.85));
  nameOr(s, 480.82, 430.45, 152.3, v('headName'), [t(350.93, '('), f(353.93, 506.23), t(506.95, ')')]);
  s.line(498.84, t(279.53, 'หัวหน้ากลุ่มสาระการเรียนรู้/งาน', undefined, true), f(419.21, 563.65, v('unitName')));
};
