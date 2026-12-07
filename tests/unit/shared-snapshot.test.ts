/**
 * SharedSnapshot — กติกาที่ทำให้ทุก instance ของเว็บสาธิตลงเอยที่ข้อมูลชุดเดียวกัน
 * บนที่เก็บร่วมที่เป็น cache (ไม่มีตัวล็อก และค่าที่เพิ่งเขียนอาจยังอ่านไม่เห็นทันที)
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { SharedSnapshot, type SnapshotTimings } from '@/lib/storage/shared-snapshot';
import { SharedBlobStore, type BlobPointer } from '@/lib/storage/shared-state';
import {
  FAST_BLOB_OPTIONS,
  FAST_SNAPSHOT_TIMINGS,
  MemoryChannel,
  SNAPSHOT_POINTER_KEY,
  TEST_MESSAGES,
} from '../fakes/shared-channel';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('SharedSnapshot', () => {
  let channel: MemoryChannel;

  /** หนึ่ง instance ที่ถือรายการข้อความหนึ่งชุดเป็นข้อมูลของตัวเอง */
  function node(timings: Partial<SnapshotTimings> = {}) {
    const events: string[] = [];
    let items: string[] = [];
    const blobs = new SharedBlobStore(channel, FAST_BLOB_OPTIONS);
    const snapshot = new SharedSnapshot(blobs, {
      // ตรวจที่เก็บร่วมทุกครั้งที่อ่าน เพื่อให้การทดสอบไม่ขึ้นกับระยะเวลาระหว่างการตรวจ
      timings: { ...FAST_SNAPSHOT_TIMINGS, checkIntervalMs: 0, ...timings },
      onEvent: (event) => events.push(event),
    });
    snapshot.attach('list', {
      export: () => items,
      import: (data) => {
        items = Array.isArray(data) ? [...(data as string[])] : [];
      },
    });
    return {
      snapshot,
      events,
      get items() {
        return items;
      },
      add: (item: string, minStamp?: number) =>
        snapshot.write(
          () => {
            items.push(item);
          },
          { minStamp, messages: TEST_MESSAGES },
        ),
      read: async (minStamp?: number) => {
        await snapshot.refresh(minStamp);
        return [...items];
      },
    };
  }

  const pointer = () => channel.pointer('snapshot') as BlobPointer;

  beforeEach(() => {
    channel = new MemoryChannel();
  });

  describe('sharing', () => {
    it('starts a new instance from the latest published version', async () => {
      const a = node();
      await a.add('one');
      await a.add('two');

      const b = node();
      expect(await b.read()).toEqual(['one', 'two']);
      expect(b.snapshot.stamp).toBe(a.snapshot.stamp);
    });

    it('gives every version a higher stamp than the one before', async () => {
      const a = node();
      const stamps: number[] = [];
      for (let index = 0; index < 6; index += 1) {
        await a.add(`item-${index}`);
        stamps.push(a.snapshot.stamp as number);
      }
      for (let index = 1; index < stamps.length; index += 1) {
        expect(stamps[index] as number).toBeGreaterThan(stamps[index - 1] as number);
      }
      expect(pointer().lineage).toHaveLength(5);
    });

    it('does not publish when nothing changed', async () => {
      const a = node();
      await a.add('one');
      const published = channel.publishedVersions('snapshot');
      expect(await a.snapshot.write(() => 'unchanged', { messages: TEST_MESSAGES })).toBe('unchanged');
      expect(channel.publishedVersions('snapshot')).toBe(published);
    });

    it('carries the parts of the snapshot that an instance does not use', async () => {
      const full = node();
      let notes = ['n1'];
      const notesPart = {
        export: () => notes,
        import: (data: unknown) => {
          notes = Array.isArray(data) ? [...(data as string[])] : [];
        },
      };
      full.snapshot.attach('notes', notesPart);
      await full.snapshot.write(
        () => {
          notes.push('n2');
        },
        { messages: TEST_MESSAGES },
      );

      // instance นี้รู้จักเฉพาะรายการ แต่ต้องไม่ทำให้ส่วนอื่นหายเมื่อเผยแพร่
      const partial = node();
      await partial.add('one');
      expect(await full.read()).toEqual(['one']);
      expect(notes).toEqual(['n1', 'n2']);

      // ส่วนที่ลงทะเบียนภายหลังได้รับข้อมูลที่ถือไว้ให้
      const late = node();
      await late.read();
      let lateNotes: string[] = [];
      late.snapshot.attach('notes', {
        export: () => lateNotes,
        import: (data) => {
          lateNotes = Array.isArray(data) ? [...(data as string[])] : [];
        },
      });
      expect(lateNotes).toEqual(['n1', 'n2']);
    });

    it('reads again on a new instance before deciding that there is no data yet', async () => {
      const first = node();
      await first.add('one');

      let reads = 0;
      channel.failReads = true;
      channel.beforeGet = () => {
        reads += 1;
        if (reads === 2) channel.failReads = false;
      };
      const fresh = node();
      expect(await fresh.read()).toEqual(['one']);
      expect(fresh.events).toContain('cold-start');
    });

    it('keeps serving its data when the shared copy disappears, and publishes again on the next write', async () => {
      const warm = node();
      await warm.add('one');
      channel.values.clear();

      expect(await warm.read()).toEqual(['one']);
      await warm.add('two');
      expect(await node().read()).toEqual(['one', 'two']);
    });
  });

  describe('a store that returns older values for a while', () => {
    it('does not go back to an older version, and writes its pointer again if that lasts', async () => {
      const a = node();
      await a.add('one');
      const first = pointer();
      await a.add('two');
      const second = pointer();

      channel.forcePointer('snapshot', first);
      expect(await a.read()).toEqual(['one', 'two']);
      expect(a.snapshot.stats.staleReads).toBe(1);
      // รุ่นก่อนหน้าของเราเอง = ค่ายังกระจายไม่ทั่ว: รอก่อน ไม่เขียนซ้ำทันที
      expect(pointer()).toEqual(first);

      await sleep(80);
      expect(await a.read()).toEqual(['one', 'two']);
      expect(pointer()).toEqual(second);
      expect(a.events).toContain('repaired');
    });

    it('writes its pointer again at once when the older pointer is a concurrent publication', async () => {
      const a = node();
      await a.add('one');
      const own = pointer();

      channel.forcePointer('snapshot', { ...own, version: 'concurrent', stamp: own.stamp - 1, lineage: [] });
      expect(await a.read()).toEqual(['one']);
      expect(pointer()).toEqual(own);
    });

    it('waits on another instance until the last write of the user is visible', async () => {
      const a = node();
      const b = node();
      await a.add('one');
      expect(await b.read()).toEqual(['one']);
      const before = pointer();
      await a.add('two');
      const after = pointer();

      // ผู้อ่านยังได้ตัวชี้ก่อนหน้าอีกชั่วครู่
      channel.forcePointer('snapshot', before);
      setTimeout(() => channel.forcePointer('snapshot', after), 25);
      // ไม่มีเครื่องหมายการเขียน: ไม่มีอะไรบอกว่าข้อมูลที่ถืออยู่เก่า
      expect(await b.read()).toEqual(['one']);
      expect(await b.read(a.snapshot.stamp)).toEqual(['one', 'two']);
      expect(b.events).toContain('waited');
      expect(b.snapshot.stats.gaveUp).toBe(0);
    });

    it('stops waiting after a while, serves what it has, and does not wait again for the same write', async () => {
      const a = node();
      const b = node();
      await a.add('one');
      expect(await b.read()).toEqual(['one']);
      const before = pointer();
      await a.add('two');
      const after = pointer();
      channel.forcePointer('snapshot', before);

      const firstStartedAt = Date.now();
      expect(await b.read(a.snapshot.stamp)).toEqual(['one']);
      expect(Date.now() - firstStartedAt).toBeGreaterThanOrEqual(70);

      const secondStartedAt = Date.now();
      expect(await b.read(a.snapshot.stamp)).toEqual(['one']);
      expect(Date.now() - secondStartedAt).toBeLessThan(40);
      expect(b.snapshot.stats.gaveUp).toBe(1);

      // เมื่อรุ่นนั้นปรากฏ การตรวจรอบถัดไปรับมาเอง
      channel.forcePointer('snapshot', after);
      await sleep(20);
      expect(await b.read(a.snapshot.stamp)).toEqual(['one', 'two']);
    });

    it('refuses to write on data that misses the last write of the user', async () => {
      const a = node();
      const b = node();
      await a.add('one');
      expect(await b.read()).toEqual(['one']);
      const before = pointer();
      await a.add('two');
      const after = pointer();
      channel.forcePointer('snapshot', before);

      await expect(b.add('three', a.snapshot.stamp)).rejects.toMatchObject({ code: 'INTEGRATION', message: 'busy' });
      expect(b.items).toEqual(['one']);
      expect(pointer()).toEqual(before);

      // เมื่อเห็นการเขียนนั้นแล้ว การเขียนใหม่ต่อยอดจากมัน
      channel.forcePointer('snapshot', after);
      await b.add('three', a.snapshot.stamp);
      expect(await a.read()).toEqual(['one', 'two', 'three']);
    });

    it('writes on what it has once the missing write has stayed invisible for long enough', async () => {
      const a = node();
      const b = node();
      await a.add('one');
      expect(await b.read()).toEqual(['one']);
      const before = pointer();
      await a.add('two');
      channel.forcePointer('snapshot', before);

      await expect(b.add('three', a.snapshot.stamp)).rejects.toMatchObject({ code: 'INTEGRATION' });
      await sleep(270);
      await b.add('three', a.snapshot.stamp);
      expect(b.events).toContain('write-on-stale-base');

      // ทุก instance ลงเอยที่ข้อมูลชุดเดียวกัน และ instance ที่เสียการเขียนไปรู้ตัว
      expect(await b.read()).toEqual(['one', 'three']);
      expect(await a.read()).toEqual(['one', 'three']);
      expect(a.events).toContain('diverged');
      expect(a.snapshot.stats.diverged).toBe(1);
    });

    it('does not wait for a mark that cannot be a real write', async () => {
      const a = node();
      await a.add('one');
      const startedAt = Date.now();
      const expected = ['one'];
      for (const mark of [Date.now() + 60_000, Number.NaN, -5, 1.5, Number.MAX_VALUE]) {
        expect(await a.read(mark)).toEqual(expected);
        await a.add(`after-${String(mark)}`, mark);
        expected.push(`after-${String(mark)}`);
      }
      expect(Date.now() - startedAt).toBeLessThan(60);
      expect(a.snapshot.stats.gaveUp).toBe(0);
      expect(a.snapshot.stats.waits).toBe(0);
    });

    it('works end to end when every write takes a moment to become readable', async () => {
      channel.lagMs = 12;
      const a = node();
      const b = node();
      await a.add('one');
      expect(await b.read(a.snapshot.stamp)).toEqual(['one']);
      await b.add('two', a.snapshot.stamp);
      await a.add('three', b.snapshot.stamp);
      expect(await b.read(a.snapshot.stamp)).toEqual(['one', 'two', 'three']);
      expect(await node().read()).toEqual(['one', 'two', 'three']);
      expect(a.snapshot.stats.overtaken + b.snapshot.stats.overtaken).toBe(0);
    });
  });

  describe('two instances writing at the same time', () => {
    it('re-applies the change on top of a version published in the meantime', async () => {
      const a = node();
      const b = node();
      await a.add('base');
      expect(await b.read()).toEqual(['base']);

      // b อ่านตัวชี้ 2 ครั้งก่อนย้าย: ก่อนแก้ และก่อนย้ายตัวชี้ — แทรกการเขียนของ a ที่ครั้งที่สอง
      let pointerReads = 0;
      let bHadAppliedItsChange = false;
      channel.beforeGet = async (key) => {
        if (key !== SNAPSHOT_POINTER_KEY) return;
        pointerReads += 1;
        if (pointerReads === 2) {
          channel.beforeGet = null;
          bHadAppliedItsChange = b.items.includes('from-b');
          await a.add('from-a');
        }
      };
      await b.add('from-b');

      expect(bHadAppliedItsChange).toBe(true);
      expect(b.snapshot.stats.overtaken).toBe(1);
      for (const target of [a, b, node()]) expect(await target.read()).toEqual(['base', 'from-a', 'from-b']);
    });

    it('gives up as busy, leaving no trace, when it keeps being overtaken', async () => {
      const a = node();
      const b = node();
      await a.add('base');
      expect(await b.read()).toEqual(['base']);

      let pointerReads = 0;
      let overtaken = 0;
      channel.beforeGet = async (key) => {
        if (key !== SNAPSHOT_POINTER_KEY) return;
        pointerReads += 1;
        if (pointerReads % 2 === 0) {
          const hook = channel.beforeGet;
          channel.beforeGet = null;
          overtaken += 1;
          await a.add(`from-a-${overtaken}`);
          pointerReads = 0;
          channel.beforeGet = hook;
        }
      };
      // ไม่ใช่ CONFLICT: ผู้เรียกตีความ CONFLICT ว่ามีผู้อื่นบันทึกแถวเดียวกันไปแล้ว
      await expect(b.add('from-b')).rejects.toMatchObject({ code: 'INTEGRATION', message: 'busy' });
      channel.beforeGet = null;

      expect(overtaken).toBe(3);
      const expected = ['base', 'from-a-1', 'from-a-2', 'from-a-3'];
      for (const target of [a, b, node()]) expect(await target.read()).toEqual(expected);
    });

    it('re-applies the change when the pointer of the other instance wins at the same moment', async () => {
      const a = node();
      const b = node();
      await a.add('base');
      expect(await b.read()).toEqual(['base']);

      // a เผยแพร่ระหว่างที่ b กำลังย้ายตัวชี้ (ต่างฝ่ายต่างไม่เห็นกัน) และตัวชี้ของ a มาถึงทีหลัง
      let phase: 'before' | 'a-published' | 'done' = 'before';
      let theirs: BlobPointer | null = null;
      channel.beforeSet = async (key) => {
        if (key !== SNAPSHOT_POINTER_KEY || phase !== 'before') return;
        phase = 'a-published';
        await sleep(3);
        await a.add('from-a');
        theirs = pointer();
      };
      channel.beforeGet = (key) => {
        if (key !== SNAPSHOT_POINTER_KEY || phase !== 'a-published' || !theirs) return;
        phase = 'done';
        channel.forcePointer('snapshot', theirs);
      };
      await b.add('from-b');

      expect(phase).toBe('done');
      expect(b.snapshot.stats.overtaken).toBe(1);
      for (const target of [a, b, node()]) expect(await target.read()).toEqual(['base', 'from-a', 'from-b']);
    });

    it('counts a version built on top of its own as a successful publication', async () => {
      const a = node();
      const b = node();
      await a.add('base');
      expect(await b.read()).toEqual(['base']);

      // ก่อนที่ b จะอ่านตัวชี้กลับมายืนยัน a รับรุ่นของ b แล้วเผยแพร่ต่อยอดไปแล้ว
      let phase: 'before' | 'b-pointed' | 'done' = 'before';
      channel.beforeSet = (key) => {
        if (key === SNAPSHOT_POINTER_KEY && phase === 'before') phase = 'b-pointed';
      };
      channel.beforeGet = async (key) => {
        if (key !== SNAPSHOT_POINTER_KEY || phase !== 'b-pointed') return;
        phase = 'done';
        await a.add('from-a');
      };
      await b.add('from-b');

      expect(phase).toBe('done');
      // ไม่ถือว่าถูกตัดหน้า จึงไม่ทำการเขียนซ้ำ
      expect(b.snapshot.stats.overtaken).toBe(0);
      for (const target of [a, b, node()]) expect(await target.read()).toEqual(['base', 'from-b', 'from-a']);
    });
  });

  describe('failures', () => {
    it('undoes the change when it throws', async () => {
      const a = node();
      await a.add('one');
      await expect(
        a.snapshot.write(
          () => {
            a.items.push('half');
            throw new Error('boom');
          },
          { messages: TEST_MESSAGES },
        ),
      ).rejects.toThrow('boom');
      expect(a.items).toEqual(['one']);
      expect(await node().read()).toEqual(['one']);
    });

    it('undoes the change and reports a failure when the new version cannot be stored', async () => {
      const a = node();
      await a.add('one');

      channel.dropWrites = Number.POSITIVE_INFINITY;
      await expect(a.add('lost')).rejects.toMatchObject({ code: 'INTEGRATION', message: 'failed' });
      channel.dropWrites = 0;
      expect(a.items).toEqual(['one']);

      await a.add('two');
      expect(await node().read()).toEqual(['one', 'two']);
    });

    it('stops honouring a pointer whose content has gone from the store', async () => {
      const a = node({ deadAfterMs: 400 });
      await a.add('one');
      const own = pointer();
      channel.forcePointer('snapshot', { ...own, version: 'gone', stamp: own.stamp + 1_000, lineage: [own.version] });

      expect(await a.read()).toEqual(['one']);
      // ยังไม่แน่ใจว่าเนื้อหาหายจริงหรือแค่ยังอ่านไม่ครบ: ไม่เขียนทับรุ่นที่ใหม่กว่า
      await expect(a.add('two')).rejects.toMatchObject({ code: 'INTEGRATION', message: 'busy' });
      expect(a.items).toEqual(['one']);

      await sleep(420);
      await a.add('two');
      expect(a.events).toContain('dead-pointer');
      expect(a.snapshot.stamp as number).toBeGreaterThan(own.stamp + 1_000);
      expect(await node().read()).toEqual(['one', 'two']);
    });

    it('reports its health from a real write and read of the store', async () => {
      const a = node();
      expect(await a.snapshot.health()).toMatchObject({
        ok: true,
        reason: null,
        details: { shared: 'test channel', published: false },
      });
      await a.add('one');
      expect((await a.snapshot.health()).details).toMatchObject({ published: true, publishes: 1 });

      channel.dropWrites = Number.POSITIVE_INFINITY;
      expect(await a.snapshot.health()).toMatchObject({ ok: false, reason: 'write-failed' });
      channel.dropWrites = 0;
      channel.reachesOtherInstances = false;
      expect(await a.snapshot.health()).toMatchObject({ ok: false, reason: 'not-shared' });
    });
  });

  describe('a batch of writes', () => {
    it('is published once', async () => {
      const a = node();
      await a.snapshot.bulk(async () => {
        await a.add('one');
        await a.add('two');
        // ระหว่างเตรียมข้อมูล ผู้อ่านของ instance นี้ใช้ข้อมูลที่กำลังเตรียมได้
        expect(await a.read()).toEqual(['one', 'two']);
      }, TEST_MESSAGES);
      expect(channel.publishedVersions('snapshot')).toBe(1);
      expect(await node().read()).toEqual(['one', 'two']);
    });

    it('gives way to the version another instance published first', async () => {
      const slow = node();
      const fast = node();
      await slow.snapshot.bulk(async () => {
        await slow.add('slow');
        await fast.snapshot.bulk(async () => {
          await fast.add('fast');
        }, TEST_MESSAGES);
      }, TEST_MESSAGES);
      expect(channel.publishedVersions('snapshot')).toBe(1);
      expect(slow.items).toEqual(['fast']);
      expect(slow.snapshot.stamp).toBe(fast.snapshot.stamp);
    });

    it('is forgotten when it fails or cannot be published', async () => {
      const a = node();
      channel.dropWrites = Number.POSITIVE_INFINITY;
      await expect(
        a.snapshot.bulk(async () => {
          await a.add('one');
        }, TEST_MESSAGES),
      ).rejects.toMatchObject({ code: 'INTEGRATION', message: 'failed' });
      expect(a.items).toEqual([]);
      channel.dropWrites = 0;

      await expect(
        a.snapshot.bulk(async () => {
          await a.add('half');
          throw new Error('seed failed');
        }, TEST_MESSAGES),
      ).rejects.toThrow('seed failed');
      expect(a.items).toEqual([]);
      expect(channel.publishedVersions('snapshot')).toBe(0);

      await a.snapshot.bulk(async () => {
        await a.add('again');
      }, TEST_MESSAGES);
      expect(await node().read()).toEqual(['again']);
    });
  });
});
