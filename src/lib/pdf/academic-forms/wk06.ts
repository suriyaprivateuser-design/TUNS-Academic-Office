/**
 * วก.6 แบบรายงานผลการส่งนักเรียนเข้าแข่งขัน
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวนอน, TH SarabunPSK 16 pt)
 */
import 'server-only';
import { f, t, tc, ts, type FormSheet, type Leader } from '../form-sheet';
import { named, schoolNameLines, type FormRenderer } from './shared';

const GRAY = '#d9d9d9';
const XS = [18, 40.4, 193.65, 319.68, 441.1, 582.53, 710.15, 823.58];
/** เส้นของแถวในแบบ: ขอบบนของแถวแรก … ขอบล่างของแถวที่ 11 */
const YS = [127.85, 149.85, 172.05, 194.05, 216.28, 238.28, 260.47, 282.5, 304.7, 326.7, 348.9, 371.12];
/** พื้นสีเทาของหัวตารางตามต้นฉบับ: [x0, y0, x1, y1] */
const HEADER_FILLS = [
  [198.85, 91.42, 314.08, 109.42],
  [715.35, 91.42, 817.97, 109.42],
  [18.2, 91.42, 40.2, 127.65],
  [40.8, 91.42, 193.25, 127.65],
  [193.85, 91.42, 319.27, 127.65],
  [319.88, 91.42, 440.9, 127.65],
  [441.3, 91.42, 582.12, 127.65],
  [582.73, 91.42, 709.75, 127.65],
  [710.35, 91.42, 823.17, 127.65],
  [23.4, 100.42, 35, 118.65],
  [45.8, 100.42, 188.05, 118.65],
  [324.88, 100.42, 435.71, 118.65],
  [446.5, 100.42, 576.92, 118.65],
  [587.73, 100.42, 704.75, 118.65],
  [198.85, 109.42, 314.08, 127.65],
  [715.35, 109.42, 817.97, 127.65],
] as const;

/** หัวตาราง (พิมพ์ซ้ำเมื่อรายการยาวข้ามหน้า) */
function tableHeader(s: FormSheet): void {
  for (const [x0, y0, x1, y1] of HEADER_FILLS) s.rect(x0, y0, x1, y1, { fill: GRAY });
  s.hline(91.22, 17.8, 823.78, 0.4);
  s.hline(91.52, 18.2, 823.37, 0.2, GRAY);
  s.vlines(XS, 91.63, 127.85, 0.4);
  s.line(105.42, t(230.65, 'วันที่แข่งขัน', undefined, true), t(739.17, 'ผลงานระดับ', undefined, true));
  s.line(
    114.42,
    t(25.6, 'ที่', undefined, true),
    t(84.23, 'รายการแข่งขัน', undefined, true),
    t(349.28, 'ผลการแข่งขัน', undefined, true),
    t(467.3, 'นักเรียนที่เข้าแข่งขัน', undefined, true),
    t(620.75, 'ครูฝึกทักษะ', undefined, true),
  );
  s.line(123.45, t(208.85, 'หน่วยงานที่จัดแข่งขัน', undefined, true), t(735.38, 'เขต/ภาค/ชาติ', undefined, true));
}

export const wk06: FormRenderer = (s, { data, v, rows }) => {
  const { departmentHead, deputy, director } = data.signers;
  const [schoolHead, schoolTail] = schoolNameLines(data.schoolName);
  const filled = { leaderBold: true, bold: true } as const;
  const deputyLines: Leader[] = [
    [410.52, 364.88, 559.41],
    [426.32, 364.88, 559.7, '…13.9…13'],
  ];
  const directorLines: Leader[] = [
    [410.92, 588.13, 789.74, '.46 +0.32 .43'],
    [426.72, 588.13, 789.84, '…12.9…8.3…6'],
  ];

  s.frame({ landscape: true, header: (sheet) => sheet.line(37.82, t(784.58, 'วก.', 14), t(799.78, '6', 11)) });
  s.line(44.22, tc(428.57, data.schoolName, 18, true));
  s.line(62.82, t(339.67, 'แบบรายงานผลการส่งนักเรียนเข้าแข่งขัน', undefined, true));
  s.line(
    80.82,
    t(185.25, 'กลุ่มสาระการเรียนรู้/งาน', undefined, true),
    f(296.27, 477.7, v('unitName'), filled),
    t(485.3, 'ภาคเรียนที่', undefined, true),
    f(532.72, 568.35, v('semester'), filled),
    ts(572.13, 621.27, 'ปีการศึกษา', undefined, true),
    f(624.95, 672.01, v('academicYear'), filled),
  );

  // ตารางรายการแข่งขัน: แถวว่างของแบบคงไว้ รายการที่เกินได้แถวเพิ่มและขึ้นหน้าใหม่พร้อมหัวตาราง
  tableHeader(s);
  s.table({
    xs: XS,
    ys: YS,
    rows: rows('competitions').map((row, index) => [
      String(index + 1),
      row.name,
      row.dateOrganizer,
      row.result,
      row.students,
      row.coaches,
      row.level,
    ]),
    align: ['center', 'left', 'left', 'left', 'left', 'left', 'center'],
    nowrap: [true, false, false, false, false, false, false],
    size: 14,
    lineWidth: 0.4,
    header: { top: 91.22, draw: tableHeader },
  });

  // ความเห็นและช่องลงนาม (อยู่ด้วยกันในหน้าเดียว) — ความเห็นมาจากผลการพิจารณาที่บันทึกในระบบ
  s.keep(380, 516);
  s.line(394.32, t(364.88, 'ความเห็นของรองผู้อำนวยการโรงเรียน', 15));
  s.line(394.72, t(588.13, 'ความเห็นของผู้อำนวยการโรงเรียน', 15));
  s.line(398.32, t(36.2, '(ลงชื่อ)', 14), f(61.76, 213.45, '', { size: 14 }), t(213.38, 'ผู้รายงาน', 14));
  named(s, 420.12, 63.01, 212.65, v('reporterName'), 14);
  s.block(deputyLines, deputy.comment, { size: 14, min: 11 });
  s.block(directorLines, director.comment, { size: 14, min: 11 });

  // เส้นลงชื่อเว้นว่างให้ลงนามจริง
  s.keep(436, 516);
  s.line(
    449.75,
    t(36.2, '(ลงชื่อ)', 14),
    f(61.76, 211.25, '', { size: 14 }),
    ts(211.18, 340.9, 'หัวหน้ากลุ่มสาระฯ/หัวหน้ากิจกรรม', 14),
  );
  s.line(
    460.45,
    t(364.88, '(ลงชื่อ)', 14),
    f(390.44, 560.25, '', { size: 14, pattern: '.55 +0.64 .20' }),
    t(588.13, '(ลงชื่อ)', 14),
    f(613.69, 790.3, '', { size: 14, pattern: '.35 +0.45 .23 +0.32 .20' }),
  );
  named(s, 471.35, 63.01, 210.22, departmentHead.name, 14);
  s.name(477.04, 470.34, deputy.name, 97, 15);
  s.name(477.04, 682.38, director.name, 68, 15);
  s.rect(30.6, 480.93, 267, 509.13, { width: 0.5 });
  s.line(493.75, ts(400.3, 539.87, 'รองผู้อำนวยการกลุ่มบริหารวิชาการ', 15));
  s.line(494.15, tc(690.09, `ผู้อำนวยการ${schoolHead}`, 15));
  s.line(500.75, t(38, 'หมายเหตุ', 18, true), t(97.43, 'แนบสำเนาเกียรติบัตรการแข่งขัน', 18, true));
  s.line(511.15, tc(690.56, schoolTail, 15));
};
