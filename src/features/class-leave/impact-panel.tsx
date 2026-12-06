'use client';

import { Fragment } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { Notice } from '@/components/shared/notice';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DOCUMENT_STATUS_META, type DocumentStatus } from '@/config/reference';
import { formatThaiDateFull, formatThaiDateShort } from '@/lib/utils/thai-date';
import type { ImpactPreview } from './actions';

export type ImpactState =
  | { status: 'idle' }
  | { status: 'loading'; previous: ImpactPreview | null }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: ImpactPreview };

const count = (value: number) => value.toLocaleString('th-TH');

function statusLabel(status: string): string {
  return DOCUMENT_STATUS_META[status as DocumentStatus]?.label ?? status;
}

/**
 * ผลกระทบของการขอเวลาเรียน คำนวณที่ Server จากตารางเรียน (ข้อ 13 Step 3)
 * ตัวเลขใช้ประกอบการพิจารณาเท่านั้น ระบบไม่ตัดสินนักเรียนจากจำนวนคาบ
 */
export function ImpactPanel({
  state,
  cumulativeWarning,
  onRetry,
}: {
  state: ImpactState;
  cumulativeWarning: number | null;
  onRetry: () => void;
}) {
  if (state.status === 'idle') {
    return (
      <EmptyState
        compact
        title="ยังคำนวณผลกระทบไม่ได้"
        description="เลือกนักเรียนอย่างน้อย 1 คน และเพิ่มวันที่ขอเวลาเรียน ระบบจะแสดงคาบ รายวิชา และครูผู้สอนที่เกี่ยวข้อง"
      />
    );
  }
  if (state.status === 'error') {
    return (
      <Notice
        tone="danger"
        title="คำนวณผลกระทบไม่สำเร็จ"
        action={
          <button type="button" onClick={onRetry} className="text-label font-medium underline">
            ลองใหม่
          </button>
        }
      >
        {state.message}
      </Notice>
    );
  }
  const data = state.status === 'ready' ? state.data : state.previous;
  if (!data) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-label="กำลังคำนวณผลกระทบ">
        <Skeleton className="h-20" />
        <Skeleton className="h-40" />
      </div>
    );
  }

  const studentById = new Map(data.students.map((student) => [student.id, student]));
  const teacherName = new Map(data.teachers.map((teacher) => [teacher.teacherId, teacher.name]));
  const periodName = new Map(data.periods.map((period) => [period.periodNo, period]));
  const slotsByDate = new Map<string, typeof data.slots>();
  for (const slot of data.slots) {
    slotsByDate.set(slot.date, [...(slotsByDate.get(slot.date) ?? []), slot]);
  }
  const manualSlots = data.slots.filter((slot) => slot.verification === 'manual').length;
  const withoutAccount = data.teachers.filter((teacher) => !teacher.hasAccount);

  const cumulative = data.students
    .map((student) => ({
      student,
      requested: data.periodsByStudent[student.id] ?? 0,
      approved: data.approvedPeriodsByStudent[student.id] ?? 0,
    }))
    .map((row) => ({ ...row, total: row.requested + row.approved }))
    .sort((a, b) => b.total - a.total);
  const overThreshold = cumulativeWarning ? cumulative.filter((row) => row.total >= cumulativeWarning) : [];

  return (
    <div className="flex flex-col gap-4" aria-busy={state.status === 'loading'}>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ['นักเรียน', data.students.length, 'คน'],
            ['คาบที่ขอ', data.totalPeriods, 'คาบ'],
            ['คาบเรียนที่กระทบ', data.slots.length, 'ห้อง × คาบ'],
            ['ครูผู้สอนที่จะได้รับแจ้ง', data.teachers.length, 'คน'],
          ] as const
        ).map(([label, value, unit]) => (
          <div key={label} className="rounded-[0.75rem] bg-surface-subtle px-4 py-3">
            <dt className="text-caption text-muted-foreground">{label}</dt>
            <dd className="text-heading font-bold text-foreground">
              {count(value)} <span className="text-caption font-normal text-muted-foreground">{unit}</span>
            </dd>
          </div>
        ))}
      </dl>

      {data.conflicts.length > 0 ? (
        <Notice tone="warning" title={`พบการขอเวลาเรียนซ้ำซ้อน ${count(data.conflicts.length)} รายการ`}>
          <ul className="mt-1 flex flex-col gap-0.5">
            {data.conflicts.slice(0, 8).map((conflict, index) => (
              <li key={`${conflict.studentId}-${conflict.date}-${conflict.periodNo}-${index}`}>
                {studentById.get(conflict.studentId)?.name ?? 'นักเรียน'} · {formatThaiDateShort(conflict.date)} คาบ{' '}
                {conflict.periodNo} ซ้ำกับ {conflict.referenceNo} “{conflict.activityName}” ({statusLabel(conflict.status)})
              </li>
            ))}
          </ul>
          {data.conflicts.length > 8 ? <p className="mt-1">และอีก {count(data.conflicts.length - 8)} รายการ</p> : null}
          <p className="mt-1.5">ยังส่งคำร้องได้ ผู้พิจารณาจะเห็นข้อมูลนี้ประกอบการตัดสินใจ</p>
        </Notice>
      ) : null}

      {data.weekendDates.length > 0 ? (
        <Notice tone="info" title="มีวันที่ตรงกับวันเสาร์–อาทิตย์">
          {data.weekendDates.map((date) => formatThaiDateShort(date)).join(', ')} — ตรวจสอบว่าเป็นวันที่ตั้งใจเลือก
        </Notice>
      ) : null}

      {!data.hasTimetable ? (
        <Notice tone="warning" title="ยังไม่มีข้อมูลตารางเรียนในระบบ">
          ระบบจึงระบุรายวิชาและครูผู้สอนที่กระทบให้อัตโนมัติไม่ได้ และจะไม่มีการแจ้งครูผู้สอนรายคาบ
          ผู้จัดทำต้องประสานครูผู้สอนเอง
        </Notice>
      ) : manualSlots > 0 ? (
        <Notice tone="warning" title={`มี ${count(manualSlots)} คาบที่ไม่พบในตารางเรียน`}>
          คาบเหล่านี้ระบบไม่ทราบรายวิชาและครูผู้สอน ผู้จัดทำต้องตรวจสอบและประสานเอง
        </Notice>
      ) : null}

      {withoutAccount.length > 0 ? (
        <Notice tone="info" title="ครูผู้สอนบางท่านยังไม่มีบัญชีในระบบ">
          {withoutAccount.map((teacher) => teacher.name).join(', ')} จะไม่ได้รับการแจ้งเตือนในระบบ
        </Notice>
      ) : null}

      {overThreshold.length > 0 && cumulativeWarning ? (
        <Notice tone="info" title={`นักเรียน ${count(overThreshold.length)} คนมีจำนวนคาบสะสมตั้งแต่ ${cumulativeWarning} คาบขึ้นไป`}>
          {overThreshold
            .slice(0, 6)
            .map((row) => `${row.student.name} (${row.total} คาบ)`)
            .join(' · ')}
          {overThreshold.length > 6 ? ` และอีก ${overThreshold.length - 6} คน` : ''} — ตัวเลขนี้ใช้ประกอบการพิจารณาเท่านั้น
        </Notice>
      ) : null}

      {data.slots.length > 0 ? (
        <div className="overflow-hidden rounded-input border border-border">
          <Table>
            <caption className="sr-only">คาบเรียนที่ได้รับผลกระทบ</caption>
            <TableHeader>
              <TableRow>
                <TableHead>คาบ</TableHead>
                <TableHead>ห้อง</TableHead>
                <TableHead>รายวิชา</TableHead>
                <TableHead>ครูผู้สอน</TableHead>
                <TableHead className="text-right">นักเรียน</TableHead>
              </TableRow>
            </TableHeader>
            <tbody>
              {Array.from(slotsByDate.entries()).map(([date, slots]) => (
                <Fragment key={date}>
                  <tr className="border-b border-border/70 bg-accent-soft/40">
                    <th colSpan={5} scope="colgroup" className="px-5 py-2 text-left text-label font-semibold text-foreground">
                      {formatThaiDateFull(date)}
                    </th>
                  </tr>
                  {slots.map((slot) => {
                    const period = periodName.get(slot.periodNo);
                    return (
                      <TableRow key={`${slot.date}-${slot.periodNo}-${slot.classroomId ?? 'none'}`}>
                        <TableCell className="whitespace-nowrap">
                          <span className="font-medium">คาบ {slot.periodNo}</span>
                          {period ? (
                            <span className="block text-caption text-muted-foreground tabular-nums">
                              {period.startTime}–{period.endTime}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{slot.classroomName ?? 'ไม่ระบุห้อง'}</TableCell>
                        <TableCell>
                          {slot.verification === 'manual' ? (
                            <Badge tone="warning">ไม่พบในตารางเรียน</Badge>
                          ) : (
                            <>
                              <span className="font-mono text-caption text-muted-foreground">{slot.courseCode}</span>{' '}
                              {slot.courseName}
                            </>
                          )}
                        </TableCell>
                        <TableCell>
                          {slot.teacherId ? (teacherName.get(slot.teacherId) ?? 'ไม่ทราบชื่อ') : '–'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{slot.studentIds.length}</TableCell>
                      </TableRow>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </Table>
        </div>
      ) : data.totalPeriods > 0 ? (
        <Notice tone="success" title="ไม่มีคาบเรียนที่ได้รับผลกระทบ">
          ตามตารางเรียน ห้องของนักเรียนที่เลือกไม่มีการเรียนการสอนในคาบที่ขอ
        </Notice>
      ) : null}

      {cumulative.length > 0 && data.totalPeriods > 0 ? (
        <details className="group rounded-input border border-border">
          <summary className="cursor-pointer px-4 py-2.5 text-label font-medium select-none marker:text-muted-foreground">
            จำนวนคาบสะสมของนักเรียนแต่ละคน
          </summary>
          <div className="border-t border-border/70">
            <Table>
              <caption className="sr-only">จำนวนคาบที่ขอเวลาเรียนสะสมของนักเรียน</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>นักเรียน</TableHead>
                  <TableHead>ห้อง</TableHead>
                  <TableHead className="text-right">คำร้องนี้</TableHead>
                  <TableHead className="text-right">อนุมัติแล้ว</TableHead>
                  <TableHead className="text-right">รวม</TableHead>
                </TableRow>
              </TableHeader>
              <tbody>
                {cumulative.slice(0, 50).map((row) => (
                  <TableRow key={row.student.id}>
                    <TableCell>{row.student.name}</TableCell>
                    <TableCell className="whitespace-nowrap">{row.student.classroomName ?? '–'}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.requested}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.approved}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{row.total}</TableCell>
                  </TableRow>
                ))}
              </tbody>
            </Table>
            {cumulative.length > 50 ? (
              <p className="px-5 py-2 text-caption text-muted-foreground">
                แสดง 50 คนที่มีจำนวนคาบสะสมมากที่สุด จากทั้งหมด {count(cumulative.length)} คน
              </p>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}
