/**
 * วก.9 แบบบันทึกการสอนแทน
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวตั้ง, TH SarabunPSK 16 pt)
 */
import 'server-only';
import { f, t, tc, type FormSheet } from '../form-sheet';
import { named, shortDate, type FormRenderer } from './shared';

const XS = [14.2, 72.02, 212.08, 270.68, 306.7, 351.7, 392.13, 504.75, 581.18];
/** เส้นของแถวในแบบ: ขอบบนของแถวแรก … ขอบล่างของแถวที่ 22 */
const YS = [
  157.63, 176.25, 194.85, 213.25, 231.85, 250.45, 269.05, 287.68, 306.28, 324.88, 343.48, 362.08, 380.68, 399.1, 417.7,
  436.3, 454.9, 473.5, 492.1, 510.73, 529.33, 547.93, 566.33,
];

/** หัวตาราง (พิมพ์ซ้ำเมื่อรายการยาวข้ามหน้า) */
function tableHeader(s: FormSheet): void {
  s.hline(120.83, 14, 581.38, 0.4);
  s.vlines(XS, 121.22, 157.63, 0.4);
  s.line(
    135.22,
    t(33, 'วันที่', undefined, true),
    t(276.48, 'ระดับ', undefined, true),
    t(319.7, 'คาบ', undefined, true),
    t(427.52, 'รายชื่อครู', undefined, true),
  );
  s.line(
    144.22,
    t(121.45, 'รายชื่อครู', undefined, true),
    t(222.88, 'รหัสวิชา', undefined, true),
    t(362.72, 'ห้อง', undefined, true),
    t(520.98, 'ลายมือชื่อ', undefined, true),
  );
  s.line(
    153.22,
    t(23, 'สอนแทน', undefined, true),
    t(281.9, 'ชั้น', undefined, true),
    t(315.9, 'ที่สอน', undefined, true),
    t(417.13, 'ที่เข้าสอนแทน', undefined, true),
  );
}

export const wk09: FormRenderer = (s, { data, v, rows, label }) => {
  const { departmentHead, deputy, director } = data.signers;
  const heading = (pattern: string) => ({ size: 18, leaderBold: true, bold: true, pattern }) as const;

  s.frame({ header: (sheet) => sheet.line(25.2, t(555.58, 'วก.9', 14, true)) });
  s.line(65.22, t(238.88, 'แบบบันทึกการสอนแทน', 18, true));
  s.line(85.63, t(132.85, 'กลุ่มสาระการเรียนรู้/งาน', 18, true), f(253.88, 462.21, v('unitName'), heading('…23')));
  s.line(
    106.03,
    t(190.45, 'เดือน', 18, true),
    f(220.28, 341.28, label('month'), heading('…13.1')),
    t(345.5, 'พ.ศ.', 18, true),
    f(371.72, 405.18, v('year'), heading('…3.2')),
  );

  // ตารางบันทึก: ช่องลายมือชื่อเว้นไว้ให้ครูที่เข้าสอนแทนลงชื่อบนเอกสารที่พิมพ์
  tableHeader(s);
  s.table({
    xs: XS,
    ys: YS,
    rows: rows('entries').map((row) => [
      shortDate(row.date),
      row.teacher,
      row.courseCode,
      row.level,
      row.period,
      row.room,
      row.substitute,
      '',
    ]),
    align: ['center', 'left', 'center', 'center', 'center', 'center', 'left', 'left'],
    nowrap: [true, false, true, true, true, true, false, false],
    lineWidth: 0.4,
    header: { top: 120.83, draw: tableHeader },
  });

  // ช่องลงนาม (อยู่ด้วยกันในหน้าเดียว) — เส้นลงชื่อเว้นว่างให้ลงนามจริง
  s.keep(578, 720);
  s.line(593.13, t(27, 'ลงชื่อ'), f(53.43, 242.83), t(360.13, 'ลงชื่อ'), f(386.56, 575.75));
  named(s, 611.33, 57.47, 239.03, departmentHead.name);
  s.name(611.33, 473.08, deputy.name, 103);
  s.line(
    629.35,
    t(27, 'หัวหน้ากลุ่มสาระฯ/งาน'),
    f(125.51, 244.58, v('unitName')),
    t(397.93, 'รองผู้อำนวยการกลุ่มบริหารวิชาการ'),
  );
  s.line(677.95, t(211.48, 'ลงชื่อ'), f(237.91, 427.26));
  s.name(695.95, 321.03, director.name, 76);
  s.line(714.15, tc(315.14, `ผู้อำนวยการ${data.schoolName}`));
};
