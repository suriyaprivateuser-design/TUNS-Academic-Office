import { expect, test } from '@playwright/test';
import { loginAs } from './helpers';

/**
 * พฤติกรรมของ component กลางที่ทุกหน้าใช้ร่วมกัน (โครงหน้า, คำอธิบายลอย)
 * การคืนโฟกัสเมื่อหน้าต่างปิดตรวจอยู่ในการทดสอบของหน้าที่ใช้หน้าต่างนั้น (เช่น library.spec.ts)
 */
test.describe('โครงหน้าและ component กลาง', () => {
  test('a tooltip opens for keyboard focus, not when focus is handed back after a mouse action', async ({ page }) => {
    await loginAs(page, 'teacher-tha');
    await page.goto('/workspace');
    const bell = page.getByRole('button', { name: /^การแจ้งเตือน/ });
    const tooltip = page.getByRole('tooltip');

    // ผู้ใช้เมาส์: โฟกัสที่สคริปต์ย้ายมาให้ (แบบเดียวกับตอนหน้าต่างปิดแล้วคืนโฟกัสให้ปุ่มเดิม) ไม่เปิดคำอธิบายค้างไว้
    await page.getByRole('heading', { level: 1 }).click();
    await bell.evaluate((element: HTMLElement) => element.focus());
    await expect(bell).toBeFocused();
    await expect(tooltip).toHaveCount(0);

    // ผู้ใช้แป้นพิมพ์: Tab มาถึงปุ่มแล้วเห็นคำอธิบาย และ Esc ปิดได้
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(bell).toBeFocused();
    await expect(tooltip).toHaveText('การแจ้งเตือน');
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
  });
});
