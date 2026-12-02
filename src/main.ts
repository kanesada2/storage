import './style.css';
import { Sfx } from './audio/sfx';
import { CONFIG, PANEL_COUNT, PANEL_STEP } from './config';
import { drainEvents } from './game/game';
import { type ReplayAction, type ReplayData, Session, buildViewPath, encodeAction, yawAt } from './game/replay';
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
app.style.setProperty('--tap-dur', `${CONFIG.replay.tapMarkDuration}ms`);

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
const newSeed = () => Math.floor(Math.random() * 2 ** 32);
let session = new Session(newSeed());
let state: GameState = session.state;
let running = false;
/** 直前のゲームの記録（結果画面からリプレイする） */
let lastReplay: ReplayData | null = null;
const vc = new ViewController();
const sfx = new Sfx();
const hud = new Hud(app);
const pc = bindPcControls($('#stage'), $('#rot-left'), $('#rot-right'), vc);
bindClutch($('#clutch'), vc);

const cylinder = new Cylinder<GameState>($('#stage'), createPanelDefs(), {
  hideAngle: CONFIG.view.hideAngle,
  canTap: () => running && !pc.wasDrag(),
  onAction(panel, action, el) {
    session.act(panel, encodeAction(action, Number(el.dataset.slot)));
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

  if (running) session.advance(dtMs / 1000);
  vc.update(dtMs);
  let yaw = vc.yaw;
  if (replay) yaw = updateReplay(dtMs);
  for (const e of drainEvents(state)) playEvent(e);

  cylinder.setYaw(yaw);
  cylinder.setActive(panelAt(yaw));
  sfx.setListenerYaw(yaw);
  cylinder.render(state);
  hud.render(state);

  if (running && state.over) showResult();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const panelAt = (yaw: number) => {
  const i = Math.round(yaw / PANEL_STEP);
  return ((i % PANEL_COUNT) + PANEL_COUNT) % PANEL_COUNT;
};

// --- リプレイ ---
const replayBar = $('#replay-bar');
const replayProgress = $('#replay-progress');
let replay: { path: ReturnType<typeof buildViewPath>; speed: number; endAt: number | null } | null = null;

const tapSelector = (code: number) =>
  code === -1 ? '[data-action="levelup"]' : code > 0 ? `[data-slot="${code - 1}"]` : '[data-action="tap"]';

function startReplay() {
  if (!lastReplay) return;
  session = Session.replay(lastReplay);
  state = session.state;
  drainEvents(state);
  replay = { path: buildViewPath(lastReplay.actions), speed: CONFIG.replay.speeds[0], endAt: null };
  setReplaySpeed(replay.speed);
  app.classList.add('replaying');
  result.classList.add('hidden');
}

function updateReplay(dtMs: number): number {
  const r = replay!;
  const applied: ReplayAction[] = session.advance((dtMs / 1000) * r.speed);
  // 波紋は再描画前（タップした瞬間の配置）の要素の位置に出す
  for (const [, panel, code] of applied) cylinder.markTap(panel, tapSelector(code));
  replayProgress.style.width = `${Math.min(1, session.time / CONFIG.gameDuration) * 100}%`;
  if (state.over) {
    r.endAt ??= performance.now();
    if (performance.now() - r.endAt > 1200) stopReplay();
  }
  return yawAt(r.path, session.time);
}

function setReplaySpeed(speed: number) {
  if (replay) replay.speed = speed;
  replayBar.querySelectorAll<HTMLElement>('[data-speed]').forEach((b) => {
    b.classList.toggle('on', Number(b.dataset.speed) === speed);
  });
}

function stopReplay() {
  replay = null;
  app.classList.remove('replaying');
  result.classList.remove('hidden');
}

replayBar.querySelector('.speeds')!.innerHTML = CONFIG.replay.speeds
  .map((v) => `<button data-speed="${v}">×${v}</button>`)
  .join('');
replayBar.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!b) return;
  if (b.dataset.speed) setReplaySpeed(Number(b.dataset.speed));
  else if (b.id === 'replay-exit') stopReplay();
});
$('#open-replay').addEventListener('click', () => {
  sfx.init();
  startReplay();
});

// --- 画面遷移 ---
const title = $('#title');
const result = $('#result');
$('#title-high').textContent = yen(loadHighScore());

function startGame() {
  replay = null;
  app.classList.remove('replaying');
  session = new Session(newSeed());
  state = session.state;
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
  lastReplay = session.data;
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
