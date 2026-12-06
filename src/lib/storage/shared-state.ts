/**
 * สถานะร่วมของโหมดสาธิตบนโฮสต์แบบ serverless
 *
 * บน Vercel หน้าเว็บ (รวม Server Action) กับ Route Handler ถูกแยกเป็นคนละ function และแต่ละ instance
 * มีหน่วยความจำกับ /tmp ของตัวเอง ที่เก็บข้อมูล local ซึ่งออกแบบมาสำหรับ process เดียวจึงเห็นข้อมูลไม่ตรงกัน
 * (เช่น สร้างเอกสารจากหน้าเว็บแล้ว route ที่ออก PDF หาเอกสารไม่พบ)
 *
 * ไฟล์นี้ให้ที่เก็บ blob แบบมีรุ่น (version) บนช่องทางที่ทุก instance เข้าถึงร่วมกันได้ เพื่อให้ LocalStorageAdapter
 * และ LocalDriveAdapter เผยแพร่/ดึงสถานะล่าสุดระหว่างกัน
 *
 * ขอบเขต: ใช้กับ Demo Data เท่านั้น ไม่ใช่ฐานข้อมูลของระบบจริง (ระบบจริงใช้ Google Sheets + Google Drive)
 *   - ช่องทางที่ใช้บน Vercel คือ Runtime Cache ซึ่งเป็น cache: ค่าหายได้ทุกเมื่อ และไคลเอนต์ของมัน
 *     “ล้มเหลวแบบเงียบ” (อ่านไม่สำเร็จ = null, เขียนไม่สำเร็จ = ไม่แจ้ง) การเขียนทุกครั้งจึงอ่านกลับมายืนยัน
 *   - ไม่มี compare-and-set: การเขียนพร้อมกันจากหลาย instance อาจทับกันได้ ผู้เรียกลดโอกาสด้วยการตรวจรุ่นก่อนเขียน
 */
import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { getCache } from '@vercel/functions';

/** ช่องทางเก็บค่าข้อความที่ทุก instance เข้าถึงร่วมกันได้ — ค่าที่ไม่มี หมดอายุ หรืออ่านไม่สำเร็จ ให้คืน null */
export interface SharedStateChannel {
  /** ชื่อที่ใช้ในรายงานสถานะระบบ */
  readonly label: string;
  /** false เมื่อค่าที่เขียนอยู่ได้เฉพาะใน process นี้ (instance อื่นไม่เห็น) — ใช้รายงานสถานะตามจริง */
  isShared(): boolean;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface BlobPointer {
  /** รหัสรุ่นของ blob (เปลี่ยนทุกครั้งที่เขียน) */
  readonly version: string;
  readonly chunks: number;
  /** ขนาดก่อนบีบอัด (ไบต์) */
  readonly bytes: number;
  /** sha256 ของเนื้อหาก่อนบีบอัด */
  readonly sha256: string;
}

export class SharedStateError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'SharedStateError';
  }
}

/** จำนวนอักขระ base64 ต่อชิ้น — เล็กกว่าขีดจำกัดขนาดรายการของ cache ทั่วไปมาก */
const CHUNK_CHARS = 240_000;
const VERIFY_ATTEMPTS = 3;
const VERIFY_DELAY_MS = 60;

const pointerKey = (name: string) => `pointer:${name}`;
const chunkKey = (name: string, version: string, index: number) => `chunk:${name}:${version}:${index}`;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsePointer(raw: string | null): BlobPointer | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<BlobPointer>;
    if (
      typeof value.version === 'string' &&
      typeof value.sha256 === 'string' &&
      Number.isInteger(value.chunks) &&
      (value.chunks as number) > 0 &&
      Number.isInteger(value.bytes)
    ) {
      return {
        version: value.version,
        chunks: value.chunks as number,
        bytes: value.bytes as number,
        sha256: value.sha256,
      };
    }
  } catch {
    // ค่าที่อ่านไม่ออกถือว่าไม่มี
  }
  return null;
}

export class SharedBlobStore {
  constructor(readonly channel: SharedStateChannel) {}

  /** ตัวชี้รุ่นล่าสุดของ blob — null เมื่อยังไม่มี หมดอายุ หรืออ่านไม่สำเร็จ */
  async head(name: string): Promise<BlobPointer | null> {
    return parsePointer(await this.channel.get(pointerKey(name)));
  }

  /** เนื้อหาของรุ่นที่ตัวชี้ระบุ — null เมื่อชิ้นส่วนใดหายไปหรือเนื้อหาไม่ตรงกับ checksum */
  async read(name: string, pointer: BlobPointer): Promise<Uint8Array | null> {
    const parts = await Promise.all(
      Array.from({ length: pointer.chunks }, (_, index) => this.channel.get(chunkKey(name, pointer.version, index))),
    );
    if (parts.some((part) => part === null)) return null;
    try {
      const payload = gunzipSync(Buffer.from(parts.join(''), 'base64'));
      if (payload.byteLength !== pointer.bytes) return null;
      if (createHash('sha256').update(payload).digest('hex') !== pointer.sha256) return null;
      return new Uint8Array(payload);
    } catch {
      return null;
    }
  }

  /**
   * เขียน blob รุ่นใหม่: เขียนชิ้นส่วน → อ่านกลับยืนยัน → ย้ายตัวชี้ → อ่านตัวชี้กลับยืนยัน
   * โยน SharedStateError เมื่อยืนยันไม่ได้ (ผู้เรียกต้องไม่รายงานว่าบันทึกสำเร็จ)
   */
  async write(name: string, payload: Uint8Array): Promise<BlobPointer> {
    const encoded = gzipSync(payload).toString('base64');
    const pieces: string[] = [];
    for (let offset = 0; offset < encoded.length; offset += CHUNK_CHARS) {
      pieces.push(encoded.slice(offset, offset + CHUNK_CHARS));
    }
    const pointer: BlobPointer = {
      version: randomUUID(),
      chunks: pieces.length,
      bytes: payload.byteLength,
      sha256: createHash('sha256').update(payload).digest('hex'),
    };
    await Promise.all(
      pieces.map((piece, index) => this.confirmedSet(chunkKey(name, pointer.version, index), piece)),
    );
    await this.confirmedSet(pointerKey(name), JSON.stringify(pointer));
    return pointer;
  }

  private async confirmedSet(key: string, value: string): Promise<void> {
    for (let attempt = 1; attempt <= VERIFY_ATTEMPTS; attempt += 1) {
      try {
        await this.channel.set(key, value);
        if ((await this.channel.get(key)) === value) return;
      } catch (error) {
        if (attempt === VERIFY_ATTEMPTS) {
          throw new SharedStateError(`shared state write failed (${this.channel.label})`, { cause: error });
        }
      }
      if (attempt < VERIFY_ATTEMPTS) await delay(VERIFY_DELAY_MS * attempt);
    }
    throw new SharedStateError(`shared state write could not be confirmed (${this.channel.label})`);
  }
}

/** อายุของข้อมูลสาธิตในที่เก็บร่วม นับจากการเขียนครั้งล่าสุดของแต่ละรายการ */
export const SHARED_STATE_TTL_SECONDS = 24 * 60 * 60;

const REQUEST_CONTEXT = Symbol.for('@vercel/request-context');

/**
 * true เมื่อคำขอปัจจุบันเข้าถึง Runtime Cache ของ Vercel ได้จริง
 * (นอก Vercel ไลบรารีจะใช้ตัวสำรองในหน่วยความจำของ process ซึ่ง instance อื่นไม่เห็น)
 */
export function isVercelRuntimeCacheAvailable(): boolean {
  const holder = (globalThis as Record<symbol, unknown>)[REQUEST_CONTEXT] as
    | { get?: () => { cache?: unknown } | undefined }
    | undefined;
  if (holder?.get?.()?.cache) return true;
  return Boolean(process.env.RUNTIME_CACHE_ENDPOINT && process.env.RUNTIME_CACHE_HEADERS);
}

/**
 * ช่องทางบน Vercel Runtime Cache — แยกพื้นที่ตาม deployment เพื่อให้ทุก deployment เริ่มจากข้อมูลสาธิตชุดใหม่
 * และไม่อ่านข้อมูลที่เขียนด้วยโครงสร้างของรุ่นก่อนหน้า
 */
export function createVercelRuntimeCacheChannel(scope: string): SharedStateChannel {
  const cache = getCache({
    namespace: `tuns-demo-${createHash('sha256').update(scope).digest('hex').slice(0, 16)}`,
    // ค่าเริ่มต้นของไลบรารีเป็น hash 32 บิต ซึ่งคีย์ต่างกันชนกันได้ — ใช้ sha256 แทน
    keyHashFunction: (key) => createHash('sha256').update(key).digest('hex'),
  });
  return {
    label: 'Vercel Runtime Cache',
    isShared: isVercelRuntimeCacheAvailable,
    async get(key) {
      const value = await cache.get(key);
      return typeof value === 'string' ? value : null;
    },
    async set(key, value) {
      await cache.set(key, value, { ttl: SHARED_STATE_TTL_SECONDS, name: 'tuns-demo-state' });
    },
  };
}
