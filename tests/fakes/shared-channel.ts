import type { SnapshotMessages, SnapshotTimings } from '@/lib/storage/shared-snapshot';
import type { BlobPointer, BlobStoreOptions, SharedStateChannel } from '@/lib/storage/shared-state';

/**
 * ช่องทางสถานะร่วมในหน่วยความจำสำหรับการทดสอบ — เลียนแบบไคลเอนต์ cache ที่ “ล้มเหลวแบบเงียบ”:
 * อ่านไม่สำเร็จคืน null และเขียนไม่สำเร็จไม่แจ้งข้อผิดพลาด
 */
export class MemoryChannel implements SharedStateChannel {
  readonly label = 'test channel';
  /** ค่าที่ผู้อ่านเห็นอยู่ตอนนี้ */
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
  /** เวลาที่ค่าที่เขียนยังอ่านไม่เห็น (ผู้อ่านได้ค่าก่อนหน้า) — จำลอง cache ที่กระจายค่าช้า */
  lagMs = 0;
  private pending: { key: string; value: string; visibleAt: number }[] = [];

  isShared(): boolean {
    return this.reachesOtherInstances;
  }

  private settle(): void {
    const now = Date.now();
    const waiting: typeof this.pending = [];
    for (const write of this.pending) {
      if (write.visibleAt <= now) this.values.set(write.key, write.value);
      else waiting.push(write);
    }
    this.pending = waiting;
  }

  async get(key: string): Promise<string | null> {
    await this.beforeGet?.(key);
    if (this.failReads) return null;
    this.settle();
    return this.values.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    await this.beforeSet?.(key);
    this.setKeys.push(key);
    if (this.dropWrites > 0) {
      this.dropWrites -= 1;
      return;
    }
    this.settle();
    if (this.lagMs > 0) this.pending.push({ key, value, visibleAt: Date.now() + this.lagMs });
    else this.values.set(key, value);
  }

  /** จำนวนครั้งที่ตัวชี้ของ blob ถูกเขียน (= จำนวนรุ่นที่เผยแพร่ เมื่อไม่มีการเขียนซ้ำ) */
  publishedVersions(name: string): number {
    return this.setKeys.filter((key) => key === `pointer:${name}`).length;
  }

  chunkKeys(name: string): string[] {
    return Array.from(this.values.keys()).filter((key) => key.startsWith(`chunk:${name}:`));
  }

  /** ตัวชี้ที่ผู้อ่านเห็นอยู่ตอนนี้ */
  pointer(name: string): BlobPointer | null {
    const raw = this.values.get(`pointer:${name}`);
    return raw ? (JSON.parse(raw) as BlobPointer) : null;
  }

  /** บังคับให้ผู้อ่านเห็นตัวชี้นี้ (จำลองการอ่านได้ค่าก่อนหน้า หรือการเขียนของ instance อื่นที่มาถึงทีหลัง) */
  forcePointer(name: string, pointer: BlobPointer | null): void {
    if (pointer) this.values.set(`pointer:${name}`, JSON.stringify(pointer));
    else this.values.delete(`pointer:${name}`);
  }
}

/** ระยะรอแบบสั้นสำหรับการทดสอบ (โครงสร้างเดียวกับค่าจริง) */
export const FAST_BLOB_OPTIONS: BlobStoreOptions = {
  confirmDelaysMs: [0, 5, 10, 20, 40],
  rewriteRounds: [2, 4],
};

export const FAST_SNAPSHOT_TIMINGS: Partial<SnapshotTimings> = {
  behindCheckIntervalMs: 10,
  readWaitMs: [0, 5, 10, 20, 40],
  writeWaitMs: [0, 5, 10, 20, 40, 40],
  writeBlockMs: 250,
  repairAfterMs: 60,
  deadAfterMs: 120,
  coldStartDelayMs: 10,
  payloadRetryDelaysMs: [5, 10, 20],
  headRetryDelaysMs: [5, 10],
};

export const TEST_MESSAGES: SnapshotMessages = { busy: 'busy', failed: 'failed' };

export const SNAPSHOT_POINTER_KEY = 'pointer:snapshot';
