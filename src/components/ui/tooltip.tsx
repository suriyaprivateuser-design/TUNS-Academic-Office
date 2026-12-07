'use client';

import { Slot, Tooltip as TooltipPrimitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';

export const TooltipProvider = TooltipPrimitive.Provider;

/** โฟกัสมาจากแป้นพิมพ์หรือไม่ ตามที่เบราว์เซอร์ตัดสิน (:focus-visible) */
function isKeyboardFocus(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    // เบราว์เซอร์ที่ไม่รู้จัก :focus-visible — ทำงานแบบเดิม
    return true;
  }
}

/**
 * ส่งเหตุการณ์โฟกัสต่อให้ Tooltip เฉพาะโฟกัสที่มาจากแป้นพิมพ์
 *
 * Radix เปิดคำอธิบายทุกครั้งที่ตัวควบคุมได้รับโฟกัส รวมถึงตอนที่หน้าต่างหรือเมนูปิดแล้วคืนโฟกัสให้ปุ่มเดิม
 * หลังผู้ใช้กดด้วยเมาส์ คำอธิบายจึงค้างอยู่บนหน้าจอทั้งที่ไม่มีใครชี้ ผู้ใช้แป้นพิมพ์ยังเห็นคำอธิบายตามเดิม
 * ตัวจัดการโฟกัสของตัวควบคุมเอง (เช่น ของเมนูหรือ Popover) ทำงานตามปกติ — ที่กรองคือส่วนของ Tooltip เท่านั้น
 */
function KeyboardFocusOnly({ onFocus, ...props }: ComponentProps<typeof Slot.Root>) {
  return (
    <Slot.Root
      {...props}
      onFocus={(event) => {
        if (isKeyboardFocus(event.currentTarget)) onFocus?.(event);
      }}
    />
  );
}

export function Tooltip({
  label,
  children,
  side = 'top',
  disabled = false,
}: {
  label: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  disabled?: boolean;
}) {
  if (disabled) return <>{children}</>;
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>
        <KeyboardFocusOnly>{children}</KeyboardFocusOnly>
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={8}
          collisionPadding={8}
          className="z-[60] max-w-64 rounded-[0.5rem] bg-foreground px-2.5 py-1.5 text-caption text-background shadow-raised duration-150 animate-in fade-in-0 zoom-in-95"
        >
          {label}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
