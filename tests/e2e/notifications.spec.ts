import { expect, test } from '@playwright/test';
import { loginAs } from './helpers';

test.describe('ศูนย์การแจ้งเตือน', () => {
  test('lists only my notifications, filters them and marks them read', async ({ page }) => {
    await loginAs(page, 'staff');
    await page.goto('/notifications');
    await expect(page.getByRole('heading', { level: 1, name: 'การแจ้งเตือน' })).toBeVisible();
    const list = page.getByRole('list', { name: 'รายการการแจ้งเตือน' }).getByRole('listitem');
    const all = await list.count();
    expect(all).toBeGreaterThan(0);

    // ยังไม่อ่าน
    await page.getByRole('button', { name: /^ยังไม่อ่าน/ }).click();
    await expect(page).toHaveURL(/show=unread/);
    const unread = await list.count();
    expect(unread).toBeGreaterThan(0);

    // อ่านทีละรายการ
    await list.first().getByRole('button', { name: /^ทำเครื่องหมายว่าอ่านแล้ว/ }).click();
    await expect(list).toHaveCount(unread - 1);

    // อ่านทั้งหมด → ไม่เหลือรายการที่ยังไม่อ่าน และกระดิ่งไม่มีตัวเลข
    if (unread - 1 > 0) {
      await page.getByRole('button', { name: 'อ่านแล้วทั้งหมด' }).click();
      await expect(page.getByText('ไม่พบการแจ้งเตือนตามที่เลือก')).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'การแจ้งเตือน', exact: true })).toBeVisible();

    // กรองตามประเภทที่ไม่มีรายการ แล้วล้างตัวกรอง
    await page.getByLabel('กรองตามประเภท').selectOption({ label: 'การประชุม' });
    await expect(page).toHaveURL(/type=meeting/);
    await page.getByRole('button', { name: 'ดูการแจ้งเตือนทั้งหมด' }).click();
    await expect(list).toHaveCount(all);
  });

  test('the bell links to the notification center', async ({ page }) => {
    await loginAs(page, 'teacher-sci');
    await page.goto('/workspace');
    await page.getByRole('button', { name: /^การแจ้งเตือน/ }).click();
    await page.getByRole('link', { name: 'ดูการแจ้งเตือนทั้งหมด' }).click();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(page.getByRole('heading', { level: 1, name: 'การแจ้งเตือน' })).toBeVisible();
  });
});
