import type * as VercelFunctions from '@vercel/functions';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVercelRuntimeCacheChannel } from '@/lib/storage/shared-state';

interface FakeCache {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options?: unknown): Promise<void>;
}

/** null = ใช้ไลบรารีจริง (นอก Vercel ไลบรารีใช้ตัวสำรองในหน่วยความจำของ process) */
const override = vi.hoisted(() => ({ cache: null as FakeCache | null }));

type Library = typeof VercelFunctions;

vi.mock('@vercel/functions', async (importOriginal) => {
  const actual = await importOriginal<Library>();
  return {
    ...actual,
    getCache: (options: Parameters<Library['getCache']>[0]) => override.cache ?? actual.getCache(options),
  };
});

type Event = { event: string; data: Record<string, string | number | boolean | null> };

function channel(scope = 'deployment-1') {
  const events: Event[] = [];
  return { events, channel: createVercelRuntimeCacheChannel(scope, (event, data) => events.push({ event, data })) };
}

describe('Vercel Runtime Cache channel', () => {
  afterEach(() => {
    override.cache = null;
    vi.useRealTimers();
  });

  it('keeps the values of each deployment apart', async () => {
    const first = channel('deployment-1').channel;
    const second = channel('deployment-2').channel;
    await first.set('pointer:snapshot', 'one');
    expect(await first.get('pointer:snapshot')).toBe('one');
    expect(await channel('deployment-1').channel.get('pointer:snapshot')).toBe('one');
    expect(await second.get('pointer:snapshot')).toBeNull();
  });

  it('does not claim to be shared where the cache only lives in this process', () => {
    // นอก Vercel: ค่าที่เขียนอยู่ในหน่วยความจำของ process นี้เท่านั้น
    expect(channel().channel.isShared()).toBe(false);
  });

  it('treats a value that is not text as missing', async () => {
    override.cache = { get: async () => ({ unexpected: true }), set: async () => {} };
    expect(await channel().channel.get('pointer:snapshot')).toBeNull();
  });

  it('answers “no value” instead of failing when the cache cannot be reached, and reports it', async () => {
    override.cache = {
      get: async () => {
        throw new Error('cache unreachable');
      },
      set: async () => {
        throw new Error('cache unreachable');
      },
    };
    const { channel: target, events } = channel();
    expect(await target.get('pointer:snapshot')).toBeNull();
    await expect(target.set('chunk:snapshot:v1:0', 'x')).resolves.toBeUndefined();
    expect(events).toEqual([
      { event: 'channel-error', data: expect.objectContaining({ op: 'get', kind: 'pointer', errors: 1 }) },
      { event: 'channel-error', data: expect.objectContaining({ op: 'set', kind: 'chunk', errors: 2 }) },
    ]);
    expect(events[0]?.data.error).toBe('Error: cache unreachable');
  });

  it('does not flood the log when the cache stays unreachable', async () => {
    override.cache = {
      get: async () => {
        throw new Error('cache unreachable');
      },
      set: async () => {},
    };
    const { channel: target, events } = channel();
    for (let index = 0; index < 120; index += 1) await target.get('pointer:snapshot');
    const errors = events.filter((entry) => entry.event === 'channel-error');
    // 20 ครั้งแรก แล้วทุก 50 ครั้ง (ครั้งที่ 50 และ 100)
    expect(errors).toHaveLength(22);
  });

  it('reports a slow call, without the key or the value', async () => {
    vi.useFakeTimers();
    override.cache = {
      get: () => new Promise((resolve) => setTimeout(() => resolve('value'), 400)),
      set: async () => {},
    };
    const { channel: target, events } = channel();
    const reading = target.get('chunk:drive-file:secret-id:v1:0');
    await vi.advanceTimersByTimeAsync(400);
    expect(await reading).toBe('value');
    expect(events).toEqual([{ event: 'channel-slow', data: { op: 'get', kind: 'chunk', ms: 400 } }]);
  });

  it('summarizes its timings from time to time', async () => {
    const values = new Map<string, unknown>();
    override.cache = {
      get: async (key) => values.get(key) ?? null,
      set: async (key, value) => {
        values.set(key, value);
      },
    };
    const { channel: target, events } = channel();
    await target.set('pointer:snapshot', 'one');
    for (let index = 0; index < 199; index += 1) await target.get(index === 0 ? 'missing:key' : 'pointer:snapshot');
    expect(events).toEqual([
      {
        event: 'channel-stats',
        data: expect.objectContaining({ calls: 200, gets: 199, sets: 1, misses: 1, errors: 0 }),
      },
    ]);
  });
});
