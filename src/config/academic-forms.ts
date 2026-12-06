/**
 * ทะเบียนแบบฟอร์มวิชาการ (วก.1–วก.13) ของโรงเรียน
 *
 * แหล่งที่มา: แบบฟอร์มจริงของกลุ่มบริหารวิชาการ (สรุปถ้อยคำและช่องกรอกไว้ใน docs/ACADEMIC_FORMS.md)
 * ไฟล์นี้เป็น “นิยาม” อย่างเดียว ใช้ร่วมกันทั้งฝั่ง Server (ตรวจข้อมูล สร้าง PDF ตั้งขั้นตอนพิจารณา) และ Client (วาดฟอร์ม)
 *
 * กติกา
 *   - ไม่มีชื่อบุคคลจริงในไฟล์นี้ ชื่อใต้เส้นลงชื่อมาจากฐานข้อมูล (services/form-signers)
 *   - ขั้นตอนพิจารณาตั้งตาม “ช่องลงนาม” ของแบบกระดาษ และปรับได้ภายหลังในตาราง ApprovalWorkflows
 *   - ข้อมูลอ่อนไหวของนักเรียน (วก.5 ส่วนประวัตินักเรียน) ไม่มีช่องกรอกในระบบ — พิมพ์เป็นแบบว่าง
 */

export const FORM_IDS = [
  'wk01',
  'wk02',
  'wk03',
  'wk04',
  'wk05',
  'wk06',
  'wk07',
  'wk08',
  'wk09',
  'wk10',
  'wk11',
  'wk12',
  'wk13',
] as const;

export type FormId = (typeof FORM_IDS)[number];

export interface FormOption {
  value: string;
  label: string;
}

/** ค่าที่ระบบเติมให้ตอนเปิดฟอร์มใหม่ (ผู้ใช้แก้ได้) */
export type PrefillKey =
  | 'displayName'
  | 'position'
  | 'departmentName'
  | 'academicYear'
  | 'semester'
  | 'today'
  | 'thisMonth'
  | 'thisYear';

interface FieldBase {
  key: string;
  label: string;
  required?: boolean;
  help?: string;
  placeholder?: string;
  /** ความกว้างบนจอกว้าง */
  width?: 'full' | 'half' | 'third';
  prefill?: PrefillKey;
  /** แสดงและตรวจช่องนี้เมื่อช่องอื่นมีค่าตามที่กำหนด (ช่องแบบเลือกหลายข้อ = มีข้อนั้นถูกเลือก) */
  showWhen?: { key: string; equals: string };
}

export interface TextFieldDef extends FieldBase {
  type: 'text';
  maxLength?: number;
}

export interface TextAreaFieldDef extends FieldBase {
  type: 'textarea';
  maxLength?: number;
  rows?: number;
}

export interface DateFieldDef extends FieldBase {
  type: 'date';
}

export interface TimeFieldDef extends FieldBase {
  type: 'time';
}

export interface NumberFieldDef extends FieldBase {
  type: 'number';
  max?: number;
  /** จำนวนตำแหน่งทศนิยมที่รับได้ (ค่าเริ่มต้น 0) */
  decimals?: number;
  unit?: string;
}

export interface ChoiceFieldDef extends FieldBase {
  type: 'choice';
  options: readonly FormOption[];
}

export interface ChecksFieldDef extends FieldBase {
  type: 'checks';
  options: readonly FormOption[];
}

export interface TableColumnDef {
  key: string;
  label: string;
  type: 'text' | 'longtext' | 'number' | 'date' | 'choice';
  options?: readonly FormOption[];
  required?: boolean;
  maxLength?: number;
  decimals?: number;
  placeholder?: string;
}

export interface TableFieldDef extends FieldBase {
  type: 'table';
  columns: readonly TableColumnDef[];
  /** คำเรียกหนึ่งแถว ใช้ในปุ่ม “เพิ่ม…” และข้อความแจ้งเตือน */
  rowLabel: string;
  minRows?: number;
  maxRows: number;
  /** ตารางที่แถวถูกกำหนดไว้ในแบบ (เพิ่ม/ลบแถวไม่ได้) */
  fixedRows?: readonly { key: string; label: string }[];
}

export type FormFieldDef =
  | TextFieldDef
  | TextAreaFieldDef
  | DateFieldDef
  | TimeFieldDef
  | NumberFieldDef
  | ChoiceFieldDef
  | ChecksFieldDef
  | TableFieldDef;

export interface FormSectionDef {
  title: string;
  description?: string;
  fields: readonly FormFieldDef[];
}

export type FormRow = Record<string, string>;
export type FormValue = string | string[] | FormRow[];
export type FormValues = Record<string, FormValue>;

export interface FormApprovalStepDef {
  name: string;
  kind: 'review' | 'approve';
  approver: 'department_head' | 'deputy_director' | 'director';
}

export const FORM_GROUPS = [
  { id: 'permission', label: 'ขออนุญาต', description: 'ขออนุญาตไปราชการ นำนักเรียนร่วมกิจกรรม แลกเปลี่ยนคาบสอน และส่งแข่งขัน' },
  { id: 'report', label: 'รายงานผล', description: 'รายงานผลการแข่งขัน การสอนซ่อมเสริม การปฏิบัติงาน และโครงการ' },
  { id: 'record', label: 'บันทึกและติดตาม', description: 'ข้อมูลรายวิชา การสอนแทน และการติดตามสมุดบันทึกการสอน' },
] as const;

export type FormGroupId = (typeof FORM_GROUPS)[number]['id'];

export interface AcademicFormDef {
  id: FormId;
  no: number;
  /** รหัสแบบตามที่พิมพ์มุมกระดาษ */
  code: string;
  title: string;
  /** ใช้เมื่อใด (หนึ่งประโยค) */
  summary: string;
  group: FormGroupId;
  /** staff = บุคลากรทุกคนที่มีสิทธิ์จัดทำเอกสาร, heads = เฉพาะหัวหน้ากลุ่มสาระ/หัวหน้างาน (แบบระบุให้หัวหน้าเป็นผู้รายงาน) */
  authors: 'staff' | 'heads';
  /** ขั้นตอนพิจารณาตามช่องลงนามของแบบ — ว่าง = ไม่มีช่องพิจารณา เอกสาร “ส่ง” แล้วถือว่าจัดทำเสร็จ */
  approval: readonly FormApprovalStepDef[];
  /** ส่วนของแบบที่ต้องดำเนินการบนกระดาษหลังพิมพ์ (ระบบไม่ครอบคลุม) */
  paperNote?: string;
  /** แบบที่ใช้ระบบย่อยอื่นจัดทำแทนฟอร์มทั่วไป */
  linked?: { path: string; label: string; note: string };
  sections: readonly FormSectionDef[];
  /** คู่ช่องวันที่ที่ต้องเรียงลำดับ [เริ่ม, สิ้นสุด] */
  dateOrder?: readonly (readonly [string, string])[];
  /** ชื่อเรื่องของเอกสารจากค่าที่กรอก */
  subject: (values: FormValues) => string;
}

// ── ตัวช่วย ────────────────────────────────────────────────────────────────────

export const text = (values: FormValues, key: string): string => {
  const value = values[key];
  return typeof value === 'string' ? value.trim() : '';
};

export const optionLabel = (options: readonly FormOption[], value: string): string =>
  options.find((option) => option.value === value)?.label ?? '';

const withName = (prefix: string, name: string) => (name ? `${prefix} ${name}` : prefix);

export const THAI_MONTHS: readonly FormOption[] = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
].map((label, index) => ({ value: String(index + 1), label }));

const SEMESTERS: readonly FormOption[] = [
  { value: '1', label: 'ภาคเรียนที่ 1' },
  { value: '2', label: 'ภาคเรียนที่ 2' },
];

const HEAD_DEPUTY_DIRECTOR: readonly FormApprovalStepDef[] = [
  { name: 'หัวหน้ากลุ่มสาระฯ/งาน ตรวจสอบ', kind: 'review', approver: 'department_head' },
  { name: 'รองผู้อำนวยการกลุ่มบริหารวิชาการพิจารณา', kind: 'approve', approver: 'deputy_director' },
  { name: 'ผู้อำนวยการโรงเรียนพิจารณา', kind: 'approve', approver: 'director' },
];

const PLAN_SUMMARY: readonly FormOption[] = [
  { value: 'as_planned', label: 'เป็นไปตามแผน' },
  { value: 'higher', label: 'สูงกว่าที่กำหนดไว้' },
  { value: 'lower', label: 'ต่ำกว่าที่กำหนดไว้' },
];

export const QUALITY_LEVELS: readonly FormOption[] = [
  { value: '5', label: 'มากที่สุด (4.51–5.00)' },
  { value: '4', label: 'มาก (3.51–4.50)' },
  { value: '3', label: 'ปานกลาง (2.51–3.50)' },
  { value: '2', label: 'น้อย (1.51–2.50)' },
  { value: '1', label: 'น้อยที่สุด (1.00–1.50)' },
];

// ── นิยามแบบฟอร์ม ───────────────────────────────────────────────────────────────

const WK01: AcademicFormDef = {
  id: 'wk01',
  no: 1,
  code: 'วก.1',
  title: 'แบบรายงานการขอแลกเปลี่ยนคาบสอน',
  summary: 'ใช้เมื่อต้องไปราชการหรือลาราชการ และขอแลกเปลี่ยนคาบสอนหรือมอบหมายงานให้ครูท่านอื่น',
  group: 'permission',
  authors: 'staff',
  approval: HEAD_DEPUTY_DIRECTOR,
  dateOrder: [['startDate', 'endDate']],
  sections: [
    {
      title: 'ผู้ขอและเหตุผล',
      fields: [
        { key: 'requesterName', type: 'text', label: 'ชื่อผู้ขอแลกเปลี่ยน', required: true, width: 'half', prefill: 'displayName' },
        { key: 'departmentName', type: 'text', label: 'กลุ่มสาระการเรียนรู้', required: true, width: 'half', prefill: 'departmentName' },
        {
          key: 'reason',
          type: 'choice',
          label: 'มีความจำเป็นต้อง',
          required: true,
          options: [
            { value: 'official', label: 'ไปราชการ' },
            { value: 'leave', label: 'ลาราชการ' },
          ],
        },
        { key: 'topic', type: 'text', label: 'เรื่อง', required: true, width: 'half', showWhen: { key: 'reason', equals: 'official' } },
        { key: 'place', type: 'text', label: 'ณ', width: 'half', showWhen: { key: 'reason', equals: 'official' } },
        { key: 'startDate', type: 'date', label: 'ตั้งแต่วันที่', required: true, width: 'third' },
        { key: 'endDate', type: 'date', label: 'ถึงวันที่', required: true, width: 'third' },
        { key: 'totalDays', type: 'number', label: 'รวมเวลา', required: true, width: 'third', decimals: 1, max: 365, unit: 'วัน' },
      ],
    },
    {
      title: 'รายการแลกเปลี่ยนคาบสอน',
      description: 'หนึ่งรายการต่อหนึ่งคาบที่แลกเปลี่ยน ช่อง “ผู้รับแลกเปลี่ยนรับทราบ” เว้นไว้ให้ลงชื่อบนเอกสารที่พิมพ์',
      fields: [
        {
          key: 'exchanges',
          type: 'table',
          label: 'รายการแลกเปลี่ยน',
          rowLabel: 'รายการแลกเปลี่ยน',
          minRows: 1,
          maxRows: 20,
          columns: [
            { key: 'fromCourse', label: 'รายวิชาของผู้ขอ', type: 'text', required: true },
            { key: 'fromDate', label: 'วันที่มอบ', type: 'date', required: true },
            { key: 'fromPeriod', label: 'คาบที่/ช.ม.ที่', type: 'text', maxLength: 20 },
            { key: 'fromClass', label: 'ชั้น', type: 'text', maxLength: 20 },
            { key: 'fromPlace', label: 'สถานที่', type: 'text', maxLength: 60 },
            { key: 'toCourse', label: 'รายวิชาของผู้รับแลกเปลี่ยน', type: 'text' },
            { key: 'toDate', label: 'วันที่ปฏิบัติแทนกัน', type: 'date' },
            { key: 'toPeriod', label: 'คาบที่/ช.ม.ที่ (ผู้รับ)', type: 'text', maxLength: 20 },
            { key: 'toClass', label: 'ชั้น (ผู้รับ)', type: 'text', maxLength: 20 },
            { key: 'toPlace', label: 'สถานที่ (ผู้รับ)', type: 'text', maxLength: 60 },
            { key: 'partnerName', label: 'ชื่อครูผู้รับแลกเปลี่ยน', type: 'text', required: true },
            { key: 'note', label: 'หมายเหตุ', type: 'text' },
          ],
        },
      ],
    },
    {
      title: 'ภาระงานนอกเหนือจากคาบสอน (ถ้ามี)',
      fields: [
        {
          key: 'duties',
          type: 'table',
          label: 'ภาระงานที่มอบหมาย',
          rowLabel: 'ภาระงาน',
          maxRows: 10,
          columns: [
            { key: 'duty', label: 'ภาระงานที่ได้รับมอบ', type: 'text', required: true },
            { key: 'substitute', label: 'ผู้ปฏิบัติหน้าที่แทน', type: 'text', required: true },
            { key: 'note', label: 'หมายเหตุ', type: 'text' },
          ],
        },
      ],
    },
  ],
  subject: (values) =>
    `ขอแลกเปลี่ยนคาบสอน${text(values, 'reason') === 'leave' ? ' (ลาราชการ)' : text(values, 'topic') ? ` เพื่อไปราชการ เรื่อง ${text(values, 'topic')}` : ' (ไปราชการ)'}`,
};

const WK02_PURPOSES: readonly FormOption[] = [
  { value: 'official', label: 'ขออนุญาตไปราชการ' },
  { value: 'students', label: 'ขออนุญาตพานักเรียนไปนอกสถานศึกษา' },
];

const WK02: AcademicFormDef = {
  id: 'wk02',
  no: 2,
  code: 'วก.2',
  title: 'บันทึกข้อความ ขออนุญาตไปราชการ / พานักเรียนไปนอกสถานศึกษา',
  summary: 'ใช้ขออนุญาตผู้อำนวยการเพื่อไปราชการ หรือพานักเรียนไปร่วมกิจกรรมนอกสถานศึกษา',
  group: 'permission',
  authors: 'staff',
  approval: HEAD_DEPUTY_DIRECTOR,
  dateOrder: [['startDate', 'endDate']],
  sections: [
    {
      title: 'เรื่องและผู้ขออนุญาต',
      fields: [
        { key: 'purpose', type: 'choice', label: 'เรื่อง', required: true, options: WK02_PURPOSES },
        { key: 'memoNo', type: 'text', label: 'ที่ (เลขที่บันทึกข้อความ ถ้ามี)', width: 'half', maxLength: 60 },
        { key: 'memoDate', type: 'date', label: 'วันที่ของบันทึก', required: true, width: 'half', prefill: 'today' },
        { key: 'requesterName', type: 'text', label: 'ชื่อผู้ขออนุญาต', required: true, width: 'half', prefill: 'displayName' },
        { key: 'position', type: 'text', label: 'ตำแหน่ง', required: true, width: 'half', prefill: 'position' },
        { key: 'unitName', type: 'text', label: 'กลุ่มสาระ/งาน', width: 'half', prefill: 'departmentName' },
        { key: 'teacherCount', type: 'number', label: 'พร้อมด้วยครู', width: 'half', max: 500, unit: 'คน' },
        { key: 'teacherNames', type: 'textarea', label: 'ได้แก่ (รายชื่อครูที่ไปด้วย)', rows: 2, maxLength: 1000 },
        {
          key: 'studentCount',
          type: 'number',
          label: 'จำนวนนักเรียน',
          required: true,
          width: 'half',
          max: 5000,
          unit: 'คน',
          showWhen: { key: 'purpose', equals: 'students' },
        },
      ],
    },
    {
      title: 'กิจกรรมและการเดินทาง',
      fields: [
        { key: 'activity', type: 'text', label: 'ร่วมกิจกรรม', required: true },
        { key: 'organizer', type: 'text', label: 'ของ (หน่วยงานผู้จัด)', width: 'half' },
        { key: 'place', type: 'text', label: 'ณ (สถานที่)', required: true, width: 'half' },
        { key: 'province', type: 'text', label: 'จังหวัด', width: 'third', maxLength: 60 },
        { key: 'startDate', type: 'date', label: 'ตั้งแต่วันที่', required: true, width: 'third' },
        { key: 'endDate', type: 'date', label: 'ถึงวันที่', required: true, width: 'third' },
        { key: 'startTime', type: 'time', label: 'ตั้งแต่เวลา', width: 'third' },
        { key: 'endTime', type: 'time', label: 'ถึงเวลา', width: 'third' },
        { key: 'vehicle', type: 'text', label: 'โดยพาหนะ', width: 'third', maxLength: 100 },
        { key: 'route', type: 'text', label: 'เดินทางตามเส้นทาง' },
      ],
    },
    {
      title: 'เอกสารแนบ',
      description: 'ตามระเบียบกระทรวงศึกษาธิการว่าด้วยการพานักเรียนและนักศึกษาไปนอกสถานที่ — เลือกรายการที่แนบมากับบันทึกนี้',
      fields: [
        {
          key: 'attachments',
          type: 'checks',
          label: 'เอกสารแนบ',
          options: [
            { value: 'teachers', label: 'รายชื่อครู (ครูผู้ควบคุม 1 : 30)' },
            { value: 'students', label: 'รายชื่อนักเรียน' },
            { value: 'duties', label: 'แบบมอบหมายภาระหน้าที่' },
            { value: 'parents', label: 'แบบขออนุญาตผู้ปกครอง' },
          ],
        },
        {
          key: 'hireDay',
          type: 'checks',
          label: 'กรณีใช้รถรับจ้าง ประเภทไม่ค้างคืน',
          options: [
            { value: 'registration', label: 'สำเนาทะเบียนรถ' },
            { value: 'driver', label: 'สำเนาบัตรประชาชนพนักงานขับรถ' },
          ],
        },
        {
          key: 'hireOvernight',
          type: 'checks',
          label: 'กรณีใช้รถรับจ้าง ประเภทค้างคืน',
          options: [
            { value: 'contract', label: 'สัญญาเช่ารถ' },
            { value: 'registration', label: 'สำเนาทะเบียนรถโดยสาร' },
            { value: 'insurance', label: 'สำเนากรมธรรม์ประกันภัยนักเรียน' },
            { value: 'driver', label: 'สำเนาบัตรประชาชนพนักงานขับรถ' },
            { value: 'project', label: 'โครงการ' },
            { value: 'committee', label: 'คำสั่งแต่งตั้งคณะกรรมการ' },
          ],
        },
      ],
    },
  ],
  subject: (values) =>
    withName(optionLabel(WK02_PURPOSES, text(values, 'purpose')) || 'ขออนุญาตไปราชการ', text(values, 'activity')),
};

const WK03: AcademicFormDef = {
  id: 'wk03',
  no: 3,
  code: 'วก.3',
  title: 'แบบขออนุญาตนำนักเรียนเข้าร่วมกิจกรรม',
  summary: 'ใช้ขออนุญาตนำนักเรียนออกจากชั้นเรียนไปร่วมกิจกรรม พร้อมรายชื่อนักเรียนแนบท้าย',
  group: 'permission',
  authors: 'staff',
  approval: [],
  linked: {
    path: '/class-leave/new',
    label: 'สร้างหนังสือขอเวลาเรียน',
    note: 'จัดทำผ่านระบบขอเวลาเรียนนักเรียน: เลือกนักเรียนจากฐานข้อมูล ระบบคำนวณคาบที่กระทบ แจ้งครูผู้สอน และออกเอกสารตามแบบ วก.3 ให้',
  },
  sections: [],
  subject: () => 'ขออนุญาตนำนักเรียนเข้าร่วมกิจกรรม',
};

const WK04: AcademicFormDef = {
  id: 'wk04',
  no: 4,
  code: 'วก.4',
  title: 'บัญชีรายชื่อครู และนักเรียนที่ร่วมกิจกรรม',
  summary: 'บัญชีรายชื่อครูและนักเรียนที่เดินทางไปร่วมกิจกรรม ใช้แนบบันทึกขออนุญาต (วก.2)',
  group: 'permission',
  authors: 'staff',
  approval: HEAD_DEPUTY_DIRECTOR,
  dateOrder: [['startDate', 'endDate']],
  sections: [
    {
      title: 'กิจกรรม',
      fields: [
        { key: 'refNo', type: 'text', label: 'อ้างถึงคำสั่ง/หนังสือราชการที่', width: 'half', maxLength: 100 },
        { key: 'refSubject', type: 'text', label: 'เรื่อง', width: 'half' },
        { key: 'activity', type: 'text', label: 'โครงการ/กิจกรรม', required: true, width: 'half' },
        { key: 'place', type: 'text', label: 'ณ (สถานที่)', required: true, width: 'half' },
        { key: 'startDate', type: 'date', label: 'ระหว่างวันที่', required: true, width: 'half' },
        { key: 'endDate', type: 'date', label: 'ถึงวันที่', required: true, width: 'half' },
        { key: 'startTime', type: 'time', label: 'ตั้งแต่เวลา', width: 'half' },
        { key: 'endTime', type: 'time', label: 'ถึงเวลา', width: 'half' },
        { key: 'controllerName', type: 'text', label: 'ครูผู้ควบคุม', required: true, width: 'half', prefill: 'displayName' },
        { key: 'unitName', type: 'text', label: 'กลุ่มสาระ/งาน', width: 'half', prefill: 'departmentName' },
      ],
    },
    {
      title: 'รายชื่อครูและนักเรียน',
      description: 'เรียงครูก่อนแล้วตามด้วยนักเรียน ช่องค่าเบี้ยเลี้ยงกรอกเฉพาะกรณีที่มี',
      fields: [
        {
          key: 'members',
          type: 'table',
          label: 'รายชื่อ',
          rowLabel: 'รายชื่อ',
          minRows: 1,
          maxRows: 200,
          columns: [
            { key: 'name', label: 'ชื่อ - สกุล', type: 'text', required: true },
            { key: 'role', label: 'ตำแหน่ง/นักเรียนชั้น', type: 'text', required: true, maxLength: 60 },
            { key: 'allowance', label: 'ค่าเบี้ยเลี้ยง (ถ้ามี)', type: 'text', maxLength: 30 },
            { key: 'note', label: 'หมายเหตุ', type: 'text' },
          ],
        },
      ],
    },
  ],
  subject: (values) => withName('บัญชีรายชื่อครูและนักเรียนที่ร่วมกิจกรรม', text(values, 'activity')),
};

const WK05: AcademicFormDef = {
  id: 'wk05',
  no: 5,
  code: 'วก.5',
  title: 'หนังสือถึงผู้ปกครอง การพานักเรียนไปนอกสถานศึกษา',
  summary: 'หนังสือขออนุญาตผู้ปกครอง พร้อมแบบตอบรับและแบบประวัตินักเรียนสำหรับให้ผู้ปกครองกรอก',
  group: 'permission',
  authors: 'staff',
  approval: [],
  paperNote:
    'หนังสือฉบับนี้ลงนามโดยผู้อำนวยการโรงเรียนบนเอกสารที่พิมพ์ ชื่อนักเรียน แบบตอบรับ และประวัตินักเรียน (ข้อมูลสุขภาพ ศาสนา เบอร์โทรผู้ปกครอง) ' +
    'พิมพ์เป็นช่องว่างให้กรอกด้วยมือ ระบบไม่จัดเก็บข้อมูลส่วนนี้',
  dateOrder: [['departDate', 'returnDate']],
  sections: [
    {
      title: 'หนังสือ',
      fields: [
        { key: 'letterNo', type: 'text', label: 'ที่ (เลขหนังสือ ถ้ามี)', width: 'half', maxLength: 60 },
        { key: 'letterDate', type: 'date', label: 'วันที่ของหนังสือ', required: true, width: 'half', prefill: 'today' },
        { key: 'purpose', type: 'text', label: 'เพื่อ', required: true, placeholder: 'เช่น แข่งขัน / เข้าค่าย / ร่วมกิจกรรม พร้อมชื่อกิจกรรม' },
        { key: 'activityDate', type: 'date', label: 'วันที่ทำกิจกรรม', required: true, width: 'third' },
        { key: 'place', type: 'text', label: 'ณ (สถานที่)', required: true, width: 'third' },
        { key: 'province', type: 'text', label: 'จังหวัด', width: 'third', maxLength: 60 },
      ],
    },
    {
      title: 'ผู้ควบคุมและการเดินทาง',
      fields: [
        { key: 'studentCount', type: 'number', label: 'นักเรียน', required: true, width: 'third', max: 5000, unit: 'คน' },
        { key: 'teacherCount', type: 'number', label: 'ครู', required: true, width: 'third', max: 500, unit: 'คน' },
        { key: 'controllerName', type: 'text', label: 'ชื่อครูผู้ควบคุม', required: true, width: 'third', prefill: 'displayName' },
        {
          key: 'controllerPhone',
          type: 'text',
          label: 'หมายเลขโทรศัพท์ของครูผู้ควบคุม',
          width: 'half',
          maxLength: 30,
          help: 'พิมพ์ลงในหนังสือถึงผู้ปกครอง กรอกเฉพาะหมายเลขที่ยินดีให้ผู้ปกครองติดต่อ',
        },
        { key: 'route', type: 'text', label: 'เส้นทาง', width: 'half' },
        { key: 'departDate', type: 'date', label: 'ออกเดินทางวันที่', required: true, width: 'half' },
        { key: 'departTime', type: 'time', label: 'เวลา', width: 'half' },
        { key: 'returnDate', type: 'date', label: 'กลับถึงสถานศึกษาวันที่', required: true, width: 'half' },
        { key: 'returnTime', type: 'time', label: 'เวลา', width: 'half' },
        { key: 'lodging', type: 'text', label: 'กรณีพักค้างนอกสถานที่ จะพักค้างที่' },
      ],
    },
    {
      title: 'การส่งแบบตอบรับคืน',
      fields: [
        { key: 'replyTo', type: 'text', label: 'ส่งใบตอบรับคืนที่ คุณครู', width: 'half', prefill: 'displayName' },
        { key: 'replyDepartment', type: 'text', label: 'กลุ่มสาระ', width: 'half', prefill: 'departmentName' },
      ],
    },
  ],
  subject: (values) => withName('หนังสือถึงผู้ปกครอง การพานักเรียนไปนอกสถานศึกษา', text(values, 'purpose')),
};

const WK06: AcademicFormDef = {
  id: 'wk06',
  no: 6,
  code: 'วก.6',
  title: 'แบบรายงานผลการส่งนักเรียนเข้าแข่งขัน',
  summary: 'รายงานผลการส่งนักเรียนเข้าแข่งขันของกลุ่มสาระฯ/งาน ประจำภาคเรียน',
  group: 'report',
  authors: 'staff',
  approval: HEAD_DEPUTY_DIRECTOR,
  paperNote: 'แนบสำเนาเกียรติบัตรการแข่งขันกับเอกสารที่พิมพ์',
  sections: [
    {
      title: 'ผู้รายงาน',
      fields: [
        { key: 'unitName', type: 'text', label: 'กลุ่มสาระการเรียนรู้/งาน', required: true, width: 'half', prefill: 'departmentName' },
        { key: 'semester', type: 'choice', label: 'ภาคเรียน', required: true, width: 'half', options: SEMESTERS, prefill: 'semester' },
        { key: 'academicYear', type: 'text', label: 'ปีการศึกษา', required: true, width: 'half', maxLength: 4, prefill: 'academicYear' },
        { key: 'reporterName', type: 'text', label: 'ผู้รายงาน', required: true, width: 'half', prefill: 'displayName' },
      ],
    },
    {
      title: 'รายการแข่งขัน',
      fields: [
        {
          key: 'competitions',
          type: 'table',
          label: 'รายการแข่งขัน',
          rowLabel: 'รายการแข่งขัน',
          minRows: 1,
          maxRows: 40,
          columns: [
            { key: 'name', label: 'รายการแข่งขัน', type: 'text', required: true },
            { key: 'dateOrganizer', label: 'วันที่แข่งขัน / หน่วยงานที่จัดแข่งขัน', type: 'text', required: true },
            { key: 'result', label: 'ผลการแข่งขัน', type: 'text', required: true },
            { key: 'students', label: 'นักเรียนที่เข้าแข่งขัน', type: 'longtext', required: true, maxLength: 600 },
            { key: 'coaches', label: 'ครูฝึกทักษะ', type: 'text' },
            { key: 'level', label: 'ผลงานระดับ เขต/ภาค/ชาติ', type: 'text', maxLength: 60 },
          ],
        },
      ],
    },
  ],
  subject: (values) =>
    `รายงานผลการส่งนักเรียนเข้าแข่งขัน ${text(values, 'unitName')} ภาคเรียนที่ ${text(values, 'semester')}/${text(values, 'academicYear')}`.trim(),
};

const WK07: AcademicFormDef = {
  id: 'wk07',
  no: 7,
  code: 'วก.7',
  title: 'บันทึกข้อความ ขออนุญาตส่งนักเรียนเข้าร่วมการแข่งขัน และอนุมัติงบประมาณ',
  summary: 'ขออนุญาตส่งนักเรียนเข้าแข่งขัน พร้อมขอใช้งบประมาณตามแผนปฏิบัติการ',
  group: 'permission',
  authors: 'staff',
  approval: [{ name: 'รองผู้อำนวยการกลุ่มบริหารวิชาการพิจารณา', kind: 'approve', approver: 'deputy_director' }],
  paperNote:
    'ช่องความเห็นของรองผู้อำนวยการกลุ่มบริหารงบประมาณลงนามบนเอกสารที่พิมพ์ ระบบนี้ไม่มีระบบงบประมาณ ' +
    'จำนวนเงินในเอกสารเป็นข้อความประกอบการพิจารณาเท่านั้น',
  sections: [
    {
      title: 'เรื่อง',
      fields: [
        { key: 'memoNo', type: 'text', label: 'ที่ (เลขที่บันทึกข้อความ ถ้ามี)', width: 'half', maxLength: 60 },
        { key: 'memoDate', type: 'date', label: 'วันที่ของบันทึก', required: true, width: 'half', prefill: 'today' },
        { key: 'competition', type: 'text', label: 'ชื่อการแข่งขัน', required: true },
        { key: 'unitName', type: 'text', label: 'งาน/กลุ่มสาระ', required: true, width: 'half', prefill: 'departmentName' },
        {
          key: 'details',
          type: 'textarea',
          label: 'รายละเอียด',
          required: true,
          rows: 5,
          maxLength: 3000,
          help: 'การแข่งขัน วันเวลาที่แข่ง นักเรียนที่ส่งแข่ง และผู้ควบคุม',
        },
      ],
    },
    {
      title: 'งบประมาณที่ขอใช้',
      description: 'ตามแผนปฏิบัติการกิจกรรมการส่งเสริมและสนับสนุนให้นักเรียนแสดงออกซึ่งความสามารถเพื่อพัฒนาศักยภาพของตน (เงินรายได้สถานศึกษา)',
      fields: [
        {
          key: 'budgetAmount',
          type: 'number',
          label: 'จำนวนเงิน',
          required: true,
          width: 'half',
          decimals: 2,
          max: 99999999,
          unit: 'บาท',
          help: 'ระบบเขียนจำนวนเงินเป็นตัวอักษรในเอกสารให้',
        },
        { key: 'budgetDetails', type: 'textarea', label: 'โดยมีรายละเอียด ดังนี้', rows: 4, maxLength: 3000 },
      ],
    },
    {
      title: 'ผู้ขออนุญาต',
      fields: [
        { key: 'requesterName', type: 'text', label: 'ชื่อผู้ขออนุญาต', required: true, width: 'half', prefill: 'displayName' },
        { key: 'position', type: 'text', label: 'ตำแหน่ง', required: true, width: 'half', prefill: 'position' },
      ],
    },
  ],
  subject: (values) => `ขออนุญาตส่งนักเรียนเข้าร่วมการแข่งขัน ${text(values, 'competition')} และอนุมัติงบประมาณ`.replace(/\s+/g, ' '),
};

const WK08: AcademicFormDef = {
  id: 'wk08',
  no: 8,
  code: 'วก.8',
  title: 'แบบแสดงข้อมูลรายวิชา',
  summary: 'ข้อมูลรายวิชาที่เปิดสอนของกลุ่มสาระฯ/งาน จำนวนชั่วโมงต่อสัปดาห์และจำนวนห้องเรียน ประจำภาคเรียน',
  group: 'record',
  authors: 'staff',
  approval: [],
  sections: [
    {
      title: 'กลุ่มสาระฯ/งาน',
      fields: [
        { key: 'unitName', type: 'text', label: 'กลุ่มสาระการเรียนรู้/งาน', required: true, width: 'third', prefill: 'departmentName' },
        { key: 'semester', type: 'choice', label: 'ภาคเรียน', required: true, width: 'third', options: SEMESTERS, prefill: 'semester' },
        { key: 'academicYear', type: 'text', label: 'ปีการศึกษา', required: true, width: 'third', maxLength: 4, prefill: 'academicYear' },
      ],
    },
    {
      title: 'รายวิชา',
      description: 'ช่องเกี่ยวกับครูต่างชาติกรอกเฉพาะกลุ่มสาระฯ ที่มีครูต่างชาติสอนร่วม ถ้าเว้นช่อง “รวมจำนวนชั่วโมง” ระบบคิดจากชั่วโมง/สัปดาห์ × จำนวนห้องเรียน',
      fields: [
        {
          key: 'courses',
          type: 'table',
          label: 'รายวิชา',
          rowLabel: 'รายวิชา',
          minRows: 1,
          maxRows: 80,
          columns: [
            { key: 'level', label: 'ระดับชั้น', type: 'text', required: true, maxLength: 20 },
            { key: 'code', label: 'รหัสวิชา', type: 'text', required: true, maxLength: 20 },
            { key: 'name', label: 'รายวิชา', type: 'text', required: true },
            { key: 'hoursPerWeek', label: 'ชั่วโมง/สัปดาห์', type: 'number', required: true, decimals: 1 },
            { key: 'rooms', label: 'จำนวนห้องเรียน', type: 'number', required: true },
            { key: 'totalHours', label: 'รวมจำนวนชั่วโมง', type: 'number', decimals: 1 },
            { key: 'thaiTeach', label: 'ชั่วโมงครูไทยสอนจริง', type: 'number', decimals: 1 },
            { key: 'thaiObserve', label: 'ชั่วโมงครูไทยสังเกตการสอน', type: 'number', decimals: 1 },
            { key: 'foreignTeach', label: 'ชั่วโมงครูต่างชาติสอน', type: 'number', decimals: 1 },
            { key: 'relatedRooms', label: 'ห้องเรียนที่เกี่ยวข้อง', type: 'text', maxLength: 100 },
          ],
        },
        {
          key: 'activityHours',
          type: 'number',
          label: 'จำนวนชั่วโมงกิจกรรมพัฒนาผู้เรียน',
          width: 'half',
          decimals: 1,
          max: 9999,
          unit: 'ชั่วโมง',
          help: 'จำนวนครู × 3 ไม่รวมชั่วโมงแนะแนว',
        },
      ],
    },
  ],
  subject: (values) =>
    `ข้อมูลรายวิชา ${text(values, 'unitName')} ภาคเรียนที่ ${text(values, 'semester')}/${text(values, 'academicYear')}`.trim(),
};

const WK09: AcademicFormDef = {
  id: 'wk09',
  no: 9,
  code: 'วก.9',
  title: 'แบบบันทึกการสอนแทน',
  summary: 'บันทึกการสอนแทนของกลุ่มสาระฯ/งาน ประจำเดือน',
  group: 'record',
  authors: 'staff',
  approval: HEAD_DEPUTY_DIRECTOR,
  sections: [
    {
      title: 'ช่วงเวลา',
      fields: [
        { key: 'unitName', type: 'text', label: 'กลุ่มสาระการเรียนรู้/งาน', required: true, width: 'third', prefill: 'departmentName' },
        { key: 'month', type: 'choice', label: 'เดือน', required: true, width: 'third', options: THAI_MONTHS, prefill: 'thisMonth' },
        { key: 'year', type: 'text', label: 'พ.ศ.', required: true, width: 'third', maxLength: 4, prefill: 'thisYear' },
      ],
    },
    {
      title: 'รายการสอนแทน',
      description: 'ช่อง “ลายมือชื่อ” ของครูที่เข้าสอนแทนเว้นไว้ให้ลงชื่อบนเอกสารที่พิมพ์',
      fields: [
        {
          key: 'entries',
          type: 'table',
          label: 'รายการสอนแทน',
          rowLabel: 'รายการสอนแทน',
          minRows: 1,
          maxRows: 60,
          columns: [
            { key: 'date', label: 'วันที่สอนแทน', type: 'date', required: true },
            { key: 'teacher', label: 'รายชื่อครู (เจ้าของคาบ)', type: 'text', required: true },
            { key: 'courseCode', label: 'รหัสวิชา', type: 'text', maxLength: 20 },
            { key: 'level', label: 'ระดับชั้น', type: 'text', maxLength: 20 },
            { key: 'period', label: 'คาบที่สอน', type: 'text', maxLength: 20 },
            { key: 'room', label: 'ห้อง', type: 'text', maxLength: 20 },
            { key: 'substitute', label: 'รายชื่อครูที่เข้าสอนแทน', type: 'text', required: true },
          ],
        },
      ],
    },
  ],
  subject: (values) =>
    `บันทึกการสอนแทน ${text(values, 'unitName')} เดือน${optionLabel(THAI_MONTHS, text(values, 'month'))} ${text(values, 'year')}`.replace(/\s+/g, ' ').trim(),
};

const WK10_KINDS: readonly FormOption[] = [
  { value: 'remedial', label: 'ซ่อมเสริม' },
  { value: 'makeup', label: 'ชดเชย' },
];

const WK10: AcademicFormDef = {
  id: 'wk10',
  no: 10,
  code: 'วก.10',
  title: 'แบบรายงานผลการสอนซ่อมเสริม/ชดเชย',
  summary: 'รายงานผลหลังจัดการสอนซ่อมเสริมหรือสอนชดเชยตามที่ได้ขออนุญาตไว้',
  group: 'report',
  authors: 'staff',
  approval: HEAD_DEPUTY_DIRECTOR,
  sections: [
    {
      title: 'ผู้รายงาน',
      fields: [
        { key: 'requesterName', type: 'text', label: 'ชื่อผู้รายงาน', required: true, width: 'half', prefill: 'displayName' },
        { key: 'position', type: 'text', label: 'ตำแหน่ง', required: true, width: 'half', prefill: 'position' },
        { key: 'unitName', type: 'text', label: 'กลุ่มสาระการเรียนรู้/งาน', required: true, width: 'half', prefill: 'departmentName' },
        { key: 'kind', type: 'choice', label: 'ได้ขออนุญาตจัดการสอน', required: true, width: 'half', options: WK10_KINDS },
        { key: 'memoNo', type: 'text', label: 'ตามเอกสารบันทึกข้อความ เลขที่', width: 'half', maxLength: 60 },
        { key: 'memoDate', type: 'date', label: 'ลงวันที่', width: 'half' },
      ],
    },
    {
      title: 'รายละเอียดการสอน',
      fields: [
        {
          key: 'sessions',
          type: 'table',
          label: 'รายการสอน',
          rowLabel: 'รายการสอน',
          minRows: 1,
          maxRows: 12,
          columns: [
            { key: 'courseCode', label: 'รหัสวิชา', type: 'text', required: true, maxLength: 20 },
            { key: 'courseName', label: 'ชื่อวิชา', type: 'text', required: true },
            { key: 'level', label: 'ชั้นมัธยมศึกษาปีที่', type: 'text', required: true, maxLength: 20 },
            { key: 'date', label: 'ในวันที่', type: 'date', required: true },
            { key: 'period', label: 'คาบที่', type: 'text', maxLength: 20 },
            { key: 'time', label: 'ตั้งแต่เวลา', type: 'text', maxLength: 30, placeholder: 'เช่น 15.30–16.20' },
            { key: 'topic', label: 'เรื่องที่สอน', type: 'text', required: true },
            { key: 'result', label: 'ผลการสอน', type: 'longtext', required: true, maxLength: 1000 },
          ],
        },
      ],
    },
    {
      title: 'เอกสารแนบ',
      fields: [
        {
          key: 'attachments',
          type: 'checks',
          label: 'การรายงานผลครั้งนี้ มีเอกสารแนบดังนี้',
          options: [
            { value: 'students', label: 'รายชื่อนักเรียนที่สอน' },
            { value: 'photos', label: 'รูปภาพขณะจัดการเรียนการสอน' },
            { value: 'materials', label: 'เอกสารประกอบการสอน/สื่อการเรียนรู้' },
          ],
        },
      ],
    },
  ],
  subject: (values) =>
    `รายงานผลการสอน${optionLabel(WK10_KINDS, text(values, 'kind')) || 'ซ่อมเสริม/ชดเชย'} ${text(values, 'unitName')}`.trim(),
};

const WK11: AcademicFormDef = {
  id: 'wk11',
  no: 11,
  code: 'วก.11',
  title: 'แบบติดตามการบันทึกสมุดบันทึกการสอน',
  summary: 'หัวหน้ากลุ่มสาระฯ/งาน บันทึกรายการที่ยังไม่ได้ลงสมุดบันทึกการสอน เพื่อติดตามให้ครบถ้วน',
  group: 'record',
  authors: 'heads',
  approval: [],
  sections: [
    {
      title: 'กลุ่มสาระฯ/งาน',
      fields: [
        { key: 'unitName', type: 'text', label: 'กลุ่มสาระการเรียนรู้/งาน', required: true, width: 'half', prefill: 'departmentName' },
        { key: 'headName', type: 'text', label: 'หัวหน้ากลุ่มสาระการเรียนรู้/งาน', required: true, width: 'half', prefill: 'displayName' },
      ],
    },
    {
      title: 'รายการที่ไม่ได้บันทึกการสอน',
      description: 'ช่อง “ลายมือชื่อ” เว้นไว้ให้ครูลงชื่อรับทราบบนเอกสารที่พิมพ์',
      fields: [
        {
          key: 'entries',
          type: 'table',
          label: 'รายการ',
          rowLabel: 'รายการ',
          minRows: 1,
          maxRows: 60,
          columns: [
            { key: 'teacher', label: 'รายชื่อครูที่ไม่บันทึกการสอน', type: 'text', required: true },
            { key: 'date', label: 'วัน เดือน ปีที่ไม่บันทึกการสอน', type: 'date', required: true },
            { key: 'classroom', label: 'ชั้น/ห้อง', type: 'text', maxLength: 20 },
            { key: 'courseCode', label: 'รหัสวิชา', type: 'text', maxLength: 20 },
            { key: 'reason', label: 'เหตุผลที่ไม่บันทึกการสอน', type: 'text' },
          ],
        },
      ],
    },
  ],
  subject: (values) => withName('ติดตามการบันทึกสมุดบันทึกการสอน', text(values, 'unitName')),
};

export const WK12_TOPICS: readonly FormOption[] = [
  { value: 'attendance', label: 'การเช็คเวลาเรียนประจำเดือน' },
  { value: 'interim', label: 'การกรอกคะแนนระหว่างภาคในระบบบริหารจัดการสถานศึกษา (Student Care)' },
  { value: 'midterm', label: 'การกรอกคะแนนกลางภาคในระบบบริหารจัดการสถานศึกษา (Student Care)' },
];

const wk12Topic = (topic: string, title: string): FormFieldDef[] => [
  {
    key: `${topic}Complete`,
    type: 'number',
    label: `${title}: ครบ`,
    required: true,
    width: 'half',
    max: 999,
    unit: 'คน',
    showWhen: { key: 'topics', equals: topic },
  },
  {
    key: `${topic}Incomplete`,
    type: 'number',
    label: `${title}: ไม่ครบ`,
    required: true,
    width: 'half',
    max: 999,
    unit: 'คน',
    showWhen: { key: 'topics', equals: topic },
  },
  {
    key: `${topic}Names`,
    type: 'textarea',
    label: `${title}: ผู้ที่ยังไม่ครบ ได้แก่`,
    rows: 2,
    maxLength: 1500,
    showWhen: { key: 'topics', equals: topic },
  },
];

const WK12: AcademicFormDef = {
  id: 'wk12',
  no: 12,
  code: 'วก.12',
  title: 'บันทึกข้อความ รายงานการเช็คเวลาเรียนประจำเดือนและการกรอกคะแนน',
  summary: 'หัวหน้ากลุ่มสาระฯ/งาน รายงานการเช็คเวลาเรียนและการกรอกคะแนนใน Student Care ของครูในกลุ่ม',
  group: 'report',
  authors: 'heads',
  approval: [],
  sections: [
    {
      title: 'เรื่องที่รายงาน',
      fields: [
        { key: 'memoNo', type: 'text', label: 'ที่ (เลขที่บันทึกข้อความ ถ้ามี)', width: 'half', maxLength: 60 },
        { key: 'memoDate', type: 'date', label: 'วันที่ของบันทึก', required: true, width: 'half', prefill: 'today' },
        { key: 'topics', type: 'checks', label: 'รายงาน', required: true, options: WK12_TOPICS },
        {
          key: 'month',
          type: 'choice',
          label: 'ประจำเดือน',
          required: true,
          width: 'half',
          options: THAI_MONTHS,
          prefill: 'thisMonth',
          showWhen: { key: 'topics', equals: 'attendance' },
        },
      ],
    },
    {
      title: 'ผู้รายงาน',
      fields: [
        { key: 'requesterName', type: 'text', label: 'ชื่อผู้รายงาน', required: true, width: 'half', prefill: 'displayName' },
        { key: 'unitName', type: 'text', label: 'หัวหน้ากลุ่มสาระการเรียนรู้/หัวหน้างาน', required: true, width: 'half', prefill: 'departmentName' },
        { key: 'teacherTotal', type: 'number', label: 'ครูในกลุ่มสาระฯ/งาน จำนวนทั้งสิ้น', required: true, width: 'half', max: 999, unit: 'คน' },
      ],
    },
    {
      title: 'ผลการปฏิบัติงาน',
      description: 'กรอกเฉพาะเรื่องที่เลือกรายงานด้านบน',
      fields: [
        ...wk12Topic('attendance', 'เช็คเวลาเรียน'),
        ...wk12Topic('interim', 'คะแนนระหว่างภาค'),
        ...wk12Topic('midterm', 'คะแนนกลางภาค'),
      ],
    },
  ],
  subject: (values) => withName('รายงานการเช็คเวลาเรียนและการกรอกคะแนน', text(values, 'unitName')),
};

const numberColumns = (...columns: [key: string, label: string, decimals?: number][]): TableColumnDef[] =>
  columns.map(([key, label, decimals]) => ({ key, label, type: 'number' as const, decimals: decimals ?? 0 }));

const WK13: AcademicFormDef = {
  id: 'wk13',
  no: 13,
  code: 'วก.13',
  title: 'แบบรายงานผลการดำเนินโครงการและประเมินกิจกรรม',
  summary: 'รายงานผลและประเมินกิจกรรมตามแผนปฏิบัติการของกลุ่มบริหารวิชาการ หลังดำเนินกิจกรรมเสร็จ',
  group: 'report',
  authors: 'staff',
  approval: [],
  paperNote:
    'แนบเอกสารท้ายรายงานกับฉบับที่พิมพ์: โครงการ/กิจกรรม เครื่องมือและผลการประเมิน รางวัลที่ได้รับ รวมภาพกิจกรรม 1 แผ่น และร่องรอยที่ยืนยันข้อมูล',
  sections: [
    {
      title: 'กิจกรรม',
      fields: [
        { key: 'academicYear', type: 'text', label: 'ประจำปีการศึกษา', required: true, width: 'third', maxLength: 4, prefill: 'academicYear' },
        { key: 'activity', type: 'text', label: 'กิจกรรม', required: true, width: 'third' },
        { key: 'project', type: 'text', label: 'โครงการ', required: true, width: 'third' },
        { key: 'responsible', type: 'text', label: 'ผู้รับผิดชอบ', required: true, width: 'half', prefill: 'displayName' },
        { key: 'unitName', type: 'text', label: 'หน่วยงาน', required: true, width: 'half', prefill: 'departmentName' },
        { key: 'strategy', type: 'text', label: 'ความสอดคล้อง กลยุทธ์โรงเรียน', width: 'half' },
        { key: 'standard', type: 'text', label: 'มาตรฐาน สพฐ.', width: 'half' },
      ],
    },
    {
      title: 'วัตถุประสงค์/เป้าหมาย',
      fields: [
        {
          key: 'objectives',
          type: 'table',
          label: 'วัตถุประสงค์/เป้าหมาย',
          rowLabel: 'วัตถุประสงค์',
          minRows: 1,
          maxRows: 10,
          columns: [
            { key: 'objective', label: 'วัตถุประสงค์/เป้าหมาย', type: 'longtext', required: true, maxLength: 500 },
            {
              key: 'aligned',
              label: 'ความสอดคล้องของวัตถุประสงค์และกิจกรรม',
              type: 'choice',
              required: true,
              options: [
                { value: 'yes', label: 'สอดคล้อง' },
                { value: 'no', label: 'ไม่สอดคล้อง' },
              ],
            },
            {
              key: 'achieved',
              label: 'การบรรลุผลตามวัตถุประสงค์',
              type: 'choice',
              required: true,
              options: [
                { value: 'yes', label: 'บรรลุผล' },
                { value: 'no', label: 'ไม่บรรลุผล' },
              ],
            },
          ],
        },
      ],
    },
    {
      title: 'ระยะเวลาและผู้เข้าร่วม',
      fields: [
        { key: 'periodPlan', type: 'text', label: 'ระยะเวลาดำเนินการ (ตามแผน)', required: true, width: 'half' },
        { key: 'periodActual', type: 'text', label: 'ระยะเวลาดำเนินการ (ปฏิบัติจริง)', required: true, width: 'half' },
        {
          key: 'periodSummary',
          type: 'choice',
          label: 'สรุประยะเวลา',
          required: true,
          options: [
            { value: 'as_planned', label: 'เป็นไปตามแผน' },
            { value: 'not_as_planned', label: 'ไม่เป็นไปตามแผน' },
          ],
        },
        {
          key: 'participants',
          type: 'table',
          label: 'ผู้เข้าร่วมกิจกรรม',
          rowLabel: 'ประเภท',
          maxRows: 4,
          help: 'ระบบคิดร้อยละและผลรวมให้ในเอกสาร',
          fixedRows: [
            { key: 'students', label: 'นักเรียน' },
            { key: 'staff', label: 'ครูและบุคลากร' },
            { key: 'external', label: 'ผู้ปกครอง/หน่วยงานภายนอก' },
            { key: 'other', label: 'อื่นๆ' },
          ],
          columns: numberColumns(['plan', 'จำนวนตามแผน'], ['actual', 'จำนวนปฏิบัติจริง']),
        },
        { key: 'participantsSummary', type: 'choice', label: 'สรุปผู้เข้าร่วม', required: true, options: PLAN_SUMMARY },
      ],
    },
    {
      title: 'งบประมาณ',
      description: 'รายงานยอดที่ใช้จริงของกิจกรรมนี้เท่านั้น ระบบคิดยอดคงเหลือและผลรวมให้ในเอกสาร (ไม่ใช่ระบบบริหารงบประมาณ)',
      fields: [
        {
          key: 'budget',
          type: 'table',
          label: 'งบประมาณ (บาท)',
          rowLabel: 'ประเภทงบประมาณ',
          maxRows: 5,
          fixedRows: [
            { key: 'subsidy', label: 'เงินอุดหนุนรายหัว' },
            { key: 'income', label: 'เงินรายได้' },
            { key: 'tuition', label: 'เงินบำรุงการศึกษา' },
            { key: 'association', label: 'เงินสมาคมผู้ปกครองและครูฯ' },
            { key: 'other', label: 'อื่นๆ' },
          ],
          columns: numberColumns(['plan', 'ตามแผน', 2], ['actual', 'ปฏิบัติจริง', 2]),
        },
        { key: 'budgetSummary', type: 'choice', label: 'สรุปงบประมาณ', required: true, options: PLAN_SUMMARY },
      ],
    },
    {
      title: 'ผลการดำเนินงาน',
      fields: [
        {
          key: 'cipp',
          type: 'table',
          label: 'ความสำเร็จในเชิงการดำเนินการจัดกิจกรรม (CIPP’s Model)',
          rowLabel: 'ด้าน',
          maxRows: 5,
          fixedRows: [
            { key: 'context', label: 'ด้านสภาวะแวดล้อม' },
            { key: 'input', label: 'ด้านปัจจัยป้อน' },
            { key: 'process', label: 'ด้านกระบวนการ' },
            { key: 'product', label: 'ด้านผลผลิต' },
            { key: 'overall', label: 'ภาพรวม' },
          ],
          columns: [
            ...numberColumns(['mean', 'ค่าเฉลี่ย', 2], ['percent', 'ร้อยละของค่าเฉลี่ย', 2]),
            { key: 'quality', label: 'ระดับคุณภาพ', type: 'text', maxLength: 30 },
          ],
        },
        { key: 'cippLevel', type: 'choice', label: 'ภาพรวมอยู่ในระดับคุณภาพ', required: true, options: QUALITY_LEVELS },
        {
          key: 'satisfactionKind',
          type: 'text',
          label: 'ความสำเร็จในเชิงคุณภาพ วัดจาก',
          width: 'half',
          placeholder: 'เช่น ความพึงพอใจ / ความคิดเห็น',
          maxLength: 100,
        },
        {
          key: 'satisfaction',
          type: 'table',
          label: 'ระดับของความสำเร็จ',
          rowLabel: 'ระดับ',
          maxRows: 5,
          fixedRows: [
            { key: '5', label: 'มากที่สุด' },
            { key: '4', label: 'มาก' },
            { key: '3', label: 'ปานกลาง' },
            { key: '2', label: 'น้อย' },
            { key: '1', label: 'น้อยที่สุด' },
          ],
          columns: numberColumns(['count', 'จำนวน'], ['mean', 'ค่าเฉลี่ย', 2], ['percent', 'ร้อยละของค่าเฉลี่ย', 2]),
        },
        { key: 'satisfactionMean', type: 'number', label: 'สรุปค่าเฉลี่ย', width: 'third', decimals: 2, max: 5 },
        { key: 'satisfactionPercent', type: 'number', label: 'คิดเป็นร้อยละ', width: 'third', decimals: 2, max: 100 },
        { key: 'satisfactionLevel', type: 'choice', label: 'อยู่ในระดับคุณภาพ', options: QUALITY_LEVELS },
        {
          key: 'hasAwards',
          type: 'choice',
          label: 'รางวัลที่ผู้เข้าร่วมกิจกรรมได้รับ',
          required: true,
          options: [
            { value: 'yes', label: 'มี' },
            { value: 'no', label: 'ไม่มี' },
          ],
        },
        {
          key: 'awards',
          type: 'table',
          label: 'รายละเอียดของรางวัลที่ได้รับ',
          rowLabel: 'รางวัล',
          maxRows: 15,
          showWhen: { key: 'hasAwards', equals: 'yes' },
          columns: [
            { key: 'detail', label: 'รายละเอียดของรางวัลที่ได้รับ', type: 'text', required: true },
            {
              key: 'level',
              label: 'ระดับของการแข่งขัน',
              type: 'choice',
              required: true,
              options: [
                { value: 'school', label: 'โรงเรียน' },
                { value: 'province', label: 'จังหวัด/เขตพื้นที่ฯ' },
                { value: 'region', label: 'ภูมิภาค' },
                { value: 'national', label: 'ประเทศ' },
                { value: 'international', label: 'นานาชาติ' },
              ],
            },
          ],
        },
      ],
    },
    {
      title: 'สรุปผลและข้อเสนอแนะ',
      fields: [
        { key: 'summary', type: 'textarea', label: 'สรุปผลการจัดกิจกรรม (ตามวัตถุประสงค์ของการจัดกิจกรรม)', required: true, rows: 4, maxLength: 3000 },
        { key: 'moderation', type: 'textarea', label: 'หลักปรัชญาของเศรษฐกิจพอเพียง: ความพอประมาณ', rows: 2, maxLength: 1000 },
        { key: 'reasonableness', type: 'textarea', label: 'ความมีเหตุผล', rows: 2, maxLength: 1000 },
        { key: 'immunity', type: 'textarea', label: 'ความมีภูมิคุ้มกัน', rows: 2, maxLength: 1000 },
        { key: 'knowledge', type: 'textarea', label: 'เงื่อนไขความรู้', rows: 2, maxLength: 1000 },
        { key: 'virtue', type: 'textarea', label: 'เงื่อนไขคุณธรรม', rows: 2, maxLength: 1000 },
        { key: 'strengths', type: 'textarea', label: 'จุดเด่นของกิจกรรม', rows: 3, maxLength: 2000 },
        { key: 'problems', type: 'textarea', label: 'ปัญหา อุปสรรค และข้อเสนอแนะ', rows: 3, maxLength: 2000 },
        { key: 'improvements', type: 'textarea', label: 'แนวทางการพัฒนา', rows: 3, maxLength: 2000 },
        {
          key: 'appendix',
          type: 'checks',
          label: 'ภาคผนวก เอกสารแนบท้ายรายงาน',
          options: [
            { value: 'project', label: 'โครงการ/กิจกรรม' },
            { value: 'tools', label: 'เครื่องมือการประเมินและผลการประเมิน' },
            { value: 'awards', label: 'รางวัลที่ได้รับ' },
            { value: 'photos', label: 'รวมภาพกิจกรรม 1 แผ่น' },
            { value: 'evidence', label: 'ร่องรอยที่ยืนยันข้อมูลในแบบรายงาน' },
            { value: 'other', label: 'อื่นๆ' },
          ],
        },
        { key: 'reporterName', type: 'text', label: 'ผู้รายงาน', required: true, width: 'half', prefill: 'displayName' },
        { key: 'ownerName', type: 'text', label: 'ผู้รับผิดชอบกิจกรรม', required: true, width: 'half', prefill: 'displayName' },
      ],
    },
  ],
  subject: (values) => withName('รายงานผลการดำเนินโครงการและประเมินกิจกรรม', text(values, 'activity')),
};

export const ACADEMIC_FORMS: readonly AcademicFormDef[] = [
  WK01,
  WK02,
  WK03,
  WK04,
  WK05,
  WK06,
  WK07,
  WK08,
  WK09,
  WK10,
  WK11,
  WK12,
  WK13,
];

export function isFormId(value: string): value is FormId {
  return (FORM_IDS as readonly string[]).includes(value);
}

export function getAcademicForm(id: string): AcademicFormDef | null {
  return ACADEMIC_FORMS.find((form) => form.id === id) ?? null;
}

/** ช่องกรอกทั้งหมดของแบบ เรียงตามลำดับที่แสดง */
export function formFields(def: AcademicFormDef): FormFieldDef[] {
  return def.sections.flatMap((section) => section.fields);
}

/** ช่องนี้กำลังแสดง (และต้องตรวจ) ตามค่าปัจจุบันของฟอร์มหรือไม่ */
export function isFieldVisible(field: FormFieldDef, values: FormValues): boolean {
  if (!field.showWhen) return true;
  const current = values[field.showWhen.key];
  return Array.isArray(current)
    ? (current as unknown[]).includes(field.showWhen.equals)
    : current === field.showWhen.equals;
}
