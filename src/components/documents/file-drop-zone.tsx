'use client';

import { CloudUpload, Paperclip } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';

/**
 * พื้นที่รับไฟล์ของทั้งระบบ (FileUploader — ข้อ 34): ลากมาวาง หรือเลือกจากเครื่อง ได้ครั้งละหลายไฟล์
 *
 * component นี้รับไฟล์อย่างเดียว การตรวจชนิด/ขนาด การส่ง และการยืนยันผลเป็นหน้าที่ของผู้เรียก
 * (ลำดับการอัปโหลดของระบบอยู่ที่ src/features/files/upload.ts) และความคืบหน้าแสดงด้วย `UploadProgress`
 */
export function FileDropZone({
  inputId,
  accept,
  multiple = true,
  disabled = false,
  hint,
  buttonLabel = 'เลือกไฟล์',
  compact = false,
  onFiles,
}: {
  inputId: string;
  /** นามสกุลที่รับ เช่น ['pdf', 'docx'] — ใช้กรองในกล่องเลือกไฟล์ของเบราว์เซอร์ (Server ตรวจจริงอีกชั้น) */
  accept: readonly string[];
  multiple?: boolean;
  disabled?: boolean;
  /** ข้อความใต้คำเชิญ: ชนิดไฟล์ที่รับ ขนาดสูงสุด จำนวนที่เหลือ */
  hint?: ReactNode;
  buttonLabel?: string;
  compact?: boolean;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const take = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (files.length > 0) onFiles(multiple ? files : files.slice(0, 1));
    // ล้างค่าเพื่อให้เลือกไฟล์เดิมซ้ำได้ (เช่น หลังแก้ไขไฟล์แล้วอัปโหลดใหม่)
    if (input.current) input.current.value = '';
  };

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled) take(event.dataTransfer.files);
      }}
      className={cn(
        'flex flex-col items-center gap-3 rounded-card border-2 border-dashed text-center transition-colors duration-150',
        compact ? 'px-5 py-6' : 'px-6 py-8',
        dragging ? 'border-accent bg-accent-soft/60' : 'border-border-strong bg-surface-subtle/50',
        disabled && 'opacity-70',
      )}
    >
      <CloudUpload className={cn('text-secondary', compact ? 'size-8' : 'size-10')} strokeWidth={1.5} aria-hidden />
      <div>
        <p className="text-body font-medium">ลากไฟล์มาวางที่นี่ หรือ</p>
        {hint ? <p className="text-caption text-muted-foreground">{hint}</p> : null}
      </div>
      {/* ช่องเลือกไฟล์ของเบราว์เซอร์ถูกซ่อนไว้ทั้งหมด ผู้ใช้ทุกแบบใช้ปุ่มด้านล่างซึ่งเปิดช่องนี้ให้ */}
      <input
        ref={input}
        id={inputId}
        type="file"
        multiple={multiple}
        accept={accept.map((extension) => `.${extension}`).join(',')}
        className="hidden"
        disabled={disabled}
        onChange={(event) => take(event.target.files)}
      />
      <Button variant="secondary" onClick={() => input.current?.click()} disabled={disabled}>
        <Paperclip className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
        {buttonLabel}
      </Button>
    </div>
  );
}
