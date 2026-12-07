/**
 * FormSheet — วางแบบฟอร์มตามพิกัดของแบบต้นฉบับของโรงเรียน
 *
 * แบบ วก. ทุกแบบถูกถอดพิกัดจากไฟล์ต้นฉบับ (ตำแหน่งข้อความ เส้นประ ช่องทำเครื่องหมาย เส้นตาราง ตรา)
 * ตัวจัดหน้าของแต่ละแบบเรียกคำสั่งในไฟล์นี้ด้วยพิกัดเดิมนั้น ผลลัพธ์เมื่อยังไม่กรอกข้อมูลจึงตรงกับแบบต้นฉบับ
 * และค่าที่กรอกถูกพิมพ์ลงบนเส้นประของช่องนั้น (จุดใต้ค่าไม่พิมพ์ เหมือนพิมพ์ข้อความแทนจุดในไฟล์ต้นฉบับ)
 *
 * หน่วยเป็น pt วัดจากมุมซ้ายบนของหน้า — `b` คือเส้นฐานของตัวอักษร
 *
 * เมื่อข้อมูลยาวกว่าที่แบบเผื่อไว้
 *   - ช่องบรรทัดเดียว: ย่อขนาดอักษรให้พอดีช่อง ถ้ายังไม่พอจะตัดท้ายและพิมพ์ข้อความเต็มใน “ใบต่อ” (overflow)
 *   - ช่องหลายบรรทัด (block) และตาราง (table): เพิ่มบรรทัด/แถวต่อจากของเดิมด้วยระยะเดิม
 *     เนื้อหาที่อยู่ถัดลงไปเลื่อนลงตาม และขึ้นหน้าใหม่เมื่อเกินขอบล่าง (เหมือนพิมพ์ต่อในไฟล์ต้นฉบับ)
 *   เอกสารที่ข้อมูลไม่เกินช่องของแบบ ไม่มีการเลื่อนใด ๆ
 */
import 'server-only';
import { INK, type Emblem, type PdfBuilder } from './builder';
import { breakUnits } from './thai-text';

export type Align = 'left' | 'center' | 'right';

/** รูปทรงของช่องทำเครื่องหมายในแบบต้นฉบับ (วัดจากไฟล์ต้นฉบับที่ขนาดอักษร 16 pt) */
export type CheckShape = 'box' | 'ballot' | 'small' | 'ring' | 'circle' | 'enclose';

interface ShapeMetrics {
  round: boolean;
  /** ระยะจากจุดเริ่มของสัญลักษณ์ (x) และจากเส้นฐาน (ขึ้นด้านบนเป็นบวก) ถึงขอบนอกของเส้น */
  left: number;
  right: number;
  top: number;
  bottom: number;
  stroke: number;
}

const SHAPES: Record<CheckShape, ShapeMetrics> = {
  // สี่เหลี่ยมเส้นหนา (Wingdings ¨)
  box: { round: false, left: 1.27, right: 12.91, top: 11.56, bottom: 0.04, stroke: 1.2 },
  // สี่เหลี่ยมเส้นบาง (Wingdings 2 £)
  ballot: { round: false, left: 1.26, right: 12.9, top: 11.59, bottom: 0.07, stroke: 0.84 },
  // สี่เหลี่ยมเล็กเส้นบาง (Wingdings 2 *)
  small: { round: false, left: 1.29, right: 9.81, top: 8.58, bottom: 0.06, stroke: 0.36 },
  // วงกลม (Wingdings 2)
  ring: { round: true, left: 1.24, right: 13.36, top: 11.91, bottom: -0.21, stroke: 1.2 },
  // วงกลม (Wingdings ¡)
  circle: { round: true, left: 1.3, right: 12.82, top: 11.56, bottom: 0.04, stroke: 1.2 },
  // วงกลมล้อม (อยู่ทางซ้ายของจุดเริ่ม ตามอักขระ U+20DD ในต้นฉบับ)
  enclose: { round: true, left: -16.5, right: -0.05, top: 13.65, bottom: -3.36, stroke: 1.14 },
};

export interface FieldOptions {
  size?: number;
  bold?: boolean;
  align?: Align;
  /** ชื่อช่องสำหรับ “ใบต่อ” เมื่อข้อความยาวเกินช่อง (ค่าเริ่มต้น: ข้อความที่อยู่หน้าช่องในบรรทัดเดียวกัน) */
  label?: string;
  /** ขนาดอักษรเล็กสุดเมื่อย่อให้พอดีช่อง */
  min?: number;
  /** เส้นของช่องเป็นตัวหนา (ตามต้นฉบับ) */
  leaderBold?: boolean;
  /** ค่าพิมพ์ต่อจากข้อความข้างหน้าโดยไม่เว้นช่อง (เช่น “พ.ศ. 25” ของแบบ ตามด้วยเลขสองหลักท้ายของปี) */
  joined?: boolean;
  /**
   * โครงของเส้นประตามต้นฉบับ เมื่อไม่ใช่จุดที่เรียงระยะปกติตลอดช่อง — เขียนเป็นชิ้นคั่นด้วยช่องว่าง
   *   - “อักขระ+จำนวน” เช่น '.65' = จุด 65 ตัว, '…21.1' = “…” 21 ตัว ตามด้วย “.” 1 ตัว
   *   - “+ระยะ” = ช่องไฟที่เพิ่มระหว่างสองชิ้น (pt) เช่น '.65 +0.89 .24'
   * ต้นฉบับบางช่องพิมพ์ด้วยอักขระจุดไข่ปลา หรือพิมพ์ต่อกันหลายช่วง ระยะจุดจึงไม่สม่ำเสมอ
   */
  pattern?: string;
}

interface TextPart {
  kind: 'text';
  x: number;
  text: string;
  size: number | undefined;
  bold: boolean;
  color: string;
  anchor: 'start' | 'middle' | 'end';
  /** ปลายขวาของข้อความในต้นฉบับ เมื่อบรรทัดนั้นถูกเกลี่ยช่องไฟระหว่างอักขระ (จัดชิดขอบสองด้าน) */
  to?: number;
  /** คำในข้อความที่ถูกขีดฆ่า (ดู struck) */
  strike?: string;
}

interface FieldPart {
  kind: 'field';
  x0: number;
  x1: number;
  value: string;
  leader: 'dots' | 'under' | 'none';
  options: FieldOptions;
}

interface CheckPart {
  kind: 'check';
  x: number;
  shape: CheckShape;
  checked: boolean;
  size: number | undefined;
}

export type Part = TextPart | FieldPart | CheckPart;
type PartInput = Part | readonly PartInput[] | false | null | undefined;

const clean = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

/** ข้อความคงที่ของแบบ เริ่มที่ x */
export const t = (x: number, text: string, size?: number, bold = false, color: string = INK): Part => ({
  kind: 'text',
  x,
  text,
  size,
  bold,
  color,
  anchor: 'start',
});

/** ข้อความคงที่ที่ต้นฉบับเกลี่ยช่องไฟระหว่างอักขระ: เริ่มที่ x และจบที่ x1 พอดี */
export const ts = (x: number, x1: number, text: string, size?: number, bold = false, color: string = INK): Part => ({
  kind: 'text',
  x,
  text,
  size,
  bold,
  color,
  anchor: 'start',
  to: x1,
});

/** ข้อความจัดกึ่งกลางที่ x (เช่น ชื่อใต้เส้นลงชื่อ ชื่อโรงเรียนในหัวกระดาษ) */
export const tc = (x: number, text: string, size?: number, bold = false, color: string = INK): Part => ({
  kind: 'text',
  x,
  text,
  size,
  bold,
  color,
  anchor: 'middle',
});

/** ข้อความชิดขวาที่ x */
export const tr = (x: number, text: string, size?: number, bold = false, color: string = INK): Part => ({
  kind: 'text',
  x,
  text,
  size,
  bold,
  color,
  anchor: 'end',
});

/**
 * ขีดฆ่าคำหนึ่งในข้อความคงที่ของแบบ — ใช้กับตัวเลือกที่แบบพิมพ์ติดกันให้ขีดฆ่าข้อที่ไม่ใช้ (เช่น “ซ่อมเสริม/ชดเชย”)
 * `word` ว่าง = ไม่ขีด
 */
export const struck = (part: Part, word: string | null | undefined | false): Part =>
  part.kind === 'text' && word ? { ...part, strike: word } : part;

/** ช่องเส้นประ x0–x1 พร้อมค่าที่กรอก (ว่าง = เส้นประเปล่าตามแบบ) */
export const f = (x0: number, x1: number, value: string | null | undefined = '', options: FieldOptions = {}): Part => ({
  kind: 'field',
  x0,
  x1,
  value: clean(value),
  leader: 'dots',
  options,
});

/** ช่องเส้นขีดล่าง (_____) x0–x1 พร้อมค่าที่กรอก */
export const u = (x0: number, x1: number, value: string | null | undefined = '', options: FieldOptions = {}): Part => ({
  kind: 'field',
  x0,
  x1,
  value: clean(value),
  leader: 'under',
  options,
});

/** ค่าที่พิมพ์ในพื้นที่ x0–x1 โดยไม่มีเส้น (เช่น ในช่องตาราง) */
export const w = (x0: number, x1: number, value: string | null | undefined = '', options: FieldOptions = {}): Part => ({
  kind: 'field',
  x0,
  x1,
  value: clean(value),
  leader: 'none',
  options,
});

/** ช่องทำเครื่องหมาย — `x` คือจุดเริ่มของสัญลักษณ์ในต้นฉบับ */
export const c = (x: number, shape: CheckShape, checked = false, size?: number): Part => ({
  kind: 'check',
  x,
  shape,
  checked,
  size,
});

export interface FrameOptions {
  landscape?: boolean;
  /** ขนาดอักษรปกติของแบบ (ค่าเริ่มต้น 16) */
  size?: number;
  /** ขอบบนของเนื้อหาในหน้าที่ขึ้นใหม่เมื่อเนื้อหายาวเกินแบบ */
  top?: number;
  /** ระยะขอบล่างที่เนื้อหาซึ่งถูกเลื่อนต้องไม่เกิน */
  marginBottom?: number;
  /** ส่วนที่พิมพ์ซ้ำทุกหน้าของแบบ (เช่น รหัสแบบที่มุมขวาบน) — วาดด้วยพิกัดของต้นฉบับ */
  header?: (sheet: FormSheet) => void;
  /** ขึ้นหน้าใหม่เสมอ แม้เนื้อหาของหน้าก่อนจะล้นมา (เช่น หน้าหลังของแบบที่ต้องพิมพ์ตรงกับหน้าแรก) */
  fresh?: boolean;
}

/** บรรทัดเส้นประของช่องหลายบรรทัด: [เส้นฐาน, x0, x1, โครงของเส้นประตามต้นฉบับ (ดู FieldOptions.pattern)] */
export type Leader = readonly [b: number, x0: number, x1: number, pattern?: string];

export interface BlockOptions {
  size?: number;
  bold?: boolean;
  /** ระยะบรรทัดของบรรทัดที่เพิ่ม (ค่าเริ่มต้น: ระยะของสองบรรทัดสุดท้ายในแบบ) */
  pitch?: number;
  /** เส้นของช่อง (ค่าเริ่มต้น เส้นประ) */
  leader?: 'dots' | 'under' | 'none';
  /** ย่อหน้าบรรทัดแรกของข้อความ (pt) */
  indent?: number;
  /** ขนาดอักษรเล็กสุดเมื่อย่อให้พอดีจำนวนบรรทัดของแบบ ก่อนจะเพิ่มบรรทัด */
  min?: number;
  /**
   * ช่องที่อยู่ในกรอบของแบบ เพิ่มบรรทัดไม่ได้: ย่ออักษรให้พอดีจำนวนบรรทัดของแบบ
   * ถ้ายังไม่พอ ตัดท้ายด้วย “…” และพิมพ์ข้อความเต็มใน “ใบต่อ” (ใช้ `label` เป็นชื่อช่อง)
   */
  fixed?: boolean;
  label?: string;
}

export type Cell =
  | string
  | null
  | undefined
  | {
      text?: string | null;
      align?: Align;
      bold?: boolean;
      /** เครื่องหมายถูกกลางช่อง (คอลัมน์ที่แบบให้ทำเครื่องหมาย เช่น สอดคล้อง/ไม่สอดคล้อง) */
      tick?: boolean;
    };

export interface TableOptions {
  /** ตำแหน่งเส้นตั้งของตาราง (ขอบซ้าย … ขอบขวา) */
  xs: readonly number[];
  /** ตำแหน่งเส้นนอนของแถวในแบบ: ขอบบนของแถวแรก … ขอบล่างของแถวสุดท้าย */
  ys: readonly number[];
  rows: readonly (readonly Cell[])[];
  align?: readonly Align[];
  size?: number;
  /** ระยะจากขอบบนของแถวถึงเส้นฐานของอักษร */
  base?: number;
  /** ระยะห่างข้อความจากเส้นตั้ง */
  pad?: number;
  /** ความหนาของเส้นตั้งและเส้นบนของตาราง */
  lineWidth?: number;
  /** ความหนาของเส้นคั่นแถว (ค่าเริ่มต้น = lineWidth) */
  innerWidth?: number;
  /** ความหนาของเส้นล่างสุดของตาราง (ค่าเริ่มต้น = lineWidth) */
  bottomWidth?: number;
  /** หัวตารางสำหรับหน้าที่ขึ้นใหม่: `top` = ขอบบนของหัวตารางในต้นฉบับ, `draw` วาดหัวด้วยพิกัดต้นฉบับ */
  header?: { top: number; draw: (sheet: FormSheet) => void };
  /** คอลัมน์ที่ไม่ตัดบรรทัด (ย่ออักษรแทน) เช่น ลำดับที่ วันที่ */
  nowrap?: readonly boolean[];
}

export interface Overflow {
  label: string;
  text: string;
}

export interface FlowOptions {
  /** ขอบขวาของบรรทัดในต้นฉบับ */
  right: number;
  /** ตำแหน่งเริ่มของบรรทัดที่ขึ้นใหม่ */
  indent: number;
  /** ระยะบรรทัดของบรรทัดที่เพิ่ม (ค่าเริ่มต้น 1.13 เท่าของขนาดอักษร) */
  pitch?: number;
  /**
   * ย่อหน้าที่จัดบรรทัดใหม่แล้วใช้บรรทัดน้อยกว่าต้นฉบับ: ดึงเนื้อหาถัดไปขึ้นมาชิดย่อหน้า
   * (ใช้คู่กับ settle() ซึ่งคืนเนื้อหาส่วนล่างกลับตำแหน่งเดิมของแบบ)
   */
  compact?: boolean;
  /**
   * บรรทัดที่ต้นฉบับจัดกึ่งกลาง (เช่น บรรทัดใต้ชื่อเรื่อง): เมื่อค่ายาวกว่าช่อง บรรทัดยังคงจุดกึ่งกลางเดิม
   * และเมื่อต้องขึ้นบรรทัดใหม่ ทุกบรรทัดจัดกึ่งกลางระหว่าง indent–right
   */
  align?: 'center';
}

/** หน่วยของบรรทัดที่จัดเรียงใหม่: คำ เส้นประของช่องที่ยังว่าง หรือช่องทำเครื่องหมาย */
type FlowUnit =
  | {
      kind: 'text';
      text: string;
      size: number;
      bold: boolean;
      color: string;
      width: number;
      gap: number;
      strike: boolean;
      /** ค่าของช่องเส้นขีดล่าง: ขีดเส้นใต้ค่าตามแบบ */
      under: boolean;
    }
  | { kind: 'leader'; part: FieldPart; size: number; width: number; gap: number }
  | { kind: 'check'; part: CheckPart; size: number; width: number; gap: number };

const DEFAULT_TOP = 56;
const DEFAULT_MARGIN_BOTTOM = 56;
/** ระยะเว้นเมื่อเนื้อหาของหน้าถัดไปในแบบ ไหลต่อจากเนื้อหาที่ล้นมา */
const FLOW_GAP = 8;
const ASCENT = 0.85;
const DESCENT = 0.3;
/** ระยะเว้นระหว่างค่าที่กรอกกับจุดของเส้นประที่อยู่ข้างเคียง */
const MASK_GAP = 1.5;
/** ช่องกลางประโยค: ย่ออักษรได้ถึงสัดส่วนนี้ก่อนจะจัดบรรทัดใหม่ (flowLine) */
const FLOW_SHRINK = 0.85;

export class FormSheet {
  /** ข้อความที่ยาวเกินช่องบรรทัดเดียว — พิมพ์เต็มใน “ใบต่อ” ท้ายเอกสาร */
  readonly overflow: Overflow[] = [];
  private options: Required<Omit<FrameOptions, 'header' | 'fresh'>> & Pick<FrameOptions, 'header'> = {
    landscape: false,
    size: 16,
    top: DEFAULT_TOP,
    marginBottom: DEFAULT_MARGIN_BOTTOM,
    header: undefined,
  };
  /** ระยะที่เนื้อหาถูกเลื่อนลงจากตำแหน่งในต้นฉบับ */
  private dy = 0;
  /** ระยะที่เพิ่มขึ้นในหน้านี้และยังไม่ถูกชดเชยด้วยที่ว่างของแบบ (ดู absorb) */
  private slack = 0;
  /** เนื้อหาถูกเลื่อนแล้ว (มีการเพิ่มบรรทัด/แถว หรือขึ้นหน้าใหม่) — เปิดการตรวจขอบล่าง */
  private moved = false;
  /** หน้าปัจจุบันเป็นหน้าที่ขึ้นใหม่เพราะเนื้อหาล้น */
  private spilled = false;
  /** หน้าถัดไปของแบบรอไหลต่อจากเนื้อหาที่ล้นมา */
  private pending = false;
  private started = false;
  private inHeader = false;
  /** ตำแหน่งล่างสุดที่วาดแล้วในหน้าปัจจุบัน */
  private maxY = 0;

  constructor(private readonly pdf: PdfBuilder) {}

  /** ขนาดอักษรปกติของแบบ */
  get size(): number {
    return this.options.size;
  }

  private get limit(): number {
    return this.pdf.page.height - this.options.marginBottom;
  }

  /**
   * เริ่มหน้าของแบบ (หนึ่งครั้งต่อหนึ่งหน้าในต้นฉบับ)
   * ถ้าเนื้อหาของหน้าก่อนล้นไปหน้าใหม่ เนื้อหาของหน้านี้จะไหลต่อท้ายแทนการขึ้นหน้าเปล่า
   */
  frame(options: FrameOptions = {}): this {
    const landscape = options.landscape ?? false;
    const flow = this.started && this.spilled && landscape === this.options.landscape && options.fresh !== true;
    this.options = {
      landscape,
      size: options.size ?? 16,
      top: options.top ?? DEFAULT_TOP,
      marginBottom: options.marginBottom ?? DEFAULT_MARGIN_BOTTOM,
      header: options.header,
    };
    if (flow) {
      this.pending = true;
      return this;
    }
    this.started = true;
    this.pdf.startPage({ landscape });
    this.dy = 0;
    this.slack = 0;
    this.moved = false;
    this.spilled = false;
    this.pending = false;
    this.maxY = 0;
    this.drawHeader();
    return this;
  }

  private drawHeader(): void {
    const { header } = this.options;
    if (!header) return;
    const saved = { dy: this.dy, moved: this.moved, maxY: this.maxY };
    this.dy = 0;
    this.inHeader = true;
    header(this);
    this.inHeader = false;
    this.dy = saved.dy;
    this.moved = saved.moved;
    this.maxY = saved.maxY;
  }

  private breakPage(y0: number): void {
    this.pdf.startPage({ landscape: this.options.landscape });
    this.spilled = true;
    this.moved = true;
    this.maxY = 0;
    this.slack = 0;
    this.dy = this.options.top - y0;
    this.drawHeader();
  }

  /**
   * ให้พื้นที่ y0–y1 (พิกัดต้นฉบับ) อยู่ในหน้าเดียวกัน — ใช้ก่อนวาดกลุ่มที่ต้องไม่ถูกแบ่งหน้า (เช่น ช่องลงนาม)
   * ไม่มีผลเมื่อเนื้อหายังอยู่ตำแหน่งเดิมของแบบ
   * `lead` = ระยะที่เพิ่ม (หรือลด เมื่อเป็นค่าลบ) เหนือกลุ่มแรกของหน้า เมื่อหน้านั้นไหลต่อท้ายเนื้อหาที่ล้นมาจากหน้าก่อน
   * เพื่อให้ช่องไฟระหว่างหัวข้อเท่ากับในแบบ
   */
  keep(y0: number, y1: number, lead = 0): void {
    if (this.inHeader) return;
    if (this.pending) {
      this.pending = false;
      this.dy = this.maxY + FLOW_GAP + lead - y0;
      this.moved = true;
    }
    if (this.moved && y1 + this.dy > this.limit && y0 + this.dy > this.options.top + 0.5) this.breakPage(y0);
  }

  private mark(y: number): void {
    if (!this.inHeader && y + this.dy > this.maxY) this.maxY = y + this.dy;
  }

  /* ---------- ข้อความและช่องกรอก ---------- */

  /** หนึ่งบรรทัดของแบบที่เส้นฐาน `b` */
  line(b: number, ...inputs: PartInput[]): void {
    const parts = flatten(inputs);
    if (parts.length === 0) return;
    const tallest = Math.max(...parts.map((part) => this.sizeOf(part)));
    this.keep(b - tallest * ASCENT, b + tallest * DESCENT);
    const y = b + this.dy;
    let label = '';
    for (const part of parts) {
      if (part.kind === 'text') {
        if (!part.text) continue;
        const size = part.size ?? this.size;
        // ช่องว่างท้ายข้อความเป็นเพียงเครื่องหมายว่าต้องเว้นวรรคเมื่อบรรทัดถูกพิมพ์ต่อกับบรรทัดถัดไป (ดู flowLines)
        const text = part.text.trimEnd();
        const width = part.anchor === 'start' && part.to === undefined ? 0 : this.pdf.widthOf(text, size, part.bold);
        const x = part.anchor === 'middle' ? part.x - width / 2 : part.anchor === 'end' ? part.x - width : part.x;
        // ช่องไฟที่เกลี่ยเพิ่มหลังอักขระแต่ละตัว (ยกเว้นตัวสุดท้าย) ให้ข้อความจบที่ตำแหน่งเดียวกับต้นฉบับ
        const glyphs = [...text].length;
        const characterSpacing = part.to !== undefined && glyphs > 1 ? (part.to - part.x - width) / (glyphs - 1) : 0;
        this.pdf.draw(text, x, y, size, part.bold, part.color, { characterSpacing });
        if (part.strike) {
          const index = text.indexOf(part.strike);
          if (index >= 0) {
            const before = text.slice(0, index);
            const from = x + this.pdf.widthOf(before, size, part.bold) + characterSpacing * [...before].length;
            const width = this.pdf.widthOf(part.strike, size, part.bold) + characterSpacing * ([...part.strike].length - 1);
            this.strikeThrough(from, from + width, y, size);
          }
        }
        if (part.text.trim().length > 1) label = part.text.trim();
      } else if (part.kind === 'field') {
        this.field(part, y, label);
      } else {
        this.check(part.x, y, part.shape, part.checked, part.size ?? this.size);
      }
    }
    this.mark(b + tallest * DESCENT);
  }

  private sizeOf(part: Part): number {
    if (part.kind === 'field') return part.options.size ?? this.size;
    return part.size ?? this.size;
  }

  /** ตำแหน่งเริ่มของส่วนในบรรทัด (ข้อความที่จัดกึ่งกลาง/ชิดขวา คิดจากความกว้างจริง) */
  private startOf(part: Part): number {
    if (part.kind === 'field') return part.x0;
    if (part.kind === 'check' || part.anchor === 'start') return part.x;
    const width = this.pdf.widthOf(part.text.trimEnd(), part.size ?? this.size, part.bold);
    return part.anchor === 'middle' ? part.x - width / 2 : part.x - width;
  }

  /**
   * บรรทัดที่มีช่องกรอกอยู่กลางประโยค (เช่น “เรื่อง ขออนุญาต…การแข่งขัน……และอนุมัติงบประมาณ”)
   * ค่าที่กรอกพอดีช่อง: ผลเหมือน line() ทุกประการ
   * ค่าที่ยาวกว่าช่อง: พิมพ์ค่าต่อจากข้อความข้างหน้า ข้อความที่ตามหลังเลื่อนไปทางขวา และขึ้นบรรทัดใหม่
   * เมื่อถึงขอบขวา เนื้อหาถัดลงไปเลื่อนลงตามจำนวนบรรทัดที่เพิ่ม (เหมือนพิมพ์แทนจุดในไฟล์ต้นฉบับ)
   */
  flowLine(b: number, flow: FlowOptions, ...inputs: PartInput[]): void {
    this.flowLines([[b, ...inputs]], flow);
  }

  /** เหมือน flowLine สำหรับย่อหน้าที่ต้นฉบับพิมพ์ต่อเนื่องกันหลายบรรทัด: จัดบรรทัดใหม่ทั้งย่อหน้าเมื่อมีช่องที่ค่าไม่พอดี */
  flowLines(rows: readonly (readonly [number, ...PartInput[]])[], flow: FlowOptions): void {
    const lines = rows.map(([b, ...inputs]) => ({ b, parts: flatten(inputs) })).filter((row) => row.parts.length > 0);
    const all = lines.flatMap((row) => row.parts);
    const head = all[0];
    const firstLine = lines[0];
    const lastLine = lines[lines.length - 1];
    if (!head || !firstLine || !lastLine) return;
    const tight = all.some((part) => {
      if (part.kind !== 'field' || !part.value) return false;
      const size = part.options.size ?? this.size;
      const pad = Math.min(2, (part.x1 - part.x0) * 0.04);
      // ย่ออักษรได้เล็กน้อย (ไม่เกิน 15%) ก่อนจะจัดบรรทัดใหม่
      return this.pdf.widthOf(part.value, size, part.options.bold === true) * FLOW_SHRINK > part.x1 - part.x0 - pad * 2;
    });
    if (!tight) {
      for (const row of lines) this.line(row.b, ...row.parts);
      return;
    }
    // ช่องที่ค่าไม่พอดี ได้พื้นที่เพิ่มจากที่เหลือในบรรทัดเดียวกันก่อน — ทุกบรรทัดรับได้ = คงการขึ้นบรรทัดของแบบไว้
    const balanced = lines.map((row) => this.rebalance(row.parts, flow));
    if (balanced.every((parts) => parts !== null)) {
      lines.forEach((row, index) => this.line(row.b, ...(balanced[index] ?? row.parts)));
      return;
    }

    // แตกย่อหน้าเป็นหน่วยที่ตัดบรรทัดได้ระหว่างกัน โดยคงช่องไฟระหว่างส่วนของต้นฉบับไว้
    const units: FlowUnit[] = [];
    let afterValue = false;
    for (const row of lines) {
      let previousEnd: number | null = null;
      // รอยต่อระหว่างสองบรรทัดของต้นฉบับ: เว้นช่องเมื่อบรรทัดก่อนจบด้วยเส้นประหรือเครื่องหมายวรรคตอน
      // (ข้อความไทยที่ต่อเนื่องกันข้ามบรรทัดพิมพ์ติดกัน — ข้อความของแบบที่ต้องเว้นวรรค ลงท้ายด้วยช่องว่างไว้ในตัวจัดหน้า)
      const joint = this.jointGap(units[units.length - 1], row.parts[0]);
      for (const part of row.parts) {
        const size = this.sizeOf(part);
        const space = this.pdf.widthOf(' ', size);
        const start = this.startOf(part);
        const original = previousEnd === null ? (joint ? space : 0) : Math.max(0, start - previousEnd);
        // ค่าที่กรอกมีช่องว่างคั่นจากข้อความข้างเคียงเสมอ
        const gap = afterValue ? Math.max(original, space) : original;
        if (part.kind === 'text') {
          if (!part.text) continue;
          // คำที่ถูกขีดฆ่าแยกเป็นหน่วยของตัวเอง เพื่อให้เส้นขีดตามคำไปเมื่อจัดบรรทัดใหม่
          const at = part.strike ? part.text.indexOf(part.strike) : -1;
          const segments: [string, boolean][] =
            at < 0 || !part.strike
              ? [[part.text, false]]
              : [
                  [part.text.slice(0, at), false],
                  [part.strike, true],
                  [part.text.slice(at + part.strike.length), false],
                ];
          let leading = true;
          for (const [segment, strike] of segments) {
            for (const text of breakUnits(segment)) {
              const width = this.pdf.widthOf(text, size, part.bold);
              units.push({
                kind: 'text',
                text,
                size,
                bold: part.bold,
                color: part.color,
                width,
                gap: leading ? gap : 0,
                strike,
                under: false,
              });
              leading = false;
            }
          }
          previousEnd = part.to ?? start + this.pdf.widthOf(part.text, size, part.bold);
          afterValue = false;
        } else if (part.kind === 'field') {
          if (part.value) {
            const bold = part.options.bold === true;
            breakUnits(part.value).forEach((text, index) => {
              const width = this.pdf.widthOf(text, size, bold);
              const joined = part.options.joined === true;
              const valueGap = index > 0 ? 0 : units.length === 0 ? 0 : joined ? original : Math.max(original, space);
              units.push({
                kind: 'text',
                text,
                size,
                bold,
                color: INK,
                width,
                gap: valueGap,
                strike: false,
                under: part.leader === 'under',
              });
            });
            afterValue = true;
          } else {
            if (part.leader !== 'none') units.push({ kind: 'leader', part, size, width: part.x1 - part.x0, gap });
            afterValue = false;
          }
          previousEnd = part.x1;
        } else {
          const width = SHAPES[part.shape].right * (size / 16);
          units.push({ kind: 'check', part, size, width, gap });
          previousEnd = part.x + width;
          afterValue = false;
        }
      }
    }
    if (units.length === 0) return;

    // จัดหน่วยลงบรรทัด: ขึ้นบรรทัดใหม่เมื่อเกินขอบขวา
    const placed: { x: number; unit: FlowUnit }[][] = [[]];
    const centered = flow.align === 'center';
    let x = centered ? flow.indent : this.startOf(head);
    for (const unit of units) {
      let current = placed[placed.length - 1] ?? [];
      const visible = unit.kind === 'text' ? this.pdf.widthOf(unit.text.trimEnd(), unit.size, unit.bold) : unit.width;
      if (current.length > 0 && x + unit.gap + visible > flow.right + 0.5) {
        current = [];
        placed.push(current);
        x = flow.indent;
      } else if (current.length > 0) {
        x += unit.gap;
      }
      // คำที่ขึ้นต้นบรรทัดใหม่ไม่ขึ้นต้นด้วยช่องว่าง
      if (unit.kind === 'text' && current.length === 0 && placed.length > 1) {
        const text = unit.text.trimStart();
        if (!text) continue;
        const width = this.pdf.widthOf(text, unit.size, unit.bold);
        current.push({ x, unit: { ...unit, text, width } });
        x += width;
        continue;
      }
      current.push({ x, unit });
      x += unit.width;
    }
    if (centered) {
      for (const row of placed) {
        const last = row[row.length - 1];
        if (!last) continue;
        const { unit } = last;
        const end = last.x + (unit.kind === 'text' ? this.pdf.widthOf(unit.text.trimEnd(), unit.size, unit.bold) : unit.width);
        const shift = Math.max(0, (flow.right - end) / 2);
        for (const item of row) item.x += shift;
      }
    }

    const tallest = Math.max(...all.map((part) => this.sizeOf(part)));
    const pitch = flow.pitch ?? (lines.length > 1 ? (lastLine.b - firstLine.b) / (lines.length - 1) : tallest * 1.13);
    placed.forEach((row, index) => {
      const base = lines[index]?.b ?? lastLine.b + (index - lines.length + 1) * pitch;
      // บรรทัดที่เพิ่มอยู่นอกตำแหน่งของแบบ: ตรวจขอบล่างและขึ้นหน้าใหม่ได้
      if (index >= lines.length) this.moved = true;
      this.keep(base - tallest * ASCENT, base + tallest * DESCENT);
      const y = base + this.dy;
      // คำที่อยู่ติดกันและรูปแบบเดียวกัน พิมพ์เป็นข้อความเดียว
      let run: { x: number; end: number; text: string; unit: Extract<FlowUnit, { kind: 'text' }> } | null = null;
      const flush = () => {
        if (run) {
          const text = run.text.trimEnd();
          this.pdf.draw(text, run.x, y, run.unit.size, run.unit.bold, run.unit.color);
          if (run.unit.under) {
            const end = run.x + this.pdf.widthOf(text, run.unit.size, run.unit.bold);
            this.leader('under', run.x - 1, end + 1, y, run.unit.size, run.unit.bold);
          }
          if (run.unit.strike) {
            this.strikeThrough(run.x, run.x + this.pdf.widthOf(text, run.unit.size, run.unit.bold), y, run.unit.size);
          }
        }
        run = null;
      };
      for (const { x: at, unit } of row) {
        if (unit.kind === 'text') {
          const open: typeof run = run;
          if (
            open &&
            Math.abs(open.end - at) < 0.01 &&
            open.unit.size === unit.size &&
            open.unit.bold === unit.bold &&
            open.unit.color === unit.color &&
            open.unit.strike === unit.strike &&
            open.unit.under === unit.under
          ) {
            open.text += unit.text;
            open.end = at + unit.width;
          } else {
            flush();
            run = { x: at, end: at + unit.width, text: unit.text, unit };
          }
          continue;
        }
        flush();
        if (unit.kind === 'leader') {
          const { part } = unit;
          if (part.leader !== 'none') {
            this.leader(part.leader, at, at + unit.width, y, unit.size, part.options.leaderBold === true, part.options.pattern);
          }
        } else {
          this.check(at, y, unit.part.shape, unit.part.checked, unit.size);
        }
      }
      flush();
      this.mark(base + tallest * DESCENT);
    });
    if (placed.length > lines.length) this.grow((placed.length - lines.length) * pitch);
    else if (flow.compact && placed.length < lines.length) this.shrink((lines.length - placed.length) * pitch);
  }

  /** ต้องเว้นช่องระหว่างหน่วยสุดท้ายของบรรทัดก่อนกับส่วนแรกของบรรทัดถัดไปหรือไม่ เมื่อสองบรรทัดถูกพิมพ์ต่อกัน */
  private jointGap(last: FlowUnit | undefined, next: Part | undefined): boolean {
    if (!last || !next) return false;
    // ช่องเดียวกันที่แบบแบ่งเส้นประไว้สองบรรทัด (ยังว่างทั้งคู่) พิมพ์เป็นเส้นประต่อเนื่อง
    if (last.kind === 'leader') return !(next.kind === 'field' && !next.value);
    if (last.kind !== 'text' || /\s$/u.test(last.text)) return false;
    if (/[.,;:!?)\]”"ๆฯ]$/u.test(last.text)) return true;
    return next.kind === 'text' && /^[(\[“"]/u.test(next.text);
  }

  /**
   * เกลี่ยพื้นที่ของช่องในบรรทัดเดียวกัน: ช่องที่ค่ายาวกว่าช่องได้พื้นที่เพิ่มจากที่ว่างท้ายบรรทัด
   * และจากช่องอื่นในบรรทัดที่ยังมีที่เหลือ ข้อความคงที่เลื่อนตามในแนวนอนเท่านั้น บรรทัดจบไม่เกินขอบขวา
   * คืน null เมื่อบรรทัดรับค่าไม่ไหว (ต้องจัดบรรทัดใหม่ทั้งย่อหน้า)
   */
  private rebalance(parts: readonly Part[], flow: FlowOptions): Part[] | null {
    const extent = (part: Part): readonly [number, number] => {
      const start = this.startOf(part);
      if (part.kind === 'field') return [part.x0, part.x1];
      if (part.kind === 'check') return [start, start + Math.max(0, SHAPES[part.shape].right) * (this.sizeOf(part) / 16)];
      const width =
        part.to !== undefined ? part.to - part.x : this.pdf.widthOf(part.text.trimEnd(), part.size ?? this.size, part.bold);
      return [start, start + width];
    };
    // พื้นที่ที่แต่ละช่องต้องการ และที่เหลือซึ่งแบ่งให้ช่องอื่นได้
    const plans = new Map<Part, { target: number; spare: number }>();
    let deficit = 0;
    let spareTotal = 0;
    for (const part of parts) {
      if (part.kind !== 'field') continue;
      const slot = part.x1 - part.x0;
      if (!part.value) {
        // ช่องที่ยังว่าง ย่อเส้นประได้บางส่วน
        const spare = slot * 0.4;
        plans.set(part, { target: slot, spare });
        spareTotal += spare;
        continue;
      }
      const size = part.options.size ?? this.size;
      const joined = part.options.joined === true;
      const natural = this.pdf.widthOf(part.value, size, part.options.bold === true);
      const need = natural + (joined ? 3 : 6);
      const pad = joined ? 0 : Math.min(2, slot * 0.04);
      if (natural * FLOW_SHRINK > slot - pad * 2) {
        plans.set(part, { target: need, spare: 0 });
        deficit += need - slot;
      } else {
        const spare = Math.max(0, slot - need);
        plans.set(part, { target: slot, spare });
        spareTotal += spare;
      }
    }
    if (deficit <= 0) return [...parts];
    const centered = flow.align === 'center';
    const rowStart = Math.min(...parts.map((part) => extent(part)[0]));
    const rowEnd = Math.max(...parts.map((part) => extent(part)[1]));
    // บรรทัดที่จัดกึ่งกลางขยายออกได้ทั้งสองข้าง
    const free = Math.max(0, flow.right - rowEnd) + (centered ? Math.max(0, rowStart - flow.indent) : 0);
    const take = Math.max(0, deficit - free);
    if (take > spareTotal + 0.01) return null;
    const ratio = spareTotal > 0 ? take / spareTotal : 0;
    for (const plan of plans.values()) plan.target -= plan.spare * ratio;
    // บรรทัดที่จัดกึ่งกลาง: คงจุดกึ่งกลางเดิมไว้ (ไม่เลยขอบซ้าย–ขวา)
    const growth = deficit - take;
    const recenter = centered
      ? Math.min(Math.max(rowStart - growth / 2, flow.indent), Math.max(flow.indent, flow.right - (rowEnd - rowStart + growth))) - rowStart
      : 0;

    // ส่วนที่อยู่ถัดจากช่องที่เปลี่ยนความกว้าง เลื่อนตามผลรวมของส่วนต่าง
    return parts.map((part) => {
      const start = extent(part)[0];
      let shift = recenter;
      for (const [field, plan] of plans) {
        if (field !== part && field.kind === 'field' && field.x1 <= start + 0.5) shift += plan.target - (field.x1 - field.x0);
      }
      if (part.kind === 'field') {
        const slot = part.x1 - part.x0;
        const target = plans.get(part)?.target ?? slot;
        // ช่องที่ความกว้างเปลี่ยน ใช้จุดระยะปกติแทนโครงเส้นประของต้นฉบับ (โครงเดิมนับจำนวนจุดตามความกว้างเดิม)
        const options = Math.abs(target - slot) > 0.5 ? { ...part.options, pattern: undefined } : part.options;
        return { ...part, x0: part.x0 + shift, x1: part.x0 + shift + target, options };
      }
      if (part.kind === 'check') return { ...part, x: part.x + shift };
      return { ...part, x: part.x + shift, to: part.to === undefined ? undefined : part.to + shift };
    });
  }

  /**
   * เส้นของช่อง (จุดไข่ปลาหรือขีดล่าง) จาก x0 ถึง x1
   * `mask` = ช่วงที่มีค่าพิมพ์อยู่: จุดในช่วงนั้นไม่พิมพ์ เหมือนพิมพ์ข้อความแทนจุดในไฟล์ต้นฉบับ
   */
  private leader(
    kind: 'dots' | 'under',
    x0: number,
    x1: number,
    y: number,
    size: number,
    bold: boolean,
    pattern?: string,
    mask?: readonly [number, number],
  ): void {
    // ชิ้นของเส้น: ข้อความของอักขระที่เรียงต่อกัน หรือช่องไฟ (ตัวเลข)
    const pieces: (string | number)[] = [];
    if (pattern) {
      for (const piece of pattern.split(' ')) {
        if (!piece) continue;
        if (piece.startsWith('+')) pieces.push(Number(piece.slice(1)));
        else pieces.push(piece.replace(/(\D)(\d+)/gu, (_match, glyph: string, count: string) => glyph.repeat(Number(count))));
      }
    } else {
      const glyph = kind === 'dots' ? '.' : '_';
      pieces.push(glyph.repeat(Math.max(1, Math.round((x1 - x0) / this.pdf.widthOf(glyph, size, bold)))));
    }
    let glyphs = 0;
    let natural = 0;
    for (const piece of pieces) {
      if (typeof piece === 'number') natural += piece;
      else {
        glyphs += [...piece].length;
        natural += this.pdf.widthOf(piece, size, bold);
      }
    }
    // เกลี่ยเศษที่เหลือระหว่างอักขระ ให้ปลายเส้นตรงกับต้นฉบับพอดี
    const spacing = glyphs > 1 ? (x1 - x0 - natural) / (glyphs - 1) : 0;
    const draw = (run: string, x: number) => this.pdf.draw(run, x, y, size, bold, INK, { characterSpacing: spacing });
    const advances = new Map<string, number>();
    const advanceOf = (glyph: string) => {
      let advance = advances.get(glyph);
      if (advance === undefined) {
        advance = this.pdf.widthOf(glyph, size, bold);
        advances.set(glyph, advance);
      }
      return advance;
    };
    let x = x0;
    // ช่วงของเส้นที่อยู่นอกค่า (เมื่อมี mask): เก็บไว้ก่อน เพื่อตัดเศษจุดที่เหลือโดดอยู่ข้างค่า
    const runs: { x: number; text: string; width: number }[] = [];
    for (const piece of pieces) {
      if (typeof piece === 'number') {
        x += piece;
        continue;
      }
      if (!mask) {
        draw(piece, x);
        x += this.pdf.widthOf(piece, size, bold) + spacing * [...piece].length;
        continue;
      }
      let run = '';
      let runX = x;
      let runWidth = 0;
      const push = () => {
        if (run) runs.push({ x: runX, text: run, width: runWidth });
        run = '';
        runWidth = 0;
      };
      for (const glyph of piece) {
        const advance = advanceOf(glyph);
        if (x + advance > mask[0] && x < mask[1]) {
          push();
        } else {
          if (!run) runX = x;
          run += glyph;
          runWidth += advance;
        }
        x += advance + spacing;
      }
      push();
    }
    if (!mask) return;
    // จุดที่เหลือข้างค่าเพียงหนึ่งหรือสองจุดไม่พิมพ์ (จุดโดดจะอ่านเป็นเครื่องหมายมหัพภาค)
    const lonely = this.pdf.widthOf('.', size, bold) * 2.6;
    const middle = (mask[0] + mask[1]) / 2;
    for (const before of [true, false]) {
      const side = runs.filter((run) => run.x < middle === before);
      if (side.reduce((sum, run) => sum + run.width, 0) < lonely) continue;
      for (const run of side) draw(run.text, run.x);
    }
  }

  private field(part: FieldPart, y: number, precedingLabel: string): void {
    const size = part.options.size ?? this.size;
    const leaderBold = part.options.leaderBold === true;
    if (!part.value) {
      if (part.leader !== 'none') this.leader(part.leader, part.x0, part.x1, y, size, leaderBold, part.options.pattern);
      return;
    }
    const bold = part.options.bold === true;
    const joined = part.options.joined === true;
    const pad = joined ? 0 : Math.min(2, (part.x1 - part.x0) * 0.04);
    const available = part.x1 - part.x0 - pad * 2;
    const fitted = this.fit(part.value, available, size, bold, part.options.min);
    if (fitted.truncated) {
      this.overflow.push({ label: part.options.label ?? precedingLabel, text: part.value });
    }
    const width = this.pdf.widthOf(fitted.text, fitted.size, bold);
    const align = joined ? 'left' : (part.options.align ?? 'center');
    const x =
      align === 'left'
        ? part.x0 + pad
        : align === 'right'
          ? part.x1 - pad - width
          : part.x0 + (part.x1 - part.x0 - width) / 2;
    if (part.leader !== 'none') {
      // ค่าพิมพ์บนเส้นฐานเดียวกับเส้นประ: จุดใต้ค่าไม่พิมพ์ (เส้นขีดล่างยังอยู่ใต้ค่า)
      const mask = part.leader === 'dots' ? this.maskFor(x, x + width) : undefined;
      this.leader(part.leader, part.x0, part.x1, y, size, leaderBold, part.options.pattern, mask);
    }
    this.pdf.draw(fitted.text, x, y, fitted.size, bold);
  }

  /** ช่วงของเส้นประที่ไม่พิมพ์เมื่อมีค่าอยู่ที่ from–to (เศษจุดที่เหลือโดดข้างค่า ตัดใน leader()) */
  private maskFor(from: number, to: number): readonly [number, number] {
    return [from - MASK_GAP, to + MASK_GAP];
  }

  /** ย่อขนาดอักษรให้ข้อความพอดีความกว้าง ถ้าย่อจนถึงขนาดเล็กสุดแล้วยังไม่พอ ตัดท้ายด้วย “…” */
  private fit(
    text: string,
    width: number,
    size: number,
    bold: boolean,
    min?: number,
  ): { text: string; size: number; truncated: boolean } {
    const smallest = Math.min(size, min ?? Math.max(9, size * 0.6));
    for (let current = size; current >= smallest - 0.01; current -= 0.5) {
      if (this.pdf.widthOf(text, current, bold) <= width) return { text, size: current, truncated: false };
    }
    const graphemes = [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(text)].map((item) => item.segment);
    let kept = graphemes.length;
    while (kept > 0 && this.pdf.widthOf(`${graphemes.slice(0, kept).join('')}…`, smallest, bold) > width) kept -= 1;
    return { text: `${graphemes.slice(0, kept).join('').trimEnd()}…`, size: smallest, truncated: true };
  }

  /**
   * ช่องหลายบรรทัด: วาดเส้นของแต่ละบรรทัดตามแบบ แล้วพิมพ์ข้อความต่อเนื่องกันไปตามบรรทัด
   * ข้อความที่ยาวเกินจำนวนบรรทัดของแบบ ได้บรรทัดเพิ่มด้วยระยะเดิม และเนื้อหาถัดไปเลื่อนลงตาม
   */
  block(leaders: readonly Leader[], value: string | null | undefined, options: BlockOptions = {}): void {
    const first = leaders[0];
    const last = leaders[leaders.length - 1];
    if (!first || !last) return;
    const base = options.size ?? this.size;
    const bold = options.bold === true;
    const leaderKind = options.leader ?? 'dots';
    const pad = 2;
    const previous = leaders[leaders.length - 2];
    const pitch = options.pitch ?? (previous ? last[0] - previous[0] : base * 1.13);
    const widthAt = (index: number) => {
      const [, x0, x1] = leaders[Math.min(index, leaders.length - 1)] ?? last;
      return x1 - x0 - pad * 2 - (index === 0 ? (options.indent ?? 0) : 0);
    };
    const text = (value ?? '').replace(/\r\n?/g, '\n').trim();
    const wrap = (size: number) => (text ? this.wrapInto(text, widthAt, size, bold) : []);

    // ขนาดเดิมก่อน ถ้าเกินจำนวนบรรทัดของแบบเล็กน้อยให้ย่ออักษร ถ้ายังไม่พอจึงเพิ่มบรรทัดด้วยขนาดเดิม
    let size = base;
    let lines = wrap(base);
    if (lines.length > leaders.length) {
      const smallest = options.min ?? (options.fixed ? Math.max(8, base * 0.6) : base - 2);
      for (let current = base - 0.5; current >= smallest - 0.01; current -= 0.5) {
        const attempt = wrap(current);
        if (attempt.length <= leaders.length) {
          size = current;
          lines = attempt;
          break;
        }
      }
      if (options.fixed && lines.length > leaders.length) {
        // ย่อถึงขนาดเล็กสุดแล้วยังเกินกรอบ: บรรทัดสุดท้ายของกรอบรับข้อความที่เหลือเท่าที่พอ แล้วลงท้ายด้วย “…”
        size = smallest;
        const all = wrap(smallest);
        const lastIndex = leaders.length - 1;
        const rest = all.slice(lastIndex).join(' ');
        lines = [...all.slice(0, lastIndex), this.fit(rest, widthAt(lastIndex), smallest, bold, smallest).text];
        this.overflow.push({ label: options.label ?? '', text: text.replace(/\s+/g, ' ') });
      }
    }

    const total = Math.max(leaders.length, lines.length);
    for (let index = 0; index < total; index += 1) {
      const [, x0, x1] = leaders[Math.min(index, leaders.length - 1)] ?? last;
      const pattern = leaders[index]?.[3];
      const b = index < leaders.length ? (leaders[index]?.[0] ?? last[0]) : last[0] + (index - leaders.length + 1) * pitch;
      // บรรทัดที่เพิ่มอยู่นอกตำแหน่งของแบบ: ตรวจขอบล่างและขึ้นหน้าใหม่ได้
      if (index >= leaders.length) this.moved = true;
      this.keep(b - base * ASCENT, b + base * DESCENT);
      const y = b + this.dy;
      const content = lines[index];
      const indent = index === 0 ? (options.indent ?? 0) : 0;
      if (leaderKind !== 'none') {
        // บรรทัดที่มีข้อความ: เส้นประเริ่มหลังข้อความ
        const mask =
          content && leaderKind === 'dots'
            ? this.maskFor(x0 - 1, x0 + pad + indent + this.pdf.widthOf(content, size, bold))
            : undefined;
        this.leader(leaderKind, x0, x1, y, base, false, pattern, mask);
      }
      if (content) this.pdf.draw(content, x0 + pad + indent, y, size, bold);
      this.mark(b + base * DESCENT);
    }
    const extra = total - leaders.length;
    if (extra > 0) this.grow(extra * pitch);
  }

  /** เลื่อนเนื้อหาที่อยู่ถัดลงไปทั้งหมดลงอีก `points` */
  grow(points: number): void {
    if (points <= 0) return;
    this.dy += points;
    this.slack += points;
    this.moved = true;
  }

  /** ดึงเนื้อหาที่อยู่ถัดลงไปขึ้น `points` (บรรทัดของแบบที่ไม่ได้ใช้) — คืนตำแหน่งเดิมด้วย settle() */
  private shrink(points: number): void {
    if (points <= 0) return;
    this.dy -= points;
    this.slack -= points;
    this.moved = true;
  }

  /**
   * คืนเนื้อหาถัดจากนี้กลับตำแหน่งเดิมของแบบ เมื่อเนื้อหาก่อนหน้าถูกดึงขึ้น (compact)
   * ที่ว่างที่เหลือจึงอยู่เหนือจุดนี้ เช่น เหนือชื่อผู้ลงนาม
   */
  settle(): void {
    if (this.slack >= 0) return;
    this.dy -= this.slack;
    this.slack = 0;
  }

  /**
   * ใช้ที่ว่างของแบบ (ไม่เกิน `points`) ชดเชยบรรทัดที่เพิ่มขึ้นก่อนหน้า — เรียกก่อนวาดเนื้อหาที่อยู่ใต้ที่ว่างนั้น
   * แบบที่ส่วนล่างต้องอยู่ตำแหน่งเดิม (เช่น ส่วนตัดตามรอยประ) จึงไม่เลื่อนเมื่อข้อความยาวขึ้นเล็กน้อย
   */
  absorb(points: number): void {
    const take = Math.min(points, this.slack);
    if (take <= 0) return;
    this.dy -= take;
    this.slack -= take;
  }

  /** ความกว้างของข้อความด้วยฟอนต์ของแบบ */
  measure(text: string, size?: number, bold = false): number {
    return this.pdf.widthOf(text, size ?? this.size, bold);
  }

  /** ตัดข้อความลงบรรทัดที่กว้างไม่เท่ากัน (บรรทัดว่างในข้อความ = ขึ้นบรรทัดใหม่) */
  private wrapInto(text: string, widthAt: (index: number) => number, size: number, bold: boolean): string[] {
    const measure = (value: string) => this.pdf.widthOf(value, size, bold);
    const lines: string[] = [];
    const graphemes = new Intl.Segmenter('th', { granularity: 'grapheme' });
    for (const paragraph of text.split('\n')) {
      const content = paragraph.replace(/\s+/g, ' ').trim();
      if (!content) continue;
      let line = '';
      const flush = () => {
        lines.push(line.trimEnd());
        line = '';
      };
      for (const unit of breakUnits(content)) {
        const limit = Math.max(8, widthAt(lines.length));
        if (measure((line + unit).trimEnd()) <= limit) {
          line += unit;
          continue;
        }
        if (line.trim()) flush();
        let piece = unit.trimStart();
        // หน่วยที่ยาวกว่าบรรทัด (เช่น URL) ตัดตามกลุ่มอักขระ
        while (piece && measure(piece) > Math.max(8, widthAt(lines.length))) {
          const room = Math.max(8, widthAt(lines.length));
          let head = '';
          for (const { segment } of graphemes.segment(piece)) {
            if (head && measure(head + segment) > room) break;
            head += segment;
          }
          lines.push(head);
          piece = piece.slice(head.length);
        }
        line = piece;
      }
      if (line.trim()) flush();
    }
    return lines;
  }

  /** เส้นขีดฆ่ากลางตัวอักษร จาก x0 ถึง x1 ของบรรทัดที่เส้นฐาน y (พิกัดบนหน้า) */
  private strikeThrough(x0: number, x1: number, y: number, size: number): void {
    const level = y - size * 0.26;
    this.stroke(x0 - 0.6, level, x1 + 0.6, level, Math.max(0.6, size * 0.045));
  }

  /**
   * บรรทัดท้ายหน้าของแบบ (เช่น คำขวัญของโรงเรียน): อยู่ตำแหน่งเดิมของหน้าเสมอ ไม่เลื่อนตามเนื้อหาที่ยาวขึ้น
   * ถ้าเนื้อหาที่เลื่อนลงมาเลยตำแหน่งนั้นแล้ว พิมพ์ต่อท้ายเนื้อหา หรือขึ้นหน้าใหม่ที่ตำแหน่งเดิมเมื่อไม่มีที่เหลือ
   */
  pinLine(b: number, ...inputs: PartInput[]): void {
    const parts = flatten(inputs);
    if (parts.length === 0) return;
    const tallest = Math.max(...parts.map((part) => this.sizeOf(part)));
    this.pending = false;
    let dy = 0;
    if (this.maxY + 4 > b - tallest * ASCENT) {
      const after = this.maxY + FLOW_GAP + tallest * ASCENT;
      if (after + tallest * DESCENT <= this.limit) dy = after - b;
      else this.breakPage(b - tallest * ASCENT);
    }
    const saved = { dy: this.dy, moved: this.moved };
    this.dy = dy;
    this.moved = false;
    this.line(b, ...parts);
    this.dy = saved.dy;
    this.moved = saved.moved;
  }

  /* ---------- ตาราง ---------- */

  /**
   * แถวของตาราง: วาดเส้นตาราง (เส้นนอนของทุกแถวและเส้นตั้ง) ตามตำแหน่งของแบบ แล้วพิมพ์ข้อมูลลงในช่อง
   *   - ข้อความที่ยาวกว่าช่อง ถูกตัดบรรทัดและใช้แถวของแบบหลายแถวรวมกัน (ไม่ขีดเส้นคั่นภายใน)
   *   - ข้อมูลที่เกินจำนวนแถวของแบบ ได้แถวเพิ่มด้วยความสูงเดิม ขึ้นหน้าใหม่พร้อมหัวตารางเมื่อเกินขอบล่าง
   */
  table(options: TableOptions): void {
    const { xs, ys } = options;
    const slots = ys.length - 1;
    const tableTop = ys[0] ?? 0;
    const tableBottom = ys[slots] ?? tableTop;
    if (slots < 1 || xs.length < 2) return;
    const pitch = (tableBottom - tableTop) / slots;
    const size = options.size ?? this.size;
    const pad = options.pad ?? 3;
    const lineWidth = options.lineWidth ?? 0.5;
    const base = options.base ?? pitch / 2 + size * 0.3;
    const left = xs[0] ?? 0;
    const right = xs[xs.length - 1] ?? left;
    const slotTop = (index: number) => (index <= slots ? (ys[index] ?? tableTop) : tableBottom + (index - slots) * pitch);

    // เตรียมข้อความของแต่ละช่อง: บรรทัดเดียว (ย่ออักษรได้) หรือหลายบรรทัด
    const prepared = options.rows.map((row) => {
      const cells = xs.slice(0, -1).map((x0, column) => {
        const raw = row[column];
        const cell = typeof raw === 'object' && raw !== null ? raw : { text: raw };
        // การขึ้นบรรทัดใหม่ที่ผู้กรอกพิมพ์ไว้ในช่อง (เช่น รายชื่อคนละบรรทัด) คงไว้
        const paragraphs = (cell.text ?? '').split(/\r?\n/).map(clean).filter(Boolean);
        const text = paragraphs.join(' ');
        const bold = cell.bold === true;
        const width = (xs[column + 1] ?? x0) - x0 - pad * 2;
        const align = cell.align ?? options.align?.[column] ?? 'left';
        const tick = cell.tick === true;
        if (!text) return { lines: [] as string[], size, bold, align, tick };
        const nowrap = options.nowrap?.[column] === true;
        if (paragraphs.length > 1 && !nowrap) {
          const fits = (current: number) => paragraphs.every((line) => this.pdf.widthOf(line, current, bold) <= width);
          for (let current = size; current >= size * 0.8 - 0.01; current -= 0.5) {
            if (fits(current)) return { lines: paragraphs, size: current, bold, align, tick };
          }
          const pieces = paragraphs.flatMap((line) => breakUnits(line).map((unit) => unit.trim()).filter(Boolean));
          let wrapSize = size;
          while (wrapSize > size * 0.7 && Math.max(...pieces.map((unit) => this.pdf.widthOf(unit, wrapSize, bold))) > width) {
            wrapSize -= 0.5;
          }
          return { lines: this.wrapInto(paragraphs.join('\n'), () => width, wrapSize, bold), size: wrapSize, bold, align, tick };
        }
        const smallest = nowrap ? Math.max(8, size * 0.55) : size * 0.8;
        for (let current = size; current >= smallest - 0.01; current -= 0.5) {
          if (this.pdf.widthOf(text, current, bold) <= width) return { lines: [text], size: current, bold, align, tick };
        }
        if (nowrap) return { lines: [this.fit(text, width, smallest, bold, smallest).text], size: smallest, bold, align, tick };
        // หลายบรรทัด: ย่ออักษรจนคำที่ยาวที่สุดอยู่ในบรรทัดเดียวได้ (ไม่ตัดกลางคำ) แล้วจึงตัดบรรทัด
        const units = breakUnits(text).map((unit) => unit.trim()).filter(Boolean);
        let wrapSize = size;
        const widest = (current: number) => Math.max(...units.map((unit) => this.pdf.widthOf(unit, current, bold)));
        while (wrapSize > size * 0.7 && widest(wrapSize) > width) wrapSize -= 0.5;
        return { lines: this.wrapInto(text, () => width, wrapSize, bold), size: wrapSize, bold, align, tick };
      });
      return { cells, span: Math.max(1, ...cells.map((cell) => cell.lines.length)) };
    });

    const innerWidth = options.innerWidth ?? lineWidth;
    const bottomWidth = options.bottomWidth ?? lineWidth;
    const totalSlots = Math.max(
      slots,
      prepared.reduce((sum, row) => sum + row.span, 0),
    );
    let slot = 0;
    let segmentStart = 0;
    const rule = (y: number, width = lineWidth) => this.stroke(left, y + this.dy, right, y + this.dy, width);
    const ruleBelow = () => rule(slotTop(slot), slot >= totalSlots ? bottomWidth : innerWidth);
    const closeSegment = (end: number) => {
      const y0 = slotTop(segmentStart) + this.dy;
      const y1 = slotTop(end) + this.dy;
      for (const x of xs) this.stroke(x, y0, x, y1, lineWidth);
      this.mark(slotTop(end));
    };
    const place = (span: number) => {
      const beyond = slot + span > slots;
      if (!(this.moved || beyond)) return;
      if (slotTop(slot + span) + this.dy <= this.limit) return;
      if (slot === segmentStart && slotTop(slot) + this.dy <= this.options.top + (tableTop - (options.header?.top ?? tableTop)) + 0.5) return;
      // ปิดตารางของหน้านี้ แล้วขึ้นหน้าใหม่พร้อมหัวตาราง
      closeSegment(slot);
      const headerTop = options.header?.top ?? tableTop;
      this.breakPage(headerTop);
      if (options.header) options.header.draw(this);
      this.dy = this.options.top + (tableTop - headerTop) - slotTop(slot);
      segmentStart = slot;
      rule(slotTop(slot));
    };

    this.keep(tableTop, slotTop(Math.min(slots, prepared[0]?.span ?? 1)));
    rule(tableTop);
    for (const row of prepared) {
      place(row.span);
      const top = slotTop(slot);
      row.cells.forEach((cell, column) => {
        const x0 = xs[column] ?? left;
        const x1 = xs[column + 1] ?? right;
        cell.lines.forEach((content, index) => {
          const width = this.pdf.widthOf(content, cell.size, cell.bold);
          const x =
            cell.align === 'center' ? x0 + (x1 - x0 - width) / 2 : cell.align === 'right' ? x1 - pad - width : x0 + pad;
          this.pdf.draw(content, x, top + base + index * pitch + this.dy, cell.size, cell.bold);
        });
        if (cell.tick) {
          // เครื่องหมายถูกกลางช่อง ในแถวแรกของรายการ
          const box = size * 0.62;
          const cx = (x0 + x1) / 2;
          const cy = top + pitch / 2 + this.dy;
          this.tick(cx - box / 2, cy - box / 2, cx + box / 2, cy + box / 2, Math.max(0.9, size * 0.07));
        }
      });
      slot += row.span;
      ruleBelow();
    }
    // แถวว่างที่เหลือของแบบ
    while (slot < slots) {
      slot += 1;
      ruleBelow();
    }
    closeSegment(slot);
    if (slot > slots) this.grow((slot - slots) * pitch);
  }

  /* ---------- เส้น กรอบ ตรา และช่องทำเครื่องหมาย ---------- */

  private stroke(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    color: string = INK,
    dash?: readonly [number, number],
  ): void {
    const { doc } = this.pdf;
    doc.save();
    doc.lineWidth(width).strokeColor(color).lineCap('butt');
    if (dash) doc.dash(dash[0], { space: dash[1] });
    doc.moveTo(x0, y0).lineTo(x1, y1).stroke();
    doc.restore();
  }

  hline(y: number, x0: number, x1: number, width = 0.5, color: string = INK, dash?: readonly [number, number]): void {
    this.keep(y, y);
    this.stroke(x0, y + this.dy, x1, y + this.dy, width, color, dash);
    this.mark(y);
  }

  vline(x: number, y0: number, y1: number, width = 0.5, color: string = INK, dash?: readonly [number, number]): void {
    this.keep(y0, y1);
    this.stroke(x, y0 + this.dy, x, y1 + this.dy, width, color, dash);
    this.mark(y1);
  }

  /** เส้นนอนหลายเส้นที่มีช่วง x เดียวกัน */
  hlines(ys: readonly number[], x0: number, x1: number, width = 0.5): void {
    for (const y of ys) this.hline(y, x0, x1, width);
  }

  /** เส้นตั้งหลายเส้นที่มีช่วง y เดียวกัน */
  vlines(xs: readonly number[], y0: number, y1: number, width = 0.5): void {
    for (const x of xs) this.vline(x, y0, y1, width);
  }

  rect(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    options: { width?: number; color?: string; dash?: readonly [number, number]; fill?: string } = {},
  ): void {
    this.keep(y0, y1);
    const { doc } = this.pdf;
    doc.save();
    doc.rect(x0, y0 + this.dy, x1 - x0, y1 - y0);
    if (options.fill) {
      doc.fillColor(options.fill).fill();
    } else {
      doc.lineWidth(options.width ?? 0.75).strokeColor(options.color ?? INK);
      if (options.dash) doc.dash(options.dash[0], { space: options.dash[1] });
      doc.stroke();
    }
    doc.restore();
    doc.fillColor(INK);
    this.mark(y1);
  }

  /** ตราจากไฟล์ใน assets/emblems ในกรอบ x0,y0–x1,y1 ของต้นฉบับ (ไม่มีไฟล์ = เว้นว่าง) */
  emblem(kind: Emblem, x0: number, y0: number, x1: number, y1: number): void {
    this.keep(y0, y1);
    this.pdf.emblem(kind, x0, y0 + this.dy, x1 - x0, y1 - y0);
    this.mark(y1);
  }

  /** ช่องทำเครื่องหมายที่วาดเป็นกรอบสี่เหลี่ยมในต้นฉบับ (ไม่ใช่อักขระ) */
  tickBox(x0: number, y0: number, x1: number, y1: number, checked: boolean, width = 0.75): void {
    this.rect(x0, y0, x1, y1, { width });
    if (checked) this.tick(x0, y0 + this.dy, x1, y1 + this.dy, Math.max(0.9, width * 1.3));
  }

  /** เครื่องหมายถูกในพื้นที่ที่กำหนด (ใช้กับตัวเลือกที่ต้นฉบับพิมพ์เป็นตัวอักษร เช่น วงกลม “O”) */
  tickAt(x0: number, y0: number, x1: number, y1: number, weight = 1.1): void {
    this.tick(x0, y0 + this.dy, x1, y1 + this.dy, weight);
  }

  private tick(x0: number, y0: number, x1: number, y1: number, weight: number): void {
    const width = x1 - x0;
    const height = y1 - y0;
    const { doc } = this.pdf;
    doc.save();
    doc.lineWidth(weight).strokeColor(INK).lineCap('round').lineJoin('round');
    doc
      .moveTo(x0 + width * 0.2, y0 + height * 0.52)
      .lineTo(x0 + width * 0.42, y0 + height * 0.8)
      .lineTo(x0 + width * 0.86, y0 + height * 0.12)
      .stroke();
    doc.restore();
  }

  private check(x: number, y: number, shape: CheckShape, checked: boolean, size: number): void {
    const metrics = SHAPES[shape];
    const scale = size / 16;
    const stroke = metrics.stroke * scale;
    const x0 = x + metrics.left * scale;
    const x1 = x + metrics.right * scale;
    const y0 = y - metrics.top * scale;
    const y1 = y - metrics.bottom * scale;
    const { doc } = this.pdf;
    doc.save();
    doc.lineWidth(stroke).strokeColor(INK);
    if (metrics.round) {
      doc.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0 - stroke) / 2, (y1 - y0 - stroke) / 2).stroke();
    } else {
      doc.rect(x0 + stroke / 2, y0 + stroke / 2, x1 - x0 - stroke, y1 - y0 - stroke).stroke();
    }
    doc.restore();
    if (checked) this.tick(x0, y0, x1, y1, Math.max(0.8, stroke * 1.15));
  }

  /** สัญลักษณ์กรรไกรของเส้น “ตัดตามรอยประ” — `x` คือจุดเริ่มของสัญลักษณ์ในต้นฉบับ */
  scissors(x: number, b: number, size = 16): void {
    const scale = size / 16;
    const y = b + this.dy;
    const left = x + 1.3 * scale;
    const right = x + 17.18 * scale;
    const top = y - 11.41 * scale;
    const bottom = y + 0.14 * scale;
    const radius = 2.3 * scale;
    const { doc } = this.pdf;
    doc.save();
    doc.lineWidth(0.9 * scale).strokeColor(INK).lineCap('round');
    doc.circle(left + radius, top + radius, radius).stroke();
    doc.circle(left + radius, bottom - radius, radius).stroke();
    doc.moveTo(left + radius * 1.9, top + radius * 1.5).lineTo(right, bottom - radius * 0.9).stroke();
    doc.moveTo(left + radius * 1.9, bottom - radius * 1.5).lineTo(right, top + radius * 0.9).stroke();
    doc.restore();
  }

  /** เครื่องหมายคูณ (×) ของสูตรในแบบ — ต้นฉบับใช้อักขระของฟอนต์สัญลักษณ์ จึงวาดเป็นเส้นตามขนาดเดิม */
  times(x: number, b: number, size = 16): void {
    const scale = size / 14.04;
    const y = b + this.dy;
    const { doc } = this.pdf;
    doc.save();
    doc.lineWidth(0.75 * scale).strokeColor(INK).lineCap('butt');
    doc.moveTo(x + 1.38 * scale, y - 6.24 * scale).lineTo(x + 6.8 * scale, y - 0.82 * scale).stroke();
    doc.moveTo(x + 1.38 * scale, y - 0.82 * scale).lineTo(x + 6.8 * scale, y - 6.24 * scale).stroke();
    doc.restore();
  }

  /**
   * ชื่อในวงเล็บใต้เส้นลงชื่อ จัดกึ่งกลางที่ `cx`
   * ไม่ทราบชื่อ = วงเล็บกับเส้นประกว้าง `blank` ให้เขียนเอง (ระบบไม่ใส่ชื่อบุคคลที่ไม่ได้มาจากฐานข้อมูลหรือผู้จัดทำ)
   */
  name(b: number, cx: number, value: string | null | undefined, blank = 150, size?: number): void {
    const fontSize = size ?? this.size;
    const text = clean(value);
    if (text) {
      // ชื่อยาวกว่าช่องได้เล็กน้อย (ล้นออกสองข้างเท่ากัน) ถ้ายาวกว่านั้นย่ออักษรลง — ไม่ตัดชื่อ
      const room = blank + 48;
      const label = `(${text})`;
      let fitted = fontSize;
      while (fitted > fontSize * 0.7 && this.pdf.widthOf(label, fitted) > room) fitted -= 0.5;
      // ชื่อที่ยาวมากและอยู่ใกล้ขอบกระดาษ เลื่อนเข้าด้านในเท่าที่จำเป็น ไม่ให้ล้นขอบ
      const edge = 28;
      const width = this.pdf.widthOf(label, fitted);
      const x = Math.min(Math.max(cx - width / 2, edge), Math.max(edge, this.pdf.page.width - edge - width));
      this.line(b, t(x, label, fitted));
      return;
    }
    const open = this.pdf.widthOf('(', fontSize);
    this.line(b, t(cx - blank / 2 - open, '(', fontSize), f(cx - blank / 2, cx + blank / 2, '', { size: fontSize }), t(cx + blank / 2, ')', fontSize));
  }
}

function flatten(inputs: readonly PartInput[]): Part[] {
  const parts: Part[] = [];
  for (const input of inputs) {
    if (!input) continue;
    if (Array.isArray(input)) parts.push(...flatten(input as readonly PartInput[]));
    else parts.push(input as Part);
  }
  return parts;
}
