import { describe, expect, it } from 'vitest';
import { breakUnits, wrapText } from '@/lib/pdf/thai-text';

// ตัววัดจำลอง: นับกลุ่มอักขระ (สระบน/ล่างและวรรณยุกต์ไม่กินความกว้าง เหมือนฟอนต์จริง)
const graphemes = new Intl.Segmenter('th', { granularity: 'grapheme' });
const measure = (text: string) => Array.from(graphemes.segment(text)).length;

describe('Thai line breaking', () => {
  it('breaks between words, never inside one', () => {
    const text = 'นักเรียนเข้าร่วมการแข่งขันทักษะวิชาการระดับเขตพื้นที่การศึกษา';
    const lines = wrapText(text, 12, measure);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join('')).toBe(text);
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(12);
    // ทุกบรรทัดต้องเป็นการต่อกันของคำเต็ม ๆ ตามพจนานุกรม
    const units = breakUnits(text);
    let cursor = 0;
    for (const line of lines) {
      let built = '';
      while (built.length < line.length) built += units[cursor++];
      expect(built).toBe(line);
    }
  });

  it('keeps combining marks with their base consonant when a long unit must be split', () => {
    const lines = wrapText('ก็ก็ก็ก็ก็ก็ก็ก็', 3, () => 99);
    // แม้ตัววัดจะบอกว่ากว้างเกินเสมอ ก็ต้องไม่มีบรรทัดใดขึ้นต้นด้วยไม้ไต่คู้
    for (const line of lines) expect(line).not.toMatch(/^[ัิ-ฺ็-๎]/u);
    expect(lines.join('')).toBe('ก็ก็ก็ก็ก็ก็ก็ก็');
  });

  it('does not start a line with mai yamok or closing punctuation', () => {
    const lines = wrapText('เด็ก ๆ ทุกคน (รวมครู) มาพร้อมกัน', 6, measure);
    for (const line of lines) expect(line).not.toMatch(/^[ๆ)]/u);
  });

  it('preserves explicit line breaks and blank lines, and trims line edges', () => {
    expect(wrapText('บรรทัดแรก\n\nบรรทัดที่สาม', 50, measure)).toEqual(['บรรทัดแรก', '', 'บรรทัดที่สาม']);
    for (const line of wrapText('คำ หนึ่ง สอง สาม สี่ ห้า หก เจ็ด', 8, measure)) {
      expect(line).toBe(line.trim());
    }
  });

  it('applies the first-line indent only to the first line', () => {
    const text = 'หนึ่งสองสามสี่ห้าหกเจ็ดแปดเก้าสิบ';
    const plain = wrapText(text, 10, measure);
    const indented = wrapText(text, 10, measure, 6);
    expect(measure(indented[0] ?? '')).toBeLessThanOrEqual(4);
    expect(indented.join('')).toBe(plain.join(''));
    for (const line of indented.slice(1)) expect(measure(line)).toBeLessThanOrEqual(10);
  });

  it('keeps codes, times and non-breaking spaces together', () => {
    expect(breakUnits('เลขที่ CL-2569-0001 เวลา 08:30–11:10\u00A0น. จำนวน 1,250 คน')).toEqual(
      expect.arrayContaining(['CL-2569-0001', '08:30–11:10\u00A0น.', '1,250']),
    );
    const lines = wrapText('ส่งเมื่อ 6\u00A0ธ.ค.\u00A02569\u00A021:30\u00A0น.', 20, measure);
    expect(lines).toEqual(['ส่งเมื่อ', '6\u00A0ธ.ค.\u00A02569\u00A021:30\u00A0น.']);
    // วันที่และเวลาไม่ถูกแยกออกจากกันที่เครื่องหมาย “:”
    expect(lines.join('\n')).not.toMatch(/21:\n|:\n30/);
  });

  it('splits a single unbreakable token that is wider than the line', () => {
    const lines = wrapText('https://example.test/a-very-long-path-without-any-break', 10, measure);
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(10);
  });
});
