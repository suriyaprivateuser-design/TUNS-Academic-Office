'use client';

import { CircleCheck, RotateCw, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { formatFileSize } from '@/features/files/upload';
import { cn } from '@/lib/utils/cn';

/**
 * สถานะของไฟล์หนึ่งไฟล์ระหว่างอัปโหลด
 *   ready      เลือกแล้ว ยังไม่ได้ส่ง
 *   sending    กำลังส่งเนื้อไฟล์
 *   verifying  ส่งครบแล้ว รอระบบตรวจว่าไฟล์ถูกจัดเก็บจริงและบันทึก metadata ครบ
 *   done       ระบบยืนยันแล้ว — สถานะเดียวที่แสดงว่า “จัดเก็บแล้ว” (ข้อ 22)
 *   error      ไม่ได้จัดเก็บ
 */
export type UploadStatus = 'ready' | 'sending' | 'verifying' | 'done' | 'error';

export interface UploadProgressItem {
  name: string;
  size: number;
  /** 0–1 */
  progress: number;
  status: UploadStatus;
  /** เหตุผลที่ไม่ได้จัดเก็บ (status = error) */
  message?: string;
}

/** รายการไฟล์ที่กำลังอัปโหลด — ลูกเป็น `UploadProgress` */
export function UploadProgressList({ children, label = 'ไฟล์ที่กำลังอัปโหลด' }: { children: ReactNode; label?: string }) {
  return (
    <ul className="flex flex-col gap-2" aria-label={label}>
      {children}
    </ul>
  );
}

/**
 * แถวความคืบหน้าของไฟล์หนึ่งไฟล์ (UploadProgress — ข้อ 34)
 * ปุ่มกากบาท: ระหว่างส่ง = ยกเลิกการอัปโหลด, ก่อนส่งหรือหลังผิดพลาด = นำออกจากรายการ
 */
export function UploadProgress({
  item,
  onCancel,
  onRemove,
  onRetry,
  note,
  children,
}: {
  item: UploadProgressItem;
  /** ยกเลิกระหว่างส่งเนื้อไฟล์ */
  onCancel?: () => void;
  /** นำออกจากรายการ (ยังไม่ได้ส่ง หรือส่งไม่สำเร็จ) */
  onRemove?: () => void;
  /** ลองส่งไฟล์ที่ไม่สำเร็จอีกครั้ง */
  onRetry?: () => void;
  /** ข้อสังเกตหลังจัดเก็บแล้ว เช่น พบไฟล์ซ้ำ */
  note?: ReactNode;
  /** เนื้อหาเพิ่มของแถว เช่น ช่องตั้งชื่อเอกสาร */
  children?: ReactNode;
}) {
  const { name, size, progress, status, message } = item;
  const dismiss = status === 'sending' ? onCancel : status === 'verifying' || status === 'done' ? undefined : onRemove;
  return (
    <li
      className={cn(
        'flex flex-col gap-2 rounded-input border px-4 py-3',
        status === 'error' ? 'border-danger/40 bg-danger-soft/60' : 'border-border',
      )}
    >
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 truncate text-label font-medium">{name}</p>
        <span
          className={cn(
            'flex shrink-0 items-center gap-1 text-caption tabular-nums',
            status === 'done' ? 'font-medium text-success' : 'text-muted-foreground',
          )}
        >
          {status === 'sending' ? (
            `${Math.round(progress * 100)}%`
          ) : status === 'verifying' ? (
            'กำลังตรวจสอบการจัดเก็บ…'
          ) : status === 'done' ? (
            <>
              <CircleCheck className="size-3.5" strokeWidth={2} aria-hidden />
              จัดเก็บแล้ว
            </>
          ) : (
            formatFileSize(size)
          )}
        </span>
        {status === 'error' && onRetry ? (
          <Button variant="ghost" size="sm" onClick={onRetry}>
            <RotateCw className="size-4" strokeWidth={1.75} aria-hidden />
            ลองใหม่
            <span className="sr-only"> {name}</span>
          </Button>
        ) : null}
        {status === 'done' ? null : (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={
              status === 'sending' || status === 'verifying'
                ? `ยกเลิกการอัปโหลด ${name}`
                : status === 'error'
                  ? `ปิดข้อความของ ${name}`
                  : `นำ ${name} ออกจากรายการ`
            }
            disabled={!dismiss}
            onClick={dismiss}
          >
            <X className="size-4" strokeWidth={1.75} aria-hidden />
          </Button>
        )}
      </div>
      {children}
      {status === 'error' ? (
        <p role="alert" className="text-caption font-medium text-danger">
          ไม่ได้จัดเก็บไฟล์นี้: {message}
        </p>
      ) : status === 'sending' || status === 'verifying' ? (
        <Progress value={progress * 100} label={`ความคืบหน้าการอัปโหลด ${name}`} />
      ) : null}
      {status === 'done' && note ? <p className="text-caption text-warning">{note}</p> : null}
    </li>
  );
}
