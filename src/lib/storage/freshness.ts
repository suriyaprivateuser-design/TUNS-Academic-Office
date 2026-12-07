/**
 * Read-your-writes ข้าม serverless instance
 *
 * ข้อมูลของแต่ละ instance อาจเก่ากว่าการเขียนที่เพิ่งเกิดบน instance อื่น
 * หลังผู้ใช้เขียนข้อมูลสำเร็จ ระบบตั้ง cookie อายุสั้นเก็บ “เครื่องหมายของการเขียนล่าสุด”
 * (เวลาเป็น ms หรือเลขลำดับรุ่นที่ที่เก็บข้อมูลคืนมา ซึ่งเป็นเวลาเป็น ms เช่นกัน)
 * คำขอถัดไปของผู้ใช้คนเดิมจะอ่านและเขียนบนข้อมูลที่ใหม่อย่างน้อยเท่าเครื่องหมายนั้นเสมอ
 * (cookie นี้ไม่มีข้อมูลใดนอกจากตัวเลข และไม่มีผลต่อสิทธิ์การเข้าถึง)
 */
import 'server-only';
import { cookies } from 'next/headers';

const COOKIE_NAME = 'tuns_fresh';
const MAX_AGE_SECONDS = 90;

export async function getMinFreshAt(): Promise<number | undefined> {
  try {
    const store = await cookies();
    const value = Number(store.get(COOKIE_NAME)?.value);
    return Number.isFinite(value) && value > 0 ? value : undefined;
  } catch {
    // อยู่นอก request scope (สคริปต์/การทดสอบ)
    return undefined;
  }
}

export async function markWrite(at: number = Date.now()): Promise<void> {
  try {
    const store = await cookies();
    // คำขอเดียวอาจเขียนหลายครั้ง (ฐานข้อมูลและไฟล์): เก็บเครื่องหมายที่ใหม่ที่สุดเสมอ
    const current = Number(store.get(COOKIE_NAME)?.value);
    if (Number.isFinite(current) && current >= at) return;
    store.set(COOKIE_NAME, String(at), {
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
