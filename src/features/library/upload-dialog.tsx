'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileDropZone } from '@/components/documents/file-drop-zone';
import { UploadProgress, UploadProgressList, type UploadProgressItem } from '@/components/documents/upload-progress';
import { FormField } from '@/components/shared/form-field';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DEFAULT_MAX_FILE_SIZE_BYTES } from '@/config/reference';
import { UploadError, formatFileSize, sendFile } from '@/features/files/upload';
import {
  LIBRARY_ACCESS_LEVELS,
  LIBRARY_DESCRIPTION_MAX,
  LIBRARY_EXTENSIONS,
  LIBRARY_TITLE_MAX,
  type LibraryAccessLevel,
} from '@/schemas/forms/library';
import type { ExplorerFile } from '@/services/library';
import { beginLibraryUploadAction, cancelLibraryUploadAction, completeLibraryUploadAction } from './actions';

/** จำนวนไฟล์สูงสุดต่อการอัปโหลดหนึ่งครั้ง — กันการเลือกทั้งโฟลเดอร์โดยไม่ตั้งใจ */
const MAX_FILES_PER_BATCH = 10;
const TYPE_HINT = LIBRARY_EXTENSIONS.filter((extension) => extension !== 'jpeg')
  .map((extension) => extension.toUpperCase())
  .join(' · ');

interface Item extends UploadProgressItem {
  key: string;
  /** null = ไฟล์ที่ไม่ผ่านการตรวจเบื้องต้น จึงไม่มีอะไรให้ส่ง */
  file: File | null;
  /** ชื่อเอกสารที่จะแสดงในคลัง */
  title: string;
  /** true = ระบบพบเอกสารอื่นในคลังที่เนื้อไฟล์เหมือนกันทุกไบต์ */
  duplicate?: boolean;
}

/** ผลของการอัปโหลดหนึ่งไฟล์ — stored/duplicate คือไฟล์ที่ Server ยืนยันว่าจัดเก็บแล้ว */
type Outcome = 'stored' | 'duplicate' | 'failed' | 'cancelled';

function extensionOf(name: string): string {
  return name.includes('.') ? (name.split('.').pop() ?? '').toLowerCase() : '';
}

function titleFrom(filename: string): string {
  const base = filename.includes('.') ? filename.slice(0, filename.lastIndexOf('.')) : filename;
  return base.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LIBRARY_TITLE_MAX);
}

/** ตรวจเบื้องต้นในเครื่องเพื่อบอกผู้ใช้ทันที — Server ตรวจซ้ำทุกข้อและตรวจเนื้อไฟล์จริงอีกชั้น */
function rejectReason(file: File): string | null {
  if (!(LIBRARY_EXTENSIONS as readonly string[]).includes(extensionOf(file.name))) {
    return `ไม่รองรับไฟล์ชนิดนี้ (รองรับ ${TYPE_HINT.replaceAll(' · ', ', ')})`;
  }
  if (file.size === 0) return 'ไฟล์ว่างเปล่า';
  if (file.size > DEFAULT_MAX_FILE_SIZE_BYTES) return `ไฟล์ใหญ่เกิน ${formatFileSize(DEFAULT_MAX_FILE_SIZE_BYTES)}`;
  return null;
}

/**
 * อัปโหลดเอกสารเข้าคลัง — เอกสารใหม่ (หลายไฟล์) หรือเวอร์ชันใหม่ของเอกสารเดิม (`target`)
 *
 * ผู้ใช้ไม่ต้องเลือกโฟลเดอร์หรือตั้งชื่อไฟล์: ระบบจัดเข้าโฟลเดอร์ของหมวดหมู่และตั้งชื่อไฟล์ตามมาตรฐานให้ (ข้อ 22–23)
 * แต่ละไฟล์แสดง “จัดเก็บแล้ว” ต่อเมื่อ Server ยืนยันว่าไฟล์อยู่ในพื้นที่จัดเก็บจริงและบันทึก metadata ครบ
 */
export function UploadDialog({
  open,
  target,
  categories,
  departments,
  departmentRequired,
  defaultCategoryId,
  onClose,
  onStored,
}: {
  open: boolean;
  /** เอกสารที่จะเพิ่มเวอร์ชันใหม่ — null = นำเข้าเอกสารใหม่ */
  target: ExplorerFile | null;
  categories: readonly { id: string; name: string }[];
  /** กลุ่มสาระที่ผู้ใช้ระบุเป็นเจ้าของเอกสารได้ */
  departments: readonly { id: string; name: string }[];
  /** true = ผู้ใช้นำเข้าได้เฉพาะในนามกลุ่มสาระของตน ทุกเอกสารจึงต้องระบุกลุ่มสาระ */
  departmentRequired: boolean;
  defaultCategoryId: string | null;
  onClose: () => void;
  /** มีไฟล์ที่ Server ยืนยันว่าจัดเก็บแล้วอย่างน้อยหนึ่งไฟล์ — `categoryId` คือหมวดของเอกสารใหม่ (null = เวอร์ชันใหม่ของเอกสารเดิม) */
  onStored: (result: { count: number; categoryId: string | null }) => void;
}) {
  const versionMode = target !== null;
  const controllers = useRef(new Map<string, AbortController>());
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [categoryId, setCategoryId] = useState(target?.categoryId ?? defaultCategoryId ?? '');
  const [accessLevel, setAccessLevel] = useState<LibraryAccessLevel>('staff');
  // ผู้ที่มีกลุ่มสาระเดียวให้เลือก (หัวหน้ากลุ่มสาระ) ไม่ต้องเลือกเอง
  const [departmentId, setDepartmentId] = useState(
    departmentRequired && departments.length === 1 ? (departments[0]?.id ?? '') : '',
  );
  const [versionTitle, setVersionTitle] = useState(target?.title ?? '');
  const [description, setDescription] = useState(target?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const patch = (key: string, change: Partial<Item>) =>
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...change } : item)));
  const remove = (key: string) => setItems((list) => list.filter((item) => item.key !== key));

  const ready = items.filter((item) => item.status === 'ready');
  const stored = items.filter((item) => item.status === 'done');
  const accessOptions = LIBRARY_ACCESS_LEVELS.filter((level) => level.id !== 'department' || departments.length > 0);
  const accessHint = LIBRARY_ACCESS_LEVELS.find((level) => level.id === accessLevel)?.description;
  const needDepartment = departmentRequired || accessLevel === 'department';

  const addFiles = (files: File[]) => {
    const room = versionMode ? 1 : MAX_FILES_PER_BATCH - items.filter((item) => item.status !== 'error').length;
    if (files.length > room) {
      toast.error(
        versionMode ? 'เวอร์ชันใหม่มีได้ครั้งละ 1 ไฟล์' : `อัปโหลดได้ครั้งละไม่เกิน ${MAX_FILES_PER_BATCH} ไฟล์`,
      );
    }
    const added = files.slice(0, Math.max(0, room)).map((file): Item => {
      const reason = rejectReason(file);
      return {
        key: crypto.randomUUID(),
        file: reason ? null : file,
        name: file.name,
        size: file.size,
        title: titleFrom(file.name),
        progress: 0,
        status: reason ? 'error' : 'ready',
        message: reason ?? undefined,
      };
    });
    setItems((list) => (versionMode ? added : [...list, ...added]));
  };

  /** ตรวจข้อมูลของฟอร์มก่อนเริ่มส่ง คืน true เมื่อครบ */
  const validate = (queue: readonly Item[]): boolean => {
    const next: Record<string, string> = {};
    if (!versionMode && !categoryId) next.categoryId = 'กรุณาเลือกหมวดหมู่';
    if (!versionMode && needDepartment && !departmentId) next.departmentId = 'กรุณาเลือกกลุ่มสาระ';
    if (versionMode && versionTitle.trim().length < 2) next.title = 'กรุณาระบุชื่อเอกสาร';
    for (const item of queue) {
      if (!versionMode && item.title.trim().length < 2) next[`title:${item.key}`] = 'กรุณาระบุชื่อเอกสาร';
    }
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) document.getElementById(`library-upload-${first.replace(':', '-')}`)?.focus();
    return !first;
  };

  const uploadOne = async (item: Item): Promise<Outcome> => {
    const file = item.file;
    if (!file) return 'failed';
    const fail = (message: string): Outcome => {
      patch(item.key, { status: 'error', message });
      return 'failed';
    };
    patch(item.key, { status: 'sending', progress: 0, message: undefined });
    const begun = await beginLibraryUploadAction({
      filename: file.name,
      size: file.size,
      title: versionMode ? versionTitle : item.title,
      description,
      categoryId,
      accessLevel,
      departmentId: departmentId || null,
      libraryId: target?.libraryId ?? null,
    });
    if (!begun.ok) {
      if (begun.error.fieldErrors) setErrors((current) => ({ ...current, ...begun.error.fieldErrors }));
      return fail(begun.error.message);
    }

    const controller = new AbortController();
    controllers.current.set(item.key, controller);
    try {
      await sendFile(begun.data, file, (fraction) => patch(item.key, { progress: fraction }), controller.signal);
    } catch (error) {
      await cancelLibraryUploadAction(begun.data.fileId);
      if (error instanceof UploadError && error.aborted) {
        // ผู้ใช้ยกเลิกเอง: ไฟล์กลับไปรอในรายการ เลือกส่งใหม่หรือนำออกได้
        patch(item.key, { status: 'ready', progress: 0 });
        return 'cancelled';
      }
      return fail(error instanceof Error ? error.message : 'ส่งไฟล์ไม่สำเร็จ');
    } finally {
      controllers.current.delete(item.key);
    }

    patch(item.key, { status: 'verifying', progress: 1 });
    const completed = await completeLibraryUploadAction(begun.data.fileId, { description });
    if (!completed.ok) return fail(completed.error.message);
    patch(item.key, { status: 'done', duplicate: completed.data.duplicate });
    return completed.data.duplicate ? 'duplicate' : 'stored';
  };

  /** ส่งไฟล์ทีละไฟล์ตามลำดับ แล้วสรุปผลจากคำตอบของ Server เท่านั้น */
  const run = async (queue: readonly Item[]) => {
    if (running || queue.length === 0 || !validate(queue)) return;
    setRunning(true);
    const outcomes = new Map<string, Outcome>();
    for (const item of queue) outcomes.set(item.key, await uploadOne(item));
    setRunning(false);

    const storedNow = [...outcomes.values()].filter((outcome) => outcome === 'stored' || outcome === 'duplicate').length;
    if (storedNow === 0) return;
    onStored({ count: storedNow, categoryId: versionMode ? null : categoryId });
    // ปิดเองเมื่อทุกไฟล์ในรายการจัดเก็บเรียบร้อยและไม่มีข้อสังเกตให้อ่าน (ระหว่างส่ง รายการถูกล็อกไว้ จึงใช้สถานะเดิมของไฟล์ที่ไม่ได้ส่งรอบนี้ได้)
    const allClean = items.every((item) => {
      const outcome = outcomes.get(item.key);
      return outcome ? outcome === 'stored' : item.status === 'done' && !item.duplicate;
    });
    if (!allClean) return;
    toast.success(
      versionMode ? 'จัดเก็บเวอร์ชันใหม่แล้ว' : storedNow === 1 ? 'จัดเก็บเอกสารแล้ว' : `จัดเก็บเอกสารแล้ว ${storedNow} ไฟล์`,
    );
    onClose();
  };

  const settled = items.length > 0 && ready.length === 0 && !running;

  return (
    <Dialog open={open} onOpenChange={(next) => (next || running ? undefined : onClose())}>
      <DialogContent size="lg" hideClose={running}>
        <DialogHeader>
          <DialogTitle>{versionMode ? 'อัปโหลดเวอร์ชันใหม่' : 'อัปโหลดเอกสารเข้าคลัง'}</DialogTitle>
          <DialogDescription>
            {versionMode
              ? `เอกสาร “${target.title}” เวอร์ชัน ${target.version} จะยังอยู่ในประวัติและดาวน์โหลดได้`
              : 'ระบบจัดไฟล์เข้าโฟลเดอร์ของหมวดหมู่และตั้งชื่อไฟล์ตามมาตรฐานให้อัตโนมัติ'}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-5">
          {versionMode ? (
            <FormField id="library-upload-title" label="ชื่อเอกสาร" required error={errors.title}>
              <Input
                id="library-upload-title"
                value={versionTitle}
                maxLength={LIBRARY_TITLE_MAX}
                disabled={running}
                aria-invalid={errors.title ? true : undefined}
                onChange={(event) => setVersionTitle(event.target.value)}
              />
            </FormField>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="library-upload-categoryId" label="หมวดหมู่" required error={errors.categoryId}>
                <Select
                  id="library-upload-categoryId"
                  value={categoryId}
                  disabled={running}
                  aria-invalid={errors.categoryId ? true : undefined}
                  onChange={(event) => setCategoryId(event.target.value)}
                >
                  <option value="">เลือกหมวดหมู่</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField id="library-upload-accessLevel" label="ผู้ที่เปิดเอกสารได้" hint={accessHint}>
                <Select
                  id="library-upload-accessLevel"
                  value={accessLevel}
                  disabled={running}
                  onChange={(event) => setAccessLevel(event.target.value as LibraryAccessLevel)}
                >
                  {accessOptions.map((level) => (
                    <option key={level.id} value={level.id}>
                      {level.label}
                    </option>
                  ))}
                </Select>
              </FormField>
              {departments.length > 0 ? (
                <FormField
                  id="library-upload-departmentId"
                  label="กลุ่มสาระเจ้าของเอกสาร"
                  required={needDepartment}
                  error={errors.departmentId}
                  className="sm:col-span-2"
                >
                  <Select
                    id="library-upload-departmentId"
                    value={departmentId}
                    disabled={running}
                    aria-invalid={errors.departmentId ? true : undefined}
                    onChange={(event) => setDepartmentId(event.target.value)}
                  >
                    <option value="">{needDepartment ? 'เลือกกลุ่มสาระ' : 'ไม่ระบุ'}</option>
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
              ) : null}
            </div>
          )}

          <FormField
            id="library-upload-description"
            label="คำอธิบาย"
            hint={`ไม่บังคับ · ไม่เกิน ${LIBRARY_DESCRIPTION_MAX} ตัวอักษร${!versionMode && items.length > 1 ? ' · ใช้กับทุกไฟล์ในครั้งนี้' : ''}`}
            error={errors.description}
          >
            <Textarea
              id="library-upload-description"
              rows={2}
              value={description}
              maxLength={LIBRARY_DESCRIPTION_MAX}
              disabled={running}
              onChange={(event) => setDescription(event.target.value)}
            />
          </FormField>

          <FileDropZone
            inputId="library-upload-files"
            accept={LIBRARY_EXTENSIONS}
            multiple={!versionMode}
            compact
            disabled={running}
            onFiles={addFiles}
            hint={`${TYPE_HINT} · ไม่เกิน ${formatFileSize(DEFAULT_MAX_FILE_SIZE_BYTES)} ต่อไฟล์`}
          />

          {items.length > 0 ? (
            <UploadProgressList label="ไฟล์ที่เลือก">
              {items.map((item) => {
                const titleError = errors[`title:${item.key}`];
                return (
                  <UploadProgress
                    key={item.key}
                    item={item}
                    onCancel={() => controllers.current.get(item.key)?.abort()}
                    onRemove={running ? undefined : () => remove(item.key)}
                    onRetry={
                      item.file && !running ? () => void run([{ ...item, status: 'ready' }]) : undefined
                    }
                    note={
                      item.duplicate
                        ? 'จัดเก็บแล้ว แต่เนื้อไฟล์เหมือนกับเอกสารที่มีอยู่ในคลังทุกประการ — ตรวจว่าไม่ได้นำเข้าซ้ำ หากซ้ำให้จัดเก็บถาวรรายการที่ไม่ใช้'
                        : undefined
                    }
                  >
                    {!versionMode && item.file && item.status !== 'done' ? (
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`library-upload-title-${item.key}`} className="sr-only">
                          ชื่อเอกสารของ {item.name}
                        </label>
                        <Input
                          id={`library-upload-title-${item.key}`}
                          value={item.title}
                          maxLength={LIBRARY_TITLE_MAX}
                          placeholder="ชื่อเอกสารที่จะแสดงในคลัง"
                          disabled={running}
                          aria-invalid={titleError ? true : undefined}
                          aria-describedby={titleError ? `library-upload-title-${item.key}-error` : undefined}
                          onChange={(event) => patch(item.key, { title: event.target.value })}
                        />
                        {titleError ? (
                          <p
                            id={`library-upload-title-${item.key}-error`}
                            role="alert"
                            className="text-caption font-medium text-danger"
                          >
                            {titleError}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </UploadProgress>
                );
              })}
            </UploadProgressList>
          ) : null}

          {settled && stored.length > 0 && stored.length < items.length ? (
            <Notice tone="warning">
              จัดเก็บแล้ว {stored.length} จาก {items.length} ไฟล์ — ไฟล์ที่ไม่ได้จัดเก็บมีเหตุผลกำกับไว้ที่ไฟล์นั้น
              {items.some((item) => item.status === 'error' && item.file) ? ' และกด “ลองใหม่” ได้' : ''}
            </Notice>
          ) : null}
        </DialogBody>

        <DialogFooter>
          {settled && stored.length > 0 ? (
            // ไม่มีไฟล์รอส่งแล้ว และมีไฟล์ที่จัดเก็บสำเร็จ: เหลือการกระทำเดียวคือปิดหน้าต่าง
            <Button onClick={onClose}>เสร็จสิ้น</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={onClose} disabled={running}>
                {stored.length > 0 ? 'ปิด' : 'ยกเลิก'}
              </Button>
              <Button onClick={() => void run(ready)} loading={running} disabled={ready.length === 0}>
                {versionMode
                  ? 'อัปโหลดเวอร์ชันใหม่'
                  : ready.length > 1
                    ? `อัปโหลด ${ready.length} ไฟล์`
                    : 'อัปโหลดเอกสาร'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
