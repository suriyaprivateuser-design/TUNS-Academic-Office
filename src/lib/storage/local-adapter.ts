/**
 * LocalStorageAdapter — ที่เก็บข้อมูลสำหรับ Development การทดสอบอัตโนมัติ และเว็บสาธิต
 *
 * - โครงสร้างข้อมูลและตรรกะการเขียนเหมือน Google Sheets ทุกประการ (ใช้ gateway-core ชุดเดียวกัน)
 * - ใช้กับ Demo Data เท่านั้น ห้ามใช้เก็บข้อมูลจริงของโรงเรียน
 *
 * ที่เก็บมี 3 แบบ:
 *   1. หน่วยความจำอย่างเดียว (LOCAL_DATA_DIR ว่าง) — การทดสอบอัตโนมัติ
 *   2. ไฟล์ JSON ใน LOCAL_DATA_DIR — Development บนเครื่องเดียว process เดียว
 *   3. สถานะร่วม (SharedSnapshot) — เว็บสาธิตบนโฮสต์ serverless ที่หน้าเว็บกับ route ต่าง ๆ
 *      ทำงานคนละ instance: ทุก instance รับรุ่นล่าสุดก่อนอ่าน และเผยแพร่รุ่นใหม่หลังเขียน
 *
 * ข้อจำกัดที่ต้องรู้:
 *   - แบบ 1–2 serialize คำสั่งเขียนด้วยการที่ `executeCommit` เป็น synchronous ใน process เดียว
 *   - แบบ 3 ไม่มีตัวล็อกกลาง: ดูกติกาและข้อจำกัดใน shared-snapshot.ts ซึ่งพอสำหรับเว็บสาธิตเท่านั้น
 *   - ทั้งหมดไม่ใช่กลไกสำหรับ Production (Production ใช้ LockService ของ Apps Script — ดู apps-script/)
 */
import 'server-only';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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
import type { SharedSnapshot, SnapshotMessages } from './shared-snapshot';
import type {
  CommitOptions,
  EnsureSchemaResult,
  ReadOptions,
  StorageAdapter,
  StorageHealth,
  TableSnapshot,
} from './types';

const DB_FILE = 'local-db.json';
/** ชื่อส่วนของฐานข้อมูลใน snapshot ร่วม */
const SNAPSHOT_PART = 'database';

const SHARED_MESSAGES: SnapshotMessages = {
  busy: 'ระบบกำลังบันทึกรายการอื่นอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่',
  failed: 'บันทึกข้อมูลสาธิตลงที่เก็บร่วมไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',
  unconfirmed:
    'ระบบยืนยันการบันทึกข้อมูลสาธิตไม่ได้ รายการนี้อาจถูกบันทึกแล้ว กรุณาโหลดหน้าใหม่เพื่อตรวจสอบก่อนทำรายการซ้ำ',
};

const env: GatewayEnv = {
  sha256Hex: (text) => createHash('sha256').update(text, 'utf8').digest('hex'),
};

type CommitOutcome = { result: CommitSuccess } | { failure: unknown };

export class LocalStorageAdapter implements StorageAdapter {
  readonly kind = 'local' as const;
  readonly store: MemoryTableStore;
  private readonly snapshots = new Map<string, TableSnapshot>();
  private readonly filePath: string | null;
  private readonly shared: SharedSnapshot | null;

  constructor(dataDir: string | null, shared: SharedSnapshot | null = null) {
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
    shared?.attach(SNAPSHOT_PART, {
      export: () => this.store.toJSON(),
      import: (data) => {
        this.store.load((data ?? {}) as MemoryData);
        this.snapshots.clear();
        this.ensureSchemaSync();
      },
    });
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
    if (this.shared) await this.shared.refresh(options?.minFreshAt);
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

  async commit(operation: WriteOperation, options?: CommitOptions): Promise<CommitSuccess> {
    if (!this.shared) return this.apply(operation);
    // คำสั่งที่ล้มเหลวกลางทางอาจเขียนไปแล้วบางฐานข้อมูล (เหมือน Google Sheets จริง): ส่วนที่เขียนแล้วต้องเผยแพร่
    // ให้ทุก instance เห็นตรงกัน จึงส่งความล้มเหลวกลับเป็นค่า ไม่โยนออกจากงานแก้
    const outcome = await this.shared.write<CommitOutcome>(
      () => {
        try {
          return { result: this.apply(operation) };
        } catch (failure) {
          return { failure };
        }
      },
      { minStamp: options?.minFreshAt, messages: SHARED_MESSAGES },
    );
    if ('failure' in outcome) throw outcome.failure;
    return outcome.result;
  }

  /**
   * ค่าที่ต้องจำไว้กับผู้ใช้หลังเขียนสำเร็จ (ดู freshness.ts): ในโหมดสถานะร่วมคือเลขลำดับของรุ่นที่มีการเขียนนั้น
   * คำขอถัดไปของผู้ใช้จะรอจน instance ที่รับคำขอถือรุ่นที่ใหม่อย่างน้อยเท่านี้
   */
  writeMark(): number | undefined {
    return this.shared?.stamp;
  }

  /**
   * งานเขียนต่อเนื่องจำนวนมาก (เช่น เติมข้อมูลตั้งต้น): ในโหมดสถานะร่วมจะเผยแพร่ครั้งเดียวเมื่องานสำเร็จ
   * ถ้า instance อื่นเผยแพร่ข้อมูลไปก่อน จะใช้ชุดนั้นแทนเพื่อให้ทุก instance เห็นข้อมูลชุดเดียวกัน
   * ถ้างานล้มเหลวหรือเผยแพร่ไม่สำเร็จ ข้อมูลที่เขียนค้างในหน่วยความจำจะถูกทิ้ง (ผู้เรียกทำงานนั้นซ้ำได้)
   */
  async bulk<T>(work: () => Promise<T>): Promise<T> {
    return this.shared ? this.shared.bulk(work, SHARED_MESSAGES) : work();
  }

  async health(): Promise<StorageHealth> {
    const startedAt = Date.now();
    const users = this.store.snapshot('master.Users');
    const tables = this.store.tableNames().length;
    if (this.shared) {
      // ตรวจการเขียน–อ่านจริงกับที่เก็บร่วม
      const shared = await this.shared.health();
      const label = String(shared.details.shared);
      let message = `ที่เก็บข้อมูลสาธิตที่ทุก instance ใช้ร่วมกัน (${label}) — ไม่ใช่ Google Sheets และข้อมูลหมดอายุได้`;
      if (shared.reason === 'not-shared') {
        message = `ใช้ ${label} ในสภาพแวดล้อมนี้ไม่ได้ ข้อมูลสาธิตจึงอยู่ในหน่วยความจำของแต่ละ instance และอาจไม่ตรงกัน`;
      } else if (shared.reason === 'write-failed') {
        message = `เขียน–อ่านที่เก็บข้อมูลสาธิตร่วม (${label}) ไม่สำเร็จ ข้อมูลของแต่ละ instance อาจไม่ตรงกัน`;
      }
      return {
        ok: shared.ok && users !== null,
        kind: this.kind,
        message,
        latencyMs: Date.now() - startedAt,
        details: { tables, persisted: false, ...shared.details },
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
}
