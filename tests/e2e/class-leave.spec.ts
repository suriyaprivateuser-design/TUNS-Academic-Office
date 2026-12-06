import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow, loginAs, uniqueName, type Persona } from './helpers';

// วันจันทร์และวันอังคารในอนาคต (ตารางเรียนสาธิตเป็นรายสัปดาห์ จึงไม่ขึ้นกับวันที่รันการทดสอบ)
const MONDAY = '2027-01-11';
const TUESDAY = '2027-01-12';
const CHAIN: Persona[] = ['head-sci', 'staff', 'academic-head', 'deputy', 'director'];
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n');

/** กรอกฟอร์ม 5 ขั้นจนถึงหน้าตรวจสอบ: นักเรียน ม.5/2 ทั้งห้อง + ม.4/1 หนึ่งคน วันจันทร์คาบ 1–2 */
async function fillRequest(page: Page, name: string, options: { attach?: boolean } = {}) {
  await page.goto('/class-leave/new');
  await page.getByLabel(/ชื่อกิจกรรม/).fill(name);
  await page.getByLabel(/สถานที่/).fill('หอประชุมโรงเรียน (ทดสอบ)');
  await page.getByLabel(/เหตุผลและความจำเป็น/).fill('ได้รับหนังสือเชิญจากหน่วยงานจัดการแข่งขัน');
  await page.getByRole('button', { name: 'ถัดไป' }).click();
  // บันทึกฉบับร่างครั้งแรก → ได้เลขอ้างอิง และ URL เปลี่ยนเป็นหน้าของฉบับร่างนี้
  await page.waitForURL(/\/class-leave\/[0-9a-f-]{36}\/edit/);
  const id = /class-leave\/([0-9a-f-]{36})\/edit/.exec(page.url())?.[1] ?? '';
  await expect(page.getByText(/^CL-\d{4}-\d{4}$/)).toBeVisible();

  // ขั้นที่ 2: ค้นหารายคน + เลือกทั้งห้อง (ข้ามห้องได้)
  const results = page.getByRole('list', { name: 'ผลการค้นหานักเรียน' });
  await page.getByRole('searchbox', { name: 'ค้นหานักเรียน' }).fill('04101');
  await expect(results.getByRole('listitem')).toHaveCount(1);
  await results.getByRole('checkbox').click();
  await page.getByRole('searchbox', { name: 'ค้นหานักเรียน' }).fill('');
  await page.getByLabel('ระดับชั้น').selectOption('5');
  await page.getByLabel('ห้องเรียน').selectOption('demo-room-5-2');
  await page.getByRole('button', { name: /เลือกทั้งห้อง ม\.5\/2/ }).click();
  await expect(page.getByText(/เลือกแล้ว 16 คน/)).toBeVisible();
  await page.getByRole('button', { name: 'ถัดไป' }).click();

  // ขั้นที่ 3: วันและคาบ → ระบบคำนวณคาบเรียนที่กระทบจากตารางเรียน
  await page.locator('#cl-day-start').fill(MONDAY);
  const picker = page.getByRole('group', { name: 'คาบที่ขอของวันที่จะเพิ่ม' });
  await picker.getByRole('button', { name: 'คาบ 1', exact: true }).click();
  await picker.getByRole('button', { name: 'คาบ 2', exact: true }).click();
  await page.getByRole('button', { name: 'เพิ่มวัน' }).click();
  await expect(page.getByRole('table', { name: 'คาบเรียนที่ได้รับผลกระทบ' })).toBeVisible();
  await page.getByRole('button', { name: 'ถัดไป' }).click();

  // ขั้นที่ 4: เอกสารประกอบ (ไม่บังคับ)
  if (options.attach) {
    await page.locator('#cl-attachments').setInputFiles({ name: 'หนังสือเชิญ.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByRole('list', { name: 'เอกสารประกอบ' }).getByRole('paragraph').filter({ hasText: 'หนังสือเชิญ.pdf' })).toBeVisible();
  }
  await page.getByRole('button', { name: 'ถัดไป' }).click();
  await expect(page.getByText('ข้อมูลครบแล้ว พร้อมส่งเสนออนุมัติ')).toBeVisible();
  return id;
}

async function submit(page: Page) {
  await page.getByRole('button', { name: 'ส่งเสนออนุมัติ' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ส่งเสนออนุมัติ' }).click();
  await page.waitForURL(/\/class-leave\/[0-9a-f-]{36}$/);
}

/** ผู้พิจารณาเปิดจากกล่องงาน แล้วดำเนินการ */
async function decide(page: Page, persona: Persona, title: string, action: 'approve' | 'return', comment?: string) {
  await loginAs(page, persona);
  await page.goto('/documents/approvals');
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByText('รอคุณพิจารณา', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: action === 'approve' ? /^(ผ่านการตรวจสอบ|อนุมัติ)$/ : 'ส่งกลับแก้ไข' }).click();
  const dialog = page.getByRole('dialog');
  if (comment) await dialog.getByRole('textbox').fill(comment);
  await dialog.getByRole('button', { name: action === 'approve' ? /^(ผ่านการตรวจสอบ|อนุมัติ)$/ : 'ส่งกลับแก้ไข' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('รอคุณพิจารณา', { exact: true })).toHaveCount(0);
}

test.describe('หนังสือขอเวลาเรียน', () => {
  test('the form refuses to continue without an activity name and shows what is missing', async ({ page }) => {
    await loginAs(page, 'teacher-sci');
    await page.goto('/class-leave/new');
    await page.getByRole('button', { name: 'ถัดไป' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'กรุณาระบุชื่อกิจกรรม' })).toBeVisible();
    await expect(page).toHaveURL(/\/class-leave\/new$/);
    await expectNoHorizontalOverflow(page);
  });

  test('a draft is saved along the way and survives a reload', async ({ page }) => {
    const name = uniqueName('ค่ายวิทยาศาสตร์');
    await loginAs(page, 'teacher-sci');
    await fillRequest(page, name, { attach: true });
    await page.reload();
    // กลับมาที่ขั้นล่าสุดพร้อมข้อมูลเดิม: นักเรียน วัน/คาบ และไฟล์แนบ
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'นักเรียน 16 คน' })).toBeVisible();
    await expect(page.getByText(/คาบ 1, 2/).first()).toBeVisible();
    await expect(page.getByRole('paragraph').filter({ hasText: 'หนังสือเชิญ.pdf' })).toBeVisible();
    await page.goto('/class-leave');
    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row.getByText('ฉบับร่าง')).toBeVisible();
  });

  test('request → five approvals → teachers are notified and see only their own students', async ({ page }) => {
    test.setTimeout(180_000);
    const name = uniqueName('แข่งขันตอบปัญหาวิทยาศาสตร์');
    await loginAs(page, 'teacher-sci');
    const id = await fillRequest(page, name, { attach: true });

    // เส้นทางการพิจารณาที่แสดงก่อนส่งต้องตรงกับที่ใช้จริง
    const route = page.locator('section', { has: page.getByRole('heading', { name: 'เส้นทางการพิจารณา' }) });
    await expect(route.getByRole('listitem')).toHaveCount(5);
    await submit(page);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.getByRole('list', { name: 'ขั้นตอนการพิจารณา' }).getByText('หัวหน้ากลุ่มสาระตรวจสอบ')).toBeVisible();
    // ส่งแล้วแก้ไขไม่ได้
    await page.goto(`/class-leave/${id}/edit`);
    await expect(page).toHaveURL(new RegExp(`/class-leave/${id}$`));

    // หนังสือ PDF สร้างได้จริงและเป็นไฟล์ PDF
    const pdf = await page.request.get(`/api/class-leave/${id}/pdf`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

    for (const persona of CHAIN) await decide(page, persona, name, 'approve');

    await loginAs(page, 'teacher-sci');
    await page.goto(`/class-leave/${id}`);
    await expect(page.getByRole('main').getByText('อนุมัติ', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/แจ้งครูที่เกี่ยวข้องแล้ว \d+ คน/)).toBeVisible();

    // ครูผู้สอนคาบที่กระทบ: ได้รับแจ้ง เห็นเฉพาะส่วนของตน และกดรับทราบได้
    await loginAs(page, 'teacher-soc');
    await page.goto('/class-leave/notices');
    const notice = page.getByRole('listitem').filter({ hasText: name });
    await expect(notice.getByRole('button', { name: /รับทราบ/ })).toBeVisible();
    await notice.getByRole('link', { name: 'ดูรายชื่อและคาบ' }).click();
    await expect(page.getByText('คุณเห็นเฉพาะส่วนที่เกี่ยวข้องกับคุณ')).toBeVisible();
    await expect(page.getByText('คาบของฉัน')).toBeVisible();
    // ไม่เห็นนักเรียน ม.4/1 ที่ไม่ได้อยู่ในคาบของตน และไม่มีเอกสารประกอบ/หนังสือฉบับเต็ม
    await expect(page.getByText('04101')).toHaveCount(0);
    await expect(page.getByRole('paragraph').filter({ hasText: 'หนังสือเชิญ.pdf' })).toHaveCount(0);
    expect((await page.request.get(`/api/class-leave/${id}/pdf`)).status()).toBe(403);
    await page.getByRole('button', { name: 'รับทราบ' }).click();
    await expect(page.getByText('คุณรับทราบแล้ว')).toBeVisible();

    // บุคลากรที่ไม่เกี่ยวข้อง: ไม่พบคำร้อง
    await loginAs(page, 'teacher-tha');
    await page.goto(`/class-leave/${id}`);
    // หน้าเว็บตอบแบบ streaming จึงตรวจจากเนื้อหา: ต้องเป็นหน้า “ไม่พบ” และไม่มีข้อมูลของคำร้องหลุดออกมา
    await expect(page.getByText('ไม่พบรายการที่ต้องการ')).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
    expect((await page.request.get(`/api/class-leave/${id}/pdf`)).status()).toBe(404);
  });

  test('a returned request goes back to its owner, who edits and resubmits', async ({ page }) => {
    test.setTimeout(120_000);
    const name = uniqueName('ศึกษาดูงาน');
    await loginAs(page, 'teacher-sci');
    const id = await fillRequest(page, name);
    await submit(page);

    await decide(page, 'head-sci', name, 'return', 'กรุณาระบุครูผู้ควบคุมเพิ่มเติม');

    await loginAs(page, 'teacher-sci');
    await page.goto(`/class-leave/${id}`);
    await expect(page.getByText('กรุณาระบุครูผู้ควบคุมเพิ่มเติม').first()).toBeVisible();
    await page.getByRole('link', { name: 'แก้ไขและส่งใหม่' }).click();
    await expect(page.getByText(/ถูกส่งกลับแก้ไขโดย/)).toBeVisible();
    const stepper = page.getByRole('navigation', { name: 'ขั้นตอนของแบบฟอร์มขอเวลาเรียน' });
    await stepper.getByRole('button', { name: /ข้อมูลกิจกรรม/ }).click();
    await page.getByLabel('วัตถุประสงค์').fill('เพิ่มครูผู้ควบคุมตามข้อเสนอแนะ');
    await stepper.getByRole('button', { name: /ตรวจสอบและส่ง/ }).click();
    await expect(page.getByText('บันทึกฉบับร่างแล้ว')).toBeVisible();
    await submit(page);
    await expect(page.getByText('แก้ไขครั้งที่ 1')).toBeVisible();

    // หัวหน้ากลุ่มสาระได้รับเอกสารฉบับแก้ไขกลับมาพิจารณาอีกครั้ง
    await loginAs(page, 'head-sci');
    await page.goto('/class-leave/approvals');
    await expect(page.getByRole('row').filter({ hasText: name }).getByText('รอคุณ')).toBeVisible();
  });

  test('two approvers cannot both decide the same step', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const name = uniqueName('อบรมเชิงปฏิบัติการ');
    await loginAs(page, 'teacher-sci');
    await fillRequest(page, name);
    await submit(page);
    await decide(page, 'head-sci', name, 'approve');

    // ขั้นสำนักงานวิชาการ: ผู้ดูแลระบบไม่มีสิทธิ์อนุมัติ จึงใช้เจ้าหน้าที่คนเดียวจากสองหน้าต่าง
    await loginAs(page, 'staff');
    await page.goto('/documents/approvals');
    await page.getByRole('link', { name }).click();
    await page.waitForURL(/\/documents\/approvals\/[0-9a-f-]{36}$/);
    await expect(page.getByText('รอคุณพิจารณา', { exact: true })).toBeVisible();
    const second = await browser.newContext({ storageState: await page.context().storageState() });
    const other = await second.newPage();
    await other.goto(page.url());
    await expect(other.getByText('รอคุณพิจารณา', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: /^(ผ่านการตรวจสอบ|อนุมัติ)$/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^(ผ่านการตรวจสอบ|อนุมัติ)$/ }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    // หน้าต่างที่สองยังเห็นสถานะเดิม: การกดต้องถูกปฏิเสธ ไม่ใช่อนุมัติซ้ำหรือข้ามขั้น
    await other.getByRole('button', { name: 'ส่งกลับแก้ไข' }).click();
    await other.getByRole('dialog').getByRole('textbox').fill('ทดสอบการกดชนกัน');
    await other.getByRole('dialog').getByRole('button', { name: 'ส่งกลับแก้ไข' }).click();
    await expect(other.getByRole('dialog').getByRole('alert')).toBeVisible();
    await second.close();

    await page.reload();
    await expect(page.getByText('หัวหน้ากลุ่มบริหารวิชาการพิจารณา').first()).toBeVisible();
    await expect(page.getByText('ทดสอบการกดชนกัน')).toHaveCount(0);
  });
});
