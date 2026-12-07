/**
 * วก.13 แบบรายงานผลการดำเนินโครงการและประเมินกิจกรรม (4 หน้า)
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวตั้ง, TH SarabunPSK 14.04 pt)
 *
 *   - ตารางที่แบบกำหนดแถวไว้ (ผู้เข้าร่วม งบประมาณ CIPP ระดับความสำเร็จ) พิมพ์ค่าลงในช่องของแบบ
 *     ผลรวม ร้อยละ และยอดคงเหลือ ระบบคำนวณจากค่าที่กรอก
 *   - ตารางวัตถุประสงค์และตารางรางวัล เพิ่มแถวได้เมื่อรายการเกินจำนวนแถวของแบบ
 *   - แบบนี้ไม่มีขั้นตอนพิจารณาในระบบ: เส้นลงชื่อและวันที่เว้นว่างให้ลงนามจริง
 */
import 'server-only';
import type { FormRow } from '@/config/academic-forms';
import { formatDecimal, fromScaled, percentText, sumScaled, toScaled } from '@/lib/utils/decimal';
import { c, f, t, ts, u, w, type FormSheet, type Part } from '../form-sheet';
import { nameOr, type FormRenderer } from './shared';

const SIZE = 14.04;
const RULE = 0.48;
const CENTER = { align: 'center' } as const;
/** จำนวนเงินชิดขวาของช่อง เว้นจากเส้นตาราง */
const MONEY_INSET = 8;

const amount = (value: string | undefined, scale: number, fixed?: number) =>
  value ? formatDecimal(value, scale, fixed === undefined ? {} : { fixed }) : '';
const fixed2 = (scaled: number | null) => (scaled === null ? '' : fromScaled(scaled, 2, { fixed: 2 }));
const whole = (scaled: number | null) => (scaled === null ? '' : fromScaled(scaled, 0));
/** ยอดคงเหลือ = ตามแผน − ปฏิบัติจริง (ว่างเมื่อยังไม่กรอกทั้งสองช่อง) */
const remaining = (plan: number | null, actual: number | null) =>
  plan === null && actual === null ? '' : fromScaled((plan ?? 0) - (actual ?? 0), 2, { fixed: 2 });
const money = (x0: number, x1: number, value: string): Part => w(x0, x1 - MONEY_INSET, value, { align: 'right' });

/* ---------- ตารางวัตถุประสงค์/เป้าหมาย (หน้า 1) ---------- */
const OBJECTIVE_XS = [58.8, 78.38, 319.37, 379.63, 439.99, 500.26, 560.5];
/** เส้นของแถวในแบบ: ขอบบนของแถวแรก … ขอบล่างของแถวที่ 4 */
const OBJECTIVE_YS = [310.49, 326.81, 343.13, 359.45, 375.89];

function objectivesHeader(s: FormSheet): void {
  s.hline(262.13, 58.56, 560.74, RULE);
  s.vlines([58.8, 78.38, 319.37, 439.99, 560.5], 262.37, 310.49, RULE);
  s.line(274.73, t(343.75, 'ความสอดคล้องของ'));
  s.line(282.53, ts(446.71, 553.46, 'การบรรลุผลตามวัตถุประสงค์'));
  s.line(290.58, t(65.54, 'ที่'), t(156.74, 'วัตถุประสงค์/เป้าหมาย'), t(333.55, 'วัตถุประสงค์และกิจกรรม'));
  s.hline(294.17, 319.13, 560.74, RULE);
  s.vlines([379.63, 500.26], 294.41, 310.49, RULE);
  s.line(306.77, t(331.15, 'สอดคล้อง'), t(386.95, 'ไม่สอดคล้อง'), t(454.51, 'บรรลุผล'), t(510.22, 'ไม่บรรลุผล'));
}

/* ---------- ตารางรางวัลที่ได้รับ (หน้า 3) ---------- */
const AWARD_XS = [58.8, 91.22, 289.25, 338.83, 392.83, 442.27, 500.86, 550.3];
const AWARD_YS = [137.06, 153.38, 169.82];
const AWARD_LEVELS = ['school', 'province', 'region', 'national', 'international'] as const;

function awardsHeader(s: FormSheet): void {
  s.hline(72.84, 58.56, 550.54, RULE);
  s.vlines([58.8, 91.22, 289.25, 500.86, 550.3], 73.08, 137.06, RULE);
  s.line(85.46, t(356.95, 'ระดับของการแข่งขัน'));
  s.hline(89.18, 289.01, 550.54, RULE);
  s.vlines([338.83, 392.83, 442.27], 89.42, 137.06, RULE);
  s.line(101.78, t(303.41, 'ระดับ'), t(355.15, 'ระดับ'), t(406.87, 'ระดับ'), t(461.02, 'ระดับ'), t(514.9, 'ระดับ'));
  s.line(109.46, t(72.02, 'ที่'), ts(124.94, 255.42, 'รายละเอียดของรางวัลที่ได้รับ (ถ้ามี)'));
  s.line(117.62, t(298.73, 'โรงเรียน'), t(351.07, 'จังหวัด/'), t(403.63, 'ภูมิภาค'), t(456.55, 'ประเทศ'), t(507.46, 'นานาชาติ'));
  s.line(133.34, t(347.11, 'เขตพื้นที่ฯ'));
}

/** ตัวเลือก “เป็นไปตามแผน / สูงกว่า / ต่ำกว่าที่กำหนดไว้” ของบรรทัดสรุป */
const planSummary = (selected: string): Part[] => [
  c(202.61, 'enclose', selected === 'as_planned'),
  t(205.61, 'เป็นไปตามแผน'),
  c(310.61, 'enclose', selected === 'higher'),
  t(313.61, 'สูงกว่าที่กำหนดไว้'),
  c(418.63, 'enclose', selected === 'lower'),
  t(421.63, 'ต่ำกว่าที่กำหนดไว้'),
];

export const wk13: FormRenderer = (s, { v, n, has, rows, fixedRows }) => {
  const frame = { size: SIZE, header: (sheet: FormSheet) => sheet.line(39.72, t(532.9, 'วก.13')) };
  /** ค่าของแถวที่แบบกำหนดไว้ ตามรหัสของแถว */
  const rowOf = (table: string) => {
    const items = fixedRows(table);
    return (key: string): FormRow => items.find((item) => item.key === key)?.row ?? {};
  };

  /* ================= หน้า 1 ================= */
  s.frame(frame);
  s.emblem('crest', 281.82, 43.17, 331.82, 93.17);
  s.line(109.58, ts(186.74, 426.9, 'แบบรายงานผลการดำเนินโครงการและประเมินกิจกรรม', 15.96, true));
  s.line(
    130.34,
    t(135.5, 'ตามแผนปฏิบัติการของกลุ่มบริหารวิชาการ', 15.96, true),
    ts(327.77, 406.8, 'ประจำปีการศึกษา', 15.96, true),
    f(406.8, 478.34, v('academicYear'), { size: 15.96, leaderBold: true, bold: true }),
  );
  const info = { right: 524.94, indent: 58.56, pitch: 18.2 };
  s.flowLine(
    149.54,
    info,
    t(58.56, 'กิจกรรม'),
    u(89.3, 291.16, v('activity')),
    t(291.17, 'โครงการ'),
    u(323.09, 524.94, v('project')),
  );
  s.flowLine(
    167.66,
    info,
    t(58.56, 'ผู้รับผิดชอบ'),
    u(102.02, 289.23, v('responsible')),
    t(289.25, 'หน่วยงาน'),
    u(325.49, 522.42, v('unitName')),
  );
  s.flowLine(
    185.9,
    { ...info, indent: 130.58 },
    t(58.56, 'ความสอดคล้อง'),
    t(130.58, 'กลยุทธ์โรงเรียน'),
    u(187.82, 522.96, v('strategy')),
  );
  s.flowLine(204.14, { ...info, indent: 130.58 }, t(130.58, 'มาตรฐาน สพฐ.'), u(187.46, 522.6, v('standard')));
  s.hline(227.18, 57.12, 556.78, 1.44);

  // 1. วัตถุประสงค์/เป้าหมาย — แถวว่างของแบบคงไว้ รายการที่เกินได้แถวเพิ่มและขึ้นหน้าใหม่พร้อมหัวตาราง
  s.keep(243, 327);
  s.line(256.01, t(61.92, '1.'), t(79.94, 'วัตถุประสงค์/เป้าหมาย'));
  objectivesHeader(s);
  s.table({
    xs: OBJECTIVE_XS,
    ys: OBJECTIVE_YS,
    rows: rows('objectives').map((row, index) => [
      String(index + 1),
      row.objective,
      { tick: row.aligned === 'yes' },
      { tick: row.aligned === 'no' },
      { tick: row.achieved === 'yes' },
      { tick: row.achieved === 'no' },
    ]),
    align: ['center', 'left', 'center', 'center', 'center', 'center'],
    nowrap: [true, false, true, true, true, true],
    base: 12.6,
    lineWidth: RULE,
    header: { top: 262.13, draw: objectivesHeader },
  });

  // 2. ระยะเวลาดำเนินการ — ช่องอยู่ในกรอบของแบบ (สองบรรทัดต่อช่อง)
  s.keep(398, 500);
  s.line(411.79, t(61.92, '2.'), t(79.94, 'ระยะเวลาดำเนินการ'));
  s.hlines([417.91, 434.23, 466.39], 58.56, 560.74, RULE);
  s.vlines([58.8, 298.25, 560.5], 418.15, 466.15, RULE);
  s.line(430.51, t(120.38, 'ระยะเวลาดำเนินการ (ตามแผน)'), t(368.59, 'ระยะเวลาดำเนินการ (ปฏิบัติจริง)'));
  const period = (x0: number, x1: number, value: string, label: string) => {
    if (s.measure(value) * 0.85 <= x1 - x0 - 4) {
      s.line(446.83, f(x0, x1, value, { label }));
      s.line(462.67, f(x0, x1));
    } else {
      s.block(
        [
          [446.83, x0, x1],
          [462.67, x0, x1],
        ],
        value,
        { fixed: true, label },
      );
    }
  };
  period(77.54, 279.45, v('periodPlan'), 'ระยะเวลาดำเนินการ (ตามแผน)');
  period(328.39, 530.29, v('periodActual'), 'ระยะเวลาดำเนินการ (ปฏิบัติจริง)');
  s.line(
    491.71,
    t(58.56, 'สรุประยะเวลาดำเนินการ'),
    c(202.61, 'enclose', v('periodSummary') === 'as_planned'),
    t(205.61, 'เป็นไปตามแผน'),
    c(346.63, 'enclose', v('periodSummary') === 'not_as_planned'),
    t(349.63, 'ไม่เป็นไปตามแผน'),
  );

  // 3. ผู้เข้าร่วมกิจกรรม
  s.keep(517, 695);
  s.line(530.71, t(61.92, '3.'), t(79.94, 'ผู้เข้าร่วมกิจกรรม'));
  s.hlines([536.83, 578.98, 595.3, 611.62, 627.94, 644.26, 660.58], 58.56, 559.54, RULE);
  s.vlines([58.8, 302.81, 433.27, 559.3], 537.08, 660.34, RULE);
  s.vline(77.54, 537.08, 644.02, RULE);
  s.line(549.46, t(313.37, 'จำนวนผู้เข้าร่วมกิจกรรม (คน)'), t(470.62, 'คิดเป็นร้อยละ'));
  s.line(562.3, t(65.06, 'ที่'), t(135.86, 'ประเภทของผู้เข้าร่วมกิจกรรม'));
  s.line(561.1, t(468.58, 'ปฏิบัติจริง', 9.96));
  s.hline(553.18, 302.57, 433.51, RULE);
  s.vline(374.83, 553.42, 660.34, RULE);
  s.line(569.38, t(459.79, '('), t(511.78, '100 )'));
  s.times(501.1, 569.38, SIZE);
  s.line(570.46, t(322.61, 'ตามแผน'), t(385.27, 'ปฏิบัติจริง'));
  s.hline(565.42, 468.58, 495.1, 0.96);
  s.line(576.46, t(472.06, 'ทั้งหมด', 9.96));
  const participant = rowOf('participants');
  const participantRows = [
    [591.58, '1', 'นักเรียน', 'students'],
    [607.9, '2', 'ครูและบุคลากร', 'staff'],
    [624.22, '3', 'ผู้ปกครอง/หน่วยงานภายนอก', 'external'],
    [640.54, '4', 'อื่นๆ', 'other'],
  ] as const;
  for (const [b, no, label, key] of participantRows) {
    const row = participant(key);
    s.line(
      b,
      t(65.54, no),
      t(82.82, label),
      key === 'other' && f(102.73, 195.76),
      w(302.81, 374.83, amount(row.plan, 0), CENTER),
      w(374.83, 433.27, amount(row.actual, 0), CENTER),
      w(433.27, 559.3, percentText(toScaled(row.actual, 0), toScaled(row.plan, 0)), CENTER),
    );
  }
  const participantKeys = participantRows.map(([, , , key]) => participant(key));
  const planTotal = sumScaled(participantKeys.map((row) => row.plan), 0);
  const actualTotal = sumScaled(participantKeys.map((row) => row.actual), 0);
  s.line(
    656.86,
    t(173.42, 'รวม'),
    w(302.81, 374.83, whole(planTotal), CENTER),
    w(374.83, 433.27, whole(actualTotal), CENTER),
    w(433.27, 559.3, percentText(actualTotal, planTotal), CENTER),
  );
  s.line(685.9, t(58.56, 'สรุปจำนวนผู้เข้าร่วมกิจกรรม'), planSummary(v('participantsSummary')));

  /* ================= หน้า 2 ================= */
  s.frame(frame);

  // 4. งบประมาณ
  s.keep(42, 226, 12);
  s.line(55.56, t(61.92, '4.'), t(79.94, 'งบประมาณ'));
  s.hlines([61.56, 94.22, 110.54, 126.86, 143.18, 159.5, 175.82, 192.26], 58.56, 559.54, RULE);
  s.vlines([58.8, 302.81, 559.3], 61.8, 192.02, RULE);
  s.vline(77.54, 61.8, 175.58, RULE);
  s.line(74.18, t(383.83, 'จำนวนงบประมาณ (บาท)'));
  s.line(82.34, t(65.06, 'ที่'), t(145.82, 'ประเภทของงบประมาณ'));
  s.hline(77.9, 302.57, 559.54, RULE);
  s.vlines([388.27, 473.86], 78.14, 192.02, RULE);
  s.line(90.5, t(316.97, 'ตามแผน (บาท)'), t(400.03, 'ปฏิบัติจริง (บาท)'), t(489.46, 'คงเหลือ (บาท)'));
  const budget = rowOf('budget');
  const budgetRows = [
    [106.82, '1', 'เงินอุดหนุนรายหัว', 'subsidy'],
    [123.14, '2', 'เงินรายได้', 'income'],
    [139.46, '3', 'เงินบำรุงการศึกษา', 'tuition'],
    [155.78, '4', 'เงินสมาคมผู้ปกครองและครูฯ', 'association'],
    [172.1, '5', 'อื่นๆ', 'other'],
  ] as const;
  for (const [b, no, label, key] of budgetRows) {
    const row = budget(key);
    s.line(
      b,
      t(65.54, no),
      t(82.82, label),
      key === 'other' && f(102.73, 272.76),
      money(302.81, 388.27, amount(row.plan, 2, 2)),
      money(388.27, 473.86, amount(row.actual, 2, 2)),
      money(473.86, 559.3, remaining(toScaled(row.plan, 2), toScaled(row.actual, 2))),
    );
  }
  const budgetValues = budgetRows.map(([, , , key]) => budget(key));
  const budgetPlan = sumScaled(budgetValues.map((row) => row.plan), 2);
  const budgetActual = sumScaled(budgetValues.map((row) => row.actual), 2);
  s.line(
    188.42,
    t(173.42, 'รวม'),
    money(302.81, 388.27, fixed2(budgetPlan)),
    money(388.27, 473.86, fixed2(budgetActual)),
    money(473.86, 559.3, remaining(budgetPlan, budgetActual)),
  );
  s.line(217.46, t(58.56, 'สรุปจำนวนงบประมาณที่ใช้'), planSummary(v('budgetSummary')));

  // 5.1 ความสำเร็จในเชิงการดำเนินการจัดกิจกรรม (CIPP’s Model)
  s.keep(240, 460);
  s.line(253.97, t(61.92, '5.'), t(79.94, 'ผลการดำเนินงาน'));
  s.line(272.21, t(79.94, '5.1'), ts(97.94, 326.34, 'ความสำเร็จในเชิงการดำเนินการจัดกิจกรรม ( CIPP’s Model )'));
  s.hlines([278.21, 294.53, 310.85, 327.17, 343.49, 359.81, 376.25], 58.56, 559.54, RULE);
  s.vlines([58.8, 298.25, 388.27, 473.86, 559.3], 278.45, 376.01, RULE);
  s.vline(86.78, 278.45, 359.57, RULE);
  s.line(
    290.81,
    t(69.74, 'ที่'),
    t(184.46, 'ด้าน'),
    t(328.87, 'ค่าเฉลี่ย'),
    t(396.43, 'ร้อยละของค่าเฉลี่ย'),
    t(491.02, 'ระดับคุณภาพ'),
  );
  const cipp = rowOf('cipp');
  const cippCells = (row: FormRow): Part[] => [
    w(298.25, 388.27, amount(row.mean, 2, 2), CENTER),
    w(388.27, 473.86, amount(row.percent, 2, 2), CENTER),
    w(473.86, 559.3, row.quality, { align: 'center', label: 'ระดับคุณภาพ' }),
  ];
  const cippRows = [
    [307.13, '1', 'ด้านสภาวะแวดล้อม', 'context'],
    [323.45, '2', 'ด้านปัจจัยป้อน', 'input'],
    [339.77, '3', 'ด้านกระบวนการ', 'process'],
    [356.09, '4', 'ด้านผลผลิต', 'product'],
  ] as const;
  for (const [b, no, label, key] of cippRows) s.line(b, t(70.22, no), t(92.06, label), cippCells(cipp(key)));
  const overall = cipp('overall');
  s.line(372.41, t(162.74, 'ภาพรวม'), cippCells(overall));
  s.line(
    401.83,
    ts(58.56, 270.02, 'สรุปความสำเร็จในเชิงการดำเนินการจัดกิจกรรม มีค่าเฉลี่ย'),
    f(270.02, 335.77, amount(overall.mean, 2, 2)),
    t(341.78, 'คิดเป็นร้อยละ'),
    f(392.98, 465.78, amount(overall.percent, 2, 2)),
  );
  const cippLevel = v('cippLevel');
  s.line(
    426.55,
    t(58.56, 'อยู่ในระดับคุณภาพ'),
    c(151.58, 'enclose', cippLevel === '5'),
    t(154.7, 'มากที่สุด'),
    t(196.13, '(เฉลี่ย 4.51-5.00'),
    t(261.41, ')', 11.04),
    c(310.61, 'enclose', cippLevel === '4'),
    t(313.61, 'มาก'),
    t(335.11, '(เฉลี่ย 3.51-4.50'),
    t(400.39, ')', 11.04),
    c(440.83, 'enclose', cippLevel === '3'),
    t(443.83, 'ปานกลาง (เฉลี่ย 2.51-3.50'),
    t(547.9, ')', 11.04),
  );
  s.line(
    451.51,
    c(151.58, 'enclose', cippLevel === '2'),
    t(154.58, 'น้อย'),
    t(177.14, '(เฉลี่ย 1.51-2.50'),
    t(242.45, ')', 11.04),
    c(310.61, 'enclose', cippLevel === '1'),
    t(313.61, 'น้อยที่สุด (เฉลี่ย 1.00-1.50'),
    t(415.39, ')', 11.04),
  );

  // 5.2 ความสำเร็จในเชิงคุณภาพ
  s.keep(483, 727);
  s.line(496.39, t(79.94, '5.2'), t(97.94, 'ความสำเร็จในเชิงคุณภาพ'));
  s.hlines([502.39, 534.55, 550.9, 567.22, 583.54, 599.86, 616.18, 632.5], 58.56, 559.54, RULE);
  s.vlines([58.8, 95.78, 298.25, 388.27, 473.86, 559.3], 502.63, 632.26, RULE);
  s.line(514.99, t(157.7, 'ระดับของความสำเร็จ'));
  s.line(522.91, t(74.3, 'ที่'), t(330.19, 'จำนวน'), t(416.59, 'ค่าเฉลี่ย'), t(481.9, 'ร้อยละของค่าเฉลี่ย'));
  // สิ่งที่วัด: แบบให้เลือกอย่างใดอย่างหนึ่ง — เมื่อระบุแล้วพิมพ์เฉพาะสิ่งที่วัดในวงเล็บ
  const kind = v('satisfactionKind');
  s.line(
    530.83,
    kind
      ? w(97.78, 296.25, `(${kind})`, { align: 'center', label: 'ความสำเร็จในเชิงคุณภาพ วัดจาก' })
      : ts(133.58, 260.08, '(ความพึงพอใจ/ความคิดเห็น/อื่นๆ)'),
  );
  const satisfaction = rowOf('satisfaction');
  const satisfactionRows = [
    [547.18, '1', 'มากที่สุด', '5'],
    [563.5, '2', 'มาก', '4'],
    [579.82, '3', 'ปานกลาง', '3'],
    [596.14, '4', 'น้อย', '2'],
    [612.46, '5', 'น้อยที่สุด', '1'],
  ] as const;
  for (const [b, no, label, key] of satisfactionRows) {
    const row = satisfaction(key);
    s.line(
      b,
      t(74.78, no),
      t(109.22, label),
      w(298.25, 388.27, amount(row.count, 0), CENTER),
      w(388.27, 473.86, amount(row.mean, 2, 2), CENTER),
      w(473.86, 559.3, amount(row.percent, 2, 2), CENTER),
    );
  }
  const countTotal = sumScaled(satisfactionRows.map(([, , , key]) => satisfaction(key).count), 0);
  s.line(
    628.78,
    t(189.5, 'รวม'),
    w(298.25, 388.27, whole(countTotal), CENTER),
    w(388.27, 473.86, n('satisfactionMean', 2), CENTER),
    w(473.86, 559.3, n('satisfactionPercent', 2), CENTER),
  );
  s.line(
    668.86,
    t(58.56, 'สรุปความสำเร็จในเชิงคุณภาพมีค่าเฉลี่ย'),
    f(202.55, 268.24, n('satisfactionMean', 2)),
    t(274.3, 'คิดเป็นร้อยละ'),
    f(325.38, 397.91, n('satisfactionPercent', 2)),
  );
  const level = v('satisfactionLevel');
  s.line(
    693.58,
    t(58.56, 'อยู่ในระดับคุณภาพ'),
    c(166.58, 'enclose', level === '5'),
    t(169.58, 'มากที่สุด'),
    t(205.61, '(เฉลี่ย 4.51-5.00'),
    t(270.89, ')', 11.04),
    c(310.61, 'enclose', level === '4'),
    t(313.61, 'มาก'),
    t(335.11, '(เฉลี่ย 3.51-4.50'),
    t(400.39, ')', 11.04),
    c(440.83, 'enclose', level === '3'),
    t(443.83, 'ปานกลาง (เฉลี่ย 2.51-3.50'),
    t(547.9, ')', 11.04),
  );
  s.line(
    718.56,
    c(166.58, 'enclose', level === '2'),
    t(169.58, 'น้อย'),
    t(192.14, '(เฉลี่ย 1.51-2.50'),
    t(254.45, ')', 11.04),
    c(310.61, 'enclose', level === '1'),
    t(313.61, 'น้อยที่สุด (เฉลี่ย 1.00-1.50'),
    t(415.39, ')', 11.04),
  );

  /* ================= หน้า 3 ================= */
  s.frame(frame);

  // 5.3 รางวัลที่ผู้เข้าร่วมกิจกรรมได้รับ — รายการรางวัลพิมพ์เฉพาะเมื่อเลือก “มี”
  const hasAwards = v('hasAwards');
  s.keep(43, 154, 12);
  s.line(
    56.52,
    t(79.94, '5.3'),
    t(97.94, 'รางวัลที่ผู้เข้าร่วมกิจกรรมได้รับ'),
    c(274.61, 'enclose', hasAwards === 'yes'),
    t(277.61, 'มี'),
    c(454.63, 'enclose', hasAwards === 'no'),
    t(457.63, 'ไม่มี'),
  );
  awardsHeader(s);
  s.table({
    xs: AWARD_XS,
    ys: AWARD_YS,
    rows: (hasAwards === 'yes' ? rows('awards') : []).map((row, index) => [
      String(index + 1),
      row.detail,
      ...AWARD_LEVELS.map((value) => ({ tick: row.level === value })),
    ]),
    align: ['center', 'left', 'center', 'center', 'center', 'center', 'center'],
    nowrap: [true, false, true, true, true, true, true],
    base: 12.6,
    lineWidth: RULE,
    header: { top: 72.84, draw: awardsHeader },
  });

  // 6.–8. ข้อความบรรยาย: ข้อความที่ยาวกว่าบรรทัดของแบบได้บรรทัดเพิ่ม เนื้อหาถัดไปเลื่อนลงตาม
  s.keep(187, 224);
  s.line(200.54, t(61.92, '6.'), ts(79.94, 302.18, 'สรุปผลการจัดกิจกรรม (ตามวัตถุประสงค์ของการจัดกิจกรรม)'));
  s.block(
    [
      [218.78, 61.92, 554.19, '.217'],
      [236.93, 61.92, 554.31, '.217'],
      [255.17, 61.92, 554.36],
      [273.41, 61.92, 552.17],
    ],
    v('summary'),
  );
  s.keep(278, 333);
  s.line(291.53, t(58.56, '7.'), ts(76.58, 242.89, 'การนำหลักปรัชญาของเศรษฐกิจพอเพียงไปใช้'));
  s.line(309.77, t(94.58, 'ความพอประมาณ'));
  s.block(
    [
      [327.89, 61.92, 554.19, '.217'],
      [346.13, 61.92, 554.19, '.217'],
      [364.37, 61.92, 554.37],
    ],
    v('moderation'),
  );
  s.keep(369, 406);
  s.line(382.49, t(94.58, 'ความมีเหตุผล'));
  s.block(
    [
      [400.75, 61.92, 554.19, '.217'],
      [418.99, 61.92, 554.19, '.217'],
      [437.11, 61.92, 554.37],
    ],
    v('reasonableness'),
  );
  s.keep(442, 479);
  s.line(455.35, t(94.58, 'ความมีภูมิคุ้มกัน'));
  s.block(
    [
      [473.47, 61.92, 554.31, '.217'],
      [491.71, 61.92, 554.19, '.217'],
      [509.95, 61.92, 554.37],
    ],
    v('immunity'),
  );
  s.keep(515, 552);
  s.line(528.07, t(94.58, 'เงื่อนไขความรู้'));
  s.block(
    [
      [546.31, 61.92, 554.19, '.217'],
      [564.46, 61.92, 554.34, '.217'],
      [582.7, 61.92, 554.37],
    ],
    v('knowledge'),
  );
  // แบบเว้นบรรทัดว่างไว้หนึ่งบรรทัดก่อนหัวข้อถัดไป — ใช้ชดเชยบรรทัดที่เพิ่มขึ้นก่อนหน้า
  s.absorb(18.2);
  s.keep(606, 643);
  s.line(619.06, t(94.58, 'เงื่อนไขคุณธรรม'));
  s.block(
    [
      [637.3, 61.92, 554.19, '.217'],
      [655.42, 61.92, 554.19, '.217'],
      [673.66, 61.92, 554.37],
    ],
    v('virtue'),
  );
  s.keep(678, 715);
  s.line(691.9, t(61.92, '8.'), t(79.94, 'จุดเด่นของกิจกรรม'));
  s.block(
    [
      [710.04, 58.56, 553.11, '.218'],
      [728.28, 58.56, 553.23, '.218'],
      [746.4, 58.56, 553.29],
    ],
    v('strengths'),
  );

  /* ================= หน้า 4 ================= */
  s.frame(frame);
  // หัวข้อ 9 ต่อจากหัวข้อ 8 ด้วยระยะบรรทัดปกติเมื่อหน้านี้ไหลต่อจากหน้าก่อน
  s.keep(42, 78, -7.5);
  s.line(55.56, t(61.92, '9.'), ts(79.94, 202.88, 'ปัญหา อุปสรรค และข้อเสนอแนะ'));
  s.block(
    [
      [73.68, 58.56, 553.11, '.218'],
      [91.94, 58.56, 553.23, '.218'],
      [110.18, 58.56, 553.25, '.218'],
    ],
    v('problems'),
  );
  s.keep(115, 151);
  s.line(128.3, t(61.92, '10.'), t(79.94, 'แนวทางการพัฒนา'));
  s.block(
    [
      [146.54, 58.56, 553.11, '.218'],
      [164.66, 58.56, 553.23, '.218'],
      [182.9, 58.56, 553.25, '.218'],
    ],
    v('improvements'),
  );

  // ภาคผนวก (รายการเอกสารแนบของแบบ) และช่องลงนาม อยู่ด้วยกันในหน้าเดียว
  s.keep(205, 412);
  s.rect(54.15, 210.81, 305.8, 376.91);
  s.line(227.06, t(160.46, 'ภาคผนวก', undefined, true));
  s.line(242.93, t(61.68, 'เอกสารแนบท้ายรายงาน'));
  s.hline(243.65, 61.68, 151.1, RULE);
  s.line(258.77, t(61.68, '1.'), t(75.26, 'โครงการ/กิจกรรม'));
  s.line(274.61, t(61.68, '2.'), ts(75.26, 265.64, 'เครื่องมือการประเมิน และผลการประเมิน (ออกแบบ'));
  s.line(290.45, ts(75.26, 287.03, 'เครื่องมือที่ใช้ในการประเมินในเชิงความสำเร็จให้สอดคล้อง'));
  s.line(306.29, t(75.26, 'กับวัตถุประสงค์/เป้าหมายของกิจกรรม)'));
  s.line(322.01, t(61.68, '3.'), t(75.26, 'รางวัลที่ได้รับ'));
  s.line(337.85, t(61.68, '4.'), t(75.26, 'รวมภาพกิจกรรม 1 แผ่น'));
  s.line(353.69, t(61.68, '5.'), ts(75.26, 209.56, 'ร่องรอยที่ยืนยันข้อมูลในแบบรายงาน'));
  s.line(369.53, t(61.68, '6.'), t(75.26, 'อื่นๆ'));
  // เอกสารที่แนบจริง: ทำเครื่องหมายถูกท้ายรายการ (แบบไม่มีช่องทำเครื่องหมาย)
  const attached = (option: string, b: number, end: number) => {
    if (has('appendix', option)) s.tickAt(end + 5, b - 8.4, end + 14.4, b + 1, 1);
  };
  const after = (text: string) => 75.26 + s.measure(text);
  attached('project', 258.77, after('โครงการ/กิจกรรม'));
  attached('tools', 274.61, 265.64);
  attached('awards', 322.01, after('รางวัลที่ได้รับ'));
  attached('photos', 337.85, after('รวมภาพกิจกรรม 1 แผ่น'));
  attached('evidence', 353.69, 209.56);
  attached('other', 369.53, after('อื่นๆ'));

  // เส้นลงชื่อและวันที่เว้นว่างให้ลงนามจริง
  s.line(237.53, t(332.59, 'ลงชื่อ'), f(352.88, 479.93), t(479.93, 'ผู้รายงาน'));
  nameOr(s, 265.73, 427.89, 158, v('reporterName'), [t(345.79, '('), f(348.46, 507.32), t(507.32, ')')]);
  s.line(293.93, f(360.91, 395.1), t(398.11, '/'), f(401.95, 445), t(445.03, '/'), f(448.75, 487.38));
  s.line(348.53, t(334.15, 'ลงชื่อ'), f(354.34, 481.4), t(481.32, 'ผู้รับผิดชอบกิจกรรม'));
  nameOr(s, 376.73, 425.9, 158, v('ownerName'), [t(343.75, '('), f(346.42, 505.38), t(505.41, ')')]);
  s.line(404.83, f(358.87, 393.06), t(396.07, '/'), f(399.91, 442.97), t(442.98, '/'), f(446.8, 485.3));
};
