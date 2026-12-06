import type { SharedStateChannel } from '@/lib/storage/shared-state';

/**
 * ช่องทางสถานะร่วมในหน่วยความจำสำหรับการทดสอบ — เลียนแบบไคลเอนต์ cache ที่ “ล้มเหลวแบบเงียบ”:
 * อ่านไม่สำเร็จคืน null และเขียนไม่สำเร็จไม่แจ้งข้อผิดพลาด
 */
export class MemoryChannel implements SharedStateChannel {
  readonly label = 'test channel';
  readonly values = new Map<string, string>();
  readonly setKeys: string[] = [];
  /** จำนวนการเขียนถัดไปที่จะถูกทิ้งเงียบ ๆ (Infinity = ทิ้งทุกครั้ง) */
  dropWrites = 0;
  /** true = การอ่านทุกครั้งคืน null เหมือนอ่านไม่สำเร็จ */
  failReads = false;
  /** ถูกเรียกก่อนอ่านทุกครั้ง — ใช้แทรกเหตุการณ์จาก instance อื่นระหว่างทาง */
  beforeGet: ((key: string) => Promise<void> | void) | null = null;
  /** ถูกเรียกก่อนเขียนทุกครั้ง — ใช้หน่วงการเขียนเพื่อดูสิ่งที่เกิดระหว่างทาง */
  beforeSet: ((key: string) => Promise<void> | void) | null = null;
  /** false = จำลองสภาพแวดล้อมที่ช่องทางเก็บค่าได้เฉพาะใน process เดียว */
  reachesOtherInstances = true;

  isShared(): boolean {
    return this.reachesOtherInstances;
  }

  async get(key: string): Promise<string | null> {
    await this.beforeGet?.(key);
    if (this.failReads) return null;
    return this.values.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    await this.beforeSet?.(key);
    this.setKeys.push(key);
    if (this.dropWrites > 0) {
      this.dropWrites -= 1;
      return;
    }
    this.values.set(key, value);
  }

  /** จำนวนครั้งที่ตัวชี้ของ blob ถูกเขียน (= จำนวนรุ่นที่เผยแพร่) */
  publishedVersions(name: string): number {
    return this.setKeys.filter((key) => key === `pointer:${name}`).length;
  }

  chunkKeys(name: string): string[] {
    return Array.from(this.values.keys()).filter((key) => key.startsWith(`chunk:${name}:`));
  }
}
