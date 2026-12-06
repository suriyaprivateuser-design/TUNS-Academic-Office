/**
 * ตัวช่วยของ Route Handler: ตอบข้อผิดพลาดในรูปเดียวกันทั้งระบบ และตรวจต้นทางของคำขอที่เปลี่ยนแปลงข้อมูล
 */
import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { AppError, isAppError, toPublicError, type AppErrorCode } from '@/lib/errors';

const NO_STORE = { 'cache-control': 'private, no-store' } as const;

export function errorResponse(error: unknown): NextResponse {
  if (!isAppError(error) || error.code === 'INTERNAL' || error.code === 'INTEGRATION') {
    console.error('[route]', error);
  }
  const publicError = toPublicError(error);
  const status = isAppError(error) ? error.status : 500;
  return NextResponse.json(
    { error: publicError.code, message: publicError.message, fieldErrors: publicError.fieldErrors },
    { status, headers: NO_STORE },
  );
}

export function errorCodeResponse(code: AppErrorCode, message?: string): NextResponse {
  return errorResponse(new AppError(code, message));
}

export function jsonResponse<T>(data: T, init: { status?: number } = {}): NextResponse {
  return NextResponse.json(data, { status: init.status ?? 200, headers: NO_STORE });
}

/**
 * คำขอที่เปลี่ยนแปลงข้อมูลต้องมาจากหน้าเว็บของระบบเอง (กัน CSRF ชั้นที่สอง ต่อจาก SameSite cookie)
 * เบราว์เซอร์ส่ง `Origin` ให้เสมอกับ PUT/POST/DELETE ข้ามต้นทาง — ไม่มี Origin ถือว่าไม่ผ่าน
 */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).host === (request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
  } catch {
    return false;
  }
}

/** Content-Disposition ที่รองรับชื่อไฟล์ภาษาไทย (RFC 6266 / RFC 5987) */
export function contentDisposition(kind: 'inline' | 'attachment', filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]+/g, '_').replace(/["\\]/g, '_') || 'file';
  return `${kind}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
