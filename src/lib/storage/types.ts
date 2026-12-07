/**
 * StorageAdapter — ขอบเขตระหว่าง Business Logic กับเทคโนโลยีฐานข้อมูล
 *
 * Repository และ Service รู้จักเพียง interface นี้ จึงเปลี่ยนเทคโนโลยีฐานข้อมูลในอนาคตได้
 * โดยไม่ต้องรื้อ Business Logic (ข้อ 05.3)
 *
 *   read  → อ่านทั้งตารางเป็น snapshot (มี cache ฝั่ง server)
 *   write → ทุกการเขียนผ่าน `commit` ซึ่งไปที่ Write Gateway จุดเดียว
 */
import type { CommitSuccess, WriteOperation } from './gateway-core';

export interface TableSnapshot {
  readonly table: string;
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** เวลาที่อ่านจากแหล่งข้อมูลจริง (epoch ms) */
  readonly fetchedAt: number;
}

export interface ReadOptions {
  /**
   * ต้องการข้อมูลที่ใหม่อย่างน้อยเท่า “เครื่องหมายการเขียนล่าสุดของผู้ใช้” (ดู freshness.ts) — ใช้ทำ read-your-writes:
   * หลังผู้ใช้เขียนข้อมูล คำขอถัดไปของผู้ใช้คนนั้นจะไม่ได้ข้อมูลที่เก่ากว่าการเขียน
   * ค่าเป็น epoch ms หรือค่าที่ `writeMark()` ของ adapter คืนมา
   */
  minFreshAt?: number;
}

export interface CommitOptions {
  /**
   * เครื่องหมายการเขียนล่าสุดของผู้ใช้ — ที่เก็บที่มีหลายสำเนา (เว็บสาธิตบน serverless) ใช้ยืนยันว่า
   * คำสั่งนี้ต่อยอดจากข้อมูลที่มีการเขียนก่อนหน้าของผู้ใช้แล้ว ไม่เขียนทับการเขียนนั้น
   */
  minFreshAt?: number;
}

export interface EnsureSchemaResult {
  /** Worksheet ที่ถูกสร้างใหม่ในรอบนี้ */
  createdTables: string[];
  /** คอลัมน์ที่ถูกเพิ่มในรอบนี้ (`table.column`) */
  addedColumns: string[];
  /** จำนวน Worksheet ทั้งหมดที่ตรวจ */
  checkedTables: number;
}

export interface StorageHealth {
  ok: boolean;
  kind: StorageAdapter['kind'];
  /** ข้อความสรุปผลการตรวจจริง */
  message: string;
  latencyMs: number;
  details?: Record<string, string | number | boolean>;
}

export interface StorageAdapter {
  readonly kind: 'local' | 'google-sheets';
  readTable(table: string, options?: ReadOptions): Promise<TableSnapshot>;
  /** เขียนผ่าน Write Gateway — โยน AppError เมื่อไม่สำเร็จ (CONFLICT, NOT_FOUND, SETUP_REQUIRED, INTEGRATION) */
  commit(operation: WriteOperation, options?: CommitOptions): Promise<CommitSuccess>;
  /**
   * เครื่องหมายของการเขียนล่าสุดที่ adapter นี้ทำสำเร็จ — ระบบจำค่านี้ไว้กับผู้ใช้แล้วส่งกลับมาเป็น `minFreshAt`
   * adapter ที่ไม่มี method นี้ใช้เวลาปัจจุบันแทน
   */
  writeMark?(): number | undefined;
  /** สร้าง Worksheet/หัวคอลัมน์ที่ขาดตาม Schema Registry (idempotent ไม่ลบหรือเขียนทับข้อมูลเดิม) */
  ensureSchema(): Promise<EnsureSchemaResult>;
  /** ตรวจการอ่าน–เขียนจริง ห้ามคืน ok โดยไม่ได้ตรวจ */
  health(): Promise<StorageHealth>;
}

/**
 * ความสามารถเพิ่มเติมของที่เก็บข้อมูล local: รวมงานเขียนต่อเนื่องจำนวนมากให้เผยแพร่ครั้งเดียว
 * ตรวจจากรูปร่างของ object ไม่ใช้ instanceof (แต่ละ bundle ของ Next.js มีสำเนาของ class แยกกัน)
 */
export interface BulkWriter {
  bulk<T>(work: () => Promise<T>): Promise<T>;
}

export function isBulkWriter(storage: StorageAdapter): storage is StorageAdapter & BulkWriter {
  return typeof (storage as Partial<BulkWriter>).bulk === 'function';
}
