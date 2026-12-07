import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  SharedBlobStore,
  SharedStateError,
  isNewerPointer,
  type BlobPointer,
} from '@/lib/storage/shared-state';
import { FAST_BLOB_OPTIONS, MemoryChannel } from '../fakes/shared-channel';

const text = (value: string) => new TextEncoder().encode(value);

function store(channel = new MemoryChannel()) {
  const events: string[] = [];
  const blobs = new SharedBlobStore(channel, { ...FAST_BLOB_OPTIONS, onEvent: (event) => events.push(event) });
  return { channel, blobs, events };
}

/** เก็บเนื้อหาแล้วย้ายตัวชี้ไปยังรุ่นนั้น */
async function publish(blobs: SharedBlobStore, name: string, value: string, stamp: number, lineage: string[] = []) {
  const ref = await blobs.put(name, text(value));
  const pointer: BlobPointer = { ...ref, stamp, lineage };
  await blobs.point(name, pointer);
  return pointer;
}

describe('SharedBlobStore', () => {
  it('has no pointer before anything is written', async () => {
    const { blobs } = store();
    expect(await blobs.head('snapshot')).toBeNull();
  });

  it('stores a version and reads the same bytes back', async () => {
    const { blobs } = store();
    const payload = text(JSON.stringify({ ชื่อ: 'ข้อมูลสาธิต', rows: Array.from({ length: 500 }, (_, i) => `แถวที่ ${i}`) }));

    const ref = await blobs.put('snapshot', payload);
    expect(ref).toMatchObject({ chunks: 1, bytes: payload.byteLength });
    expect(await blobs.read('snapshot', ref)).toEqual(payload);
    // เก็บเนื้อหาอย่างเดียวยังไม่ย้ายตัวชี้
    expect(await blobs.head('snapshot')).toBeNull();
  });

  it('splits a large blob into pieces and puts them back together', async () => {
    const { blobs, channel } = store();
    // ข้อมูลสุ่มบีบอัดไม่ได้ จึงต้องใช้หลายชิ้น
    const payload = new Uint8Array(randomBytes(900_000));

    const ref = await blobs.put('drive-file:1', payload);
    expect(ref.chunks).toBeGreaterThan(3);
    expect(channel.chunkKeys('drive-file:1')).toHaveLength(ref.chunks);
    expect(Buffer.from((await blobs.read('drive-file:1', ref)) as Uint8Array).equals(Buffer.from(payload))).toBe(true);
  });

  it('moves the pointer to a version and reports the pointer readers can see', async () => {
    const { blobs } = store();
    const ref = await blobs.put('snapshot', text('one'));
    const pointer: BlobPointer = { ...ref, stamp: 100, lineage: ['parent'] };

    expect(await blobs.point('snapshot', pointer)).toEqual({ seen: pointer, verified: true });
    expect(await blobs.head('snapshot')).toEqual(pointer);
  });

  it('keeps every version readable after the pointer has moved on', async () => {
    const { blobs } = store();
    const first = await publish(blobs, 'snapshot', 'one', 100);
    const second = await publish(blobs, 'snapshot', 'two', 101, [first.version]);
    expect((await blobs.head('snapshot'))?.version).toBe(second.version);
    // instance ที่กำลังอ่านรุ่นเก่าอยู่ไม่เจอข้อมูลครึ่ง ๆ กลาง ๆ
    expect(await blobs.read('snapshot', first)).toEqual(text('one'));
  });

  it('treats a missing or damaged piece as “no data”, not as partial data', async () => {
    const { blobs, channel } = store();
    const ref = await blobs.put('drive-file:2', new Uint8Array(randomBytes(600_000)));
    const [firstChunk, secondChunk] = channel.chunkKeys('drive-file:2');

    const saved = channel.values.get(secondChunk as string) as string;
    channel.values.delete(secondChunk as string);
    expect(await blobs.read('drive-file:2', ref)).toBeNull();

    channel.values.set(secondChunk as string, saved);
    const original = channel.values.get(firstChunk as string) as string;
    channel.values.set(firstChunk as string, `${original.slice(0, 100)}AAAA${original.slice(104)}`);
    expect(await blobs.read('drive-file:2', ref)).toBeNull();
  });

  it('does not report success when the channel silently drops the write', async () => {
    const { blobs, channel, events } = store();
    channel.dropWrites = Number.POSITIVE_INFINITY;
    await expect(blobs.put('snapshot', text('lost'))).rejects.toBeInstanceOf(SharedStateError);
    await expect(
      blobs.point('snapshot', { version: 'v', chunks: 1, bytes: 4, sha256: 'x', stamp: 5, lineage: [] }),
    ).rejects.toBeInstanceOf(SharedStateError);
    channel.dropWrites = 0;
    expect(await blobs.head('snapshot')).toBeNull();
    expect(events.filter((event) => event === 'confirm-failed')).toHaveLength(2);
    expect(blobs.stats.failed).toBe(2);
  });

  it('writes again when the first write was dropped', async () => {
    const { blobs, channel } = store();
    channel.dropWrites = 1;
    const ref = await blobs.put('snapshot', text('kept'));
    expect(await blobs.read('snapshot', ref)).toEqual(text('kept'));
  });

  it('waits for a value that takes a moment to become readable', async () => {
    const { blobs, channel, events } = store();
    channel.lagMs = 12;
    const pointer = await publish(blobs, 'snapshot', 'slow', 100);
    expect(await blobs.head('snapshot')).toEqual(pointer);
    expect(blobs.stats.delayed).toBeGreaterThanOrEqual(2);
    expect(blobs.stats.slowestConfirmMs).toBeGreaterThanOrEqual(10);
    expect(events).toContain('confirm-delayed');
    // ค่าที่กระจายช้าไม่ถูกเขียนซ้ำโดยไม่จำเป็น
    expect(channel.publishedVersions('snapshot')).toBe(1);
  });

  it('keeps waiting while readers still get the previous pointer', async () => {
    const { blobs, channel } = store();
    const first = await publish(blobs, 'snapshot', 'one', 100);

    // หลังย้ายตัวชี้ ผู้อ่านยังได้ตัวชี้ก่อนหน้าอยู่สองรอบ
    let staleReads = 2;
    let fresh: BlobPointer | null = null;
    channel.beforeGet = (key) => {
      if (key !== 'pointer:snapshot') return;
      if (staleReads > 0) {
        staleReads -= 1;
        fresh ??= channel.pointer('snapshot');
        channel.forcePointer('snapshot', first);
      } else if (fresh) {
        channel.forcePointer('snapshot', fresh);
      }
    };
    const second = await publish(blobs, 'snapshot', 'two', 101, [first.version]);
    channel.beforeGet = null;
    expect(staleReads).toBe(0);
    expect((await blobs.head('snapshot'))?.version).toBe(second.version);
  });

  it('writes its pointer again when an older pointer has replaced it', async () => {
    const { blobs, channel } = store();
    const first = await publish(blobs, 'snapshot', 'one', 100);
    const ref = await blobs.put('snapshot', text('two'));
    const second: BlobPointer = { ...ref, stamp: 101, lineage: [first.version] };

    // การเขียนของ instance อื่นที่เก่ากว่ามาถึงทีหลัง แล้วทับตัวชี้ของเรา
    let replaced = false;
    channel.beforeGet = (key) => {
      if (key === 'pointer:snapshot' && !replaced) {
        replaced = true;
        channel.forcePointer('snapshot', first);
      }
    };
    expect((await blobs.point('snapshot', second)).seen).toEqual(second);
    channel.beforeGet = null;
    expect(await blobs.head('snapshot')).toEqual(second);
    expect(channel.publishedVersions('snapshot')).toBe(3);
  });

  it('reports the newer pointer of another instance instead of its own', async () => {
    const { blobs, channel } = store();
    const ref = await blobs.put('snapshot', text('mine'));
    const mine: BlobPointer = { ...ref, stamp: 100, lineage: [] };
    const theirs: BlobPointer = { ...ref, version: 'their-version', stamp: 105, lineage: [] };

    channel.beforeGet = (key) => {
      if (key === 'pointer:snapshot') channel.forcePointer('snapshot', theirs);
    };
    expect(await blobs.point('snapshot', mine)).toEqual({ seen: theirs, verified: true });
  });

  describe('a first pointer that cannot be read back yet', () => {
    it('is accepted, when the caller allows it, once every read came back empty', async () => {
      const { blobs, channel, events } = store();
      const ref = await blobs.put('snapshot', text('seed'));
      const pointer: BlobPointer = { ...ref, stamp: 1, lineage: [] };

      // instance ที่เพิ่งอ่านตัวชี้แล้วไม่พบ ยังอ่านไม่พบต่ออีกชั่วครู่ ทั้งที่การเขียนสำเร็จ
      channel.unreadable = (key) => key === 'pointer:snapshot';
      expect(await blobs.head('snapshot')).toBeNull();
      expect(await blobs.point('snapshot', pointer, { missingOk: true })).toEqual({ seen: pointer, verified: false });
      expect(blobs.stats.unverified).toBe(1);
      expect(blobs.stats.failed).toBe(0);
      expect(events).toContain('confirm-unverified');

      channel.unreadable = null;
      expect(await blobs.head('snapshot')).toEqual(pointer);
    });

    it('is still refused when the caller did not allow it', async () => {
      const { blobs, channel, events } = store();
      const ref = await blobs.put('snapshot', text('two'));
      channel.unreadable = (key) => key === 'pointer:snapshot';
      await expect(blobs.point('snapshot', { ...ref, stamp: 100, lineage: [] })).rejects.toBeInstanceOf(
        SharedStateError,
      );
      expect(blobs.stats.unverified).toBe(0);
      expect(events).toContain('confirm-failed');
    });

    it('is not accepted unseen once the instance has read a pointer under that key', async () => {
      const { blobs, channel } = store();
      const first = await publish(blobs, 'snapshot', 'one', 100);
      expect(await blobs.head('snapshot')).toEqual(first);
      const ref = await blobs.put('snapshot', text('two'));

      // คีย์นี้เคยอ่านได้: การอ่านไม่พบหลังจากนั้นเป็นความผิดปกติ ไม่ใช่ “ยังอ่านไม่เห็น”
      channel.unreadable = (key) => key === 'pointer:snapshot';
      await expect(
        blobs.point('snapshot', { ...ref, stamp: 101, lineage: [first.version] }, { missingOk: true }),
      ).rejects.toBeInstanceOf(SharedStateError);
      expect(blobs.stats.unverified).toBe(0);
    });

    it('is not accepted unseen once the key has shown any value', async () => {
      const { blobs: other, channel } = store();
      const older = await publish(other, 'snapshot', 'older', 100);
      // instance ใหม่ที่ยังไม่เคยอ่านตัวชี้
      const { blobs } = store(channel);
      const ref = await blobs.put('snapshot', text('newer'));
      const newer: BlobPointer = { ...ref, stamp: 101, lineage: [older.version] };

      // ผู้อ่านยังได้ตัวชี้ก่อนหน้าตลอด: คีย์อ่านได้จริง จึงต้องเห็นค่าที่เขียนก่อนจะถือว่าสำเร็จ
      channel.beforeGet = (key) => {
        if (key === 'pointer:snapshot') channel.forcePointer('snapshot', older);
      };
      await expect(blobs.point('snapshot', newer, { missingOk: true })).rejects.toBeInstanceOf(SharedStateError);
      expect(blobs.stats.unverified).toBe(0);
    });
  });

  describe('notes of a version', () => {
    it('keeps the pointer of a version under a label and reads it back', async () => {
      const { blobs } = store();
      const pointer = await publish(blobs, 'snapshot', 'one', 100);

      expect(await blobs.noted('snapshot', 'at:100')).toBeNull();
      expect(await blobs.note('snapshot', 'at:100', pointer)).toEqual(pointer);
      expect(await blobs.noted('snapshot', 'at:100')).toEqual(pointer);
      // ป้ายอื่นและ blob อื่นไม่เห็นบันทึกนี้
      expect(await blobs.noted('snapshot', 'at:101')).toBeNull();
      expect(await blobs.noted('other', 'at:100')).toBeNull();
    });

    it('writes the note again when the first write was dropped', async () => {
      const { blobs, channel } = store();
      const pointer = await publish(blobs, 'snapshot', 'one', 100);
      channel.dropWrites = 1;
      expect(await blobs.note('snapshot', 'at:100', pointer)).toEqual(pointer);
    });

    it('says so, without failing, when the note cannot be read back', async () => {
      const { blobs, channel } = store();
      const pointer = await publish(blobs, 'snapshot', 'one', 100);
      channel.dropWrites = Number.POSITIVE_INFINITY;
      expect(await blobs.note('snapshot', 'at:100', pointer)).toBeNull();
    });

    it('reports the version another instance noted under the same label, and leaves it there', async () => {
      const { blobs, channel } = store();
      const mine = await publish(blobs, 'snapshot', 'mine', 100);
      const theirs: BlobPointer = { ...mine, version: 'their-version' };

      // อีก instance เขียนบันทึกเดียวกันถัดจากเราทันที (เผยแพร่พร้อมกันโดยไม่เห็นกัน)
      channel.beforeGet = (key) => {
        if (key === 'note:snapshot:after:base') channel.values.set(key, JSON.stringify(theirs));
      };
      expect(await blobs.note('snapshot', 'after:base', mine)).toEqual(theirs);
      channel.beforeGet = null;
      expect(await blobs.noted('snapshot', 'after:base')).toEqual(theirs);
    });

    it('ignores a note it cannot understand', async () => {
      const { blobs, channel } = store();
      channel.values.set('note:snapshot:at:100', 'not json');
      expect(await blobs.noted('snapshot', 'at:100')).toBeNull();
    });
  });

  it('ignores a pointer it cannot understand', async () => {
    const { blobs, channel } = store();
    channel.values.set('pointer:snapshot', '{"version":1}');
    expect(await blobs.head('snapshot')).toBeNull();
    channel.values.set('pointer:snapshot', 'not json');
    expect(await blobs.head('snapshot')).toBeNull();
    // ตัวชี้ที่ไม่มีเลขลำดับ (โครงสร้างรุ่นก่อน) ใช้ตัดสินความใหม่ไม่ได้
    channel.values.set('pointer:snapshot', JSON.stringify({ version: 'v', chunks: 1, bytes: 3, sha256: 'x' }));
    expect(await blobs.head('snapshot')).toBeNull();
  });
});

describe('isNewerPointer', () => {
  const pointer = (version: string, stamp: number): BlobPointer => ({
    version,
    stamp,
    chunks: 1,
    bytes: 1,
    sha256: 'x',
    lineage: [],
  });

  it('orders pointers by stamp, and by version when the stamps are equal', () => {
    expect(isNewerPointer(pointer('a', 2), pointer('b', 1))).toBe(true);
    expect(isNewerPointer(pointer('a', 1), pointer('b', 2))).toBe(false);
    expect(isNewerPointer(pointer('b', 1), pointer('a', 1))).toBe(true);
    expect(isNewerPointer(pointer('a', 1), pointer('b', 1))).toBe(false);
    expect(isNewerPointer(pointer('a', 1), pointer('a', 1))).toBe(false);
    expect(isNewerPointer(pointer('a', 1), null)).toBe(true);
  });
});
