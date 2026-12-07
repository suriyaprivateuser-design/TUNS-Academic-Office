/**
 * ตัวสร้างเอกสาร PDF ภาษาไทย (ชั้นบางบน pdfkit)
 *
 * - ฟอนต์ TH SarabunPSK (ฟอนต์ราชการ สัญญาอนุญาต SIL OFL) ฝังในไฟล์ — ชุดเดียวกับแบบฟอร์มต้นฉบับของโรงเรียน
 *   ความกว้างตัวอักษรจึงตรงกับต้นฉบับ และแสดงผลเหมือนกันทุกเครื่อง
 * - หน้าแบบฟอร์ม วางตามพิกัดของต้นฉบับด้วย FormSheet (form-sheet.ts)
 * - หน้าข้อมูลประกอบของระบบ (บันทึกการพิจารณา รายชื่อต่อท้าย) จัดแบบไหลต่อเนื่องด้วยคำสั่งในไฟล์นี้:
 *   ตัดบรรทัดภาษาไทย ขึ้นหน้าใหม่ หัวตารางซ้ำ
 * - ตราครุฑและตราโรงเรียนมาจากไฟล์ใน assets/emblems เท่านั้น (ดู assets/emblems/README.md) — ระบบไม่วาดตราขึ้นเอง
 * - ไม่มีลายมือชื่อในเอกสาร: เส้นลงชื่อเว้นว่างให้ลงนามจริง (ข้อ 40)
 */
import 'server-only';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { wrapText } from './thai-text';

const FONT_REGULAR = 'THSarabunPSK';
const FONT_BOLD = 'THSarabunPSK-Bold';

/**
 * แบบฟอร์มต้นฉบับจัดวางตัวอักษรตามความกว้างของแต่ละตัวโดยไม่ใช้ kerning ระหว่างคู่อักษร
 * จึงปิด kerning เพื่อให้ความกว้างของข้อความเท่ากับต้นฉบับ (ลักษณะอื่นของฟอนต์ เช่น การวางสระ/วรรณยุกต์ ยังทำงานตามปกติ)
 */
const TEXT_FEATURES = { kern: false } as unknown as PDFKit.Mixins.OpenTypeFeatures[];

export type Emblem = 'garuda' | 'crest';

interface Assets {
  regular: Buffer;
  bold: Buffer;
  emblems: Record<Emblem, Buffer | null>;
}

let assetCache: Assets | null = null;

function loadAssets(): Assets {
  if (assetCache) return assetCache;
  const root = path.join(process.cwd(), 'assets');
  const emblem = (file: string) => {
    const full = path.join(root, 'emblems', file);
    return existsSync(full) ? readFileSync(full) : null;
  };
  assetCache = {
    regular: readFileSync(path.join(root, 'fonts', 'THSarabunPSK-Regular.ttf')),
    bold: readFileSync(path.join(root, 'fonts', 'THSarabunPSK-Bold.ttf')),
    emblems: { garuda: emblem('garuda.png'), crest: emblem('school-crest.png') },
  };
  return assetCache;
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
  size?: number;
}

/** สีหมึกของเอกสารราชการ: ดำล้วน */
export const INK = '#000000';
/** ข้อความกำกับของระบบ (ไม่ใช่เนื้อหาของแบบ) */
export const MUTED = '#555555';

/** ขนาดอักษรปกติของแบบฟอร์ม (TH SarabunPSK 16 pt ตามต้นฉบับ) */
export const BODY_SIZE = 16;
/** สัดส่วนของระยะบรรทัดต่อขนาดอักษร: 16 pt → 18.1 pt ตามต้นฉบับ */
const LINE_RATIO = 1.13;
/** ระยะจากขอบบนของบรรทัดถึงเส้นฐานของอักษร ต่อขนาดอักษร */
const ASCENT_RATIO = 0.85;

export interface PageGeometry {
  width: number;
  height: number;
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
}

/** A4 แนวตั้ง — ขอบกระดาษของหน้าข้อมูลประกอบ ใช้ระยะเดียวกับแบบ “บันทึกข้อความ” ของโรงเรียน */
export const PAGE: PageGeometry = {
  width: 595.28,
  height: 841.89,
  marginTop: 60,
  marginBottom: 56,
  marginLeft: 85,
  marginRight: 57,
};

/** A4 แนวนอน */
export const PAGE_LANDSCAPE: PageGeometry = {
  width: 841.89,
  height: 595.28,
  marginTop: 52,
  marginBottom: 50,
  marginLeft: 57,
  marginRight: 57,
};

export class PdfBuilder {
  /** เอกสาร pdfkit — ใช้โดย FormSheet ในโฟลเดอร์เดียวกันเท่านั้น */
  readonly doc: PDFKit.PDFDocument;
  private readonly chunks: Buffer[] = [];
  private readonly finished: Promise<Uint8Array>;
  private readonly assets: Assets;
  private geometry: PageGeometry;
  /** ตำแหน่งแนวตั้งปัจจุบันของเนื้อหาแบบไหลต่อเนื่อง (pt จากขอบบนของหน้า) */
  y: number;
  private readonly tags = new Map<number, string>();
  private activeTag: string | null = null;
  constructor(meta: PdfMeta) {
    this.assets = loadAssets();
    this.geometry = PAGE;
    this.y = this.geometry.marginTop;
    this.doc = new PDFDocument({
      // หน้าแรกถูกสร้างเมื่อเริ่มเขียน (startPage) เพราะแต่ละแบบใช้แนวกระดาษต่างกัน
      autoFirstPage: false,
      bufferPages: true,
      // ไม่โหลดฟอนต์มาตรฐาน (Helvetica) ซึ่งไม่มีอักษรไทย
      font: this.assets.regular as unknown as string,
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
    this.doc.registerFont(FONT_REGULAR, this.assets.regular);
    this.doc.registerFont(FONT_BOLD, this.assets.bold);
    // สีและฟอนต์เริ่มต้นตั้งเมื่อเริ่มหน้าแรก (startPage) — ยังเขียนเนื้อหาไม่ได้จนกว่าจะมีหน้า
    this.finished = new Promise((resolve, reject) => {
      this.doc.on('data', (chunk: Buffer) => this.chunks.push(chunk));
      this.doc.on('end', () => resolve(new Uint8Array(Buffer.concat(this.chunks))));
      this.doc.on('error', reject);
    });
  }

  /* ---------- ส่วนที่ FormSheet ใช้ ---------- */

  get page(): PageGeometry {
    return this.geometry;
  }

  /** เลือกฟอนต์และขนาดสำหรับคำสั่งวาดถัดไป */
  use(size: number, bold = false): void {
    this.doc.font(bold ? FONT_BOLD : FONT_REGULAR).fontSize(size);
  }

  widthOf(text: string, size: number, bold = false): number {
    this.use(size, bold);
    return this.doc.widthOfString(text, { features: TEXT_FEATURES });
  }

  /** ความกว้างของข้อความด้วยฟอนต์และขนาดที่เลือกอยู่ */
  private widthOfCurrent(text: string): number {
    return this.doc.widthOfString(text, { features: TEXT_FEATURES });
  }

  /** วาดข้อความหนึ่งบรรทัดโดยให้เส้นฐานของอักษรอยู่ที่ `baseline` */
  draw(
    text: string,
    x: number,
    baseline: number,
    size: number,
    bold = false,
    color: string = INK,
    options: { characterSpacing?: number } = {},
  ): void {
    if (!text) return;
    this.use(size, bold);
    this.doc.fillColor(color).text(text, x, baseline, {
      lineBreak: false,
      baseline: 'alphabetic',
      characterSpacing: options.characterSpacing ?? 0,
      features: TEXT_FEATURES,
    });
  }

  /** ตราจากไฟล์ใน assets/emblems — คืน false เมื่อไม่มีไฟล์ตรา (พื้นที่ตราจะเว้นว่าง ระบบไม่วาดตราแทน) */
  emblem(kind: Emblem, x: number, y: number, width: number, height: number): boolean {
    const image = this.assets.emblems[kind];
    if (!image) return false;
    this.doc.image(image, x, y, { width, height });
    return true;
  }

  /** เริ่มหน้าใหม่ตามแนวกระดาษที่กำหนด (A4) */
  startPage(options: { landscape?: boolean } = {}): void {
    this.geometry = options.landscape ? PAGE_LANDSCAPE : PAGE;
    this.doc.addPage({
      size: 'A4',
      layout: options.landscape ? 'landscape' : 'portrait',
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    this.doc.font(FONT_REGULAR).fillColor(INK);
    this.y = this.geometry.marginTop;
    if (this.activeTag) this.tags.set(this.pageIndex, this.activeTag);
  }

  /* ---------- การจัดหน้าแบบไหลต่อเนื่อง (หน้าข้อมูลประกอบของระบบ) ---------- */

  private get left(): number {
    return this.geometry.marginLeft;
  }

  get contentWidth(): number {
    return this.geometry.width - this.geometry.marginLeft - this.geometry.marginRight;
  }

  private get bottom(): number {
    return this.geometry.height - this.geometry.marginBottom;
  }

  private get pageIndex(): number {
    const range = this.doc.bufferedPageRange();
    return range.start + range.count - 1;
  }

  private lineHeight(size: number): number {
    return size * LINE_RATIO;
  }

  private baseline(size: number): number {
    return this.y + size * ASCENT_RATIO;
  }

  /** ขึ้นหน้าใหม่ในแนวกระดาษเดิม (หรือตามที่ระบุ) สำหรับเนื้อหาแบบไหลต่อเนื่อง */
  newPage(options: { landscape?: boolean } = {}): void {
    this.startPage({ landscape: options.landscape ?? this.geometry === PAGE_LANDSCAPE });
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

  /** ป้ายกำกับมุมขวาบนของหน้าข้อมูลประกอบ — ใช้กับหน้าปัจจุบันและหน้าที่ต่อเนื่องจนกว่าจะกำหนดใหม่ (null = ไม่มี) */
  tag(text: string | null): void {
    this.activeTag = text;
    if (text) this.tags.set(this.pageIndex, text);
    else this.tags.delete(this.pageIndex);
  }

  rule(): void {
    this.ensureSpace(8);
    this.doc
      .moveTo(this.left, this.y)
      .lineTo(this.left + this.contentWidth, this.y)
      .lineWidth(0.5)
      .strokeColor(INK)
      .stroke();
    this.y += 8;
  }

  /** ข้อความหนึ่งย่อหน้า (ตัดบรรทัดภาษาไทยให้ และขึ้นหน้าใหม่เมื่อเต็มหน้า) */
  text(content: string, options: TextOptions = {}): void {
    const size = options.size ?? BODY_SIZE;
    const bold = options.bold === true;
    const indent = options.indent ?? 0;
    const width = this.contentWidth - indent;
    this.use(size, bold);
    const lines = wrapText(content, width, (value) => this.widthOfCurrent(value), options.firstLineIndent ?? 0);
    const lineHeight = this.lineHeight(size);
    // ย่อหน้าสั้นไม่ถูกแบ่งข้ามหน้า (กันบรรทัดกำพร้าเพียงบรรทัดเดียวบนหน้าถัดไป)
    if (lines.length <= 4) this.ensureSpace(lines.length * lineHeight);
    lines.forEach((line, index) => {
      this.ensureSpace(lineHeight);
      const lineWidth = this.widthOf(line, size, bold);
      const offset = index === 0 ? (options.firstLineIndent ?? 0) : 0;
      const x =
        options.align === 'center'
          ? this.left + indent + (width - lineWidth) / 2
          : options.align === 'right'
            ? this.left + indent + width - lineWidth
            : this.left + indent + offset;
      this.draw(line, x, this.baseline(size), size, bold, options.color ?? INK);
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

  /** หัวข้อของส่วน — ไม่ปล่อยให้หัวข้ออยู่ท้ายหน้าโดยไม่มีเนื้อหาตาม */
  heading(content: string, size = 18): void {
    this.ensureSpace(this.lineHeight(size) + 46);
    this.text(content, { size, bold: true, after: 2 });
  }

  /** แถว “ป้าย: ค่า” — ค่ายาวตัดบรรทัดในคอลัมน์ของตัวเอง */
  field(label: string, value: string, labelWidth = 92): void {
    const size = BODY_SIZE;
    const lineHeight = this.lineHeight(size);
    this.use(size, false);
    const lines = wrapText(value || '–', this.contentWidth - labelWidth, (text) => this.widthOfCurrent(text));
    this.ensureSpace(lineHeight * Math.min(lines.length, 3));
    this.draw(label, this.left, this.baseline(size), size, true);
    for (const line of lines) {
      this.ensureSpace(lineHeight);
      this.draw(line, this.left + labelWidth, this.baseline(size), size);
      this.y += lineHeight;
    }
  }

  /** ตารางของหน้าข้อมูลประกอบ: มีเส้นครบ หัวตารางซ้ำทุกหน้า แถวไม่ถูกตัดข้ามหน้า */
  table(columns: readonly TableColumn[], rows: readonly (readonly string[])[], options: TableOptions | string = {}): void {
    const settings: TableOptions = typeof options === 'string' ? { emptyText: options } : options;
    const size = settings.size ?? 14;
    const lineHeight = this.lineHeight(size);
    const padX = 4;
    const padY = 2;
    const total = columns.reduce((sum, column) => sum + column.width, 0);
    const widths = columns.map((column) => (column.width / total) * this.contentWidth);
    const lefts = widths.map((_, index) => this.left + widths.slice(0, index).reduce((sum, w) => sum + w, 0));
    const right = this.left + this.contentWidth;
    const wrapCell = (cell: string, width: number, bold: boolean): string[] => {
      this.use(size, bold);
      return wrapText(cell || '', Math.max(8, width - padX * 2), (text) => this.widthOfCurrent(text));
    };
    const paint = (cells: readonly string[][], bold: boolean, aligns: readonly TableColumn['align'][]) => {
      const height = Math.max(1, ...cells.map((lines) => lines.length)) * lineHeight + padY * 2;
      const top = this.y;
      cells.forEach((lines, index) => {
        const cellLeft = lefts[index] ?? this.left;
        const inner = (widths[index] ?? 0) - padX * 2;
        lines.forEach((line, lineIndex) => {
          const lineWidth = this.widthOf(line, size, bold);
          const align = aligns[index];
          const x = cellLeft + padX + (align === 'right' ? inner - lineWidth : align === 'center' ? (inner - lineWidth) / 2 : 0);
          this.draw(line, x, top + padY + lineIndex * lineHeight + size * ASCENT_RATIO, size, bold);
        });
      });
      this.doc.lineWidth(0.5).strokeColor(INK);
      for (const x of [...lefts, right]) this.doc.moveTo(x, top).lineTo(x, top + height).stroke();
      this.doc.moveTo(this.left, top + height).lineTo(right, top + height).stroke();
      this.y = top + height;
    };
    const header = () => {
      this.doc.moveTo(this.left, this.y).lineTo(right, this.y).lineWidth(0.5).strokeColor(INK).stroke();
      paint(
        columns.map((column, index) => wrapCell(column.header, widths[index] ?? 0, true)),
        true,
        columns.map(() => 'center' as const),
      );
    };

    this.ensureSpace(lineHeight * 3 + padY * 4);
    header();
    if (rows.length === 0) {
      this.text(settings.emptyText ?? 'ไม่มีรายการ', { size, color: MUTED, indent: padX });
      return;
    }
    for (const row of rows) {
      const cells = columns.map((_, index) => wrapCell(row[index] ?? '', widths[index] ?? 0, false));
      const height = Math.max(1, ...cells.map((lines) => lines.length)) * lineHeight + padY * 2;
      if (this.ensureSpace(height)) header();
      paint(
        cells,
        false,
        columns.map((column) => column.align),
      );
    }
  }

  /**
   * ปิดเอกสาร: ใส่ลายน้ำ (ถ้ามี) ป้ายกำกับของหน้าข้อมูลประกอบ และบรรทัดอ้างอิงของระบบที่ขอบล่างให้ทุกหน้า แล้วคืนไบต์ของไฟล์
   * บรรทัดอ้างอิงอยู่ในขอบกระดาษด้านล่าง นอกพื้นที่ของแบบฟอร์ม
   */
  async finish(options: { footer: string; watermark?: string | null }): Promise<Uint8Array> {
    const range = this.doc.bufferedPageRange();
    for (let index = 0; index < range.count; index += 1) {
      this.doc.switchToPage(range.start + index);
      const { width, height } = this.doc.page;
      if (options.watermark) {
        this.doc.save();
        this.doc.rotate(-32, { origin: [width / 2, height / 2] });
        this.use(120, true);
        const textWidth = this.widthOfCurrent(options.watermark);
        this.doc
          .fillColor('#000000')
          .opacity(0.07)
          .text(options.watermark, (width - textWidth) / 2, height / 2 + 30, {
            lineBreak: false,
            baseline: 'alphabetic',
            features: TEXT_FEATURES,
          });
        this.doc.restore();
      }
      this.doc.opacity(1);
      const tag = this.tags.get(range.start + index);
      if (tag) {
        const tagWidth = this.widthOf(tag, 14);
        this.draw(tag, width - PAGE.marginRight - tagWidth, 40, 14);
      }
      const footerSize = 10;
      const footerBase = height - 16;
      this.draw(options.footer, 36, footerBase, footerSize, false, MUTED);
      const pageLabel = `หน้า ${index + 1}/${range.count}`;
      this.draw(pageLabel, width - 36 - this.widthOf(pageLabel, footerSize), footerBase, footerSize, false, MUTED);
    }
    this.doc.flushPages();
    this.doc.end();
    return this.finished;
  }
}
