import { CONFIG } from '../config';
import type { Held, Item } from '../game/types';

/** 素材は丸、加工品は同じ色の菱形（仮の見た目）。加工必須の素材には「!」マーク */
export function itemIcon(item: Item, size: 'sm' | 'md' | 'lg' = 'md'): string {
  const m = CONFIG.materials[item.mat];
  const req = item.kind === 'raw' && m.requiresProcessing ? '<b class="req">!</b>' : '';
  return `<span class="ic ic-${size} ${item.kind}" style="--c:${m.color}"><i></i>${req}</span>`;
}

export function itemName(item: Item): string {
  const m = CONFIG.materials[item.mat];
  return item.kind === 'raw' ? m.name : m.processedName;
}

export function boxIcon(items: Item[], size: 'sm' | 'md' | 'lg' = 'md'): string {
  const cells: string[] = [];
  for (let i = 0; i < CONFIG.boxCapacity; i++) {
    cells.push(items[i] ? itemIcon(items[i], 'sm') : '<span class="ic ic-sm empty"></span>');
  }
  return `<span class="boxic boxic-${size}">${cells.join('')}</span>`;
}

export function thingIcon(h: Held, size: 'sm' | 'md' | 'lg' = 'md'): string {
  if (h === null) return '';
  return h.kind === 'box' ? boxIcon(h.items, size) : itemIcon(h, size);
}

export const yen = (n: number) => `¥${Math.round(n).toLocaleString('ja-JP')}`;
