import { describe, expect, it } from 'vitest';
import { AcademicServices, ServiceCategories } from '@/schemas/database/service-hub';
import { createTestContext } from '../helpers/context';

async function seedService() {
  const ctx = createTestContext();
  const uow = ctx.db.unitOfWork({ action: 'test.seed', actorId: null });
  const category = ctx.db.repo(ServiceCategories).insert({
    code: 'test',
    name_th: 'ทดสอบ',
    name_en: null,
    description: null,
    sort_order: 1,
    is_visible: true,
  });
  const service = ctx.db.repo(AcademicServices).insert({
    category_id: category.id,
    name_th: 'ระบบทดสอบ',
    name_en: null,
    description: null,
    owner_unit: null,
    link_type: 'external',
    url: null,
    internal_path: null,
    icon: 'academic',
    color: 'rose',
    status: 'active',
    is_visible: true,
    is_pinned: false,
    audience: 'all',
    sort_order: 1,
  });
  await uow.add(category, service).commit();
  return { ...ctx, serviceId: service.id };
}

describe('UnitOfWork', () => {
  it('merges repeated updates of one row into a single mutation', async () => {
    const { db, serviceId } = await seedService();
    const repo = db.repo(AcademicServices);
    const uow = db.unitOfWork({ action: 'test.merge', actorId: null });
    uow.add(repo.update(serviceId, { name_th: 'ชื่อใหม่', is_pinned: true }, 1));
    // ผู้เรียกอีกชั้น (เช่น Approval Engine) แก้แถวเดิมในคำสั่งเดียวกัน
    uow.add(repo.update(serviceId, { status: 'maintenance', is_pinned: false }));
    expect(uow.size).toBe(1);
    await uow.commit();
    expect(await repo.byId(serviceId)).toMatchObject({
      name_th: 'ชื่อใหม่',
      status: 'maintenance',
      is_pinned: false,
      version: 2,
    });
  });

  it('keeps the optimistic lock when only one of the merged updates carries it', async () => {
    const { db, serviceId } = await seedService();
    const repo = db.repo(AcademicServices);
    const uow = db.unitOfWork({ action: 'test.merge', actorId: null });
    uow.add(repo.update(serviceId, { name_th: 'ชื่อใหม่' }));
    uow.add(repo.update(serviceId, { status: 'offline' }, 7));
    await expect(uow.commit()).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await repo.byId(serviceId)).toMatchObject({ name_th: 'ระบบทดสอบ', status: 'active', version: 1 });
  });

  it('refuses two different expected versions for the same row', async () => {
    const { db, serviceId } = await seedService();
    const repo = db.repo(AcademicServices);
    const uow = db.unitOfWork({ action: 'test.merge', actorId: null });
    uow.add(repo.update(serviceId, { name_th: 'ก' }, 1));
    expect(() => uow.add(repo.update(serviceId, { name_th: 'ข' }, 2))).toThrow(/expectedVersion/);
  });

  it('cannot be committed twice', async () => {
    const { db, serviceId } = await seedService();
    const uow = db.unitOfWork({ action: 'test.once', actorId: null });
    uow.add(db.repo(AcademicServices).update(serviceId, { is_pinned: true }));
    await uow.commit();
    await expect(uow.commit()).rejects.toThrow(/already committed/);
  });
});
