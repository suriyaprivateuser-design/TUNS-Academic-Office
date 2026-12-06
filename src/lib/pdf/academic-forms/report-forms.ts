/**
 * ตัวจัดหน้าของแบบกลุ่ม “รายงานผล”: วก.6 วก.10 วก.12 วก.13
 * ถ้อยคำและลำดับช่องตามแบบของโรงเรียน (docs/ACADEMIC_FORMS.md)
 */
import 'server-only';
import { QUALITY_LEVELS, WK12_TOPICS, getAcademicForm, type FormOption } from '@/config/academic-forms';
import { formatDecimal, fromScaled, percentText, sumScaled, toScaled } from '@/lib/utils/decimal';
import { TICK, type Inline, type PdfBuilder, type TableFooterCell } from '../builder';
import {
  blankRows,
  checkList,
  longDate,
  memoHeader,
  opinionBlock,
  rightSignature,
  signerBlock,
  type FormRenderer,
} from './shared';

const DEPUTY = 'รองผู้อำนวยการกลุ่มบริหารวิชาการ';
const DIRECTOR = 'ผู้อำนวยการโรงเรียน';

function choiceOptions(formId: string, key: string): readonly FormOption[] {
  const field = getAcademicForm(formId)
    ?.sections.flatMap((section) => section.fields)
    .find((item) => item.key === key);
  return field?.type === 'choice' || field?.type === 'checks' ? field.options : [];
}

// ── วก.6 แบบรายงานผลการส่งนักเรียนเข้าแข่งขัน ─────────────────────────────────────

export const wk06: FormRenderer = {
  landscape: true,
  render(pdf, { data, v, rows }) {
    const { departmentHead, deputy, director } = data.signers;
    const competitions = rows('competitions');

    pdf.tag('วก.6');
    pdf.text(data.schoolName, { size: 13, bold: true, align: 'center' });
    pdf.text('แบบรายงานผลการส่งนักเรียนเข้าแข่งขัน', { size: 15, bold: true, align: 'center', after: 2 });
    pdf.flow(
      [
        'กลุ่มสาระการเรียนรู้/งาน',
        { value: v('unitName'), min: 200 },
        'ภาคเรียนที่',
        { value: v('semester'), min: 30 },
        'ปีการศึกษา',
        { value: v('academicYear'), min: 50 },
      ],
      { align: 'center', after: 6 },
    );
    pdf.table(
      [
        { header: 'ที่', width: 5, align: 'center' },
        { header: 'รายการแข่งขัน', width: 22 },
        { header: 'วันที่แข่งขัน\nหน่วยงานที่จัดแข่งขัน', width: 18 },
        { header: 'ผลการแข่งขัน', width: 13 },
        { header: 'นักเรียนที่เข้าแข่งขัน', width: 19 },
        { header: 'ครูฝึกทักษะ', width: 13 },
        { header: 'ผลงานระดับ\nเขต/ภาค/ชาติ', width: 10, align: 'center' },
      ],
      competitions.map((row, index) => [
        String(index + 1),
        row.name ?? '',
        row.dateOrganizer ?? '',
        row.result ?? '',
        row.students ?? '',
        row.coaches ?? '',
        row.level ?? '',
      ]),
      { grid: true, size: 10, minRows: blankRows(competitions, 4) },
    );
    pdf.space(6);
    pdf.columns(
      [
        (column) => column.signature({ prefix: '(ลงชื่อ)', suffix: 'ผู้รายงาน', name: v('reporterName') }),
        (column) =>
          signerBlock(column, departmentHead, { prefix: '(ลงชื่อ)', suffix: 'หัวหน้ากลุ่มสาระฯ/หัวหน้ากิจกรรม' }),
      ],
      { gap: 12, height: 80 },
    );
    pdf.space(8);
    pdf.columns(
      [
        (column) =>
          opinionBlock(column, 'ความเห็นของรองผู้อำนวยการโรงเรียน', deputy, { prefix: '(ลงชื่อ)', role: DEPUTY }),
        (column) =>
          opinionBlock(column, 'ความเห็นของผู้อำนวยการโรงเรียน', director, { prefix: '(ลงชื่อ)', role: DIRECTOR }),
      ],
      { border: true, gap: 12, height: 150 },
    );
    pdf.space(6);
    pdf.flow([{ bold: 'หมายเหตุ' }, '  แนบสำเนาเกียรติบัตรการแข่งขัน'], { size: 10.5 });
  },
};

// ── วก.10 แบบรายงานผลการสอนซ่อมเสริม/ชดเชย ───────────────────────────────────────

export const wk10: FormRenderer = {
  render(pdf, { data, v, has, rows, label }) {
    const { departmentHead, deputy, director } = data.signers;
    const kind = label('kind');
    const sessions = rows('sessions');
    const session = (row: Record<string, string>, index: number | null): Inline[] => [
      ...(index === null ? [] : [`${index + 1}. `]),
      'จัดการสอน',
      { value: kind || null, min: 80 },
      'รหัสวิชา',
      { value: row.courseCode, min: 60 },
      'ชื่อวิชา',
      { value: row.courseName, min: 150 },
      'ชั้นมัธยมศึกษาปีที่',
      { value: row.level, min: 40 },
      'ในวันที่',
      { value: row.date ? longDate(row.date) : null, min: 110 },
      'คาบที่',
      { value: row.period, min: 30 },
      'ตั้งแต่เวลา',
      { value: row.time, min: 70 },
      'น. เรื่องที่สอน',
      { value: row.topic, min: 200 },
      'โดยมีผลการสอน ดังนี้',
      { value: row.result, min: 300 },
    ];

    pdf.tag('วก.10');
    pdf.text('แบบรายงานผลการสอนซ่อมเสริม/ชดเชย', { size: 15, bold: true, align: 'center', after: 6 });
    pdf.flow(
      [
        'ข้าพเจ้า',
        { value: v('requesterName'), min: 170 },
        'ตำแหน่ง',
        { value: v('position'), min: 110 },
        'กลุ่มสาระการเรียนรู้/งาน',
        { value: v('unitName'), min: 150 },
        'ได้ขออนุญาตจัดการสอน',
        { value: kind || null, min: 90 },
        'ตามเอกสารบันทึกข้อความ เลขที่',
        { value: v('memoNo'), min: 90 },
        'ลงวันที่',
        { value: longDate(v('memoDate')), min: 110 },
        'ตามรายละเอียด ดังต่อไปนี้',
      ],
      { firstLineIndent: 36, after: 2 },
    );
    if (sessions.length === 0) pdf.flow(session({}, null), { firstLineIndent: 36, after: 2 });
    sessions.forEach((row, index) => pdf.flow(session(row, sessions.length > 1 ? index : null), { firstLineIndent: 36, after: 2 }));
    pdf.flow(
      ['การรายงานผลครั้งนี้ มีเอกสารแนบดังนี้  ', ...checkList(choiceOptions('wk10', 'attachments'), (value) => has('attachments', value))],
      { firstLineIndent: 36 },
    );
    rightSignature(pdf, { suffix: 'ครูผู้สอน', name: v('requesterName') }, 70);
    pdf.space(4);

    const opinion = (title: string, signer: typeof deputy, role: string | null) => {
      pdf.ensureSpace(118);
      pdf.text(title, { size: 11, bold: true, after: 1 });
      pdf.filled(signer.comment, 1, { size: 11 });
      pdf.columns([() => undefined, (column) => signerBlock(column, signer, { role })], { gap: 0, height: 76 });
    };
    opinion('ความคิดเห็นหัวหน้ากลุ่มสาระการเรียนรู้/งาน', departmentHead, null);
    opinion('ความคิดเห็นรองผู้อำนวยการโรงเรียน', deputy, DEPUTY);
    opinion('ความคิดเห็นผู้อำนวยการโรงเรียน', director, DIRECTOR);
    pdf.space(6);
    // ข้อความท้ายแบบของโรงเรียน
    pdf.text('“เรียนดี มีคุณธรรม”', { size: 11, bold: true, align: 'center' });
  },
};

// ── วก.12 บันทึกข้อความ รายงานการเช็คเวลาเรียนประจำเดือนและการกรอกคะแนน ─────────────

const WK12_VERB: Record<string, string> = {
  attendance: 'ครูเช็คเวลาเรียน',
  interim: 'ครูกรอกคะแนนระหว่างภาค',
  midterm: 'ครูกรอกคะแนนกลางภาค',
};

export const wk12: FormRenderer = {
  render(pdf, context) {
    const { v, n, has, label } = context;
    const topicLine = (topic: FormOption): Inline[] => [
      { check: has('topics', topic.value) },
      ` ${topic.label}`,
      ...(topic.value === 'attendance'
        ? [{ value: has('topics', 'attendance') ? label('month') : null, min: 90 } satisfies Inline]
        : []),
    ];
    const [first, ...others] = WK12_TOPICS;

    memoHeader(pdf, context, {
      no: v('memoNo'),
      date: v('memoDate'),
      subject: ['รายงาน  ', ...(first ? topicLine(first) : [])],
      subjectMore: others.map((topic) => topicLine(topic)),
    });
    pdf.flow(
      [
        'ข้าพเจ้า',
        { value: v('requesterName'), min: 170 },
        'หัวหน้ากลุ่มสาระการเรียนรู้/หัวหน้างาน',
        { value: v('unitName'), min: 150 },
        'ขอรายงานการปฏิบัติงานของครูในกลุ่มสาระการเรียนรู้/งาน ซึ่งมีครูจำนวนทั้งสิ้น',
        { value: n('teacherTotal'), min: 34 },
        'คน ดังนี้',
      ],
      { firstLineIndent: 36, after: 4 },
    );
    for (const topic of WK12_TOPICS) {
      const active = has('topics', topic.value);
      const verb = WK12_VERB[topic.value] ?? '';
      pdf.ensureSpace(80);
      pdf.flow(topicLine(topic), { indent: 36 });
      pdf.flow(
        [
          `${verb} ครบ`,
          { value: active ? n(`${topic.value}Complete`) : null, min: 30 },
          `คน  ${verb} ไม่ครบ`,
          { value: active ? n(`${topic.value}Incomplete`) : null, min: 30 },
          'คน',
        ],
        { indent: 54 },
      );
      pdf.flow(['ได้แก่', { value: active ? v(`${topic.value}Names`) : null, min: 200, fill: true }], {
        indent: 54,
        after: 4,
      });
    }
    pdf.text('จึงเรียนมาเพื่อโปรดทราบ', { firstLineIndent: 36 });
    rightSignature(pdf, {
      name: v('requesterName'),
      role: `หัวหน้ากลุ่มสาระการเรียนรู้/หัวหน้างาน\n${v('unitName')}`,
    });
  },
};

// ── วก.13 แบบรายงานผลการดำเนินโครงการและประเมินกิจกรรม ─────────────────────────────

const AWARD_LEVELS = choiceOptionsOfTable('wk13', 'awards', 'level');

function choiceOptionsOfTable(formId: string, tableKey: string, columnKey: string): readonly FormOption[] {
  const field = getAcademicForm(formId)
    ?.sections.flatMap((section) => section.fields)
    .find((item) => item.key === tableKey);
  return (field?.type === 'table' ? field.columns.find((column) => column.key === columnKey)?.options : null) ?? [];
}

/** ช่องตัวเลขของตาราง: คั่นหลักพัน และคงจำนวนทศนิยมตามชนิดของช่อง */
const amount = (value: string | undefined, scale: number, fixed?: number) =>
  value ? formatDecimal(value, scale, fixed === undefined ? {} : { fixed }) : '';

const total = (label: string, span: number, cells: readonly string[]): TableFooterCell[] => [
  { text: label, span, align: 'center' },
  ...cells.map((text) => ({ text })),
];

function summaryLine(pdf: PdfBuilder, options: readonly FormOption[], selected: string): void {
  pdf.flow(['สรุป  ', ...checkList(options, (value) => value === selected, true)], { size: 11, after: 6 });
}

function qualityLine(pdf: PdfBuilder, mean: string, percent: string, level: string): void {
  pdf.flow(
    ['สรุป มีค่าเฉลี่ย', { value: mean, min: 44 }, 'คิดเป็นร้อยละ', { value: percent, min: 44 }, 'อยู่ในระดับคุณภาพ'],
    { size: 11 },
  );
  pdf.flow(checkList(QUALITY_LEVELS, (value) => value === level, true), { size: 10.5, indent: 12, after: 6 });
}

export const wk13: FormRenderer = {
  render(pdf, { v, n, has, rows, fixedRows }) {
    const objectives = rows('objectives');
    const awards = rows('awards');

    pdf.tag('วก.13');
    pdf.text('แบบรายงานผลการดำเนินโครงการและประเมินกิจกรรม', { size: 15, bold: true, align: 'center' });
    pdf.flow(['ตามแผนปฏิบัติการของกลุ่มบริหารวิชาการ ประจำปีการศึกษา', { value: v('academicYear'), min: 50 }], {
      align: 'center',
      after: 6,
    });
    pdf.flow([
      { bold: 'กิจกรรม' },
      { value: v('activity'), min: 190 },
      { bold: 'โครงการ' },
      { value: v('project'), min: 150, fill: true },
    ]);
    pdf.flow([
      { bold: 'ผู้รับผิดชอบ' },
      { value: v('responsible'), min: 180 },
      { bold: 'หน่วยงาน' },
      { value: v('unitName'), min: 130, fill: true },
    ]);
    pdf.flow(
      [
        { bold: 'ความสอดคล้อง' },
        '  กลยุทธ์โรงเรียน',
        { value: v('strategy'), min: 140 },
        'มาตรฐาน สพฐ.',
        { value: v('standard'), min: 80, fill: true },
      ],
      { after: 6 },
    );

    pdf.heading('วัตถุประสงค์/เป้าหมาย', 12);
    pdf.table(
      [
        { header: 'ที่', width: 6, align: 'center' },
        { header: 'วัตถุประสงค์/เป้าหมาย', width: 46 },
        { header: 'สอดคล้อง', width: 12, align: 'center' },
        { header: 'ไม่สอดคล้อง', width: 12, align: 'center' },
        { header: 'บรรลุผล', width: 12, align: 'center' },
        { header: 'ไม่บรรลุผล', width: 12, align: 'center' },
      ],
      objectives.map((row, index) => [
        String(index + 1),
        row.objective ?? '',
        row.aligned === 'yes' ? TICK : '',
        row.aligned === 'no' ? TICK : '',
        row.achieved === 'yes' ? TICK : '',
        row.achieved === 'no' ? TICK : '',
      ]),
      {
        grid: true,
        minRows: blankRows(objectives, 3),
        groups: [
          { label: '', span: 2 },
          { label: 'ความสอดคล้องของวัตถุประสงค์และกิจกรรม', span: 2 },
          { label: 'การบรรลุผลตามวัตถุประสงค์', span: 2 },
        ],
      },
    );
    pdf.space(8);

    pdf.heading('ระยะเวลาดำเนินการ', 12);
    pdf.flow(
      ['(ตามแผน)', { value: v('periodPlan'), min: 160 }, '(ปฏิบัติจริง)', { value: v('periodActual'), min: 120, fill: true }],
      { size: 11 },
    );
    summaryLine(pdf, choiceOptions('wk13', 'periodSummary'), v('periodSummary'));

    pdf.heading('ผู้เข้าร่วมกิจกรรม', 12);
    const participants = fixedRows('participants');
    const planTotal = sumScaled(participants.map((item) => item.row.plan), 0);
    const actualTotal = sumScaled(participants.map((item) => item.row.actual), 0);
    pdf.table(
      [
        { header: 'ที่', width: 8, align: 'center' },
        { header: 'ประเภท', width: 40 },
        { header: 'ตามแผน', width: 17, align: 'right' },
        { header: 'ปฏิบัติจริง', width: 17, align: 'right' },
        { header: 'คิดเป็นร้อยละ', width: 18, align: 'right' },
      ],
      participants.map((item, index) => [
        String(index + 1),
        item.label,
        amount(item.row.plan, 0),
        amount(item.row.actual, 0),
        percentText(toScaled(item.row.actual, 0), toScaled(item.row.plan, 0)),
      ]),
      {
        grid: true,
        keepWithNext: 30,
        groups: [
          { label: '', span: 2 },
          { label: 'จำนวน', span: 2 },
          { label: '', span: 1 },
        ],
        footer: [
          total('รวม', 2, [
            planTotal === null ? '' : fromScaled(planTotal, 0),
            actualTotal === null ? '' : fromScaled(actualTotal, 0),
            percentText(actualTotal, planTotal),
          ]),
        ],
      },
    );
    pdf.space(3);
    summaryLine(pdf, choiceOptions('wk13', 'participantsSummary'), v('participantsSummary'));

    pdf.heading('งบประมาณ', 12);
    const budget = fixedRows('budget');
    const budgetPlan = sumScaled(budget.map((item) => item.row.plan), 2);
    const budgetActual = sumScaled(budget.map((item) => item.row.actual), 2);
    const remaining = (plan: number | null, actual: number | null) =>
      plan === null && actual === null ? '' : fromScaled((plan ?? 0) - (actual ?? 0), 2, { fixed: 2 });
    pdf.table(
      [
        { header: 'ที่', width: 8, align: 'center' },
        { header: 'ประเภทของงบประมาณ', width: 38 },
        { header: 'ตามแผน', width: 18, align: 'right' },
        { header: 'ปฏิบัติจริง', width: 18, align: 'right' },
        { header: 'คงเหลือ (บาท)', width: 18, align: 'right' },
      ],
      budget.map((item, index) => [
        String(index + 1),
        item.label,
        amount(item.row.plan, 2, 2),
        amount(item.row.actual, 2, 2),
        remaining(toScaled(item.row.plan, 2), toScaled(item.row.actual, 2)),
      ]),
      {
        grid: true,
        keepWithNext: 30,
        footer: [
          total('รวม', 2, [
            budgetPlan === null ? '' : fromScaled(budgetPlan, 2, { fixed: 2 }),
            budgetActual === null ? '' : fromScaled(budgetActual, 2, { fixed: 2 }),
            remaining(budgetPlan, budgetActual),
          ]),
        ],
      },
    );
    pdf.space(3);
    summaryLine(pdf, choiceOptions('wk13', 'budgetSummary'), v('budgetSummary'));

    pdf.heading('ผลการดำเนินงาน', 12);
    pdf.text('ความสำเร็จในเชิงการดำเนินการจัดกิจกรรม (CIPP’s Model)', { size: 11, bold: true, after: 2 });
    const cipp = fixedRows('cipp');
    const aspects = cipp.filter((item) => item.key !== 'overall');
    const overall = cipp.find((item) => item.key === 'overall')?.row ?? {};
    pdf.table(
      [
        { header: 'ที่', width: 8, align: 'center' },
        { header: 'ด้าน', width: 38 },
        { header: 'ค่าเฉลี่ย', width: 16, align: 'right' },
        { header: 'ร้อยละของค่าเฉลี่ย', width: 20, align: 'right' },
        { header: 'ระดับคุณภาพ', width: 18, align: 'center' },
      ],
      aspects.map((item, index) => [
        String(index + 1),
        item.label,
        amount(item.row.mean, 2, 2),
        amount(item.row.percent, 2, 2),
        item.row.quality ?? '',
      ]),
      {
        grid: true,
        keepWithNext: 64,
        footer: [
          [
            { text: 'ภาพรวม', span: 2, align: 'center' },
            { text: amount(overall.mean, 2, 2) },
            { text: amount(overall.percent, 2, 2) },
            { text: overall.quality ?? '' },
          ],
        ],
      },
    );
    pdf.space(3);
    qualityLine(pdf, amount(overall.mean, 2, 2), amount(overall.percent, 2, 2), v('cippLevel'));

    pdf.ensureSpace(150);
    pdf.text('ความสำเร็จในเชิงคุณภาพ', { size: 11, bold: true, after: 2 });
    const satisfaction = fixedRows('satisfaction');
    const countTotal = sumScaled(satisfaction.map((item) => item.row.count), 0);
    pdf.table(
      [
        { header: 'ที่', width: 8, align: 'center' },
        { header: `ระดับของความสำเร็จ (${v('satisfactionKind') || 'ความพึงพอใจ/ความคิดเห็น/อื่นๆ'})`, width: 38 },
        { header: 'จำนวน', width: 16, align: 'right' },
        { header: 'ค่าเฉลี่ย', width: 16, align: 'right' },
        { header: 'ร้อยละของค่าเฉลี่ย', width: 22, align: 'right' },
      ],
      satisfaction.map((item, index) => [
        String(index + 1),
        item.label,
        amount(item.row.count, 0),
        amount(item.row.mean, 2, 2),
        amount(item.row.percent, 2, 2),
      ]),
      {
        grid: true,
        keepWithNext: 64,
        footer: [
          total('รวม', 2, [
            countTotal === null ? '' : fromScaled(countTotal, 0),
            n('satisfactionMean', 2),
            n('satisfactionPercent', 2),
          ]),
        ],
      },
    );
    pdf.space(3);
    qualityLine(pdf, n('satisfactionMean', 2), n('satisfactionPercent', 2), v('satisfactionLevel'));

    pdf.ensureSpace(110);
    pdf.flow(
      [
        { bold: 'รางวัลที่ผู้เข้าร่วมกิจกรรมได้รับ' },
        '   ',
        { check: v('hasAwards') === 'yes', round: true },
        ' มี    ',
        { check: v('hasAwards') === 'no', round: true },
        ' ไม่มี',
      ],
      { size: 11, after: 2 },
    );
    pdf.table(
      [
        { header: 'ที่', width: 6, align: 'center' },
        { header: 'รายละเอียดของรางวัลที่ได้รับ (ถ้ามี)', width: 39 },
        ...AWARD_LEVELS.map((level) => ({ header: level.label, width: 11, align: 'center' as const })),
      ],
      awards.map((row, index) => [
        String(index + 1),
        row.detail ?? '',
        ...AWARD_LEVELS.map((level) => (row.level === level.value ? TICK : '')),
      ]),
      {
        grid: true,
        size: 9.5,
        minRows: blankRows(awards, 2),
        groups: [
          { label: '', span: 2 },
          { label: 'ระดับของการแข่งขัน', span: AWARD_LEVELS.length },
        ],
      },
    );
    pdf.space(8);

    const essay = (title: string, key: string, lines: number, heading = true) => {
      if (heading) pdf.heading(title, 12);
      else {
        pdf.ensureSpace(60);
        pdf.text(title, { size: 11, bold: true, indent: 12 });
      }
      pdf.filled(v(key), lines, { size: 11, indent: heading ? 0 : 12, firstLineIndent: 24 });
      pdf.space(4);
    };
    essay('สรุปผลการจัดกิจกรรม (ตามวัตถุประสงค์ของการจัดกิจกรรม)', 'summary', 3);
    pdf.heading('การนำหลักปรัชญาของเศรษฐกิจพอเพียงไปใช้', 12);
    essay('ความพอประมาณ', 'moderation', 2, false);
    essay('ความมีเหตุผล', 'reasonableness', 2, false);
    essay('ความมีภูมิคุ้มกัน', 'immunity', 2, false);
    essay('เงื่อนไขความรู้', 'knowledge', 2, false);
    essay('เงื่อนไขคุณธรรม', 'virtue', 2, false);
    essay('จุดเด่นของกิจกรรม', 'strengths', 3);
    essay('ปัญหา อุปสรรค และข้อเสนอแนะ', 'problems', 3);
    essay('แนวทางการพัฒนา', 'improvements', 3);

    pdf.heading('ภาคผนวก เอกสารแนบท้ายรายงาน', 12);
    choiceOptions('wk13', 'appendix').forEach((option, index) =>
      pdf.flow([{ check: has('appendix', option.value) }, ` ${index + 1}. ${option.label}`], { size: 11, indent: 12 }),
    );
    pdf.space(6);
    pdf.columns(
      [
        (column) => column.signature({ suffix: 'ผู้รายงาน', name: v('reporterName'), date: true }),
        (column) => column.signature({ suffix: 'ผู้รับผิดชอบกิจกรรม', name: v('ownerName'), date: true }),
      ],
      { gap: 12, height: 100 },
    );
  },
};
