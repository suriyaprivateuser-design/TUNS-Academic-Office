import { crc32 } from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { afterSaving, expectNoHorizontalOverflow, loginAs, uniqueName } from './helpers';

// ── ไฟล์ทดสอบ สร้างในหน่วยความจำ ───────────────────────────────────────────────────────────
// เนื้อไฟล์ไม่ซ้ำกันทุกครั้ง: ระบบเตือนเมื่อเนื้อไฟล์เหมือนกับเอกสารอื่นในคลังทุกไบต์ และฐานข้อมูลใช้ร่วมกันทั้งชุดทดสอบ
interface TestFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const stamp = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const pdf = (name: string): TestFile => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from(`%PDF-1.7\n% ${stamp()}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`),
});

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
/** รูป PNG 1×1 จุดที่เปิดได้จริง ตามด้วยไบต์ที่ไม่ซ้ำ (ตัวอ่าน PNG ไม่สนใจข้อมูลหลังส่วนปิดท้ายของรูป) */
const png = (name: string): TestFile => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.concat([PNG_1X1, Buffer.from(stamp())]),
});

/** ไฟล์ .docx ขั้นต่ำ: zip ที่มี word/document.xml หนึ่งรายการ เก็บแบบไม่บีบอัด */
function docx(name: string): TestFile {
  const entry = Buffer.from('word/document.xml');
  const body = Buffer.from(`<?xml version="1.0"?><w:document><!-- ${stamp()} --></w:document>`);
  const record = (signature: number, size: number) => {
    const bytes = Buffer.alloc(size);
    bytes.writeUInt32LE(signature, 0);
    return bytes;
  };
  const local = record(0x04034b50, 30);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc32(body), 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(body.length, 22);
  local.writeUInt16LE(entry.length, 26);
  const central = record(0x02014b50, 46);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc32(body), 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(body.length, 24);
  central.writeUInt16LE(entry.length, 28);
  const end = record(0x06054b50, 22);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + entry.length, 12);
  end.writeUInt32LE(local.length + entry.length + body.length, 16);
  return {
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.concat([local, entry, body, central, entry, end]),
  };
}

// ── ตัวช่วยของหน้าคลังเอกสาร ───────────────────────────────────────────────────────────────
const FILE_URL = /^\/api\/files\/[0-9a-f-]{36}$/;

const cards = (page: Page) => page.getByRole('list', { name: 'ไฟล์เอกสาร' }).getByRole('listitem');

/** การ์ดของเอกสารในมุมมองการ์ด */
const cardOf = (page: Page, title: string) =>
  cards(page).filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) });

const views = (page: Page) => page.getByRole('navigation', { name: 'มุมมองเอกสาร' });

interface UploadOptions {
  category: string;
  documents: { file: TestFile; title: string }[];
  access?: 'บุคลากรทุกคน' | 'เฉพาะกลุ่มสาระ' | 'จำกัด';
  department?: string;
}

/** นำเข้าเอกสารใหม่จนระบบยืนยันการจัดเก็บ (หน้าต่างปิดเองเมื่อทุกไฟล์จัดเก็บเรียบร้อย) */
async function upload(page: Page, options: UploadOptions): Promise<void> {
  await page.getByRole('button', { name: 'อัปโหลดเอกสาร' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'อัปโหลดเอกสารเข้าคลัง' });
  await dialog.getByLabel(/^หมวดหมู่/).selectOption({ label: options.category });
  if (options.access) await dialog.getByLabel('ผู้ที่เปิดเอกสารได้').selectOption({ label: options.access });
  if (options.department) {
    await dialog.getByLabel(/^กลุ่มสาระเจ้าของเอกสาร/).selectOption({ label: options.department });
  }
  await dialog.locator('#library-upload-files').setInputFiles(options.documents.map((item) => item.file));
  for (const { file, title } of options.documents) {
    await dialog.getByLabel(`ชื่อเอกสารของ ${file.name}`, { exact: true }).fill(title);
  }
  await dialog.getByRole('button', { name: /^อัปโหลด/ }).click();
  await expect(dialog).toBeHidden();
  for (const { title } of options.documents) await expect(cardOf(page, title)).toBeVisible();
}

/** เปิดหน้าต่างรายละเอียดของเอกสารจากรายการที่แสดงอยู่ */
async function openDetail(page: Page, title: string): Promise<Locator> {
  await page.getByRole('button', { name: title, exact: true }).click();
  const detail = page.getByRole('dialog', { name: title });
  await expect(detail).toBeVisible();
  return detail;
}

/** ลิงก์ดาวน์โหลดเวอร์ชันปัจจุบัน (ปลายทางที่ตรวจสิทธิ์ทุกครั้ง) */
async function downloadHref(detail: Locator): Promise<string> {
  const href = await detail.getByRole('link', { name: 'ดาวน์โหลด', exact: true }).getAttribute('href');
  expect(href).toMatch(FILE_URL);
  return href as string;
}

test.describe('คลังเอกสารกลาง', () => {
  test('staff uploads a document: stored only once the server confirms, then found in every view', async ({ page }) => {
    const title = uniqueName('คู่มือการวัดผล');
    const file = pdf('คู่มือการวัดและประเมินผล.pdf');
    await loginAs(page, 'staff');
    await page.goto('/library');
    await expect(page.getByRole('heading', { level: 1, name: 'คลังเอกสารกลาง' })).toBeVisible();
    // ที่เก็บไฟล์ของการทดสอบไม่ใช่ Google Drive และหน้าจอต้องบอกตามจริง
    await expect(page.getByText('ยังไม่ได้เชื่อมต่อ Google Drive')).toBeVisible();

    await page.getByRole('button', { name: 'อัปโหลดเอกสาร' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'อัปโหลดเอกสารเข้าคลัง' });
    const send = dialog.getByRole('button', { name: /^อัปโหลด/ });
    await expect(send).toBeDisabled();

    // ไฟล์ชนิดที่ไม่รับถูกปฏิเสธทันทีพร้อมเหตุผล และไม่ถูกส่งไปยังระบบ
    await dialog
      .locator('#library-upload-files')
      .setInputFiles([file, { name: 'บันทึก.txt', mimeType: 'text/plain', buffer: Buffer.from('ข้อความ') }]);
    const rows = dialog.getByRole('list', { name: 'ไฟล์ที่เลือก' }).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'บันทึก.txt' }).getByRole('alert')).toContainText('ไม่รองรับไฟล์ชนิดนี้');

    // ยังไม่เลือกหมวดหมู่: ไม่ส่งไฟล์ และบอกช่องที่ยังขาด
    await dialog.getByLabel(`ชื่อเอกสารของ ${file.name}`, { exact: true }).fill(title);
    await send.click();
    await expect(dialog.getByRole('alert').filter({ hasText: 'กรุณาเลือกหมวดหมู่' })).toBeVisible();
    await expect(dialog.getByText('จัดเก็บแล้ว', { exact: true })).toHaveCount(0);

    // “จัดเก็บแล้ว” แสดงเมื่อระบบยืนยันแล้วเท่านั้น และหน้าต่างไม่ปิดเองเมื่อยังมีไฟล์ที่ไม่ได้จัดเก็บให้ผู้ใช้อ่าน
    await dialog.getByLabel(/^หมวดหมู่/).selectOption({ label: 'คู่มือ' });
    await send.click();
    await expect(rows.filter({ hasText: file.name }).getByText('จัดเก็บแล้ว', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/จัดเก็บแล้ว 1 จาก 2 ไฟล์/)).toBeVisible();
    await dialog.getByRole('button', { name: 'เสร็จสิ้น' }).click();
    await expect(dialog).toBeHidden();

    // การ์ด: ชื่อเอกสารที่ตั้ง และชื่อไฟล์ตามมาตรฐานที่ระบบตั้งให้
    await expect(cardOf(page, title).getByText(/^TUNS-LIB-\d{4}-\d{4}-v01\.pdf$/)).toBeVisible();
    await expect(page.getByText('บันทึก.txt')).toHaveCount(0);

    // “ไฟล์ของฉัน” และโฟลเดอร์ของหมวดหมู่ (ระบบจัดไฟล์เข้าโฟลเดอร์ให้เอง)
    await views(page).getByRole('button', { name: /^ไฟล์ของฉัน/ }).click();
    await expect(page).toHaveURL(/\/library\?view=mine$/);
    await expect(cardOf(page, title)).toBeVisible();
    const tree = page.getByRole('tree', { name: 'โฟลเดอร์เอกสาร' });
    await tree.getByRole('treeitem', { name: /^คู่มือ/ }).locator('> div').click();
    await expect(page).toHaveURL(/\/library\?folder=[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 2, name: 'คู่มือ', exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'ตำแหน่งของโฟลเดอร์' }).getByRole('button')).toHaveText([
      'เอกสารทั้งหมด',
      /คลังเอกสารกลาง/,
    ]);
    await expect(cardOf(page, title)).toBeVisible();

    // ปุ่มย้อนกลับของเบราว์เซอร์พากลับไปยังมุมมองก่อนหน้า
    await page.goBack();
    await expect(page.getByRole('heading', { level: 2, name: 'ไฟล์ของฉัน' })).toBeVisible();

    // มุมมองรายการ: ดาวน์โหลดได้ไฟล์เดิมทุกไบต์ และรูปแบบที่เลือกยังอยู่หลังโหลดหน้าใหม่
    await page.getByRole('button', { name: 'แสดงแบบรายการ' }).click();
    const table = page.getByRole('table', { name: /^รายการไฟล์/ });
    const row = table.getByRole('row').filter({ hasText: title });
    const href = await row.getByRole('link', { name: `ดาวน์โหลด ${title}` }).getAttribute('href');
    expect(href).toMatch(FILE_URL);
    const download = await page.request.get(href as string);
    expect(download.status()).toBe(200);
    expect(download.headers()['content-disposition']).toMatch(/^attachment/);
    expect(Buffer.compare(await download.body(), file.buffer)).toBe(0);
    await page.reload();
    await expect(table.getByRole('row').filter({ hasText: title })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test('search and the five filters narrow the list, and clearing them brings everything back', async ({ page }) => {
    // คำเฉพาะของรอบนี้ ใช้ค้นให้เหลือเฉพาะเอกสารสองฉบับที่การทดสอบนี้นำเข้า
    const run = uniqueName('ชุดกรอง');
    const rule = `ระเบียบการวัดผล ${run}`;
    const map = `ผังอาคารเรียน ${run}`;
    await loginAs(page, 'staff');
    await page.goto('/library');
    await upload(page, { category: 'ระเบียบ', documents: [{ file: pdf('ระเบียบการวัดผล.pdf'), title: rule }] });
    await upload(page, {
      category: 'ประกาศ',
      department: 'คณิตศาสตร์',
      documents: [{ file: png('ผังอาคารเรียน.png'), title: map }],
    });

    const search = page.getByRole('searchbox', { name: 'ค้นหาเอกสารในคลัง' });
    const filter = (name: string) => page.getByRole('combobox', { name });
    const only = async (title: string) => {
      await expect(cards(page)).toHaveCount(1);
      await expect(cardOf(page, title)).toBeVisible();
    };

    await search.fill(run);
    await expect(cards(page)).toHaveCount(2);
    await expect(page.getByText('พบ 2 รายการ', { exact: true })).toBeVisible();

    await filter('กรองตามชนิดไฟล์').selectOption({ label: 'รูปภาพ' });
    await only(map);
    await filter('กรองตามชนิดไฟล์').selectOption({ label: 'PDF' });
    await only(rule);
    await filter('กรองตามชนิดไฟล์').selectOption('');

    await filter('กรองตามหมวดหมู่').selectOption({ label: 'ประกาศ' });
    await only(map);
    await filter('กรองตามหมวดหมู่').selectOption('');

    await filter('กรองตามกลุ่มสาระ').selectOption({ label: 'คณิตศาสตร์' });
    await only(map);
    await filter('กรองตามกลุ่มสาระ').selectOption('');

    // ทั้งสองฉบับนำเข้าในปีการศึกษาและภาคเรียนปัจจุบัน (ตัวเลือกแรกคือปีล่าสุด)
    await filter('กรองตามปีการศึกษา').selectOption({ index: 1 });
    await filter('กรองตามภาคเรียน').selectOption({ index: 1 });
    await expect(cards(page)).toHaveCount(2);
    await filter('กรองตามชนิดไฟล์').selectOption({ label: 'Word' });
    await expect(page.getByText(`ไม่พบเอกสารที่ตรงกับ “${run}”`)).toBeVisible();

    // ล้างครั้งเดียว: คำค้นและตัวกรองทุกตัวกลับเป็นค่าเริ่มต้น
    await page.getByRole('button', { name: 'ล้างการค้นหาและตัวกรอง' }).first().click();
    await expect(search).toHaveValue('');
    for (const name of ['กรองตามหมวดหมู่', 'กรองตามปีการศึกษา', 'กรองตามภาคเรียน', 'กรองตามกลุ่มสาระ', 'กรองตามชนิดไฟล์']) {
      await expect(filter(name)).toHaveValue('');
    }
    await expect(cardOf(page, rule)).toBeVisible();
    await expect(cardOf(page, map)).toBeVisible();

    // ค้นจากชื่อไฟล์เดิมของผู้ใช้ก็พบ
    await search.fill('ผังอาคารเรียน.png');
    await expect(cardOf(page, map)).toBeVisible();
    await expect(cardOf(page, rule)).toHaveCount(0);
  });

  test('a PDF previews in the page; a new version keeps the old one in the history', async ({ page }) => {
    const title = uniqueName('ปฏิทินวิชาการ');
    const first = pdf('ปฏิทินวิชาการ.pdf');
    const second = pdf('ปฏิทินวิชาการ_ฉบับแก้ไข.pdf');
    await loginAs(page, 'staff');
    await page.goto('/library');
    await upload(page, { category: 'ปฏิทิน', documents: [{ file: first, title }] });

    const detail = await openDetail(page, title);
    await expect(page).toHaveURL(/\/library\?doc=[0-9a-f-]{36}$/);
    const documentUrl = page.url();
    await expect(detail.getByText(/^TUNS-LIB-\d{4}-\d{4}-v01\.pdf$/)).toBeVisible();
    await expect(detail.getByText('ปฏิทินวิชาการ.pdf', { exact: true })).toBeVisible();

    // ตัวอย่างในหน้า: เบราว์เซอร์ที่มีตัวแสดง PDF ใช้กรอบในหน้า เบราว์เซอร์ที่ไม่มีได้ลิงก์เปิดในแท็บใหม่ — ปลายทางเดียวกัน
    const hasViewer = await page.evaluate(() => navigator.pdfViewerEnabled);
    const inlineUrl = hasViewer
      ? await detail.locator('iframe').getAttribute('src')
      : await detail.getByRole('link', { name: 'เปิดในแท็บใหม่' }).getAttribute('href');
    expect(inlineUrl).toMatch(/^\/api\/files\/[0-9a-f-]{36}\?inline=1$/);
    const inline = await page.request.get(inlineUrl as string);
    expect(inline.status()).toBe(200);
    expect(inline.headers()['content-type']).toBe('application/pdf');
    expect(inline.headers()['content-disposition']).toMatch(/^inline/);
    expect(inline.headers()['x-content-type-options']).toBe('nosniff');

    const history = detail.getByRole('list', { name: 'ประวัติเวอร์ชัน' }).getByRole('listitem');
    await expect(history).toHaveCount(1);
    const firstUrl = await downloadHref(detail);

    // เวอร์ชันใหม่: ชื่อไฟล์ในระบบเปลี่ยนเป็น v02 เอกสารเดิมยังเปิดอยู่ และเวอร์ชันเก่ายังดาวน์โหลดได้
    await detail.getByRole('button', { name: 'อัปโหลดเวอร์ชันใหม่' }).click();
    const versionDialog = page.getByRole('dialog', { name: 'อัปโหลดเวอร์ชันใหม่' });
    await expect(versionDialog.getByLabel(/^ชื่อเอกสาร/)).toHaveValue(title);
    await versionDialog.locator('#library-upload-files').setInputFiles(second);
    await versionDialog.getByRole('button', { name: 'อัปโหลดเวอร์ชันใหม่' }).click();
    await expect(versionDialog).toBeHidden();
    // หน้าต่างที่ซ้อนอยู่ปิดแล้ว โฟกัสกลับไปที่ปุ่มที่เปิดมัน (ไม่หลุดไปต้นหน้า)
    await expect(detail.getByRole('button', { name: 'อัปโหลดเวอร์ชันใหม่' })).toBeFocused();
    await expect(detail.getByText(/^TUNS-LIB-\d{4}-\d{4}-v02\.pdf$/)).toBeVisible();
    await expect(history).toHaveCount(2);
    await expect(history.first()).toContainText('เวอร์ชัน 2');
    await expect(history.first()).toContainText('ปัจจุบัน');
    await expect(history.last()).toContainText('เวอร์ชัน 1');
    const secondUrl = await downloadHref(detail);
    expect(secondUrl).not.toBe(firstUrl);
    expect(Buffer.compare(await (await page.request.get(secondUrl)).body(), second.buffer)).toBe(0);
    const oldHref = await history.last().getByRole('link', { name: /^ดาวน์โหลดเวอร์ชัน 1/ }).getAttribute('href');
    expect(oldHref).toBe(firstUrl);
    expect(Buffer.compare(await (await page.request.get(firstUrl)).body(), first.buffer)).toBe(0);

    // ปิดด้วย Esc ครั้งเดียว โฟกัสกลับไปที่ชื่อเอกสารที่กดเปิด แล้วการ์ดแสดงเลขเวอร์ชันใหม่
    await page.keyboard.press('Escape');
    await expect(detail).toBeHidden();
    await expect(page.getByRole('button', { name: title, exact: true })).toBeFocused();
    await expect(page).toHaveURL(/\/library$/);
    await expect(cardOf(page, title).getByText('เวอร์ชัน 2')).toBeVisible();

    // ลิงก์ของเอกสารชี้ที่ตัวเอกสาร ไม่ใช่เวอร์ชัน จึงยังเปิดได้หลังมีเวอร์ชันใหม่
    await page.goto(documentUrl);
    await expect(page.getByRole('dialog', { name: title })).toBeVisible();
    await page.keyboard.press('Escape');

    // ค้นหาจากช่องค้นหาของระบบ แล้วเปิดเอกสารได้ตรงจากผลการค้นหา
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder('ค้นหาระบบ เอกสาร เลขอ้างอิง หรือชื่อกิจกรรม').fill(title);
    await page.getByRole('option', { name: title }).click();
    await expect(page.getByRole('dialog', { name: title })).toBeVisible();
    await expect(page).toHaveURL(documentUrl);
  });

  test('an image previews in the page, a Word file offers a download instead', async ({ page }) => {
    const picture = uniqueName('ผังที่นั่งสอบ');
    const form = uniqueName('แบบส่งแผนการสอน');
    await loginAs(page, 'staff');
    await page.goto('/library');
    await upload(page, {
      category: 'แบบฟอร์ม',
      documents: [
        { file: png('ผังที่นั่งสอบ.png'), title: picture },
        { file: docx('แบบส่งแผนการสอน.docx'), title: form },
      ],
    });

    const image = (await openDetail(page, picture)).getByRole('img', { name: `ตัวอย่างเอกสาร: ${picture}` });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1);
    await page.keyboard.press('Escape');

    const detail = await openDetail(page, form);
    await expect(detail.getByText('ไฟล์ชนิดนี้แสดงตัวอย่างในเบราว์เซอร์ไม่ได้')).toBeVisible();
    await expect(detail.locator('iframe, img')).toHaveCount(0);
    const href = await detail.getByRole('link', { name: 'ดาวน์โหลดไฟล์' }).getAttribute('href');
    expect(href).toMatch(FILE_URL);
    // ขอแบบ inline ก็ยังถูกส่งเป็นไฟล์ดาวน์โหลด: ชนิดที่เบราว์เซอร์แสดงเองไม่ได้ไม่ถูกเปิดในหน้า
    const forced = await page.request.get(`${href}?inline=1`);
    expect(forced.headers()['content-disposition']).toMatch(/^attachment/);
  });

  test('favourites belong to each person and survive a reload', async ({ page }) => {
    const title = uniqueName('แนวปฏิบัติการสอบ');
    await loginAs(page, 'staff');
    await page.goto('/library');
    await upload(page, { category: 'แนวปฏิบัติ', documents: [{ file: pdf('แนวปฏิบัติการสอบ.pdf'), title }] });

    await loginAs(page, 'teacher-sci');
    await page.goto('/library');
    const star = cardOf(page, title).getByRole('button', { name: `เพิ่มในรายการโปรด: ${title}` });
    await afterSaving(page, () => star.click());
    await views(page).getByRole('button', { name: /^รายการโปรด/ }).click();
    await expect(cardOf(page, title)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 2, name: 'รายการโปรด' })).toBeVisible();
    await expect(cardOf(page, title)).toBeVisible();

    // คนอื่นไม่เห็นรายการโปรดของครูคนนี้
    await loginAs(page, 'teacher-mat');
    await page.goto('/library?view=favorites');
    await expect(page.getByRole('heading', { level: 2, name: 'รายการโปรด' })).toBeVisible();
    await expect(cardOf(page, title)).toHaveCount(0);

    // นำออกแล้วหายจากรายการโปรดทันที และยังอยู่ในคลัง
    await loginAs(page, 'teacher-sci');
    await page.goto('/library?view=favorites');
    await afterSaving(page, () =>
      cardOf(page, title).getByRole('button', { name: `นำออกจากรายการโปรด: ${title}` }).click(),
    );
    await expect(cardOf(page, title)).toHaveCount(0);
    await views(page).getByRole('button', { name: /^เอกสารทั้งหมด/ }).click();
    await expect(cardOf(page, title)).toBeVisible();
  });

  test('department-only and restricted documents stay closed to everyone else, also by direct link', async ({
    page,
  }) => {
    const science = uniqueName('แผนการสอนวิทย์');
    const restricted = uniqueName('ร่างคำสั่ง');
    await loginAs(page, 'staff');
    await page.goto('/library');
    await upload(page, {
      category: 'แบบฟอร์ม',
      access: 'เฉพาะกลุ่มสาระ',
      department: 'วิทยาศาสตร์และเทคโนโลยี',
      documents: [{ file: pdf('แผนการสอนวิทย์.pdf'), title: science }],
    });
    await upload(page, {
      category: 'คำสั่ง',
      access: 'จำกัด',
      documents: [{ file: pdf('ร่างคำสั่ง.pdf'), title: restricted }],
    });
    await expect(cardOf(page, science).getByText('จำกัดผู้เข้าถึง')).toBeVisible();
    let detail = await openDetail(page, science);
    const scienceUrl = page.url();
    const scienceFile = await downloadHref(detail);
    await page.keyboard.press('Escape');
    detail = await openDetail(page, restricted);
    const restrictedFile = await downloadHref(detail);

    // ครูกลุ่มสาระวิทยาศาสตร์: เห็นเอกสารของกลุ่มตน ไม่เห็นเอกสารระดับ “จำกัด”
    await loginAs(page, 'teacher-sci');
    await page.goto('/library');
    await expect(cardOf(page, science)).toBeVisible();
    await expect(cardOf(page, restricted)).toHaveCount(0);
    expect((await page.request.get(scienceFile)).status()).toBe(200);
    expect((await page.request.get(restrictedFile)).status()).toBe(404);

    // ครูกลุ่มสาระอื่น: ไม่เห็นทั้งสองฉบับ ลิงก์ของเอกสารและลิงก์ของไฟล์ก็เปิดไม่ได้
    await loginAs(page, 'teacher-mat');
    await page.goto(scienceUrl);
    await expect(page.getByText('ไม่พบเอกสารที่ลิงก์อ้างถึง')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'ปิด', exact: true }).click();
    await expect(page.getByText('ไม่พบเอกสารที่ลิงก์อ้างถึง')).toHaveCount(0);
    await expect(page).toHaveURL(/\/library$/);
    await expect(cardOf(page, science)).toHaveCount(0);
    await expect(cardOf(page, restricted)).toHaveCount(0);
    expect((await page.request.get(scienceFile)).status()).toBe(404);
    expect((await page.request.get(restrictedFile)).status()).toBe(404);

    // ผู้ดูแลระบบ (ผู้จัดการคลัง) เปิดได้ทั้งสองฉบับ
    await loginAs(page, 'admin');
    await page.goto('/library');
    await expect(cardOf(page, science)).toBeVisible();
    await expect(cardOf(page, restricted)).toBeVisible();
  });

  test('only those allowed may upload, and a department head uploads for the own department', async ({ page }) => {
    const title = uniqueName('ใบงานวิทยาศาสตร์');
    for (const persona of ['teacher-sci', 'auditor'] as const) {
      await loginAs(page, persona);
      await page.goto('/library');
      await expect(page.getByRole('heading', { level: 1, name: 'คลังเอกสารกลาง' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'อัปโหลดเอกสาร' })).toHaveCount(0);
    }

    await loginAs(page, 'head-sci');
    await page.goto('/library');
    await page.getByRole('button', { name: 'อัปโหลดเอกสาร' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'อัปโหลดเอกสารเข้าคลัง' });
    // กลุ่มสาระของตนถูกเลือกให้แล้ว เป็นช่องจำเป็น และไม่มีกลุ่มสาระอื่นให้เลือก
    const department = dialog.getByLabel(/^กลุ่มสาระเจ้าของเอกสาร/);
    await expect(department.locator('option')).toHaveText(['เลือกกลุ่มสาระ', 'วิทยาศาสตร์และเทคโนโลยี']);
    await expect(department.locator('option:checked')).toHaveText('วิทยาศาสตร์และเทคโนโลยี');
    await expect(dialog.getByText('กลุ่มสาระเจ้าของเอกสาร')).toContainText('จำเป็น');

    await dialog.getByLabel(/^หมวดหมู่/).selectOption({ label: 'แบบฟอร์ม' });
    await dialog.locator('#library-upload-files').setInputFiles(pdf('ใบงานวิทยาศาสตร์.pdf'));
    await dialog.getByLabel('ชื่อเอกสารของ ใบงานวิทยาศาสตร์.pdf', { exact: true }).fill(title);
    // เลือก “ไม่ระบุกลุ่มสาระ” ไม่ได้: ระบบไม่ส่งไฟล์และบอกช่องที่ต้องเลือก
    await department.selectOption('');
    await dialog.getByRole('button', { name: /^อัปโหลด/ }).click();
    await expect(dialog.getByRole('alert').filter({ hasText: 'กรุณาเลือกกลุ่มสาระ' })).toBeVisible();
    await department.selectOption({ label: 'วิทยาศาสตร์และเทคโนโลยี' });
    await dialog.getByRole('button', { name: /^อัปโหลด/ }).click();
    await expect(dialog).toBeHidden();

    // เอกสารของตน: เพิ่มเวอร์ชันใหม่และจัดเก็บถาวรได้
    const own = await openDetail(page, title);
    await expect(own.getByText('วิทยาศาสตร์และเทคโนโลยี', { exact: true })).toBeVisible();
    await expect(own.getByRole('button', { name: 'อัปโหลดเวอร์ชันใหม่' })).toBeVisible();
    await expect(own.getByRole('button', { name: 'จัดเก็บถาวร' })).toBeVisible();
    await page.keyboard.press('Escape');

    // เอกสารของคนอื่น: หัวหน้ากลุ่มสาระเปิดอ่านได้ แต่ไม่มีปุ่มแก้ไขหรือจัดเก็บถาวร
    const other = uniqueName('ประกาศสำนักงาน');
    await loginAs(page, 'staff');
    await page.goto('/library');
    await upload(page, { category: 'ประกาศ', documents: [{ file: pdf('ประกาศสำนักงาน.pdf'), title: other }] });
    await loginAs(page, 'head-sci');
    await page.goto('/library');
    const foreign = await openDetail(page, other);
    await expect(foreign.getByRole('link', { name: 'ดาวน์โหลด', exact: true })).toBeVisible();
    await expect(foreign.getByRole('button', { name: 'อัปโหลดเวอร์ชันใหม่' })).toHaveCount(0);
    await expect(foreign.getByRole('button', { name: 'จัดเก็บถาวร' })).toHaveCount(0);
  });

  test('archiving withdraws the document for everyone and closes its old links, without deleting the file', async ({
    page,
  }) => {
    const title = uniqueName('หนังสือเวียนเก่า');
    const file = pdf('หนังสือเวียน.pdf');
    await loginAs(page, 'staff');
    await page.goto('/library');
    await upload(page, { category: 'หนังสือเวียน', documents: [{ file, title }] });
    const detail = await openDetail(page, title);
    const documentUrl = page.url();
    const fileUrl = await downloadHref(detail);

    // ก่อนจัดเก็บถาวร ครูเปิดไฟล์จากลิงก์ได้
    await loginAs(page, 'teacher-sci');
    expect((await page.request.get(fileUrl)).status()).toBe(200);

    await loginAs(page, 'staff');
    await page.goto(documentUrl);
    await page.getByRole('dialog', { name: title }).getByRole('button', { name: 'จัดเก็บถาวร' }).click();
    const confirm = page.getByRole('dialog', { name: 'จัดเก็บถาวรเอกสารนี้' });
    await expect(confirm).toContainText(title);
    // ยกเลิกได้ และเอกสารยังอยู่
    await confirm.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(confirm).toBeHidden();
    await expect(page.getByRole('dialog', { name: title })).toBeVisible();
    await expect(page.getByRole('dialog', { name: title }).getByRole('button', { name: 'จัดเก็บถาวร' })).toBeFocused();

    await page.getByRole('dialog', { name: title }).getByRole('button', { name: 'จัดเก็บถาวร' }).click();
    await confirm.getByRole('button', { name: 'จัดเก็บถาวร' }).click();
    await expect(page.getByText('จัดเก็บถาวรแล้ว', { exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/library$/);
    await expect(cardOf(page, title)).toHaveCount(0);
    // เอกสารที่ผู้ใช้เพิ่งจัดเก็บถาวรเอง ไม่ใช่ “ลิงก์ที่หาเอกสารไม่พบ”
    await expect(page.getByText('ไม่พบเอกสารที่ลิงก์อ้างถึง')).toHaveCount(0);
    // ปุ่มที่เปิดหน้าต่างหายไปพร้อมเอกสาร โฟกัสจึงไปอยู่ที่เนื้อหาหลักของหน้า ไม่ตกไปต้นหน้า
    await expect(page.getByRole('main')).toBeFocused();

    // ไฟล์ยังอยู่: ผู้นำเข้ายังเปิดได้ ส่วนคนอื่นเปิดจากลิงก์เดิมไม่ได้แล้ว
    expect(Buffer.compare(await (await page.request.get(fileUrl)).body(), file.buffer)).toBe(0);
    await loginAs(page, 'teacher-sci');
    expect((await page.request.get(fileUrl)).status()).toBe(404);
    await page.goto(documentUrl);
    await expect(page.getByText('ไม่พบเอกสารที่ลิงก์อ้างถึง')).toBeVisible();
    await expect(cardOf(page, title)).toHaveCount(0);

    // ลิงก์ไปยังโฟลเดอร์ที่ไม่มีอยู่ก็แจ้งเช่นกัน แล้วแสดงเอกสารทั้งหมดแทน
    await page.goto('/library?folder=00000000-0000-4000-8000-000000000000');
    await expect(page.getByText('ไม่พบโฟลเดอร์ที่ลิงก์อ้างถึง')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'เอกสารทั้งหมด' })).toBeVisible();
  });
});
