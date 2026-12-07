/**
 * งานบันทึกที่ไม่ควรหน่วงคำตอบ (เช่น Audit Log ของการเปิดเอกสารหรือดาวน์โหลดไฟล์)
 *
 * ปกติทำหลังส่งคำตอบด้วย `after()` — งานจึงเขียนฐานข้อมูลไปพร้อมกับคำขอถัดไปของผู้ใช้
 * ซึ่งปลอดภัยเมื่อที่เก็บข้อมูลมีตัวล็อกกลาง (Write Gateway ของระบบจริงใช้ LockService)
 *
 * เว็บสาธิตบน serverless ไม่มีตัวล็อกกลาง (ดู shared-snapshot.ts): การเขียนสองรายการพร้อมกันจากคนละ instance
 * อาจทำให้รายการหนึ่งหาย จึงทำงานบันทึกให้เสร็จก่อนตอบ เพื่อให้การเขียนของผู้ใช้คนเดียวกันเรียงลำดับกันเสมอ
 */
import 'server-only';
import { after } from 'next/server';
import { hasUnlockedSharedStore } from '@/lib/storage';

export async function runAfterResponse(task: () => Promise<void>): Promise<void> {
  if (hasUnlockedSharedStore()) {
    await task();
    return;
  }
  after(task);
}
