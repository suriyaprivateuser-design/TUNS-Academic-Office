/**
 * เว็บสาธิตบนโฮสต์ serverless: หน้าเว็บ (รวม Server Action) กับ Route Handler ทำงานคนละ instance
 * แต่ละ instance มีหน่วยความจำของตัวเอง และต้องเห็นข้อมูลสาธิตชุดเดียวกันผ่านที่เก็บร่วม
 */
import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalDriveAdapter, SHARED_DEMO_MAX_FILE_BYTES } from '@/lib/drive/local-drive';
import { APP_PROPERTY } from '@/lib/drive/types';
import { LocalStorageAdapter } from '@/lib/storage/local-adapter';
import { SharedBlobStore } from '@/lib/storage/shared-state';
import { Db } from '@/repositories/db';
import { Users } from '@/schemas/database/master';
import { ServiceCategories } from '@/schemas/database/service-hub';
import { getDocumentPdfData } from '@/services/academic-form-pdf';
import { createDocument } from '@/services/academic-forms';
import { demoUserId, seedDemoData } from '@/services/demo-seed';
import { loadCurrentUser } from '@/services/identity';
import { MemoryChannel } from '../fakes/shared-channel';
import { PDF_BYTES } from '../helpers/context';
import { FORM_SAMPLES } from '../helpers/form-samples';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('demo data shared between serverless instances', () => {
  let channel: MemoryChannel;
  /** เวลาที่ผู้ใช้เขียนล่าสุด — ในระบบจริงมาจาก cookie `tuns_fresh` */
  let wroteAt: number | undefined;

  /** หนึ่ง instance: หน่วยความจำของตัวเอง แต่ใช้ที่เก็บร่วมเดียวกับ instance อื่น */
  function instance() {
    const blobs = new SharedBlobStore(channel);
    const storage = new LocalStorageAdapter(null, blobs);
    const drive = new LocalDriveAdapter(null, blobs);
    /** Db ของหนึ่งคำขอ (อ่านเวลาที่เขียนล่าสุดครั้งเดียวต่อคำขอ เหมือนของจริง) */
    const request = () => new Db(storage, async () => wroteAt);
    return { storage, drive, request };
  }
  type Instance = ReturnType<typeof instance>;

  async function addCategory(target: Instance, code: string, options: { pause?: boolean } = {}): Promise<void> {
    const db = target.request();
    const uow = db.unitOfWork({ action: 'test.addCategory', actorId: null });
    uow.add(
      db.repo(ServiceCategories).insert({
        code,
        name_th: `หมวด ${code}`,
        name_en: null,
        description: null,
        sort_order: 1,
        is_visible: true,
      }),
    );
    await uow.commit();
    // คำขอถัดไปของผู้ใช้คนเดิมต้องเห็นข้อมูลหลังเวลานี้ (ปกติเว้นช่วงเหมือนคำขอ HTTP ถัดไป)
    wroteAt = Date.now();
    if (options.pause !== false) await sleep(60);
  }

  const categoryCodes = async (target: Instance) =>
    (await target.request().repo(ServiceCategories).all()).map((row) => row.code).sort();

  beforeEach(() => {
    channel = new MemoryChannel();
    wroteAt = undefined;
  });

  describe('database', () => {
    it('shows a row written on one instance to the others', async () => {
      const page = instance();
      const route = instance();
      await addCategory(page, 'one');
      expect(await categoryCodes(route)).toEqual(['one']);

      // route เพิ่งตรวจรุ่นไปแล้ว: การเขียนครั้งถัดไปต้องเห็นทันทีผ่านเวลาที่ผู้ใช้เขียนล่าสุด
      await addCategory(page, 'two');
      expect(await categoryCodes(route)).toEqual(['one', 'two']);

      // และเขียนกลับจากอีกฝั่งได้โดยไม่ทับข้อมูลเดิม
      await addCategory(route, 'three');
      expect(await categoryCodes(page)).toEqual(['one', 'three', 'two']);
    });

    it('shows a write to the very next request, even on an instance that has just checked for changes', async () => {
      const page = instance();
      const route = instance();
      await addCategory(page, 'one');
      expect(await categoryCodes(route)).toEqual(['one']);
      await addCategory(page, 'two', { pause: false });
      expect(await categoryCodes(route)).toEqual(['one', 'two']);
    });

    it('makes readers of the same instance wait for a write that is still being published', async () => {
      const target = instance();
      await addCategory(target, 'one');

      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      channel.beforeSet = async (key) => {
        if (key === 'pointer:database') await gate;
      };
      const writing = addCategory(target, 'two', { pause: false });
      let seen: string[] | null = null;
      const reading = categoryCodes(target).then((codes) => {
        seen = codes;
      });
      await sleep(40);
      // ยังเผยแพร่ไม่เสร็จ: ผู้อ่านต้องยังไม่ได้ผล (ไม่เห็นแถวที่อาจถูกย้อนกลับ)
      expect(seen).toBeNull();

      channel.beforeSet = null;
      release();
      await writing;
      await reading;
      expect(seen).toEqual(['one', 'two']);
    });

    it('lets the route that prints the PDF find a document created from a page', async () => {
      const page = instance();
      const route = instance();
      await page.storage.bulk(() => seedDemoData(page.request(), { samples: false }));
      // ทั้งสอง instance ทำงานอยู่แล้วก่อนผู้ใช้สร้างเอกสาร
      expect(await route.request().repo(Users).count()).toBeGreaterThan(0);

      const author = await loadCurrentUser(page.request(), demoUserId('teacher-sci'));
      if (!author) throw new Error('demo author was not seeded');
      const created = await createDocument(page.request(), author, 'wk07', FORM_SAMPLES.wk07);
      wroteAt = Date.now();
      await sleep(60);

      const reader = await loadCurrentUser(route.request(), demoUserId('teacher-sci'));
      if (!reader) throw new Error('demo author is not visible to the other instance');
      const { data, isDraftPreview } = await getDocumentPdfData(route.request(), reader, created.id);
      expect(isDraftPreview).toBe(true);
      expect(data.referenceNo).toBe(created.referenceNo);
    });

    it('publishes the initial demo data once, and new instances start from it', async () => {
      const first = instance();
      await first.storage.bulk(() => seedDemoData(first.request(), { samples: false }));
      expect(channel.publishedVersions('database')).toBe(1);

      const second = instance();
      expect(await second.request().repo(Users).count()).toBe(await first.request().repo(Users).count());
      expect(second.storage.store.toJSON()).toEqual(first.storage.store.toJSON());
      expect(channel.publishedVersions('database')).toBe(1);
    });

    it('adopts the data of the instance that finished preparing first', async () => {
      const slow = instance();
      const fast = instance();
      await slow.storage.bulk(async () => {
        await seedDemoData(slow.request(), { samples: false });
        // อีก instance เตรียมข้อมูลเสร็จและเผยแพร่ก่อน
        await fast.storage.bulk(() => seedDemoData(fast.request(), { samples: false }));
      });
      expect(channel.publishedVersions('database')).toBe(1);
      expect(slow.storage.store.toJSON()).toEqual(fast.storage.store.toJSON());
    });

    it('drops prepared data that could not be published, so that preparing can run again', async () => {
      const target = instance();
      channel.dropWrites = Number.POSITIVE_INFINITY;
      await expect(
        target.storage.bulk(() => seedDemoData(target.request(), { samples: false })),
      ).rejects.toMatchObject({ code: 'INTEGRATION' });
      expect(target.storage.isFresh).toBe(true);

      channel.dropWrites = 0;
      await target.storage.bulk(() => seedDemoData(target.request(), { samples: false }));
      expect(channel.publishedVersions('database')).toBe(1);
      expect(await instance().request().repo(Users).count()).toBeGreaterThan(0);
    });

    it('drops half-prepared data when preparing fails', async () => {
      const target = instance();
      await expect(
        target.storage.bulk(async () => {
          await addCategory(target, 'half');
          throw new Error('seed failed');
        }),
      ).rejects.toThrow('seed failed');
      expect(await categoryCodes(target)).toEqual([]);
      expect(channel.publishedVersions('database')).toBe(0);
    });

    it('re-applies a write on top of a version another instance published in the meantime', async () => {
      const a = instance();
      const b = instance();
      await addCategory(a, 'base');
      expect(await categoryCodes(b)).toEqual(['base']);

      // b อ่านตัวชี้ 2 ครั้งต่อการเขียน: ก่อนเขียน และก่อนเผยแพร่ — แทรกการเขียนของ a ที่ครั้งที่สอง
      let pointerReads = 0;
      let bHadAppliedItsWrite = false;
      channel.beforeGet = async (key) => {
        if (key !== 'pointer:database') return;
        pointerReads += 1;
        if (pointerReads === 2) {
          channel.beforeGet = null;
          bHadAppliedItsWrite = JSON.stringify(b.storage.store.toJSON()).includes('from-b');
          await addCategory(a, 'from-a');
        }
      };
      await addCategory(b, 'from-b');

      // a เผยแพร่หลังจาก b เขียนในหน่วยความจำของตัวเองแล้ว แต่ก่อน b เผยแพร่ — ต้องไม่มีฝั่งใดหาย
      expect(bHadAppliedItsWrite).toBe(true);
      expect(await categoryCodes(instance())).toEqual(['base', 'from-a', 'from-b']);
      expect(await categoryCodes(a)).toEqual(['base', 'from-a', 'from-b']);
      expect(await categoryCodes(b)).toEqual(['base', 'from-a', 'from-b']);
    });

    it('gives up like a busy write gateway, without losing the other writes, when it keeps being overtaken', async () => {
      const a = instance();
      const b = instance();
      await addCategory(a, 'base');
      expect(await categoryCodes(b)).toEqual(['base']);

      // ทุกครั้งที่ b กำลังจะเผยแพร่ a เผยแพร่ตัดหน้าไปก่อน
      let pointerReads = 0;
      let overtaken = 0;
      channel.beforeGet = async (key) => {
        if (key !== 'pointer:database') return;
        pointerReads += 1;
        if (pointerReads % 2 === 0) {
          const hook = channel.beforeGet;
          channel.beforeGet = null;
          overtaken += 1;
          await addCategory(a, `from-a-${overtaken}`);
          pointerReads = 0;
          channel.beforeGet = hook;
        }
      };
      // ไม่ใช่ CONFLICT: ผู้เรียกตีความ CONFLICT ว่ามีผู้อื่นบันทึกแถวเดียวกันไปแล้ว
      await expect(addCategory(b, 'from-b')).rejects.toMatchObject({ code: 'INTEGRATION' });
      channel.beforeGet = null;

      expect(overtaken).toBe(3);
      const expected = ['base', 'from-a-1', 'from-a-2', 'from-a-3'];
      expect(await categoryCodes(b)).toEqual(expected);
      expect(await categoryCodes(instance())).toEqual(expected);
    });

    it('fails the write, and keeps it out of every instance, when it cannot be published', async () => {
      const a = instance();
      const b = instance();
      await addCategory(a, 'kept');

      channel.dropWrites = Number.POSITIVE_INFINITY;
      await expect(addCategory(a, 'lost')).rejects.toMatchObject({ code: 'INTEGRATION' });
      channel.dropWrites = 0;
      expect(await categoryCodes(a)).toEqual(['kept']);
      expect(await categoryCodes(b)).toEqual(['kept']);

      // เมื่อที่เก็บร่วมกลับมาใช้ได้ การเขียนใหม่สำเร็จและทุก instance เห็น
      await addCategory(a, 'again');
      expect(await categoryCodes(b)).toEqual(['again', 'kept']);
    });

    it('keeps serving its data when the shared copy disappears, and republishes on the next write', async () => {
      const warm = instance();
      await addCategory(warm, 'one');
      channel.values.clear();

      expect(await categoryCodes(warm)).toEqual(['one']);
      await addCategory(warm, 'two');
      expect(await categoryCodes(instance())).toEqual(['one', 'two']);
    });

    it('reads the pointer again on a new instance before deciding there is no data yet', async () => {
      const first = instance();
      await addCategory(first, 'one');

      let reads = 0;
      channel.failReads = true;
      channel.beforeGet = () => {
        reads += 1;
        if (reads === 2) channel.failReads = false;
      };
      expect(await categoryCodes(instance())).toEqual(['one']);
      expect(reads).toBeGreaterThanOrEqual(2);
    });

    it('reports its health from a real write and read of the shared store', async () => {
      const target = instance();
      expect(await target.storage.health()).toMatchObject({
        ok: true,
        kind: 'local',
        details: { shared: 'test channel', persisted: false },
      });
      channel.dropWrites = Number.POSITIVE_INFINITY;
      expect(await target.storage.health()).toMatchObject({ ok: false });
    });

    it('does not report a healthy shared store where other instances cannot see its data', async () => {
      const target = instance();
      channel.reachesOtherInstances = false;
      expect(await target.storage.health()).toMatchObject({ ok: false });
      expect(await target.drive.health()).toMatchObject({ ok: false });
    });
  });

  describe('files', () => {
    const upload = (size: number, fileId = 'file-1') => ({
      name: 'หนังสือเชิญ.pdf',
      mimeType: 'application/pdf',
      size,
      appProperties: { [APP_PROPERTY.fileId]: fileId },
      origin: 'https://demo.test',
    });

    async function read(target: Instance, id: string): Promise<Uint8Array> {
      const download = await target.drive.download(id);
      return new Uint8Array(await new Response(download.body).arrayBuffer());
    }

    it('receives the file on another instance than the one that opened the upload session', async () => {
      const page = instance();
      const route = instance();
      const folder = await page.drive.createFolder({ name: 'คำร้อง', parentId: page.drive.rootFolderId });
      const session = await page.drive.createUploadSession({ ...upload(PDF_BYTES.byteLength), parentId: folder.id });
      const sessionId = session.uploadUrl.split('/').pop() as string;

      expect(await route.drive.peekSession(sessionId)).toEqual({ size: PDF_BYTES.byteLength, fileId: 'file-1' });
      const item = await route.drive.receiveSessionUpload(sessionId, PDF_BYTES);
      // session ใช้ได้ครั้งเดียว ไม่ว่าจะถามจาก instance ใด
      expect(await page.drive.peekSession(sessionId)).toBeNull();
      await expect(route.drive.receiveSessionUpload(sessionId, PDF_BYTES)).rejects.toThrow(/already used/);

      expect(await page.drive.getItem(item.id)).toMatchObject({
        parentId: folder.id,
        size: PDF_BYTES.byteLength,
        sha256: item.sha256,
      });
      expect(await page.drive.readHead(item.id, 5)).toEqual(PDF_BYTES.subarray(0, 5));
      expect(await read(page, item.id)).toEqual(PDF_BYTES);
      expect(
        await page.drive.findChildByProperty(folder.id, APP_PROPERTY.fileId, 'file-1'),
      ).toMatchObject({ id: item.id });
    });

    it('keeps a large file intact across instances', async () => {
      const page = instance();
      const route = instance();
      const data = new Uint8Array(randomBytes(1_200_000));
      const item = await page.drive.uploadFile({
        name: 'ภาพกิจกรรม.png',
        parentId: page.drive.rootFolderId,
        mimeType: 'image/png',
        data,
      });
      expect(Buffer.from(await read(route, item.id)).equals(Buffer.from(data))).toBe(true);
    });

    it('moves a file to the bin for every instance', async () => {
      const page = instance();
      const route = instance();
      const item = await page.drive.uploadFile({
        name: 'a.pdf',
        parentId: page.drive.rootFolderId,
        mimeType: 'application/pdf',
        data: PDF_BYTES,
      });
      await route.drive.trash(item.id);
      expect(await page.drive.getItem(item.id)).toMatchObject({ trashed: true });
      await expect(page.drive.download(item.id)).rejects.toThrow();
    });

    it('refuses files larger than the demo host can pass through a function', async () => {
      const page = instance();
      const tooBig = SHARED_DEMO_MAX_FILE_BYTES + 1;
      await expect(
        page.drive.createUploadSession({ ...upload(tooBig), parentId: page.drive.rootFolderId }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      // ที่เก็บไฟล์ของ Development ไม่มีข้อจำกัดนี้
      const local = new LocalDriveAdapter(null);
      await expect(
        local.createUploadSession({ ...upload(tooBig), parentId: local.rootFolderId }),
      ).resolves.toMatchObject({ target: 'app' });
    });

    it('says so when the bytes of a demo file have expired', async () => {
      const page = instance();
      const item = await page.drive.uploadFile({
        name: 'a.pdf',
        parentId: page.drive.rootFolderId,
        mimeType: 'application/pdf',
        data: PDF_BYTES,
      });
      for (const key of channel.chunkKeys(`drive-file:${item.id}`)) channel.values.delete(key);
      await expect(page.drive.download(item.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('keeps the folders of both instances when they store files at the same time', async () => {
      const a = instance();
      const b = instance();
      const root = a.drive.rootFolderId;
      await a.drive.createFolder({ name: 'เดิม', parentId: root, appProperties: { key: 'base' } });
      expect(await b.drive.findChildByProperty(root, 'key', 'base')).not.toBeNull();

      // b อ่านตัวชี้ 2 ครั้งต่อการแก้: ก่อนแก้ และก่อนเผยแพร่ — แทรกการแก้ของ a ที่ครั้งที่สอง
      let pointerReads = 0;
      channel.beforeGet = async (key) => {
        if (key !== 'pointer:drive-index') return;
        pointerReads += 1;
        if (pointerReads === 2) {
          channel.beforeGet = null;
          await a.drive.createFolder({ name: 'ของ a', parentId: root, appProperties: { key: 'from-a' } });
        }
      };
      await b.drive.createFolder({ name: 'ของ b', parentId: root, appProperties: { key: 'from-b' } });

      const fresh = instance();
      for (const key of ['base', 'from-a', 'from-b']) {
        expect(await fresh.drive.findChildByProperty(root, 'key', key), key).not.toBeNull();
        expect(await a.drive.findChildByProperty(root, 'key', key), key).not.toBeNull();
        expect(await b.drive.findChildByProperty(root, 'key', key), key).not.toBeNull();
      }
    });

    it('forgets a folder that could not be published', async () => {
      const page = instance();
      const root = page.drive.rootFolderId;
      await page.drive.createFolder({ name: 'เดิม', parentId: root, appProperties: { key: 'kept' } });

      channel.dropWrites = Number.POSITIVE_INFINITY;
      await expect(
        page.drive.createFolder({ name: 'หาย', parentId: root, appProperties: { key: 'lost' } }),
      ).rejects.toMatchObject({ code: 'INTEGRATION' });
      channel.dropWrites = 0;

      // instance ที่พยายามสร้างเองก็ต้องไม่เห็นโฟลเดอร์ที่ instance อื่นไม่เห็น
      expect(await page.drive.findChildByProperty(root, 'key', 'lost')).toBeNull();
      expect(await page.drive.findChildByProperty(root, 'key', 'kept')).not.toBeNull();
      expect(page.drive.listAll().map((item) => item.name).sort()).toEqual(
        ['TUNS Academic Office (local development)', 'เดิม'].sort(),
      );
    });

    it('reads the index again on a new instance before deciding there are no files yet', async () => {
      const first = instance();
      const root = first.drive.rootFolderId;
      await first.drive.createFolder({ name: 'เดิม', parentId: root, appProperties: { key: 'kept' } });

      let reads = 0;
      channel.failReads = true;
      channel.beforeGet = () => {
        reads += 1;
        if (reads === 2) channel.failReads = false;
      };
      expect(await instance().drive.findChildByProperty(root, 'key', 'kept')).not.toBeNull();
    });

    it('does not record a file whose bytes could not be stored', async () => {
      const page = instance();
      const folder = await page.drive.createFolder({ name: 'คำร้อง', parentId: page.drive.rootFolderId });
      channel.dropWrites = Number.POSITIVE_INFINITY;
      await expect(
        page.drive.uploadFile({ name: 'a.pdf', parentId: folder.id, mimeType: 'application/pdf', data: PDF_BYTES }),
      ).rejects.toThrow();
      channel.dropWrites = 0;
      expect(await instance().drive.findChildByProperty(folder.id, APP_PROPERTY.fileId, 'file-1')).toBeNull();
      expect((await page.drive.health()).ok).toBe(true);
    });
  });
});
