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

/** ช่องของแถวสรุปท้ายตาราง — ผสานได้หลายคอลัมน์ */
export interface TableFooterCell {
  text: string;
  span?: number;
  align?: 'left' | 'center' | 'right';
  /** ค่าเริ่มต้น = ตัวหนา */
  bold?: boolean;
}

export interface TableOptions {
  emptyText?: string;
  /**
   * หัวตารางชั้นบน: แต่ละกลุ่มครอบคลุมจำนวนคอลัมน์ตาม span (ผลรวม span ต้องเท่าจำนวนคอลัมน์)
   * กลุ่มที่ label ว่าง = คอลัมน์ในกลุ่มนั้นใช้ช่องหัวตารางผสานสองชั้น
   */
  groups?: readonly { label: string; span: number }[];
  /** เติมแถวว่างให้ครบจำนวนขั้นต่ำ (สำหรับแบบที่ต้องเขียนเพิ่มด้วยมือ) */
  minRows?: number;
  /** เส้นแบ่งคอลัมน์แนวตั้ง (แบบฟอร์มราชการใช้ตารางมีเส้นครบ) */
  grid?: boolean;
  size?: number;
  /** แถวสรุปท้ายตาราง เช่น “รวม” (ผลรวม span ของแต่ละแถวต้องเท่าจำนวนคอลัมน์) */
  footer?: readonly (readonly TableFooterCell[])[];
  /** ความสูง (pt) ของเนื้อหาใต้ตารางที่ต้องอยู่หน้าเดียวกับแถวสุดท้าย เช่น บรรทัด “สรุป” */
  keepWithNext?: number;
}

/** ค่าในช่องตารางที่ให้วาดเป็นเครื่องหมายถูก */
export const TICK = '✓';

/**
 * ส่วนประกอบของข้อความในแบบฟอร์ม
 *   string            ข้อความคงที่ของแบบ
 *   { bold }          ข้อความคงที่ตัวหนา
 *   { value, min }    ค่าที่กรอก (มีเส้นประใต้) — ว่าง = เส้นประยาว min pt ให้กรอกด้วยมือ
 *   { value, fill }   ช่องสุดท้ายของบรรทัด: เส้นประยาวไปจนสุดขอบขวา (ตามแบบกระดาษ)
 *   { check, round }  ช่องทำเครื่องหมาย (round = วงกลมตามแบบที่ใช้ ○)
 */
export type Inline =
  | string
  | { bold: string }
  | { value: string | number | null | undefined; min?: number; fill?: boolean }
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
  /** เว้นที่ว่างสำหรับลงนามโดยไม่มีคำว่า “ลงชื่อ” และเส้น (แบบหนังสือภายนอก) */
  bare?: boolean;
  size?: number;
}

const INK = '#1F1611';
const MUTED = '#5C4A3D';
const LINE = '#8F8478';
const HEADER_FILL = '#F1ECE6';

export interface PageGeometry {
  width: number;
  height: number;
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
}

/** A4 แนวตั้ง — ขอบซ้ายกว้างสำหรับเจาะแฟ้มตามแบบหนังสือราชการ */
export const PAGE: PageGeometry = {
  width: 595.28,
  height: 841.89,
  marginTop: 62,
  marginBottom: 64,
  marginLeft: 76,
  marginRight: 54,
};

/** A4 แนวนอน — ใช้กับแบบที่เป็นตารางหลายคอลัมน์ */
export const PAGE_LANDSCAPE: PageGeometry = {
  width: 841.89,
  height: 595.28,
  marginTop: 58,
  marginBottom: 58,
  marginLeft: 48,
  marginRight: 48,
};

interface FlowUnit {
  kind: 'text' | 'value' | 'blank' | 'box';
  text: string;
  bold: boolean;
  width: number;
  checked?: boolean;
  round?: boolean;
  /** เส้นประที่ต่อท้ายค่าที่กรอกให้เต็มช่อง — ไม่ยกไปขึ้นบรรทัดใหม่ */
  pad?: boolean;
  /** ยาวไปจนสุดบรรทัด */
  fill?: boolean;
}

interface TableCell {
  lines: readonly string[];
  left: number;
  width: number;
  align?: TableColumn['align'];
  bold: boolean;
}

export class PdfBuilder {
  private readonly doc: PDFKit.PDFDocument;
  private readonly chunks: Buffer[] = [];
  private readonly finished: Promise<Uint8Array>;
  private readonly page: PageGeometry;
  /** ตำแหน่งแนวตั้งปัจจุบันของเนื้อหา (pt จากขอบบนของหน้า) */
  y: number;
  /** ขอบซ้ายและความกว้างของพื้นที่ที่กำลังเขียน (เปลี่ยนชั่วคราวเมื่อจัดเป็นคอลัมน์) */
  private left: number;
  private width: number;
  private inColumns = false;
  private readonly tags = new Map<number, string>();
  private activeTag: string | null = null;

  constructor(meta: PdfMeta, options: { landscape?: boolean } = {}) {
    const fonts = loadFonts();
    this.page = options.landscape ? PAGE_LANDSCAPE : PAGE;
    this.y = this.page.marginTop;
    this.left = this.page.marginLeft;
    this.width = this.page.width - this.page.marginLeft - this.page.marginRight;
    this.doc = new PDFDocument({
      size: 'A4',
      layout: options.landscape ? 'landscape' : 'portrait',
      margins: { top: this.page.marginTop, bottom: 0, left: this.page.marginLeft, right: this.page.marginRight },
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
    return this.page.height - this.page.marginBottom;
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
    this.y = this.page.marginTop;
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

  /** ข้อความหลายย่อหน้า (ขึ้นบรรทัดใหม่ตามที่ผู้ใช้พิมพ์) */
  paragraphs(content: string, options: TextOptions = {}): void {
    for (const paragraph of content.split(/\n+/)) {
      if (paragraph.trim()) this.text(paragraph.trim(), options);
    }
  }

  /** เส้นประเต็มบรรทัดสำหรับเขียนด้วยมือ */
  blankLines(count: number, options: { size?: number; indent?: number } = {}): void {
    const lineHeight = this.lineHeight(options.size ?? 11.5) + 1.5;
    const indent = options.indent ?? 0;
    for (let index = 0; index < count; index += 1) {
      this.ensureSpace(lineHeight);
      this.dotted(this.left + indent, this.y + lineHeight - 3, this.width - indent);
      this.y += lineHeight;
    }
  }

  /** ข้อความที่กรอกแล้ว หรือเส้นประให้เขียนเองเมื่อยังไม่ได้กรอก */
  filled(content: string | null | undefined, blankLineCount: number, options: TextOptions = {}): void {
    if (content && content.trim()) this.paragraphs(content, options);
    else this.blankLines(blankLineCount, { size: options.size, indent: options.indent });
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
        // ค่าหลายบรรทัด (เช่น รายชื่อที่พิมพ์ทีละบรรทัด) ต่อเป็นบรรทัดเดียวในประโยคของแบบ
        const text =
          part.value === null || part.value === undefined ? '' : String(part.value).replace(/\s*\n\s*/g, ' ').trim();
        if (!text) {
          units.push({ kind: 'blank', text: '', bold: false, width: part.min ?? 90, fill: part.fill });
          continue;
        }
        let used = 0;
        for (const unit of breakUnits(` ${text} `)) {
          const width = measure(unit, false);
          used += width;
          units.push({ kind: 'value', text: unit, bold: false, width });
        }
        // ค่าที่สั้นกว่าช่องของแบบ: ต่อเส้นประให้เต็มช่อง (หรือจนสุดบรรทัดเมื่อเป็นช่องสุดท้าย)
        const rest = Math.max(0, (part.min ?? 0) - used);
        if (rest > 0 || part.fill) units.push({ kind: 'blank', text: '', bold: false, width: rest, pad: true, fill: part.fill });
      }
    }

    const lines: FlowUnit[][] = [];
    let line: FlowUnit[] = [];
    let used = 0;
    let limit = this.width - indent - (options.firstLineIndent ?? 0);
    for (const [index, unit] of units.entries()) {
      const isSpace = unit.kind === 'text' && unit.text.trim() === '';
      if (line.length === 0 && isSpace) continue;
      if (unit.pad) {
        // เส้นประต่อท้ายค่าที่กรอก: ใช้เท่าที่บรรทัดเหลือ ไม่ยกไปค้างเป็นเส้นสั้น ๆ ต้นบรรทัดถัดไป
        const width = unit.fill ? limit - used : Math.min(unit.width, limit - used);
        if (line.length > 0 && width > 0.5) {
          line.push({ ...unit, width });
          used += width;
        }
        continue;
      }
      // ช่องทำเครื่องหมายต้องอยู่บรรทัดเดียวกับคำแรกของข้อความที่ตามมา
      const needed =
        unit.kind === 'box' ? unit.width + (units[index + 1]?.width ?? 0) + (units[index + 2]?.width ?? 0) : unit.width;
      if (used + needed > limit && line.length > 0) {
        lines.push(line);
        line = [];
        used = 0;
        limit = this.width - indent;
        if (isSpace) continue;
      }
      // ช่องว่างสำหรับกรอก: ยาวจนสุดบรรทัดเมื่อเป็นช่องสุดท้าย และย่อให้พอดีเมื่อยาวกว่าบรรทัด
      const width =
        unit.kind !== 'blank' ? unit.width : unit.fill ? limit - used : Math.min(unit.width, limit - used);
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

  /**
   * ช่องลงชื่อ: เส้นลงชื่อ (เว้นว่างให้ลงนามจริง) ชื่อในวงเล็บ ตำแหน่ง และวันที่
   * ชื่อ ตำแหน่ง และวันที่ จัดกึ่งกลางใต้เส้นลงชื่อ (ไม่ใช่กึ่งกลางของทั้งบรรทัดที่รวมคำนำหน้า/ต่อท้าย) ตามแบบหนังสือราชการ
   */
  signature(options: SignatureOptions = {}): void {
    const size = options.size ?? 11.5;
    const align = options.align ?? 'center';
    const lineHeight = this.lineHeight(size) + 1.5;
    const columnLeft = this.left;
    const columnRight = this.left + this.width;
    const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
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

    const gap = 2;
    const prefix = options.bare ? '' : (options.prefix ?? 'ลงชื่อ');
    const suffix = options.bare ? '' : (options.suffix ?? '');
    const prefixWidth = prefix ? this.doc.widthOfString(prefix) + gap : 0;
    const suffixWidth = suffix ? this.doc.widthOfString(suffix) + gap : 0;
    // เส้นลงชื่อสั้นลงเมื่อคำนำหน้า/ต่อท้ายยาว เพื่อให้ทั้งบรรทัดอยู่ในช่อง
    // และถ้ายังยาวได้ถึง 100pt ให้เหลือที่สองข้างเท่ากัน เส้นจะได้อยู่กึ่งกลางช่องพอดี
    const fitted = this.width - prefixWidth - suffixWidth;
    const symmetric = this.width - 2 * Math.max(prefixWidth, suffixWidth);
    const lineWidth = clamp(align === 'center' ? Math.min(fitted, Math.max(symmetric, 100)) : fitted, 70, 150);
    const preferred =
      align === 'left'
        ? columnLeft + prefixWidth
        : align === 'right'
          ? columnRight - suffixWidth - lineWidth
          : columnLeft + (this.width - lineWidth) / 2;
    const lineLeft = Math.max(columnLeft + prefixWidth, Math.min(preferred, columnRight - suffixWidth - lineWidth));
    const center = lineLeft + lineWidth / 2;
    const textTop = () => this.y + (lineHeight - size * 1.3) / 2;
    const centered = (content: string) => {
      this.use(size, false);
      const width = this.doc.widthOfString(content);
      const x = clamp(center - width / 2, columnLeft, Math.max(columnLeft, columnRight - width));
      this.doc.fillColor(INK).text(content, x, textTop(), { lineBreak: false });
      this.y += lineHeight;
    };

    this.ensureSpace((2 + roleLines.length + (options.date ? 1 : 0)) * lineHeight + 6);
    this.space(6);
    if (options.bare) this.space(this.lineHeight(size) * 1.4);
    else {
      this.use(size, false);
      if (prefix) this.doc.fillColor(INK).text(prefix, lineLeft - prefixWidth, textTop(), { lineBreak: false });
      this.dotted(lineLeft, this.y + lineHeight - 3, lineWidth);
      if (suffix) this.doc.fillColor(INK).text(suffix, lineLeft + lineWidth + gap, textTop(), { lineBreak: false });
      this.y += lineHeight;
    }

    // ( ชื่อ ) — ชื่อจัดกึ่งกลางบนเส้นประ ชื่อที่ยาวกว่าช่องย่อขนาดอักษรลงเล็กน้อย
    const name = (options.name ?? '').trim();
    const paren = this.doc.widthOfString('(') + 1.5;
    const maxField = Math.max(40, this.width - paren * 2);
    const nameWidth = name ? this.doc.widthOfString(name) + 8 : 0;
    const nameSize = nameWidth > maxField ? Math.max(8, (size * maxField) / nameWidth) : size;
    const fieldWidth = clamp(nameWidth, Math.min(lineWidth, maxField), maxField);
    const fieldLeft = clamp(center - fieldWidth / 2, columnLeft + paren, Math.max(columnLeft + paren, columnRight - paren - fieldWidth));
    this.doc.fillColor(INK).text('(', fieldLeft - paren, textTop(), { lineBreak: false });
    this.doc.text(')', fieldLeft + fieldWidth + 1.5, textTop(), { lineBreak: false });
    if (name) {
      this.use(nameSize, false);
      const width = this.doc.widthOfString(name);
      this.doc.text(name, fieldLeft + (fieldWidth - width) / 2, this.y + (lineHeight - nameSize * 1.3) / 2, {
        lineBreak: false,
      });
    }
    this.dotted(fieldLeft, this.y + lineHeight - 3, fieldWidth);
    this.y += lineHeight;

    for (const role of roleLines) centered(role);
    if (typeof options.date === 'string') centered(options.date);
    else if (options.date) {
      // …/…/… ให้เขียนวันที่ลงนามเอง
      this.use(size, false);
      const slash = this.doc.widthOfString('/');
      const part = 28;
      let x = clamp(center - (part * 3 + slash * 2) / 2, columnLeft, columnRight);
      for (let index = 0; index < 3; index += 1) {
        this.dotted(x, this.y + lineHeight - 3, part);
        x += part;
        if (index < 2) {
          this.doc.fillColor(INK).text('/', x, textTop(), { lineBreak: false });
          x += slash;
        }
      }
      this.y += lineHeight;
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

  /**
   * ตาราง: หัวตารางซ้ำทุกหน้า แถวไม่ถูกตัดข้ามหน้า
   * รองรับหัวตารางสองชั้น (กลุ่มที่ไม่มีชื่อ = ช่องหัวตารางผสานสองชั้น) และแถวสรุปท้ายตารางที่ผสานหลายคอลัมน์
   */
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
    const spanWidth = (from: number, span: number) => widths.slice(from, from + span).reduce((sum, w) => sum + w, 0);
    const hline = (y: number, weight: number, from = tableLeft, to = right) =>
      this.doc.moveTo(from, y).lineTo(to, y).lineWidth(weight).strokeColor(LINE).stroke();
    const vline = (x: number, from: number, to: number) =>
      this.doc.moveTo(x, from).lineTo(x, to).lineWidth(0.5).strokeColor(LINE).stroke();
    const wrapCell = (cell: string, width: number, bold: boolean): string[] => {
      this.use(size, bold);
      return wrapText(cell || '', Math.max(8, width - padX * 2), (text) => this.doc.widthOfString(text));
    };
    const heightOf = (lines: number) => Math.max(1, lines) * lineHeight + padY * 2;

    /** วาดข้อความของหนึ่งช่อง — กำหนด `height` เมื่อต้องการจัดกึ่งกลางแนวตั้ง (หัวตาราง) */
    const drawCell = (cell: TableCell, top: number, height?: number) => {
      const inner = cell.width - padX * 2;
      const startY = height === undefined ? top + padY : top + (height - cell.lines.length * lineHeight) / 2;
      if (cell.lines.length === 1 && cell.lines[0] === TICK) {
        // เครื่องหมายถูกวาดเป็นเส้น (ฟอนต์ไม่มีอักขระ ✓)
        const unit = size * 0.8;
        const centerX = cell.left + cell.width / 2;
        const centerY = startY + lineHeight / 2;
        this.doc
          .moveTo(centerX - unit * 0.45, centerY + unit * 0.02)
          .lineTo(centerX - unit * 0.12, centerY + unit * 0.36)
          .lineTo(centerX + unit * 0.5, centerY - unit * 0.4)
          .lineWidth(1.3)
          .strokeColor(INK)
          .stroke();
        return;
      }
      this.use(size, cell.bold);
      cell.lines.forEach((line, index) => {
        const lineWidth = this.doc.widthOfString(line);
        const x =
          cell.left +
          padX +
          (cell.align === 'right' ? inner - lineWidth : cell.align === 'center' ? (inner - lineWidth) / 2 : 0);
        this.doc
          .fillColor(INK)
          .text(line, x, startY + index * lineHeight + (lineHeight - size * 1.3) / 2, { lineBreak: false });
      });
    };

    const layoutRow = (cells: TableCell[]) => ({
      cells,
      height: heightOf(Math.max(0, ...cells.map((cell) => cell.lines.length))),
    });
    const paintRow = (row: { cells: TableCell[]; height: number }) => {
      const top = this.y;
      for (const cell of row.cells) drawCell(cell, top);
      this.y += row.height;
      hline(this.y, 0.4);
      if (settings.grid) for (const x of [...row.cells.map((cell) => cell.left), right]) vline(x, top, this.y);
    };

    const drawHeader = () => {
      const top = this.y;
      const heads = columns.map((column, index) => wrapCell(column.header, widths[index] ?? 0, true));
      const spans: { label: string[]; from: number; to: number; left: number; width: number; merged: boolean }[] = [];
      let cursor = 0;
      for (const group of settings.groups ?? [{ label: '', span: columns.length }]) {
        const width = spanWidth(cursor, group.span);
        spans.push({
          label: group.label ? wrapCell(group.label, width, true) : [],
          from: cursor,
          to: cursor + group.span,
          left: lefts[cursor] ?? tableLeft,
          width,
          merged: !group.label,
        });
        cursor += group.span;
      }
      const headLines = (merged: boolean) =>
        Math.max(
          0,
          ...spans
            .filter((span) => span.merged === merged)
            .flatMap((span) => heads.slice(span.from, span.to).map((lines) => lines.length)),
        );
      const hasGroups = spans.some((span) => !span.merged);
      const groupHeight = hasGroups ? heightOf(Math.max(...spans.map((span) => span.label.length))) : 0;
      const height = Math.max(hasGroups ? groupHeight + heightOf(headLines(false)) : 0, heightOf(headLines(true)));

      this.doc.rect(tableLeft, top, tableWidth, height).fill(HEADER_FILL);
      hline(top, 0.8);
      for (const span of spans) {
        const headTop = span.merged ? top : top + groupHeight;
        if (!span.merged) {
          drawCell({ lines: span.label, left: span.left, width: span.width, align: 'center', bold: true }, top, groupHeight);
          hline(headTop, 0.5, span.left, span.left + span.width);
        }
        for (let index = span.from; index < span.to; index += 1) {
          drawCell(
            { lines: heads[index] ?? [], left: lefts[index] ?? 0, width: widths[index] ?? 0, align: 'center', bold: true },
            headTop,
            top + height - headTop,
          );
          if (settings.grid && index > span.from) vline(lefts[index] ?? 0, headTop, top + height);
        }
        if (settings.grid) vline(span.left, top, top + height);
      }
      if (settings.grid) vline(right, top, top + height);
      this.y = top + height;
      hline(this.y, 0.8);
    };

    const bodyRow = (cells: readonly string[]) =>
      layoutRow(
        columns.map((column, index) => ({
          lines: wrapCell(cells[index] ?? '', widths[index] ?? 0, false),
          left: lefts[index] ?? 0,
          width: widths[index] ?? 0,
          align: column.align,
          bold: false,
        })),
      );
    const footerRow = (cells: readonly TableFooterCell[]) => {
      let cursor = 0;
      return layoutRow(
        cells.map((cell) => {
          const span = cell.span ?? 1;
          const from = cursor;
          cursor += span;
          const width = spanWidth(from, span);
          const bold = cell.bold !== false;
          return {
            lines: wrapCell(cell.text, width, bold),
            left: lefts[from] ?? tableLeft,
            width,
            align: cell.align ?? (span === 1 ? columns[from]?.align : 'left'),
            bold,
          };
        }),
      );
    };

    this.ensureSpace(lineHeight * (settings.groups ? 4 : 3) + padY * 6);
    drawHeader();
    const body = [...rows];
    while (body.length < (settings.minRows ?? 0)) body.push(columns.map(() => ''));
    const footers = settings.footer ?? [];
    if (body.length === 0 && footers.length === 0) {
      this.text(settings.emptyText ?? 'ไม่มีรายการ', { size, color: MUTED, indent: padX });
      return;
    }
    const all = [...body.map(bodyRow), ...footers.map(footerRow)];
    all.forEach((row, index) => {
      const reserve = index === all.length - 1 ? (settings.keepWithNext ?? 0) : 0;
      if (this.ensureSpace(row.height + reserve)) drawHeader();
      paintRow(row);
    });
  }

  /** ปิดเอกสาร: ใส่ท้ายกระดาษ เลขหน้า รหัสแบบฟอร์ม และลายน้ำ (ถ้ามี) ให้ทุกหน้า แล้วคืนไบต์ของไฟล์ */
  async finish(options: { footer: string; watermark?: string | null }): Promise<Uint8Array> {
    const range = this.doc.bufferedPageRange();
    for (let index = 0; index < range.count; index += 1) {
      this.doc.switchToPage(range.start + index);
      if (options.watermark) {
        this.doc.save();
        this.doc.rotate(-32, { origin: [this.page.width / 2, this.page.height / 2] });
        this.use(92, true);
        const width = this.doc.widthOfString(options.watermark);
        this.doc
          .fillColor('#942849')
          .opacity(0.085)
          .text(options.watermark, (this.page.width - width) / 2, this.page.height / 2 - 70, { lineBreak: false });
        this.doc.restore();
      }
      const tag = this.tags.get(range.start + index);
      if (tag) {
        this.use(11, true);
        this.doc
          .opacity(1)
          .fillColor(INK)
          .text(tag, this.page.width - this.page.marginRight - this.doc.widthOfString(tag), this.page.marginTop - 30, {
            lineBreak: false,
          });
      }
      this.use(8.5, false);
      const footerY = this.page.height - 40;
      this.doc
        .moveTo(this.page.marginLeft, footerY - 6)
        .lineTo(this.page.width - this.page.marginRight, footerY - 6)
        .lineWidth(0.4)
        .strokeColor(LINE)
        .stroke();
      this.doc.opacity(1).fillColor(MUTED).text(options.footer, this.page.marginLeft, footerY, { lineBreak: false });
      const pageLabel = `หน้า ${index + 1}/${range.count}`;
      this.doc.text(pageLabel, this.page.width - this.page.marginRight - this.doc.widthOfString(pageLabel), footerY, {
        lineBreak: false,
      });
    }
    this.doc.flushPages();
    this.doc.end();
    return this.finished;
  }
}
