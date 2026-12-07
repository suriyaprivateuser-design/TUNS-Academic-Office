'use client';

import { ChevronRight, Folder, FolderOpen } from 'lucide-react';
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils/cn';

export interface TreeFolder {
  id: string;
  name: string;
  /** null = อยู่ระดับบนสุด */
  parentId: string | null;
  /** จำนวนไฟล์ในโฟลเดอร์นี้โดยตรง (ไม่รวมโฟลเดอร์ย่อย) */
  fileCount: number;
}

interface Node extends TreeFolder {
  children: Node[];
  /** จำนวนไฟล์รวมโฟลเดอร์ย่อยทุกชั้น */
  total: number;
  level: number;
}

function buildTree(folders: readonly TreeFolder[]): Node[] {
  const nodes = new Map<string, Node>(
    folders.map((folder) => [folder.id, { ...folder, children: [], total: folder.fileCount, level: 1 }]),
  );
  const roots: Node[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const settle = (node: Node, level: number): number => {
    node.level = level;
    node.total = node.fileCount + node.children.reduce((sum, child) => sum + settle(child, level + 1), 0);
    return node.total;
  };
  for (const root of roots) settle(root, 1);
  return roots;
}

/** รหัสของโฟลเดอร์แม่ทุกชั้นของ `id` (ไม่รวมตัวเอง) */
export function folderAncestors(folders: readonly TreeFolder[], id: string | null): string[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const chain: string[] = [];
  for (let current = byId.get(id ?? '')?.parentId; current; current = byId.get(current)?.parentId ?? null) {
    if (chain.includes(current)) break; // กันข้อมูลวนซ้ำ
    chain.unshift(current);
  }
  return chain;
}

/**
 * โครงสร้างโฟลเดอร์ (FolderTree — ข้อ 34) ตามรูปแบบ tree ของ WAI-ARIA
 * ลูกศรขึ้น/ลงเลื่อนระหว่างโฟลเดอร์ ขวาเปิดหรือเข้าโฟลเดอร์ย่อย ซ้ายปิดหรือกลับไปโฟลเดอร์แม่ Enter เลือก
 */
export function FolderTree({
  folders,
  selectedId,
  onSelect,
  label,
}: {
  /** เรียงตามลำดับที่ต้องการแสดงมาแล้ว */
  folders: readonly TreeFolder[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  label: string;
}) {
  const treeId = useId();
  const roots = useMemo(() => buildTree(folders), [folders]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    // เริ่มต้นเปิดระดับบนสุด เพื่อให้เห็นโครงสร้างสองชั้นแรกทันที
    () => new Set(folders.filter((folder) => folder.parentId === null).map((folder) => folder.id)),
  );
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // โฟลเดอร์ระดับบนสุดที่เพิ่งเกิดขึ้นระหว่างเปิดหน้าอยู่ (เช่น หลังจัดเก็บไฟล์แรกของระบบงานหนึ่ง) เปิดไว้เหมือนตอนเริ่มต้น
  // เพื่อให้เห็นว่าไฟล์ที่เพิ่งจัดเก็บไปอยู่ที่ใด — โฟลเดอร์ที่ผู้ใช้ปิดเองไม่ถูกเปิดซ้ำ
  const [known, setKnown] = useState(folders);
  if (known !== folders) {
    setKnown(folders);
    const before = new Set(known.map((folder) => folder.id));
    const fresh = folders.filter((folder) => folder.parentId === null && !before.has(folder.id));
    if (fresh.length > 0) setExpanded(new Set([...expanded, ...fresh.map((folder) => folder.id)]));
  }

  // โฟลเดอร์ที่ถูกเลือก (จากลิงก์ breadcrumb หรือการ์ดโฟลเดอร์) ต้องมองเห็นได้: เปิดโฟลเดอร์แม่ทุกชั้น
  const [revealed, setRevealed] = useState<string | null>(null);
  if (selectedId !== revealed) {
    setRevealed(selectedId);
    const ancestors = folderAncestors(folders, selectedId);
    if (ancestors.some((id) => !expanded.has(id))) setExpanded(new Set([...expanded, ...ancestors]));
  }

  const visible = useMemo(() => {
    const list: Node[] = [];
    const walk = (nodes: Node[]) => {
      for (const node of nodes) {
        list.push(node);
        if (node.children.length > 0 && expanded.has(node.id)) walk(node.children);
      }
    };
    walk(roots);
    return list;
  }, [roots, expanded]);

  const tabStop =
    (focusedId && visible.some((node) => node.id === focusedId) ? focusedId : null) ??
    (selectedId && visible.some((node) => node.id === selectedId) ? selectedId : null) ??
    visible[0]?.id ??
    null;

  const elementId = (id: string) => `${treeId}-${id}`;
  const focus = (id: string | undefined) => {
    if (!id) return;
    setFocusedId(id);
    document.getElementById(elementId(id))?.focus();
  };
  const toggle = (id: string, open: boolean) => {
    const next = new Set(expanded);
    if (open) next.add(id);
    else next.delete(id);
    setExpanded(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>, node: Node) => {
    // เหตุการณ์จากโฟลเดอร์ย่อยไม่ต้องจัดการซ้ำที่โฟลเดอร์แม่
    if (event.target !== event.currentTarget) return;
    const index = visible.findIndex((item) => item.id === node.id);
    const open = expanded.has(node.id);
    switch (event.key) {
      case 'ArrowDown':
        focus(visible[index + 1]?.id);
        break;
      case 'ArrowUp':
        focus(visible[index - 1]?.id);
        break;
      case 'ArrowRight':
        if (node.children.length === 0) return;
        if (open) focus(node.children[0]?.id);
        else toggle(node.id, true);
        break;
      case 'ArrowLeft':
        if (open && node.children.length > 0) toggle(node.id, false);
        else if (node.parentId) focus(node.parentId);
        else return;
        break;
      case 'Home':
        focus(visible[0]?.id);
        break;
      case 'End':
        focus(visible.at(-1)?.id);
        break;
      case 'Enter':
      case ' ':
        onSelect(node.id);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const renderNode = (node: Node) => {
    const open = expanded.has(node.id);
    const selected = node.id === selectedId;
    const hasChildren = node.children.length > 0;
    const Icon = open && hasChildren ? FolderOpen : Folder;
    return (
      <li
        key={node.id}
        id={elementId(node.id)}
        role="treeitem"
        aria-level={node.level}
        aria-expanded={hasChildren ? open : undefined}
        aria-selected={selected}
        tabIndex={node.id === tabStop ? 0 : -1}
        onKeyDown={(event) => onKeyDown(event, node)}
        onFocus={(event) => {
          if (event.target === event.currentTarget) setFocusedId(node.id);
        }}
        className="outline-none [&:focus-visible>div]:ring-2 [&:focus-visible>div]:ring-accent/60"
      >
        <div
          onClick={() => {
            onSelect(node.id);
            if (hasChildren && !open) toggle(node.id, true);
          }}
          style={{ paddingLeft: `${(node.level - 1) * 0.875 + 0.25}rem` }}
          className={cn(
            'flex h-9 cursor-pointer items-center gap-1.5 rounded-control pr-2 text-label transition-colors duration-100',
            selected ? 'bg-accent-soft font-semibold text-accent' : 'text-foreground hover:bg-surface-subtle',
          )}
        >
          {hasChildren ? (
            <span
              aria-hidden
              onClick={(event) => {
                event.stopPropagation();
                toggle(node.id, !open);
              }}
              className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-surface-muted/60 hover:text-foreground"
            >
              <ChevronRight
                className={cn('size-4 transition-transform duration-150', open && 'rotate-90')}
                strokeWidth={1.75}
              />
            </span>
          ) : (
            <span aria-hidden className="size-6 shrink-0" />
          )}
          <Icon
            aria-hidden
            className={cn('size-[1.125rem] shrink-0', selected ? 'text-accent' : 'text-secondary')}
            strokeWidth={1.75}
          />
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
          {node.total > 0 ? (
            <span className="shrink-0 text-caption font-normal text-muted-foreground tabular-nums">
              {node.total}
              <span className="sr-only"> ไฟล์</span>
            </span>
          ) : null}
        </div>
        {hasChildren && open ? <ul role="group">{node.children.map(renderNode)}</ul> : null}
      </li>
    );
  };

  return (
    <ul role="tree" aria-label={label} className="flex flex-col">
      {roots.map(renderNode)}
    </ul>
  );
}
