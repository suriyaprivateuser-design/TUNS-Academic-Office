import { expect, test, type Page } from '@playwright/test';
import { decide, expectNoHorizontalOverflow, loginAs, uniqueName } from './helpers';

const START = '2027-01-11';
const END = '2027-01-12';
const DOCUMENT_URL = /\/documents\/memos\/([0-9a-f-]{36})$/;
const EDIT_URL = /\/documents\/memos\/([0-9a-f-]{36})\/edit$/;

/** ชื่อเรื่องของ วก.2 ที่ระบบตั้งจากช่อง “เรื่อง” และ “ร่วมกิจกรรม” */
const wk02Title = (activity: string) => `ขออนุญาตไปราชการ ${activity}`;

/** เปิดแบบ วก.2 แล้วกรอกช่องที่จำเป็น (ชื่อผู้ขอ ตำแหน่ง และวันที่ของบันทึก ระบบเติมจากบัญชีผู้ใช้ให้แล้ว) */
async function fillWk02(page: Page, activity: string) {
  await page.goto('/documents/memos/new/wk02');
  await page.getByRole('group', { name: /^เรื่อง/ }).getByText('ขออนุญาตไปราชการ', { exact: true }).click();
  await page.getByLabel(/ร่วมกิจกรรม/).fill(activity);
  await page.getByLabel(/ณ \(สถานที่\)/).fill('ศูนย์ประชุม (ทดสอบ)');
  await page.getByLabel(/ตั้งแต่วันที่/).fill(START);
  await page.getByLabel(/ถึงวันที่/).fill(END);
}

/** บันทึกฉบับร่างครั้งแรก → ได้เลขอ้างอิง และ URL เปลี่ยนเป็นหน้าของฉบับร่างนี้ */
async function saveDraft(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'บันทึกฉบับร่าง' }).click();
  await page.waitForURL(EDIT_URL);
  await expect(page.getByRole('status').filter({ hasText: 'บันทึกฉบับร่างแล้ว' })).toBeVisible();
  return EDIT_URL.exec(page.url())?.[1] ?? '';
}

/** กดส่ง ยืนยันในกล่องยืนยัน แล้วรอจนถึงหน้ารายละเอียดของเอกสาร */
async function send(page: Page, label: 'ส่งเสนอพิจารณา' | 'ส่งเอกสาร'): Promise<string> {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
  await page.waitForURL(DOCUMENT_URL);
  return DOCUMENT_URL.exec(page.url())?.[1] ?? '';
}

/** เปิดเอกสาร PDF ผ่าน route จริงด้วยสิทธิ์ของผู้ที่เข้าสู่ระบบอยู่ — นับจำนวนหน้าจาก object ของหน้าในไฟล์ */
async function fetchPdf(page: Page, id: string) {
  const response = await page.request.get(`/api/documents/${id}/pdf`);
  const body = await response.body();
  return {
    status: response.status(),
    type: response.headers()['content-type'],
    disposition: response.headers()['content-disposition'] ?? '',
    magic: body.subarray(0, 5).toString('latin1'),
    pages: body.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0,
  };
}

const statusBadge = (page: Page, label: string) => page.getByRole('main').getByText(label, { exact: true }).first();

test.describe('เอกสารตามแบบ วก.', () => {
  test('the catalogue offers every form, and only to those who may prepare it', async ({ page }) => {
    await loginAs(page, 'teacher-sci');
    await page.goto('/documents/memos/new');
    await expect(page.getByRole('heading', { level: 3 })).toHaveCount(13);
    await expect(page.getByRole('link', { name: 'จัดทำ วก.2', exact: true })).toBeVisible();
    // วก.3 จัดทำผ่านระบบขอเวลาเรียน ไม่ใช่ฟอร์มทั่วไป
    await expect(page.getByRole('main').getByRole('link', { name: 'สร้างหนังสือขอเวลาเรียน' })).toHaveAttribute(
      'href',
      '/class-leave/new',
    );
    // แบบของหัวหน้ากลุ่มสาระฯ/งาน: ครูเห็นเหตุผล ไม่เห็นปุ่ม
    await expect(page.getByRole('link', { name: 'จัดทำ วก.11', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'จัดทำ วก.12', exact: true })).toHaveCount(0);
    await expect(page.getByText('จัดทำได้เฉพาะหัวหน้ากลุ่มสาระการเรียนรู้หรือหัวหน้างาน')).toHaveCount(2);
    await expectNoHorizontalOverflow(page);

    // เปิดด้วย URL โดยตรงก็ไม่ได้ฟอร์ม (Server ตรวจสิทธิ์ ไม่ใช่เพียงซ่อนปุ่ม)
    await page.goto('/documents/memos/new/wk11');
    await expect(page.getByText('แบบ วก.11 จัดทำโดยหัวหน้ากลุ่มสาระการเรียนรู้หรือหัวหน้างาน')).toBeVisible();
    await expect(page.getByRole('button', { name: 'บันทึกฉบับร่าง' })).toHaveCount(0);
    await page.goto('/documents/memos/new/wk03');
    await expect(page).toHaveURL(/\/class-leave\/new$/);

    await loginAs(page, 'head-sci');
    await page.goto('/documents/memos/new');
    await expect(page.getByRole('link', { name: 'จัดทำ วก.11', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'จัดทำ วก.12', exact: true })).toBeVisible();
  });

  test('วก.2 is not sent while required fields are missing or the dates are out of order', async ({ page }) => {
    await loginAs(page, 'teacher-sci');
    await page.goto('/documents/memos/new/wk02');
    await page.getByRole('button', { name: 'ส่งเสนอพิจารณา' }).click();
    // ชื่อผู้ขอ ตำแหน่ง และวันที่ของบันทึกถูกเติมให้แล้ว เหลือ 5 ช่องที่ต้องกรอกเอง
    await expect(page.getByText('ยังมี 5 จุดที่ต้องแก้ไขก่อนส่ง').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'กรุณาเลือกเรื่อง' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'กรุณาเลือกตั้งแต่วันที่' })).toBeVisible();
    await expect(page.getByLabel(/ณ \(สถานที่\)/)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/documents\/memos\/new\/wk02$/);

    // กดข้อที่ต้องแก้ → ไปที่ช่องนั้น
    await page.getByRole('button', { name: 'กรุณากรอกร่วมกิจกรรม' }).click();
    await expect(page.getByLabel(/ร่วมกิจกรรม/)).toBeFocused();

    await fillWk02(page, uniqueName('อบรม'));
    await page.getByLabel(/ถึงวันที่/).fill('2027-01-08');
    await page.getByRole('button', { name: 'ส่งเสนอพิจารณา' }).click();
    await expect(page.getByText('ยังมี 1 จุดที่ต้องแก้ไขก่อนส่ง').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม' })).toBeVisible();
    await expect(page.getByLabel(/ถึงวันที่/)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // ยังไม่มีฉบับร่างเกิดขึ้นจากการกดส่งที่ไม่ผ่าน
    await expect(page).toHaveURL(/\/documents\/memos\/new\/wk02$/);
    await expectNoHorizontalOverflow(page);
  });

  test('วก.2: draft → sent → three decisions → the approved document prints as a PDF', async ({ page }) => {
    test.setTimeout(180_000);
    const activity = uniqueName('อบรมหลักสูตรฐานสมรรถนะ');
    const title = wk02Title(activity);
    await loginAs(page, 'teacher-sci');
    await fillWk02(page, activity);
    const id = await saveDraft(page);
    await expect(page.getByText(/^WK02-\d{4}-\d{4}$/)).toBeVisible();

    // ฉบับร่างอยู่ครบหลังโหลดหน้าใหม่ และดูตัวอย่างเอกสารได้ (หน้าเดียว ยังไม่มีหน้าประวัติการพิจารณา)
    await page.reload();
    await expect(page.getByLabel(/ร่วมกิจกรรม/)).toHaveValue(activity);
    await expect(page.getByLabel(/ตั้งแต่วันที่/)).toHaveValue(START);
    await expect(page.getByRole('link', { name: /ดูตัวอย่างเอกสาร \(PDF\)/ })).toHaveAttribute(
      'href',
      `/api/documents/${id}/pdf?inline=1`,
    );
    const draft = await fetchPdf(page, id);
    expect(draft).toMatchObject({ status: 200, type: 'application/pdf', magic: '%PDF-', pages: 1 });

    // กล่องยืนยันแสดงเส้นทางการพิจารณาที่จะใช้จริง: หัวหน้ากลุ่มสาระฯ → รองผู้อำนวยการ → ผู้อำนวยการ
    await page.getByRole('button', { name: 'ส่งเสนอพิจารณา' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'ส่งเอกสารเข้าสู่การพิจารณา' })).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveCount(3);
    await expect(dialog.getByRole('listitem').nth(0)).toContainText('หัวหน้ากลุ่มสาระฯ/งาน ตรวจสอบ');
    await expect(dialog.getByRole('listitem').nth(2)).toContainText('ผู้อำนวยการโรงเรียนพิจารณา');
    await dialog.getByRole('button', { name: 'ส่งเสนอพิจารณา' }).click();
    await page.waitForURL(DOCUMENT_URL);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(statusBadge(page, 'รอตรวจสอบ')).toBeVisible();
    const steps = page.getByRole('list', { name: 'ขั้นตอนการพิจารณา' });
    await expect(steps.getByText('หัวหน้ากลุ่มสาระฯ/งาน ตรวจสอบ')).toBeVisible();

    // ส่งแล้วแก้ไขไม่ได้
    await page.goto(`/documents/memos/${id}/edit`);
    await expect(page).toHaveURL(new RegExp(`/documents/memos/${id}$`));

    await decide(page, 'head-sci', title, 'approve');
    // ผู้พิจารณาเปิดเอกสารที่ตนพิจารณาได้ แม้ไม่ใช่เจ้าของ
    expect((await fetchPdf(page, id)).status).toBe(200);
    await decide(page, 'deputy', title, 'approve', 'เห็นควรอนุญาต');
    await decide(page, 'director', title, 'approve');

    await loginAs(page, 'teacher-sci');
    await page.goto(`/documents/memos/${id}`);
    await expect(statusBadge(page, 'อนุมัติ')).toBeVisible();
    await expect(steps.getByText('เห็นควรอนุญาต')).toBeVisible();
    // เอกสารที่อนุมัติแล้ว: หน้าของแบบ + หน้าข้อมูลประกอบของระบบ (ประวัติการพิจารณา)
    const approved = await fetchPdf(page, id);
    expect(approved).toMatchObject({ status: 200, type: 'application/pdf', magic: '%PDF-', pages: 2 });
    expect(approved.disposition).toContain('attachment');
    expect(decodeURIComponent(approved.disposition)).toMatch(/วก\.2-WK02-\d{4}-\d{4}\.pdf/);
    await expect(page.getByRole('link', { name: /เปิดเอกสาร \(PDF\)/ })).toHaveAttribute(
      'href',
      `/api/documents/${id}/pdf?inline=1`,
    );
    await page.goto('/documents/memos');
    await expect(page.getByRole('row').filter({ hasText: title }).getByText('อนุมัติ', { exact: true })).toBeVisible();

    // ครูต่างกลุ่มสาระฯ ที่ไม่เกี่ยวข้อง: ไม่พบเอกสาร ทั้งหน้าเว็บและไฟล์ PDF
    await loginAs(page, 'teacher-tha');
    await page.goto(`/documents/memos/${id}`);
    await expect(page.getByText('ไม่พบรายการที่ต้องการ')).toBeVisible();
    await expect(page.getByText(activity)).toHaveCount(0);
    expect((await fetchPdf(page, id)).status).toBe(404);
  });

  test('วก.2: a returned document goes back to its owner, who edits and sends it again', async ({ page }) => {
    test.setTimeout(120_000);
    const activity = uniqueName('ประชุมเชิงปฏิบัติการ');
    const title = wk02Title(activity);
    await loginAs(page, 'teacher-sci');
    await fillWk02(page, activity);
    const id = await saveDraft(page);
    await send(page, 'ส่งเสนอพิจารณา');

    await decide(page, 'head-sci', title, 'return', 'กรุณาระบุพาหนะที่ใช้เดินทาง');

    await loginAs(page, 'teacher-sci');
    await page.goto(`/documents/memos/${id}`);
    await expect(statusBadge(page, 'ส่งกลับแก้ไข')).toBeVisible();
    await expect(page.getByText(/ถูกส่งกลับแก้ไขโดย/)).toBeVisible();
    await expect(page.getByText('กรุณาระบุพาหนะที่ใช้เดินทาง').first()).toBeVisible();
    await page.getByRole('link', { name: 'แก้ไขและส่งใหม่' }).click();
    await page.waitForURL(EDIT_URL);
    await expect(page.getByText('เอกสารนี้ถูกส่งกลับให้แก้ไข')).toBeVisible();
    await page.getByLabel(/โดยพาหนะ/).fill('รถยนต์ราชการ');
    // กดส่งทันทีขณะยังไม่ได้บันทึก: ระบบบันทึกก่อน แล้วจึงเปิดกล่องยืนยัน
    await send(page, 'ส่งเสนอพิจารณา');
    await expect(page.getByText('แก้ไขครั้งที่ 1')).toBeVisible();
    await expect(statusBadge(page, 'รอตรวจสอบ')).toBeVisible();
    await expect(page.getByText('รถยนต์ราชการ')).toBeVisible();

    // หัวหน้ากลุ่มสาระฯ ได้รับฉบับแก้ไขกลับมาพิจารณาอีกครั้ง
    await loginAs(page, 'head-sci');
    await page.goto('/documents/approvals');
    await expect(page.getByRole('row').filter({ hasText: title }).getByText('รอคุณ', { exact: true })).toBeVisible();
  });

  test('วก.2: the owner cancels a document under consideration, with a reason', async ({ page }) => {
    test.setTimeout(120_000);
    const activity = uniqueName('สัมมนาวิชาการ');
    const title = wk02Title(activity);
    await loginAs(page, 'teacher-sci');
    await fillWk02(page, activity);
    const id = await saveDraft(page);
    await send(page, 'ส่งเสนอพิจารณา');

    await page.getByRole('button', { name: 'ยกเลิกเอกสาร' }).click();
    const dialog = page.getByRole('dialog');
    // เอกสารที่ส่งแล้วต้องระบุเหตุผล
    await dialog.getByRole('button', { name: 'ยกเลิกเอกสาร' }).click();
    await expect(dialog.getByRole('alert')).toContainText('กรุณาระบุเหตุผล');
    await dialog.getByRole('textbox').fill('กิจกรรมถูกเลื่อนออกไป');
    await dialog.getByRole('button', { name: 'ยกเลิกเอกสาร' }).click();
    await expect(dialog).toBeHidden();
    await expect(statusBadge(page, 'ยกเลิก')).toBeVisible();
    await expect(page.getByRole('link', { name: 'แก้ไขต่อ' })).toHaveCount(0);
    await page.goto(`/documents/memos/${id}/edit`);
    await expect(page).toHaveURL(new RegExp(`/documents/memos/${id}$`));

    // ผู้พิจารณาไม่มีเอกสารนี้รอพิจารณาอีกต่อไป
    await loginAs(page, 'head-sci');
    await page.goto('/documents/approvals');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: title }).getByText('รอคุณ', { exact: true })).toHaveCount(0);
  });

  test('วก.5 has no approval steps: it is sent to the academic office and can be reopened for editing', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const purpose = uniqueName('เข้าค่ายวิชาการ');
    await loginAs(page, 'teacher-sci');
    await page.goto('/documents/memos/new/wk05');
    await page.getByLabel(/^เพื่อ/).fill(purpose);
    await page.getByLabel(/วันที่ทำกิจกรรม/).fill(START);
    await page.getByLabel(/ณ \(สถานที่\)/).fill('ค่ายพักแรม (ทดสอบ)');
    // ระบุช่องด้วยชื่อเต็ม: คำว่า “ครู” ตรงกับป้ายชื่อผู้ใช้ในแถบด้านบนด้วย
    const students = page.getByRole('textbox', { name: 'นักเรียน(จำเป็น)', exact: true });
    await students.fill('40');
    await page.getByRole('textbox', { name: 'ครู(จำเป็น)', exact: true }).fill('3');
    await page.getByLabel(/ออกเดินทางวันที่/).fill(START);
    await page.getByLabel(/กลับถึงสถานศึกษาวันที่/).fill(END);
    // แบบที่มีส่วนต้องทำบนกระดาษ บอกไว้ในหน้ากรอก
    await expect(page.getByText('ส่วนที่ต้องทำบนเอกสารที่พิมพ์')).toBeVisible();

    // กดส่งตั้งแต่ยังไม่มีฉบับร่าง: ระบบบันทึกให้ แล้วเปิดกล่องยืนยันในหน้าของฉบับร่าง
    await page.getByRole('button', { name: 'ส่งเอกสาร', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'ส่งเอกสารถึงสำนักงานวิชาการ' })).toBeVisible();
    await expect(page).toHaveURL(EDIT_URL);
    await dialog.getByRole('button', { name: 'ส่งเอกสาร', exact: true }).click();
    await page.waitForURL(DOCUMENT_URL);
    const id = DOCUMENT_URL.exec(page.url())?.[1] ?? '';
    await expect(statusBadge(page, 'ส่งเอกสารแล้ว')).toBeVisible();
    await expect(page.getByText(/ไม่มีขั้นตอนพิจารณาในระบบ เอกสารนี้ส่งถึงสำนักงานวิชาการแล้ว/)).toBeVisible();
    const sent = await fetchPdf(page, id);
    // สองหน้าตามแบบของโรงเรียน: หนังสือถึงผู้ปกครอง และแบบตอบรับกับประวัตินักเรียน — ไม่มีหน้าประวัติการพิจารณา
    expect(sent).toMatchObject({ status: 200, type: 'application/pdf', magic: '%PDF-', pages: 2 });

    // ขอแก้ไขหลังส่ง: ต้องให้เหตุผล เอกสารกลับเป็นฉบับร่าง แล้วส่งใหม่เป็นฉบับแก้ไข
    await page.getByRole('button', { name: 'ขอแก้ไข' }).click();
    await expect(dialog.getByRole('heading', { name: 'ขอแก้ไขเอกสารที่ส่งแล้ว' })).toBeVisible();
    await dialog.getByRole('textbox').fill('แก้จำนวนนักเรียน');
    await dialog.getByRole('button', { name: 'ขอแก้ไข' }).click();
    await page.waitForURL(EDIT_URL);
    await expect(students).toHaveValue('40');
    await students.fill('42');
    await send(page, 'ส่งเอกสาร');
    await expect(page.getByText('แก้ไขครั้งที่ 1')).toBeVisible();
    await expect(statusBadge(page, 'ส่งเอกสารแล้ว')).toBeVisible();
    await expect(page.getByText('42 คน', { exact: true })).toBeVisible();
  });
});
