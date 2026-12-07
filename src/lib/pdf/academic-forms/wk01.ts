/**
 * วก.1 แบบรายงานการขอแลกเปลี่ยนคาบสอน
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวตั้ง, TH SarabunPSK 14 pt)
 */
import 'server-only';
import { signedDate } from '../form-parts';
import { c, f, t, type FormSheet } from '../form-sheet';
import { dateParts, named, shortDate, type FormRenderer } from './shared';

const EXCHANGE_XS = [49.83, 92.23, 141.85, 177.45, 200.68, 241.08, 283.7, 341.7, 375.93, 398.53, 432.53, 489.35, 545.98, 581.37];
const DUTY_XS = [49.83, 85.23, 298.9, 394.33, 489.95, 572.37];

/** หัวตารางรายการแลกเปลี่ยนคาบสอน (พิมพ์ซ้ำเมื่อรายการยาวข้ามหน้า) */
function exchangeHeader(s: FormSheet): void {
  s.hline(212.85, 49.63, 581.57, 0.4);
  s.vlines([49.83, 241.08, 432.53, 489.35, 545.98, 581.37], 213.25, 270.25, 0.4);
  s.line(225.45, t(115.23, 'ผู้ขอแลกเปลี่ยน', undefined, true), t(307.1, 'ผู้รับแลกเปลี่ยน', undefined, true));
  s.line(230.25, t(509.75, 'ผู้รับ'));
  s.line(238.25, t(442.35, 'ชื่อครูผู้รับ'), t(552.97, 'หมาย'));
  s.hline(229.25, 50.03, 432.33, 0.4);
  s.vlines([92.23, 141.85, 177.45, 200.68, 283.7, 341.7, 375.93, 398.53], 229.65, 270.25, 0.4);
  s.line(240.05, t(293.9, 'วัน/เดือน/ปี', 12));
  s.line(246.05, t(496.95, 'แลกเปลี่ยน'));
  s.line(246.85, t(98.23, 'วัน/เดือน/ปี', 12), t(148.45, 'คาบที่/', 12), t(347.7, 'คาบที่/', 12));
  s.line(254.05, t(440.15, 'แลกเปลี่ยน'), t(556.58, 'เหตุ'));
  s.line(
    253.65,
    t(58.63, 'รายวิชา', 12),
    t(184.05, 'ชั้น', 12),
    t(209.27, 'สถานที่', 12),
    t(250.08, 'รายวิชา', 12),
    t(300.1, 'ที่ปฏิบัติ', 12),
    t(382.13, 'ชั้น', 12),
    t(403.92, 'สถานที่', 12),
  );
  s.line(261.85, t(501.95, 'รับทราบ'));
  s.line(260.45, t(107.02, 'ที่มอบ', 12), t(150.25, 'ช.ม.ที่', 12), t(349.5, 'ช.ม.ที่', 12));
  s.line(267.05, t(300.5, 'แทนกัน', 12));
}

/** หัวตารางภาระงานที่นอกเหนือจากคาบสอน */
function dutyHeader(s: FormSheet): void {
  s.hline(395.9, 49.63, 572.57, 0.4);
  s.vlines(DUTY_XS, 396.3, 440.9, 0.4);
  s.line(414.9, t(407.72, 'ลายมือชื่อรับทราบ'));
  s.line(422.9, t(64.22, 'ที่'), t(153.65, 'ภาระงานที่ได้รับมอบ'), t(312.5, 'ผู้ปฏิบัติหน้าที่แทน'), t(513.15, 'หมายเหตุ'));
  s.line(430.9, t(400.33, 'ของผู้ปฏิบัติหน้าที่แทน'));
}

export const wk01: FormRenderer = (s, { data, v, n, rows }) => {
  const { departmentHead, deputy, director } = data.signers;
  const official = v('reason') === 'official';
  const leave = v('reason') === 'leave';
  const start = dateParts(v('startDate'));
  const end = dateParts(v('endDate'));
  const blank = { day: '', month: '', year: '' };
  const from = (active: boolean) => (active ? start : blank);
  const to = (active: boolean) => (active ? end : blank);
  const exchanges = rows('exchanges');
  const duties = rows('duties');
  const headDate = signedDate(departmentHead);
  const deputyDate = signedDate(deputy);
  const directorDate = signedDate(director);
  const deputyApproved = deputy.decision === 'approved';
  const deputyNote = deputy.comment?.trim() ?? '';

  s.frame({ size: 14, header: (sheet) => sheet.line(44.8, t(512.15, 'วก. 1')) });
  s.emblem('crest', 280.4, 57, 329.2, 105.8);
  s.line(121.63, t(208.08, 'แบบรายงานการขอแลกเปลี่ยนคาบสอน', 18, true));
  s.line(
    145.42,
    t(78.63, 'เนื่องจากข้าพเจ้า'),
    t(146.18, 'นาย/นาง/นางสาว'),
    f(212.52, 353.28, v('requesterName'), { pattern: '.49 +0.5 .13' }),
    t(353.21, 'กลุ่มสาระการเรียนรู้'),
    f(426.33, 545.8, v('departmentName')),
  );
  s.line(
    161.42,
    t(42.63, 'มีความจำเป็นต้อง'),
    c(110.62, 'box', official),
    t(126.05, 'ไปราชการ'),
    t(173.25, 'เรื่อง'),
    f(190.23, 380.47, official ? v('topic') : '', { pattern: '.71 +0.56 .13' }),
    t(380.52, 'ณ'),
    f(394.31, 546.25, official ? v('place') : '', { pattern: '.64 +0.72 .3' }),
  );
  s.line(
    177.25,
    t(42.63, 'ระหว่างวันที่'),
    f(87.82, 117.18, from(official).day),
    t(117.11, 'เดือน'),
    f(136.69, 209.1, from(official).month),
    t(209.03, 'พ.ศ.'),
    f(228.41, 257.78, from(official).year),
    t(257.71, 'ถึงวันที่'),
    f(283.69, 313.05, to(official).day),
    t(313.7, 'เดือน'),
    f(333.29, 410.27, to(official).month),
    t(410.2, 'พ.ศ.'),
    f(429.92, 459.11, to(official).year),
    t(459.04, 'รวมเวลา'),
    f(491.24, 525.42, official ? n('totalDays') : ''),
    t(528.38, 'วัน'),
  );
  s.line(
    193.25,
    t(42.63, 'หรือ'),
    c(61.63, 'box', leave),
    t(77.03, 'ลาราชการ'),
    t(127.65, 'ระหว่างวันที่'),
    f(172.84, 222.52, from(leave).day),
    t(222.63, 'เดือน'),
    f(242.22, 317.1, from(leave).month),
    t(317.03, 'พ.ศ.'),
    f(336.24, 370.17, from(leave).year),
    t(376.53, 'ถึงวันที่'),
    f(402.5, 441.02, to(leave).day),
    t(440.95, 'เดือน'),
    f(460.72, 544.62, to(leave).month),
  );
  s.line(
    209.25,
    t(42.63, 'พ.ศ.'),
    f(61.83, 93.47, to(leave).year),
    t(96.42, 'รวมเวลา'),
    f(128.59, 160.33, leave ? n('totalDays') : ''),
    t(160.45, 'วัน'),
    t(201.26, 'จึงขอแลกเปลี่ยนคาบสอน ดังรายการต่อไปนี้'),
  );

  // ตารางรายการแลกเปลี่ยน — ช่อง “ผู้รับแลกเปลี่ยนรับทราบ” เว้นไว้ให้ลงชื่อบนเอกสารที่พิมพ์
  exchangeHeader(s);
  s.table({
    xs: EXCHANGE_XS,
    ys: [270.25, 286.58, 302.58, 318.77, 334.78, 350.78, 366.88],
    rows: exchanges.map((row) => [
      row.fromCourse,
      shortDate(row.fromDate),
      row.fromPeriod,
      row.fromClass,
      row.fromPlace,
      row.toCourse,
      shortDate(row.toDate),
      row.toPeriod,
      row.toClass,
      row.toPlace,
      row.partnerName,
      '',
      row.note,
    ]),
    align: ['left', 'center', 'center', 'center', 'left', 'left', 'center', 'center', 'center', 'left', 'left', 'left', 'left'],
    nowrap: [false, true, true, true, false, false, true, true, true, false, false, false, false],
    size: 12,
    pad: 2,
    lineWidth: 0.4,
    innerWidth: 0.2,
    header: { top: 212.85, draw: exchangeHeader },
  });

  // ตารางภาระงาน — ช่องลายมือชื่อรับทราบเว้นไว้ให้ลงชื่อ
  s.keep(380, 457.2);
  s.line(392.1, t(51.63, 'กรณีมีภาระงานที่นอกเหนือจากคาบสอน'));
  dutyHeader(s);
  s.table({
    xs: DUTY_XS,
    ys: [440.9, 457.2, 473.2, 489.4],
    rows: duties.map((row, index) => [String(index + 1), row.duty, row.substitute, '', row.note]),
    align: ['center', 'left', 'left', 'left', 'left'],
    size: 13,
    lineWidth: 0.4,
    innerWidth: 0.2,
    bottomWidth: 0.2,
    header: { top: 395.9, draw: dutyHeader },
  });

  // ช่องลงนามและความเห็น (อยู่ด้วยกันในหน้าเดียว) — เส้นลงชื่อเว้นว่างให้ลงนามจริง
  s.keep(500, 756);
  s.line(
    514.33,
    t(42.63, 'ลงชื่อ'),
    f(63.01, 173.5),
    t(173.43, 'ผู้ขอแลกเปลี่ยน'),
    t(340.1, 'ความเห็นของรองผู้อำนวยการกลุ่มบริหารวิชาการ'),
  );
  s.hline(514.93, 340.1, 519.98, 0.4);
  named(s, 530.13, 66.23, 177.1, v('requesterName'));
  s.line(530.13, t(339.7, 'สมควรอนุญาตให้แลกเปลี่ยนคาบสอนได้'));
  s.tickBox(323.45, 523.05, 331.7, 530.2, deputyApproved && exchanges.length > 0);
  s.line(
    545.92,
    f(72.83, 104.4),
    t(104.33, '/'),
    f(108.11, 142.08),
    t(142.01, '/'),
    f(145.79, 175.47),
    t(338.9, 'สมควรอนุญาตให้มอบหมายงานได้'),
  );
  s.tickBox(323.45, 536.95, 331.7, 544.1, deputyApproved && duties.length > 0);
  s.line(561.72, f(339.7, 525.5, deputyNote, { pattern: '.36 +0.25 .46', align: 'left', label: 'ความเห็นของรองผู้อำนวยการกลุ่มบริหารวิชาการ' }));
  s.tickBox(323.45, 552.95, 331.7, 560.1, deputyNote !== '');
  s.line(583.53, t(42.63, 'ความเห็นของหัวหน้ากลุ่มสาระการเรียนรู้'));
  s.hline(584.13, 42.63, 192.26, 0.4);
  s.line(
    605.32,
    t(42.63, 'ได้ตรวจสอบการแลกคาบสอน'),
    t(316.3, 'ลงชื่อ'),
    f(336.68, 431.75),
    t(431.68, 'รองผู้อำนวยการกลุ่มบริหารวิชาการ'),
  );
  s.line(621.15, t(42.63, 'ของนาย/นาง/นางสาว'), f(123.57, 237.12, v('requesterName'), { pattern: '.46 +0.42 .4' }));
  s.name(621.15, 384.54, deputy.name, 90);
  s.line(
    636.95,
    t(42.63, 'ดำเนินการแล้ว'),
    t(102.6, 'ข้อมูลถูกต้อง'),
    t(155.97, 'สมควรให้ไปราชการได้'),
    f(340.9, 368.07, deputyDate.day),
    t(368, '/'),
    f(371.78, 401.18, deputyDate.month),
    t(401.11, '/'),
    f(404.89, 432.1, deputyDate.year),
  );
  s.line(668.75, t(42.63, 'ลงชื่อ'), f(63.01, 173.5), t(173.43, 'หัวหน้'), t(196.25, 'ากลุ่มสาระการเรียนรู้'));
  s.line(674.15, t(341.9, 'อนุญาต', 15));
  s.tickBox(323.45, 666.8, 331.7, 673.95, director.decision === 'approved');
  named(s, 684.55, 66.23, 170.32, departmentHead.name);
  s.hline(674.95, 341.9, 372.73, 0.4);
  s.line(
    700.35,
    f(66.63, 98.38, headDate.day),
    t(98.31, '/'),
    f(102.09, 133.69, headDate.month),
    t(133.62, '/'),
    f(137.61, 166.98, headDate.year),
  );
  s.line(716.95, t(321.7, 'ลงชื่อ', 15), f(343.48, 452.41, '', { size: 15 }), t(452.41, 'ผู้อำนวยการโรงเรียน', 15));
  s.name(733.78, 394.56, director.name, 71, 15);
  s.line(
    749.97,
    f(341.9, 371.27, directorDate.day),
    t(371.2, '/'),
    f(374.98, 406.76, directorDate.month),
    t(406.69, '/'),
    f(410.47, 442.25, directorDate.year),
  );
};
