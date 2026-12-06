/**
 * ข้อมูลประกอบฟอร์มขอเวลาเรียน (ตัวเลือกในฟอร์ม และการค้นหาครูผู้ร่วมรับผิดชอบ)
 * อ่านจากฐานข้อมูลกลางทั้งหมด — ไม่มีรายการใดเขียนตายตัวในหน้าจอ
 */
import 'server-only';
import { forbidden } from '@/lib/errors';
import type { Db } from '@/repositories/db';
import { Departments, Teachers, TimetablePeriods, Users } from '@/schemas/database/master';
import { listClassrooms, type ClassroomOption } from './class-leave';
import type { PeriodDef } from './class-leave-impact';
import type { CurrentUser } from './identity';
import { SETTING_KEYS, getCurrentTerm, getSetting } from './settings';

export interface StaffOption {
  id: string;
  name: string;
  position: string | null;
  departmentName: string | null;
}

export interface ClassLeaveFormOptions {
  /** null = ยังไม่ได้ตั้งค่าปีการศึกษา/ภาคเรียนปัจจุบัน (ฟอร์มใช้งานไม่ได้จนกว่าจะตั้งค่า) */
  termLabel: string | null;
  departments: { id: string; name: string }[];
  classrooms: ClassroomOption[];
  periods: PeriodDef[];
  programs: string[];
  /** จำนวนคาบสะสมที่โรงเรียนกำหนดให้แจ้งเตือน (null = ยังไม่ได้กำหนด ระบบจะไม่เตือนเอง) */
  cumulativeWarning: number | null;
  defaultDepartmentId: string | null;
}

function assertCanAuthor(user: CurrentUser): void {
  if (
    !user.permissions.can('classLeave.requests', 'create') &&
    !user.permissions.can('classLeave.requests', 'edit')
  ) {
    throw forbidden();
  }
}

export async function getFormOptions(db: Db, user: CurrentUser): Promise<ClassLeaveFormOptions> {
  assertCanAuthor(user);
  const [term, departments, periods, classrooms, warning] = await Promise.all([
    getCurrentTerm(db),
    db.repo(Departments).all(),
    db.repo(TimetablePeriods).all(),
    listClassrooms(db, user),
    getSetting(db, SETTING_KEYS.cumulativePeriodWarning),
  ]);
  const threshold = Number(warning);
  return {
    termLabel: term?.semesterId ? term.label : null,
    departments: departments
      .filter((row) => row.status === 'active')
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((row) => ({ id: row.id, name: row.name_th })),
    classrooms,
    periods: periods
      .map((row) => ({
        periodNo: row.period_no,
        name: row.name,
        startTime: row.start_time,
        endTime: row.end_time,
        dayPart: row.day_part,
        isTeaching: row.is_teaching,
      }))
      .sort((a, b) => a.periodNo - b.periodNo),
    programs: Array.from(
      new Set(classrooms.map((room) => room.program).filter((value): value is string => Boolean(value))),
    ).sort((a, b) => a.localeCompare(b, 'th')),
    cumulativeWarning: warning && Number.isFinite(threshold) && threshold > 0 ? threshold : null,
    defaultDepartmentId: user.departmentId,
  };
}

async function loadStaff(db: Db, user: CurrentUser): Promise<StaffOption[]> {
  const [users, teachers, departments] = await Promise.all([
    db.repo(Users).all(),
    db.repo(Teachers).all(),
    db.repo(Departments).all(),
  ]);
  const teacherById = new Map(teachers.map((row) => [row.id, row]));
  const departmentName = new Map(departments.map((row) => [row.id, row.name_th]));
  return users
    .filter((row) => row.status === 'active' && Boolean(row.is_demo) === user.isDemo && row.id !== user.id)
    .map((row) => {
      const teacher = teacherById.get(row.teacher_id ?? '');
      return {
        id: row.id,
        name: row.display_name,
        position: teacher?.position ?? null,
        departmentName: departmentName.get(teacher?.department_id ?? '') ?? null,
      };
    });
}

/** ค้นหาบุคลากรเพื่อเพิ่มเป็นผู้ร่วมรับผิดชอบ — คืนผลจำนวนจำกัด ไม่ส่งรายชื่อทั้งหมดไปยัง browser */
export async function searchStaff(db: Db, user: CurrentUser, query: string, limit = 8): Promise<StaffOption[]> {
  assertCanAuthor(user);
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  return (await loadStaff(db, user))
    .filter((staff) => staff.name.toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name, 'th'))
    .slice(0, Math.min(Math.max(1, limit), 20));
}

export async function getStaffByIds(db: Db, user: CurrentUser, ids: readonly string[]): Promise<StaffOption[]> {
  assertCanAuthor(user);
  if (ids.length === 0) return [];
  const wanted = new Set(ids);
  return (await loadStaff(db, user)).filter((staff) => wanted.has(staff.id));
}
