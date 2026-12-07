/**
 * SharedSnapshot — สำเนาข้อมูลสาธิตชุดเดียวที่ทุก instance ของเว็บสาธิตใช้ร่วมกัน
 *
 * ข้อมูลสาธิตทั้งหมด (ฐานข้อมูล + สารบัญไฟล์) ถูกเก็บเป็น snapshot เดียวในที่เก็บร่วม (SharedBlobStore)
 * แต่ละ instance ถือสำเนาในหน่วยความจำ ดึงรุ่นใหม่ก่อนอ่าน และเผยแพร่รุ่นใหม่หลังเขียน
 *
 * ที่เก็บร่วมเป็น cache: ไม่มีตัวล็อก ไม่มี compare-and-set และการอ่านตัวชี้ (คีย์เดียวที่ถูกเขียนทับ)
 * อาจได้รุ่นก่อนหน้าอยู่หลายวินาที (วัดบน Vercel ได้ถึงราว 3.5 วินาที) กติกาที่ใช้รับมือ:
 *
 *   1. ทุกรุ่นมีเลขลำดับ (stamp) ที่เพิ่มขึ้นเสมอ — instance รับเฉพาะรุ่นที่ใหม่กว่าที่ถืออยู่ ไม่ถอยกลับไปรุ่นเก่า
 *   2. หลังผู้ใช้เขียนข้อมูล ระบบจำ stamp ของการเขียนนั้นไว้กับผู้ใช้ (cookie) คำขอถัดไปของผู้ใช้คนเดิม
 *      ไม่ว่าจะไปถึง instance ใด จะอ่านและเขียนบนรุ่นที่ใหม่อย่างน้อยเท่า stamp นั้น
 *      instance ที่ยังไม่เห็นรุ่นนั้นผ่านตัวชี้ จะรับรุ่นนั้นตรง ๆ จาก “บันทึกของรุ่น” (คีย์ที่เขียนครั้งเดียว ตาม stamp)
 *      ถ้ายังไม่ได้อีก จึงรอตัวชี้ภายในเวลาที่กำหนด
 *   3. ก่อนย้ายตัวชี้ ตรวจว่ามีรุ่นที่ใหม่กว่ารุ่นตั้งต้นหรือไม่ ทั้งจากตัวชี้และจากบันทึก “รุ่นถัดจากรุ่นตั้งต้น”
 *      และหลังย้าย อ่านกลับมายืนยัน ถ้า instance อื่นเผยแพร่ตัดหน้า จะย้อนการเขียน รับรุ่นนั้น แล้วทำซ้ำบนข้อมูลล่าสุด
 *   4. ถ้าตัวชี้ในที่เก็บร่วมเก่ากว่ารุ่นที่ถืออยู่ต่อเนื่องนานเกินช่วงที่การอ่านอาจได้ค่าเก่า จะเขียนตัวชี้ซ้ำ
 *      เพื่อให้ทุก instance ลงเอยที่รุ่นเดียวกัน
 *   5. ข้อมูลตั้งต้น (รุ่นแรกของ instance ที่ไม่พบข้อมูลใด) ใช้ stamp ต่ำสุดเสมอ: ถ้า instance หนึ่งเติมข้อมูลตั้งต้นซ้ำ
 *      ทั้งที่มีข้อมูลอยู่แล้ว (เพราะอ่านตัวชี้ไม่เห็น) ข้อมูลตั้งต้นนั้นจะไม่ถูกมองว่าใหม่กว่าข้อมูลที่ผู้ใช้เขียนไว้
 *
 * ข้อจำกัดที่เหลือ (ยอมรับได้สำหรับเว็บสาธิตเท่านั้น — ระบบจริงใช้ LockService ของ Apps Script):
 * ถ้าสอง instance เขียนพร้อมกันภายในช่วงที่ยังมองไม่เห็นกัน การเขียนหนึ่งรายการอาจหายได้
 * ระบบจะตรวจพบภายหลังและบันทึกเหตุการณ์ `diverged` ไว้ให้วินิจฉัย
 */
import 'server-only';
import { randomUUID } from 'node:crypto';
import { AppError } from '@/lib/errors';
import {
  SharedStateError,
  isNewerPointer,
  type BlobPointer,
  type SharedBlobStore,
  type SharedStateEventSink,
} from './shared-state';

const SNAPSHOT_BLOB = 'snapshot';
const HEALTH_BLOB = 'health-check';
/** จำนวนรุ่นก่อนหน้าที่จำไว้ในตัวชี้ */
const LINEAGE_LENGTH = 32;
const SNAPSHOT_FORMAT = 2;
/** stamp ของข้อมูลตั้งต้น — ต่ำกว่า stamp ของการเขียนทุกครั้ง (ซึ่งเป็นเวลาเป็น ms) */
export const SEED_STAMP = 1;

/** บันทึกของรุ่นตาม stamp: ให้ instance ที่รู้ stamp ของการเขียนล่าสุดของผู้ใช้ไปรับรุ่นนั้นได้ตรง ๆ */
const stampNote = (stamp: number) => `at:${stamp}`;
/** บันทึก “รุ่นถัดจากรุ่นนี้”: ให้ผู้เขียนที่ยังอ่านตัวชี้ได้ค่าเก่ารู้ว่ารุ่นตั้งต้นของตนถูกต่อยอดไปแล้ว */
const successorNote = (version: string) => `after:${version}`;

/** ส่วนหนึ่งของ snapshot (เช่น ฐานข้อมูล หรือสารบัญไฟล์) ที่ adapter เป็นเจ้าของ */
export interface SnapshotPart {
  /** ข้อมูลปัจจุบันของส่วนนี้ (ต้องแปลงเป็น JSON ได้ และให้ผลเหมือนเดิมเมื่อข้อมูลไม่เปลี่ยน) */
  export(): unknown;
  /** แทนที่ข้อมูลของส่วนนี้ — undefined หมายถึง snapshot ไม่มีข้อมูลของส่วนนี้ ให้เริ่มจากว่าง */
  import(data: unknown): void;
}

export interface SnapshotTimings {
  /** ระยะห่างสูงสุดระหว่างการตรวจหารุ่นใหม่ (การเขียนของผู้ใช้อื่น) */
  checkIntervalMs: number;
  /** ระยะตรวจเมื่อยังไม่เห็นการเขียนล่าสุดของผู้ใช้และเลิกรอไปแล้ว */
  behindCheckIntervalMs: number;
  /** ระยะรอแต่ละรอบเมื่อการอ่านต้องเห็นการเขียนล่าสุดของผู้ใช้ */
  readWaitMs: readonly number[];
  /** ระยะรอแต่ละรอบเมื่อการเขียนต้องต่อยอดจากการเขียนล่าสุดของผู้ใช้ */
  writeWaitMs: readonly number[];
  /** หลังเลิกรอ ยังปฏิเสธการเขียนต่ออีกนานเท่านี้ ก่อนยอมเขียนบนข้อมูลที่มี */
  writeBlockMs: number;
  /** ตัวชี้ในที่เก็บร่วมเก่ากว่าที่ถืออยู่นานเท่านี้ จึงเขียนตัวชี้ซ้ำ (ต้องนานกว่าช่วงที่การอ่านอาจได้ค่าเก่า) */
  repairAfterMs: number;
  /** ตัวชี้ที่อ่านเนื้อหาไม่ได้นานเท่านี้ ถือว่าใช้ไม่ได้ (ชิ้นส่วนหายจาก cache) */
  deadAfterMs: number;
  /** instance ใหม่ตรวจซ้ำก่อนสรุปว่ายังไม่มีข้อมูล (ที่เก็บร่วมคืน null เมื่ออ่านไม่สำเร็จด้วย) */
  coldStartAttempts: number;
  coldStartDelayMs: number;
  /** ระยะรอก่อนอ่านเนื้อหาซ้ำ เมื่อเห็นตัวชี้แล้วแต่ชิ้นส่วนยังอ่านไม่ครบ */
  payloadRetryDelaysMs: readonly number[];
  /** ระยะรอก่อนอ่านตัวชี้ซ้ำ เมื่ออ่านได้ null ทั้งที่ควรมี */
  headRetryDelaysMs: readonly number[];
  /** stamp ที่อยู่ในอนาคตเกินเท่านี้ถือว่าไม่ได้มาจากการเขียนจริง */
  maxFutureMs: number;
  maxWriteAttempts: number;
}

/**
 * ค่าที่ตั้งตามที่วัดได้จริงบน Vercel Runtime Cache: การอ่านตัวชี้ได้ค่าเก่านานสุดราว 3.5 วินาที
 * ระยะรอของการอ่านรวมราว 5 วินาที และของการเขียนราว 8 วินาที (ปกติไม่ต้องรอ เพราะรับรุ่นจากบันทึกของรุ่นได้ตรง ๆ)
 */
export const DEFAULT_SNAPSHOT_TIMINGS: SnapshotTimings = {
  checkIntervalMs: 500,
  behindCheckIntervalMs: 100,
  readWaitMs: [0, 40, 80, 120, 200, 300, 400, 500, 600, 700, 700, 700, 700],
  writeWaitMs: [0, 40, 80, 120, 200, 300, 400, 500, 600, 700, 700, 700, 700, 750, 750, 750, 750],
  writeBlockMs: 8_000,
  repairAfterMs: 10_000,
  deadAfterMs: 8_000,
  coldStartAttempts: 3,
  coldStartDelayMs: 120,
  payloadRetryDelaysMs: [60, 120, 240, 480],
  headRetryDelaysMs: [30, 60],
  maxFutureMs: 5_000,
  maxWriteAttempts: 3,
};

export interface SnapshotOptions {
  timings?: Partial<SnapshotTimings>;
  onEvent?: SharedStateEventSink;
}

/** ข้อความที่แสดงต่อผู้ใช้เมื่อเขียนไม่สำเร็จ (แต่ละ adapter ใช้ถ้อยคำของงานตัวเอง) */
export interface SnapshotMessages {
  /** มี instance อื่นกำลังเขียน หรือยังไม่เห็นการเขียนล่าสุดของผู้ใช้ — ยังไม่ได้บันทึกอะไร ให้ลองใหม่ */
  busy: string;
  /** เขียนลงที่เก็บร่วมไม่สำเร็จ — ยังไม่ได้บันทึกอะไร */
  failed: string;
  /** ส่งคำสั่งเขียนไปแล้วแต่ยืนยันผลไม่ได้ — รายการอาจถูกบันทึกแล้ว ให้ผู้ใช้ตรวจสอบก่อนทำซ้ำ */
  unconfirmed: string;
}

export interface SnapshotWriteOptions {
  /** stamp ของการเขียนล่าสุดของผู้ใช้ — การเขียนนี้ต้องต่อยอดจากรุ่นที่ใหม่อย่างน้อยเท่านี้ */
  minStamp?: number;
  messages: SnapshotMessages;
}

export interface SnapshotHealth {
  ok: boolean;
  reason: 'not-shared' | 'write-failed' | null;
  details: Record<string, string | number | boolean>;
}

type PullResult = 'none' | 'same' | 'stale' | 'adopted' | 'unreadable';

interface SnapshotPayload {
  format: number;
  parts: Record<string, unknown>;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const encoder = new TextEncoder();

export class SharedSnapshot {
  /** รหัสสั้นของ instance นี้ — ใช้แยก instance ในบันทึกวินิจฉัย */
  readonly id = randomUUID().slice(0, 8);
  readonly timings: SnapshotTimings;
  readonly stats = {
    pulls: 0,
    adoptions: 0,
    publishes: 0,
    emptyReads: 0,
    staleReads: 0,
    unreadable: 0,
    waits: 0,
    slowestWaitMs: 0,
    gaveUp: 0,
    /** จำนวนครั้งที่รับรุ่นตรง ๆ จากบันทึกของรุ่น (ตัวชี้ยังอ่านได้ค่าเก่า) */
    jumps: 0,
    /** จำนวนบันทึกของรุ่นที่เขียนแล้วอ่านกลับไม่เห็น */
    notesUnconfirmed: 0,
    overtaken: 0,
    diverged: 0,
    repaired: 0,
    deadPointers: 0,
    writesOnStaleBase: 0,
  };

  private readonly parts = new Map<string, SnapshotPart>();
  /** ข้อมูลของส่วนที่ instance นี้ยังไม่ได้ใช้ — เก็บไว้เพื่อเผยแพร่ต่อโดยไม่ทำหาย */
  private carried: Record<string, unknown> = {};
  /** รุ่นที่ข้อมูลในหน่วยความจำตรงกันอยู่ (null = ยังไม่เคยรับหรือเผยแพร่) */
  private head: BlobPointer | null = null;
  /** stamp สูงสุดที่เคยเห็น — stamp ที่ออกใหม่ต้องมากกว่านี้เสมอ */
  private clock = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private bulkDepth = 0;
  /** มีการเขียนในหน่วยความจำที่ยังไม่ได้เผยแพร่ (ระหว่างงาน bulk) */
  private unpublished = false;
  private lastCheckedAt = 0;
  private coldStartChecked = false;
  /** เวลาที่เริ่มอ่านตัวชี้ได้เก่ากว่ารุ่นที่ถืออยู่ (0 = ไม่ได้อยู่ในสภาพนั้น) */
  private behindSince = 0;
  /** stamp ที่เลิกรอไปแล้ว (ยังมองไม่เห็นภายในเวลาที่กำหนด) */
  private abandoned: { stamp: number; at: number } | null = null;
  private unreadable: { version: string; since: number } | null = null;
  private dead: BlobPointer | null = null;
  private readonly reaching = new Map<string, Promise<boolean>>();
  private readonly onEvent: SharedStateEventSink | undefined;

  constructor(
    readonly blobs: SharedBlobStore,
    options: SnapshotOptions = {},
  ) {
    this.timings = { ...DEFAULT_SNAPSHOT_TIMINGS, ...options.timings };
    this.onEvent = options.onEvent;
  }

  /** stamp ของรุ่นที่ instance นี้ถืออยู่ — ค่าที่ต้องจำไว้กับผู้ใช้หลังเขียนสำเร็จ (ข้อมูลตั้งต้น = SEED_STAMP) */
  get stamp(): number | undefined {
    return this.head?.stamp;
  }

  /** ลงทะเบียนส่วนของ snapshot ที่ adapter เป็นเจ้าของ */
  attach(name: string, part: SnapshotPart): void {
    this.parts.set(name, part);
    if (name in this.carried) {
      part.import(this.carried[name]);
      delete this.carried[name];
    }
  }

  /**
   * ก่อนอ่าน: รอคำสั่งเขียนที่ค้างอยู่ของ instance นี้ แล้วรับรุ่นใหม่เมื่อถึงเวลาตรวจ
   * ถ้าระบุ `minStamp` (การเขียนล่าสุดของผู้ใช้) จะรอจนเห็นรุ่นนั้น ภายในเวลาที่กำหนด
   */
  async refresh(minStamp?: number): Promise<void> {
    if (this.bulkDepth > 0) return;
    const required = this.requiredStamp(minStamp);
    const behind = required !== undefined && this.currentStamp() < required;
    if (behind && !this.isAbandoned(required)) {
      await this.reach(required, this.timings.readWaitMs, 'read');
      return;
    }
    const interval = behind ? this.timings.behindCheckIntervalMs : this.timings.checkIntervalMs;
    await this.exclusive(async () => {
      if (!this.isColdStart() && Date.now() - this.lastCheckedAt < interval) return;
      if (required !== undefined && behind) await this.catchUp(required);
      else await this.sync();
    });
  }

  /**
   * งานที่แก้ข้อมูล: รับรุ่นล่าสุดก่อน แล้วเผยแพร่รุ่นใหม่หลังแก้
   * - `change` โยนข้อผิดพลาด → ย้อนข้อมูลกลับ ไม่เผยแพร่
   * - เผยแพร่ไม่สำเร็จ → ย้อนข้อมูลกลับ แล้วโยน AppError('INTEGRATION') — ข้อความ `failed` เมื่อไม่มี instance ใด
   *   เห็นการเขียนนี้ หรือ `unconfirmed` เมื่อย้ายตัวชี้ไปแล้วแต่ยืนยันไม่ได้ (รุ่นนั้นอาจปรากฏภายหลัง)
   * - instance อื่นเผยแพร่ตัดหน้า → ย้อนกลับ รับรุ่นนั้น แล้วเรียก `change` ซ้ำบนข้อมูลล่าสุด
   */
  async write<T>(change: () => T | Promise<T>, options: SnapshotWriteOptions): Promise<T> {
    if (this.bulkDepth > 0) {
      return this.exclusive(async () => {
        this.unpublished = true;
        return change();
      });
    }
    await this.ensureBase(options);
    return this.exclusive(async () => {
      for (let attempt = 1; ; attempt += 1) {
        await this.sync();
        // สำเนาก่อนแก้: ถ้าเผยแพร่ไม่สำเร็จต้องย้อนกลับ เพื่อไม่ให้ instance นี้ถือข้อมูลที่ที่อื่นไม่เห็น
        const before = this.serialize();
        let value: T;
        try {
          value = await change();
        } catch (error) {
          this.importAll(before);
          throw error;
        }
        const after = this.serialize();
        if (after === before) return value;

        let winner: BlobPointer | null;
        try {
          winner = await this.publish(after, attempt);
        } catch (error) {
          this.importAll(before);
          const ambiguous = error instanceof SharedStateError && error.ambiguous;
          if (ambiguous) this.emit('unconfirmed-write', { attempt, own: this.currentStamp() });
          throw new AppError('INTEGRATION', ambiguous ? options.messages.unconfirmed : options.messages.failed, {
            cause: error,
          });
        }
        if (winner === null) return value;

        this.importAll(before);
        this.stats.overtaken += 1;
        this.emit('overtaken', { attempt, own: this.currentStamp(), winner: winner.stamp });
        if (attempt >= this.timings.maxWriteAttempts) {
          // ความหมายเดียวกับ LOCK_TIMEOUT ของ Write Gateway จริง: ยังไม่ได้บันทึกอะไร ให้ผู้ใช้ลองใหม่
          // (ไม่ใช้ CONFLICT ซึ่งผู้เรียกตีความว่า “มีผู้อื่นบันทึกแถวเดียวกันไปแล้ว”)
          throw new AppError('INTEGRATION', options.messages.busy);
        }
        await this.load(winner);
      }
    });
  }

  /**
   * งานเขียนต่อเนื่องจำนวนมาก (เช่น เติมข้อมูลตั้งต้น): เขียนในหน่วยความจำจนจบ แล้วเผยแพร่ครั้งเดียว
   * ถ้า instance อื่นเผยแพร่ข้อมูลไปก่อน จะใช้ชุดนั้นแทนเพื่อให้ทุก instance เห็นข้อมูลชุดเดียวกัน
   * ถ้างานล้มเหลวหรือเผยแพร่ไม่สำเร็จ ข้อมูลที่เขียนค้างในหน่วยความจำจะถูกทิ้ง (ผู้เรียกทำงานนั้นซ้ำได้)
   */
  async bulk<T>(work: () => Promise<T>, messages: SnapshotMessages): Promise<T> {
    this.bulkDepth += 1;
    let succeeded = false;
    try {
      const value = await work();
      succeeded = true;
      return value;
    } finally {
      this.bulkDepth -= 1;
      if (this.bulkDepth === 0 && this.unpublished) {
        await this.exclusive(async () => {
          if (!succeeded) return this.discard();
          try {
            await this.publishBulk();
          } catch (error) {
            // เผยแพร่ไม่สำเร็จ: ทิ้งข้อมูลที่เตรียมไว้ เพื่อไม่ให้ instance นี้ให้บริการด้วยข้อมูลที่ instance อื่นไม่เห็น
            this.discard();
            throw new AppError('INTEGRATION', messages.failed, { cause: error });
          }
        });
      }
    }
  }

  /** ตรวจการเขียน–อ่านจริงกับที่เก็บร่วม */
  async health(): Promise<SnapshotHealth> {
    if (!this.blobs.channel.isShared()) return { ok: false, reason: 'not-shared', details: this.details() };
    try {
      // put อ่านกลับมายืนยันทุกชิ้น จึงเป็นการตรวจเขียน–อ่านจริง
      await this.blobs.put(HEALTH_BLOB, encoder.encode(String(Date.now())));
      return { ok: true, reason: null, details: this.details() };
    } catch {
      return { ok: false, reason: 'write-failed', details: this.details() };
    }
  }

  /** ตัวเลขสำหรับวินิจฉัย (ไม่มีข้อมูลของผู้ใช้) */
  details(): Record<string, string | number | boolean> {
    return {
      shared: this.blobs.channel.label,
      published: this.head !== null,
      instance: this.id,
      stamp: this.currentStamp(),
      ...this.stats,
      confirmDelayed: this.blobs.stats.delayed,
      confirmFailed: this.blobs.stats.failed,
      confirmUnverified: this.blobs.stats.unverified,
      slowestConfirmMs: this.blobs.stats.slowestConfirmMs,
    };
  }

  // ---------------------------------------------------------------------------------------------
  // ภายใน
  // ---------------------------------------------------------------------------------------------

  private emit(event: string, data: Record<string, string | number | boolean | null>): void {
    this.onEvent?.(event, { instance: this.id, ...data });
  }

  /**
   * งานที่แตะข้อมูลของ instance นี้ทำทีละงาน (มี await คั่นระหว่างดึง–แก้–เผยแพร่)
   * การอ่านเข้าคิวเดียวกัน: ผู้อ่านจึงไม่เห็นข้อมูลที่ยังเผยแพร่ไม่เสร็จ และการรับรุ่นใหม่ไม่แทรกกลางงานแก้
   */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private currentStamp(): number {
    return this.head?.stamp ?? 0;
  }

  private isColdStart(): boolean {
    return this.head === null && !this.coldStartChecked && !this.unpublished;
  }

  private isAbandoned(stamp: number): boolean {
    return this.abandoned !== null && stamp <= this.abandoned.stamp;
  }

  /** stamp ที่ต้องรอจริง — ค่าที่ไม่ใช่ stamp ที่เป็นไปได้ (เช่น cookie ที่ถูกแก้) ไม่ทำให้ต้องรอ */
  private requiredStamp(minStamp: number | undefined): number | undefined {
    if (minStamp === undefined || !Number.isSafeInteger(minStamp) || minStamp <= 0) return undefined;
    if (minStamp > Math.max(Date.now() + this.timings.maxFutureMs, this.clock)) return undefined;
    return minStamp;
  }

  private observe(pointer: BlobPointer): void {
    if (pointer.stamp > this.clock) this.clock = pointer.stamp;
  }

  private nextStamp(): number {
    this.clock = Math.max(Date.now(), this.clock + 1);
    return this.clock;
  }

  private setHead(pointer: BlobPointer): void {
    this.head = pointer;
    this.observe(pointer);
    this.unpublished = false;
    this.behindSince = 0;
    this.unreadable = null;
    if (this.abandoned && pointer.stamp >= this.abandoned.stamp) this.abandoned = null;
  }

  private serialize(): string {
    const parts: Record<string, unknown> = { ...this.carried };
    for (const [name, part] of this.parts) parts[name] = part.export();
    const ordered: Record<string, unknown> = {};
    for (const name of Object.keys(parts).sort()) ordered[name] = parts[name];
    const payload: SnapshotPayload = { format: SNAPSHOT_FORMAT, parts: ordered };
    return JSON.stringify(payload);
  }

  private importAll(serialized: string): void {
    const payload = JSON.parse(serialized) as Partial<SnapshotPayload>;
    const incoming = payload.parts ?? {};
    this.carried = {};
    for (const [name, data] of Object.entries(incoming)) {
      if (!this.parts.has(name)) this.carried[name] = data;
    }
    for (const [name, part] of this.parts) part.import(incoming[name]);
  }

  /** ทิ้งข้อมูลในหน่วยความจำทั้งหมด (งาน bulk ที่ล้มเหลว) — คำขอถัดไปจะเริ่มจากที่เก็บร่วมใหม่ */
  private discard(): void {
    this.carried = {};
    for (const part of this.parts.values()) part.import(undefined);
    this.head = null;
    this.unpublished = false;
    this.coldStartChecked = false;
    this.lastCheckedAt = 0;
  }

  /** ตรวจที่เก็บร่วมหนึ่งรอบ — instance ใหม่ตรวจซ้ำก่อนสรุปว่ายังไม่มีข้อมูล เรียกภายใน exclusive เท่านั้น */
  private async sync(): Promise<PullResult> {
    if (!this.isColdStart()) return this.pullOnce();
    let result: PullResult = 'none';
    let attempts = 0;
    for (; attempts < this.timings.coldStartAttempts && result !== 'adopted'; attempts += 1) {
      if (attempts > 0) await delay(this.timings.coldStartDelayMs);
      result = await this.pullOnce();
    }
    this.coldStartChecked = true;
    this.emit('cold-start', { result, attempts });
    return result;
  }

  /** อ่านตัวชี้หนึ่งครั้ง แล้วรับรุ่นนั้นถ้าใหม่กว่าที่ถืออยู่ — เรียกภายใน exclusive เท่านั้น */
  private async pullOnce(): Promise<PullResult> {
    const startedAt = Date.now();
    this.stats.pulls += 1;
    const seen = await this.blobs.head(SNAPSHOT_BLOB);
    this.lastCheckedAt = startedAt;
    const head = this.head;
    if (seen === null) {
      // ไม่มีตัวชี้ หรืออ่านไม่สำเร็จ: ใช้ข้อมูลในหน่วยความจำต่อ การเขียนครั้งถัดไปจะเผยแพร่รุ่นใหม่
      if (head) this.stats.emptyReads += 1;
      return 'none';
    }
    this.observe(seen);
    if (head && seen.version === head.version) {
      this.behindSince = 0;
      return 'same';
    }
    if (head && !isNewerPointer(seen, head)) {
      // ตัวชี้ที่อ่านได้เก่ากว่ารุ่นที่ถืออยู่: ไม่ถอยกลับ
      this.stats.staleReads += 1;
      // ส่วนใหญ่คือการอ่านที่ยังได้ค่าเก่า ซึ่งหายเองภายในไม่กี่วินาที — เขียนตัวชี้ซ้ำเฉพาะเมื่อเป็นอย่างนี้ต่อเนื่องนานกว่านั้น
      // (เช่น instance อื่นเผยแพร่พร้อมกันและมาถึงทีหลัง) เพราะการเขียนซ้ำเร็วเกินไปอาจทับรุ่นใหม่กว่าที่เรายังอ่านไม่เห็น
      if (this.behindSince === 0) {
        this.behindSince = startedAt;
        this.emit('stale-pointer', {
          own: head.stamp,
          seen: seen.stamp,
          ancestor: head.lineage.includes(seen.version),
        });
      } else if (startedAt - this.behindSince >= this.timings.repairAfterMs) {
        await this.repair(head, seen);
      }
      return 'stale';
    }
    if (this.dead?.version === seen.version) return 'unreadable';
    const payload = await this.blobs.read(SNAPSHOT_BLOB, seen);
    if (payload === null) {
      this.noteUnreadable(seen, startedAt);
      return 'unreadable';
    }
    this.adopt(seen, payload);
    return 'adopted';
  }

  private noteUnreadable(pointer: BlobPointer, at: number): void {
    this.stats.unreadable += 1;
    if (this.unreadable?.version !== pointer.version) {
      this.unreadable = { version: pointer.version, since: at };
      this.emit('unreadable', { stamp: pointer.stamp, chunks: pointer.chunks });
      return;
    }
    if (at - this.unreadable.since >= this.timings.deadAfterMs) {
      // ชิ้นส่วนของรุ่นนี้หายจาก cache แล้ว: ไม่รอต่อ และยอมให้การเขียนครั้งถัดไปเผยแพร่ทับ
      this.dead = pointer;
      this.stats.deadPointers += 1;
      this.emit('dead-pointer', { stamp: pointer.stamp });
    }
  }

  private adopt(pointer: BlobPointer, payload: Uint8Array): void {
    const previous = this.head;
    this.importAll(Buffer.from(payload).toString('utf8'));
    if (previous && !pointer.lineage.includes(previous.version)) {
      // รุ่นที่รับมาไม่ได้ต่อยอดจากรุ่นที่ถืออยู่: ถ้ามีบรรพบุรุษร่วมกัน แปลว่าการเขียนของรุ่นที่ถืออยู่ไม่ได้อยู่ในรุ่นใหม่
      const related = previous.lineage.some((version) => pointer.lineage.includes(version));
      if (related) {
        this.stats.diverged += 1;
        this.emit('diverged', { own: previous.stamp, adopted: pointer.stamp });
      }
    }
    this.setHead(pointer);
    this.stats.adoptions += 1;
    this.emit('adopted', {
      stamp: pointer.stamp,
      from: previous?.stamp ?? null,
      ageMs: Date.now() - pointer.stamp,
      bytes: pointer.bytes,
    });
  }

  /** รับรุ่นที่ระบุ (รอชิ้นส่วนที่ยังอ่านไม่ครบชั่วครู่) — false เมื่ออ่านเนื้อหาไม่ได้ */
  private async load(pointer: BlobPointer): Promise<boolean> {
    for (const wait of [0, ...this.timings.payloadRetryDelaysMs]) {
      if (wait > 0) await delay(wait);
      const payload = await this.blobs.read(SNAPSHOT_BLOB, pointer);
      if (payload !== null) {
        this.adopt(pointer, payload);
        return true;
      }
    }
    this.noteUnreadable(pointer, Date.now());
    return false;
  }

  /** เขียนตัวชี้ของรุ่นที่ถืออยู่ซ้ำ เมื่อที่เก็บร่วมชี้ไปยังรุ่นที่เก่ากว่า */
  private async repair(head: BlobPointer, seen: BlobPointer): Promise<void> {
    // อ่านซ้ำก่อนเขียน: ถ้าตอนนี้เห็นรุ่นของเราหรือรุ่นที่ใหม่กว่าแล้ว ไม่ต้องเขียนทับ (รุ่นใหม่กว่าจะถูกรับในรอบถัดไป)
    const again = await this.blobs.head(SNAPSHOT_BLOB);
    if (again !== null && (again.version === head.version || isNewerPointer(again, head))) {
      this.observe(again);
      this.behindSince = 0;
      this.lastCheckedAt = 0;
      return;
    }
    try {
      await this.blobs.point(SNAPSHOT_BLOB, head);
      this.stats.repaired += 1;
      this.behindSince = 0;
      this.emit('repaired', { own: head.stamp, seen: seen.stamp });
    } catch {
      // ที่เก็บร่วมยังไม่รับการเขียน: เริ่มนับใหม่ แล้วลองอีกครั้งภายหลัง
      this.behindSince = Date.now();
    }
  }

  /** รอจน instance นี้ถือรุ่นที่ใหม่อย่างน้อยเท่า `required` — false เมื่อยังไม่เห็นภายในเวลาที่กำหนด */
  private reach(required: number, delays: readonly number[], purpose: 'read' | 'write'): Promise<boolean> {
    // การอ่านหลายตารางของคำขอเดียวกันรอรุ่นเดียวกัน: ใช้รอบรอเดียวกัน ไม่ตรวจที่เก็บร่วมซ้ำซ้อน
    const key = `${purpose}:${required}`;
    let pending = this.reaching.get(key);
    if (!pending) {
      pending = this.poll(required, delays, purpose).finally(() => this.reaching.delete(key));
      this.reaching.set(key, pending);
    }
    return pending;
  }

  private async poll(required: number, delays: readonly number[], purpose: 'read' | 'write'): Promise<boolean> {
    const startedAt = Date.now();
    const own = this.currentStamp();
    let rounds = 0;
    for (const wait of delays) {
      if (wait > 0) await delay(wait);
      rounds += 1;
      // แต่ละรอบเข้าคิวแยกกัน: คำขออื่นของ instance นี้ไม่ต้องรอตามไปด้วย
      await this.exclusive(() => this.catchUp(required));
      if (this.currentStamp() >= required) {
        if (rounds > 1) {
          const waitedMs = Date.now() - startedAt;
          this.stats.waits += 1;
          this.stats.slowestWaitMs = Math.max(this.stats.slowestWaitMs, waitedMs);
          this.emit('waited', { purpose, rounds, waitedMs, behindMs: required - own });
        }
        return true;
      }
    }
    this.stats.gaveUp += 1;
    this.abandoned = { stamp: required, at: Date.now() };
    this.emit('gave-up', { purpose, rounds, waitedMs: Date.now() - startedAt, required, own: this.currentStamp() });
    return false;
  }

  /**
   * ตามให้ทันรุ่นที่ต้องการ: อ่านตัวชี้ก่อน (ได้รุ่นล่าสุดถ้าอ่านได้ค่าใหม่) ถ้ายังไม่ถึง จึงรับรุ่นนั้นตรง ๆ
   * จากบันทึกของรุ่น — เรียกภายใน exclusive เท่านั้น
   */
  private async catchUp(required: number): Promise<void> {
    await this.pullOnce();
    if (this.currentStamp() >= required) return;
    if (await this.jump(required)) return;
    // instance ใหม่ที่ยังไม่มีข้อมูล: ตรวจซ้ำตามกติกาของ instance ใหม่ ก่อนสรุปว่ายังไม่มีข้อมูล
    if (this.isColdStart()) await this.sync();
  }

  /** รับรุ่นที่มี stamp ตามที่ระบุจากบันทึกของรุ่น — false เมื่อไม่มีบันทึก หรืออ่านเนื้อหาไม่ได้ */
  private async jump(required: number): Promise<boolean> {
    const pointer = await this.blobs.noted(SNAPSHOT_BLOB, stampNote(required));
    if (pointer === null || pointer.stamp !== required) return false;
    this.observe(pointer);
    if (pointer.version === this.dead?.version) return false;
    if (this.head && !isNewerPointer(pointer, this.head)) return false;
    const payload = await this.blobs.read(SNAPSHOT_BLOB, pointer);
    if (payload === null) {
      this.noteUnreadable(pointer, Date.now());
      return false;
    }
    this.stats.jumps += 1;
    this.emit('jumped', { stamp: pointer.stamp, from: this.head?.stamp ?? null });
    this.adopt(pointer, payload);
    return true;
  }

  /** ก่อนเขียน: ต้องถือรุ่นที่มีการเขียนล่าสุดของผู้ใช้แล้ว มิฉะนั้นการเขียนนี้จะทับการเขียนก่อนหน้า */
  private async ensureBase(options: SnapshotWriteOptions): Promise<void> {
    const required = this.requiredStamp(options.minStamp);
    if (required === undefined || this.currentStamp() >= required) return;
    const abandoned = this.abandoned;
    if (abandoned !== null && required <= abandoned.stamp) {
      await this.exclusive(() => this.catchUp(required));
      if (this.currentStamp() >= required) return;
      if (Date.now() - abandoned.at < this.timings.writeBlockMs) {
        throw new AppError('INTEGRATION', options.messages.busy);
      }
      // รอนานพอแล้ว: รุ่นนั้นคงไม่ปรากฏ (เช่น ถูกเขียนทับจากการเขียนพร้อมกัน) จึงยอมเขียนบนข้อมูลที่มี
      this.stats.writesOnStaleBase += 1;
      this.emit('write-on-stale-base', { required, own: this.currentStamp() });
      return;
    }
    if (await this.reach(required, this.timings.writeWaitMs, 'write')) return;
    throw new AppError('INTEGRATION', options.messages.busy);
  }

  private async headWithRetry(): Promise<BlobPointer | null> {
    let seen = await this.blobs.head(SNAPSHOT_BLOB);
    // อ่านได้ null ทั้งที่ควรมีตัวชี้: อาจอ่านไม่สำเร็จชั่วคราว — ลองซ้ำก่อนสรุปว่าไม่มีรุ่นที่ใหม่กว่า
    for (const wait of this.timings.headRetryDelaysMs) {
      if (seen !== null) break;
      await delay(wait);
      seen = await this.blobs.head(SNAPSHOT_BLOB);
    }
    return seen;
  }

  /**
   * เผยแพร่ข้อมูลปัจจุบันเป็นรุ่นใหม่ — คืน null เมื่อสำเร็จ
   * คืนตัวชี้ของ instance อื่นเมื่อถูกเผยแพร่ตัดหน้า (ผู้เรียกต้องย้อนการเขียน แล้วทำซ้ำบนรุ่นนั้น)
   * โยนข้อผิดพลาดเมื่อเขียนลงที่เก็บร่วมไม่สำเร็จ
   */
  private async publish(serialized: string, attempt: number): Promise<BlobPointer | null> {
    const startedAt = Date.now();
    const base = this.head;
    const ref = await this.blobs.put(SNAPSHOT_BLOB, encoder.encode(serialized));
    const storedAt = Date.now();

    // ตรวจให้ใกล้กับการย้ายตัวชี้ที่สุด: มี instance อื่นเผยแพร่ตั้งแต่เรารับข้อมูลหรือไม่
    const newer = await this.findNewer(base);
    if (newer !== null) return newer;

    const pointer: BlobPointer = {
      ...ref,
      // รุ่นแรกของ instance ที่ไม่พบข้อมูลใด = ข้อมูลตั้งต้น: ใช้ stamp ต่ำสุด เพื่อไม่ให้ถูกมองว่าใหม่กว่า
      // ข้อมูลที่ผู้ใช้เขียนไว้ ในกรณีที่ instance นี้เพียงอ่านตัวชี้ไม่เห็น
      stamp: base === null ? SEED_STAMP : this.nextStamp(),
      lineage: base ? [base.version, ...base.lineage].slice(0, LINEAGE_LENGTH) : [],
    };
    // instance ที่อ่านตัวชี้แล้วไม่พบ (instance แรกหลัง deploy) มักยังอ่านไม่พบต่ออีกหลายวินาทีทั้งที่เขียนแล้ว
    // (instance อื่นอ่านเห็น) จึงยอมให้ตัวชี้ของ instance ที่ยังไม่เคยอ่านตัวชี้ได้ค่าใดเลย “ยังอ่านกลับไม่เห็น” ได้
    // โดยมีหลักฐานอื่นว่าที่เก็บรับการเขียนอยู่: ชิ้นส่วนของรุ่นนี้เพิ่งถูกเขียนและอ่านกลับได้ และ (ยกเว้นข้อมูลตั้งต้น)
    // บันทึกของรุ่นต้องอ่านกลับได้ด้วย
    const { seen: confirmed, verified } = await this.blobs.point(SNAPSHOT_BLOB, pointer, { missingOk: true });
    this.observe(confirmed);
    // ตัวชี้ที่อ่านกลับมาเป็นของ instance อื่น: ถ้ารุ่นนั้นต่อยอดจากของเรา แปลว่าของเราเผยแพร่สำเร็จไปแล้ว
    // ถ้าไม่ใช่ แปลว่าเผยแพร่พร้อมกันและอีกฝ่ายชนะ
    if (confirmed.version !== pointer.version && !confirmed.lineage.includes(pointer.version)) return confirmed;

    const notes = base === null ? null : await this.writeNotes(base, pointer);
    if (!verified && notes !== null && !notes.stamp) {
      // ไม่มีอะไรยืนยันว่า instance อื่นเข้าถึงรุ่นนี้ได้: ไม่รายงานว่าบันทึกสำเร็จ
      throw new SharedStateError('neither the pointer nor the note of the new version could be read back', {
        ambiguous: true,
      });
    }
    this.setHead(pointer);
    this.lastCheckedAt = Date.now();
    this.stats.publishes += 1;
    this.emit('published', {
      stamp: pointer.stamp,
      attempt,
      bytes: pointer.bytes,
      chunks: pointer.chunks,
      storeMs: storedAt - startedAt,
      totalMs: Date.now() - startedAt,
      verified,
      noted: notes === null || (notes.stamp && notes.successor),
    });
    return null;
  }

  /**
   * รุ่นที่ใหม่กว่ารุ่นตั้งต้นของการเขียนนี้ ถ้ามี — ดูทั้งตัวชี้ (ซึ่งอาจยังอ่านได้ค่าเก่า)
   * และบันทึก “รุ่นถัดจากรุ่นตั้งต้น” (คีย์ที่เขียนครั้งเดียว ซึ่ง instance นี้ยังไม่เคยอ่าน จึงอ่านเห็นทันที)
   */
  private async findNewer(base: BlobPointer | null): Promise<BlobPointer | null> {
    const [seen, successor] = await Promise.all([
      base === null ? this.blobs.head(SNAPSHOT_BLOB) : this.headWithRetry(),
      base === null ? null : this.blobs.noted(SNAPSHOT_BLOB, successorNote(base.version)),
    ]);
    let newest: BlobPointer | null = null;
    for (const candidate of [seen, successor]) {
      if (candidate === null) continue;
      this.observe(candidate);
      if (candidate.version === this.dead?.version || candidate.version === base?.version) continue;
      if (!isNewerPointer(candidate, base)) continue;
      if (candidate === successor && !candidate.lineage.includes((base as BlobPointer).version)) continue;
      if (newest === null || isNewerPointer(candidate, newest)) newest = candidate;
    }
    return newest;
  }

  /** เขียนบันทึกของรุ่นที่เพิ่งเผยแพร่ (ข้อมูลเสริม: เขียนไม่สำเร็จไม่ทำให้การเผยแพร่ล้มเหลว) */
  private async writeNotes(
    base: BlobPointer,
    pointer: BlobPointer,
  ): Promise<{ stamp: boolean; successor: boolean }> {
    const [byStamp, afterBase] = await Promise.all([
      this.blobs.note(SNAPSHOT_BLOB, stampNote(pointer.stamp), pointer),
      this.blobs.note(SNAPSHOT_BLOB, successorNote(base.version), pointer),
    ]);
    const noted = { stamp: true, successor: true };
    for (const [kind, seen] of [['stamp', byStamp], ['successor', afterBase]] as const) {
      if (seen?.version === pointer.version) continue;
      noted[kind] = false;
      if (seen === null) {
        this.stats.notesUnconfirmed += 1;
        this.emit('note-unconfirmed', { kind, stamp: pointer.stamp });
      } else {
        // อีก instance เขียนบันทึกเดียวกันด้วยรุ่นของตน = เผยแพร่พร้อมกันโดยไม่เห็นกัน (จะปรากฏเป็น diverged ภายหลัง)
        this.emit('note-conflict', { kind, own: pointer.stamp, other: seen.stamp });
      }
    }
    return noted;
  }

  private async publishBulk(): Promise<void> {
    const winner = await this.publish(this.serialize(), 1);
    if (winner === null) return;
    // instance อื่นเผยแพร่ข้อมูลไปก่อน: ข้อมูลที่เตรียมไว้ยังไม่มีใครเห็น จึงใช้ชุดที่เผยแพร่แล้วแทน
    if (!(await this.load(winner))) throw new Error('the snapshot published by another instance could not be read');
    this.emit('adopted-instead-of-publishing', { stamp: winner.stamp });
  }
}
