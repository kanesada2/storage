import './style.css';
import { Sfx } from './audio/sfx';
import { CONFIG, PANEL_COUNT, PANEL_STEP } from './config';
import { drainEvents } from './game/game';
import { type ReplayAction, type ReplayData, Session, buildViewPath, decodeReplay, encodeAction, encodeReplay, yawAt } from './game/replay';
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
let replay: {
  path: ReturnType<typeof buildViewPath>;
  speed: number;
  endAt: number | null;
  /** 再生終了で戻る画面 */
  back: HTMLElement;
} | null = null;

const tapSelector = (code: number) =>
  code === -1 ? '[data-action="levelup"]' : code > 0 ? `[data-slot="${code - 1}"]` : '[data-action="tap"]';

function startReplay(data: ReplayData, back: HTMLElement) {
  session = Session.replay(data);
  state = session.state;
  drainEvents(state);
  replay = { path: buildViewPath(data.actions), speed: CONFIG.replay.speeds[0], endAt: null, back };
  setReplaySpeed(replay.speed);
  app.classList.add('replaying');
  back.classList.add('hidden');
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
  const back = replay?.back;
  replay = null;
  app.classList.remove('replaying');
  back?.classList.remove('hidden');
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
  if (!lastReplay) return;
  sfx.init();
  startReplay(lastReplay, result);
});

// --- URL での共有（#r=… にリプレイを埋め込む） ---
const shareUrlFor = (data: ReplayData) => `${location.origin}${location.pathname}#r=${encodeReplay(data)}`;
const shareBtn = $<HTMLButtonElement>('#share-replay');
const shareUrl = $<HTMLInputElement>('#share-url');

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

shareBtn.addEventListener('click', () => {
  if (!lastReplay) return;
  const url = shareUrlFor(lastReplay);
  // コピーできなくても手で選べるように、URL は必ず表示する
  shareUrl.value = url;
  shareUrl.classList.remove('hidden');
  shareUrl.select();
  void copyText(url).then((ok) => {
    shareBtn.textContent = ok ? 'コピーしました' : 'URLを長押ししてコピー';
    setTimeout(() => (shareBtn.textContent = '共有URLを取得'), 2000);
  });
});
shareUrl.addEventListener('focus', () => shareUrl.select());

const sharedText = new URLSearchParams(location.hash.slice(1)).get('r');
const shared = sharedText ? decodeReplay(sharedText) : null;
if (sharedText) {
  const btn = $<HTMLButtonElement>('#title-replay');
  btn.classList.remove('hidden');
  if (shared) {
    btn.addEventListener('click', () => {
      sfx.init();
      startReplay(shared, $('#title'));
    });
  } else {
    btn.disabled = true;
    btn.textContent = 'リプレイを読み込めませんでした';
  }
}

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
  shareUrl.classList.add('hidden');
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
