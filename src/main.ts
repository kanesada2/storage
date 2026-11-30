import './style.css';
import { Sfx } from './audio/sfx';
import { CONFIG } from './config';
import { createGame, drainEvents, levelUp, tap, tick } from './game/game';
import type { GameEvent, GameState } from './game/types';
import { bindClutch, bindPcControls } from './input/controls';
import { startGyro } from './input/gyro';
import { ViewController } from './input/view-controller';
import { Cylinder } from './view/cylinder';
import { Hud } from './view/hud';
import { yen } from './view/items';
import { bindHelp } from './view/help';
import { createPanelDefs } from './view/panels';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const app = $('#app');

// --- ハイスコア（localStorage は失敗しても動くように） ---
function loadHighScore(): number {
  try {
    return Number(localStorage.getItem(CONFIG.highScoreKey)) || 0;
  } catch {
    return 0;
  }
}
function saveHighScore(v: number) {
  try {
    localStorage.setItem(CONFIG.highScoreKey, String(v));
  } catch {
    /* 保存できなくても続行 */
  }
}

// --- 構成要素 ---
let state: GameState = createGame();
let running = false;
const vc = new ViewController();
const sfx = new Sfx();
const hud = new Hud(app);
const pc = bindPcControls($('#stage'), $('#rot-left'), $('#rot-right'), vc);
bindClutch($('#clutch'), vc);

const cylinder = new Cylinder<GameState>($('#stage'), createPanelDefs(), {
  hideAngle: CONFIG.view.hideAngle,
  canTap: () => running && !pc.wasDrag(),
  onAction(panel, action, el) {
    if (action === 'levelup') levelUp(state, panel);
    else if (action === 'slot') tap(state, panel, Number(el.dataset.slot));
    else tap(state, panel);
  },
});

function playEvent(e: GameEvent) {
  switch (e.type) {
    case 'ready': return sfx.ready(e.panel);
    case 'order': return sfx.order();
    case 'shipOk': return sfx.shipOk();
    case 'shipFail': return sfx.shipFail();
    case 'levelUp': return sfx.levelUp();
    case 'denied': return sfx.denied();
    case 'action': return sfx.action();
    case 'warning': return sfx.warning();
    case 'gameOver': return sfx.gameOver();
  }
}

// --- ループ ---
let last = performance.now();
function frame(now: number) {
  const dtMs = Math.min(100, now - last);
  last = now;

  if (running) tick(state, dtMs / 1000);
  for (const e of drainEvents(state)) playEvent(e);

  vc.update(dtMs);
  cylinder.setYaw(vc.yaw);
  cylinder.setActive(vc.activePanel);
  sfx.setListenerYaw(vc.yaw);
  cylinder.render(state);
  hud.render(state);

  if (running && state.over) showResult();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// --- 画面遷移 ---
const title = $('#title');
const result = $('#result');
$('#title-high').textContent = yen(loadHighScore());

function startGame() {
  state = createGame();
  drainEvents(state);
  vc.reset();
  running = true;
  title.classList.add('hidden');
  result.classList.add('hidden');
}

function setPcMode(on: boolean) {
  app.classList.toggle('pc-mode', on);
  pc.setTouchDrag(on);
  $('#clutch').textContent = on ? '←→キー / ドラッグ / 左右ボタンで回転' : 'クラッチ（押している間 視点を固定）';
}

let gyroStarted = false;
$('#start').addEventListener('click', () => {
  // iOS: 許可ダイアログと AudioContext はタップのハンドラ内で同期的に開始する
  sfx.init();
  const btn = $<HTMLButtonElement>('#start');
  btn.disabled = true;
  btn.textContent = '準備中…';
  const gyro = gyroStarted ? Promise.resolve(true) : startGyro((h) => vc.onHeading(h));
  void gyro.then((ok) => {
    gyroStarted = ok;
    setPcMode(!ok);
    btn.disabled = false;
    btn.textContent = '開始';
    startGame();
  });
});

$('#retry').addEventListener('click', () => {
  sfx.init();
  startGame();
});

function showResult() {
  running = false;
  const high = Math.max(loadHighScore(), state.sales);
  const isNew = state.sales > 0 && state.sales >= high && state.sales > loadHighScore();
  saveHighScore(high);
  $('#res-sales').textContent = yen(state.sales);
  $('#res-shipped').textContent = `${state.shipped}件`;
  $('#res-high').textContent = yen(high) + (isNew ? '（更新！）' : '');
  $('#title-high').textContent = yen(high);
  result.classList.remove('hidden');
}

setPcMode(false);
bindHelp($('#help'), $('#open-help'));
