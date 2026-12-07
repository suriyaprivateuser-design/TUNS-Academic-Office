/**
 * วก.10 แบบรายงานผลการสอนซ่อมเสริม/ชดเชย (2 หน้า)
 * พิกัดถอดจากแบบต้นฉบับของโรงเรียน (A4 แนวตั้ง, TH SarabunPSK 16 pt)
 *
 *   - “ซ่อมเสริม/ชดเชย” ในแบบให้เลือกอย่างใดอย่างหนึ่ง: เมื่อเลือกแล้วพิมพ์เฉพาะคำที่เลือก (ตัดอีกคำออก)
 *     ยังไม่เลือก (แบบเปล่า) พิมพ์ทั้งสองคำตามต้นฉบับ
 *   - แบบพิมพ์ช่องรายการสอนไว้ 3 รายการ รายการที่ 4 เป็นต้นไปพิมพ์ต่อด้วยรูปแบบและระยะเดียวกัน
 */
import 'server-only';
import type { FormRow } from '@/config/academic-forms';
import { c, f, t, tc, tr, ts, type FormSheet, type Leader } from '../form-sheet';
import { longDate, named, type FormRenderer } from './shared';

const LEFT = 72.03;
const RIGHT = 523.74;
/** ระยะระหว่างรายการสอนในแบบ */
const SESSION_PITCH = 126.63;
const FLOW = { right: RIGHT, indent: LEFT, pitch: 18.1 } as const;

/** รายการสอนหนึ่งรายการ — `index` 0 ใช้พิกัดของรายการที่ 1 ในแบบ, 1 ขึ้นไปใช้พิกัดของรายการที่ 2–3 */
/** ระยะเว้นระหว่างข้อความกับช่องเส้นประที่ตามมา เมื่อข้อความสั้นลงเพราะตัดคำที่ไม่ได้เลือกออก */
const GAP = 4;

/** `chosen` = คำที่เลือก ('ซ่อมเสริม' | 'ชดเชย') หรือ null เมื่อยังไม่เลือก */
function session(s: FormSheet, index: number, row: FormRow, chosen: string | null): void {
  // รายการที่ 3 เป็นต้นไปอยู่ห่างจากรายการที่ 2 ครั้งละหนึ่งระยะ (รายการที่เกิน 3 เลื่อนเนื้อหาถัดไปลงตาม)
  const slot = Math.min(index, 2);
  const dy = slot === 0 ? 0 : (slot - 1) * (469.5 - 342.88);
  if (index > 2) s.grow(SESSION_PITCH);
  const y = (b: number) => b + dy;
  s.keep(y(slot === 0 ? 202 : 328.5), y(slot === 0 ? 257 : 384));

  if (slot === 0) {
    const opening = `1. จัดการสอน ${chosen ?? 'ซ่อมเสริม/ชดเชย'} รหัสวิชา`;
    s.flowLines(
      [
        [
          216.25,
          chosen ? t(108.02, opening) : ts(108.02, 279.95, opening),
          f(chosen ? Math.min(279.85, 108.02 + s.measure(opening) + GAP) : 279.85, 323.98, row.courseCode),
          t(330.7, 'ชื่อวิชา'),
          f(362.72, 523.73, row.courseName),
        ],
        [
          234.45,
          t(LEFT, 'ชั้นมัธยมศึกษาปีที่'),
          f(151.25, 198.04, row.level),
          t(202.28, 'ในวันที่'),
          f(235.48, 398.01, longDate(row.date ?? ''), { pattern: '.62' }),
          t(402.52, 'คาบที่'),
          f(431.32, 475.51, row.period),
          ts(479.55, 523.36, 'ตั้งแต่เวลา'),
        ],
        [
          252.45,
          f(LEFT, 161.87, row.time, { pattern: '.34', label: 'ตั้งแต่เวลา' }),
          t(166.45, 'น. เรื่องที่สอน'),
          f(228.88, 523.36, row.topic, { pattern: '.105 +0.33 .2 +0.33 .1 +0.71 .2' }),
        ],
      ],
      FLOW,
    );
    s.line(270.45, ts(LEFT, 162.83, 'โดยมีผลการสอน ดังนี้'));
    s.block(
      [
        [270.45, 165.65, 523.73],
        [288.67, LEFT, 523.52],
        [306.67, LEFT, 523.52],
        [324.88, LEFT, 523.52],
      ],
      row.result,
    );
    return;
  }

  // เลือกแล้ว: “รหัสวิชา” และช่องรหัสวิชาเลื่อนมาต่อท้ายคำที่เลือก
  const codeLabelX = chosen ? 169.63 + s.measure(`${chosen} `) : 243.99;
  const codeFieldX = chosen ? Math.min(281.5, codeLabelX + s.measure('รหัสวิชา') + GAP) : 281.5;
  s.flowLines(
    [
      [
        y(342.88),
        // เลขสองหลักชิดขวาที่ตำแหน่งเดียวกับเลขหลักเดียวของแบบ
        index < 9 ? t(108.02, `${index + 1}.`) : tr(108.02 + s.measure('2.'), `${index + 1}.`),
        t(119.25, 'จัดการสอน'),
        t(169.63, chosen ?? 'ซ่อมเสริม/ชดเชย'),
        t(codeLabelX, 'รหัสวิชา'),
        f(codeFieldX, 325.69, row.courseCode),
        t(331.1, 'ชื่อวิชา'),
        f(362.72, 523.73, row.courseName),
      ],
      [
        y(360.88),
        t(LEFT, 'ชั้นมัธยมศึกษาปีที่'),
        f(151.25, 198.04, row.level),
        t(202.28, 'ในวันที่'),
        f(235.43, 398.01, longDate(row.date ?? ''), { pattern: '.62' }),
        t(402.4, 'คาบที่'),
        f(431.32, 475.51, row.period),
        ts(479.55, 523.36, 'ตั้งแต่เวลา'),
      ],
      [
        y(379.08),
        f(LEFT, 161.87, row.time, { pattern: '.34', label: 'ตั้งแต่เวลา' }),
        t(166.45, 'น. เรื่องที่สอน'),
        f(228.77, 523.36, row.topic, { pattern: '.105 +0.33 .2 +0.33 .1 +0.71 .2' }),
      ],
    ],
    FLOW,
  );
  // รายการที่ 2 และ 3 ของแบบวางบรรทัดต่างกันเล็กน้อย (ตามต้นฉบับ)
  const lines: Leader[] =
    slot === 1
      ? [
          [397.1, 165.65, 523.73],
          [415.3, LEFT, 523.52],
          [433.3, LEFT, 523.52],
          [451.3, LEFT, 523.53],
        ]
      : [
          [523.72, 165.65, 523.73],
          [541.72, LEFT, 523.52],
          [559.92, LEFT, 523.52],
          [577.92, LEFT, 523.53],
        ];
  const first = lines[0]?.[0] ?? 0;
  s.line(first, ts(LEFT, 162.79, 'โดยมีผลการสอน ดังนี้'));
  s.block(lines, row.result);
}

export const wk10: FormRenderer = (s, { data, v, has, rows }) => {
  const { departmentHead, deputy, director } = data.signers;
  const kind = v('kind');
  // คำที่เลือก — พิมพ์เฉพาะคำนี้ อีกคำตัดออก (ไม่ขีดฆ่า)
  const chosen = kind === 'remedial' ? 'ซ่อมเสริม' : kind === 'makeup' ? 'ชดเชย' : null;
  // ข้อความต่อจาก “ได้ขออนุญาตจัดการสอน” ขึ้นบรรทัดใหม่ที่ “ชดเชย” ตามต้นฉบับ
  const memoLead = chosen === 'ซ่อมเสริม' ? 'ตามเอกสารบันทึกข้อความ เลขที่' : 'ชดเชย ตามเอกสารบันทึกข้อความ เลขที่';
  const memoFieldX = chosen === 'ซ่อมเสริม' ? Math.min(243.48, LEFT + s.measure(memoLead) + GAP) : 243.48;
  const sessions = rows('sessions');

  /* ---------- หน้า 1 ---------- */
  s.frame({ marginBottom: 45, header: (sheet) => sheet.line(36.2, t(530.38, 'วก.10', 14)) });
  s.emblem('crest', 269.9, 40.5, 325.4, 96);
  s.line(118.63, t(196.65, 'แบบรายงานผลการสอนซ่อมเสริม/ชดเชย', 18, true));
  s.flowLines(
    [
      [
        144.02,
        t(108.02, 'ข้าพเจ้า นาย/นาง/นางสาว'),
        f(222.48, 396.71, v('requesterName')),
        t(399.33, 'ตำแหน่ง'),
        f(437.95, 523.74, v('position')),
      ],
      [
        162.02,
        t(LEFT, 'กลุ่มสาระการเรียนรู้/งาน'),
        f(180.05, 365.32, v('unitName'), { pattern: '.65 +0.62 .2' }),
        ts(368.53, 474.4, 'ได้ขออนุญาตจัดการสอน'),
        ...(chosen === 'ชดเชย' ? [] : [chosen ? t(477.67, 'ซ่อมเสริม') : ts(477.67, 523.3, 'ซ่อมเสริม/')]),
      ],
      [
        180.05,
        chosen === 'ซ่อมเสริม' ? t(LEFT, memoLead) : ts(LEFT, 239.79, memoLead),
        f(memoFieldX, 290.27, v('memoNo')),
        t(293.3, 'ลงวันที่'),
        f(323.1, 453.09, longDate(v('memoDate'))),
        // ช่องว่างท้ายข้อความ = เว้นวรรคเมื่อบรรทัดนี้ถูกพิมพ์ต่อกับบรรทัดถัดไป (ต้นฉบับเว้นวรรคตรงนี้)
        t(455.95, 'ตามรายละเอียด '),
      ],
      [198.25, t(LEFT, 'ดังต่อไปนี้')],
    ],
    FLOW,
  );

  const count = Math.max(3, sessions.length);
  // รายการที่ไม่ได้ใช้ของแบบ (ไม่มีข้อมูล) คงไว้ตามต้นฉบับ พิมพ์ทั้งสองคำ
  for (let index = 0; index < count; index += 1) {
    const row = sessions[index];
    session(s, index, row ?? {}, row ? chosen : null);
  }

  s.keep(582, 620);
  s.line(596.13, t(LEFT, 'การรายงานผลครั้งนี้ มีเอกสารแนบดังนี้'));
  s.line(
    614.13,
    c(LEFT, 'box', has('attachments', 'students'), 15.6),
    t(89.43, 'รายชื่อนักเรียนที่สอน', 15.6),
    c(186.05, 'box', has('attachments', 'photos'), 15.6),
    t(203.48, 'รูปภาพขณะจัดการเรียนการสอน', 15.6),
    c(343.3, 'box', has('attachments', 'materials'), 15.6),
    t(360.73, 'เอกสารประกอบการสอน/สื่อการเรียนรู้', 15.6),
  );

  // ครูผู้สอน — เส้นลงชื่อเว้นว่างให้ลงนามจริง
  s.keep(645, 683);
  s.line(659.15, t(288.1, 'ลงชื่อ'), f(314.5, 483.32), t(486.55, 'ครูผู้สอน'));
  named(s, 677.15, 317.94, 481.54, v('requesterName'));

  // ความคิดเห็นของผู้พิจารณา: ข้อความจากผลการพิจารณาที่บันทึกในระบบ
  s.keep(681, 791);
  s.line(695.15, ts(LEFT, 266.3, 'ความคิดเห็นหัวหน้ากลุ่มสาระการเรียนรู้/งาน', undefined, true));
  s.block(
    [
      [713.35, LEFT, 523.73],
      [731.38, LEFT, 523.32],
    ],
    departmentHead.comment,
  );
  s.keep(735, 791);
  s.line(749.57, t(288.1, 'ลงชื่อ'), f(314.53, 483.14));
  named(s, 767.57, 314.88, 480.74, departmentHead.name);
  s.line(785.57, t(251.67, 'หัวหน้ากลุ่มสาระการเรียนรู้/งาน'), f(390.52, 522.87, v('unitName'), { pattern: '…17.1' }));

  /* ---------- หน้า 2 (ต้นฉบับไม่มีรหัสแบบที่หัวหน้านี้) ---------- */
  s.frame({ marginBottom: 45 });
  s.keep(59, 186);
  s.line(72.63, t(LEFT, 'ความคิดเห็นรองผู้อำนวยการโรงเรียน', undefined, true));
  s.block(
    [
      [90.63, LEFT, 523.73],
      [108.83, LEFT, 523.32],
    ],
    deputy.comment,
  );
  s.keep(131, 186);
  s.line(145.03, t(288.1, 'ลงชื่อ'), f(314.53, 483.14));
  s.name(163.03, 396.15, deputy.name, 103);
  s.line(181.05, t(324.1, 'รองผู้อำนวยการกลุ่มบริหารวิชาการ'));

  s.keep(203, 331);
  s.line(217.25, t(LEFT, 'ความคิดเห็นผู้อำนวยการโรงเรียน', undefined, true));
  s.block(
    [
      [235.45, LEFT, 523.73],
      [253.45, LEFT, 523.32],
    ],
    director.comment,
  );
  s.keep(275, 331);
  s.line(289.67, t(288.1, 'ลงชื่อ'), f(314.53, 483.14));
  s.name(307.67, 390.94, director.name, 73);
  s.line(325.88, tc(391.25, `ผู้อำนวยการ${data.schoolName}`));
  // คำขวัญท้ายแบบของโรงเรียน อยู่ท้ายหน้าตามต้นฉบับ
  s.pinLine(761.57, t(247.48, '“เรียนดี มีคุณธรรม”', 18, true));
};
