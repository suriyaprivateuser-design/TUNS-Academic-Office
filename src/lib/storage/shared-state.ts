/**
 * สถานะร่วมของโหมดสาธิตบนโฮสต์แบบ serverless
 *
 * บน Vercel หน้าเว็บ (รวม Server Action) กับ Route Handler ถูกแยกเป็นคนละ function และแต่ละ instance
 * มีหน่วยความจำกับ /tmp ของตัวเอง ที่เก็บข้อมูล local ซึ่งออกแบบมาสำหรับ process เดียวจึงเห็นข้อมูลไม่ตรงกัน
 * (เช่น สร้างเอกสารจากหน้าเว็บแล้ว route ที่ออก PDF หาเอกสารไม่พบ)
 *
 * ไฟล์นี้ให้ที่เก็บ blob บนช่องทางที่ทุก instance เข้าถึงร่วมกันได้ ส่วนการจัดลำดับรุ่นและการดึง/เผยแพร่
 * อยู่ใน shared-snapshot.ts
 *
 * ขอบเขต: ใช้กับ Demo Data เท่านั้น ไม่ใช่ฐานข้อมูลของระบบจริง (ระบบจริงใช้ Google Sheets + Google Drive)
 *
 * ช่องทางที่ใช้บน Vercel คือ Runtime Cache ซึ่งเป็น cache ไม่ใช่ฐานข้อมูล สิ่งที่ต้องรับมือ:
 *   - ค่าหายได้ทุกเมื่อ และไคลเอนต์ “ล้มเหลวแบบเงียบ” (อ่านไม่สำเร็จ = null, เขียนไม่สำเร็จ = ไม่แจ้ง)
 *   - การอ่านคีย์ที่ถูกเขียนทับอาจได้ค่าก่อนหน้าอยู่หลายวินาที (วัดบน Vercel ได้ถึงราว 3.5 วินาที)
 *     และ instance ที่เคยอ่านคีย์หนึ่งแล้ว “ไม่พบ” อาจยังอ่านไม่พบต่ออีกหลายวินาทีหลังคีย์นั้นถูกเขียน
 *     ส่วนคีย์ที่เพิ่งถูกเขียนครั้งแรกและผู้อ่านยังไม่เคยอ่านมาก่อน อ่านเห็นได้ทันที
 *   - ไม่มี compare-and-set
 * จึงออกแบบให้ (1) เนื้อหาทุกรุ่นอยู่ในคีย์ที่เขียนครั้งเดียว ไม่ถูกเขียนทับ (2) มีคีย์เดียวที่ถูกเขียนทับคือตัวชี้
 * ซึ่งมีเลขลำดับ (stamp) ให้ผู้อ่านรู้ว่าค่าที่อ่านได้เก่ากว่าที่ตนมีหรือไม่ (3) การเขียนทุกครั้งอ่านกลับมายืนยัน
 * (4) ทุกรุ่นมี “บันทึกของรุ่น” ในคีย์ที่เขียนครั้งเดียว ให้ instance ที่รู้ว่าต้องการรุ่นใดไปรับรุ่นนั้นได้ตรง ๆ
 * โดยไม่ต้องรอให้ตัวชี้อ่านได้ค่าใหม่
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

/** เนื้อหาหนึ่งรุ่นของ blob — ชิ้นส่วนของรุ่นอยู่ในคีย์ที่เขียนครั้งเดียว */
export interface BlobRef {
  /** รหัสรุ่น (ไม่ซ้ำกันทุกครั้งที่เขียน) */
  readonly version: string;
  readonly chunks: number;
  /** ขนาดก่อนบีบอัด (ไบต์) */
  readonly bytes: number;
  /** sha256 ของเนื้อหาก่อนบีบอัด */
  readonly sha256: string;
}

/** ตัวชี้รุ่นล่าสุดของ blob */
export interface BlobPointer extends BlobRef {
  /** เลขลำดับของรุ่น — มากกว่าคือใหม่กว่า (เวลาเป็น ms ที่ไม่ย้อนกลับ) */
  readonly stamp: number;
  /**
   * รหัสรุ่นก่อนหน้าที่รุ่นนี้ต่อยอดมา (ใกล้สุดก่อน) — ใช้แยก “รุ่นที่ต่อจากของเรา”
   * ออกจาก “รุ่นที่ instance อื่นเผยแพร่พร้อมกันโดยไม่เห็นของเรา”
   */
  readonly lineage: readonly string[];
}

export class SharedStateError extends Error {
  /**
   * true = คำสั่งเขียนตัวชี้ถูกส่งไปแล้วแต่ยืนยันผลไม่ได้: รุ่นใหม่อาจปรากฏต่อ instance อื่นภายหลัง
   * (ผู้เรียกต้องไม่บอกผู้ใช้ว่า “ยังไม่ได้บันทึก” เพราะการทำรายการซ้ำอาจได้ข้อมูลซ้ำ)
   */
  readonly ambiguous: boolean;

  constructor(message: string, options?: { cause?: unknown; ambiguous?: boolean }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'SharedStateError';
    this.ambiguous = options?.ambiguous === true;
  }
}

/** เหตุการณ์สำหรับวินิจฉัยพฤติกรรมของที่เก็บร่วม (ไม่มีข้อมูลของผู้ใช้) */
export type SharedStateEventSink = (
  event: string,
  data: Record<string, string | number | boolean | null>,
) => void;

export interface BlobStoreOptions {
  /** ระยะรอก่อนอ่านกลับแต่ละรอบ (ms) — รอบแรกต้องเป็น 0 */
  confirmDelaysMs?: readonly number[];
  /** รอบที่เขียนซ้ำเมื่อยังอ่านไม่เห็น เผื่อการเขียนครั้งก่อนถูกทิ้ง */
  rewriteRounds?: readonly number[];
  /** รอบ (นับจาก 0) ที่เลิกรอ เมื่อผู้เรียกยอมรับการเขียนที่ยังอ่านกลับได้ “ไม่มีค่า” (ดู `point`) */
  missingOkRound?: number;
  onEvent?: SharedStateEventSink;
}

/** จำนวนอักขระ base64 ต่อชิ้น — เล็กกว่าขีดจำกัดขนาดรายการของ cache ทั่วไปมาก */
const CHUNK_CHARS = 240_000;
/** รวมประมาณ 3.9 วินาที — นานกว่าเวลาที่ผู้เขียนเคยต้องรอกว่าจะอ่านเห็นตัวชี้ของตัวเอง (วัดได้ไม่เกิน 0.3 วินาที) */
const CONFIRM_DELAYS_MS = [0, 40, 80, 160, 320, 640, 1_200, 1_500];
const REWRITE_ROUNDS = [3, 5];
/** หลังรอบนี้ (ราว 0.3 วินาที และเขียนซ้ำแล้วหนึ่งครั้ง) */
const MISSING_OK_ROUND = 3;
const NOTE_ATTEMPTS = 2;
const MAX_LINEAGE = 64;

const pointerKey = (name: string) => `pointer:${name}`;
const chunkKey = (name: string, version: string, index: number) => `chunk:${name}:${version}:${index}`;
const noteKey = (name: string, label: string) => `note:${name}:${label}`;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** ข้อความสั้นของข้อผิดพลาดสำหรับบันทึกวินิจฉัย (ข้อผิดพลาดของไคลเอนต์ cache ไม่มีข้อมูลของผู้ใช้) */
function describeError(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.slice(0, 160);
}

function isBlobRef(value: Partial<BlobRef>): value is BlobRef {
  return (
    typeof value.version === 'string' &&
    value.version.length > 0 &&
    typeof value.sha256 === 'string' &&
    Number.isInteger(value.chunks) &&
    (value.chunks as number) > 0 &&
    Number.isInteger(value.bytes) &&
    (value.bytes as number) >= 0
  );
}

function parsePointer(raw: string | null): BlobPointer | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<BlobRef> & { stamp?: unknown; lineage?: unknown };
    const { stamp, lineage } = value;
    if (!isBlobRef(value) || typeof stamp !== 'number' || !Number.isSafeInteger(stamp) || stamp <= 0) return null;
    return {
      version: value.version,
      chunks: value.chunks,
      bytes: value.bytes,
      sha256: value.sha256,
      stamp,
      lineage: Array.isArray(lineage)
        ? lineage.filter((entry): entry is string => typeof entry === 'string').slice(0, MAX_LINEAGE)
        : [],
    };
  } catch {
    // ค่าที่อ่านไม่ออกถือว่าไม่มี
    return null;
  }
}

/** true เมื่อ a เป็นรุ่นที่ใหม่กว่า b (stamp เท่ากันตัดสินด้วยรหัสรุ่น เพื่อให้ทุก instance เลือกตรงกัน) */
export function isNewerPointer(a: BlobPointer, b: BlobPointer | null): boolean {
  if (b === null) return true;
  return a.stamp > b.stamp || (a.stamp === b.stamp && a.version > b.version);
}

export interface BlobStoreStats {
  /** จำนวนการเขียนที่ยืนยันได้ */
  confirmed: number;
  /** จำนวนการเขียนที่อ่านกลับครั้งแรกยังไม่เห็น (ต้องรอ) */
  delayed: number;
  /** เวลารอนานที่สุดกว่าจะอ่านเห็นค่าที่เขียน (ms) */
  slowestConfirmMs: number;
  /** จำนวนการเขียนที่ยืนยันไม่ได้ */
  failed: number;
  /** จำนวนการเขียนตัวชี้ครั้งแรกที่ยอมรับทั้งที่ยังอ่านกลับไม่เห็น */
  unverified: number;
}

export interface PointOptions {
  /**
   * true = ถ้า instance นี้ยังไม่เคยอ่านตัวชี้นี้ได้ค่าใดเลย และอ่านกลับได้ “ไม่มีค่า” ทุกครั้ง ให้ถือว่าเขียนแล้ว
   * โดยไม่รอจนครบเวลา (ผลลัพธ์บอกว่า `verified: false`)
   *
   * instance ที่อ่านตัวชี้แล้วไม่พบ (เช่น instance แรกหลัง deploy) มักยังอ่านไม่พบต่ออีกหลายวินาทีทั้งที่เขียนแล้ว
   * และ instance อื่นอ่านเห็นแล้ว — ผู้เรียกต้องมีหลักฐานอื่นว่าที่เก็บรับการเขียนอยู่ (เช่น คีย์อื่นที่เพิ่งเขียนและอ่านกลับได้)
   * เมื่อ instance เคยอ่านตัวชี้ได้ค่าแล้ว การอ่านไม่พบถือเป็นความผิดปกติเสมอ
   */
  missingOk?: boolean;
}

export interface PointResult {
  /** ตัวชี้ที่อ่านเห็น (ของผู้เรียกเอง หรือรุ่นที่ใหม่กว่าของ instance อื่น) — เมื่อ `verified` เป็น false คือตัวชี้ที่เขียน */
  seen: BlobPointer;
  /** false = เขียนแล้วแต่ยังอ่านกลับไม่เห็น (ดู `PointOptions.missingOk`) */
  verified: boolean;
}

export class SharedBlobStore {
  readonly stats: BlobStoreStats = { confirmed: 0, delayed: 0, slowestConfirmMs: 0, failed: 0, unverified: 0 };
  private readonly confirmDelaysMs: readonly number[];
  private readonly rewriteRounds: ReadonlySet<number>;
  private readonly missingOkRound: number;
  private readonly onEvent: SharedStateEventSink | undefined;
  /** คีย์ตัวชี้ที่ instance นี้เคยอ่านได้ค่า (อ่านได้จริง — หลังจากนั้นการอ่านไม่พบถือเป็นความผิดปกติ) */
  private readonly readable = new Set<string>();

  constructor(
    readonly channel: SharedStateChannel,
    options: BlobStoreOptions = {},
  ) {
    this.confirmDelaysMs = options.confirmDelaysMs ?? CONFIRM_DELAYS_MS;
    this.rewriteRounds = new Set(options.rewriteRounds ?? REWRITE_ROUNDS);
    this.missingOkRound = options.missingOkRound ?? MISSING_OK_ROUND;
    this.onEvent = options.onEvent;
  }

  /** ตัวชี้ที่อ่านได้ของ blob — null เมื่อยังไม่มี หมดอายุ หรืออ่านไม่สำเร็จ (อาจเป็นค่าก่อนหน้าของตัวชี้ได้) */
  async head(name: string): Promise<BlobPointer | null> {
    const key = pointerKey(name);
    const raw = await this.channel.get(key);
    if (raw !== null) this.readable.add(key);
    return parsePointer(raw);
  }

  /** เนื้อหาของรุ่นที่ระบุ — null เมื่อชิ้นส่วนใดยังอ่านไม่เห็น/หายไป หรือเนื้อหาไม่ตรงกับ checksum */
  async read(name: string, ref: BlobRef): Promise<Uint8Array | null> {
    const parts = await Promise.all(
      Array.from({ length: ref.chunks }, (_, index) => this.channel.get(chunkKey(name, ref.version, index))),
    );
    if (parts.some((part) => part === null)) return null;
    try {
      const payload = gunzipSync(Buffer.from(parts.join(''), 'base64'));
      if (payload.byteLength !== ref.bytes) return null;
      if (createHash('sha256').update(payload).digest('hex') !== ref.sha256) return null;
      return new Uint8Array(payload);
    } catch {
      return null;
    }
  }

  /**
   * เก็บเนื้อหาเป็นรุ่นใหม่ (ยังไม่ย้ายตัวชี้) — ทุกชิ้นถูกอ่านกลับมายืนยัน
   * โยน SharedStateError เมื่อยืนยันไม่ได้ (ผู้เรียกต้องไม่รายงานว่าบันทึกสำเร็จ)
   */
  async put(name: string, payload: Uint8Array): Promise<BlobRef> {
    const encoded = gzipSync(payload).toString('base64');
    const pieces: string[] = [];
    for (let offset = 0; offset < encoded.length; offset += CHUNK_CHARS) {
      pieces.push(encoded.slice(offset, offset + CHUNK_CHARS));
    }
    const ref: BlobRef = {
      version: randomUUID(),
      chunks: pieces.length,
      bytes: payload.byteLength,
      sha256: createHash('sha256').update(payload).digest('hex'),
    };
    await Promise.all(
      pieces.map((piece, index) =>
        this.confirmedSet('chunk', chunkKey(name, ref.version, index), piece, (seen) => seen === piece, false),
      ),
    );
    return ref;
  }

  /**
   * ย้ายตัวชี้ไปยังรุ่นที่ระบุ แล้วรอจนอ่านเห็นตัวชี้รุ่นนี้ หรือรุ่นที่ใหม่กว่าซึ่ง instance อื่นเพิ่งเผยแพร่
   * คืนตัวชี้ที่อ่านเห็น (ผู้เรียกตรวจเองว่าเป็นของตนหรือของ instance อื่น)
   * ระหว่างรอ การอ่านอาจได้ตัวชี้ก่อนหน้า ซึ่งไม่นับเป็นความล้มเหลว
   */
  async point(name: string, pointer: BlobPointer, options: PointOptions = {}): Promise<PointResult> {
    const key = pointerKey(name);
    const result = await this.confirmedSet(
      'pointer',
      key,
      JSON.stringify(pointer),
      (raw) => {
        const current = parsePointer(raw);
        return current !== null && (current.version === pointer.version || isNewerPointer(current, pointer));
      },
      options.missingOk === true && !this.readable.has(key),
    );
    return { seen: parsePointer(result.seen) as BlobPointer, verified: result.verified };
  }

  /**
   * บันทึกของรุ่น: เก็บตัวชี้ของรุ่นไว้ในคีย์ที่เขียนครั้งเดียว (เช่น ตาม stamp หรือตามรุ่นที่ต่อยอดมา)
   * เป็นข้อมูลเสริมเท่านั้น — เขียนไม่สำเร็จไม่ถือว่าการเผยแพร่ล้มเหลว
   * คืนตัวชี้ที่อ่านกลับได้จากคีย์นั้น (ของ instance อื่นถ้าถูกเขียนพร้อมกัน) หรือ null เมื่ออ่านกลับไม่เห็น
   */
  async note(name: string, label: string, pointer: BlobPointer): Promise<BlobPointer | null> {
    const key = noteKey(name, label);
    const value = JSON.stringify(pointer);
    let seen: BlobPointer | null = null;
    try {
      for (let attempt = 0; attempt < NOTE_ATTEMPTS && seen === null; attempt += 1) {
        await this.channel.set(key, value);
        seen = parsePointer(await this.channel.get(key));
      }
    } catch {
      // ช่องทางที่โยนข้อผิดพลาด: ถือว่าไม่มีบันทึก
      return null;
    }
    return seen;
  }

  /** ตัวชี้ในบันทึกของรุ่น — null เมื่อไม่มี หมดอายุ หรืออ่านไม่สำเร็จ */
  async noted(name: string, label: string): Promise<BlobPointer | null> {
    try {
      return parsePointer(await this.channel.get(noteKey(name, label)));
    } catch {
      return null;
    }
  }

  /** เขียนค่า แล้วอ่านกลับจนกว่าจะเห็นค่าที่ยอมรับได้ — คืนค่าที่อ่านเห็น */
  private async confirmedSet(
    kind: 'chunk' | 'pointer',
    key: string,
    value: string,
    accepted: (seen: string | null) => boolean,
    missingOk: boolean,
  ): Promise<{ seen: string; verified: boolean }> {
    const startedAt = Date.now();
    let failure: unknown;
    /** เคยอ่านกลับได้ค่าใดค่าหนึ่ง (แม้ไม่ใช่ค่าที่ยอมรับ) — ถ้าเคย แปลว่าคีย์นี้อ่านได้จริง ต้องรอจนเห็นค่าที่เขียน */
    let sawValue = false;
    for (let round = 0; round < this.confirmDelaysMs.length; round += 1) {
      const wait = this.confirmDelaysMs[round] as number;
      if (wait > 0) await delay(wait);
      try {
        if (round === 0) await this.channel.set(key, value);
        let seen = await this.channel.get(key);
        // เขียนซ้ำเฉพาะเมื่อยังอ่านไม่เห็น: การเขียนครั้งก่อนอาจถูกทิ้ง หรือถูกค่าที่เก่ากว่าเขียนทับ
        if (!accepted(seen) && this.rewriteRounds.has(round)) {
          if (seen !== null) sawValue = true;
          await this.channel.set(key, value);
          seen = await this.channel.get(key);
        }
        if (seen !== null) {
          sawValue = true;
          if (kind === 'pointer') this.readable.add(key);
        }
        if (seen !== null && accepted(seen)) {
          this.stats.confirmed += 1;
          if (round > 0) {
            const waitedMs = Date.now() - startedAt;
            this.stats.delayed += 1;
            this.stats.slowestConfirmMs = Math.max(this.stats.slowestConfirmMs, waitedMs);
            this.onEvent?.('confirm-delayed', { kind, rounds: round + 1, waitedMs, chars: value.length });
          }
          return { seen, verified: true };
        }
        if (missingOk && !sawValue && round >= this.missingOkRound) {
          this.stats.unverified += 1;
          this.onEvent?.('confirm-unverified', {
            kind,
            rounds: round + 1,
            waitedMs: Date.now() - startedAt,
            chars: value.length,
          });
          return { seen: value, verified: false };
        }
      } catch (error) {
        failure = error;
      }
    }
    this.stats.failed += 1;
    this.onEvent?.('confirm-failed', {
      kind,
      waitedMs: Date.now() - startedAt,
      chars: value.length,
      error: failure === undefined ? null : describeError(failure),
    });
    throw new SharedStateError(`shared state write could not be confirmed (${this.channel.label})`, {
      cause: failure,
      // ชิ้นส่วนที่ยืนยันไม่ได้ยังไม่มีตัวชี้ใดชี้ถึง จึงไม่มีใครเห็น — ตัวชี้ที่ยืนยันไม่ได้อาจถูกเขียนไปแล้ว
      ambiguous: kind === 'pointer',
    });
  }
}

/** อายุของข้อมูลสาธิตในที่เก็บร่วม นับจากการเขียนของแต่ละรายการ */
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

/** การเรียก cache ที่นานกว่านี้ถูกบันทึกเป็นเหตุการณ์ `channel-slow` */
const SLOW_CALL_MS = 250;
/** สรุปเวลาของการเรียก cache ทุกกี่ครั้ง (เหตุการณ์ `channel-stats`) */
const STATS_EVERY_CALLS = 200;
/** หลังจำนวนนี้ ข้อผิดพลาดของ cache ถูกบันทึกเพียงบางครั้ง เพื่อไม่ให้ log ท่วมเมื่อ cache ใช้ไม่ได้ */
const ERRORS_LOGGED_IN_FULL = 20;

/**
 * ช่องทางบน Vercel Runtime Cache — แยกพื้นที่ตาม deployment เพื่อให้ทุก deployment เริ่มจากข้อมูลสาธิตชุดใหม่
 * และไม่อ่านข้อมูลที่เขียนด้วยโครงสร้างของรุ่นก่อนหน้า
 *
 * ข้อผิดพลาดของ cache ไม่ถูกโยนต่อ (อ่านไม่สำเร็จ = null, เขียนไม่สำเร็จ = ไม่มีผล) เหมือนพฤติกรรมของไคลเอนต์เอง
 * ผู้เรียกจึงต้องอ่านกลับมายืนยันทุกครั้งที่เขียน — `onEvent` รับตัวเลขเวลาและข้อผิดพลาดไว้วินิจฉัย
 */
export function createVercelRuntimeCacheChannel(
  scope: string,
  onEvent?: SharedStateEventSink,
): SharedStateChannel {
  const cache = getCache({
    namespace: `tuns-demo-${createHash('sha256').update(scope).digest('hex').slice(0, 16)}`,
    // ค่าเริ่มต้นของไลบรารีเป็น hash 32 บิต ซึ่งคีย์ต่างกันชนกันได้ — ใช้ sha256 แทน
    keyHashFunction: (key) => createHash('sha256').update(key).digest('hex'),
  });
  const totals = {
    calls: 0,
    gets: 0,
    sets: 0,
    misses: 0,
    errors: 0,
    getMs: 0,
    setMs: 0,
    slowestGetMs: 0,
    slowestSetMs: 0,
  };

  function record(op: 'get' | 'set', key: string, startedAt: number, error: unknown): void {
    const ms = Date.now() - startedAt;
    // ส่วนแรกของคีย์บอกชนิด (pointer หรือ chunk) — ไม่บันทึกคีย์เต็ม
    const kind = key.split(':', 1)[0] ?? '';
    totals.calls += 1;
    if (op === 'get') {
      totals.gets += 1;
      totals.getMs += ms;
      totals.slowestGetMs = Math.max(totals.slowestGetMs, ms);
    } else {
      totals.sets += 1;
      totals.setMs += ms;
      totals.slowestSetMs = Math.max(totals.slowestSetMs, ms);
    }
    if (error !== undefined) {
      totals.errors += 1;
      if (totals.errors <= ERRORS_LOGGED_IN_FULL || totals.errors % 50 === 0) {
        onEvent?.('channel-error', { op, kind, ms, errors: totals.errors, error: describeError(error) });
      }
    } else if (ms >= SLOW_CALL_MS) {
      onEvent?.('channel-slow', { op, kind, ms });
    }
    if (totals.calls % STATS_EVERY_CALLS === 0) onEvent?.('channel-stats', { ...totals });
  }

  return {
    label: 'Vercel Runtime Cache',
    isShared: isVercelRuntimeCacheAvailable,
    async get(key) {
      const startedAt = Date.now();
      try {
        const value = await cache.get(key);
        record('get', key, startedAt, undefined);
        if (typeof value === 'string') return value;
        totals.misses += 1;
        return null;
      } catch (error) {
        record('get', key, startedAt, error);
        return null;
      }
    },
    async set(key, value) {
      const startedAt = Date.now();
      try {
        await cache.set(key, value, { ttl: SHARED_STATE_TTL_SECONDS, name: 'tuns-demo-state' });
        record('set', key, startedAt, undefined);
      } catch (error) {
        record('set', key, startedAt, error);
      }
    },
  };
}
