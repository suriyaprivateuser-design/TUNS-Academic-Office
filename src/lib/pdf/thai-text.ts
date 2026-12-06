/**
 * ตัดบรรทัดข้อความไทยสำหรับเอกสาร PDF
 *
 * ภาษาไทยไม่มีช่องว่างคั่นคำ ตัวตัดบรรทัดทั่วไป (ตัดที่ช่องว่าง) จึงตัดกลางคำหรือปล่อยให้ล้นขอบ
 * ที่นี่แบ่งคำด้วย `Intl.Segmenter` (พจนานุกรมภาษาไทยของ ICU) แล้วจัดบรรทัดตามความกว้างจริงของตัวอักษร
 * ฟังก์ชันบริสุทธิ์: รับตัววัดความกว้างเข้ามา จึงทดสอบได้โดยไม่ต้องมีฟอนต์
 */
export type Measure = (text: string) => number;

const wordSegmenter = new Intl.Segmenter('th', { granularity: 'word' });
const graphemeSegmenter = new Intl.Segmenter('th', { granularity: 'grapheme' });

/** อักขระที่ห้ามขึ้นต้นบรรทัด (ไม้ยมก ไปยาลน้อย และเครื่องหมายปิด) */
const NO_LINE_START = /^[ๆฯ)\]}»”’,.;:!?%]/u;
/** อักขระที่ห้ามอยู่ท้ายบรรทัด (เครื่องหมายเปิด) */
const NO_LINE_END = /[([{«“‘]$/u;

/** ตัวเลข อักษรละติน และเครื่องหมายที่ใช้ภายในรหัส/เวลา/ช่วงตัวเลข — ไม่ตัดบรรทัดระหว่างกัน */
const STICKY_END = /[0-9A-Za-z:.,/\-–_@#]$/u;
const STICKY_START = /^[0-9A-Za-z:.,/\-–_@#]/u;
const NBSP = '\u00A0';

/** แบ่งข้อความเป็นหน่วยที่ตัดบรรทัดได้ระหว่างกัน */
export function breakUnits(text: string): string[] {
  const units: string[] = [];
  for (const { segment } of wordSegmenter.segment(text)) {
    const previous = units[units.length - 1];
    const glue =
      previous !== undefined &&
      (NO_LINE_START.test(segment) ||
        NO_LINE_END.test(previous) ||
        // “08:30–11:10”, “CL-2569-0001”, “1,250” ต้องอยู่บรรทัดเดียวกัน
        (STICKY_END.test(previous) && STICKY_START.test(segment)) ||
        // ช่องว่างไม่ตัดคำ (U+00A0) ยึดสองฝั่งไว้ด้วยกัน เช่น “10:15 น.”
        segment.startsWith(NBSP) ||
        previous.endsWith(NBSP));
    if (glue) units[units.length - 1] = previous + segment;
    else units.push(segment);
  }
  return units;
}

/** ตัดหน่วยที่ยาวเกินบรรทัด (เช่น URL หรือเลขยาว) ตามกลุ่มอักขระ — ไม่แยกสระ/วรรณยุกต์ออกจากพยัญชนะ */
function splitLongUnit(unit: string, maxWidth: number, measure: Measure): string[] {
  const parts: string[] = [];
  let current = '';
  for (const { segment } of graphemeSegmenter.segment(unit)) {
    if (current && measure(current + segment) > maxWidth) {
      parts.push(current);
      current = segment;
    } else {
      current += segment;
    }
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * จัดข้อความเป็นบรรทัดที่กว้างไม่เกิน `maxWidth`
 * `firstLineIndent` ลดความกว้างของบรรทัดแรก (ย่อหน้า) — บรรทัดว่างในข้อความต้นฉบับถูกคงไว้
 */
export function wrapText(
  text: string,
  maxWidth: number,
  measure: Measure,
  firstLineIndent = 0,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (paragraph.trim() === '') {
      lines.push('');
      continue;
    }
    let line = '';
    let limit = Math.max(1, maxWidth - firstLineIndent);
    const flush = () => {
      lines.push(line.trimEnd());
      line = '';
      limit = maxWidth;
    };
    for (const unit of breakUnits(paragraph.trim())) {
      if (measure((line + unit).trimEnd()) <= limit) {
        line += unit;
        continue;
      }
      if (line.trim()) flush();
      const piece = unit.trimStart();
      if (!piece) continue;
      if (measure(piece) <= limit) {
        line = piece;
        continue;
      }
      const parts = splitLongUnit(piece, limit, measure);
      for (const [index, part] of parts.entries()) {
        line = part;
        if (index < parts.length - 1) flush();
      }
    }
    if (line.trim()) flush();
  }
  return lines;
}
