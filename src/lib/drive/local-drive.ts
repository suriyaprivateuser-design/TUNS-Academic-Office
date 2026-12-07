/**
 * LocalDriveAdapter — พื้นที่จัดเก็บไฟล์สำหรับ Development การทดสอบ และเว็บสาธิต
 *
 * เลียนแบบ Google Drive: โครงสร้าง item + parent + appProperties และ ID ที่ไม่ขึ้นกับชื่อ
 * ใช้กับ Demo Data เท่านั้น ไม่ใช่ที่เก็บไฟล์ถาวรของระบบจริง
 *
 * ที่เก็บมี 3 แบบ (คู่กับ LocalStorageAdapter):
 *   1. หน่วยความจำอย่างเดียว — การทดสอบอัตโนมัติ
 *   2. โฟลเดอร์ LOCAL_DATA_DIR/drive — Development บนเครื่องเดียว
 *   3. สถานะร่วม (SharedSnapshot) — เว็บสาธิตบนโฮสต์ serverless: สารบัญไฟล์และ upload session อยู่ใน snapshot
 *      เดียวกับฐานข้อมูล ส่วนเนื้อไฟล์อยู่ในที่เก็บร่วมแยกเป็นไฟล์ละชุด เพราะ instance ที่เปิด session (หน้าเว็บ)
 *      กับ instance ที่รับเนื้อไฟล์ (route) เป็นคนละตัว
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
import type { SharedSnapshot, SnapshotMessages } from '@/lib/storage/shared-snapshot';
import type { BlobRef } from '@/lib/storage/shared-state';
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
/** ชื่อส่วนของสารบัญไฟล์ใน snapshot ร่วม */
const SNAPSHOT_PART = 'drive';
export const LOCAL_ROOT_ID = 'local-root';

/**
 * ขนาดไฟล์สูงสุดของเว็บสาธิตบนโฮสต์ serverless: เนื้อไฟล์ต้องผ่าน function ของโฮสต์ซึ่งจำกัดขนาด request
 * (ระบบจริงไม่มีข้อจำกัดนี้ เพราะ browser ส่งไฟล์ตรงไปยัง resumable session ของ Google Drive)
 */
export const SHARED_DEMO_MAX_FILE_BYTES = 4 * 1024 * 1024;

const SHARED_MESSAGES: SnapshotMessages = {
  busy: 'ระบบกำลังจัดเก็บไฟล์อื่นอยู่ กรุณาลองใหม่อีกครั้งในอีกสักครู่',
  failed: 'จัดเก็บไฟล์สาธิตลงที่เก็บร่วมไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',
  unconfirmed:
    'ระบบยืนยันการจัดเก็บไฟล์สาธิตไม่ได้ ไฟล์นี้อาจถูกจัดเก็บแล้ว กรุณาโหลดหน้าใหม่เพื่อตรวจสอบก่อนส่งไฟล์ซ้ำ',
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * เครื่องหมายการเขียนล่าสุดของผู้ใช้ (ดู src/lib/storage/freshness.ts) — ใช้ในโหมดสถานะร่วม
 * เพื่อให้คำขอถัดไปของผู้ใช้เห็นไฟล์ที่เพิ่งจัดเก็บ ไม่ว่าคำขอนั้นจะไปถึง instance ใด
 */
export interface DriveFreshnessHooks {
  minFreshAt(): Promise<number | undefined>;
  markWrite(mark: number): Promise<void>;
}

interface PendingUpload {
  name: string;
  parentId: string;
  mimeType: string;
  size: number;
  appProperties: Record<string, string>;
}

/** ส่วนของสารบัญไฟล์ใน snapshot ร่วม */
interface SharedIndex {
  items: DriveItem[];
  pending: Record<string, PendingUpload>;
  /** ตำแหน่งเนื้อไฟล์ในที่เก็บร่วม (id ของไฟล์ → รุ่นของเนื้อไฟล์) */
  files: Record<string, BlobRef>;
}

const fileBlob = (id: string) => `drive-file:${id}`;

export class LocalDriveAdapter implements DriveAdapter, LocalUploadReceiver {
  readonly kind = 'local' as const;
  readonly rootFolderId = LOCAL_ROOT_ID;
  private readonly items = new Map<string, DriveItem>();
  private readonly memoryFiles = new Map<string, Uint8Array>();
  private readonly pending = new Map<string, PendingUpload>();
  /** ตำแหน่งเนื้อไฟล์ในที่เก็บร่วม — ใช้เฉพาะโหมดสถานะร่วม */
  private readonly fileRefs = new Map<string, BlobRef>();
  private readonly directory: string | null;
  private readonly shared: SharedSnapshot | null;
  private readonly hooks: DriveFreshnessHooks | null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    dataDir: string | null,
    shared: SharedSnapshot | null = null,
    hooks: DriveFreshnessHooks | null = null,
  ) {
    this.shared = shared;
    this.hooks = hooks;
    // สถานะร่วมไม่ใช้โฟลเดอร์ในเครื่อง: ดิสก์ของแต่ละ instance ไม่ได้ใช้ร่วมกัน
    this.directory = dataDir && !shared ? path.resolve(dataDir, 'drive') : null;
    if (this.directory && existsSync(path.join(this.directory, INDEX_FILE))) {
      const saved = JSON.parse(
        readFileSync(path.join(this.directory, INDEX_FILE), 'utf8'),
      ) as DriveItem[];
      for (const item of saved) this.items.set(item.id, item);
    }
    if (this.ensureRoot()) this.persist();
    shared?.attach(SNAPSHOT_PART, {
      export: () => this.exportIndex(),
      import: (data) => this.importIndex(data as SharedIndex | undefined),
    });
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

  private exportIndex(): SharedIndex {
    return {
      items: Array.from(this.items.values()),
      pending: Object.fromEntries(this.pending),
      files: Object.fromEntries(this.fileRefs),
    };
  }

  /** แทนที่สารบัญในหน่วยความจำ — undefined = snapshot ยังไม่มีสารบัญ ให้เริ่มจากว่าง */
  private importIndex(index: SharedIndex | undefined): void {
    this.items.clear();
    // สำเนาแต่ละรายการ: รายการในหน่วยความจำถูกแก้ในที่ (เช่น ย้ายไปถังขยะ)
    for (const item of index?.items ?? []) {
      this.items.set(item.id, { ...item, appProperties: { ...item.appProperties } });
    }
    this.pending.clear();
    for (const [sessionId, meta] of Object.entries(index?.pending ?? {})) this.pending.set(sessionId, meta);
    this.fileRefs.clear();
    for (const [id, ref] of Object.entries(index?.files ?? {})) this.fileRefs.set(id, ref);
    this.ensureRoot();
  }

  /** งานที่แก้สารบัญของที่เก็บในเครื่องทำทีละงาน (โหมดสถานะร่วมใช้คิวของ SharedSnapshot) */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** ก่อนอ่านสารบัญ: รองานแก้ที่ค้างอยู่ แล้วรับรุ่นล่าสุด (รวมการเขียนล่าสุดของผู้ใช้จาก instance อื่น) */
  private async refresh(): Promise<void> {
    if (this.shared) await this.shared.refresh(await this.hooks?.minFreshAt());
  }

  /** งานที่แก้สารบัญ: รับรุ่นล่าสุดก่อน แล้วบันทึก/เผยแพร่หลังแก้ (เผยแพร่ไม่สำเร็จ = ย้อนกลับทั้งหมด) */
  private async mutate<T>(change: () => T | Promise<T>): Promise<T> {
    const shared = this.shared;
    if (!shared) {
      return this.exclusive(async () => {
        const value = await change();
        this.persist();
        return value;
      });
    }
    const value = await shared.write(change, {
      minStamp: await this.hooks?.minFreshAt(),
      messages: SHARED_MESSAGES,
    });
    const mark = shared.stamp;
    if (mark !== undefined) await this.hooks?.markWrite(mark);
    return value;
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
      try {
        // เนื้อไฟล์เขียนครั้งเดียวและอ่านกลับมายืนยันก่อนลงสารบัญ
        this.fileRefs.set(id, await this.shared.blobs.put(fileBlob(id), data));
      } catch (error) {
        throw new AppError('INTEGRATION', SHARED_MESSAGES.failed, { cause: error });
      }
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
      const ref = this.fileRefs.get(id);
      if (ref) {
        // ชิ้นส่วนที่เพิ่งเขียนจาก instance อื่นอาจยังอ่านไม่ครบ: ลองซ้ำชั่วครู่ก่อนสรุปว่าไม่มี
        for (const wait of [0, ...this.shared.timings.payloadRetryDelaysMs]) {
          if (wait > 0) await delay(wait);
          const data = await this.shared.blobs.read(fileBlob(id), ref);
          if (data) return data;
        }
      }
      // เนื้อไฟล์สาธิตในที่เก็บร่วมหมดอายุได้ แม้สารบัญยังอยู่
      throw new AppError('NOT_FOUND', 'ไม่พบเนื้อไฟล์สาธิตนี้แล้ว (ข้อมูลสาธิตหมดอายุได้) กรุณาอัปโหลดใหม่');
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
    await this.refresh();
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
      // ตรวจการเขียน–อ่านจริงกับที่เก็บร่วม
      const shared = await this.shared.health();
      const label = String(shared.details.shared);
      let message = `พื้นที่จัดเก็บไฟล์สาธิตที่ทุก instance ใช้ร่วมกัน (${label}) — ไม่ใช่ Google Drive และไฟล์หมดอายุได้`;
      if (shared.reason === 'not-shared') {
        message = `ใช้ ${label} ในสภาพแวดล้อมนี้ไม่ได้ ไฟล์สาธิตจึงอยู่ในหน่วยความจำของแต่ละ instance และอาจไม่ตรงกัน`;
      } else if (shared.reason === 'write-failed') {
        message = `เขียน–อ่านพื้นที่จัดเก็บไฟล์สาธิตร่วม (${label}) ไม่สำเร็จ`;
      }
      return { ok: shared.ok, message, details: { items: this.items.size, shared: label } };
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
