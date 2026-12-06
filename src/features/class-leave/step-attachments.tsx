'use client';

import { CloudUpload, Download, Eye, FileText, ImageIcon, Paperclip, Trash2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmationDialog } from '@/components/shared/confirmation-dialog';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { DEFAULT_MAX_FILE_SIZE_BYTES } from '@/config/reference';
import { UploadError, formatFileSize, sendFile } from '@/features/files/upload';
import { cn } from '@/lib/utils/cn';
import { formatThaiDateTime } from '@/lib/utils/thai-date';
import { ATTACHMENT_EXTENSIONS, MAX_ATTACHMENTS_PER_REQUEST } from '@/schemas/forms/class-leave';
import type { AttachmentView } from '@/services/class-leave-files';
import {
  beginAttachmentAction,
  cancelAttachmentAction,
  completeAttachmentAction,
  removeAttachmentAction,
} from './actions';

interface UploadItem {
  key: string;
  name: string;
  size: number;
  progress: number;
  /** sending = กำลังส่งไฟล์, verifying = ส่งครบแล้ว รอระบบตรวจว่าจัดเก็บถูกต้อง */
  status: 'sending' | 'verifying' | 'error';
  message?: string;
}

const ACCEPT = ATTACHMENT_EXTENSIONS.map((extension) => `.${extension}`).join(',');

function extensionOf(name: string): string {
  return name.includes('.') ? (name.split('.').pop() ?? '').toLowerCase() : '';
}

export function AttachmentList({
  attachments,
  onRemove,
}: {
  attachments: readonly AttachmentView[];
  /** ไม่ส่ง = แสดงอย่างเดียว (หน้ารายละเอียดของคำร้องที่ส่งแล้ว) */
  onRemove?: (attachment: AttachmentView) => void;
}) {
  return (
    <ul className="divide-y divide-border/60 rounded-input border border-border" aria-label="เอกสารประกอบ">
      {attachments.map((attachment) => {
        const Icon = attachment.mimeType.startsWith('image/') ? ImageIcon : FileText;
        return (
          <li key={attachment.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-[0.75rem] bg-accent-soft text-accent">
              <Icon className="size-5" strokeWidth={1.75} aria-hidden />
            </span>
            <div className="min-w-0 flex-1 basis-48">
              <p className="truncate text-label font-medium">{attachment.filename}</p>
              <p className="truncate text-caption text-muted-foreground">
                {formatFileSize(attachment.size)} · {attachment.uploadedByName} · {formatThaiDateTime(attachment.uploadedAt)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {attachment.previewable ? (
                <Button asChild variant="ghost" size="sm">
                  <a href={`/api/files/${attachment.id}?inline=1`} target="_blank" rel="noopener noreferrer">
                    <Eye className="size-4" strokeWidth={1.75} aria-hidden />
                    เปิดดู
                    <span className="sr-only"> {attachment.filename} (แท็บใหม่)</span>
                  </a>
                </Button>
              ) : null}
              <Button asChild variant="ghost" size="sm">
                <a href={`/api/files/${attachment.id}`} download>
                  <Download className="size-4" strokeWidth={1.75} aria-hidden />
                  ดาวน์โหลด
                  <span className="sr-only"> {attachment.filename}</span>
                </a>
              </Button>
              {onRemove ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`นำ ${attachment.filename} ออก`}
                  onClick={() => onRemove(attachment)}
                >
                  <Trash2 className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                </Button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function StepAttachments({
  requestId,
  attachments,
  onChange,
}: {
  /** null = ฉบับร่างยังไม่ถูกบันทึก จึงยังไม่มีที่จัดเก็บไฟล์ */
  requestId: string | null;
  attachments: readonly AttachmentView[];
  onChange: (next: AttachmentView[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const controllers = useRef(new Map<string, AbortController>());
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<AttachmentView | null>(null);
  const [removing, setRemoving] = useState(false);

  const patch = (key: string, change: Partial<UploadItem>) =>
    setUploads((items) => items.map((item) => (item.key === key ? { ...item, ...change } : item)));
  const dismiss = (key: string) => setUploads((items) => items.filter((item) => item.key !== key));

  const busy = uploads.some((item) => item.status !== 'error');
  const remaining = MAX_ATTACHMENTS_PER_REQUEST - attachments.length;

  const uploadOne = async (file: File, current: AttachmentView[]): Promise<AttachmentView | null> => {
    if (!requestId) return null;
    const key = crypto.randomUUID();
    const fail = (message: string) => {
      setUploads((items) =>
        items.some((item) => item.key === key)
          ? items.map((item) => (item.key === key ? { ...item, status: 'error', message } : item))
          : [...items, { key, name: file.name, size: file.size, progress: 0, status: 'error', message }],
      );
      return null;
    };

    // ตรวจเบื้องต้นในเครื่องเพื่อบอกผู้ใช้ทันที — Server ตรวจซ้ำทุกข้อและตรวจเนื้อไฟล์จริงอีกชั้น
    if (!(ATTACHMENT_EXTENSIONS as readonly string[]).includes(extensionOf(file.name))) {
      return fail(`ไม่รองรับไฟล์ชนิดนี้ (รองรับ ${ATTACHMENT_EXTENSIONS.join(', ')})`);
    }
    if (file.size === 0) return fail('ไฟล์ว่างเปล่า');
    if (file.size > DEFAULT_MAX_FILE_SIZE_BYTES) {
      return fail(`ไฟล์ใหญ่เกิน ${formatFileSize(DEFAULT_MAX_FILE_SIZE_BYTES)}`);
    }
    if (current.length >= MAX_ATTACHMENTS_PER_REQUEST) {
      return fail(`แนบได้ไม่เกิน ${MAX_ATTACHMENTS_PER_REQUEST} ไฟล์ต่อคำร้อง`);
    }

    setUploads((items) => [...items, { key, name: file.name, size: file.size, progress: 0, status: 'sending' }]);
    const begun = await beginAttachmentAction(requestId, { filename: file.name, size: file.size });
    if (!begun.ok) return fail(begun.error.message);

    const controller = new AbortController();
    controllers.current.set(key, controller);
    try {
      await sendFile(begun.data, file, (fraction) => patch(key, { progress: fraction }), controller.signal);
    } catch (error) {
      await cancelAttachmentAction(begun.data.fileId);
      if (error instanceof UploadError && error.aborted) {
        dismiss(key);
        return null;
      }
      return fail(error instanceof Error ? error.message : 'ส่งไฟล์ไม่สำเร็จ');
    } finally {
      controllers.current.delete(key);
    }

    patch(key, { status: 'verifying', progress: 1 });
    const completed = await completeAttachmentAction(begun.data.fileId);
    if (!completed.ok) return fail(completed.error.message);
    dismiss(key);
    return completed.data;
  };

  const handleFiles = async (files: readonly File[]) => {
    if (!requestId || files.length === 0) return;
    let current = [...attachments];
    let stored = 0;
    for (const file of files) {
      const attachment = await uploadOne(file, current);
      if (attachment) {
        current = [...current, attachment];
        onChange(current);
        stored += 1;
      }
    }
    // แจ้ง “สำเร็จ” เฉพาะไฟล์ที่ระบบยืนยันแล้วว่าจัดเก็บและบันทึก metadata ครบ
    if (stored > 0) toast.success(stored === 1 ? 'จัดเก็บไฟล์แล้ว' : `จัดเก็บไฟล์แล้ว ${stored} ไฟล์`);
    if (input.current) input.current.value = '';
  };

  const confirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    const result = await removeAttachmentAction(removeTarget.id);
    setRemoving(false);
    if (result.ok) {
      onChange(attachments.filter((item) => item.id !== removeTarget.id));
      toast.success('นำไฟล์ออกจากคำร้องแล้ว');
      setRemoveTarget(null);
    } else {
      toast.error(result.error.message);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <p className="text-label text-muted-foreground">
        เช่น หนังสือเชิญ กำหนดการ หรือหนังสือขออนุญาตผู้ปกครอง (ไม่บังคับ) · ระบบจัดเก็บเข้าโฟลเดอร์ของคำร้องนี้ให้อัตโนมัติ
      </p>

      {!requestId ? (
        <Notice tone="info" title="กำลังบันทึกฉบับร่าง">
          แนบไฟล์ได้เมื่อระบบบันทึกฉบับร่างและออกเลขอ้างอิงแล้ว
        </Notice>
      ) : (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void handleFiles(Array.from(event.dataTransfer.files));
          }}
          className={cn(
            'flex flex-col items-center gap-3 rounded-card border-2 border-dashed px-6 py-8 text-center transition-colors duration-150',
            dragging ? 'border-accent bg-accent-soft/60' : 'border-border-strong bg-surface-subtle/50',
          )}
        >
          <CloudUpload className="size-10 text-secondary" strokeWidth={1.5} aria-hidden />
          <div>
            <p className="text-body font-medium">ลากไฟล์มาวางที่นี่ หรือ</p>
            <p className="text-caption text-muted-foreground">
              {ATTACHMENT_EXTENSIONS.filter((extension) => extension !== 'jpeg')
                .map((extension) => extension.toUpperCase())
                .join(' · ')}{' '}
              · ไม่เกิน {formatFileSize(DEFAULT_MAX_FILE_SIZE_BYTES)} ต่อไฟล์ · เหลืออีก {Math.max(0, remaining)} ไฟล์
            </p>
          </div>
          <input
            ref={input}
            id="cl-attachments"
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={(event) => void handleFiles(Array.from(event.target.files ?? []))}
          />
          <Button variant="secondary" onClick={() => input.current?.click()} disabled={busy || remaining <= 0}>
            <Paperclip className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
            เลือกไฟล์
          </Button>
        </div>
      )}

      {uploads.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label="ไฟล์ที่กำลังอัปโหลด">
          {uploads.map((item) => (
            <li
              key={item.key}
              className={cn(
                'flex flex-col gap-2 rounded-input border px-4 py-3',
                item.status === 'error' ? 'border-danger/40 bg-danger-soft/60' : 'border-border',
              )}
            >
              <div className="flex items-center gap-3">
                <p className="min-w-0 flex-1 truncate text-label font-medium">{item.name}</p>
                <span className="shrink-0 text-caption text-muted-foreground tabular-nums">
                  {item.status === 'sending'
                    ? `${Math.round(item.progress * 100)}%`
                    : item.status === 'verifying'
                      ? 'กำลังตรวจสอบการจัดเก็บ…'
                      : formatFileSize(item.size)}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={item.status === 'error' ? `ปิดข้อความของ ${item.name}` : `ยกเลิกการอัปโหลด ${item.name}`}
                  disabled={item.status === 'verifying'}
                  onClick={() => {
                    const controller = controllers.current.get(item.key);
                    if (controller) controller.abort();
                    else dismiss(item.key);
                  }}
                >
                  <X className="size-4" strokeWidth={1.75} aria-hidden />
                </Button>
              </div>
              {item.status === 'error' ? (
                <p role="alert" className="text-caption font-medium text-danger">
                  ไม่ได้จัดเก็บไฟล์นี้: {item.message}
                </p>
              ) : (
                <Progress value={item.progress * 100} label={`ความคืบหน้าการอัปโหลด ${item.name}`} />
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {attachments.length > 0 ? (
        <AttachmentList attachments={attachments} onRemove={setRemoveTarget} />
      ) : requestId ? (
        <p className="text-label text-muted-foreground">ยังไม่มีเอกสารประกอบ</p>
      ) : null}

      <ConfirmationDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title="นำไฟล์ออกจากคำร้อง"
        description={`“${removeTarget?.filename ?? ''}” จะไม่อยู่ในคำร้องนี้อีก`}
        confirmLabel="นำไฟล์ออก"
        tone="danger"
        loading={removing}
        onConfirm={() => void confirmRemove()}
      />
    </div>
  );
}
