/**
 * วก.4 บัญชีรายชื่อครู และนักเรียนที่ร่วมกิจกรรม
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวตั้ง, TH SarabunPSK 16 pt)
 */
import 'server-only';
import { signedDate, thaiClock } from '../form-parts';
import { c, f, t, tc, type FormSheet } from '../form-sheet';
import { dateParts, named, type FormRenderer } from './shared';

const MEMBER_XS = [85.23, 126.65, 324.7, 396.72, 468.75, 549.78];
/** เส้นของแถวในแบบ: ขอบบนของแถวแรก … ขอบล่างของแถวที่ 13 */
const MEMBER_YS = [255.85, 274.25, 292.88, 311.47, 330.08, 348.68, 367.28, 385.88, 404.5, 423.1, 441.7, 460.1, 478.7, 497.3];

/** หัวตารางรายชื่อ (พิมพ์ซ้ำเมื่อรายชื่อยาวข้ามหน้า) */
function memberHeader(s: FormSheet): void {
  s.hline(219.05, 85.03, 549.98, 0.4);
  s.vlines(MEMBER_XS, 219.45, 255.85, 0.4);
  s.line(233.45, t(340.7, 'ตำแหน่ง/'), t(408.92, 'ค่าเบี้ยเลี้ยง'));
  s.line(242.45, t(94.83, 'เลขที่'), t(205.08, 'ชื่อ - สกุล'), t(488.95, 'หมายเหตุ'));
  s.line(251.45, t(337.3, 'นักเรียนชั้น'), t(420.92, '(ถ้ามี)'));
}

const clock = (time: string) => (time ? `${thaiClock(time)} น.` : '');

export const wk04: FormRenderer = (s, { data, v, rows }) => {
  const { departmentHead, deputy, director } = data.signers;
  const start = dateParts(v('startDate'));
  const end = dateParts(v('endDate'));
  const deputyDate = signedDate(deputy);
  const directorDate = signedDate(director);
  const flow = { right: 535.33, indent: 85.03, pitch: 18.2 };

  s.frame({ header: (sheet) => sheet.line(43, t(522.17, 'วก. 4', 14)) });
  s.emblem('crest', 293.72, 54, 351.22, 111.5);
  s.line(127.22, t(220.28, 'บัญชีรายชื่อครู และนักเรียนที่ร่วมกิจกรรม', 18, true));
  s.flowLine(
    151.42,
    flow,
    t(85.03, 'อ้างถึงคำสั่ง/หนังสือราชการที่'),
    f(208.11, 254.83, v('refNo')),
    t(261.68, 'เรื่อง'),
    f(281.07, 535.33, v('refSubject'), { pattern: '.69 +0.44 .29' }),
  );
  s.flowLine(
    169.65,
    flow,
    t(85.03, 'โครงการ/กิจกรรม'),
    f(160.85, 365.65, v('activity')),
    t(365.66, 'ณ'),
    f(374.26, 534.94, v('place'), { label: 'ณ (สถานที่)' }),
  );
  s.line(
    187.65,
    t(85.03, 'ระหว่างวันที่'),
    f(136.85, 168.04, start.day),
    t(168.05, 'เดือน'),
    f(190.44, 242.43, start.month),
    t(242.25, 'พ.ศ.'),
    f(264.26, 308.45, start.year),
    t(311.9, 'ถึง วันที่'),
    f(345.08, 378.84, end.day),
    t(378.84, 'เดือน'),
    f(401.24, 468.73, end.month),
    t(468.73, 'พ.ศ.'),
    f(490.73, 534.96, end.year),
  );
  s.line(
    205.85,
    t(85.03, 'ตั้งแต่เวลา'),
    f(131.22, 183.15, clock(v('startTime'))),
    t(186.61, 'ถึงเวลา'),
    f(216.95, 274.07, clock(v('endTime'))),
  );

  // ตารางรายชื่อ: แถวว่างของแบบคงไว้ รายชื่อที่เกินจำนวนแถวของแบบได้แถวเพิ่มและขึ้นหน้าใหม่พร้อมหัวตาราง
  s.keep(219.05, 274.25);
  memberHeader(s);
  s.table({
    xs: MEMBER_XS,
    ys: MEMBER_YS,
    rows: rows('members').map((row, index) => [String(index + 1), row.name, row.role, row.allowance, row.note]),
    align: ['center', 'left', 'center', 'center', 'left'],
    nowrap: [true, false, false, true, false],
    lineWidth: 0.4,
    header: { top: 219.05, draw: memberHeader },
  });

  // ช่องลงนาม (อยู่ด้วยกันในหน้าเดียว) — เส้นลงชื่อเว้นว่างให้ลงนามจริง
  s.keep(514, 753);
  s.line(
    529.72,
    f(88.43, 228.62),
    t(228.63, 'ครูผู้ควบคุม'),
    f(301.1, 441.45, '', { pattern: '…18.1' }),
    t(441.55, 'หัวหน้ากลุ่มสาระ/งาน'),
  );
  named(s, 547.92, 91.47, 226.28, v('controllerName'));
  named(s, 547.92, 309.54, 446.95, departmentHead.name);
  s.line(575.33, c(311.9, 'box', deputy.decision === 'approved'), t(332.9, 'เห็นชอบ'));
  s.line(593.33, f(307.9, 438.12, '', { pattern: '…17' }));
  s.name(611.33, 370.84, deputy.name, 106);
  s.line(629.55, t(301.1, 'รองผู้อำนวยการกลุ่มบริหารวิชาการ'));
  s.line(
    647.55,
    f(311.3, 345.09, deputyDate.day),
    t(345.1, '/'),
    f(349.49, 391.08, deputyDate.month),
    t(391.09, '/'),
    f(395.48, 431.67, deputyDate.year),
  );
  s.line(675.15, c(307.9, 'box', director.decision === 'approved'), t(328.9, 'อนุญาต'));
  s.line(693.15, f(307.9, 437.89));
  s.name(711.15, 373.14, director.name, 76);
  s.line(729.35, tc(383.41, `ผู้อำนวยการ${data.schoolName}`));
  s.line(
    747.38,
    f(311.3, 350.29, directorDate.day),
    t(350.3, '/'),
    f(354.69, 391.08, directorDate.month),
    t(391.09, '/'),
    f(395.48, 434.27, directorDate.year),
  );
};
