import { CONFIG } from '../config';
import { isBox } from '../game/game';
import type { GameState, Order } from '../game/types';
import { boxIcon, itemIcon, itemName, yen } from './items';

const orderChip = (o: Order) =>
  `<span class="order">${o.items.map((it) => itemIcon(it, 'sm')).join('')}</span>`;

function formatTime(sec: number) {
  const s = Math.ceil(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** パネル手前に固定表示するHUD（上部ステータス・オーダー一覧・手持ち） */
export class Hud {
  private time: HTMLElement;
  private sales: HTMLElement;
  private money: HTMLElement;
  private orders: HTMLElement;
  private more: HTMLElement;
  private full: HTMLElement;
  private held: HTMLElement;
  private ordersKey = '';
  /** 直前に描画した GameState。ゲームが作り直されたら（id が 1 から振り直されるので）キャッシュを捨てる */
  private lastState: GameState | null = null;
  private heldKey = '';
  private pull: { id: number; y0: number } | null = null;

  constructor(root: HTMLElement) {
    const q = (sel: string) => root.querySelector<HTMLElement>(sel)!;
    this.time = q('#hud-time');
    this.sales = q('#hud-sales');
    this.money = q('#hud-money');
    this.orders = q('#hud-orders');
    this.more = q('#hud-more');
    this.full = q('#orders-full');
    this.held = q('#held');

    // オーダー一覧を下に引っ張ると全件表示。離すと戻る。
    const bar = q('#hud-orders-bar');
    bar.addEventListener('pointerdown', (e) => {
      bar.setPointerCapture(e.pointerId);
      this.pull = { id: e.pointerId, y0: e.clientY };
    });
    bar.addEventListener('pointermove', (e) => {
      if (!this.pull || e.pointerId !== this.pull.id) return;
      const dy = Math.max(0, e.clientY - this.pull.y0);
      const max = window.innerHeight * 0.75;
      const h = Math.min(max, dy * 1.2);
      this.full.style.height = `${h}px`;
      this.full.classList.toggle('open', h > 8);
    });
    const release = () => {
      this.pull = null;
      this.full.style.height = '0px';
      this.full.classList.remove('open');
    };
    bar.addEventListener('pointerup', release);
    bar.addEventListener('pointercancel', release);
    bar.addEventListener('lostpointercapture', release);
    window.addEventListener('resize', () => {
      this.ordersKey = '';
    });
  }

  render(s: GameState) {
    this.time.textContent = formatTime(s.timeLeft);
    this.time.classList.toggle('warn', s.timeLeft <= CONFIG.warningAt);
    this.sales.textContent = yen(s.sales);
    this.money.textContent = yen(s.money);

    if (s !== this.lastState) {
      this.lastState = s;
      this.ordersKey = '';
    }
    const key = s.orders.map((o) => o.id).join(',');
    if (key !== this.ordersKey) {
      this.ordersKey = key;
      this.renderOrders(s.orders);
    }

    const h = s.held;
    const heldKey = JSON.stringify(h);
    if (heldKey !== this.heldKey) {
      this.heldKey = heldKey;
      let html = '<span class="held-label">手持ち</span>';
      if (h === null) html += '<span class="held-none">なし</span>';
      else if (isBox(h)) {
        const free = CONFIG.boxCapacity - h.items.length;
        html += `${boxIcon(h.items, 'md')}<span class="held-name">箱 <small>${free > 0 ? `空き${free}` : '満杯'}</small></span>`;
      } else {
        const req = h.kind === 'raw' && CONFIG.materials[h.mat].requiresProcessing ? ' <small class="req-text">加工必須</small>' : '';
        html += `${itemIcon(h, 'md')}<span class="held-name">${itemName(h)}${req}</span>`;
      }
      this.held.innerHTML = html;
    }
  }

  private renderOrders(orders: Order[]) {
    this.orders.innerHTML = orders.length ? orders.map(orderChip).join('') : '<span class="no-orders">オーダーなし</span>';
    this.full.innerHTML = orders
      .map((o, i) => `<div class="order-row"><span class="order-no">${i + 1}</span>${orderChip(o)}</div>`)
      .join('') || '<div class="order-row">オーダーなし</div>';

    // 収まらない分を隠して「+n」で示す
    this.more.textContent = '';
    this.more.style.display = 'none';
    // #hud-orders は position: relative なので offsetLeft はコンテナ基準
    const chips = Array.from(this.orders.children) as HTMLElement[];
    const limit = this.orders.clientWidth;
    const firstOver = (reserve: number) =>
      chips.findIndex((c) => c.offsetLeft + c.offsetWidth > limit - reserve);
    if (firstOver(0) >= 0) {
      // 古い順に並べ、最初にはみ出したもの以降をすべて隠す（「+n」の幅を確保）
      const from = Math.max(0, firstOver(44));
      chips.slice(from).forEach((c) => (c.style.display = 'none'));
      this.more.textContent = `+${chips.length - from}`;
      this.more.style.display = '';
    }
  }
}
