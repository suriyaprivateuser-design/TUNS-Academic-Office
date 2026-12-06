'use client';

import { FileSpreadsheet } from 'lucide-react';
import { useRef, useState } from 'react';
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
import { Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { StudentOption } from '@/services/class-leave';
import { resolveStudentCodesAction } from './actions';

const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_CODES = 2000;

/** แยกรหัสจากข้อความที่วาง: คั่นด้วยขึ้นบรรทัดใหม่ จุลภาค อัฒภาค แท็บ หรือช่องว่าง */
export function splitCodes(text: string): string[] {
  return text
    .split(/[\s,;]+/u)
    .map((part) => part.trim())
    .filter((part) => /^[0-9A-Za-z-]{1,32}$/.test(part));
}

/**
 * ดึงคอลัมน์รหัสนักเรียนจากตาราง: ใช้คอลัมน์ที่หัวตารางมีคำว่า “รหัส/เลขประจำตัว/code/id”
 * ถ้าไม่มีหัวตารางที่รู้จัก ใช้คอลัมน์แรก — ค่าทุกช่องอ่านเป็นข้อความ ศูนย์นำหน้าจึงไม่หาย
 */
export function extractCodes(rows: readonly (readonly unknown[])[]): string[] {
  if (rows.length === 0) return [];
  const header = rows[0] ?? [];
  const index = header.findIndex((cell) => /รหัส|เลขประจำตัว|code|student.?id/i.test(String(cell ?? '')));
  const column = index >= 0 ? index : 0;
  return rows
    .slice(index >= 0 ? 1 : 0)
    .map((row) => String(row[column] ?? '').trim())
    .filter((value) => /^[0-9A-Za-z-]{1,32}$/.test(value));
}

async function readCodesFromFile(file: File): Promise<string[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/browser');
    // parseNumber คืนข้อความเดิม: รหัสที่เป็นตัวเลขไม่ถูกแปลงเป็น number (ไม่ปัดเศษ ไม่ตัดรูปแบบ)
    return extractCodes(await readSheet<string>(file, { parseNumber: (text) => text }));
  }
  const text = await file.text();
  if (name.endsWith('.csv')) {
    const { default: Papa } = await import('papaparse');
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true, dynamicTyping: false });
    return extractCodes(parsed.data);
  }
  return splitCodes(text);
}

interface Preview {
  matched: StudentOption[];
  notFound: string[];
  duplicates: string[];
}

export function ImportStudentsDialog({
  open,
  onOpenChange,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (students: StudentOption[]) => void;
}) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const reset = () => {
    setText('');
    setFileName(null);
    setError(null);
    setPreview(null);
    if (fileInput.current) fileInput.current.value = '';
  };

  const close = (next: boolean) => {
    if (checking) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const check = async (codes: string[]) => {
    setError(null);
    setPreview(null);
    if (codes.length === 0) {
      setError('ไม่พบรหัสนักเรียนในข้อมูลที่ให้มา');
      return;
    }
    if (codes.length > MAX_CODES) {
      setError(`นำเข้าได้ครั้งละไม่เกิน ${MAX_CODES.toLocaleString('th-TH')} รหัส`);
      return;
    }
    setChecking(true);
    const result = await resolveStudentCodesAction(codes);
    setChecking(false);
    if (result.ok) setPreview(result.data);
    else setError(result.error.message);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setPreview(null);
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setError('ไฟล์มีขนาดเกิน 2 MB');
      return;
    }
    if (!/\.(xlsx|csv|txt)$/i.test(file.name)) {
      setError('รองรับไฟล์ .xlsx .csv และ .txt เท่านั้น');
      return;
    }
    try {
      await check(await readCodesFromFile(file));
    } catch {
      setError('อ่านไฟล์ไม่สำเร็จ กรุณาตรวจว่าไฟล์ไม่เสียหายและเป็นชนิดที่รองรับ');
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>นำเข้ารหัสนักเรียน</DialogTitle>
          <DialogDescription>
            วางรหัสประจำตัว หรือเลือกไฟล์ที่มีคอลัมน์รหัสนักเรียน ระบบจะจับคู่กับฐานข้อมูลนักเรียนของปีการศึกษาปัจจุบัน
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="import-codes">วางรหัสนักเรียน</Label>
            <Textarea
              id="import-codes"
              rows={4}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setPreview(null);
              }}
              placeholder="บรรทัดละ 1 รหัส หรือคั่นด้วยจุลภาค"
              className="font-mono"
              aria-describedby="import-codes-hint"
            />
            <p id="import-codes-hint" className="text-caption text-muted-foreground">
              รหัสที่ขึ้นต้นด้วย 0 จะถูกเก็บไว้ครบตามที่พิมพ์
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInput}
              type="file"
              accept=".xlsx,.csv,.txt"
              className="sr-only"
              id="import-file"
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
            <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={checking}>
              <FileSpreadsheet className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
              เลือกไฟล์ .xlsx หรือ .csv
            </Button>
            {fileName ? <span className="min-w-0 truncate text-label text-muted-foreground">{fileName}</span> : null}
          </div>
          <p className="-mt-2 text-caption text-muted-foreground">
            ในไฟล์ Excel ให้จัดรูปแบบคอลัมน์รหัสเป็น “ข้อความ” เพื่อไม่ให้ศูนย์นำหน้าหาย · ไฟล์ถูกอ่านในเครื่องของคุณ
            และส่งเฉพาะรหัสไปตรวจกับระบบ
          </p>

          {error ? <Notice tone="danger">{error}</Notice> : null}

          {preview ? (
            <div className="flex flex-col gap-3" aria-live="polite">
              <Notice tone={preview.matched.length > 0 ? 'success' : 'warning'} title={`พบในระบบ ${preview.matched.length} คน`}>
                {preview.matched.length > 0
                  ? preview.matched
                      .slice(0, 6)
                      .map((student) => `${student.name} (${student.classroomName ?? 'ไม่ระบุห้อง'})`)
                      .join(' · ') + (preview.matched.length > 6 ? ` และอีก ${preview.matched.length - 6} คน` : '')
                  : 'ไม่มีรหัสใดตรงกับนักเรียนในฐานข้อมูล'}
              </Notice>
              {preview.notFound.length > 0 ? (
                <Notice tone="warning" title={`ไม่พบในระบบ ${preview.notFound.length} รหัส`}>
                  <span className="font-mono break-all">{preview.notFound.slice(0, 40).join(', ')}</span>
                  {preview.notFound.length > 40 ? ` และอีก ${preview.notFound.length - 40} รหัส` : ''}
                </Notice>
              ) : null}
              {preview.duplicates.length > 0 ? (
                <Notice tone="info" title={`รหัสซ้ำในข้อมูลที่นำเข้า ${preview.duplicates.length} รายการ`}>
                  ระบบนับรหัสที่ซ้ำกันเพียงครั้งเดียว
                </Notice>
              ) : null}
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => close(false)} disabled={checking}>
            ยกเลิก
          </Button>
          {preview && preview.matched.length > 0 ? (
            <Button
              onClick={() => {
                onImport(preview.matched);
                reset();
                onOpenChange(false);
              }}
            >
              เพิ่ม {preview.matched.length} คน
            </Button>
          ) : (
            <Button loading={checking} disabled={!text.trim()} onClick={() => void check(splitCodes(text))}>
              ตรวจรหัส
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
