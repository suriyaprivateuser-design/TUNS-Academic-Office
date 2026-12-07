/**
 * พิมพ์แบบ วก.1–วก.13 ด้วยตัวจัดหน้าของระบบ เพื่อตรวจรูปแบบกับไฟล์ต้นฉบับของโรงเรียน
 *
 *   npm run forms:render -- <โฟลเดอร์ปลายทาง> [wk01 wk02 …]     (ไม่ระบุแบบ = ทั้ง 13 แบบ)
 *
 * ได้ไฟล์ของแต่ละแบบ 4 ชุด — เฉพาะหน้าของแบบ ไม่มีลายน้ำ บรรทัดอ้างอิง และหน้าข้อมูลประกอบของระบบ
 *   <id>-blank.pdf    แบบเปล่า: ใช้เทียบกับต้นฉบับด้วย compare.py
 *   <id>-filled.pdf   กรอกข้อมูลตัวอย่าง พร้อมผลการพิจารณา
 *   <id>-long.pdf     ข้อความยาวและรายการจำนวนมาก: ตรวจการเพิ่มบรรทัดและการขึ้นหน้าใหม่ด้วย layout_check.py
 *   <id>-xlong.pdf    ยาวเป็นพิเศษ (รวมความเห็นของผู้พิจารณาหลายบรรทัด)
 *
 * ข้อมูลที่ใช้เป็นข้อมูลสมมติทั้งหมด (tests/helpers/form-samples.ts) — วิธีตรวจดู README.md ในโฟลเดอร์นี้
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ACADEMIC_FORMS, type AcademicFormDef, type FormValues } from '@/config/academic-forms';
import { SYSTEM } from '@/config/school';
import { drawAcademicForm, type FormPdfData } from '@/lib/pdf/academic-forms';
import { PdfBuilder } from '@/lib/pdf/builder';
import { drawClassLeaveForm, type ClassLeaveLetterData } from '@/lib/pdf/class-leave-letter';
import { continuationSheet, type PdfSigner } from '@/lib/pdf/form-parts';
import { FormSheet } from '@/lib/pdf/form-sheet';
import { FORM_SAMPLES } from '../../tests/helpers/form-samples';

const NONE: PdfSigner = { name: null, decision: null, decidedAt: null, actingName: null, comment: null };
const signer = (
  name: string,
  comment: string | null = null,
  decision: PdfSigner['decision'] = 'approved',
): PdfSigner => ({ name, decision, decidedAt: '2026-12-03T04:30:00Z', actingName: null, comment });

/** ทำข้อมูลตัวอย่างให้ยาวขึ้น: ตาราง 14 แถว (บางแถวข้อความยาว) และข้อความยาวซ้ำ 4 เท่า */
function longer(values: FormValues): FormValues {
  const result: FormValues = {};
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object') {
      const rows = value as Record<string, string>[];
      result[key] = Array.from({ length: 14 }, (_, index) => {
        const row = { ...(rows[index % rows.length] ?? {}) };
        for (const [cellKey, cell] of Object.entries(row)) {
          if (index % 3 === 1 && /[ก-๙]/.test(cell) && cell.length > 6) {
            row[cellKey] = `${cell} ${cell} (รายการที่ ${index + 1})`;
          }
        }
        return row;
      });
    } else if (typeof value === 'string' && value.length > 40) {
      result[key] = `${value} ${value} ${value} ${value}`;
    } else {
      result[key] = value;
    }
  }
  return result;
}

const manyNames = (count: number) =>
  Array.from({ length: count }, (_, index) => `ครูสาธิต ลำดับที่${index + 1} นามสกุลสมมติ`).join(', ');

/** ค่าที่ยาวเป็นพิเศษของบางแบบ */
const LONG_EXTRA: Record<string, FormValues> = {
  wk12: {
    topics: ['attendance', 'interim', 'midterm'],
    requesterName: 'ว่าที่ร้อยตรีหญิงสาธิต นามสกุลสมมติยาวเป็นพิเศษ',
    unitName: 'วิทยาศาสตร์และเทคโนโลยี (งานส่งเสริมความเป็นเลิศทางวิชาการ)',
    attendanceNames: manyNames(14),
    interimComplete: '10',
    interimIncomplete: '8',
    interimNames: manyNames(9),
    midtermNames: manyNames(22),
  },
};

const LONG_COMMENT = Array.from(
  { length: 9 },
  (_, index) =>
    `เห็นควรอนุญาตตามเสนอ โดยให้ผู้รับผิดชอบกำกับดูแลความปลอดภัยของนักเรียนตลอดการเดินทาง (ข้อ ${index + 1})`,
).join(' ');

/** ปิดเอกสารโดยมีเฉพาะหน้าของแบบ (และใบต่อ ถ้ามีข้อความที่แบบรับไม่พอ) */
async function formPages(code: string, draw: (sheet: FormSheet) => void): Promise<Uint8Array> {
  const pdf = new PdfBuilder({ title: code, creationDate: new Date(0) });
  const sheet = new FormSheet(pdf);
  draw(sheet);
  continuationSheet(pdf, code, sheet.overflow);
  return pdf.finish({ footer: '' });
}

function genericData(values: FormValues, signed: boolean, comment: string | null = null): FormPdfData {
  return {
    schoolName: SYSTEM.schoolNameTh,
    schoolAddress: null,
    referenceNo: 'วก-2569-0001',
    contentVersion: 1,
    statusLabel: signed ? 'อนุมัติ' : 'ฉบับร่าง',
    watermark: null,
    values,
    ownerName: 'ครูสาธิต วิทยาศาสตร์',
    signers: signed
      ? {
          departmentHead: signer('ครูสาธิต หัวหน้ากลุ่มสาระ', comment),
          deputy: signer('ครูสาธิต รองผู้อำนวยการ', comment ?? 'เห็นควรอนุญาต'),
          director: signer('ครูสาธิต ผู้อำนวยการ', comment),
        }
      : { departmentHead: NONE, deputy: NONE, director: NONE },
    approvals: null,
  };
}

async function renderGeneric(def: AcademicFormDef): Promise<Record<string, Uint8Array>> {
  const sample = FORM_SAMPLES[def.id as keyof typeof FORM_SAMPLES];
  const extra = LONG_EXTRA[def.id] ?? {};
  const page = (data: FormPdfData) => formPages(def.code, (sheet) => drawAcademicForm(sheet, def, data));
  return {
    blank: await page(genericData({}, false)),
    filled: await page(genericData(sample, true)),
    long: await page(genericData({ ...longer(sample), ...extra }, true)),
    xlong: await page(genericData({ ...longer(longer(sample)), ...extra }, true, LONG_COMMENT)),
  };
}

const BLANK_LETTER: ClassLeaveLetterData = {
  schoolName: SYSTEM.schoolNameTh,
  referenceNo: 'CL-2569-0001',
  requestVersion: 1,
  statusLabel: 'ฉบับร่าง',
  watermark: null,
  documentDate: '',
  termLabel: null,
  activityName: '',
  activityTypeLabel: '',
  location: null,
  rationale: null,
  objective: null,
  ownerName: '',
  ownerPosition: null,
  ownerDuty: null,
  departmentName: null,
  coOwnerNames: [],
  startDate: null,
  endDate: null,
  timeRange: null,
  days: [],
  students: [],
  impacts: [],
  isDraftPreview: true,
  approvals: null,
  signers: { deputy: NONE, director: NONE },
};

const students = (count: number): ClassLeaveLetterData['students'] =>
  Array.from({ length: count }, (_, index) => ({
    code: String(index + 1).padStart(5, '0'),
    name: `นักเรียนสาธิต ลำดับที่${index + 1} นามสกุลสมมติ`,
    classroomName: `ม.${4 + (index % 3)}/${1 + (index % 5)}`,
    studentNo: 1 + (index % 40),
  }));

const FILLED_LETTER: ClassLeaveLetterData = {
  ...BLANK_LETTER,
  statusLabel: 'อนุมัติ',
  documentDate: '2026-12-01',
  activityName: 'ค่ายวิทยาศาสตร์ (สาธิต)',
  activityTypeLabel: 'ค่าย',
  location: 'หอประชุมโรงเรียน (สาธิต)',
  ownerName: 'ครูสาธิต วิทยาศาสตร์',
  ownerPosition: 'ครู',
  ownerDuty: { kind: 'teacher', unitName: 'วิทยาศาสตร์และเทคโนโลยี' },
  startDate: '2026-12-07',
  endDate: '2026-12-08',
  timeRange: { start: '08:30', end: '16:30' },
  students: students(12),
  isDraftPreview: false,
  signers: { deputy: signer('ครูสาธิต รองผู้อำนวยการ'), director: signer('ครูสาธิต ผู้อำนวยการ') },
};

const LONG_LETTER: ClassLeaveLetterData = {
  ...FILLED_LETTER,
  activityName:
    'การแข่งขันตอบปัญหาวิทยาศาสตร์ ระดับเขตพื้นที่การศึกษา และค่ายพัฒนาศักยภาพนักเรียนห้องเรียนพิเศษวิทยาศาสตร์ คณิตศาสตร์ เทคโนโลยี (สาธิต)',
  location: 'ศูนย์วิทยาศาสตร์เพื่อการศึกษา (สาธิต) อาคารนิทรรศการชั้น 2 ห้องประชุมใหญ่ ฝั่งทิศตะวันออก',
  ownerName: 'ว่าที่ร้อยตรีหญิงสาธิต นามสกุลสมมติยาวเป็นพิเศษ',
  ownerPosition: 'ครูชำนาญการพิเศษ',
  ownerDuty: { kind: 'departmentHead', unitName: 'สังคมศึกษา ศาสนา และวัฒนธรรม' },
  students: students(96),
  signers: { deputy: signer('ครูสาธิต รองผู้อำนวยการ', null, 'rejected'), director: NONE },
};

async function renderLetter(): Promise<Record<string, Uint8Array>> {
  const page = (data: ClassLeaveLetterData) => formPages('วก.3', (sheet) => drawClassLeaveForm(sheet, data));
  return {
    blank: await page(BLANK_LETTER),
    filled: await page(FILLED_LETTER),
    long: await page(LONG_LETTER),
    xlong: await page({ ...LONG_LETTER, students: students(240) }),
  };
}

async function main(): Promise<void> {
  const [outDir, ...requested] = process.argv.slice(2);
  if (!outDir) {
    console.error('ระบุโฟลเดอร์ปลายทาง: npm run forms:render -- <โฟลเดอร์ปลายทาง> [wk01 wk02 …]');
    process.exit(2);
  }
  const ids = requested.length > 0 ? requested : ACADEMIC_FORMS.map((def) => def.id);
  mkdirSync(outDir, { recursive: true });
  for (const id of ids) {
    const def = ACADEMIC_FORMS.find((item) => item.id === id);
    if (!def) throw new Error(`ไม่รู้จักแบบ ${id}`);
    const files = def.linked ? await renderLetter() : await renderGeneric(def);
    for (const [kind, bytes] of Object.entries(files)) {
      writeFileSync(path.join(outDir, `${id}-${kind}.pdf`), bytes);
    }
    console.log(`${def.code}  →  ${path.join(outDir, `${id}-{${Object.keys(files).join(',')}}.pdf`)}`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
