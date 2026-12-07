'use client';

import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useRef, type ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

type AutoFocusHandlers = Pick<ComponentProps<typeof DialogPrimitive.Content>, 'onOpenAutoFocus' | 'onCloseAutoFocus'>;

/** ตัวหน้าต่างและแผงเลื่อนของระบบ (ทั้งที่เปิดอยู่และที่กำลังปิด) */
const CONTENT = '[data-slot="dialog-content"], [data-slot="sheet-content"]';

/** ตัวควบคุมยังรับโฟกัสคืนได้หรือไม่: ยังอยู่ในหน้า และไม่ได้อยู่ในหน้าต่างที่กำลังปิดตามไปด้วย */
function canTakeFocusBack(element: HTMLElement): boolean {
  return element.isConnected && element.closest<HTMLElement>(CONTENT)?.dataset.state !== 'closed';
}

/** ที่วางโฟกัสเมื่อคืนให้ตัวควบคุมเดิมไม่ได้: หน้าต่างบนสุดที่ยังเปิดอยู่ ถ้าไม่มีจึงใช้เนื้อหาหลักของหน้า */
function fallbackFocusTarget(): HTMLElement | null {
  const open = Array.from(document.querySelectorAll<HTMLElement>(CONTENT)).filter(
    (content) => content.dataset.state === 'open',
  );
  return open.at(-1) ?? document.querySelector<HTMLElement>('main[tabindex]');
}

/**
 * คืนโฟกัสให้ตัวควบคุมที่เปิดหน้าต่าง เมื่อหน้าต่างปิด
 *
 * Radix คืนโฟกัสให้เฉพาะ `DialogTrigger` แต่หน้าต่างเกือบทั้งหมดของระบบเปิดด้วย state (ไม่มี Trigger) โฟกัสจึงตกไปที่ <body>
 * ผู้ใช้แป้นพิมพ์และโปรแกรมอ่านหน้าจอต้องเริ่มไล่จากต้นหน้าใหม่ทุกครั้งที่ปิดหน้าต่าง ที่นี่จึงจำตัวควบคุมที่ถือโฟกัสอยู่
 * ตอนหน้าต่างเปิด แล้วคืนให้ตอนปิด ถ้าตัวควบคุมนั้นรับโฟกัสไม่ได้แล้ว (เช่น รายการที่เพิ่งถูกจัดเก็บจึงหายจากหน้า)
 * โฟกัสจะไปอยู่ที่หน้าต่างที่ยังเปิดอยู่ หรือเนื้อหาหลักของหน้าแทน
 */
function useReturnFocus({ onOpenAutoFocus, onCloseAutoFocus }: AutoFocusHandlers): Required<AutoFocusHandlers> {
  const opener = useRef<Element | null>(null);
  return {
    onOpenAutoFocus: (event) => {
      // ขณะนี้โฟกัสยังอยู่ที่ตัวควบคุมที่ผู้ใช้กด — Radix ย้ายโฟกัสเข้าหน้าต่างหลังเหตุการณ์นี้
      opener.current = document.activeElement;
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus: (event) => {
      onCloseAutoFocus?.(event);
      if (event.defaultPrevented) return;
      // Strict Mode ของ React (เฉพาะ Development) จำลองการถอดหน้าต่างหนึ่งครั้งทั้งที่ยังเปิดอยู่ — ไม่ใช่การปิดจริง
      if (event.currentTarget instanceof Node && event.currentTarget.isConnected) return;
      const target = opener.current;
      // เดิมไม่มีอะไรถือโฟกัส: ปล่อยตามค่าเริ่มต้นของ Radix (คืนให้ DialogTrigger ถ้ามี)
      if (!(target instanceof HTMLElement) || target === document.body) return;
      if (canTakeFocusBack(target)) {
        target.focus();
        if (document.activeElement === target) {
          event.preventDefault();
          return;
        }
      }
      // Radix ทำงานต่อจากนี้ก่อน (อาจคืนโฟกัสให้ DialogTrigger) แล้วจึงตรวจว่าโฟกัสยังค้างที่ <body> หรือไม่
      queueMicrotask(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        fallbackFocusTarget()?.focus();
      });
    },
  };
}

const overlayClass =
  'fixed inset-0 z-50 bg-foreground/35 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 duration-200';

export function DialogContent({
  className,
  children,
  size = 'md',
  hideClose = false,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  hideClose?: boolean;
}) {
  const width = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }[size];
  const returnFocus = useReturnFocus({ onOpenAutoFocus, onCloseAutoFocus });
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayClass} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col',
          'rounded-card bg-surface shadow-raised ring-1 ring-border/60 outline-none',
          'duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
          width,
          className,
        )}
        {...props}
        {...returnFocus}
      >
        {children}
        {hideClose ? null : (
          <DialogPrimitive.Close
            className="absolute top-3.5 right-3.5 grid size-9 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground"
            aria-label="ปิด"
          >
            <X className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-1 px-6 pt-6 pr-14', className)} {...props} />;
}

export function DialogBody({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('min-h-0 flex-1 overflow-y-auto px-6 py-5', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex flex-col-reverse gap-2 border-t border-border/70 px-6 py-4 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn('text-heading font-semibold text-foreground', className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn('text-label text-muted-foreground', className)}
      {...props}
    />
  );
}

/** แผงเลื่อนจากด้านข้าง (ใช้กับเมนูบนมือถือและแผงรายละเอียด) */
export function SheetContent({
  className,
  children,
  side = 'left',
  title,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { side?: 'left' | 'right'; title: string }) {
  const returnFocus = useReturnFocus({ onOpenAutoFocus, onCloseAutoFocus });
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayClass} />
      <DialogPrimitive.Content
        data-slot="sheet-content"
        aria-describedby={undefined}
        className={cn(
          'fixed inset-y-0 z-50 flex w-[min(20rem,calc(100%-3rem))] flex-col bg-surface shadow-raised outline-none',
          'duration-250 ease-out-expo data-[state=open]:animate-in data-[state=closed]:animate-out',
          side === 'left'
            ? 'left-0 data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left'
            : 'right-0 data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right',
          className,
        )}
        {...props}
        {...returnFocus}
      >
        <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
