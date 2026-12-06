import { describe, expect, it } from 'vitest';
import { AppError, conflict, isAppError, toPublicError } from '@/lib/errors';
import { GoogleApiError, isGoogleApiError } from '@/lib/google/client';

describe('error identification across bundles', () => {
  it('recognises an AppError created by another copy of the class', () => {
    // จำลองสำเนาของ class จากอีก bundle หนึ่ง: โครงสร้างเดียวกัน เครื่องหมายเดียวกัน แต่ไม่ใช่ class เดียวกัน
    class ForeignAppError extends Error {
      readonly code = 'CONFLICT';
      readonly status = 409;
    }
    const foreign = Object.assign(new ForeignAppError('ข้อมูลถูกแก้ไขแล้ว'), {
      [Symbol.for('tuns.AppError')]: true,
    });
    expect(foreign instanceof AppError).toBe(false);
    expect(isAppError(foreign)).toBe(true);
    expect(toPublicError(foreign)).toMatchObject({ code: 'CONFLICT', message: 'ข้อมูลถูกแก้ไขแล้ว' });
  });

  it('does not mistake ordinary errors or look-alike objects for an AppError', () => {
    expect(isAppError(conflict())).toBe(true);
    expect(isAppError(new Error('boom'))).toBe(false);
    expect(isAppError({ code: 'CONFLICT', status: 409, message: 'x' })).toBe(false);
    expect(isAppError(null)).toBe(false);
    expect(isAppError('CONFLICT')).toBe(false);
    // ข้อผิดพลาดทั่วไปต้องไม่เผยรายละเอียดภายในออกไป
    expect(toPublicError(new Error('secret detail')).message).not.toContain('secret');
  });

  it('recognises a GoogleApiError by brand', () => {
    expect(isGoogleApiError(new GoogleApiError(404, 'notFound', 'missing'))).toBe(true);
    expect(isGoogleApiError(new Error('x'))).toBe(false);
    expect(isGoogleApiError({ status: 404 })).toBe(false);
  });
});
