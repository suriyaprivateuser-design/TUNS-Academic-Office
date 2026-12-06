/**
 * ตัวจัดหน้าเอกสาร PDF ภาษาไทย (ชั้นบางบน pdfkit)
 *
 * - ฟอนต์ Sarabun (SIL OFL) ฝังในไฟล์ จึงแสดงผลเหมือนกันทุกเครื่อง
 * - ตัดบรรทัดเองด้วยตัวแบ่งคำภาษาไทย (pdfkit ตัดได้เฉพาะที่ช่องว่าง)
 * - จัดการขึ้นหน้าใหม่ หัวตารางซ้ำ เลขหน้า และลายน้ำ
 * - ไม่มีตราครุฑ ตราโรงเรียน หรือลายมือชื่อใด ๆ (ข้อ 40) — ตราจริงใช้ได้ผ่านแม่แบบที่โรงเรียนอนุญาตเท่านั้น
 */
import 'server-only';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { wrapText } from './thai-text';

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

const INK = '#1F1611';
const MUTED = '#5C4A3D';
const LINE = '#B8ACA0';
const HEADER_FILL = '#F1ECE6';

export const PAGE = {
  width: 595.28,
  height: 841.89,
  marginTop: 62,
  marginBottom: 64,
  marginLeft: 76,
  marginRight: 54,
} as const;

export class PdfBuilder {
  private readonly doc: PDFKit.PDFDocument;
  private readonly chunks: Buffer[] = [];
  private readonly finished: Promise<Uint8Array>;
  /** ตำแหน่งแนวตั้งปัจจุบันของเนื้อหา (pt จากขอบบนของหน้า) */
  y: number = PAGE.marginTop;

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
    return PAGE.width - PAGE.marginLeft - PAGE.marginRight;
  }

  private get bottom(): number {
    return PAGE.height - PAGE.marginBottom;
  }

  private use(size: number, bold: boolean): void {
    this.doc.font(bold ? FONT_BOLD : FONT_REGULAR).fontSize(size);
  }

  private lineHeight(size: number): number {
    // ภาษาไทยมีสระและวรรณยุกต์ซ้อนเหนือ/ใต้บรรทัด จึงต้องเผื่อระยะบรรทัดมากกว่าอักษรละติน
    return size * 1.52;
  }

  newPage(): void {
    this.doc.addPage();
    this.y = PAGE.marginTop;
  }

  /** ขึ้นหน้าใหม่ถ้าพื้นที่ที่เหลือไม่พอสำหรับความสูงที่ต้องการ — คืน true เมื่อขึ้นหน้าใหม่ */
  ensureSpace(height: number): boolean {
    if (this.y + height <= this.bottom) return false;
    this.newPage();
    return true;
  }

  space(points: number): void {
    this.y += points;
  }

  rule(): void {
    this.ensureSpace(8);
    this.doc
      .moveTo(PAGE.marginLeft, this.y)
      .lineTo(PAGE.width - PAGE.marginRight, this.y)
      .lineWidth(0.7)
      .strokeColor(LINE)
      .stroke();
    this.y += 8;
  }

  /** ข้อความหนึ่งย่อหน้า (ตัดบรรทัดภาษาไทยให้ และขึ้นหน้าใหม่เมื่อเต็มหน้า) */
  text(content: string, options: TextOptions = {}): void {
    const size = options.size ?? 11.5;
    const indent = options.indent ?? 0;
    const width = this.contentWidth - indent;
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
          ? PAGE.marginLeft + indent + (width - lineWidth) / 2
          : options.align === 'right'
            ? PAGE.marginLeft + indent + width - lineWidth
            : PAGE.marginLeft + indent + offset;
      if (line) {
        this.doc.fillColor(options.color ?? INK).text(line, x, this.y + (lineHeight - size * 1.3) / 2, {
          lineBreak: false,
        });
      }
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
    const lines = wrapText(value || '–', this.contentWidth - labelWidth, (text) => this.doc.widthOfString(text));
    this.ensureSpace(lineHeight * Math.min(lines.length, 3));
    const top = this.y;
    this.use(size, true);
    this.doc.fillColor(INK).text(label, PAGE.marginLeft, top + (lineHeight - size * 1.3) / 2, { lineBreak: false });
    for (const line of lines) {
      this.ensureSpace(lineHeight);
      this.use(size, false);
      this.doc
        .fillColor(INK)
        .text(line, PAGE.marginLeft + labelWidth, this.y + (lineHeight - size * 1.3) / 2, { lineBreak: false });
      this.y += lineHeight;
    }
  }

  /** ตาราง: หัวตารางซ้ำทุกหน้า แถวไม่ถูกตัดข้ามหน้า */
  table(columns: readonly TableColumn[], rows: readonly (readonly string[])[], emptyText = 'ไม่มีรายการ'): void {
    const size = 10;
    const lineHeight = this.lineHeight(size);
    const padX = 5;
    const padY = 3;
    const total = columns.reduce((sum, column) => sum + column.width, 0);
    const widths = columns.map((column) => (column.width / total) * this.contentWidth);
    const lefts = widths.map((_, index) => PAGE.marginLeft + widths.slice(0, index).reduce((sum, w) => sum + w, 0));

    const drawRow = (cells: readonly string[], header: boolean) => {
      this.use(size, header);
      const wrapped = cells.map((cell, index) =>
        wrapText(cell || '', (widths[index] ?? 0) - padX * 2, (text) => this.doc.widthOfString(text)),
      );
      const height = Math.max(1, ...wrapped.map((lines) => lines.length)) * lineHeight + padY * 2;
      if (!header && this.ensureSpace(height)) drawRow(columns.map((column) => column.header), true);
      this.use(size, header);
      if (header) {
        this.doc.rect(PAGE.marginLeft, this.y, this.contentWidth, height).fill(HEADER_FILL);
      }
      wrapped.forEach((lines, index) => {
        const align = columns[index]?.align ?? 'left';
        const width = (widths[index] ?? 0) - padX * 2;
        lines.forEach((line, lineIndex) => {
          const lineWidth = this.doc.widthOfString(line);
          const x =
            (lefts[index] ?? 0) +
            padX +
            (align === 'right' ? width - lineWidth : align === 'center' ? (width - lineWidth) / 2 : 0);
          this.doc
            .fillColor(INK)
            .text(line, x, this.y + padY + lineIndex * lineHeight + (lineHeight - size * 1.3) / 2, {
              lineBreak: false,
            });
        });
      });
      this.y += height;
      this.doc
        .moveTo(PAGE.marginLeft, this.y)
        .lineTo(PAGE.width - PAGE.marginRight, this.y)
        .lineWidth(header ? 0.8 : 0.4)
        .strokeColor(LINE)
        .stroke();
    };

    this.ensureSpace(lineHeight * 2 + padY * 4);
    drawRow(columns.map((column) => column.header), true);
    if (rows.length === 0) {
      this.text(emptyText, { size, color: MUTED, indent: padX });
      return;
    }
    for (const row of rows) drawRow(row, false);
  }

  /** ปิดเอกสาร: ใส่ท้ายกระดาษ เลขหน้า และลายน้ำ (ถ้ามี) ให้ทุกหน้า แล้วคืนไบต์ของไฟล์ */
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
