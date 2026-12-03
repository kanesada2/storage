import { CONFIG, PANEL_COUNT } from '../config';
import { isBox, levelUpCost, warehouseSlotCount } from '../game/game';
import { type GameState, PANEL, panelMaterial } from '../game/types';
import type { PanelDef } from './cylinder';
import { boxIcon, itemIcon, itemName, thingIcon, yen } from './items';

const FIXED_NAMES: Record<number, string> = {
  [PANEL.BOX]: '箱',
  [PANEL.PROCESSOR]: '加工所',
  [PANEL.WAREHOUSE]: '倉庫',
  [PANEL.SHIPPING]: '発送所',
};

/** パネルの表示名 */
export function panelName(panel: number): string {
  const mat = panelMaterial(panel);
  return mat !== null ? CONFIG.materials[mat].name : FIXED_NAMES[panel];
}

/** パネルの代表色（素材は素材色、それ以外は null） */
export function panelColor(panel: number): string | null {
  const mat = panelMaterial(panel);
  return mat !== null ? CONFIG.materials[mat].color : null;
}

function header(title: string, s: GameState, panel: number): string {
  return `<div class="p-head"><span class="p-title">${title}</span><span class="p-lv">Lv${s.levels[panel]}</span></div>`;
}

function levelButton(s: GameState, panel: number): string {
  const cost = levelUpCost(s, panel);
  if (cost === null) return `<button class="p-lvup" disabled>最大レベル</button>`;
  const can = s.money >= cost;
  return `<button class="p-lvup ${can ? 'can' : ''}" data-action="levelup">レベルアップ <b>${yen(cost)}</b></button>`;
}

/** タイマー表示。値は update で書き換える */
const timerHtml = (label: string) =>
  `<div class="p-status">${label} <span data-timer></span></div><div class="p-bar"><i data-bar></i></div>`;

function updateTimer(root: HTMLElement, timer: number, duration: number) {
  const t = root.querySelector<HTMLElement>('[data-timer]');
  const bar = root.querySelector<HTMLElement>('[data-bar]');
  if (t) t.textContent = `${timer.toFixed(1)}秒`;
  if (bar) bar.style.width = `${duration > 0 ? (1 - timer / duration) * 100 : 0}%`;
}

function materialPanel(panel: number): PanelDef<GameState> {
  const mat = panelMaterial(panel)!;
  const def = CONFIG.materials[mat];
  return {
    key: `mat${mat}`,
    render(s) {
      const m = s.materials[mat];
      const req = def.requiresProcessing ? '<div class="p-note">加工必須</div>' : '';
      const body = m.ready
        ? `<div class="p-status ready">収穫可</div>`
        : timerHtml('育成中');
      return `${header(panelName(panel), s, panel)}
        <button class="p-main ${m.ready ? 'is-ready' : 'is-wait'}" data-action="tap">
          <div class="p-visual">${itemIcon({ kind: 'raw', mat }, 'lg')}</div>
          ${body}${req}
        </button>${levelButton(s, panel)}`;
    },
    update(root, s) {
      const m = s.materials[mat];
      if (!m.ready) updateTimer(root, m.timer, m.duration);
    },
  };
}

const processorPanel: PanelDef<GameState> = {
  key: 'proc',
  render(s) {
    const p = s.processor;
    let visual = '<span class="slot-empty">素材を入れる</span>';
    let body = '<div class="p-status">空き</div>';
    if (p.state === 'processing') {
      visual = `${itemIcon({ kind: 'raw', mat: p.mat }, 'md')}<span class="arrow">→</span>${itemIcon({ kind: 'proc', mat: p.mat }, 'md')}`;
      body = `${timerHtml('加工中')}<div class="p-note">タップで素材を取り出す</div>`;
    } else if (p.state === 'done') {
      visual = itemIcon({ kind: 'proc', mat: p.mat }, 'lg');
      body = `<div class="p-status ready">完成: ${itemName({ kind: 'proc', mat: p.mat })}</div>`;
    }
    return `${header(panelName(PANEL.PROCESSOR), s, PANEL.PROCESSOR)}
      <button class="p-main ${p.state === 'done' ? 'is-ready' : ''}" data-action="tap">
        <div class="p-visual">${visual}</div>${body}
      </button>${levelButton(s, PANEL.PROCESSOR)}`;
  },
  update(root, s) {
    if (s.processor.state === 'processing') updateTimer(root, s.processor.timer, s.processor.duration);
  },
};

const boxPanel: PanelDef<GameState> = {
  key: 'box',
  render(s) {
    const b = s.boxStation;
    return `${header(panelName(PANEL.BOX), s, PANEL.BOX)}
      <button class="p-main ${b.ready ? 'is-ready' : 'is-wait'}" data-action="tap">
        <div class="p-visual">${boxIcon([], 'lg')}</div>
        ${b.ready ? '<div class="p-status ready">準備完了</div>' : timerHtml('準備中')}
      </button>${levelButton(s, PANEL.BOX)}`;
  },
  update(root, s) {
    if (!s.boxStation.ready) updateTimer(root, s.boxStation.timer, s.boxStation.duration);
  },
};

const warehousePanel: PanelDef<GameState> = {
  key: 'warehouse',
  render(s) {
    const n = warehouseSlotCount(s);
    const slots = s.warehouse
      .map((c, i) => {
        if (i >= n) return `<div class="wh-slot locked">🔒</div>`;
        return `<button class="wh-slot" data-action="slot" data-slot="${i}">${c ? thingIcon(c, 'md') : '<span class="slot-empty">空き</span>'}</button>`;
      })
      .join('');
    return `${header(panelName(PANEL.WAREHOUSE), s, PANEL.WAREHOUSE)}<div class="wh-grid">${slots}</div>${levelButton(s, PANEL.WAREHOUSE)}`;
  },
};

const shippingPanel: PanelDef<GameState> = {
  key: 'ship',
  render(s) {
    const can = isBox(s.held) && s.held.items.length > 0;
    return `${header(panelName(PANEL.SHIPPING), s, PANEL.SHIPPING)}
      <button class="p-main ${can ? 'is-ready' : ''}" data-action="tap">
        <div class="p-visual"><span class="truck">🚚</span></div>
        <div class="p-status">${can ? 'タップで発送' : '中身入りの箱を持ってくる'}</div>
        <div class="p-note">未処理オーダー ${s.orders.length}件</div>
      </button>${levelButton(s, PANEL.SHIPPING)}`;
  },
};

export function createPanelDefs(): PanelDef<GameState>[] {
  const defs: PanelDef<GameState>[] = [];
  for (let i = 0; i < PANEL_COUNT; i++) {
    if (panelMaterial(i) !== null) defs.push(materialPanel(i));
    else if (i === PANEL.BOX) defs.push(boxPanel);
    else if (i === PANEL.PROCESSOR) defs.push(processorPanel);
    else if (i === PANEL.WAREHOUSE) defs.push(warehousePanel);
    else defs.push(shippingPanel);
  }
  return defs;
}
