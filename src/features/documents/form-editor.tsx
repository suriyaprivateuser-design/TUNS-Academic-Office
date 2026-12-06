'use client';

import { Check, CloudOff, FileSearch, LoaderCircle, Save, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ApprovalRoute, isRouteBlocked, type RouteState } from '@/components/shared/approval-route';
import { ConfirmationDialog } from '@/components/shared/confirmation-dialog';
import { Notice } from '@/components/shared/notice';
import { ReferenceChip } from '@/components/shared/reference-chip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  getAcademicForm,
  isFieldVisible,
  type FormId,
  type FormValue,
  type FormValues,
} from '@/config/academic-forms';
import { findFormIssues, parseFormValues } from '@/schemas/forms/academic-forms';
import {
  previewDocumentRouteAction,
  saveDocumentAction,
  submitDocumentAction,
  type SavedDocument,
} from './actions';
import { FormFieldControl, fieldDomId } from './form-fields';

const AUTOSAVE_MS = 2500;
const MAX_LISTED_PROBLEMS = 8;

export interface FormEditorInitial {
  saved: SavedDocument | null;
  values: FormValues;
  /** ความเห็นของผู้พิจารณาเมื่อเอกสารถูกส่งกลับแก้ไข */
  returnedComment: string | null;
  returned: boolean;
  /** เปิดกล่องยืนยันการส่งทันที (ผู้ใช้กด “ส่ง” ตั้งแต่ยังไม่มีฉบับร่าง — ระบบบันทึกให้แล้วพามาหน้านี้) */
  sendNow: boolean;
}

type SaveState = 'idle' | 'saving' | 'error' | 'conflict';

/**
 * ตัวกรอกแบบฟอร์ม วก. — วาดช่องกรอกจากนิยามของแบบในทะเบียนกลาง (config/academic-forms)
 *
 * - “บันทึกฉบับร่าง” ครั้งแรกสร้างเอกสารและได้เลขอ้างอิง หลังจากนั้นบันทึกอัตโนมัติเมื่อหยุดพิมพ์
 * - ตรวจรูปแบบข้อมูลทันทีด้วย schema เดียวกับ Server และตรวจความครบถ้วนเมื่อกดส่ง
 * - Server ตรวจซ้ำทุกครั้ง (สิทธิ์ ชนิดข้อมูล ความครบถ้วน เวอร์ชัน) — หน้าจอนี้ไม่ใช่ด่านตรวจสุดท้าย
 */
export function FormEditor({
  formId,
  termLabel,
  initial,
}: {
  formId: FormId;
  termLabel: string | null;
  initial: FormEditorInitial;
}) {
  const router = useRouter();
  const baseId = useId();
  const def = getAcademicForm(formId);
  // คีย์กันการทำซ้ำ: หนึ่งคีย์ต่อการเปิดฟอร์มหนึ่งครั้ง
  const [createKey] = useState(() => crypto.randomUUID());
  const [submitKey] = useState(() => crypto.randomUUID());

  const [values, setValues] = useState(initial.values);
  const [saved, setSaved] = useState(initial.saved);
  const [revision, setRevision] = useState(0);
  const [savedRevision, setSavedRevision] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [flushRequested, setFlushRequested] = useState(false);
  const [creating, setCreating] = useState(false);

  const [showProblems, setShowProblems] = useState(initial.sendNow);
  const [confirmOpen, setConfirmOpen] = useState(initial.sendNow);
  const [route, setRoute] = useState<RouteState>({ status: 'loading' });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  /** ผู้ใช้กด “ส่ง” ขณะยังมีการแก้ไขที่ไม่ได้บันทึก — บันทึกเสร็จแล้วจึงเปิดกล่องยืนยัน */
  const sendAfterSave = useRef(false);

  const dirty = revision !== savedRevision;
  const formatErrors = useMemo(() => {
    if (!def) return {};
    const parsed = parseFormValues(def, values);
    return parsed.ok ? {} : parsed.fieldErrors;
  }, [def, values]);
  const issues = useMemo(() => (def ? findFormIssues(def, values) : []), [def, values]);
  /** ข้อที่ต้องแก้ก่อนส่ง เรียงตามลำดับช่อง: รูปแบบข้อมูลผิด แล้วตามด้วยช่องที่ยังไม่ครบ */
  const problems = useMemo(() => {
    const list = Object.entries(formatErrors).map(([field, message]) => ({ field, message }));
    const seen = new Set(list.map((item) => item.field));
    return [...list, ...issues.filter((issue) => !seen.has(issue.field))];
  }, [formatErrors, issues]);
  const errors = useMemo(() => {
    const map: Record<string, string> = {};
    if (showProblems) for (const issue of issues) map[issue.field] ??= issue.message;
    // รูปแบบข้อมูลผิดแสดงทันที (บันทึกไม่ได้จนกว่าจะแก้)
    return { ...map, ...formatErrors };
  }, [showProblems, issues, formatErrors]);
  const hasFormatErrors = Object.keys(formatErrors).length > 0;
  const hasApproval = (def?.approval.length ?? 0) > 0;
  const title = def ? def.subject(values).trim() || def.title : '';
  const savedId = saved?.id ?? null;

  const setField = (key: string, update: FormValue | ((current: FormValue | undefined) => FormValue)) => {
    setValues((current) => ({ ...current, [key]: typeof update === 'function' ? update(current[key]) : update }));
    setRevision((value) => value + 1);
    if (saveState === 'error') setSaveState('idle');
  };

  const focusProblem = (field: string) => {
    const element = document.getElementById(fieldDomId(baseId, field));
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    element?.focus({ preventScroll: true });
  };

  const openConfirm = () => {
    setSubmitError(null);
    setRoute({ status: 'loading' });
    setConfirmOpen(true);
  };

  const runSave = async () => {
    const startedAt = revision;
    const isCreate = saved === null;
    setFlushRequested(false);
    setSaveState('saving');
    setSaveError(null);
    const result = await saveDocumentAction(
      saved ? { id: saved.id, expectedVersion: saved.version } : null,
      formId,
      values,
      createKey,
    );
    if (!result.ok) {
      setCreating(false);
      sendAfterSave.current = false;
      setSaveError(result.error.message);
      setSaveState(result.error.code === 'CONFLICT' ? 'conflict' : 'error');
      return;
    }
    if (isCreate) {
      // ได้เลขอ้างอิงแล้ว: ย้ายไปหน้าของฉบับร่างนี้ (โหลดหน้าใหม่แล้วกลับมาทำต่อได้) — ฟอร์มถูกล็อกไว้ระหว่างนี้
      const send = sendAfterSave.current ? '?send=1' : '';
      router.replace(`/documents/memos/${result.data.id}/edit${send}`);
      return;
    }
    setSaved((current) => ({
      id: result.data.id,
      version: result.data.version,
      referenceNo: result.data.referenceNo ?? current?.referenceNo ?? null,
    }));
    setSavedRevision(startedAt);
    setSaveState('idle');
    if (sendAfterSave.current) {
      // ถ้ามีการพิมพ์เพิ่มระหว่างบันทึก ปุ่มยืนยันในกล่องจะรอจนบันทึกรอบถัดไปเสร็จ
      sendAfterSave.current = false;
      openConfirm();
    }
  };

  // บันทึกอัตโนมัติหลังหยุดพิมพ์ (เมื่อมีฉบับร่างแล้ว) หรือทันทีเมื่อผู้ใช้สั่งบันทึก
  useEffect(() => {
    if (!dirty && saved) return;
    if (hasFormatErrors || saveState === 'saving' || saveState === 'conflict') return;
    if (saveState === 'error' && !flushRequested) return;
    if (!saved && !flushRequested) return;
    const timer = setTimeout(() => void runSave(), flushRequested ? 0 : AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // runSave อ่านค่าล่าสุดของ render นี้ — ผูกกับตัวนับการแก้ไขและสถานะการบันทึกก็เพียงพอ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, savedRevision, saveState, flushRequested, saved, hasFormatErrors]);

  // เตือนก่อนปิดหน้าเมื่อยังมีการแก้ไขที่ไม่ได้บันทึก
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // เส้นทางการพิจารณาของเอกสารฉบับนี้ โหลดเมื่อเปิดกล่องยืนยันการส่ง
  useEffect(() => {
    if (!confirmOpen || !savedId || !hasApproval) return;
    let cancelled = false;
    void previewDocumentRouteAction(formId, savedId).then((result) => {
      if (cancelled) return;
      setRoute(result.ok ? { status: 'ready', data: result.data } : { status: 'error', message: result.error.message });
    });
    return () => {
      cancelled = true;
    };
  }, [confirmOpen, savedId, formId, hasApproval]);

  // มาจากการกด “ส่ง” ตั้งแต่ยังไม่มีฉบับร่าง: เอา ?send=1 ออกจาก URL เพื่อไม่ให้กล่องยืนยันเปิดซ้ำเมื่อโหลดหน้าใหม่
  useEffect(() => {
    if (initial.sendNow) window.history.replaceState(null, '', window.location.pathname);
  }, [initial.sendNow]);

  if (!def) return <Notice tone="danger" title="ไม่พบนิยามของแบบฟอร์มนี้" />;

  const saveNow = () => {
    if (hasFormatErrors) {
      toast.error('มีช่องที่กรอกไม่ถูกรูปแบบ กรุณาแก้ไขก่อนบันทึก');
      const first = Object.keys(formatErrors)[0];
      if (first) focusProblem(first);
      return;
    }
    if (!dirty && saved) {
      toast.message('บันทึกแล้ว ไม่มีการแก้ไขใหม่');
      return;
    }
    if (!saved) setCreating(true);
    setFlushRequested(true);
  };

  const send = () => {
    setShowProblems(true);
    const first = problems[0];
    if (first) {
      toast.error(`ยังมี ${problems.length} จุดที่ต้องแก้ไขก่อนส่ง`);
      focusProblem(first.field);
      return;
    }
    if (saveState === 'conflict') return;
    if (saved && !dirty && saveState === 'idle') {
      openConfirm();
      return;
    }
    sendAfterSave.current = true;
    if (!saved) setCreating(true);
    setFlushRequested(true);
  };

  const submit = async () => {
    if (!saved) return;
    setSubmitting(true);
    setSubmitError(null);
    const result = await submitDocumentAction(saved.id, saved.version, submitKey);
    if (result.ok) {
      toast.success(
        result.data.waitingAt
          ? `ส่งเอกสารแล้ว รอ${result.data.waitingAt}`
          : hasApproval
            ? 'ส่งเอกสารแล้ว'
            : 'ส่งเอกสารถึงสำนักงานวิชาการแล้ว',
      );
      router.replace(`/documents/memos/${saved.id}`);
      return;
    }
    setSubmitting(false);
    setConfirmOpen(false);
    setSubmitError(result.error.message);
    if (result.error.code === 'CONFLICT') setSaveState('conflict');
    // Server พบข้อที่ยังไม่ครบ (เช่น ฉบับร่างถูกแก้จากที่อื่น) — แสดงให้เห็นในฟอร์ม
    if (result.error.fieldErrors) setShowProblems(true);
  };

  const locked = creating || submitting;
  const sendLabel = hasApproval ? 'ส่งเสนอพิจารณา' : 'ส่งเอกสาร';
  const routeNotReady = hasApproval && (route.status !== 'ready' || isRouteBlocked(route));
  const previewHref = saved && !dirty && saveState === 'idle' ? `/api/documents/${saved.id}/pdf?inline=1` : null;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-2 text-label text-muted-foreground">
            <Badge tone="accent">{def.code}</Badge>
            {saved?.referenceNo ? <ReferenceChip value={saved.referenceNo} /> : <span>ฉบับร่างใหม่ (ยังไม่มีเลขอ้างอิง)</span>}
            {termLabel ? <span>· {termLabel}</span> : null}
          </div>
          <SaveIndicator state={saveState} dirty={dirty} hasDraft={saved !== null} blocked={hasFormatErrors} />
        </CardContent>
      </Card>

      {initial.returned ? (
        <Notice tone="warning" title="เอกสารนี้ถูกส่งกลับให้แก้ไข">
          {initial.returnedComment ?? 'ไม่มีความเห็นเพิ่มเติม'}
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

      {showProblems && problems.length > 0 ? (
        <Notice tone="danger" title={`ยังมี ${problems.length} จุดที่ต้องแก้ไขก่อนส่ง`}>
          <ul className="mt-1 flex flex-col gap-0.5">
            {problems.slice(0, MAX_LISTED_PROBLEMS).map((problem) => (
              <li key={problem.field}>
                <button
                  type="button"
                  onClick={() => focusProblem(problem.field)}
                  className="text-left underline decoration-dotted underline-offset-4 hover:decoration-solid"
                >
                  {problem.message}
                </button>
              </li>
            ))}
            {problems.length > MAX_LISTED_PROBLEMS ? (
              <li>และอีก {problems.length - MAX_LISTED_PROBLEMS} จุด</li>
            ) : null}
          </ul>
        </Notice>
      ) : null}

      {/* ล็อกทั้งฟอร์มระหว่างสร้างฉบับร่าง/ส่ง: สิ่งที่พิมพ์ในช่วงนั้นจะไม่ได้ถูกบันทึก */}
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-6">
        <legend className="sr-only">
          {def.code} {def.title}
        </legend>
        {def.sections.map((section) => {
          const fields = section.fields.filter((field) => isFieldVisible(field, values));
          if (fields.length === 0) return null;
          return (
            <Card key={section.title}>
              <CardHeader className="flex-col gap-1">
                <CardTitle>{section.title}</CardTitle>
                {section.description ? <CardDescription>{section.description}</CardDescription> : null}
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-6">
                {fields.map((field) => (
                  <FormFieldControl
                    key={field.key}
                    baseId={baseId}
                    field={field}
                    value={values[field.key]}
                    errors={errors}
                    onChange={(update) => setField(field.key, update)}
                  />
                ))}
              </CardContent>
            </Card>
          );
        })}
      </fieldset>

      {def.paperNote ? (
        <Notice tone="info" title="ส่วนที่ต้องทำบนเอกสารที่พิมพ์">
          {def.paperNote}
        </Notice>
      ) : null}

      {submitError ? (
        <Notice tone="danger" title="ส่งเอกสารไม่สำเร็จ">
          {submitError}
        </Notice>
      ) : null}

      <Card>
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-col gap-1">
            {previewHref ? (
              <Button asChild variant="ghost" className="self-start">
                <a href={previewHref} target="_blank" rel="noopener noreferrer">
                  <FileSearch className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  ดูตัวอย่างเอกสาร (PDF)
                  <span className="sr-only"> ในแท็บใหม่</span>
                </a>
              </Button>
            ) : (
              <p className="text-caption text-muted-foreground">
                บันทึกฉบับร่างก่อน จึงดูตัวอย่างเอกสารตามแบบ {def.code} ได้
              </p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              variant="secondary"
              onClick={saveNow}
              loading={saveState === 'saving' || creating}
              disabled={saveState === 'conflict' || submitting}
            >
              <Save className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
              บันทึกฉบับร่าง
            </Button>
            <Button onClick={send} disabled={saveState === 'conflict' || locked}>
              <Send className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
              {sendLabel}
            </Button>
          </div>
        </div>
      </Card>

      <ConfirmationDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={hasApproval ? 'ส่งเอกสารเข้าสู่การพิจารณา' : 'ส่งเอกสารถึงสำนักงานวิชาการ'}
        description={
          hasApproval
            ? `“${title}” — หลังส่งแล้วจะแก้ไขไม่ได้จนกว่าผู้พิจารณาจะส่งกลับ`
            : `“${title}” — แบบนี้ไม่มีขั้นตอนพิจารณาในระบบ หากต้องแก้ไขหลังส่งให้ใช้ “ขอแก้ไข” จากหน้ารายละเอียด`
        }
        confirmLabel={sendLabel}
        loading={submitting}
        confirmDisabled={problems.length > 0 || dirty || routeNotReady}
        onConfirm={() => void submit()}
      >
        {problems.length > 0 ? (
          <Notice tone="danger">ยังมี {problems.length} จุดที่ต้องแก้ไขก่อนส่ง ปิดกล่องนี้เพื่อดูรายการ</Notice>
        ) : hasApproval ? (
          <div className="flex flex-col gap-3">
            <p className="text-label font-medium">เอกสารจะผ่านการพิจารณาตามลำดับนี้</p>
            <ApprovalRoute state={route} />
          </div>
        ) : null}
      </ConfirmationDialog>
    </div>
  );
}

function SaveIndicator({
  state,
  dirty,
  hasDraft,
  blocked,
}: {
  state: SaveState;
  dirty: boolean;
  hasDraft: boolean;
  blocked: boolean;
}) {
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
      blocked ? (
        'แก้ไขช่องที่ผิดรูปแบบก่อน จึงจะบันทึกได้'
      ) : (
        'มีการแก้ไขที่รอบันทึก'
      )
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
