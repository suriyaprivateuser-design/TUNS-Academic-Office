/**
 * ตัวจัดหน้าเอกสาร PDF ภาษาไทย (ชั้นบางบน pdfkit)
 *
 * - ฟอนต์ Sarabun (SIL OFL) ฝังในไฟล์ จึงแสดงผลเหมือนกันทุกเครื่อง
 * - ตัดบรรทัดเองด้วยตัวแบ่งคำภาษาไทย (pdfkit ตัดได้เฉพาะที่ช่องว่าง)
 * - มีองค์ประกอบของแบบฟอร์มราชการ: ข้อความที่มีช่องกรอก (เส้นประ) ช่องทำเครื่องหมาย ช่องลงชื่อ กรอบความเห็น ตารางหัวสองชั้น
 * - จัดการขึ้นหน้าใหม่ หัวตารางซ้ำ เลขหน้า และลายน้ำ
 * - ไม่วาดตราครุฑ ตราโรงเรียน หรือลายมือชื่อใด ๆ (ข้อ 40) — เส้น “ลงชื่อ” เว้นว่างไว้ให้ลงนามจริง
 */
import 'server-only';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { breakUnits, wrapText } from './thai-text';

const FONT_REGULAR = 'Sarabun';
const FONT_BOLD = 'Sarabun-Bold';

let fontCache: { regular: Buffer; bold: Buffer } | null = null;

function loadFonts() {
  fontCache ??= {
    regular: readFileSync(path.join(process.cwd(), 'assets', 'fonts', 'Sarabun-Regular.ttf')),
    bold: readFileSync(path.join(process.cwd(), 'assets', 'fonts', 'Sarabun-Bold.ttf')),
  };
  return fontCache;
}

export interface PdfMeta {
  title: string;
  subject?: string;
  author?: string;
  /** ระบุเพื่อให้ผลลัพธ์คงที่ในการทดสอบ */
  creationDate?: Date;
}

export interface TextOptions {
  size?: number;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  /** เยื้องทั้งย่อหน้าจากขอบซ้าย (pt) */
  indent?: number;
  /** ย่อหน้าบรรทัดแรกเพิ่มจาก indent (pt) */
  firstLineIndent?: number;
  color?: string;
  /** ระยะหลังย่อหน้า (pt) */
  after?: number;
}

export interface TableColumn {
  header: string;
  /** สัดส่วนความกว้าง (รวมกันเท่าใดก็ได้ ระบบคิดเป็นสัดส่วน) */
  width: number;
  align?: 'left' | 'center' | 'right';
}

export interface TableOptions {
  emptyText?: string;
  /** หัวตารางชั้นบน: แต่ละกลุ่มครอบคลุมจำนวนคอลัมน์ตาม span (ผลรวม span ต้องเท่าจำนวนคอลัมน์) */
  groups?: readonly { label: string; span: number }[];
  /** เติมแถวว่างให้ครบจำนวนขั้นต่ำ (สำหรับแบบที่ต้องเขียนเพิ่มด้วยมือ) */
  minRows?: number;
  /** เส้นแบ่งคอลัมน์แนวตั้ง (แบบฟอร์มราชการใช้ตารางมีเส้นครบ) */
  grid?: boolean;
  size?: number;
}

/**
 * ส่วนประกอบของข้อความในแบบฟอร์ม
 *   string            ข้อความคงที่ของแบบ
 *   { bold }          ข้อความคงที่ตัวหนา
 *   { value, min }    ค่าที่กรอก (มีเส้นประใต้) — ว่าง = เส้นประยาว min pt ให้กรอกด้วยมือ
 *   { check, round }  ช่องทำเครื่องหมาย (round = วงกลมตามแบบที่ใช้ ○)
 */
export type Inline =
  | string
  | { bold: string }
  | { value: string | number | null | undefined; min?: number }
  | { check: boolean; round?: boolean };

export interface SignatureOptions {
  /** ข้อความนำหน้าเส้นลงชื่อ (ค่าเริ่มต้น “ลงชื่อ”) */
  prefix?: string;
  /** ข้อความต่อท้ายเส้นลงชื่อ เช่น “ผู้ขออนุญาต” */
  suffix?: string;
  /** ชื่อในวงเล็บ — ว่าง = เส้นประให้กรอก */
  name?: string | null;
  /** บรรทัดตำแหน่งใต้ชื่อ (ขึ้นบรรทัดใหม่ได้ด้วย \n) */
  role?: string | null;
  /** พิมพ์บรรทัดวันที่ “…/…/…” (หรือวันที่ที่ระบุ) */
  date?: boolean | string;
  align?: 'left' | 'center' | 'right';
}

const INK = '#1F1611';
const MUTED = '#5C4A3D';
const LINE = '#8F8478';
const HEADER_FILL = '#F1ECE6';

export const PAGE = {
  width: 595.28,
  height: 841.89,
  marginTop: 62,
  marginBottom: 64,
  marginLeft: 76,
  marginRight: 54,
} as const;

interface FlowUnit {
  kind: 'text' | 'value' | 'blank' | 'box';
  text: string;
  bold: boolean;
  width: number;
  checked?: boolean;
  round?: boolean;
}

interface PreparedRow {
  wrapped: string[][];
  height: number;
  lefts: readonly number[];
  widths: readonly number[];
  aligns: readonly (TableColumn['align'] | undefined)[];
}

export class PdfBuilder {
  private readonly doc: PDFKit.PDFDocument;
  private readonly chunks: Buffer[] = [];
  private readonly finished: Promise<Uint8Array>;
  /** ตำแหน่งแนวตั้งปัจจุบันของเนื้อหา (pt จากขอบบนของหน้า) */
  y: number = PAGE.marginTop;
  /** ขอบซ้ายและความกว้างของพื้นที่ที่กำลังเขียน (เปลี่ยนชั่วคราวเมื่อจัดเป็นคอลัมน์) */
  private left: number = PAGE.marginLeft;
  private width: number = PAGE.width - PAGE.marginLeft - PAGE.marginRight;
  private inColumns = false;
  private readonly tags = new Map<number, string>();
  private activeTag: string | null = null;

  constructor(meta: PdfMeta) {
    const fonts = loadFonts();
    this.doc = new PDFDocument({
      size: 'A4',
      margins: { top: PAGE.marginTop, bottom: 0, left: PAGE.marginLeft, right: PAGE.marginRight },
      bufferPages: true,
      autoFirstPage: true,
      // ไม่โหลดฟอนต์มาตรฐาน (Helvetica) ซึ่งไม่มีอักษรไทย
      font: fonts.regular as unknown as string,
      lang: 'th-TH',
      displayTitle: true,
      info: {
        Title: meta.title,
        Subject: meta.subject ?? '',
        Author: meta.author ?? '',
        Creator: 'TUNS Academic Office',
        Producer: 'TUNS Academic Office (pdfkit)',
        CreationDate: meta.creationDate ?? new Date(),
      },
    });
    this.doc.registerFont(FONT_REGULAR, fonts.regular);
    this.doc.registerFont(FONT_BOLD, fonts.bold);
    this.doc.font(FONT_REGULAR).fillColor(INK);
    this.finished = new Promise((resolve, reject) => {
      this.doc.on('data', (chunk: Buffer) => this.chunks.push(chunk));
      this.doc.on('end', () => resolve(new Uint8Array(Buffer.concat(this.chunks))));
      this.doc.on('error', reject);
    });
  }

  get contentWidth(): number {
    return this.width;
  }

  private get bottom(): number {
    return PAGE.height - PAGE.marginBottom;
  }

  private get pageIndex(): number {
    const range = this.doc.bufferedPageRange();
    return range.start + range.count - 1;
  }

  private use(size: number, bold: boolean): void {
    this.doc.font(bold ? FONT_BOLD : FONT_REGULAR).fontSize(size);
  }

  private lineHeight(size: number): number {
    // ภาษาไทยมีสระและวรรณยุกต์ซ้อนเหนือ/ใต้บรรทัด จึงต้องเผื่อระยะบรรทัดมากกว่าอักษรละติน
    return size * 1.52;
  }

  private textY(size: number): number {
    return this.y + (this.lineHeight(size) - size * 1.3) / 2;
  }

  newPage(): void {
    this.doc.addPage();
    this.y = PAGE.marginTop;
    // หน้าที่ต่อเนื่องจากตารางยาวใช้รหัสแบบฟอร์มเดิม
    if (this.activeTag) this.tags.set(this.pageIndex, this.activeTag);
  }

  /** ขึ้นหน้าใหม่ถ้าพื้นที่ที่เหลือไม่พอสำหรับความสูงที่ต้องการ — คืน true เมื่อขึ้นหน้าใหม่ */
  ensureSpace(height: number): boolean {
    // ภายในคอลัมน์ไม่ขึ้นหน้าใหม่กลางคัน (ผู้เรียก columns() จองพื้นที่ทั้งก้อนไว้แล้ว)
    if (this.inColumns || this.y + height <= this.bottom) return false;
    this.newPage();
    return true;
  }

  space(points: number): void {
    this.y += points;
  }

  /** รหัสแบบฟอร์มที่มุมขวาบน เช่น “วก.3 (หน้า 1)” — ใช้กับหน้าปัจจุบันและหน้าที่ต่อเนื่องจนกว่าจะกำหนดใหม่ (null = ไม่มี) */
  tag(text: string | null): void {
    this.activeTag = text;
    if (text) this.tags.set(this.pageIndex, text);
    else this.tags.delete(this.pageIndex);
  }

  rule(): void {
    this.ensureSpace(8);
    this.doc
      .moveTo(this.left, this.y)
      .lineTo(this.left + this.width, this.y)
      .lineWidth(0.7)
      .strokeColor(LINE)
      .stroke();
    this.y += 8;
  }

  /** ข้อความหนึ่งย่อหน้า (ตัดบรรทัดภาษาไทยให้ และขึ้นหน้าใหม่เมื่อเต็มหน้า) */
  text(content: string, options: TextOptions = {}): void {
    const size = options.size ?? 11.5;
    const indent = options.indent ?? 0;
    const width = this.width - indent;
    this.use(size, options.bold === true);
    const lines = wrapText(content, width, (value) => this.doc.widthOfString(value), options.firstLineIndent ?? 0);
    const lineHeight = this.lineHeight(size);
    // ย่อหน้าสั้นไม่ถูกแบ่งข้ามหน้า (กันบรรทัดกำพร้าเพียงบรรทัดเดียวบนหน้าถัดไป)
    if (lines.length <= 4) this.ensureSpace(lines.length * lineHeight);
    lines.forEach((line, index) => {
      this.ensureSpace(lineHeight);
      this.use(size, options.bold === true);
      const lineWidth = this.doc.widthOfString(line);
      const offset = index === 0 ? (options.firstLineIndent ?? 0) : 0;
      const x =
        options.align === 'center'
          ? this.left + indent + (width - lineWidth) / 2
          : options.align === 'right'
            ? this.left + indent + width - lineWidth
            : this.left + indent + offset;
      if (line) this.doc.fillColor(options.color ?? INK).text(line, x, this.textY(size), { lineBreak: false });
      this.y += lineHeight;
    });
    this.y += options.after ?? 0;
  }

  /** หัวข้อของส่วน — ไม่ปล่อยให้หัวข้ออยู่ท้ายหน้าโดยไม่มีเนื้อหาตาม */
  heading(content: string, size = 12.5): void {
    this.ensureSpace(this.lineHeight(size) + 46);
    this.text(content, { size, bold: true, after: 2 });
  }

  /** แถว “ป้าย: ค่า” — ค่ายาวตัดบรรทัดในคอลัมน์ของตัวเอง */
  field(label: string, value: string, labelWidth = 92): void {
    const size = 11.5;
    const lineHeight = this.lineHeight(size);
    this.use(size, false);
    const lines = wrapText(value || '–', this.width - labelWidth, (text) => this.doc.widthOfString(text));
    this.ensureSpace(lineHeight * Math.min(lines.length, 3));
    this.use(size, true);
    this.doc.fillColor(INK).text(label, this.left, this.textY(size), { lineBreak: false });
    for (const line of lines) {
      this.ensureSpace(lineHeight);
      this.use(size, false);
      this.doc.fillColor(INK).text(line, this.left + labelWidth, this.textY(size), { lineBreak: false });
      this.y += lineHeight;
    }
  }

  private dotted(x: number, y: number, width: number): void {
    if (width <= 0) return;
    this.doc
      .moveTo(x, y)
      .lineTo(x + width, y)
      .lineWidth(0.6)
      .dash(1, { space: 2 })
      .strokeColor(MUTED)
      .stroke()
      .undash();
  }

  /**
   * ข้อความของแบบฟอร์มที่มีค่ากรอกแทรกอยู่ในประโยค
   * ค่าที่กรอกมีเส้นประใต้ ช่องที่ยังว่างเป็นเส้นประให้เขียนด้วยมือ — หน้าตาเหมือนแบบกระดาษที่กรอกแล้ว
   */
  flow(parts: readonly Inline[], options: TextOptions = {}): void {
    const size = options.size ?? 11.5;
    const indent = options.indent ?? 0;
    const lineHeight = this.lineHeight(size) + 1.5;
    const boxSize = size * 0.82;
    const measure = (text: string, bold: boolean) => {
      this.use(size, bold);
      return this.doc.widthOfString(text);
    };

    const units: FlowUnit[] = [];
    for (const part of parts) {
      if (typeof part === 'string' || 'bold' in part) {
        const bold = typeof part !== 'string';
        const text = typeof part === 'string' ? part : part.bold;
        for (const unit of breakUnits(text)) units.push({ kind: 'text', text: unit, bold, width: measure(unit, bold) });
      } else if ('check' in part) {
        units.push({
          kind: 'box',
          text: '',
          bold: false,
          width: boxSize + 3,
          checked: part.check,
          round: part.round === true,
        });
      } else {
        const text = part.value === null || part.value === undefined ? '' : String(part.value).trim();
        if (!text) {
          units.push({ kind: 'blank', text: '', bold: false, width: part.min ?? 90 });
          continue;
        }
        let used = 0;
        for (const unit of breakUnits(` ${text} `)) {
          const width = measure(unit, false);
          used += width;
          units.push({ kind: 'value', text: unit, bold: false, width });
        }
        // ค่าที่สั้นกว่าช่องของแบบ: ต่อเส้นประให้เต็มช่อง
        if (part.min && used < part.min) units.push({ kind: 'blank', text: '', bold: false, width: part.min - used });
      }
    }

    const lines: FlowUnit[][] = [];
    let line: FlowUnit[] = [];
    let used = 0;
    let limit = this.width - indent - (options.firstLineIndent ?? 0);
    for (const unit of units) {
      const isSpace = unit.kind === 'text' && unit.text.trim() === '';
      if (line.length === 0 && isSpace) continue;
      if (used + unit.width > limit && line.length > 0) {
        lines.push(line);
        line = [];
        used = 0;
        limit = this.width - indent;
        if (isSpace) continue;
      }
      // ช่องว่างสำหรับกรอกที่ยาวกว่าบรรทัด: ย่อให้พอดีบรรทัด
      const width = unit.kind === 'blank' ? Math.min(unit.width, limit - used) : unit.width;
      line.push({ ...unit, width });
      used += width;
    }
    if (line.length > 0) lines.push(line);

    if (lines.length <= 4) this.ensureSpace(lines.length * lineHeight);
    lines.forEach((items, index) => {
      this.ensureSpace(lineHeight);
      const total = items.reduce((sum, item) => sum + item.width, 0);
      const offset = index === 0 ? (options.firstLineIndent ?? 0) : 0;
      let x =
        options.align === 'center'
          ? this.left + indent + (this.width - indent - total) / 2
          : options.align === 'right'
            ? this.left + this.width - total
            : this.left + indent + offset;
      const baseline = this.y + lineHeight - 3;
      const textY = this.y + (lineHeight - size * 1.3) / 2;
      for (const item of items) {
        if (item.kind === 'box' && item.round) {
          const radius = boxSize / 2;
          const centerY = this.y + lineHeight / 2;
          this.doc.circle(x + radius, centerY, radius).lineWidth(0.8).strokeColor(INK).stroke();
          if (item.checked) this.doc.circle(x + radius, centerY, radius * 0.55).fill(INK);
        } else if (item.kind === 'box') {
          const top = this.y + (lineHeight - boxSize) / 2;
          this.doc.rect(x, top, boxSize, boxSize).lineWidth(0.8).strokeColor(INK).stroke();
          if (item.checked) {
            this.doc
              .moveTo(x + boxSize * 0.18, top + boxSize * 0.52)
              .lineTo(x + boxSize * 0.42, top + boxSize * 0.78)
              .lineTo(x + boxSize * 0.84, top + boxSize * 0.2)
              .lineWidth(1.4)
              .strokeColor(INK)
              .stroke();
          }
        } else if (item.kind === 'blank') {
          this.dotted(x, baseline, item.width);
        } else {
          this.use(size, item.bold);
          this.doc.fillColor(INK).text(item.text, x, textY, { lineBreak: false });
          if (item.kind === 'value') this.dotted(x, baseline, item.width);
        }
        x += item.width;
      }
      this.y += lineHeight;
    });
    this.y += options.after ?? 0;
  }

  /** ช่องลงชื่อ: เส้นลงชื่อ (เว้นว่างให้ลงนามจริง) ชื่อในวงเล็บ ตำแหน่ง และวันที่ */
  signature(options: SignatureOptions = {}): void {
    const size = 11.5;
    const align = options.align ?? 'center';
    // ตำแหน่งที่ยาวเกินช่อง (เช่น ผู้อำนวยการ + ชื่อโรงเรียน) แบ่งบรรทัดที่ช่องว่างก่อน เพื่อไม่ตัดกลางชื่อเฉพาะ
    this.use(size, false);
    const roleLines = (options.role ?? '')
      .split('\n')
      .filter(Boolean)
      .flatMap((line) => {
        const lines: string[] = [];
        let current = '';
        for (const word of line.split(' ')) {
          const next = current ? `${current} ${word}` : word;
          if (current && this.doc.widthOfString(next) > this.width) {
            lines.push(current);
            current = word;
          } else current = next;
        }
        return current ? [...lines, current] : lines;
      });
    const lineWidth = Math.min(150, Math.max(70, this.width - 90));
    this.ensureSpace((2 + roleLines.length + (options.date ? 1 : 0)) * (this.lineHeight(size) + 1.5) + 6);
    this.space(6);
    this.flow([options.prefix ?? 'ลงชื่อ', { value: null, min: lineWidth }, options.suffix ?? ''], { align, size });
    this.flow(['(', { value: options.name ?? null, min: lineWidth }, ')'], { align, size });
    for (const role of roleLines) this.text(role, { align, size });
    if (options.date) {
      if (typeof options.date === 'string') this.text(options.date, { align, size });
      else {
        this.flow([{ value: null, min: 28 }, '/', { value: null, min: 28 }, '/', { value: null, min: 28 }], { align, size });
      }
    }
  }

  /**
   * จัดเนื้อหาเป็นคอลัมน์คู่กัน (เช่น ช่องความเห็นของรองผู้อำนวยการและผู้อำนวยการ)
   * `height` คือความสูงโดยประมาณของก้อนนี้ ใช้จองพื้นที่เพื่อไม่ให้ถูกตัดข้ามหน้า
   */
  columns(
    builders: readonly ((pdf: PdfBuilder) => void)[],
    options: { gap?: number; border?: boolean; height?: number; padding?: number } = {},
  ): void {
    const gap = options.gap ?? 14;
    const padding = options.border ? (options.padding ?? 8) : 0;
    this.ensureSpace(options.height ?? 140);
    const origin = { left: this.left, width: this.width };
    const columnWidth = (origin.width - gap * (builders.length - 1)) / builders.length;
    const top = this.y;
    let bottom = top;
    this.inColumns = true;
    builders.forEach((build, index) => {
      this.left = origin.left + index * (columnWidth + gap) + padding;
      this.width = columnWidth - padding * 2;
      this.y = top + padding;
      build(this);
      bottom = Math.max(bottom, this.y + padding);
    });
    this.inColumns = false;
    this.left = origin.left;
    this.width = origin.width;
    if (options.border) {
      builders.forEach((_, index) => {
        this.doc
          .rect(origin.left + index * (columnWidth + gap), top, columnWidth, bottom - top)
          .lineWidth(0.7)
          .strokeColor(LINE)
          .stroke();
      });
    }
    this.y = bottom;
  }

  /** ตาราง: หัวตารางซ้ำทุกหน้า แถวไม่ถูกตัดข้ามหน้า */
  table(
    columns: readonly TableColumn[],
    rows: readonly (readonly string[])[],
    options: TableOptions | string = {},
  ): void {
    const settings: TableOptions = typeof options === 'string' ? { emptyText: options } : options;
    const size = settings.size ?? 10;
    const lineHeight = this.lineHeight(size);
    const padX = 4;
    const padY = 3;
    const total = columns.reduce((sum, column) => sum + column.width, 0);
    const widths = columns.map((column) => (column.width / total) * this.width);
    const lefts = widths.map((_, index) => this.left + widths.slice(0, index).reduce((sum, w) => sum + w, 0));
    const right = this.left + this.width;
    const tableLeft = this.left;
    const tableWidth = this.width;
    const hline = (y: number, weight: number) =>
      this.doc.moveTo(tableLeft, y).lineTo(right, y).lineWidth(weight).strokeColor(LINE).stroke();

    const prepare = (
      cells: readonly string[],
      header: boolean,
      cellLefts: readonly number[],
      cellWidths: readonly number[],
      aligns: PreparedRow['aligns'],
    ): PreparedRow => {
      this.use(size, header);
      const wrapped = cells.map((cell, index) =>
        wrapText(cell || '', Math.max(8, (cellWidths[index] ?? 0) - padX * 2), (text) => this.doc.widthOfString(text)),
      );
      const height = Math.max(1, ...wrapped.map((lines) => lines.length)) * lineHeight + padY * 2;
      return { wrapped, height, lefts: cellLefts, widths: cellWidths, aligns };
    };

    const paint = (row: PreparedRow, header: boolean) => {
      const top = this.y;
      if (header) this.doc.rect(tableLeft, top, tableWidth, row.height).fill(HEADER_FILL);
      this.use(size, header);
      row.wrapped.forEach((lines, index) => {
        const align = header ? 'center' : (row.aligns[index] ?? 'left');
        const width = (row.widths[index] ?? 0) - padX * 2;
        lines.forEach((line, lineIndex) => {
          const lineWidth = this.doc.widthOfString(line);
          const x =
            (row.lefts[index] ?? 0) +
            padX +
            (align === 'right' ? width - lineWidth : align === 'center' ? (width - lineWidth) / 2 : 0);
          this.doc
            .fillColor(INK)
            .text(line, x, top + padY + lineIndex * lineHeight + (lineHeight - size * 1.3) / 2, { lineBreak: false });
        });
      });
      this.y += row.height;
      hline(this.y, header ? 0.8 : 0.4);
      if (settings.grid) {
        for (const x of [...row.lefts, right]) {
          this.doc.moveTo(x, top).lineTo(x, this.y).lineWidth(0.5).strokeColor(LINE).stroke();
        }
      }
    };

    const drawHeader = () => {
      hline(this.y, 0.8);
      if (settings.groups) {
        let cursor = 0;
        const groupLefts: number[] = [];
        const groupWidths: number[] = [];
        for (const group of settings.groups) {
          groupLefts.push(lefts[cursor] ?? tableLeft);
          groupWidths.push(widths.slice(cursor, cursor + group.span).reduce((sum, w) => sum + w, 0));
          cursor += group.span;
        }
        paint(prepare(settings.groups.map((group) => group.label), true, groupLefts, groupWidths, []), true);
      }
      paint(prepare(columns.map((column) => column.header), true, lefts, widths, []), true);
    };

    const aligns = columns.map((column) => column.align);
    this.ensureSpace(lineHeight * (settings.groups ? 4 : 3) + padY * 6);
    drawHeader();
    const body = [...rows];
    while (body.length < (settings.minRows ?? 0)) body.push(columns.map(() => ''));
    if (body.length === 0) {
      this.text(settings.emptyText ?? 'ไม่มีรายการ', { size, color: MUTED, indent: padX });
      return;
    }
    for (const cells of body) {
      const row = prepare(cells, false, lefts, widths, aligns);
      if (this.ensureSpace(row.height)) drawHeader();
      paint(row, false);
    }
  }

  /** ปิดเอกสาร: ใส่ท้ายกระดาษ เลขหน้า รหัสแบบฟอร์ม และลายน้ำ (ถ้ามี) ให้ทุกหน้า แล้วคืนไบต์ของไฟล์ */
  async finish(options: { footer: string; watermark?: string | null }): Promise<Uint8Array> {
    const range = this.doc.bufferedPageRange();
    for (let index = 0; index < range.count; index += 1) {
      this.doc.switchToPage(range.start + index);
      if (options.watermark) {
        this.doc.save();
        this.doc.rotate(-32, { origin: [PAGE.width / 2, PAGE.height / 2] });
        this.use(92, true);
        const width = this.doc.widthOfString(options.watermark);
        this.doc
          .fillColor('#942849')
          .opacity(0.085)
          .text(options.watermark, (PAGE.width - width) / 2, PAGE.height / 2 - 70, { lineBreak: false });
        this.doc.restore();
      }
      const tag = this.tags.get(range.start + index);
      if (tag) {
        this.use(11, true);
        this.doc
          .opacity(1)
          .fillColor(INK)
          .text(tag, PAGE.width - PAGE.marginRight - this.doc.widthOfString(tag), PAGE.marginTop - 30, {
            lineBreak: false,
          });
      }
      this.use(8.5, false);
      const footerY = PAGE.height - 40;
      this.doc
        .moveTo(PAGE.marginLeft, footerY - 6)
        .lineTo(PAGE.width - PAGE.marginRight, footerY - 6)
        .lineWidth(0.4)
        .strokeColor(LINE)
        .stroke();
      this.doc.opacity(1).fillColor(MUTED).text(options.footer, PAGE.marginLeft, footerY, { lineBreak: false });
      const pageLabel = `หน้า ${index + 1}/${range.count}`;
      this.doc.text(pageLabel, PAGE.width - PAGE.marginRight - this.doc.widthOfString(pageLabel), footerY, {
        lineBreak: false,
      });
    }
    this.doc.flushPages();
    this.doc.end();
    return this.finished;
  }
}
