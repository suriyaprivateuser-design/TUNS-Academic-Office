/**
 * LocalDriveAdapter — พื้นที่จัดเก็บไฟล์สำหรับ Development การทดสอบ และเว็บสาธิต
 *
 * เลียนแบบ Google Drive: โครงสร้าง item + parent + appProperties และ ID ที่ไม่ขึ้นกับชื่อ
 * ใช้กับ Demo Data เท่านั้น ไม่ใช่ที่เก็บไฟล์ถาวรของระบบจริง
 *
 * ที่เก็บมี 3 แบบ (คู่กับ LocalStorageAdapter):
 *   1. หน่วยความจำอย่างเดียว — การทดสอบอัตโนมัติ
 *   2. โฟลเดอร์ LOCAL_DATA_DIR/drive — Development บนเครื่องเดียว
 *   3. สถานะร่วม (SharedBlobStore) — เว็บสาธิตบนโฮสต์ serverless: สารบัญไฟล์ upload session และเนื้อไฟล์
 *      อยู่ในที่เก็บร่วม เพราะ instance ที่เปิด session (หน้าเว็บ) กับ instance ที่รับเนื้อไฟล์ (route) เป็นคนละตัว
 */
import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { AppError } from '@/lib/errors';
import type { BlobPointer, SharedBlobStore } from '@/lib/storage/shared-state';
import {
  APP_PROPERTY,
  FOLDER_MIME_TYPE,
  type DriveAdapter,
  type DriveDownload,
  type DriveHealth,
  type DriveItem,
  type LocalUploadReceiver,
  type UploadSession,
} from './types';

const INDEX_FILE = 'index.json';
const INDEX_BLOB = 'drive-index';
export const LOCAL_ROOT_ID = 'local-root';

/**
 * ขนาดไฟล์สูงสุดของเว็บสาธิตบนโฮสต์ serverless: เนื้อไฟล์ต้องผ่าน function ของโฮสต์ซึ่งจำกัดขนาด request
 * (ระบบจริงไม่มีข้อจำกัดนี้ เพราะ browser ส่งไฟล์ตรงไปยัง resumable session ของ Google Drive)
 */
export const SHARED_DEMO_MAX_FILE_BYTES = 4 * 1024 * 1024;

const MAX_MUTATE_ATTEMPTS = 3;
/** instance ใหม่ตรวจซ้ำก่อนสรุปว่ายังไม่มีสารบัญ (ที่เก็บร่วมคืน null เมื่ออ่านไม่สำเร็จด้วย) */
const COLD_START_ATTEMPTS = 3;
const COLD_START_DELAY_MS = 120;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface PendingUpload {
  name: string;
  parentId: string;
  mimeType: string;
  size: number;
  appProperties: Record<string, string>;
}

interface SharedIndex {
  items: DriveItem[];
  pending: Record<string, PendingUpload>;
}

const fileBlob = (id: string) => `drive-file:${id}`;

export class LocalDriveAdapter implements DriveAdapter, LocalUploadReceiver {
  readonly kind = 'local' as const;
  readonly rootFolderId = LOCAL_ROOT_ID;
  private readonly items = new Map<string, DriveItem>();
  private readonly memoryFiles = new Map<string, Uint8Array>();
  private readonly pending = new Map<string, PendingUpload>();
  private readonly directory: string | null;
  private readonly shared: SharedBlobStore | null;
  /** รุ่นของสารบัญร่วมที่สารบัญในหน่วยความจำตรงกันอยู่ (null = ยังไม่เคยโหลดหรือเผยแพร่) */
  private sharedVersion: string | null = null;
  /** instance ใหม่ตรวจที่เก็บร่วมซ้ำหลายครั้งเพียงรอบแรกรอบเดียว */
  private coldStartChecked = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string | null, shared: SharedBlobStore | null = null) {
    this.shared = shared;
    // สถานะร่วมไม่ใช้โฟลเดอร์ในเครื่อง: ดิสก์ของแต่ละ instance ไม่ได้ใช้ร่วมกัน
    this.directory = dataDir && !shared ? path.resolve(dataDir, 'drive') : null;
    if (this.directory && existsSync(path.join(this.directory, INDEX_FILE))) {
      const saved = JSON.parse(
        readFileSync(path.join(this.directory, INDEX_FILE), 'utf8'),
      ) as DriveItem[];
      for (const item of saved) this.items.set(item.id, item);
    }
    if (this.ensureRoot()) this.persist();
  }

  private ensureRoot(): boolean {
    if (this.items.has(LOCAL_ROOT_ID)) return false;
    this.items.set(LOCAL_ROOT_ID, {
      id: LOCAL_ROOT_ID,
      name: 'TUNS Academic Office (local development)',
      mimeType: FOLDER_MIME_TYPE,
      parentId: null,
      size: null,
      sha256: null,
      appProperties: {},
      trashed: false,
    });
    return true;
  }

  private persist(): void {
    if (!this.directory) return;
    mkdirSync(this.directory, { recursive: true });
    const target = path.join(this.directory, INDEX_FILE);
    writeFileSync(`${target}.tmp`, JSON.stringify(Array.from(this.items.values())));
    renameSync(`${target}.tmp`, target);
  }

  // ---------------------------------------------------------------------------------------------
  // สถานะร่วม
  // ---------------------------------------------------------------------------------------------

  private exportIndex(): string {
    const index: SharedIndex = {
      items: Array.from(this.items.values()),
      pending: Object.fromEntries(this.pending),
    };
    return JSON.stringify(index);
  }

  private importIndex(serialized: string): void {
    const index = JSON.parse(serialized) as SharedIndex;
    this.items.clear();
    for (const item of index.items) this.items.set(item.id, item);
    this.pending.clear();
    for (const [sessionId, meta] of Object.entries(index.pending)) this.pending.set(sessionId, meta);
    this.ensureRoot();
  }

  /** โหลดสารบัญรุ่นล่าสุดจากที่เก็บร่วม — เรียกภายใน exclusive เท่านั้น */
  private async sync(): Promise<void> {
    const shared = this.shared;
    if (!shared) return;
    // ที่เก็บร่วมคืน null เมื่ออ่านไม่สำเร็จด้วย: instance ใหม่จึงลองซ้ำก่อนสรุปว่ายังไม่มีสารบัญ
    const attempts = this.sharedVersion === null && !this.coldStartChecked ? COLD_START_ATTEMPTS : 1;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      if (attempt > 1) await delay(COLD_START_DELAY_MS);
      const pointer = await shared.head(INDEX_BLOB);
      if (pointer === null) continue;
      if (pointer.version === this.sharedVersion) break;
      const payload = await shared.read(INDEX_BLOB, pointer);
      // ชิ้นส่วนหายจากที่เก็บร่วม: ใช้สารบัญในหน่วยความจำต่อ
      if (payload === null) continue;
      this.importIndex(Buffer.from(payload).toString('utf8'));
      this.sharedVersion = pointer.version;
      break;
    }
    this.coldStartChecked = true;
  }

  /**
   * งานที่แตะสารบัญทำทีละงาน — การอ่านเข้าคิวเดียวกัน ผู้อ่านจึงไม่เห็นสารบัญที่ยังเผยแพร่ไม่เสร็จ
   * และการโหลดรุ่นใหม่ไม่แทรกกลางงานแก้
   */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** ก่อนอ่านสารบัญ: รองานแก้ที่ค้างอยู่ แล้วโหลดรุ่นล่าสุด */
  private refresh(): Promise<void> {
    return this.shared ? this.exclusive(() => this.sync()) : Promise.resolve();
  }

  /** งานที่แก้สารบัญ: ดึงรุ่นล่าสุดก่อน แล้วบันทึก/เผยแพร่หลังแก้ */
  private mutate<T>(change: () => T | Promise<T>): Promise<T> {
    return this.exclusive(async () => {
      const shared = this.shared;
      if (!shared) {
        const value = await change();
        this.persist();
        return value;
      }
      for (let attempt = 1; ; attempt += 1) {
        await this.sync();
        const base = this.sharedVersion;
        // สำเนาก่อนแก้: ถ้าเผยแพร่ไม่สำเร็จต้องย้อนกลับ เพื่อไม่ให้ instance นี้ถือสารบัญที่ที่อื่นไม่เห็น
        const before = this.exportIndex();
        try {
          const value = await change();
          const current = await shared.head(INDEX_BLOB);
          if (current !== null && current.version !== base) {
            // instance อื่นเผยแพร่สารบัญรุ่นใหม่ระหว่างนี้: ย้อนกลับ แล้วทำซ้ำบนสารบัญล่าสุด
            this.importIndex(before);
            if (attempt < MAX_MUTATE_ATTEMPTS) continue;
            throw new AppError('INTEGRATION', 'ระบบกำลังจัดเก็บไฟล์อื่นอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่');
          }
          const pointer = await this.publishShared(shared, INDEX_BLOB, new TextEncoder().encode(this.exportIndex()));
          this.sharedVersion = pointer.version;
          return value;
        } catch (error) {
          this.importIndex(before);
          throw error;
        }
      }
    });
  }

  /** เขียนลงที่เก็บร่วม — ข้อผิดพลาดของที่เก็บร่วมแปลงเป็นข้อความที่แสดงต่อผู้ใช้ได้ */
  private async publishShared(shared: SharedBlobStore, name: string, data: Uint8Array): Promise<BlobPointer> {
    try {
      return await shared.write(name, data);
    } catch (error) {
      throw new AppError('INTEGRATION', 'จัดเก็บไฟล์สาธิตลงที่เก็บร่วมไม่สำเร็จ กรุณาลองใหม่อีกครั้ง', {
        cause: error,
      });
    }
  }

  // ---------------------------------------------------------------------------------------------
  // เนื้อไฟล์
  // ---------------------------------------------------------------------------------------------

  private filePath(id: string): string {
    // id สร้างโดยระบบ (UUID) เท่านั้น — ตรวจรูปแบบซ้ำเพื่อกัน path traversal
    if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error('invalid local drive id');
    return path.join(this.directory ?? '', `${id}.bin`);
  }

  private async writeBytes(id: string, data: Uint8Array): Promise<void> {
    if (this.shared) {
      await this.publishShared(this.shared, fileBlob(id), data);
      return;
    }
    if (!this.directory) {
      this.memoryFiles.set(id, data);
      return;
    }
    mkdirSync(this.directory, { recursive: true });
    writeFileSync(this.filePath(id), data);
  }

  private async readBytes(id: string): Promise<Uint8Array> {
    if (this.shared) {
      const pointer = await this.shared.head(fileBlob(id));
      const data = pointer ? await this.shared.read(fileBlob(id), pointer) : null;
      // เนื้อไฟล์สาธิตในที่เก็บร่วมหมดอายุได้ แม้สารบัญยังอยู่
      if (!data) throw new AppError('NOT_FOUND', 'ไม่พบเนื้อไฟล์สาธิตนี้แล้ว (ข้อมูลสาธิตหมดอายุได้) กรุณาอัปโหลดใหม่');
      return data;
    }
    if (!this.directory) {
      const data = this.memoryFiles.get(id);
      if (!data) throw new Error('local drive file not found');
      return data;
    }
    return new Uint8Array(readFileSync(this.filePath(id)));
  }

  private assertUploadSize(size: number): void {
    if (this.shared && size > SHARED_DEMO_MAX_FILE_BYTES) {
      throw new AppError(
        'VALIDATION',
        `เว็บสาธิตรับไฟล์ได้ไม่เกิน ${SHARED_DEMO_MAX_FILE_BYTES / (1024 * 1024)} MB ต่อไฟล์ (ระบบจริงส่งไฟล์ตรงไปยัง Google Drive จึงไม่มีข้อจำกัดนี้)`,
      );
    }
  }

  private requireFolder(id: string): DriveItem {
    const folder = this.items.get(id);
    if (!folder || folder.trashed || folder.mimeType !== FOLDER_MIME_TYPE) {
      throw new Error(`local drive folder not found: ${id}`);
    }
    return folder;
  }

  // ---------------------------------------------------------------------------------------------
  // DriveAdapter
  // ---------------------------------------------------------------------------------------------

  async createFolder(input: {
    name: string;
    parentId: string;
    appProperties?: Record<string, string>;
  }): Promise<DriveItem> {
    return this.mutate(() => {
      this.requireFolder(input.parentId);
      const item: DriveItem = {
        id: `local-${randomUUID()}`,
        name: input.name,
        mimeType: FOLDER_MIME_TYPE,
        parentId: input.parentId,
        size: null,
        sha256: null,
        appProperties: { ...input.appProperties },
        trashed: false,
      };
      this.items.set(item.id, item);
      return { ...item };
    });
  }

  async findChildByProperty(parentId: string, key: string, value: string): Promise<DriveItem | null> {
    await this.refresh();
    for (const item of this.items.values()) {
      if (item.parentId === parentId && !item.trashed && item.appProperties[key] === value) {
        return { ...item };
      }
    }
    return null;
  }

  async getItem(id: string): Promise<DriveItem | null> {
    await this.refresh();
    const item = this.items.get(id);
    return item ? { ...item } : null;
  }

  /** เก็บเนื้อไฟล์แล้วลงสารบัญ — เรียกภายใน mutate เท่านั้น */
  private async store(meta: PendingUpload, data: Uint8Array): Promise<DriveItem> {
    this.requireFolder(meta.parentId);
    const item: DriveItem = {
      id: `local-${randomUUID()}`,
      name: meta.name,
      mimeType: meta.mimeType,
      parentId: meta.parentId,
      size: data.byteLength,
      sha256: createHash('sha256').update(data).digest('hex'),
      appProperties: { ...meta.appProperties },
      trashed: false,
    };
    await this.writeBytes(item.id, data);
    this.items.set(item.id, item);
    return { ...item };
  }

  async uploadFile(input: {
    name: string;
    parentId: string;
    mimeType: string;
    data: Uint8Array;
    appProperties?: Record<string, string>;
  }): Promise<DriveItem> {
    this.assertUploadSize(input.data.byteLength);
    return this.mutate(() =>
      this.store(
        { ...input, size: input.data.byteLength, appProperties: input.appProperties ?? {} },
        input.data,
      ),
    );
  }

  async createUploadSession(input: {
    name: string;
    parentId: string;
    mimeType: string;
    size: number;
    appProperties: Record<string, string>;
    origin: string;
  }): Promise<UploadSession> {
    this.assertUploadSize(input.size);
    return this.mutate(() => {
      this.requireFolder(input.parentId);
      const sessionId = randomUUID();
      this.pending.set(sessionId, {
        name: input.name,
        parentId: input.parentId,
        mimeType: input.mimeType,
        size: input.size,
        appProperties: input.appProperties,
      });
      return { uploadUrl: `/api/files/upload-sessions/${sessionId}`, target: 'app' as const };
    });
  }

  /** ข้อมูลของ upload session ที่ยังไม่ถูกใช้ — route ใช้ตรวจเจ้าของและขนาดก่อนรับเนื้อไฟล์ */
  async peekSession(sessionId: string): Promise<{ size: number; fileId: string | null } | null> {
    await this.refresh();
    const meta = this.pending.get(sessionId);
    return meta ? { size: meta.size, fileId: meta.appProperties[APP_PROPERTY.fileId] ?? null } : null;
  }

  /** รับเนื้อไฟล์ของ upload session (เรียกจาก route ของระบบ — ใช้เฉพาะที่เก็บไฟล์ local) */
  async receiveSessionUpload(sessionId: string, data: Uint8Array): Promise<DriveItem> {
    return this.mutate(async () => {
      const meta = this.pending.get(sessionId);
      if (!meta) throw new Error('upload session not found or already used');
      if (data.byteLength !== meta.size) {
        throw new Error(`upload size mismatch: expected ${meta.size}, received ${data.byteLength}`);
      }
      const item = await this.store(meta, data);
      this.pending.delete(sessionId);
      return item;
    });
  }

  async readHead(id: string, bytes: number): Promise<Uint8Array> {
    return (await this.readBytes(id)).subarray(0, bytes);
  }

  async download(id: string): Promise<DriveDownload> {
    await this.refresh();
    const item = this.items.get(id);
    if (!item || item.trashed) throw new Error('local drive file not found');
    const data = await this.readBytes(id);
    return {
      size: data.byteLength,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(data);
          controller.close();
        },
      }),
    };
  }

  async trash(id: string): Promise<void> {
    await this.mutate(() => {
      const item = this.items.get(id);
      if (item) item.trashed = true;
    });
  }

  async health(): Promise<DriveHealth> {
    if (this.shared) {
      const label = this.shared.channel.label;
      if (!this.shared.channel.isShared()) {
        return {
          ok: false,
          message: `ใช้ ${label} ในสภาพแวดล้อมนี้ไม่ได้ ไฟล์สาธิตจึงอยู่ในหน่วยความจำของแต่ละ instance และอาจไม่ตรงกัน`,
          details: { items: this.items.size, shared: label },
        };
      }
      try {
        await this.refresh();
        // ตรวจการเขียน–อ่านจริง (การเขียนของ SharedBlobStore อ่านกลับมายืนยันเสมอ)
        await this.shared.write('drive-health-check', new TextEncoder().encode(String(Date.now())));
        return {
          ok: true,
          message: `พื้นที่จัดเก็บไฟล์สาธิตที่ทุก instance ใช้ร่วมกัน (${label}) — ไม่ใช่ Google Drive และไฟล์หมดอายุได้`,
          details: { items: this.items.size, shared: label },
        };
      } catch {
        return {
          ok: false,
          message: `เขียน–อ่านพื้นที่จัดเก็บไฟล์สาธิตร่วม (${label}) ไม่สำเร็จ`,
          details: { items: this.items.size, shared: label },
        };
      }
    }
    return {
      ok: true,
      message: this.directory
        ? 'พื้นที่จัดเก็บไฟล์สำหรับ Development (โฟลเดอร์ในเครื่อง) — ไม่ใช่ Google Drive'
        : 'พื้นที่จัดเก็บไฟล์ในหน่วยความจำสำหรับการทดสอบ — ไม่ใช่ Google Drive',
      details: { items: this.items.size },
    };
  }

  /** ใช้ในการทดสอบ/Reconciliation: รายการทั้งหมดที่ยังไม่ถูกทิ้ง (มุมมองของ instance นี้) */
  listAll(): DriveItem[] {
    return Array.from(this.items.values())
      .filter((item) => !item.trashed)
      .map((item) => ({ ...item }));
  }
}
