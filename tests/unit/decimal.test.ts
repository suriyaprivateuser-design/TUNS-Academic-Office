import { describe, expect, it } from 'vitest';
import { formatDecimal, fromScaled, percentText, sumScaled, toScaled } from '@/lib/utils/decimal';

describe('decimal text helpers', () => {
  it('converts typed numbers to scaled integers without floating point error', () => {
    expect(toScaled('2500.50', 2)).toBe(250050);
    expect(toScaled('2,500.5', 2)).toBe(250050);
    expect(toScaled('0.1', 1)).toBe(1);
    expect(toScaled('12', 0)).toBe(12);
    // ทศนิยมที่เกินจำนวนตำแหน่งของช่องถูกตัดทิ้ง ไม่ปัด
    expect(toScaled('1.29', 1)).toBe(12);
  });

  it('treats blank and non-numeric text as “no value”', () => {
    for (const value of ['', '   ', 'abc', '-5', '1.2.3', null, undefined]) {
      expect(toScaled(value, 2), String(value)).toBeNull();
    }
  });

  it('formats scaled integers with thousands separators', () => {
    expect(fromScaled(250050, 2)).toBe('2,500.5');
    expect(fromScaled(250050, 2, { fixed: 2 })).toBe('2,500.50');
    expect(fromScaled(250000, 2)).toBe('2,500');
    expect(fromScaled(5, 2, { fixed: 2 })).toBe('0.05');
    expect(fromScaled(1234567, 0)).toBe('1,234,567');
    expect(fromScaled(1234567, 0, { group: false })).toBe('1234567');
    expect(fromScaled(-75025, 2, { fixed: 2 })).toBe('-750.25');
  });

  it('formats typed values and leaves other text untouched', () => {
    expect(formatDecimal('14250.75', 2, { fixed: 2 })).toBe('14,250.75');
    expect(formatDecimal('1.5', 1)).toBe('1.5');
    expect(formatDecimal('18', 1)).toBe('18');
    expect(formatDecimal(' ประมาณ 5 ', 0)).toBe('ประมาณ 5');
    expect(formatDecimal('', 2)).toBe('');
  });

  it('sums exactly and reports “nothing to sum” as null', () => {
    expect(sumScaled(['0.1', '0.2'], 1)).toBe(3);
    expect(sumScaled(['15000', '5000', '', undefined], 2)).toBe(2000000);
    expect(sumScaled(['', null, undefined], 2)).toBeNull();
    expect(sumScaled([], 0)).toBeNull();
  });

  it('computes a percentage only when the base is positive', () => {
    expect(percentText(1150, 1200)).toBe('95.83');
    expect(percentText(82, 80)).toBe('102.50');
    expect(percentText(0, 20)).toBe('0.00');
    expect(percentText(5, 0)).toBe('');
    expect(percentText(null, 20)).toBe('');
    expect(percentText(5, null)).toBe('');
  });
});
