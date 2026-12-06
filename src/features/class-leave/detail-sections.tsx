import { CalendarDays, MapPin, UserRound, Users } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Notice } from '@/components/shared/notice';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { LEAVE_DAY_MODES } from '@/config/reference';
import { cn } from '@/lib/utils/cn';
import { formatThaiDateFull, formatThaiDateRange } from '@/lib/utils/thai-date';
import type { ClassLeaveDetail } from '@/services/class-leave';
import type { AttachmentView } from '@/services/class-leave-files';
import { AttachmentList } from './step-attachments';

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="text-body whitespace-pre-line break-words">{children || '–'}</dd>
    </div>
  );
}

/** แถบข้อมูลย่อใต้ชื่อเรื่อง: ผู้จัดทำ ช่วงวันที่ สถานที่ จำนวนนักเรียน */
export function RequestFacts({ detail }: { detail: ClassLeaveDetail }) {
  const { item } = detail;
  const facts: [typeof UserRound, string][] = [
    [UserRound, item.ownerName],
    ...(item.startDate ? [[CalendarDays, formatThaiDateRange(item.startDate, item.endDate)] as [typeof UserRound, string]] : []),
    ...(detail.location ? [[MapPin, detail.location] as [typeof UserRound, string]] : []),
    [Users, `นักเรียน ${item.studentCount.toLocaleString('th-TH')} คน · ${item.periodCount} คาบ`],
  ];
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-label text-muted-foreground">
      {facts.map(([Icon, text]) => (
        <li key={text} className="flex items-center gap-1.5">
          <Icon className="size-4 shrink-0 text-secondary" strokeWidth={1.75} aria-hidden />
          {text}
        </li>
      ))}
    </ul>
  );
}

/**
 * เนื้อหาของคำร้องที่ส่งแล้ว (สำเนา ณ เวลาที่ส่ง) — ใช้ทั้งในหน้ารายละเอียดและหน้าพิจารณาอนุมัติ
 * ผู้รับแจ้ง (ครูผู้สอน/ครูที่ปรึกษา) ได้รับข้อมูลจาก Server เฉพาะนักเรียนและคาบที่เกี่ยวข้องกับตนเท่านั้น
 */
export function ClassLeaveDetailSections({
  detail,
  attachments,
}: {
  detail: ClassLeaveDetail;
  attachments: readonly AttachmentView[];
}) {
  const byRoom = new Map<string, typeof detail.students>();
  for (const student of detail.students) {
    const key = student.classroomName ?? 'ไม่ระบุห้อง';
    byRoom.set(key, [...(byRoom.get(key) ?? []), student]);
  }
  const impactsByDate = new Map<string, typeof detail.impacts>();
  for (const impact of detail.impacts) {
    impactsByDate.set(impact.date, [...(impactsByDate.get(impact.date) ?? []), impact]);
  }
  const hasManual = detail.impacts.some((impact) => impact.verification === 'manual');

  return (
    <div className="flex flex-col gap-6">
      {detail.scopedToViewer ? (
        <Notice tone="info" title="คุณเห็นเฉพาะส่วนที่เกี่ยวข้องกับคุณ">
          รายชื่อและคาบด้านล่างคือนักเรียนในคาบที่คุณสอนหรือห้องที่คุณเป็นครูที่ปรึกษา ไม่ใช่รายชื่อทั้งหมดของกิจกรรม
        </Notice>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>ข้อมูลกิจกรรม</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Field label="ประเภทกิจกรรม">{detail.item.activityTypeLabel}</Field>
            <Field label="สถานที่">{detail.location}</Field>
            <Field label="เหตุผลและความจำเป็น" className="sm:col-span-2">
              {detail.rationale}
            </Field>
            <Field label="วัตถุประสงค์" className="sm:col-span-2">
              {detail.objective}
            </Field>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>วันและคาบที่ขอ</CardTitle>
        </CardHeader>
        <CardContent>
          {detail.days.length === 0 ? (
            <p className="text-label text-muted-foreground">ยังไม่มีข้อมูลวันและคาบของฉบับที่ส่ง</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {detail.days.map((day) => (
                <li key={day.date} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="text-body font-medium">{formatThaiDateFull(day.date)}</span>
                  <span className="text-label text-muted-foreground">
                    {LEAVE_DAY_MODES.find((mode) => mode.id === day.mode)?.label}
                    {day.periodNos.length > 0 ? ` · คาบ ${day.periodNos.join(', ')}` : ''}
                    {day.startTime && day.endTime ? ` · ${day.startTime}–${day.endTime} น.` : ''}
                    {day.note ? ` · ${day.note}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {detail.scopedToViewer ? 'นักเรียนที่เกี่ยวข้องกับคุณ' : 'รายชื่อนักเรียน'}{' '}
            <span className="font-normal text-muted-foreground">{detail.students.length.toLocaleString('th-TH')} คน</span>
          </CardTitle>
        </CardHeader>
        {detail.students.length === 0 ? (
          <CardContent>
            <p className="text-label text-muted-foreground">ไม่มีรายชื่อในส่วนที่คุณมีสิทธิ์เห็น</p>
          </CardContent>
        ) : (
          <div className="px-2 pb-3 sm:px-3">
            {Array.from(byRoom.entries()).map(([room, students]) => (
              <details key={room} className="group border-b border-border/60 last:border-b-0" open={byRoom.size <= 2}>
                <summary className="flex cursor-pointer items-center justify-between gap-3 rounded-control px-3 py-2.5 text-label font-medium select-none hover:bg-surface-subtle">
                  {room}
                  <Badge>{students.length} คน</Badge>
                </summary>
                <ol className="px-3 pb-3">
                  {students.map((student) => (
                    <li key={student.id} className="flex items-center gap-3 py-1 text-label">
                      <span className="w-7 shrink-0 text-right text-caption text-muted-foreground tabular-nums">
                        {student.studentNo ?? '–'}
                      </span>
                      <span className="w-16 shrink-0 font-mono text-caption text-muted-foreground tabular-nums">
                        {student.code}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{student.name}</span>
                    </li>
                  ))}
                </ol>
              </details>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            คาบเรียนที่ได้รับผลกระทบ{' '}
            <span className="font-normal text-muted-foreground">{detail.impacts.length} รายการ</span>
          </CardTitle>
        </CardHeader>
        {detail.impacts.length === 0 ? (
          <CardContent>
            <p className="text-label text-muted-foreground">
              {detail.timetableVerification === 'none'
                ? 'ยังไม่มีข้อมูลผลกระทบของฉบับที่ส่ง'
                : 'ตามตารางเรียน ไม่มีคาบเรียนที่ได้รับผลกระทบ'}
            </p>
          </CardContent>
        ) : (
          <>
            {hasManual ? (
              <div className="px-5 pt-3 sm:px-6">
                <Notice tone="warning">
                  บางคาบไม่พบในตารางเรียนของระบบ ผู้จัดทำต้องประสานครูผู้สอนของคาบนั้นเอง
                </Notice>
              </div>
            ) : null}
            <div className="pt-3 pb-2">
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
                  {Array.from(impactsByDate.entries()).map(([date, impacts]) => (
                    <Fragment key={date}>
                      <tr className="border-b border-border/70 bg-accent-soft/40">
                        <th colSpan={5} scope="colgroup" className="px-5 py-2 text-left text-label font-semibold">
                          {formatThaiDateFull(date)}
                        </th>
                      </tr>
                      {impacts.map((impact) => (
                        <TableRow key={`${impact.date}-${impact.periodNo}-${impact.classroomName ?? ''}`}>
                          <TableCell className="whitespace-nowrap font-medium">คาบ {impact.periodNo}</TableCell>
                          <TableCell className="whitespace-nowrap">{impact.classroomName ?? '–'}</TableCell>
                          <TableCell>
                            {impact.verification === 'manual' ? (
                              <Badge tone="warning">ไม่พบในตารางเรียน</Badge>
                            ) : (
                              <>
                                <span className="font-mono text-caption text-muted-foreground">{impact.courseCode}</span>{' '}
                                {impact.courseName}
                              </>
                            )}
                          </TableCell>
                          <TableCell>
                            {impact.teacherName ?? '–'}
                            {impact.isMine ? (
                              <Badge tone="accent" className="ml-2">
                                คาบของฉัน
                              </Badge>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{impact.studentCount}</TableCell>
                        </TableRow>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </Table>
            </div>
          </>
        )}
      </Card>

      {!detail.scopedToViewer ? (
        <Card>
          <CardHeader>
            <CardTitle>
              เอกสารประกอบ <span className="font-normal text-muted-foreground">{attachments.length} ไฟล์</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {attachments.length > 0 ? (
              <AttachmentList attachments={attachments} />
            ) : (
              <p className="text-label text-muted-foreground">ไม่มีเอกสารประกอบ</p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
