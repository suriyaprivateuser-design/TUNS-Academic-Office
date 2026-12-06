'use client';

import { ArrowLeft, ArrowRight, Check, CloudOff, LoaderCircle, Save, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmationDialog } from '@/components/shared/confirmation-dialog';
import { FormStepper, type StepItem } from '@/components/shared/form-stepper';
import { Notice } from '@/components/shared/notice';
import { ReferenceChip } from '@/components/shared/reference-chip';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { findSubmitIssues, type ClassLeaveDraftInput } from '@/schemas/forms/class-leave';
import type { StudentOption } from '@/services/class-leave';
import type { AttachmentView } from '@/services/class-leave-files';
import type { ClassLeaveFormOptions, StaffOption } from '@/services/class-leave-form';
import {
  previewImpactAction,
  previewRouteAction,
  saveDraftAction,
  submitRequestAction,
} from './actions';
import type { ImpactState } from './impact-panel';
import { StepActivity } from './step-activity';
import { StepAttachments } from './step-attachments';
import { StepReview, type RouteState } from './step-review';
import { StepSchedule } from './step-schedule';
import { StudentPicker } from './student-picker';

const STEPS = [
  { id: 1, label: 'ข้อมูลกิจกรรม', title: 'ข้อมูลกิจกรรม' },
  { id: 2, label: 'นักเรียน', title: 'เลือกนักเรียน' },
  { id: 3, label: 'วันและคาบ', title: 'วันและคาบที่ขอเวลาเรียน' },
  { id: 4, label: 'เอกสารประกอบ', title: 'เอกสารประกอบ' },
  { id: 5, label: 'ตรวจสอบและส่ง', title: 'ตรวจสอบและส่งเสนออนุมัติ' },
] as const;

const AUTOSAVE_MS = 2500;

export interface SavedRequest {
  id: string;
  version: number;
  referenceNo: string | null;
}

export interface ClassLeaveFormInitial {
  saved: SavedRequest | null;
  draft: ClassLeaveDraftInput;
  students: StudentOption[];
  coOwners: StaffOption[];
  attachments: AttachmentView[];
  /** ความเห็นของผู้พิจารณาเมื่อคำร้องถูกส่งกลับแก้ไข */
  returnedComment: { by: string; comment: string | null } | null;
  step: number;
}

type SaveState = 'idle' | 'saving' | 'error' | 'conflict';

const clampStep = (step: number) => Math.min(5, Math.max(1, Math.round(step) || 1));

export function ClassLeaveForm({
  options,
  initial,
}: {
  options: ClassLeaveFormOptions;
  initial: ClassLeaveFormInitial;
}) {
  const router = useRouter();
  // คีย์กันการทำซ้ำ: หนึ่งคีย์ต่อการเปิดฟอร์มหนึ่งครั้ง — กดซ้ำหรือเครือข่ายส่งซ้ำจะไม่ได้คำร้อง/การส่งสองครั้ง
  const [createKey] = useState(() => crypto.randomUUID());
  const [submitKey] = useState(() => crypto.randomUUID());

  const [draft, setDraft] = useState(initial.draft);
  const [students, setStudents] = useState(initial.students);
  const [coOwners, setCoOwners] = useState(initial.coOwners);
  const [attachments, setAttachments] = useState(initial.attachments);
  const [step, setStep] = useState(() => clampStep(initial.step));
  const [reached, setReached] = useState(() => Math.max(clampStep(initial.step), clampStep(initial.draft.formStep)));

  const [saved, setSaved] = useState(initial.saved);
  const [revision, setRevision] = useState(0);
  const [savedRevision, setSavedRevision] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [flushRequested, setFlushRequested] = useState(false);
  const [creating, setCreating] = useState(false);

  const [showErrors, setShowErrors] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [impact, setImpact] = useState<ImpactState>({ status: 'idle' });
  const [impactToken, setImpactToken] = useState(0);
  const [route, setRoute] = useState<RouteState>({ status: 'loading' });

  const dirty = revision !== savedRevision;
  const studentIds = useMemo(() => students.map((student) => student.id), [students]);
  const input: ClassLeaveDraftInput = useMemo(
    () => ({
      ...draft,
      studentIds,
      coOwnerIds: coOwners.map((staff) => staff.id),
      formStep: reached,
    }),
    [draft, studentIds, coOwners, reached],
  );
  const issues = useMemo(() => findSubmitIssues(input), [input]);

  const touch = () => {
    setRevision((value) => value + 1);
    if (saveState === 'error') setSaveState('idle');
  };
  const edit = (patch: Partial<ClassLeaveDraftInput>) => {
    setDraft((current) => ({ ...current, ...patch }));
    touch();
  };

  const runSave = async () => {
    const startedAt = revision;
    const isCreate = saved === null;
    setFlushRequested(false);
    setSaveState('saving');
    setSaveError(null);
    const result = await saveDraftAction(
      saved ? { id: saved.id, expectedVersion: saved.version } : null,
      input,
      createKey,
    );
    if (!result.ok) {
      setCreating(false);
      setSaveError(result.error.message);
      setSaveState(result.error.code === 'CONFLICT' ? 'conflict' : 'error');
      return;
    }
    setSaved((current) => ({
      id: result.data.id,
      version: result.data.version,
      referenceNo: result.data.referenceNo ?? current?.referenceNo ?? null,
    }));
    setSavedRevision(startedAt);
    setSaveState('idle');
    if (isCreate) {
      // ได้เลขอ้างอิงแล้ว: ย้ายไปยังหน้าของฉบับร่างนี้ เพื่อให้โหลดหน้าใหม่แล้วกลับมาทำต่อได้
      router.replace(`/class-leave/${result.data.id}/edit?step=${step}`);
    }
  };

  // บันทึกอัตโนมัติหลังหยุดพิมพ์ (เมื่อมีฉบับร่างแล้ว) หรือทันทีเมื่อผู้ใช้สั่งบันทึก/ไปขั้นถัดไป
  useEffect(() => {
    if (!dirty || saveState === 'saving' || saveState === 'conflict') return;
    if (saveState === 'error' && !flushRequested) return;
    if (!saved && !flushRequested) return;
    const timer = setTimeout(() => void runSave(), flushRequested ? 0 : AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // runSave อ่านค่าล่าสุดของ render นี้ — ผูกกับตัวนับการแก้ไขและสถานะการบันทึกก็เพียงพอ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, savedRevision, saveState, flushRequested, saved]);

  // เตือนก่อนปิดหน้าเมื่อยังมีการแก้ไขที่ไม่ได้บันทึก
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const canComputeImpact = studentIds.length > 0 && draft.days.length > 0;
  const impactKey = JSON.stringify([studentIds, draft.days, impactToken]);
  const requestId = saved?.id ?? null;
  useEffect(() => {
    if ((step !== 3 && step !== 5) || !canComputeImpact) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setImpact((current) => ({
        status: 'loading',
        previous: current.status === 'ready' ? current.data : current.status === 'loading' ? current.previous : null,
      }));
      void previewImpactAction({ studentIds, days: draft.days }, requestId).then((result) => {
        if (cancelled) return;
        setImpact(result.ok ? { status: 'ready', data: result.data } : { status: 'error', message: result.error.message });
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // impactKey สรุปรายชื่อนักเรียนและวัน/คาบทั้งหมดไว้แล้ว
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [impactKey, step, canComputeImpact, requestId]);

  const departmentId = draft.departmentId;
  useEffect(() => {
    if (step !== 5) return;
    let cancelled = false;
    void previewRouteAction(requestId, departmentId).then((result) => {
      if (cancelled) return;
      setRoute(result.ok ? { status: 'ready', data: result.data } : { status: 'error', message: result.error.message });
    });
    return () => {
      cancelled = true;
    };
  }, [step, requestId, departmentId]);

  const activityErrors = showErrors
    ? Object.fromEntries(issues.filter((issue) => issue.step === 1).map((issue) => [issue.field, issue.message]))
    : {};

  const goTo = (target: number) => {
    const next = clampStep(target);
    if (next > 1 && draft.activityName.trim().length < 3) {
      // ชื่อกิจกรรมเป็นข้อมูลขั้นต่ำของฉบับร่าง (ใช้แสดงในรายการและในการแจ้งเตือน)
      setShowErrors(true);
      setStep(1);
      toast.error('กรุณาระบุชื่อกิจกรรมก่อนไปขั้นถัดไป');
      return;
    }
    if (next > reached) {
      setReached(next);
      setRevision((value) => value + 1);
    }
    if (!saved) setCreating(true);
    setFlushRequested(true);
    setStep(next);
    if (next === 5) setShowErrors(true);
    // จำขั้นปัจจุบันไว้ใน URL: โหลดหน้าใหม่แล้วกลับมาที่ขั้นเดิม (ฉบับร่างใหม่ยังไม่มี URL ของตัวเอง)
    if (saved) window.history.replaceState(null, '', `${window.location.pathname}?step=${next}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const saveNow = () => {
    if (draft.activityName.trim().length < 3) {
      setShowErrors(true);
      setStep(1);
      toast.error('กรุณาระบุชื่อกิจกรรมก่อนบันทึกฉบับร่าง');
      return;
    }
    if (!dirty && saved) {
      toast.message('บันทึกแล้ว ไม่มีการแก้ไขใหม่');
      return;
    }
    if (!saved) setCreating(true);
    setFlushRequested(true);
  };

  const routeBlocked =
    route.status === 'ready' && (!route.data || route.data.steps.some((item) => item.state === 'blocked'));
  const canSubmit =
    issues.length === 0 && saved !== null && !dirty && saveState === 'idle' && route.status === 'ready' && !routeBlocked;

  const submit = async () => {
    if (!saved) return;
    setSubmitting(true);
    setSubmitError(null);
    const result = await submitRequestAction(saved.id, saved.version, submitKey);
    if (result.ok) {
      toast.success(
        result.data.waitingAt ? `ส่งคำร้องแล้ว รอ${result.data.waitingAt}` : 'ส่งคำร้องแล้ว',
      );
      router.replace(`/class-leave/${saved.id}`);
      return;
    }
    setSubmitting(false);
    setConfirmSubmit(false);
    setSubmitError(result.error.message);
    if (result.error.code === 'CONFLICT') setSaveState('conflict');
  };

  const stepItems: StepItem[] = STEPS.map((item) => ({
    id: item.id,
    label: item.label,
    state:
      item.id > reached || item.id === 5
        ? 'idle'
        : issues.some((issue) => issue.step === item.id)
          ? 'issue'
          : 'complete',
  }));
  const current = STEPS.find((item) => item.id === step) ?? STEPS[0];
  const departmentName = options.departments.find((item) => item.id === draft.departmentId)?.name ?? null;
  const shownImpact: ImpactState = canComputeImpact ? impact : { status: 'idle' };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-center gap-2 text-label text-muted-foreground">
              {saved?.referenceNo ? <ReferenceChip value={saved.referenceNo} /> : <span>ฉบับร่างใหม่ (ยังไม่มีเลขอ้างอิง)</span>}
              {options.termLabel ? <span>· {options.termLabel}</span> : null}
            </div>
            <SaveIndicator state={saveState} dirty={dirty} hasDraft={saved !== null} />
          </div>
          <FormStepper steps={stepItems} current={step} onSelect={goTo} label="ขั้นตอนของแบบฟอร์มขอเวลาเรียน" />
        </CardContent>
      </Card>

      {initial.returnedComment ? (
        <Notice tone="warning" title={`ถูกส่งกลับแก้ไขโดย ${initial.returnedComment.by}`}>
          {initial.returnedComment.comment ?? 'ไม่มีความเห็นเพิ่มเติม'}
        </Notice>
      ) : null}

      {saveState === 'conflict' ? (
        <Notice
          tone="danger"
          title="ฉบับร่างนี้ถูกแก้ไขจากที่อื่น"
          action={
            <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
              โหลดฉบับล่าสุด
            </Button>
          }
        >
          {saveError} การแก้ไขในหน้านี้ที่ยังไม่ได้บันทึกจะไม่ถูกเก็บ
        </Notice>
      ) : saveState === 'error' ? (
        <Notice
          tone="danger"
          title="บันทึกฉบับร่างไม่สำเร็จ"
          action={
            <Button size="sm" variant="secondary" onClick={() => setFlushRequested(true)}>
              ลองบันทึกอีกครั้ง
            </Button>
          }
        >
          {saveError}
        </Notice>
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-6">
          <h2 className="text-heading font-semibold">{current.title}</h2>

          {step === 1 ? (
            <StepActivity
              value={draft}
              onChange={edit}
              departments={options.departments}
              coOwners={coOwners}
              onCoOwnersChange={(next) => {
                setCoOwners(next);
                touch();
              }}
              errors={activityErrors}
            />
          ) : null}

          {step === 2 ? (
            <>
              {showErrors && students.length === 0 ? (
                <p role="alert" className="-mt-2 text-label font-medium text-danger">
                  กรุณาเลือกนักเรียนอย่างน้อย 1 คน
                </p>
              ) : null}
              <StudentPicker
                classrooms={options.classrooms}
                programs={options.programs}
                selected={students}
                onChange={(next) => {
                  setStudents(next);
                  touch();
                }}
              />
            </>
          ) : null}

          {step === 3 ? (
            <StepSchedule
              days={draft.days}
              onChange={(days) => edit({ days })}
              periods={options.periods}
              impact={shownImpact}
              cumulativeWarning={options.cumulativeWarning}
              onRetryImpact={() => setImpactToken((token) => token + 1)}
              error={showErrors ? issues.find((issue) => issue.step === 3)?.message : undefined}
            />
          ) : null}

          {step === 4 ? (
            <StepAttachments requestId={requestId} attachments={attachments} onChange={setAttachments} />
          ) : null}

          {step === 5 ? (
            <StepReview
              draft={input}
              students={students}
              coOwners={coOwners}
              departmentName={departmentName}
              attachments={attachments}
              issues={issues}
              impact={shownImpact}
              route={route}
              cumulativeWarning={options.cumulativeWarning}
              pdfHref={saved && !dirty ? `/api/class-leave/${saved.id}/pdf?inline=1` : null}
              onEdit={goTo}
              onRetryImpact={() => setImpactToken((token) => token + 1)}
            />
          ) : null}

          {submitError ? (
            <Notice tone="danger" title="ส่งคำร้องไม่สำเร็จ">
              {submitError}
            </Notice>
          ) : null}
        </CardContent>

        <div className="flex flex-col-reverse gap-2 border-t border-border/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Button variant="ghost" onClick={() => goTo(step - 1)} disabled={step === 1}>
            <ArrowLeft className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
            ย้อนกลับ
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="secondary" onClick={saveNow} loading={saveState === 'saving' && !creating} disabled={saveState === 'conflict'}>
              <Save className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
              บันทึกฉบับร่าง
            </Button>
            {step < 5 ? (
              <Button onClick={() => goTo(step + 1)} loading={creating} disabled={saveState === 'conflict'}>
                ถัดไป
                <ArrowRight className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
              </Button>
            ) : (
              <Button onClick={() => setConfirmSubmit(true)} disabled={!canSubmit}>
                <Send className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                ส่งเสนออนุมัติ
              </Button>
            )}
          </div>
        </div>
      </Card>

      <ConfirmationDialog
        open={confirmSubmit}
        onOpenChange={setConfirmSubmit}
        title="ส่งคำร้องเข้าสู่การพิจารณา"
        description={`“${draft.activityName}” · นักเรียน ${students.length.toLocaleString('th-TH')} คน · ${draft.days.length} วัน — หลังส่งแล้วจะแก้ไขไม่ได้จนกว่าผู้พิจารณาจะส่งกลับ`}
        confirmLabel="ส่งเสนออนุมัติ"
        loading={submitting}
        onConfirm={() => void submit()}
      />
    </div>
  );
}

function SaveIndicator({ state, dirty, hasDraft }: { state: SaveState; dirty: boolean; hasDraft: boolean }) {
  const content =
    state === 'saving' ? (
      <>
        <LoaderCircle className="size-4 animate-spin" strokeWidth={1.75} aria-hidden />
        กำลังบันทึก…
      </>
    ) : state === 'error' || state === 'conflict' ? (
      <>
        <CloudOff className="size-4 text-danger" strokeWidth={1.75} aria-hidden />
        ยังไม่ได้บันทึก
      </>
    ) : !hasDraft ? (
      'ยังไม่ได้บันทึกฉบับร่าง'
    ) : dirty ? (
      'มีการแก้ไขที่รอบันทึก'
    ) : (
      <>
        <Check className="size-4 text-success" strokeWidth={2} aria-hidden />
        บันทึกฉบับร่างแล้ว
      </>
    );
  return (
    <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-label text-muted-foreground">
      {content}
    </p>
  );
}
