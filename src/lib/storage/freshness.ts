/**
 * Read-your-writes ข้าม serverless instance
 *
 * ข้อมูลของแต่ละ instance อาจเก่ากว่าการเขียนที่เพิ่งเกิดบน instance อื่น
 * หลังผู้ใช้เขียนข้อมูลสำเร็จ ระบบตั้ง cookie อายุสั้นเก็บ “เครื่องหมายของการเขียนล่าสุด”
 * (เวลาเป็น ms หรือเลขลำดับรุ่นที่ที่เก็บข้อมูลคืนมา)
 * คำขอถัดไปของผู้ใช้คนเดิมจะอ่านและเขียนบนข้อมูลที่ใหม่อย่างน้อยเท่าเครื่องหมายนั้นเสมอ
 * (cookie นี้ไม่มีข้อมูลใดนอกจากตัวเลขกับป้ายของ deployment และไม่มีผลต่อสิทธิ์การเข้าถึง)
 */
import 'server-only';
import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { getDemoSharedScope } from '@/lib/env';

const COOKIE_NAME = 'tuns_fresh';
const MAX_AGE_SECONDS = 90;

/**
 * ป้ายของ deployment ปัจจุบัน — เครื่องหมายที่ออกโดย deployment อื่นเทียบกับข้อมูลของ deployment นี้ไม่ได้
 * (ข้อมูลสาธิตเริ่มใหม่ทุก deployment) ถ้ายังใช้เครื่องหมายเดิม คำขอแรก ๆ หลัง deploy จะรอรุ่นที่ไม่มีอยู่จริง
 */
function scopeTag(): string {
  return createHash('sha256').update(getDemoSharedScope()).digest('hex').slice(0, 8);
}

/** ค่าใน cookie: `<เครื่องหมาย>.<ป้ายของ deployment>` */
export function parseFreshnessMark(raw: string | undefined, tag: string = scopeTag()): number | undefined {
  if (!raw) return undefined;
  const separator = raw.indexOf('.');
  if (separator < 0 || raw.slice(separator + 1) !== tag) return undefined;
  const digits = raw.slice(0, separator);
  if (!/^[0-9]{1,16}$/.test(digits)) return undefined;
  const value = Number(digits);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function formatFreshnessMark(mark: number, tag: string = scopeTag()): string {
  return `${mark}.${tag}`;
}

export async function getMinFreshAt(): Promise<number | undefined> {
  try {
    const store = await cookies();
    return parseFreshnessMark(store.get(COOKIE_NAME)?.value);
  } catch {
    // อยู่นอก request scope (สคริปต์/การทดสอบ)
    return undefined;
  }
}

export async function markWrite(at: number = Date.now()): Promise<void> {
  try {
    const store = await cookies();
    // คำขอเดียวอาจเขียนหลายครั้ง (ฐานข้อมูลและไฟล์): เก็บเครื่องหมายที่ใหม่ที่สุดเสมอ
    const current = parseFreshnessMark(store.get(COOKIE_NAME)?.value);
    if (current !== undefined && current >= at) return;
    store.set(COOKIE_NAME, formatFreshnessMark(at), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: MAX_AGE_SECONDS,
    });
  } catch {
    // ตั้ง cookie ไม่ได้ระหว่าง render ของ Server Component หรือนอก request — ข้ามได้อย่างปลอดภัย
  }
}
