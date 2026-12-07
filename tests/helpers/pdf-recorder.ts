/**
 * บันทึกสิ่งที่ถูกวาดลงเอกสาร PDF (ข้อความ เส้น กรอบ ตรา และการขึ้นหน้า) เพื่อใช้ตรวจตำแหน่งในการทดสอบ
 *
 * ครอบคำสั่งวาดของตัวสร้างเอกสารจริง (ฟอนต์จริง) — ตำแหน่งและความกว้างที่บันทึกได้จึงเท่ากับเอกสารที่ออกจริง
 * หน่วยเป็น pt วัดจากมุมซ้ายบนของหน้า, `y` ของข้อความคือเส้นฐานของตัวอักษร
 */
import type { PdfBuilder } from '@/lib/pdf/builder';

export interface DrawnText {
  page: number;
  text: string;
  x: number;
  y: number;
  size: number;
  bold: boolean;
  color: string;
  /** ช่องไฟที่เพิ่มหลังอักขระแต่ละตัว */
  spacing: number;
}

/** เส้นที่ลากต่อเนื่องกัน: 2 จุด = เส้นตรง, 3 จุดขึ้นไป = เส้นหัก (เช่น เครื่องหมายถูก) */
export interface DrawnPath {
  page: number;
  points: [number, number][];
  width: number;
}

export interface DrawnShape {
  page: number;
  kind: 'rect' | 'ellipse';
  /** rect: x, y, กว้าง, สูง — ellipse: จุดศูนย์กลาง x, y, รัศมีแนวนอน, รัศมีแนวตั้ง */
  box: [number, number, number, number];
  width: number;
  filled: boolean;
}

export interface DrawnEmblem {
  page: number;
  kind: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Recording {
  pages: { landscape: boolean }[];
  texts: DrawnText[];
  paths: DrawnPath[];
  shapes: DrawnShape[];
  emblems: DrawnEmblem[];
  /** ลำดับของทุกอย่างที่วาด (ใช้ทำข้อความสำหรับเทียบผลทั้งหน้า) */
  log: string[];
  /** หยุดบันทึก (เช่น ก่อนปิดเอกสาร ซึ่งเพิ่มบรรทัดอ้างอิงของระบบที่ขอบล่าง) */
  stop(): void;
}

const INK = '#000000';

const num = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
};

/** ย่ออักขระที่ซ้ำกันยาว ๆ (เส้นประของช่องกรอก) ให้อ่านง่ายในผลเทียบ: “.....” → “.{5}” */
const compact = (text: string) => text.replace(/(.)\1{3,}/gu, (run, glyph: string) => `${glyph}{${[...run].length}}`);

type Chainable = Record<string, (...args: never[]) => unknown>;

export function recordPdf(pdf: PdfBuilder): Recording {
  let active = true;
  const recording: Recording = {
    pages: [],
    texts: [],
    paths: [],
    shapes: [],
    emblems: [],
    log: [],
    stop: () => {
      active = false;
    },
  };
  const page = () => recording.pages.length;

  const startPage = pdf.startPage.bind(pdf);
  pdf.startPage = (options = {}) => {
    startPage(options);
    if (!active) return;
    recording.pages.push({ landscape: options.landscape === true });
    recording.log.push(`== page ${page()} ${options.landscape ? 'landscape' : 'portrait'}`);
  };

  const draw = pdf.draw.bind(pdf);
  pdf.draw = (text, x, baseline, size, bold = false, color = INK, options = {}) => {
    draw(text, x, baseline, size, bold, color, options);
    if (!active || !text) return;
    const spacing = options.characterSpacing ?? 0;
    recording.texts.push({ page: page(), text, x, y: baseline, size, bold, color, spacing });
    recording.log.push(
      [
        'T',
        num(size),
        bold ? 'b' : 'r',
        num(x),
        num(baseline),
        ...(Math.abs(spacing) >= 0.005 ? [`sp${num(spacing)}`] : []),
        ...(color === INK ? [] : [color]),
        compact(text),
      ].join(' '),
    );
  };

  const emblem = pdf.emblem.bind(pdf);
  pdf.emblem = (kind, x, y, width, height) => {
    const drawn = emblem(kind, x, y, width, height);
    if (active && drawn) {
      recording.emblems.push({ page: page(), kind, x, y, width, height });
      recording.log.push(`I ${kind} ${num(x)} ${num(y)} ${num(width)} ${num(height)}`);
    }
    return drawn;
  };

  // เส้นและกรอบ: เก็บไว้จนถึงคำสั่ง stroke/fill ซึ่งเป็นจุดที่รู้ความหนาของเส้น
  const doc = pdf.doc as unknown as Chainable;
  let lineWidth = 1;
  let nested = 0;
  let pendingPaths: [number, number][][] = [];
  let pendingShapes: { kind: DrawnShape['kind']; box: DrawnShape['box'] }[] = [];
  const wrap = (name: string, before: (...args: number[]) => void, isolate = false) => {
    const original = doc[name];
    if (!original) throw new Error(`pdfkit has no method ${name}`);
    doc[name] = ((...args: number[]) => {
      if (active && nested === 0) before(...args);
      // คำสั่งรูปทรงของ pdfkit เรียก moveTo/lineTo ภายใน — ไม่นับซ้ำ
      if (isolate) nested += 1;
      try {
        return (original as (...inner: number[]) => unknown).apply(pdf.doc, args);
      } finally {
        if (isolate) nested -= 1;
      }
    }) as never;
  };
  wrap('lineWidth', (width = 1) => {
    lineWidth = width;
  });
  wrap('moveTo', (x = 0, y = 0) => {
    pendingPaths.push([[x, y]]);
  });
  wrap('lineTo', (x = 0, y = 0) => {
    pendingPaths[pendingPaths.length - 1]?.push([x, y]);
  });
  wrap('rect', (x = 0, y = 0, width = 0, height = 0) => pendingShapes.push({ kind: 'rect', box: [x, y, width, height] }), true);
  wrap(
    'ellipse',
    (x = 0, y = 0, rx = 0, ry = rx) => pendingShapes.push({ kind: 'ellipse', box: [x, y, rx, ry] }),
    true,
  );
  wrap('circle', (x = 0, y = 0, radius = 0) => pendingShapes.push({ kind: 'ellipse', box: [x, y, radius, radius] }), true);
  const paint = (filled: boolean) => () => {
    for (const points of pendingPaths) {
      if (points.length < 2) continue;
      recording.paths.push({ page: page(), points, width: lineWidth });
      recording.log.push(`P ${num(lineWidth)} ${points.map(([x, y]) => `${num(x)},${num(y)}`).join(' ')}`);
    }
    for (const shape of pendingShapes) {
      recording.shapes.push({ page: page(), ...shape, width: lineWidth, filled });
      recording.log.push(
        `${shape.kind === 'rect' ? 'R' : 'E'} ${filled ? 'fill' : num(lineWidth)} ${shape.box.map(num).join(' ')}`,
      );
    }
    pendingPaths = [];
    pendingShapes = [];
  };
  wrap('stroke', paint(false));
  wrap('fill', paint(true));

  return recording;
}

/** ตำแหน่งซ้าย–ขวาของอักขระแต่ละตัวของข้อความที่วาด (คิดช่องไฟระหว่างอักขระด้วย) */
export function glyphSpans(pdf: PdfBuilder, drawn: DrawnText): { glyph: string; x0: number; x1: number }[] {
  const spans: { glyph: string; x0: number; x1: number }[] = [];
  let x = drawn.x;
  for (const glyph of drawn.text) {
    const advance = pdf.widthOf(glyph, drawn.size, drawn.bold);
    spans.push({ glyph, x0: x, x1: x + advance });
    x += advance + drawn.spacing;
  }
  return spans;
}

/** ปลายขวาของข้อความที่วาด */
export function endOf(pdf: PdfBuilder, drawn: DrawnText): number {
  const glyphs = [...drawn.text].length;
  return drawn.x + pdf.widthOf(drawn.text, drawn.size, drawn.bold) + drawn.spacing * Math.max(0, glyphs - 1);
}

const LEADER = /^[.…_]+$/u;

/** ข้อความที่เป็นเส้นประ/เส้นขีดล่างของช่องกรอก */
export const isLeader = (drawn: DrawnText) => LEADER.test(drawn.text);
