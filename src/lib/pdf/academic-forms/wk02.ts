/**
 * วก.2 บันทึกข้อความ ขออนุญาตไปราชการ / ขออนุญาตพานักเรียนไปนอกสถานศึกษา
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวตั้ง, TH SarabunPSK 16 pt)
 */
import 'server-only';
import { thaiClock } from '../form-parts';
import { c, f, t, tc, ts, w } from '../form-sheet';
import { dateParts, longDate, named, schoolNameLines, type FormRenderer } from './shared';

export const wk02: FormRenderer = (s, { data, v, n, has }) => {
  const { departmentHead, deputy, director } = data.signers;
  const official = v('purpose') === 'official';
  const students = v('purpose') === 'students';
  const start = dateParts(v('startDate'));
  const end = dateParts(v('endDate'));
  const hireDay = (option: string) => has('hireDay', option);
  const hireOvernight = (option: string) => has('hireOvernight', option);
  const anyDay = ['registration', 'driver'].some(hireDay);
  const anyOvernight = ['contract', 'registration', 'insurance', 'driver', 'project', 'committee'].some(hireOvernight);
  const [schoolHead, schoolTail] = schoolNameLines(data.schoolName);

  s.frame();
  s.emblem('garuda', 85, 36, 141.2, 95.2);
  s.line(40, t(523.17, 'วก. 2', 14));
  s.line(61.22, t(262.48, 'บันทึกข้อความ', 28, true));
  s.line(109.22, t(85.03, 'ส่วนราชการ', undefined, true), t(157.05, data.schoolName));
  s.line(
    127.22,
    t(85.03, 'ที่', undefined, true),
    w(97, 296, v('memoNo'), { align: 'left', label: 'ที่' }),
    t(301.1, 'วันที่'),
    f(333.7, 497.34, longDate(v('memoDate')), { pattern: '…21.1' }),
  );
  s.line(
    145.83,
    t(85.03, 'เรื่อง', undefined, true),
    c(121.05, 'box', official),
    t(142.05, 'ขออนุญาตไปราชการ'),
    c(301.1, 'box', students),
    t(322.1, 'ขออนุญาตพานักเรียนไปนอกสถานศึกษา'),
  );
  s.hline(158.3, 81.5, 527.9, 1.5);
  s.line(181.85, t(85.03, 'เรียน'), t(121.05, `ผู้อำนวยการ${data.schoolName}`));
  s.line(
    212.05,
    t(155.85, 'ด้วยข้าพเจ้า'),
    f(205.88, 366.94, v('requesterName'), { pattern: '…8.1…11.2…1' }),
    t(366.92, 'ตำแหน่ง'),
    f(402.52, 557.34, v('position'), { pattern: '…5.3…3.33' }),
  );
  s.line(
    230.45,
    t(85.03, 'พร้อมด้วยครู'),
    f(139.05, 165.04, n('teacherCount')),
    t(165.05, 'คน ได้แก่'),
    f(204.05, 333.67, v('teacherNames')),
    t(333.7, 'ขออนุญาต'),
    c(382.13, 'box', official),
    t(399.92, 'ไปราชการ'),
    c(447.15, 'box', students),
    t(464.95, 'พานักเรียน'),
    f(511.55, 544.72, n('studentCount'), { pattern: '…2.1…1.3' }),
    t(544.78, 'คน'),
  );
  s.line(248.45, t(85.03, 'ร่วมกิจกรรม'), f(137.05, 315.89, v('activity')), t(315.9, 'ของ'), f(332.9, 555.97, v('organizer')));
  s.line(266.45, t(85.03, 'ณ'), f(93.63, 280.47, v('place')), t(280.5, 'จังหวัด'), f(309.52, 555.97, v('province')));
  s.line(
    284.67,
    t(85.03, 'ในระหว่างวัน'),
    f(140.55, 184.84, start.weekday),
    t(184.85, 'ที่'),
    f(191.65, 212.47, start.day),
    t(212.47, 'เดือน'),
    f(234.87, 284.06, start.month),
    t(283.9, 'พ.ศ'),
    f(299.9, 336.29, start.year),
    t(336.29, 'ถึงวัน'),
    f(359.29, 390.3, end.weekday),
    t(390.3, 'ที่'),
    f(397.13, 423.08, end.day),
    t(423.08, 'เดือน'),
    f(445.51, 497.33, end.month),
    t(501.53, 'พ.ศ.'),
    f(524.38, 558.17, end.year),
  );
  s.line(
    302.67,
    t(85.03, 'ตั้งแต่เวลา'),
    f(127.8, 184.92, thaiClock(v('startTime'))),
    t(184.92, 'น.ถึงเวลา'),
    f(224.72, 281.84, thaiClock(v('endTime'))),
    t(281.84, 'น.โดยพาหนะ'),
    f(338.85, 556.65, v('vehicle')),
  );
  s.line(320.67, t(85.03, 'เดินทางตามเส้นทาง'), f(168.15, 557.54, v('route'), { pattern: '.108 +0.44 .42' }));
  s.line(
    349.07,
    t(85.03, 'การไปครั้งนี้ได้ปฏิบัติตามระเบียบกระทรวงศึกษาธิการว่าด้วยการพานักเรียนและนักศึกษาไปนอกสถานที่', 14),
    t(470.75, 'โดยมีเอกสารแนบดังนี้', 14),
  );
  s.line(
    378.68,
    c(83.23, 'ballot', has('attachments', 'teachers'), 15),
    t(99.03, 'รายชื่อครู (ครูผู้ควบคุม 1 : 30)', 15),
    c(222.88, 'ballot', has('attachments', 'students'), 15),
    t(239.48, 'รายชื่อนักเรียน'),
    c(317.3, 'ballot', has('attachments', 'duties')),
    ts(333.1, 444.46, 'แบบมอบหมายภาระหน้าที่'),
    c(451.75, 'ballot', has('attachments', 'parents')),
    ts(469.35, 575, 'แบบขออนุญาตผู้ปกครอง'),
  );
  s.line(396.7, c(83.23, 'ballot', anyDay || anyOvernight), ts(99.03, 199.27, 'เอกสารกรณีใช้รถรับจ้าง'));
  s.line(
    426.9,
    c(101.22, 'ballot', anyDay),
    t(119.25, 'ประเภทไม่ค้างคืน'),
    c(317.3, 'ballot', anyOvernight),
    t(333.1, 'ประเภทค้างคืน'),
  );
  s.line(
    444.9,
    c(137.25, 'ring', hireDay('registration')),
    t(155.25, 'สำเนาทะเบียนรถ'),
    c(333.1, 'ring', hireOvernight('contract')),
    t(354.5, 'สัญญาเช่ารถ'),
    c(418.33, 'ring', hireOvernight('registration')),
    ts(436.55, 541.24, 'สำเนาทะเบียนรถโดยสาร'),
  );
  s.line(
    463.1,
    c(137.25, 'ring', hireDay('driver')),
    t(155.25, 'สำเนาบัตรประชาชนพนักงานขับรถ'),
    c(333.1, 'ring', hireOvernight('insurance')),
    // ข้อความ “/ a1” ท้ายบรรทัดนี้มีอยู่ในแบบต้นฉบับของโรงเรียน จึงคงไว้ตามแบบ
    ts(354.5, 520.92, 'สำเนากรมธรรม์ประกันภัยนักเรียน / a1'),
  );
  s.line(481.1, c(333.1, 'ring', hireOvernight('driver')), t(354.5, 'สำเนาบัตรประชาชนพนักงานขับรถ'));
  s.line(
    499.1,
    c(333.1, 'ring', hireOvernight('project')),
    t(354.5, 'โครงการ'),
    c(415.13, 'ring', hireOvernight('committee')),
    t(433.32, 'คำสั่งแต่งตั้งคณะกรรมการ'),
  );
  s.line(529.33, t(155.85, 'จึงเรียนมาเพื่อโปรดพิจารณา'));

  // ช่องลงนาม: เส้นลงชื่อเว้นว่างให้ลงนามจริง
  s.line(556.47, f(96.43, 278.07), t(278.1, 'ผู้ขออนุญาต'), t(361.32, 'ดำเนินการถูกต้องตามระเบียบสมควรอนุญาต'));
  named(s, 574.53, 99.47, 278.41, v('requesterName'));
  s.line(574.53, f(360.32, 549.73));
  s.name(592.54, 454.86, deputy.name, 103);
  s.line(610.72, t(380.72, 'รองผู้อำนวยการกลุ่มบริหารวิชาการ'));
  s.line(628.75, f(96.43, 277.74, '', { pattern: '…22.2…1' }));
  named(s, 646.88, 99.47, 280.87, departmentHead.name);
  s.line(
    646.88,
    c(363.33, 'ballot', director.decision === 'approved'),
    t(380.93, 'อนุญาต'),
    c(485.95, 'ballot', director.decision === 'rejected'),
    t(503.75, 'ไม่อนุญาต'),
  );
  s.line(664.95, t(96.43, 'หัวหน้ากลุ่มสาระ/งาน'), f(188.85, 315.86, v('unitName')));
  s.line(682.95, f(384.73, 525.08, '', { pattern: '…18.1' }));
  s.name(701.15, 448.56, director.name, 76);
  s.line(719.15, tc(449.35, `ผู้อำนวยการ${schoolHead}`));
  s.line(737.18, tc(441.42, schoolTail));
};
