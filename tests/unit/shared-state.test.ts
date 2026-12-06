import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SharedBlobStore, SharedStateError } from '@/lib/storage/shared-state';
import { MemoryChannel } from '../fakes/shared-channel';

const text = (value: string) => new TextEncoder().encode(value);

describe('SharedBlobStore', () => {
  it('has no pointer before anything is written', async () => {
    const blobs = new SharedBlobStore(new MemoryChannel());
    expect(await blobs.head('database')).toBeNull();
  });

  it('writes a versioned blob and reads the same bytes back', async () => {
    const channel = new MemoryChannel();
    const blobs = new SharedBlobStore(channel);
    const payload = text(JSON.stringify({ ชื่อ: 'ข้อมูลสาธิต', rows: Array.from({ length: 500 }, (_, i) => `แถวที่ ${i}`) }));

    const pointer = await blobs.write('database', payload);
    expect(pointer).toMatchObject({ chunks: 1, bytes: payload.byteLength });
    expect(await blobs.head('database')).toEqual(pointer);
    expect(await blobs.read('database', pointer)).toEqual(payload);
  });

  it('splits a large blob into pieces and puts them back together', async () => {
    const channel = new MemoryChannel();
    const blobs = new SharedBlobStore(channel);
    // ข้อมูลสุ่มบีบอัดไม่ได้ จึงต้องใช้หลายชิ้น
    const payload = new Uint8Array(randomBytes(900_000));

    const pointer = await blobs.write('drive-file:1', payload);
    expect(pointer.chunks).toBeGreaterThan(3);
    expect(channel.chunkKeys('drive-file:1')).toHaveLength(pointer.chunks);
    expect(Buffer.from((await blobs.read('drive-file:1', pointer)) as Uint8Array).equals(Buffer.from(payload))).toBe(true);
  });

  it('gives every write a new version and keeps the pointer on the latest one', async () => {
    const blobs = new SharedBlobStore(new MemoryChannel());
    const first = await blobs.write('database', text('one'));
    const second = await blobs.write('database', text('two'));
    expect(second.version).not.toBe(first.version);
    expect((await blobs.head('database'))?.version).toBe(second.version);
    // รุ่นเก่ายังอ่านได้ด้วยตัวชี้เดิม (instance ที่กำลังอ่านอยู่ไม่เจอข้อมูลครึ่ง ๆ กลาง ๆ)
    expect(await blobs.read('database', first)).toEqual(text('one'));
  });

  it('treats a missing or damaged piece as “no data”, not as partial data', async () => {
    const channel = new MemoryChannel();
    const blobs = new SharedBlobStore(channel);
    const pointer = await blobs.write('drive-file:2', new Uint8Array(randomBytes(600_000)));
    const [firstChunk, secondChunk] = channel.chunkKeys('drive-file:2');

    const saved = channel.values.get(secondChunk as string) as string;
    channel.values.delete(secondChunk as string);
    expect(await blobs.read('drive-file:2', pointer)).toBeNull();

    channel.values.set(secondChunk as string, saved);
    const original = channel.values.get(firstChunk as string) as string;
    channel.values.set(firstChunk as string, `${original.slice(0, 100)}AAAA${original.slice(104)}`);
    expect(await blobs.read('drive-file:2', pointer)).toBeNull();
  });

  it('does not report success when the channel silently drops the write', async () => {
    const channel = new MemoryChannel();
    const blobs = new SharedBlobStore(channel);
    channel.dropWrites = Number.POSITIVE_INFINITY;
    await expect(blobs.write('database', text('lost'))).rejects.toBeInstanceOf(SharedStateError);
    channel.dropWrites = 0;
    expect(await blobs.head('database')).toBeNull();
  });

  it('retries a write that was dropped once', async () => {
    const channel = new MemoryChannel();
    const blobs = new SharedBlobStore(channel);
    channel.dropWrites = 1;
    const pointer = await blobs.write('database', text('kept'));
    expect(await blobs.read('database', pointer)).toEqual(text('kept'));
  });

  it('ignores a pointer it cannot understand', async () => {
    const channel = new MemoryChannel();
    const blobs = new SharedBlobStore(channel);
    channel.values.set('pointer:database', '{"version":1}');
    expect(await blobs.head('database')).toBeNull();
    channel.values.set('pointer:database', 'not json');
    expect(await blobs.head('database')).toBeNull();
  });
});
