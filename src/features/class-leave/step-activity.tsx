'use client';

import { Search, UserRoundPlus, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { FormField } from '@/components/shared/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { CLASS_LEAVE_ACTIVITY_TYPES } from '@/config/reference';
import type { ClassLeaveDraftInput } from '@/schemas/forms/class-leave';
import type { StaffOption } from '@/services/class-leave-form';

type ActivityFields = Pick<
  ClassLeaveDraftInput,
  'activityName' | 'activityType' | 'objective' | 'rationale' | 'location' | 'departmentId'
>;

const MAX_CO_OWNERS = 20;

/** ค้นหาบุคลากรจาก Server ครั้งละไม่กี่รายการ แล้วเพิ่มเป็นผู้ร่วมรับผิดชอบ */
function CoOwnerPicker({
  value,
  onChange,
}: {
  value: readonly StaffOption[];
  onChange: (next: StaffOption[]) => void;
}) {
  const inputId = useId();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<StaffOption[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const needle = query.trim();

  useEffect(() => {
    if (needle.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setStatus('loading');
      fetch(`/api/class-leave/staff?q=${encodeURIComponent(needle)}`, { signal: controller.signal })
        .then(async (response) => {
          const body = (await response.json()) as { staff?: StaffOption[] };
          if (!response.ok) throw new Error('search failed');
          setResults(body.staff ?? []);
          setStatus('ready');
        })
        .catch(() => {
          if (!controller.signal.aborted) setStatus('error');
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [needle]);

  const chosen = new Set(value.map((staff) => staff.id));
  const options = needle.length >= 2 ? results.filter((staff) => !chosen.has(staff.id)) : [];
  const full = value.length >= MAX_CO_OWNERS;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-label font-medium">
        ครูผู้ร่วมรับผิดชอบ
      </label>
      {value.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="ผู้ร่วมรับผิดชอบที่เลือก">
          {value.map((staff) => (
            <li
              key={staff.id}
              className="flex h-8 items-center gap-1 rounded-full bg-accent-soft pr-1 pl-3 text-label text-accent"
            >
              {staff.name}
              <button
                type="button"
                onClick={() => onChange(value.filter((item) => item.id !== staff.id))}
                aria-label={`นำ ${staff.name} ออก`}
                className="grid size-6 place-items-center rounded-full hover:bg-rose-soft"
              >
                <X className="size-3.5" strokeWidth={2} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3.5 size-[1.125rem] -translate-y-1/2 text-muted-foreground"
          strokeWidth={1.75}
        />
        <Input
          id={inputId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={full ? `เพิ่มได้ไม่เกิน ${MAX_CO_OWNERS} คน` : 'พิมพ์ชื่ออย่างน้อย 2 ตัวอักษร'}
          disabled={full}
          autoComplete="off"
          className="pl-10"
          aria-describedby={`${inputId}-hint`}
        />
      </div>
      <p id={`${inputId}-hint`} className="text-caption text-muted-foreground">
        ผู้ร่วมรับผิดชอบเห็นและแก้ไขคำร้องนี้ได้ (ไม่บังคับ)
      </p>
      {needle.length >= 2 ? (
        <div className="rounded-input border border-border" aria-live="polite">
          {status === 'loading' ? (
            <p className="px-3 py-2.5 text-label text-muted-foreground">กำลังค้นหา…</p>
          ) : status === 'error' ? (
            <p className="px-3 py-2.5 text-label text-danger">ค้นหาไม่สำเร็จ กรุณาลองใหม่</p>
          ) : options.length === 0 ? (
            <p className="px-3 py-2.5 text-label text-muted-foreground">ไม่พบบุคลากรที่ชื่อตรงกับ “{needle}”</p>
          ) : (
            <ul className="divide-y divide-border/60">
              {options.map((staff) => (
                <li key={staff.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange([...value, staff]);
                      setQuery('');
                    }}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors duration-100 hover:bg-surface-subtle"
                  >
                    <UserRoundPlus className="size-[1.125rem] shrink-0 text-accent" strokeWidth={1.75} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-label font-medium">{staff.name}</span>
                      <span className="block truncate text-caption text-muted-foreground">
                        {[staff.position, staff.departmentName].filter(Boolean).join(' · ') || 'บุคลากร'}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function StepActivity({
  value,
  onChange,
  departments,
  coOwners,
  onCoOwnersChange,
  errors,
}: {
  value: ActivityFields;
  onChange: (patch: Partial<ActivityFields>) => void;
  departments: readonly { id: string; name: string }[];
  coOwners: readonly StaffOption[];
  onCoOwnersChange: (next: StaffOption[]) => void;
  /** ข้อความกำกับช่องที่ยังไม่ครบ (แสดงหลังผู้ใช้พยายามไปต่อหรือส่ง) */
  errors: Partial<Record<keyof ActivityFields, string>>;
}) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <FormField
        id="cl-activity-name"
        label="ชื่อกิจกรรม"
        required
        error={errors.activityName}
        className="lg:col-span-2"
      >
        <Input
          id="cl-activity-name"
          value={value.activityName}
          maxLength={200}
          onChange={(event) => onChange({ activityName: event.target.value })}
          aria-invalid={Boolean(errors.activityName)}
          aria-describedby={errors.activityName ? 'cl-activity-name-error' : undefined}
          placeholder="เช่น การแข่งขันตอบปัญหาวิทยาศาสตร์ ระดับเขตพื้นที่"
        />
      </FormField>

      <FormField id="cl-activity-type" label="ประเภทกิจกรรม" required>
        <Select
          id="cl-activity-type"
          value={value.activityType}
          onChange={(event) =>
            onChange({ activityType: event.target.value as ClassLeaveDraftInput['activityType'] })
          }
        >
          {CLASS_LEAVE_ACTIVITY_TYPES.map((type) => (
            <option key={type.id} value={type.id}>
              {type.label}
            </option>
          ))}
        </Select>
      </FormField>

      <FormField id="cl-department" label="กลุ่มสาระการเรียนรู้/หน่วยงาน" hint="ใช้กำหนดหัวหน้ากลุ่มสาระที่ตรวจสอบคำร้อง">
        <Select
          id="cl-department"
          value={value.departmentId ?? ''}
          onChange={(event) => onChange({ departmentId: event.target.value || null })}
          aria-describedby="cl-department-hint"
        >
          <option value="">ไม่ระบุ</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </Select>
      </FormField>

      <FormField id="cl-location" label="สถานที่" required error={errors.location} className="lg:col-span-2">
        <Input
          id="cl-location"
          value={value.location}
          maxLength={200}
          onChange={(event) => onChange({ location: event.target.value })}
          aria-invalid={Boolean(errors.location)}
          aria-describedby={errors.location ? 'cl-location-error' : undefined}
        />
      </FormField>

      <FormField
        id="cl-rationale"
        label="เหตุผลและความจำเป็น"
        required
        error={errors.rationale}
        hint="ผู้พิจารณาอ่านข้อนี้เพื่อประกอบการอนุมัติ"
      >
        <Textarea
          id="cl-rationale"
          rows={4}
          value={value.rationale}
          maxLength={1000}
          onChange={(event) => onChange({ rationale: event.target.value })}
          aria-invalid={Boolean(errors.rationale)}
          aria-describedby={errors.rationale ? 'cl-rationale-error' : 'cl-rationale-hint'}
        />
      </FormField>

      <FormField id="cl-objective" label="วัตถุประสงค์">
        <Textarea
          id="cl-objective"
          rows={4}
          value={value.objective}
          maxLength={1000}
          onChange={(event) => onChange({ objective: event.target.value })}
        />
      </FormField>

      <div className="lg:col-span-2">
        <CoOwnerPicker value={coOwners} onChange={onCoOwnersChange} />
      </div>
    </div>
  );
}
