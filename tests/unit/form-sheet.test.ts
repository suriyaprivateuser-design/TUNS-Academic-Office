import { describe, expect, it } from 'vitest';
import { PdfBuilder } from '@/lib/pdf/builder';
import { FormSheet, c, f, struck, t, tc, tr, ts, u, w, type FrameOptions, type Leader } from '@/lib/pdf/form-sheet';
import { endOf, glyphSpans, isLeader, recordPdf, type DrawnText, type Recording } from '../helpers/pdf-recorder';

/** A4 แนวตั้ง: ขอบล่างของเนื้อหาที่ถูกเลื่อน = 841.89 − 56 */
const LIMIT = 841.89 - 56;

function setup(frame: FrameOptions = {}) {
  const pdf = new PdfBuilder({ title: 'form-sheet test', creationDate: new Date(0) });
  const rec = recordPdf(pdf);
  const sheet = new FormSheet(pdf);
  sheet.frame(frame);
  const width = (text: string, size = 16, bold = false) => pdf.widthOf(text, size, bold);
  return { pdf, rec, sheet, width };
}

const values = (rec: Recording) => rec.texts.filter((item) => !isLeader(item));
const leaders = (rec: Recording) => rec.texts.filter(isLeader);
const find = (rec: Recording, text: string): DrawnText => {
  const hit = rec.texts.find((item) => item.text === text);
  if (!hit) throw new Error(`"${text}" was not drawn; drawn: ${rec.texts.map((item) => item.text).join(' | ')}`);
  return hit;
};
const LONG = 'การแข่งขันตอบปัญหาวิทยาศาสตร์และเทคโนโลยี ระดับเขตพื้นที่การศึกษามัธยมศึกษา ประจำปีการศึกษา 2569';

describe('FormSheet: static text of the form', () => {
  it('draws text at the coordinates of the original form', () => {
    const { rec, sheet } = setup();
    sheet.line(200, t(100, 'บันทึกข้อความ', 26, true), t(300, 'ส่วนราชการ'));
    expect(find(rec, 'บันทึกข้อความ')).toMatchObject({ page: 1, x: 100, y: 200, size: 26, bold: true, spacing: 0 });
    expect(find(rec, 'ส่วนราชการ')).toMatchObject({ x: 300, y: 200, size: 16, bold: false });
  });

  it('centres and right-aligns text on its anchor', () => {
    const { rec, sheet, width } = setup();
    sheet.line(100, tc(300, 'กึ่งกลาง'), tr(500, 'ชิดขวา'));
    expect(find(rec, 'กึ่งกลาง').x).toBeCloseTo(300 - width('กึ่งกลาง') / 2, 6);
    expect(find(rec, 'ชิดขวา').x).toBeCloseTo(500 - width('ชิดขวา'), 6);
  });

  it('spreads justified text so that it ends where the original line ends', () => {
    const { pdf, rec, sheet, width } = setup();
    const text = 'ข้าพเจ้า (นาย นาง นางสาว)';
    sheet.line(100, ts(144, 144 + width(text) + 6, text));
    const drawn = find(rec, text);
    expect(drawn.spacing).toBeGreaterThan(0);
    expect(endOf(pdf, drawn)).toBeCloseTo(144 + width(text) + 6, 6);
  });

  it('takes the frame size as the default font size', () => {
    const { rec, sheet } = setup({ size: 14.04 });
    sheet.line(100, t(72, 'ข้อความ'));
    expect(find(rec, 'ข้อความ').size).toBe(14.04);
  });

  it('strikes through the alternative that does not apply', () => {
    const { rec, sheet, width } = setup();
    sheet.line(100, struck(t(72, 'ซ่อมเสริม/ชดเชย'), 'ชดเชย'));
    const from = 72 + width('ซ่อมเสริม/');
    const [line] = rec.paths;
    expect(rec.paths).toHaveLength(1);
    expect(line?.points[0]?.[0]).toBeCloseTo(from - 0.6, 6);
    expect(line?.points[1]?.[0]).toBeCloseTo(from + width('ชดเชย') + 0.6, 6);
    // เส้นขีดอยู่กลางตัวอักษร เหนือเส้นฐาน
    expect(line?.points[0]?.[1]).toBeCloseTo(100 - 16 * 0.26, 6);
    expect(line?.points[1]?.[1]).toBe(line?.points[0]?.[1]);
  });
});

describe('FormSheet: fields on dotted lines', () => {
  it('prints an empty field as the dotted line of the form, ending exactly where the original ends', () => {
    const { pdf, rec, sheet, width } = setup();
    sheet.line(100, f(200, 400));
    const [dots] = rec.texts;
    expect(rec.texts).toHaveLength(1);
    expect(dots?.text).toMatch(/^\.+$/);
    expect(dots?.text.length).toBe(Math.round(200 / width('.')));
    expect(dots).toMatchObject({ x: 200, y: 100, size: 16 });
    if (dots) expect(endOf(pdf, dots)).toBeCloseTo(400, 6);
  });

  it('prints the value on the same baseline in place of the dots under it', () => {
    const { pdf, rec, sheet, width } = setup();
    sheet.line(100, t(150, 'ชื่อ'), f(200, 400, 'ครูสาธิต'));
    const value = find(rec, 'ครูสาธิต');
    expect(value.y).toBe(100);
    expect(value.x).toBeCloseTo(200 + (200 - width('ครูสาธิต')) / 2, 6);
    const end = value.x + width('ครูสาธิต');
    const dots = leaders(rec).flatMap((run) => glyphSpans(pdf, run));
    // ไม่มีจุดใต้ค่า (เว้นระยะจากค่า 1.5 pt) และยังมีเส้นประทั้งสองข้าง
    expect(dots.filter((dot) => dot.x1 > value.x - 1.5 && dot.x0 < end + 1.5)).toEqual([]);
    expect(dots.some((dot) => dot.x1 <= value.x)).toBe(true);
    expect(dots.some((dot) => dot.x0 >= end)).toBe(true);
    // จุดที่เหลือยังอยู่ตำแหน่งเดียวกับเส้นประเปล่าของแบบ
    const blank = setup();
    blank.sheet.line(100, f(200, 400));
    const original = glyphSpans(blank.pdf, blank.rec.texts[0] as DrawnText).map((dot) => dot.x0.toFixed(3));
    for (const dot of dots) expect(original).toContain(dot.x0.toFixed(3));
    expect(leaders(rec).every((run) => run.y === 100)).toBe(true);
  });

  it('does not leave one or two stray dots beside a value', () => {
    const { rec, sheet, width } = setup();
    const value = 'ค่าที่ยาวเกือบเต็มช่อง';
    // ช่องกว้างกว่าค่าเพียงข้างละราวสองจุด
    sheet.line(100, f(200, 200 + width(value) + width('.') * 4.4, value));
    expect(leaders(rec)).toEqual([]);
    expect(values(rec).map((item) => item.text)).toEqual([value]);
  });

  it('shrinks a long value to fit the field before giving up on it', () => {
    const { rec, sheet, width } = setup();
    const value = 'กลุ่มสาระการเรียนรู้วิทยาศาสตร์และเทคโนโลยี';
    const slot = width(value) * 0.8;
    sheet.line(100, f(200, 200 + slot, value));
    const drawn = find(rec, value);
    expect(drawn.size).toBeLessThan(16);
    expect(drawn.size).toBeGreaterThanOrEqual(16 * 0.6);
    expect(width(value, drawn.size)).toBeLessThanOrEqual(slot - 4 + 0.001);
    expect(sheet.overflow).toEqual([]);
  });

  it('cuts a value that cannot fit and keeps the full text for the continuation sheet', () => {
    const { rec, sheet } = setup();
    sheet.line(100, t(72, 'เรื่อง'), f(110, 200, LONG));
    const [drawn] = values(rec).filter((item) => item.text !== 'เรื่อง');
    expect(drawn?.text.endsWith('…')).toBe(true);
    expect(LONG.startsWith(drawn?.text.slice(0, -1) ?? '?')).toBe(true);
    // ชื่อช่องในใบต่อ = ข้อความที่อยู่หน้าช่องในบรรทัดเดียวกัน
    expect(sheet.overflow).toEqual([{ label: 'เรื่อง', text: LONG }]);
  });

  it('uses the label given for the field on the continuation sheet', () => {
    const { sheet } = setup();
    sheet.line(100, f(110, 200, LONG, { label: 'ณ (สถานที่)' }));
    expect(sheet.overflow).toEqual([{ label: 'ณ (สถานที่)', text: LONG }]);
  });

  it('keeps the underline of an underscored field under the value', () => {
    const { pdf, rec, sheet } = setup();
    sheet.line(100, u(200, 400, 'ครูสาธิต'));
    const [line] = leaders(rec);
    expect(line?.text).toMatch(/^_+$/);
    expect(line?.x).toBe(200);
    if (line) expect(endOf(pdf, line)).toBeCloseTo(400, 6);
    expect(find(rec, 'ครูสาธิต').y).toBe(100);
  });

  it('prints a value without any line in a table cell', () => {
    const { rec, sheet, width } = setup();
    sheet.line(100, w(200, 400, '1,250.00', { align: 'right' }), w(400, 500, 'ชิดซ้าย', { align: 'left' }));
    expect(leaders(rec)).toEqual([]);
    expect(find(rec, '1,250.00').x).toBeCloseTo(400 - 2 - width('1,250.00'), 6);
    expect(find(rec, 'ชิดซ้าย').x).toBeCloseTo(402, 6);
  });

  it('reproduces an irregular dotted line of the original from its pattern', () => {
    const { pdf, rec, sheet, width } = setup();
    const x1 = 200 + width('.') * 8 + 2.5;
    sheet.line(100, f(200, x1, '', { pattern: '.5 +2.5 .3' }));
    const runs = leaders(rec);
    expect(runs.map((run) => run.text)).toEqual(['.....', '...']);
    expect(runs[0]?.x).toBe(200);
    expect(runs[1]?.x).toBeCloseTo(200 + width('.') * 5 + 2.5, 6);
    if (runs[1]) expect(endOf(pdf, runs[1])).toBeCloseTo(x1, 6);
  });

  it('accepts ellipsis characters in a pattern, as some originals are typed with them', () => {
    const { rec, sheet } = setup();
    sheet.line(100, f(200, 330, '', { pattern: '…17.1' }));
    expect(leaders(rec).map((run) => run.text)).toEqual([`${'…'.repeat(17)}.`]);
  });

  it('prints a joined value directly after the preceding text', () => {
    const { rec, sheet } = setup();
    sheet.line(100, t(150, 'พ.ศ. 25'), f(190, 230, '69', { joined: true }));
    expect(find(rec, '69').x).toBe(190);
  });
});

describe('FormSheet: check marks', () => {
  it('draws the box of the form and ticks it only when chosen', () => {
    const blank = setup();
    blank.sheet.line(100, c(72, 'box'), t(90, 'อนุญาต'));
    expect(blank.rec.shapes).toHaveLength(1);
    expect(blank.rec.shapes[0]).toMatchObject({ kind: 'rect', filled: false });
    expect(blank.rec.paths).toEqual([]);

    const chosen = setup();
    chosen.sheet.line(100, c(72, 'box', true), t(90, 'อนุญาต'));
    expect(chosen.rec.shapes).toEqual(blank.rec.shapes);
    // เครื่องหมายถูก = เส้นหักสามจุด อยู่ภายในกรอบ
    const [tick] = chosen.rec.paths;
    expect(tick?.points).toHaveLength(3);
    const [x, y, boxWidth, boxHeight] = chosen.rec.shapes[0]?.box ?? [0, 0, 0, 0];
    for (const [px, py] of tick?.points ?? []) {
      expect(px).toBeGreaterThan(x);
      expect(px).toBeLessThan(x + boxWidth);
      expect(py).toBeGreaterThan(y - 1);
      expect(py).toBeLessThan(y + boxHeight);
    }
  });

  it('draws round options as circles and scales them with the font size', () => {
    const { rec, sheet } = setup();
    sheet.line(100, c(72, 'circle', false, 16), c(200, 'circle', false, 8));
    const [large, small] = rec.shapes;
    expect(large?.kind).toBe('ellipse');
    expect((small?.box[2] ?? 0) / (large?.box[2] ?? 1)).toBeCloseTo(0.5, 6);
  });
});

describe('FormSheet: multi-line fields', () => {
  const LINES: Leader[] = [
    [100, 150, 500],
    [118, 72, 500],
    [136, 72, 500],
  ];
  const sentence = 'นักเรียนเข้าเรียนครบทุกคน ทำแบบฝึกหัดท้ายบทผ่านเกณฑ์';

  it('prints the dotted lines of the form when nothing is filled in', () => {
    const { rec, sheet } = setup();
    sheet.block(LINES, '');
    expect(leaders(rec).map((run) => [run.x, run.y])).toEqual([
      [150, 100],
      [72, 118],
      [72, 136],
    ]);
  });

  it('continues the text over the lines of the form, with dots only after the text', () => {
    const { pdf, rec, sheet, width } = setup();
    sheet.block(LINES, sentence);
    const drawn = find(rec, sentence);
    expect(drawn).toMatchObject({ x: 152, y: 100, size: 16 });
    const firstLineDots = leaders(rec)
      .filter((run) => run.y === 100)
      .flatMap((run) => glyphSpans(pdf, run));
    expect(firstLineDots.length).toBeGreaterThan(3);
    expect(Math.min(...firstLineDots.map((dot) => dot.x0))).toBeGreaterThanOrEqual(152 + width(sentence) + 1.5 - 0.001);
    expect(leaders(rec).filter((run) => run.y !== 100).map((run) => run.y)).toEqual([118, 136]);
  });

  it('adds lines at the pitch of the form for a long text and pushes the following content down', () => {
    const { rec, sheet } = setup();
    const long = Array.from({ length: 12 }, () => sentence).join(' ');
    sheet.block(LINES, long);
    sheet.line(170, t(72, 'บรรทัดถัดไปของแบบ'));
    const text = values(rec).filter((item) => item.text !== 'บรรทัดถัดไปของแบบ');
    expect(text.length).toBeGreaterThan(3);
    // ทุกบรรทัดใช้ขนาดเดิม และบรรทัดที่เพิ่มห่างกันเท่าระยะของสองบรรทัดสุดท้ายในแบบ (18 pt)
    expect(new Set(text.map((item) => item.size))).toEqual(new Set([16]));
    expect(text.map((item) => item.y)).toEqual(text.map((_, index) => 100 + index * 18));
    const extra = text.length - LINES.length;
    expect(find(rec, 'บรรทัดถัดไปของแบบ').y).toBe(170 + extra * 18);
    // ข้อความครบถ้วน ไม่ถูกตัด (บรรทัดถูกตัดระหว่างคำ)
    expect(text.map((item) => item.text).join('').replace(/\s/g, '')).toBe(long.replace(/\s/g, ''));
    expect(sheet.overflow).toEqual([]);
  });

  it('breaks the page inside a long text that starts near the bottom of the form', () => {
    const { rec, sheet } = setup({ header: (page) => page.line(36, t(520, 'วก.10', 14)) });
    const long = Array.from({ length: 16 }, () => sentence).join(' ');
    sheet.block(
      [
        [740, 72, 520],
        [758, 72, 520],
      ],
      long,
    );
    sheet.line(790, t(300, 'ลงชื่อ'));
    expect(rec.pages).toHaveLength(2);
    const text = values(rec).filter((item) => item.text !== 'ลงชื่อ' && item.text !== 'วก.10');
    // ไม่มีบรรทัดใดเลยขอบล่างของหน้าแรก และบรรทัดที่ขึ้นหน้าใหม่เริ่มใต้ขอบบน
    for (const item of text.filter((line) => line.page === 1)) expect(item.y + 16 * 0.3).toBeLessThanOrEqual(LIMIT + 0.01);
    const second = text.filter((line) => line.page === 2);
    expect(second.length).toBeGreaterThan(1);
    expect(second[0]?.y).toBeCloseTo(56 + 16 * 0.85, 6);
    expect(second.map((item) => item.y)).toEqual(second.map((_, index) => (second[0]?.y ?? 0) + index * 18));
    expect(text.map((item) => item.text).join('').replace(/\s/g, '')).toBe(long.replace(/\s/g, ''));
    // เนื้อหาถัดไปอยู่ต่อจากข้อความ ห่างเท่าระยะในแบบ
    const sign = find(rec, 'ลงชื่อ');
    expect(sign.page).toBe(2);
    expect(sign.y - (second[second.length - 1]?.y ?? 0)).toBeCloseTo(790 - 758, 6);
    expect(rec.texts.filter((item) => item.text === 'วก.10').map((item) => item.page)).toEqual([1, 2]);
  });

  it('shrinks the type a little rather than adding a line for a few extra words', () => {
    const { rec, sheet, width } = setup();
    // ยาวเกินสามบรรทัดของแบบเล็กน้อย
    let text = sentence;
    const room = 500 - 150 - 4 + (500 - 72 - 4) * 2;
    while (width(`${text} ${sentence}`) < room * 1.02) text = `${text} ${sentence}`;
    sheet.block(LINES, text);
    const drawn = values(rec);
    expect(drawn.length).toBeLessThanOrEqual(LINES.length);
    expect(Math.min(...drawn.map((item) => item.size))).toBeGreaterThanOrEqual(14);
  });

  it('never grows a block that sits inside a printed box: it is cut and continued on the continuation sheet', () => {
    const { rec, sheet } = setup();
    const long = Array.from({ length: 30 }, () => sentence).join(' ');
    sheet.block(LINES, long, { fixed: true, label: 'ระยะเวลาดำเนินการ', leader: 'none' });
    sheet.line(170, t(72, 'บรรทัดถัดไปของแบบ'));
    const text = values(rec).filter((item) => item.text !== 'บรรทัดถัดไปของแบบ');
    expect(text).toHaveLength(LINES.length);
    expect(text[text.length - 1]?.text.endsWith('…')).toBe(true);
    expect(find(rec, 'บรรทัดถัดไปของแบบ').y).toBe(170);
    expect(sheet.overflow).toEqual([{ label: 'ระยะเวลาดำเนินการ', text: long }]);
  });

  it('keeps the line breaks typed by the author', () => {
    const { rec, sheet } = setup();
    sheet.block(LINES, 'ค่าพาหนะ 1,500 บาท\nค่าอาหาร 1,000 บาท');
    expect(values(rec).map((item) => [item.text, item.y])).toEqual([
      ['ค่าพาหนะ 1,500 บาท', 100],
      ['ค่าอาหาร 1,000 บาท', 118],
    ]);
  });
});

describe('FormSheet: sentences with fields in them', () => {
  const FLOW = { right: 520, indent: 72, pitch: 18 } as const;

  it('is identical to the plain form line while every value fits its field', () => {
    const flowed = setup();
    flowed.sheet.flowLines(
      [
        [100, t(108, 'ข้าพเจ้า'), f(150, 380, 'ครูสาธิต วิทยาศาสตร์'), t(384, 'ตำแหน่ง'), f(424, 520, 'ครู')],
        [118, t(72, 'กลุ่มสาระการเรียนรู้'), f(170, 400, 'วิทยาศาสตร์')],
      ],
      FLOW,
    );
    const plain = setup();
    plain.sheet.line(100, t(108, 'ข้าพเจ้า'), f(150, 380, 'ครูสาธิต วิทยาศาสตร์'), t(384, 'ตำแหน่ง'), f(424, 520, 'ครู'));
    plain.sheet.line(118, t(72, 'กลุ่มสาระการเรียนรู้'), f(170, 400, 'วิทยาศาสตร์'));
    expect(flowed.rec.log).toEqual(plain.rec.log);
  });

  it('gives a tight field the spare room of its own line, keeping the line breaks of the form', () => {
    const { pdf, rec, sheet, width } = setup();
    // ช่อง “วันที่” ของแบบกว้างพอสำหรับเลขหลักเดียว
    sheet.flowLines(
      [
        [100, t(72, 'ในวัน'), f(100, 180, 'จันทร์'), t(180, 'ที่'), f(190, 198, '17'), t(202, 'เดือน'), f(230, 330, 'ธันวาคม')],
        [118, t(72, 'ณ'), f(84, 300, 'หอประชุม')],
      ],
      FLOW,
    );
    const day = find(rec, '17');
    // ค่าไม่ถูกย่อ และข้อความถัดไปเลื่อนไปทางขวาเท่าที่ช่องขยาย โดยอยู่บรรทัดเดิม
    expect(day.size).toBe(16);
    expect(day.y).toBe(100);
    expect(find(rec, 'ที่').x).toBe(180);
    const grown = width('17') + 6 - 8;
    expect(find(rec, 'เดือน')).toMatchObject({ y: 100 });
    expect(find(rec, 'เดือน').x).toBeCloseTo(202 + grown, 6);
    expect(find(rec, 'ณ')).toMatchObject({ x: 72, y: 118 });
    for (const item of rec.texts) expect(endOf(pdf, item)).toBeLessThanOrEqual(FLOW.right + 0.01);
  });

  it('re-flows the paragraph like typed text when a value is far longer than its line allows', () => {
    const { pdf, rec, sheet } = setup();
    const value = `${LONG} ${LONG}`;
    sheet.flowLines(
      [
        [100, t(108, 'เรื่อง'), f(140, 400, value), t(404, 'และอนุมัติงบประมาณ')],
        [118, t(72, 'ตามรายละเอียดดังต่อไปนี้')],
      ],
      FLOW,
    );
    sheet.line(160, t(72, 'บรรทัดถัดไปของแบบ'));
    const body = values(rec).filter((item) => item.text !== 'บรรทัดถัดไปของแบบ');
    // ขนาดเดิม ไม่มีการตัดข้อความ ไม่มีบรรทัดใดเลยขอบขวา และบรรทัดที่ขึ้นใหม่เริ่มที่ขอบซ้ายของย่อหน้า
    expect(new Set(body.map((item) => item.size))).toEqual(new Set([16]));
    const printed = body.map((item) => item.text).join('').replace(/\s/g, '');
    expect(printed).toBe(`เรื่อง${value}และอนุมัติงบประมาณตามรายละเอียดดังต่อไปนี้`.replace(/\s/g, ''));
    for (const item of rec.texts) expect(endOf(pdf, item)).toBeLessThanOrEqual(FLOW.right + 0.51);
    const baselines = [...new Set(body.map((item) => item.y))].sort((a, b) => a - b);
    expect(baselines.length).toBeGreaterThan(2);
    expect(baselines).toEqual(baselines.map((_, index) => 100 + index * 18));
    for (const y of baselines.slice(1)) {
      expect(Math.min(...rec.texts.filter((item) => item.y === y).map((item) => item.x))).toBeCloseTo(72, 6);
    }
    // เนื้อหาถัดไปเลื่อนลงตามจำนวนบรรทัดที่เพิ่ม
    expect(find(rec, 'บรรทัดถัดไปของแบบ').y).toBe(160 + (baselines.length - 2) * 18);
    expect(sheet.overflow).toEqual([]);
  });

  it('separates two form lines with a space when they are joined after an abbreviation, but not inside a phrase', () => {
    /** ช่องไฟระหว่างท้ายบรรทัดแรกกับต้นบรรทัดที่สองของแบบ เมื่อย่อหน้าถูกจัดบรรทัดใหม่ */
    const gapBetween = (first: string, second: string) => {
      const { rec, sheet, width } = setup();
      sheet.flowLines(
        [
          [100, t(72, 'เวลา'), t(140, first)],
          // ช่องของบรรทัดที่สองรับค่าไม่ไหว ทั้งย่อหน้าจึงถูกจัดบรรทัดใหม่
          [118, t(72, second), f(150, 200, LONG)],
        ],
        { right: 520, indent: 72, pitch: 18 },
      );
      const edge = (needle: string, end: boolean) => {
        const run = rec.texts.find((item) => item.y === 100 && item.text.includes(needle));
        if (!run) throw new Error(`"${needle}" is not on the first line: ${rec.texts.map((item) => item.text).join('|')}`);
        const index = run.text.indexOf(needle) + (end ? needle.length : 0);
        return run.x + width(run.text.slice(0, index));
      };
      return edge(second, false) - edge(first.trimEnd(), true);
    };
    const space = setup().width(' ');
    expect(gapBetween('น.', 'ณ')).toBeCloseTo(space, 6);
    expect(gapBetween('(เงินรายได้สถานศึกษา)', 'โดยมีรายละเอียด')).toBeCloseTo(space, 6);
    expect(gapBetween('ขออนุญาตนำ', '(ด.ช.,ด.ญ.)')).toBeCloseTo(space, 6);
    // ข้อความไทยที่ต่อเนื่องกันข้ามบรรทัด พิมพ์ติดกัน
    expect(gapBetween('กลุ่มสาระ', 'การเรียนรู้')).toBeCloseTo(0, 6);
    expect(gapBetween('ซ่อมเสริม/', 'ชดเชย')).toBeCloseTo(0, 6);
    // ช่องว่างท้ายข้อความของแบบ = ต้องเว้นวรรคเมื่อพิมพ์ต่อกัน
    expect(gapBetween('ตามรายละเอียด ', 'ดังต่อไปนี้')).toBeCloseTo(space, 6);
  });

  it('keeps a blank that the form splits over two lines as one dotted line', () => {
    const { pdf, rec, sheet } = setup();
    sheet.flowLines(
      [
        [100, t(72, 'จะพักค้างที่'), f(140, 200)],
        [118, f(72, 150), t(154, 'เรื่อง'), f(190, 230, LONG)],
      ],
      { right: 520, indent: 72, pitch: 18 },
    );
    const [first, second] = leaders(rec).filter((run) => run.y === 100);
    expect(first && second).toBeTruthy();
    if (first && second) expect(second.x).toBeCloseTo(endOf(pdf, first), 6);
  });

  it('keeps a centred line centred when its value is long', () => {
    const { pdf, rec, sheet, width } = setup();
    const center = { right: 520, indent: 72, pitch: 18, align: 'center' } as const;
    const middle = (520 + 72) / 2;
    // ค่าที่ยาวกว่าช่องเล็กน้อย: บรรทัดเดียว จุดกึ่งกลางเดิม
    sheet.flowLine(100, center, t(250, 'กิจกรรม'), f(290, 342, 'ค่ายวิทยาศาสตร์'));
    const first = rec.texts.filter((item) => item.y === 100);
    // ช่องขยายเท่าที่ค่าต้องการ (ค่า + 6 pt) และบรรทัดขยายออกสองข้างเท่ากัน
    const growth = width('ค่ายวิทยาศาสตร์') + 6 - (342 - 290);
    expect(growth).toBeGreaterThan(0);
    expect(Math.min(...first.map((item) => item.x))).toBeCloseTo(250 - growth / 2, 6);
    expect(Math.max(...first.map((item) => endOf(pdf, item)))).toBeCloseTo(342 + growth / 2 - 3, 6);

    // ค่าที่ยาวเกินบรรทัด: ทุกบรรทัดจัดกึ่งกลางระหว่างขอบซ้าย–ขวา
    sheet.flowLine(200, center, t(250, 'กิจกรรม'), f(290, 342, `${LONG} ${LONG}`));
    const rows = [...new Set(rec.texts.filter((item) => item.y >= 200).map((item) => item.y))];
    expect(rows.length).toBeGreaterThan(1);
    for (const y of rows) {
      const row = rec.texts.filter((item) => item.y === y);
      const rowLeft = Math.min(...row.map((item) => item.x));
      const rowRight = Math.max(...row.map((item) => item.x + width(item.text.trimEnd(), item.size, item.bold)));
      expect((rowLeft + rowRight) / 2).toBeCloseTo(middle, 1);
    }
  });

  it('keeps a struck-out word struck out when the paragraph is re-flowed', () => {
    const { rec, sheet } = setup();
    sheet.flowLines(
      [[100, t(72, 'จัดการสอน'), struck(t(130, 'ซ่อมเสริม/ชดเชย'), 'ซ่อมเสริม'), t(220, 'เรื่อง'), f(250, 330, LONG)]],
      { right: 520, indent: 72, pitch: 18 },
    );
    const word = find(rec, 'ซ่อมเสริม');
    expect(rec.paths).toHaveLength(1);
    expect(rec.paths[0]?.points[0]?.[0]).toBeCloseTo(word.x - 0.6, 6);
    expect(rec.paths[0]?.points[0]?.[1]).toBeCloseTo(word.y - 16 * 0.26, 6);
  });
});

describe('FormSheet: tables', () => {
  const XS = [72, 100, 360, 520];
  const YS = [200, 218, 236, 254];
  const table = (sheet: FormSheet, rows: (string | { tick: boolean })[][], extra = {}) =>
    sheet.table({ xs: XS, ys: YS, rows, align: ['center', 'left', 'center'], lineWidth: 0.5, ...extra });
  const horizontals = (rec: Recording, page = 1) =>
    rec.paths
      .filter((path) => path.page === page && path.points.length === 2 && path.points[0]?.[1] === path.points[1]?.[1])
      .map((path) => path.points[0]?.[1] ?? 0);
  const verticals = (rec: Recording, page = 1) =>
    rec.paths.filter((path) => path.page === page && path.points.length === 2 && path.points[0]?.[0] === path.points[1]?.[0]);

  it('rules every row of the form and prints the data in the cells', () => {
    const { rec, sheet, width } = setup();
    table(sheet, [['1', 'นักเรียนสาธิต', 'ม.4/1']]);
    expect(horizontals(rec)).toEqual(YS);
    expect(verticals(rec).map((path) => path.points.map(([x, y]) => [x, y]))).toEqual(
      XS.map((x) => [
        [x, 200],
        [x, 254],
      ]),
    );
    expect(find(rec, 'นักเรียนสาธิต').x).toBe(103);
    expect(find(rec, '1').x).toBeCloseTo(72 + (28 - width('1')) / 2, 6);
    // เส้นฐานของทุกช่องในแถวเดียวกันตรงกัน
    expect(new Set(rec.texts.map((item) => item.y)).size).toBe(1);
  });

  it('adds rows of the same height when there is more data than rows on the form', () => {
    const { rec, sheet } = setup();
    table(
      sheet,
      Array.from({ length: 5 }, (_, index) => [String(index + 1), `นักเรียนสาธิต คนที่ ${index + 1}`, 'ม.4/1']),
    );
    sheet.line(280, t(72, 'ลงชื่อ'));
    expect(horizontals(rec)).toEqual([200, 218, 236, 254, 272, 290]);
    expect(verticals(rec)[0]?.points[1]?.[1]).toBe(290);
    expect(find(rec, 'ลงชื่อ').y).toBe(280 + 36);
  });

  it('lets a long cell use several rows of the form without ruling inside it', () => {
    const { rec, sheet } = setup();
    const long = 'นักเรียนสาธิต ชื่อยาวมาก นามสกุลยาวมากเป็นพิเศษ นักเรียนสาธิต ชื่อยาวมาก นามสกุลยาวมากเป็นพิเศษ ห้องเรียนพิเศษ';
    table(sheet, [
      ['1', long, 'ม.4/1'],
      ['2', 'นักเรียนสาธิต', 'ม.4/2'],
    ]);
    const lines = rec.texts.filter((item) => item.x === 103 && item.text !== 'นักเรียนสาธิต');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map((item) => item.text).join(' ')).toBe(long);
    // ไม่มีเส้นคั่นระหว่างบรรทัดของรายการเดียวกัน
    const inner = lines.slice(1).map((_, index) => 218 + index * 18);
    for (const y of inner) expect(horizontals(rec)).not.toContain(y);
    expect(find(rec, '2').y).toBeGreaterThan(lines[lines.length - 1]?.y ?? 0);
  });

  it('continues a long table on a new page under a repeated header', () => {
    const { rec, sheet } = setup({ header: (page) => page.line(40, t(500, 'วก.3')) });
    const header = (page: FormSheet) => page.line(195, t(110, 'รายชื่อนักเรียน', undefined, true));
    header(sheet);
    table(
      sheet,
      Array.from({ length: 60 }, (_, index) => [String(index + 1), `นักเรียนสาธิต คนที่ ${index + 1}`, 'ม.4/1']),
      { header: { top: 180, draw: header } },
    );
    expect(rec.pages).toHaveLength(2);
    // รหัสแบบและหัวตารางพิมพ์ซ้ำในหน้าที่ขึ้นใหม่ และไม่มีแถวใดเลยขอบล่าง
    expect(rec.texts.filter((item) => item.text === 'วก.3').map((item) => [item.page, item.y])).toEqual([
      [1, 40],
      [2, 40],
    ]);
    expect(rec.texts.filter((item) => item.text === 'รายชื่อนักเรียน').map((item) => item.page)).toEqual([1, 2]);
    expect(Math.max(...horizontals(rec, 1))).toBeLessThanOrEqual(LIMIT);
    const numbers = rec.texts.filter((item) => /^\d+$/.test(item.text)).map((item) => Number(item.text));
    expect(numbers).toEqual(Array.from({ length: 60 }, (_, index) => index + 1));
    // หน้าที่ขึ้นใหม่เริ่มตารางใต้ขอบบน โดยเว้นที่ของหัวตารางเท่าในแบบ
    expect(Math.min(...horizontals(rec, 2))).toBeCloseTo(56 + (200 - 180), 6);
  });

  it('marks a tick in the middle of a cell', () => {
    const { rec, sheet } = setup();
    table(sheet, [['1', 'วัตถุประสงค์ข้อที่ 1', { tick: true }]]);
    const tick = rec.paths.find((path) => path.points.length === 3);
    expect(tick).toBeDefined();
    for (const [x, y] of tick?.points ?? []) {
      expect(x).toBeGreaterThan(360);
      expect(x).toBeLessThan(520);
      expect(y).toBeGreaterThan(200);
      expect(y).toBeLessThan(218);
    }
  });
});

describe('FormSheet: pages', () => {
  it('leaves every part where the form puts it while nothing has grown, even close to the paper edge', () => {
    const { rec, sheet } = setup();
    sheet.keep(700, 830);
    sheet.line(820, t(72, 'คำขวัญท้ายแบบ'));
    expect(rec.pages).toHaveLength(1);
    expect(find(rec, 'คำขวัญท้ายแบบ').y).toBe(820);
  });

  it('moves a signature block to the next page as a whole instead of splitting it', () => {
    const { rec, sheet } = setup({ header: (page) => page.line(36, t(520, 'วก.7', 14)) });
    sheet.block(
      [
        [600, 72, 520],
        [618, 72, 520],
      ],
      Array.from({ length: 14 }, () => 'รายละเอียดการแข่งขัน วันเวลาที่แข่ง และนักเรียนที่ส่งแข่ง').join(' '),
    );
    sheet.keep(640, 700);
    sheet.line(654, t(300, 'ลงชื่อ'), f(330, 500));
    sheet.line(690, t(300, 'ตำแหน่ง'), f(340, 500));
    expect(rec.pages).toHaveLength(2);
    const sign = find(rec, 'ลงชื่อ');
    const position = find(rec, 'ตำแหน่ง');
    expect([sign.page, position.page]).toEqual([2, 2]);
    // กลุ่มเริ่มที่ขอบบนของหน้าใหม่ และระยะภายในกลุ่มเท่าในแบบ
    expect(sign.y).toBeCloseTo(56 + (654 - 640), 6);
    expect(position.y - sign.y).toBeCloseTo(690 - 654, 6);
    expect(rec.texts.filter((item) => item.text === 'วก.7').map((item) => item.page)).toEqual([1, 2]);
  });

  it('lets the next page of the form flow on after content that spilled over, unless it must start fresh', () => {
    const spill = (fresh: boolean) => {
      const { rec, sheet } = setup();
      sheet.block(
        [
          [740, 72, 520],
          [758, 72, 520],
        ],
        Array.from({ length: 20 }, () => 'รายละเอียดเพิ่มเติมของกิจกรรมและผลการดำเนินงาน').join(' '),
      );
      sheet.frame({ fresh });
      sheet.keep(70, 110);
      sheet.line(84, t(72, 'ความคิดเห็นรองผู้อำนวยการโรงเรียน'));
      return { rec, at: find(rec, 'ความคิดเห็นรองผู้อำนวยการโรงเรียน') };
    };
    const flowing = spill(false);
    expect(flowing.rec.pages).toHaveLength(2);
    expect(flowing.at.page).toBe(2);
    expect(flowing.at.y).toBeGreaterThan(84);

    const fresh = spill(true);
    expect(fresh.rec.pages).toHaveLength(3);
    expect(fresh.at).toMatchObject({ page: 3, y: 84 });
  });

  it('uses blank space of the form to absorb added lines, so the lower part stays in place', () => {
    const { rec, sheet } = setup();
    sheet.block([[100, 72, 300]], 'ข้อความที่ยาวเกินหนึ่งบรรทัดของแบบและต้องขึ้นบรรทัดใหม่อีกอย่างน้อยหนึ่งบรรทัด ยาวต่อไปอีก', {
      pitch: 18,
    });
    sheet.absorb(40);
    sheet.line(200, t(72, 'ตัดตามรอยประ'));
    expect(find(rec, 'ตัดตามรอยประ').y).toBeLessThan(200 + 18 * 3);
    expect(find(rec, 'ตัดตามรอยประ').y).toBeGreaterThanOrEqual(200);
  });

  it('starts a landscape page for a landscape form', () => {
    const { rec } = setup({ landscape: true });
    expect(rec.pages).toEqual([{ landscape: true }]);
  });
});

describe('FormSheet: names under signature lines', () => {
  it('prints a known name in parentheses, centred under the line', () => {
    const { rec, sheet, width } = setup();
    sheet.name(300, 400, 'ครูสาธิต วิทยาศาสตร์', 150);
    const drawn = find(rec, '(ครูสาธิต วิทยาศาสตร์)');
    expect(drawn.x).toBeCloseTo(400 - width('(ครูสาธิต วิทยาศาสตร์)') / 2, 6);
    expect(drawn).toMatchObject({ y: 300, size: 16 });
  });

  it('leaves a dotted blank between parentheses when the name is not known', () => {
    const { pdf, rec, sheet } = setup();
    sheet.name(300, 400, null, 150);
    expect(values(rec).map((item) => item.text)).toEqual(['(', ')']);
    const [dots] = leaders(rec);
    expect(dots?.x).toBe(325);
    if (dots) expect(endOf(pdf, dots)).toBeCloseTo(475, 6);
    expect(find(rec, ')').x).toBe(475);
  });

  it('shrinks a very long name instead of cutting it, and never runs off the paper', () => {
    const { rec, sheet, width } = setup();
    const name = 'ว่าที่ร้อยตรีหญิงสาธิต นามสกุลสมมติที่ยาวเป็นพิเศษมากกว่าปกติ';
    sheet.name(300, 520, name, 150);
    const drawn = find(rec, `(${name})`);
    expect(drawn.size).toBeLessThan(16);
    // ย่อทีละครึ่งพอยต์ ไม่ต่ำกว่าราวร้อยละ 70 ของขนาดเดิม
    expect(drawn.size).toBeGreaterThanOrEqual(16 * 0.7 - 0.5);
    expect(drawn.x + width(drawn.text, drawn.size)).toBeLessThanOrEqual(595.28 - 28 + 0.01);
    expect(sheet.overflow).toEqual([]);
  });
});
