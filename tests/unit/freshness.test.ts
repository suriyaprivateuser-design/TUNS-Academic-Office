import { describe, expect, it } from 'vitest';
import { formatFreshnessMark, parseFreshnessMark } from '@/lib/storage/freshness';

describe('the mark of the last write of a user', () => {
  it('survives a round trip through the cookie value', () => {
    const value = formatFreshnessMark(1_796_610_020_137, 'a1b2c3d4');
    expect(value).toBe('1796610020137.a1b2c3d4');
    expect(parseFreshnessMark(value, 'a1b2c3d4')).toBe(1_796_610_020_137);
    // เครื่องหมายของข้อมูลตั้งต้น
    expect(parseFreshnessMark(formatFreshnessMark(1, 'a1b2c3d4'), 'a1b2c3d4')).toBe(1);
  });

  it('is ignored when another deployment issued it', () => {
    // ข้อมูลสาธิตเริ่มใหม่ทุก deployment: เครื่องหมายเดิมชี้ไปยังรุ่นที่ไม่มีอยู่ใน deployment นี้
    expect(parseFreshnessMark('1796610020137.a1b2c3d4', 'ffffffff')).toBeUndefined();
    // รูปแบบเดิมที่ไม่มีป้ายของ deployment
    expect(parseFreshnessMark('1796610020137', 'a1b2c3d4')).toBeUndefined();
  });

  it('is ignored when it is not a mark at all', () => {
    for (const raw of [undefined, '', '.a1b2c3d4', 'abc.a1b2c3d4', '-5.a1b2c3d4', '1.5.a1b2c3d4', '0.a1b2c3d4']) {
      expect(parseFreshnessMark(raw, 'a1b2c3d4')).toBeUndefined();
    }
    expect(parseFreshnessMark(`${'9'.repeat(17)}.a1b2c3d4`, 'a1b2c3d4')).toBeUndefined();
    expect(parseFreshnessMark(`${'9'.repeat(16)}.a1b2c3d4`, 'a1b2c3d4')).toBeUndefined();
  });

  it('uses the tag of the current deployment by default', () => {
    expect(parseFreshnessMark(formatFreshnessMark(42))).toBe(42);
  });
});
