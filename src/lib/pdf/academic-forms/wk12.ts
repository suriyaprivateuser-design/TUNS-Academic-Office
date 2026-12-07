/**
 * วก.12 บันทึกข้อความ รายงานการเช็คเวลาเรียน / การกรอกคะแนนในระบบบริหารจัดการสถานศึกษา (Student Care)
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวตั้ง, TH SarabunPSK 15.96 pt)
 *
 *   - หัวข้อที่รายงานทำเครื่องหมายในวงกลมทั้งที่บรรทัด “เรื่อง” และที่หัวข้อในเนื้อความ
 *   - จำนวนครูและรายชื่อพิมพ์เฉพาะหัวข้อที่รายงาน หัวข้อที่ไม่ได้รายงานคงเส้นประของแบบไว้
 */
import 'server-only';
import { c, f, t, ts, w, type Leader } from '../form-sheet';
import { longDate, nameOr, spread, type FormRenderer } from './shared';

const LEFT = 72.02;
/** ขอบขวาของเนื้อความในแบบ */
const RIGHT = 551.79;
const FLOW = { right: RIGHT, indent: LEFT, pitch: 18.1 } as const;

export const wk12: FormRenderer = (s, { data, v, n, has, label }) => {
  const active = (topic: string) => has('topics', topic);
  const count = (topic: string, kind: 'Complete' | 'Incomplete') => (active(topic) ? n(`${topic}${kind}`) : '');
  const names = (topic: string) => (active(topic) ? v(`${topic}Names`) : '');
  const month = active('attendance') ? label('month') : '';

  s.frame({ size: 15.96, header: (sheet) => sheet.line(35.4, t(516.96, 'วก. 12')) });
  s.emblem('garuda', 72.6, 40.45, 129.48, 104.65);
  s.line(93.86, t(259.37, 'บันทึกข้อความ', 26.04, true));
  s.line(114.38, t(LEFT, 'ส่วนราชการ', undefined, true), spread(s, 144.02, 350.48, data.schoolName));
  s.line(
    132.5,
    t(LEFT, 'ที่', undefined, true),
    // แบบไม่มีเส้นประหลัง “ที่” — เลขที่บันทึกพิมพ์ต่อจากคำนั้น
    w(84, 300, v('memoNo'), { align: 'left', label: 'ที่' }),
    t(308.83, 'วันที่'),
    f(334.75, 470.03, longDate(v('memoDate')), { pattern: '…17.2' }),
  );
  s.line(
    150.86,
    t(LEFT, 'เรื่อง', undefined, true),
    t(99.14, 'รายงาน'),
    c(144.02, 'circle', active('attendance')),
    t(161.78, 'การเช็คเวลาเรียนประจำเดือน'),
    f(285.67, 422.45, month),
  );
  s.line(
    169.22,
    c(144.02, 'circle', active('interim')),
    ts(161.78, 498.03, 'การกรอกคะแนนระหว่างภาคในระบบบริหารจัดการสถานศึกษา (Student Care)'),
  );
  s.line(
    187.58,
    c(144.02, 'circle', active('midterm')),
    ts(161.78, 487.21, 'การกรอกคะแนนกลางภาคในระบบบริหารจัดการสถานศึกษา (Student Care)'),
  );
  s.hline(202.59, 73.25, 545.5);
  s.line(223.82, t(LEFT, 'เรียน', undefined, true), spread(s, 100.94, 359.24, `ผู้อำนวยการ${data.schoolName}`));
  s.flowLines(
    [
      [
        241.94,
        ts(144.02, 261.8, 'ข้าพเจ้า (นาย นาง นางสาว)'),
        f(261.87, 430.63, v('requesterName'), { pattern: '.64' }),
        ts(430.66, 550.3, 'หัวหน้ากลุ่มสาระการเรียนรู้/'),
      ],
      [
        259.94,
        ts(LEFT, 121.2, 'หัวหน้างาน'),
        f(121.44, 356.06, v('unitName'), { pattern: '.85' }),
        ts(359.46, 405.76, 'ขอรายงาน'),
        ts(407.74, 551.79, 'การปฏิบัติงานของครูในกลุ่มสาระ'),
      ],
      [278.09, t(LEFT, 'การเรียนรู้/งาน ซึ่งมีครูจำนวนทั้งสิ้น'), f(225.29, 270.12, n('teacherTotal')), t(273.67, 'คน ดังนี้')],
    ],
    FLOW,
  );

  /* ---------- การเช็คเวลาเรียน ---------- */
  s.keep(288, 344);
  s.line(
    302.45,
    c(144.02, 'circle', active('attendance')),
    t(161.78, 'การเช็คเวลาเรียนประจำเดือน'),
    f(285.53, 394.01, month),
  );
  s.line(
    320.57,
    t(LEFT, 'ครูเช็คเวลาเรียน'),
    t(146.9, 'ครบ'),
    f(165.14, 206.51, count('attendance', 'Complete')),
    t(210.29, 'คน ครูเช็คเวลาเรียน'),
    t(301.63, 'ไม่ครบ'),
    f(330.04, 376.58, count('attendance', 'Incomplete')),
    t(376.61, 'คน'),
  );
  s.line(338.57, t(LEFT, 'ได้แก่'));
  const attendanceLines: Leader[] = [
    [338.57, 94.22, 550.58, '.119 +1.68 .36 +0.41 .21'],
    [356.69, LEFT, 548.98, '.125 +1.62 .37 +0.41 .22'],
    [374.81, LEFT, 548.29, '.125 +1.63 .59'],
  ];
  s.block(attendanceLines, names('attendance'));

  /* ---------- การกรอกคะแนนระหว่างภาค ---------- */
  s.keep(385, 441);
  s.line(
    399.17,
    c(144.02, 'circle', active('interim')),
    ts(161.78, 498.03, 'การกรอกคะแนนระหว่างภาคในระบบบริหารจัดการสถานศึกษา (Student Care)'),
  );
  s.line(
    417.29,
    t(LEFT, 'ครูกรอกคะแนนระหว่างภาค'),
    t(196.61, 'ครบ'),
    f(214.85, 245.84, count('interim', 'Complete')),
    t(245.88, 'คน ครูกรอกคะแนนระหว่างภาค'),
    t(386.98, 'ไม่ครบ'),
    f(415.53, 446.53, count('interim', 'Incomplete')),
    t(446.56, 'คน'),
  );
  s.line(435.29, t(LEFT, 'ได้แก่'));
  const interimLines: Leader[] = [
    [435.29, 94.22, 550.48, '.119 +1.68 .28 +0.4 .29'],
    [453.43, LEFT, 551.39, '.125 +1.62 .60'],
    [471.55, LEFT, 548.29, '.125 +1.63 .59'],
  ];
  s.block(interimLines, names('interim'));

  /* ---------- การกรอกคะแนนกลางภาค ---------- */
  s.keep(482, 538);
  s.line(
    495.91,
    c(144.02, 'circle', active('midterm')),
    ts(161.78, 487.21, 'การกรอกคะแนนกลางภาคในระบบบริหารจัดการสถานศึกษา (Student Care)'),
  );
  s.line(
    513.91,
    ts(LEFT, 200.55, 'ครูกรอกคะแนนกลางภาค ครบ'),
    f(200.55, 241.93, count('midterm', 'Complete')),
    t(245.57, 'คน ครูกรอกคะแนนกลางภาค'),
    t(375.67, 'ไม่ครบ'),
    f(404.22, 443.07, count('midterm', 'Incomplete')),
    t(443.1, 'คน'),
  );
  s.line(532.03, t(LEFT, 'ได้แก่'));
  const midtermLines: Leader[] = [
    [532.03, 94.22, 549.96, '.109 +1.52 .67'],
    [550.15, LEFT, 550.95, '.118 +1.61 .67'],
    [568.15, LEFT, 550.82, '.125 +1.63 .60'],
  ];
  s.block(midtermLines, names('midterm'));

  // คำลงท้ายกับช่องลงนามอยู่ด้วยกันในหน้าเดียว — เส้นลงชื่อเว้นว่างให้ลงนามจริง
  s.keep(586, 688);
  s.line(599.83, t(144.02, 'จึงเรียนมาเพื่อโปรดทราบ'));
  s.line(646.18, f(235.61, 387.8));
  nameOr(s, 664.3, 311.68, 160, v('requesterName'), [t(228.65, '('), f(231.65, 391.7), t(392.62, ')')]);
  s.flowLine(
    682.42,
    { right: RIGHT, indent: 141.14, pitch: 18.1 },
    t(141.14, 'หัวหน้ากลุ่มสาระการเรียนรู้/หัวหน้างาน'),
    f(306.74, 482.16, v('unitName')),
  );
};
