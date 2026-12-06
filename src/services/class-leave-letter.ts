/**
 * รวบรวมข้อมูลของหนังสือขอเวลาเรียนสำหรับสร้างเอกสาร (PDF)
 *
 * หนังสือมีรายชื่อนักเรียนทั้งหมดของคำร้อง จึงสร้างได้เฉพาะผู้ที่เห็นคำร้องแบบเต็ม
 * (เจ้าของ ผู้ร่วมรับผิดชอบ ผู้พิจารณา ผู้มีสิทธิ์ดูตามขอบเขต) — ผู้รับแจ้งรายคาบสร้างไม่ได้
 */
import 'server-only';
import { DOCUMENT_STATUS_META, LEAVE_DAY_MODES, type DocumentStatus } from '@/config/reference';
import { forbidden } from '@/lib/errors';
import type { ClassLeaveLetterData } from '@/lib/pdf/class-leave-letter';
import { toSchoolDate } from '@/lib/utils/thai-date';
import type { Db } from '@/repositories/db';
import { ClassLeaveRequests } from '@/schemas/database/class-leave';
import { AcademicUnits, Departments, Teachers, UserRoles, Users } from '@/schemas/database/master';
import { getApprovalDetail, type TimelineEntry } from './approvals';
import { classLeaveAdapter, getRequestDetail, previewImpact } from './class-leave';
import { getFormSigners } from './form-signers';
import type { CurrentUser } from './identity';
import { getCurrentTerm, getSchoolIdentity } from './settings';

const WATERMARK: Record<DocumentStatus, string | null> = {
  draft: 'ฉบับร่าง',
  returned: 'ส่งกลับแก้ไข',
  submitted: 'รอพิจารณา',
  pending_review: 'รอพิจารณา',
  in_consideration: 'รอพิจารณา',
  approved: null,
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิก',
  archived: null,
};

const ACTION_LABEL: Record<TimelineEntry['action'], string> = {
  submit: 'ส่งเสนอ',
  approve: 'อนุมัติ/ผ่าน',
  reject: 'ไม่อนุมัติ',
  return: 'ส่งกลับแก้ไข',
  cancel: 'ยกเลิก',
  skip: 'ข้ามขั้นตอน',
  comment: 'ให้ความเห็น',
};

const modeLabel = (mode: string) => LEAVE_DAY_MODES.find((item) => item.id === mode)?.label ?? mode;

export async function getLetterData(
  db: Db,
  user: CurrentUser,
  requestId: string,
  now: Date = new Date(),
): Promise<ClassLeaveLetterData> {
  // getRequestDetail โยน NOT_FOUND เมื่อไม่มีสิทธิ์เห็นคำร้อง
  const detail = await getRequestDetail(db, user, requestId);
  if (detail.scopedToViewer) throw forbidden('เอกสารฉบับเต็มเปิดได้เฉพาะผู้จัดทำและผู้พิจารณา');

  const [row, users, teachers, departments, units, roles, school, term, approval, signers] = await Promise.all([
    db.repo(ClassLeaveRequests).byId(requestId),
    db.repo(Users).all(),
    db.repo(Teachers).all(),
    db.repo(Departments).all(),
    db.repo(AcademicUnits).all(),
    db.repo(UserRoles).filter((role) => role.user_id === detail.item.ownerId && role.status === 'active'),
    getSchoolIdentity(db),
    getCurrentTerm(db),
    detail.item.approvalRequestId
      ? getApprovalDetail(db, user, [classLeaveAdapter], detail.item.approvalRequestId).catch(() => null)
      : null,
    getFormSigners(db, { departmentId: detail.departmentId, approvalRequestId: detail.item.approvalRequestId }),
  ]);
  const userById = new Map(users.map((item) => [item.id, item]));
  const teacherById = new Map(teachers.map((item) => [item.id, item]));
  const owner = userById.get(detail.item.ownerId);
  const ownerTeacher = teacherById.get(owner?.teacher_id ?? '');
  const departmentName = departments.find((item) => item.id === detail.departmentId)?.name_th ?? null;

  // “ปฏิบัติหน้าที่” ตามแบบ วก.3: หัวหน้างาน / หัวหน้ากลุ่มสาระการเรียนรู้ / ครูผู้สอนกลุ่มสาระการเรียนรู้
  const headOfDepartment = roles.find((role) => role.role_id === 'department_head' && role.department_id);
  const headOfUnit = roles.find((role) => role.role_id === 'unit_head' && role.unit_id);
  const nameOfDepartment = (id: string | null) => departments.find((item) => item.id === id)?.name_th ?? null;
  const headDepartmentName = nameOfDepartment(headOfDepartment?.department_id ?? null);
  const headUnitName = units.find((item) => item.id === headOfUnit?.unit_id)?.name_th ?? null;
  const ownerDuty = headDepartmentName
    ? `หัวหน้ากลุ่มสาระการเรียนรู้${headDepartmentName}`
    : headUnitName
      ? `หัวหน้างาน${headUnitName}`
      : departmentName
        ? `ครูผู้สอนกลุ่มสาระการเรียนรู้${departmentName}`
        : null;

  let students: ClassLeaveLetterData['students'];
  let days: ClassLeaveLetterData['days'];
  let impacts: ClassLeaveLetterData['impacts'];

  if (detail.canEdit) {
    // ฉบับร่าง/ถูกส่งกลับ: แสดงเนื้อหาที่กำลังแก้ไขอยู่ และคำนวณคาบจากตารางเรียน ณ ตอนนี้
    const preview = await previewImpact(db, user, detail.draft, requestId);
    const teacherName = new Map(preview.teachers.map((teacher) => [teacher.teacherId, teacher.name]));
    const noteByDate = new Map(detail.draft.days.map((day) => [day.date, day.note ?? null]));
    students = preview.students.map((student) => ({
      code: student.code,
      name: student.name,
      classroomName: student.classroomName,
      studentNo: student.studentNo,
    }));
    days = preview.days.map((day) => ({
      date: day.date,
      modeLabel: modeLabel(day.mode),
      periods: day.periodNos.length > 0 ? day.periodNos.join(', ') : '–',
      time: day.startTime && day.endTime ? `${day.startTime}–${day.endTime} น.` : null,
      note: noteByDate.get(day.date) ?? null,
    }));
    impacts = preview.slots.map((slot) => ({
      date: slot.date,
      periodNo: slot.periodNo,
      classroomName: slot.classroomName,
      course: slot.courseName ? `${slot.courseCode ?? ''} ${slot.courseName}`.trim() : null,
      teacherName: slot.teacherId ? (teacherName.get(slot.teacherId) ?? null) : null,
      studentCount: slot.studentIds.length,
    }));
  } else {
    // ส่งแล้ว: ใช้สำเนาที่บันทึกไว้ ณ เวลาที่ส่ง (ไม่เปลี่ยนตามข้อมูลหลักในภายหลัง)
    students = detail.students.map((student) => ({
      code: student.code,
      name: student.name,
      classroomName: student.classroomName,
      studentNo: student.studentNo,
    }));
    days = detail.days.map((day) => ({
      date: day.date,
      modeLabel: modeLabel(day.mode),
      periods: day.periodNos.length > 0 ? day.periodNos.join(', ') : '–',
      time: day.startTime && day.endTime ? `${day.startTime}–${day.endTime} น.` : null,
      note: day.note,
    }));
    impacts = detail.impacts.map((impact) => ({
      date: impact.date,
      periodNo: impact.periodNo,
      classroomName: impact.classroomName,
      course: impact.courseName ? `${impact.courseCode ?? ''} ${impact.courseName}`.trim() : null,
      teacherName: impact.teacherName,
      studentCount: impact.studentCount,
    }));
  }

  // ช่วงเวลาตามแบบ (“ระหว่างเวลา … น. ถึง เวลา … น.”): ระบุได้เมื่อทุกวันที่ขอมีเวลาของคาบเรียนในระบบ
  const times = days.map((day) => /^(\d{2}:\d{2})–(\d{2}:\d{2})/.exec(day.time ?? ''));
  const timeRange =
    times.length > 0 && times.every((match) => match !== null)
      ? {
          start: times.map((match) => match?.[1] ?? '').sort()[0] ?? '',
          end: times.map((match) => match?.[2] ?? '').sort().at(-1) ?? '',
        }
      : null;

  const status = detail.item.status;
  return {
    schoolName: school.schoolName,
    referenceNo: detail.item.referenceNo,
    requestVersion: detail.requestVersion,
    statusLabel: DOCUMENT_STATUS_META[status].label,
    watermark: WATERMARK[status],
    documentDate: toSchoolDate(detail.submittedAt ?? now),
    // ภาคเรียนของคำร้อง: แสดงเมื่อคำร้องอยู่ในภาคเรียนปัจจุบันเท่านั้น (ไม่เดาชื่อภาคเรียนของคำร้องเก่า)
    termLabel: term && row?.semester_id === term.semesterId ? term.label : null,
    activityName: detail.item.activityName,
    activityTypeLabel: detail.item.activityTypeLabel,
    location: detail.location,
    rationale: detail.rationale,
    objective: detail.objective,
    ownerName: detail.item.ownerName,
    ownerPosition: ownerTeacher?.position ?? null,
    ownerDuty,
    departmentName,
    coOwnerNames: (row?.co_owner_ids ?? [])
      .map((id) => userById.get(id)?.display_name)
      .filter((name): name is string => Boolean(name)),
    startDate: days[0]?.date ?? null,
    endDate: days[days.length - 1]?.date ?? null,
    timeRange,
    days,
    students,
    impacts,
    isDraftPreview: detail.canEdit,
    approvals: approval
      ? approval.timeline.map((entry) => ({
          stepName: entry.stepName ?? '–',
          actorName: entry.actorName
            ? entry.onBehalfOfName
              ? `${entry.actorName} (แทน ${entry.onBehalfOfName})`
              : entry.actorName
            : 'ระบบ',
          actionLabel: ACTION_LABEL[entry.action],
          at: entry.at,
          comment: entry.comment,
        }))
      : null,
    signers: { deputy: signers.deputy, director: signers.director },
  };
}
