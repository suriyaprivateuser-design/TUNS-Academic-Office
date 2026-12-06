/**
 * LocalStorageAdapter — ที่เก็บข้อมูลสำหรับ Development การทดสอบอัตโนมัติ และเว็บสาธิต
 *
 * - โครงสร้างข้อมูลและตรรกะการเขียนเหมือน Google Sheets ทุกประการ (ใช้ gateway-core ชุดเดียวกัน)
 * - ใช้กับ Demo Data เท่านั้น ห้ามใช้เก็บข้อมูลจริงของโรงเรียน
 *
 * ที่เก็บมี 3 แบบ:
 *   1. หน่วยความจำอย่างเดียว (LOCAL_DATA_DIR ว่าง) — การทดสอบอัตโนมัติ
 *   2. ไฟล์ JSON ใน LOCAL_DATA_DIR — Development บนเครื่องเดียว process เดียว
 *   3. สถานะร่วม (SharedBlobStore) — เว็บสาธิตบนโฮสต์ serverless ที่หน้าเว็บกับ route ต่าง ๆ
 *      ทำงานคนละ instance: ทุก instance ดึงรุ่นล่าสุดก่อนอ่าน และเผยแพร่รุ่นใหม่หลังเขียน
 *
 * ข้อจำกัดที่ต้องรู้:
 *   - แบบ 1–2 serialize คำสั่งเขียนด้วยการที่ `executeCommit` เป็น synchronous ใน process เดียว
 *   - แบบ 3 ไม่มีตัวล็อกกลาง: ตรวจรุ่นก่อนเผยแพร่และทำซ้ำเมื่อชนกัน ซึ่งพอสำหรับเว็บสาธิตเท่านั้น
 *   - ทั้งหมดไม่ใช่กลไกสำหรับ Production (Production ใช้ LockService ของ Apps Script — ดู apps-script/)
 */
import 'server-only';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AppError } from '@/lib/errors';
import { ALL_DATABASES, ALL_TABLES } from '@/schemas/database';
import { gatewayFailureToError } from './errors';
import {
  MemoryTableStore,
  executeCommit,
  type CommitSuccess,
  type GatewayEnv,
  type MemoryData,
  type WriteOperation,
} from './gateway-core';
import { headerOf } from './serialization';
import type { SharedBlobStore } from './shared-state';
import type {
  EnsureSchemaResult,
  ReadOptions,
  StorageAdapter,
  StorageHealth,
  TableSnapshot,
} from './types';

const DB_FILE = 'local-db.json';
const DB_BLOB = 'database';
const HEALTH_BLOB = 'health-check';

/** ระยะห่างสูงสุดระหว่างการตรวจรุ่นของสถานะร่วม */
const CHECK_INTERVAL_MS = 500;
/** หลังผู้ใช้เขียนข้อมูล ให้ตรวจถี่ขึ้นแต่ไม่ถี่กว่านี้ */
const FORCED_CHECK_GAP_MS = 50;
/** เผื่อนาฬิกาของแต่ละ instance ไม่ตรงกัน */
const CLOCK_SKEW_MS = 2_000;
const MAX_COMMIT_ATTEMPTS = 3;
/** instance ใหม่ตรวจซ้ำก่อนสรุปว่ายังไม่มีข้อมูล (ที่เก็บร่วมคืน null เมื่ออ่านไม่สำเร็จด้วย) */
const COLD_START_ATTEMPTS = 3;
const COLD_START_DELAY_MS = 120;

const env: GatewayEnv = {
  sha256Hex: (text) => createHash('sha256').update(text, 'utf8').digest('hex'),
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class LocalStorageAdapter implements StorageAdapter {
  readonly kind = 'local' as const;
  readonly store: MemoryTableStore;
  private readonly snapshots = new Map<string, TableSnapshot>();
  private readonly filePath: string | null;
  private readonly shared: SharedBlobStore | null;
  /** รุ่นของสถานะร่วมที่ข้อมูลในหน่วยความจำตรงกันอยู่ (null = ยังไม่เคยโหลดหรือเผยแพร่) */
  private sharedVersion: string | null = null;
  /** มีการเขียนในหน่วยความจำที่ยังไม่ได้เผยแพร่ */
  private unpublished = false;
  private lastCheckedAt = 0;
  /** instance ใหม่ตรวจที่เก็บร่วมซ้ำหลายครั้งเพียงรอบแรกรอบเดียว */
  private coldStartChecked = false;
  private queue: Promise<unknown> = Promise.resolve();
  private bulkDepth = 0;

  constructor(dataDir: string | null, shared: SharedBlobStore | null = null) {
    this.shared = shared;
    // สถานะร่วมไม่ใช้ไฟล์ในเครื่อง: ดิสก์ของแต่ละ instance ไม่ได้ใช้ร่วมกัน
    this.filePath = dataDir && !shared ? path.resolve(dataDir, DB_FILE) : null;
    let initial: MemoryData | undefined;
    if (this.filePath && existsSync(this.filePath)) {
      initial = JSON.parse(readFileSync(this.filePath, 'utf8')) as MemoryData;
    }
    this.store = new MemoryTableStore(initial);
    this.ensureSchemaSync();
    this.store.onChange = () => this.persist();
  }

  /** true เมื่อเพิ่งสร้างฐานข้อมูลใหม่ (ยังไม่มีไฟล์เดิม) */
  get isFresh(): boolean {
    return (this.store.snapshot('master.Users')?.rows.length ?? 0) === 0;
  }

  private persist(): void {
    if (!this.filePath) return;
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    // เขียนไฟล์ชั่วคราวแล้วเปลี่ยนชื่อ เพื่อไม่ให้ไฟล์เสียหายถ้า process ถูกปิดกลางทาง
    const temporary = `${this.filePath}.tmp`;
    writeFileSync(temporary, JSON.stringify(this.store.toJSON()));
    renameSync(temporary, this.filePath);
  }

  private ensureSchemaSync(): EnsureSchemaResult {
    const createdTables: string[] = [];
    const addedColumns: string[] = [];
    for (const table of ALL_TABLES) {
      const { created, added } = this.store.ensureTable(table.key, headerOf(table));
      if (created) createdTables.push(table.key);
      else for (const column of added) addedColumns.push(`${table.key}.${column}`);
    }
    for (const database of ALL_DATABASES) this.store.ensureLedger(database.key);
    if (createdTables.length > 0 || addedColumns.length > 0) {
      this.snapshots.clear();
      this.persist();
    }
    return { createdTables, addedColumns, checkedTables: ALL_TABLES.length };
  }

  async ensureSchema(): Promise<EnsureSchemaResult> {
    return this.ensureSchemaSync();
  }

  async readTable(table: string, options?: ReadOptions): Promise<TableSnapshot> {
    if (this.shared && this.bulkDepth === 0) await this.refresh(options?.minFreshAt);
    const cached = this.snapshots.get(table);
    if (cached) return cached;
    const data = this.store.snapshot(table);
    if (!data) throw new Error(`Unknown table: ${table}`);
    const snapshot: TableSnapshot = {
      table,
      header: data.header,
      rows: data.rows,
      fetchedAt: Date.now(),
    };
    this.snapshots.set(table, snapshot);
    return snapshot;
  }

  async commit(operation: WriteOperation): Promise<CommitSuccess> {
    if (!this.shared) return this.apply(operation);
    return this.exclusive(() => this.commitShared(operation));
  }

  /**
   * งานเขียนต่อเนื่องจำนวนมาก (เช่น เติมข้อมูลตั้งต้น): ในโหมดสถานะร่วมจะเผยแพร่ครั้งเดียวเมื่องานสำเร็จ
   * ถ้า instance อื่นเผยแพร่ข้อมูลไปก่อน จะใช้ชุดนั้นแทนเพื่อให้ทุก instance เห็นข้อมูลชุดเดียวกัน
   * ถ้างานล้มเหลวหรือเผยแพร่ไม่สำเร็จ ข้อมูลที่เขียนค้างในหน่วยความจำจะถูกทิ้ง (ผู้เรียกทำงานนั้นซ้ำได้)
   */
  async bulk<T>(work: () => Promise<T>): Promise<T> {
    if (!this.shared) return work();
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
          if (!succeeded) return this.discardLocal();
          try {
            await this.publishBulk();
          } catch (error) {
            // เผยแพร่ไม่สำเร็จ: ทิ้งข้อมูลที่เตรียมไว้ เพื่อไม่ให้ instance นี้ให้บริการด้วยข้อมูลที่ instance อื่นไม่เห็น
            this.discardLocal();
            throw error;
          }
        });
      }
    }
  }

  async health(): Promise<StorageHealth> {
    const startedAt = Date.now();
    const users = this.store.snapshot('master.Users');
    const tables = this.store.tableNames().length;
    if (this.shared) {
      const label = this.shared.channel.label;
      let ok = users !== null;
      let message = `ที่เก็บข้อมูลสาธิตที่ทุก instance ใช้ร่วมกัน (${label}) — ไม่ใช่ Google Sheets และข้อมูลหมดอายุได้`;
      if (!this.shared.channel.isShared()) {
        ok = false;
        message = `ใช้ ${label} ในสภาพแวดล้อมนี้ไม่ได้ ข้อมูลสาธิตจึงอยู่ในหน่วยความจำของแต่ละ instance และอาจไม่ตรงกัน`;
      } else {
        try {
          // ตรวจการเขียน–อ่านจริง (การเขียนของ SharedBlobStore อ่านกลับมายืนยันเสมอ)
          await this.shared.write(HEALTH_BLOB, new TextEncoder().encode(String(startedAt)));
        } catch {
          ok = false;
          message = `เขียน–อ่านที่เก็บข้อมูลสาธิตร่วม (${label}) ไม่สำเร็จ ข้อมูลของแต่ละ instance อาจไม่ตรงกัน`;
        }
      }
      return {
        ok,
        kind: this.kind,
        message,
        latencyMs: Date.now() - startedAt,
        details: { tables, persisted: false, shared: label, published: this.sharedVersion !== null },
      };
    }
    return {
      ok: users !== null,
      kind: this.kind,
      message: this.filePath
        ? `ที่เก็บข้อมูลสำหรับ Development (ไฟล์ ${DB_FILE}) — ไม่ใช่ Google Sheets`
        : 'ที่เก็บข้อมูลในหน่วยความจำสำหรับการทดสอบ — ไม่ใช่ Google Sheets',
      latencyMs: Date.now() - startedAt,
      details: { tables, persisted: this.filePath !== null },
    };
  }

  /** เขียนลงข้อมูลในหน่วยความจำ (synchronous) — โยน AppError เมื่อคำสั่งไม่สำเร็จ */
  private apply(operation: WriteOperation): CommitSuccess {
    const result = executeCommit(this.store, env, operation);
    // ล้าง snapshot ของตารางที่เกี่ยวข้องเสมอ แม้ล้มเหลวกลางทาง (อาจเขียนไปบางฐานข้อมูลแล้ว)
    for (const mutation of operation.mutations) this.snapshots.delete(mutation.table);
    if (!result.ok) throw gatewayFailureToError(result.error);
    for (const table of result.touched) this.snapshots.delete(table);
    this.snapshots.delete('system.OperationLogs');
    return result;
  }

  // ---------------------------------------------------------------------------------------------
  // โหมดสถานะร่วม
  // ---------------------------------------------------------------------------------------------

  /**
   * งานที่แตะสถานะร่วมของ instance นี้ทำทีละงาน (มี await คั่นระหว่างดึง–เขียน–เผยแพร่)
   * การอ่านก็เข้าคิวเดียวกัน: ผู้อ่านจึงไม่เห็นข้อมูลที่ยังเผยแพร่ไม่เสร็จ และการดึงรุ่นใหม่ไม่แทรกกลางคำสั่งเขียน
   */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** ก่อนอ่าน: รอคำสั่งเขียนที่ค้างอยู่ แล้วดึงรุ่นล่าสุดเมื่อถึงเวลาตรวจ */
  private refresh(minFreshAt?: number): Promise<void> {
    return this.exclusive(async () => {
      if (this.isCheckDue(minFreshAt)) await this.pull();
    });
  }

  private isCheckDue(minFreshAt?: number): boolean {
    const sinceLast = Date.now() - this.lastCheckedAt;
    if (sinceLast >= CHECK_INTERVAL_MS) return true;
    if (minFreshAt === undefined) return false;
    // ผู้ใช้เพิ่งเขียนข้อมูล (อาจเกิดบน instance อื่น) หลังการตรวจครั้งล่าสุด: ต้องตรวจใหม่ทันที
    if (this.lastCheckedAt <= minFreshAt) return true;
    // นาฬิกาของแต่ละ instance อาจไม่ตรงกัน: ตรวจซ้ำเป็นระยะจนพ้นช่วงเผื่อ
    return this.lastCheckedAt < minFreshAt + CLOCK_SKEW_MS && sinceLast >= FORCED_CHECK_GAP_MS;
  }

  /**
   * โหลดรุ่นล่าสุดของสถานะร่วมเมื่อรุ่นต่างจากที่ถืออยู่ (การเขียนที่ยังไม่เผยแพร่ของ instance นี้จะถูกแทนที่)
   * เรียกภายใน exclusive เท่านั้น
   */
  private async pull(): Promise<void> {
    const shared = this.shared;
    if (!shared) return;
    const startedAt = Date.now();
    // ที่เก็บร่วมคืน null เมื่ออ่านไม่สำเร็จด้วย: instance ใหม่จึงลองซ้ำก่อนสรุปว่ายังไม่มีข้อมูล
    const neverSynced = this.sharedVersion === null && !this.unpublished && !this.coldStartChecked;
    const attempts = neverSynced ? COLD_START_ATTEMPTS : 1;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      if (attempt > 1) await delay(COLD_START_DELAY_MS);
      const pointer = await shared.head(DB_BLOB);
      if (pointer === null) continue;
      if (pointer.version === this.sharedVersion) break;
      const payload = await shared.read(DB_BLOB, pointer);
      // ชิ้นส่วนหายจากที่เก็บร่วม: ใช้ข้อมูลในหน่วยความจำต่อ การเขียนครั้งถัดไปจะเผยแพร่รุ่นใหม่
      if (payload === null) continue;
      this.store.load(JSON.parse(Buffer.from(payload).toString('utf8')) as MemoryData);
      this.snapshots.clear();
      this.ensureSchemaSync();
      this.sharedVersion = pointer.version;
      this.unpublished = false;
      break;
    }
    this.coldStartChecked = true;
    this.lastCheckedAt = startedAt;
  }

  private async commitShared(operation: WriteOperation): Promise<CommitSuccess> {
    const shared = this.shared as SharedBlobStore;
    if (this.bulkDepth > 0) {
      const writesBefore = this.store.writeCount;
      try {
        return this.apply(operation);
      } finally {
        if (this.store.writeCount !== writesBefore) this.unpublished = true;
      }
    }
    for (let attempt = 1; ; attempt += 1) {
      await this.pull();
      const base = this.sharedVersion;
      // สำเนาก่อนเขียน: ถ้าเผยแพร่ไม่สำเร็จต้องย้อนกลับ เพื่อไม่ให้ instance นี้ถือข้อมูลที่ที่อื่นไม่เห็น
      const before = JSON.stringify(this.store.toJSON());
      const writesBefore = this.store.writeCount;
      let result: CommitSuccess | null = null;
      let failure: unknown = null;
      try {
        result = this.apply(operation);
      } catch (error) {
        failure = error;
      }
      if (this.store.writeCount !== writesBefore) {
        const current = await shared.head(DB_BLOB);
        if (current !== null && current.version !== base) {
          // instance อื่นเผยแพร่รุ่นใหม่ระหว่างนี้: ย้อนกลับ แล้วทำซ้ำบนข้อมูลล่าสุด
          this.restore(before);
          if (attempt < MAX_COMMIT_ATTEMPTS) continue;
          // ความหมายเดียวกับ LOCK_TIMEOUT ของ Write Gateway จริง: ยังไม่ได้บันทึกอะไร ให้ผู้ใช้ลองใหม่
          // (ไม่ใช้ CONFLICT ซึ่งผู้เรียกตีความว่า “มีผู้อื่นบันทึกแถวเดียวกันไปแล้ว”)
          throw new AppError('INTEGRATION', 'ระบบกำลังบันทึกรายการอื่นอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่');
        }
        try {
          await this.publish();
        } catch (error) {
          this.restore(before);
          throw error;
        }
      }
      if (failure) throw failure;
      return result as CommitSuccess;
    }
  }

  private restore(serialized: string): void {
    this.store.load(JSON.parse(serialized) as MemoryData);
    this.snapshots.clear();
    this.lastCheckedAt = 0;
  }

  private async publish(): Promise<void> {
    const shared = this.shared as SharedBlobStore;
    const payload = new TextEncoder().encode(JSON.stringify(this.store.toJSON()));
    try {
      const pointer = await shared.write(DB_BLOB, payload);
      this.sharedVersion = pointer.version;
      this.unpublished = false;
      this.lastCheckedAt = Date.now();
    } catch (error) {
      this.lastCheckedAt = 0;
      throw new AppError('INTEGRATION', 'บันทึกข้อมูลสาธิตลงที่เก็บร่วมไม่สำเร็จ กรุณาลองใหม่อีกครั้ง', {
        cause: error,
      });
    }
  }

  private async publishBulk(): Promise<void> {
    const shared = this.shared as SharedBlobStore;
    const current = await shared.head(DB_BLOB);
    if (current !== null && current.version !== this.sharedVersion) {
      await this.pull();
      if (!this.unpublished) return;
    }
    await this.publish();
  }

  private discardLocal(): void {
    this.store.load({});
    this.snapshots.clear();
    this.ensureSchemaSync();
    this.sharedVersion = null;
    this.unpublished = false;
    this.lastCheckedAt = 0;
  }
}
