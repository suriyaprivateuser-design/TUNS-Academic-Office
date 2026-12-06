'use client';

import { FileUp, Search, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmationDialog } from '@/components/shared/confirmation-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';
import { cn } from '@/lib/utils/cn';
import { MAX_STUDENTS_PER_REQUEST } from '@/schemas/forms/class-leave';
import type { ClassroomOption, StudentOption } from '@/services/class-leave';
import { ImportStudentsDialog } from './import-students-dialog';

interface SearchResult {
  students: StudentOption[];
  total: number;
}

const RESULT_LIMIT = 100;

async function fetchStudents(params: URLSearchParams, signal?: AbortSignal): Promise<SearchResult> {
  const response = await fetch(`/api/class-leave/students?${params.toString()}`, { signal });
  const body = (await response.json().catch(() => null)) as (SearchResult & { message?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.message ?? 'ค้นหานักเรียนไม่สำเร็จ กรุณาลองใหม่');
  return body;
}

/** เรียงตามระดับชั้น ห้อง และเลขที่ — ลำดับเดียวกับบัญชีรายชื่อในหนังสือ */
function sortStudents(students: readonly StudentOption[]): StudentOption[] {
  return [...students].sort(
    (a, b) =>
      (a.level ?? 99) - (b.level ?? 99) ||
      (a.classroomName ?? '').localeCompare(b.classroomName ?? '', 'th', { numeric: true }) ||
      (a.studentNo ?? 999) - (b.studentNo ?? 999) ||
      a.code.localeCompare(b.code),
  );
}

/**
 * Student Picker (ข้อ 13 Step 2)
 * ค้นจากรหัส/ชื่อ กรองตามระดับชั้น ห้อง แผนการเรียน เลือกข้ามห้องได้ เลือกทั้งห้อง และนำเข้ารหัสจากไฟล์
 * รายชื่อมาจากฐานข้อมูลกลางผ่าน Server ครั้งละจำนวนจำกัด — หน้าจอไม่เคยถือรายชื่อทั้งโรงเรียน
 */
export function StudentPicker({
  classrooms,
  programs,
  selected,
  onChange,
}: {
  classrooms: readonly ClassroomOption[];
  programs: readonly string[];
  selected: readonly StudentOption[];
  onChange: (next: StudentOption[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState('');
  const [classroomId, setClassroomId] = useState('');
  const [program, setProgram] = useState('');
  const [state, setState] = useState<
    { status: 'loading' } | { status: 'error'; message: string } | ({ status: 'ready' } & SearchResult)
  >({ status: 'loading' });
  const [reloadToken, setReloadToken] = useState(0);
  const [addingRoom, setAddingRoom] = useState(false);
  const [tab, setTab] = useState<'search' | 'selected'>('search');
  const [importOpen, setImportOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const selectedIds = useMemo(() => new Set(selected.map((student) => student.id)), [selected]);
  const levels = useMemo(
    () => Array.from(new Set(classrooms.map((room) => room.level))).sort((a, b) => a - b),
    [classrooms],
  );
  const roomOptions = classrooms.filter(
    (room) => (!level || room.level === Number(level)) && (!program || room.program === program),
  );
  const activeRoom = classrooms.find((room) => room.id === classroomId) ?? null;

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: String(RESULT_LIMIT) });
      if (query.trim()) params.set('q', query.trim());
      if (level) params.set('level', level);
      if (classroomId) params.append('classroomId', classroomId);
      if (program) params.set('program', program);
      setState({ status: 'loading' });
      fetchStudents(params, controller.signal)
        .then((result) => setState({ status: 'ready', ...result }))
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setState({ status: 'error', message: error instanceof Error ? error.message : 'ค้นหาไม่สำเร็จ' });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, level, classroomId, program, reloadToken]);

  const add = (students: readonly StudentOption[]): number => {
    const fresh = students.filter((student) => !selectedIds.has(student.id));
    if (fresh.length === 0) return 0;
    const room = MAX_STUDENTS_PER_REQUEST - selected.length;
    if (room <= 0) {
      toast.error(`เลือกนักเรียนได้ไม่เกิน ${MAX_STUDENTS_PER_REQUEST} คนต่อคำร้อง`);
      return 0;
    }
    const accepted = fresh.slice(0, room);
    if (accepted.length < fresh.length) {
      toast.warning(`เพิ่มได้ ${accepted.length} คน (ครบจำนวนสูงสุด ${MAX_STUDENTS_PER_REQUEST} คนต่อคำร้อง)`);
    }
    onChange(sortStudents([...selected, ...accepted]));
    return accepted.length;
  };

  const remove = (ids: ReadonlySet<string>) => onChange(selected.filter((student) => !ids.has(student.id)));

  const toggle = (student: StudentOption) => {
    if (selectedIds.has(student.id)) remove(new Set([student.id]));
    else add([student]);
  };

  const results = state.status === 'ready' ? state.students : [];
  const shownSelected = results.filter((student) => selectedIds.has(student.id)).length;
  const allShownSelected = results.length > 0 && shownSelected === results.length;

  const toggleAllShown = () => {
    if (allShownSelected) remove(new Set(results.map((student) => student.id)));
    else add(results);
  };

  const addWholeRoom = async () => {
    if (!activeRoom) return;
    setAddingRoom(true);
    try {
      const params = new URLSearchParams({ limit: '1000' });
      params.append('classroomId', activeRoom.id);
      const { students } = await fetchStudents(params);
      const added = add(students);
      if (added > 0) toast.success(`เพิ่ม ${activeRoom.name} ${added} คน`);
      else toast.message(`นักเรียน ${activeRoom.name} อยู่ในรายการแล้วทั้งหมด`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'เพิ่มทั้งห้องไม่สำเร็จ');
    } finally {
      setAddingRoom(false);
    }
  };

  const groups = useMemo(() => {
    const byRoom = new Map<string, { name: string; students: StudentOption[] }>();
    for (const student of selected) {
      const key = student.classroomId ?? 'none';
      const group = byRoom.get(key) ?? { name: student.classroomName ?? 'ไม่ระบุห้อง', students: [] };
      group.students.push(student);
      byRoom.set(key, group);
    }
    return Array.from(byRoom.entries()).map(([key, group]) => ({ key, ...group }));
  }, [selected]);

  const searchPane = (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3.5 size-[1.125rem] -translate-y-1/2 text-muted-foreground"
          strokeWidth={1.75}
        />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="ค้นหารหัสประจำตัวหรือชื่อนักเรียน"
          aria-label="ค้นหานักเรียน"
          className="pl-10"
        />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Select
          aria-label="ระดับชั้น"
          value={level}
          onChange={(event) => {
            setLevel(event.target.value);
            setClassroomId('');
          }}
        >
          <option value="">ทุกระดับชั้น</option>
          {levels.map((value) => (
            <option key={value} value={value}>
              ม.{value}
            </option>
          ))}
        </Select>
        <Select aria-label="ห้องเรียน" value={classroomId} onChange={(event) => setClassroomId(event.target.value)}>
          <option value="">ทุกห้อง</option>
          {roomOptions.map((room) => (
            <option key={room.id} value={room.id}>
              {room.name} ({room.studentCount} คน)
            </option>
          ))}
        </Select>
        {programs.length > 0 ? (
          <Select
            aria-label="แผนการเรียน"
            value={program}
            onChange={(event) => {
              setProgram(event.target.value);
              setClassroomId('');
            }}
            className="col-span-2 sm:col-span-1"
          >
            <option value="">ทุกแผนการเรียน</option>
            {programs.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex cursor-pointer items-center gap-2.5 text-label">
          <Checkbox
            checked={allShownSelected ? true : shownSelected > 0 ? 'indeterminate' : false}
            onCheckedChange={toggleAllShown}
            disabled={results.length === 0}
          />
          เลือกทั้งหมดที่แสดง
          {state.status === 'ready' ? (
            <span className="text-muted-foreground tabular-nums">({results.length} คน)</span>
          ) : null}
        </label>
        <div className="flex flex-wrap gap-2">
          {activeRoom ? (
            <Button variant="soft" size="sm" loading={addingRoom} onClick={() => void addWholeRoom()}>
              <Users className="size-4" strokeWidth={1.75} aria-hidden />
              เลือกทั้งห้อง {activeRoom.name}
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
            <FileUp className="size-4" strokeWidth={1.75} aria-hidden />
            นำเข้ารหัสนักเรียน
          </Button>
        </div>
      </div>

      <div className="min-h-64 overflow-hidden rounded-input border border-border" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' ? (
          <div className="flex flex-col gap-2 p-3" role="status" aria-label="กำลังค้นหา">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-10" />
            ))}
          </div>
        ) : state.status === 'error' ? (
          <div className="p-3">
            <Notice
              tone="danger"
              action={
                <Button size="sm" variant="secondary" onClick={() => setReloadToken((token) => token + 1)}>
                  ลองใหม่
                </Button>
              }
            >
              {state.message}
            </Notice>
          </div>
        ) : results.length === 0 ? (
          <EmptyState
            compact
            illustration="empty-search"
            title="ไม่พบนักเรียนตามเงื่อนไข"
            description="ลองตรวจตัวสะกด ใช้รหัสประจำตัว หรือเปลี่ยนตัวกรองระดับชั้นและห้อง"
          />
        ) : (
          <ul className="max-h-[26rem] divide-y divide-border/60 overflow-y-auto" aria-label="ผลการค้นหานักเรียน">
            {results.map((student) => {
              const checked = selectedIds.has(student.id);
              return (
                <li key={student.id}>
                  <label
                    className={cn(
                      'flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors duration-100 hover:bg-surface-subtle',
                      checked && 'bg-accent-soft/50',
                    )}
                  >
                    <Checkbox checked={checked} onCheckedChange={() => toggle(student)} />
                    <span className="w-16 shrink-0 font-mono text-caption text-muted-foreground tabular-nums">
                      {student.code}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-label">{student.name}</span>
                    <span className="shrink-0 text-caption text-muted-foreground">
                      {student.classroomName ?? 'ไม่ระบุห้อง'}
                      {student.studentNo ? ` เลขที่ ${student.studentNo}` : ''}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {state.status === 'ready' && state.total > results.length ? (
        <p className="text-caption text-muted-foreground">
          แสดง {results.length} จาก {state.total.toLocaleString('th-TH')} คน — พิมพ์คำค้นหรือเลือกห้องเพื่อจำกัดผลลัพธ์
        </p>
      ) : null}
    </div>
  );

  const selectedPane = (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-label font-semibold">
          เลือกแล้ว <span className="tabular-nums">{selected.length}</span> คน
          {groups.length > 0 ? (
            <span className="font-normal text-muted-foreground"> จาก {groups.length} ห้อง</span>
          ) : null}
        </p>
        {selected.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
            <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
            ล้างทั้งหมด
          </Button>
        ) : null}
      </div>
      <div className="min-h-64 rounded-input border border-border">
        {selected.length === 0 ? (
          <EmptyState
            compact
            title="ยังไม่ได้เลือกนักเรียน"
            description="ค้นหาแล้วติ๊กเลือก เลือกทั้งห้อง หรือนำเข้ารหัสนักเรียนจากไฟล์"
          />
        ) : (
          <div className="max-h-[34rem] overflow-y-auto">
            {groups.map((group) => (
              <section key={group.key} aria-label={group.name}>
                <div className="sticky top-0 z-[1] flex items-center justify-between gap-2 border-b border-border/60 bg-surface-subtle px-3 py-1.5">
                  <h4 className="text-caption font-semibold text-foreground">
                    {group.name}{' '}
                    <span className="font-normal text-muted-foreground tabular-nums">{group.students.length} คน</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => remove(new Set(group.students.map((student) => student.id)))}
                    className="rounded-md px-1.5 py-0.5 text-caption text-muted-foreground hover:bg-surface hover:text-danger"
                  >
                    นำออกทั้งห้อง
                  </button>
                </div>
                <ul className="divide-y divide-border/50">
                  {group.students.map((student) => (
                    <li key={student.id} className="flex items-center gap-3 py-1.5 pr-1.5 pl-3">
                      <span className="w-7 shrink-0 text-right text-caption text-muted-foreground tabular-nums">
                        {student.studentNo ?? '–'}
                      </span>
                      <span className="w-16 shrink-0 font-mono text-caption text-muted-foreground tabular-nums">
                        {student.code}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-label">{student.name}</span>
                      <button
                        type="button"
                        onClick={() => remove(new Set([student.id]))}
                        aria-label={`นำ ${student.name} ออก`}
                        className="grid size-8 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-danger-soft hover:text-danger"
                      >
                        <X className="size-4" strokeWidth={1.75} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="lg:hidden">
        <Tabs
          label="มุมมองรายชื่อนักเรียน"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'search', label: 'ค้นหาและเลือก' },
            { value: 'selected', label: 'ที่เลือกแล้ว', count: selected.length },
          ]}
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className={cn(tab === 'search' ? 'block' : 'hidden', 'lg:block')}>
          <h3 className="mb-3 hidden items-center gap-2 text-subheading font-semibold lg:flex">
            <UserPlus className="size-[1.125rem] text-accent" strokeWidth={1.75} aria-hidden />
            ค้นหาและเลือก
          </h3>
          {searchPane}
        </div>
        <div className={cn(tab === 'selected' ? 'block' : 'hidden', 'lg:block')}>
          <h3 className="mb-3 hidden text-subheading font-semibold lg:block">รายชื่อที่เลือก</h3>
          {selectedPane}
        </div>
      </div>

      <ImportStudentsDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImport={(students) => {
          const added = add(students);
          if (added > 0) toast.success(`เพิ่มนักเรียน ${added} คน`);
          else toast.message('นักเรียนที่นำเข้าอยู่ในรายการแล้วทั้งหมด');
        }}
      />
      <ConfirmationDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="ล้างรายชื่อที่เลือกทั้งหมด"
        description={`นักเรียน ${selected.length} คนจะถูกนำออกจากคำร้องนี้ (ไม่กระทบข้อมูลนักเรียน)`}
        confirmLabel="ล้างรายชื่อ"
        tone="danger"
        onConfirm={() => {
          onChange([]);
          setConfirmClear(false);
        }}
      />
    </div>
  );
}
