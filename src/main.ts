import './style.css';
import { Sfx } from './audio/sfx';
import { CONFIG, PANEL_COUNT, PANEL_STEP } from './config';
import { drainEvents } from './game/game';
import { type ReplayAction, type ReplayData, Session, type UpgradeMark, buildViewPath, decodeReplay, encodeAction, encodeReplay, upgradeHistory, yawAt } from './game/replay';
import type { GameEvent, GameState } from './game/types';
import { bindClutch, bindPcControls } from './input/controls';
import { startGyro } from './input/gyro';
import { ViewController } from './input/view-controller';
import { Cylinder } from './view/cylinder';
import { Hud } from './view/hud';
import { yen } from './view/items';
import { bindHelp } from './view/help';
import { createPanelDefs, panelColor, panelName } from './view/panels';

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
const replayProgress = $('#replay-progress');
const replayTimeline = $('#replay-timeline');
const replayMarks = $('#replay-marks');
const replayTip = $('#replay-tip');
const replayTime = $('#replay-time');
const replaySpeed = $<HTMLButtonElement>('#replay-speed');
let replay: {
  path: ReturnType<typeof buildViewPath>;
  speed: number;
  endAt: number | null;
  /** 成功したレベルアップ（タイムラインの目印） */
  marks: UpgradeMark[];
  /** 再生終了で戻る画面 */
  back: HTMLElement;
} | null = null;
let tipTimer = 0;

const tapSelector = (code: number) =>
  code === -1 ? '[data-action="levelup"]' : code > 0 ? `[data-slot="${code - 1}"]` : '[data-action="tap"]';
const timeRatio = (t: number) => Math.min(1, t / CONFIG.gameDuration);
const clock = (t: number) => {
  const sec = Math.floor(t);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

function startReplay(data: ReplayData, back: HTMLElement) {
  session = Session.replay(data);
  state = session.state;
  drainEvents(state);
  const marks = upgradeHistory(data);
  replay = { path: buildViewPath(data.actions), speed: CONFIG.replay.speeds[0], endAt: null, marks, back };
  replayMarks.innerHTML = marks
    .map((m) => {
      const color = panelColor(m.panel);
      return `<i style="left:${timeRatio(m.time) * 100}%${color ? `;--mark:${color}` : ''}"></i>`;
    })
    .join('');
  hideTip();
  setReplaySpeed(replay.speed);
  app.classList.add('replaying');
  back.classList.add('hidden');
}

function updateReplay(dtMs: number): number {
  const r = replay!;
  const applied: ReplayAction[] = session.advance((dtMs / 1000) * r.speed);
  // 波紋は再描画前（タップした瞬間の配置）の要素の位置に出す
  for (const [, panel, code] of applied) cylinder.markTap(panel, tapSelector(code));
  replayProgress.style.width = `${timeRatio(session.time) * 100}%`;
  replayTime.textContent = clock(session.time);
  const els = replayMarks.children;
  r.marks.forEach((m, i) => els[i].classList.toggle('past', m.time <= session.time));
  if (state.over) {
    r.endAt ??= performance.now();
    if (performance.now() - r.endAt > 1200) stopReplay();
  }
  return yawAt(r.path, session.time);
}

function setReplaySpeed(speed: number) {
  if (replay) replay.speed = speed;
  replaySpeed.textContent = `×${speed}`;
}

/** 押すたびに次の速度へ（最後の次は最初に戻る） */
function cycleReplaySpeed() {
  if (!replay) return;
  const list = CONFIG.replay.speeds;
  setReplaySpeed(list[(list.indexOf(replay.speed) + 1) % list.length]);
}

function stopReplay() {
  const back = replay?.back;
  replay = null;
  hideTip();
  app.classList.remove('replaying');
  back?.classList.remove('hidden');
}

function hideTip() {
  clearTimeout(tipTimer);
  replayTip.classList.add('hidden');
}

/** タイムラインのタップ位置の近くにある目印をまとめて吹き出しに出す */
function showMarksAt(clientX: number) {
  if (!replay) return;
  const rect = replayTimeline.getBoundingClientRect();
  const near = replay.marks.filter(
    (m) => Math.abs(rect.left + timeRatio(m.time) * rect.width - clientX) <= CONFIG.replay.markHitRadius,
  );
  if (near.length === 0) return hideTip();
  replayTip.innerHTML = near
    .map((m) => `<div><span>${clock(m.time)}</span> ${panelName(m.panel)} <b>Lv${m.level - 1}→${m.level}</b></div>`)
    .join('');
  replayTip.classList.remove('hidden');
  // 吹き出しはバーからはみ出さないように寄せる
  const x = Math.max(0, Math.min(rect.width - replayTip.offsetWidth, clientX - rect.left - replayTip.offsetWidth / 2));
  replayTip.style.left = `${x}px`;
  clearTimeout(tipTimer);
  tipTimer = window.setTimeout(hideTip, CONFIG.replay.tipDuration);
}

replayTimeline.addEventListener('click', (e) => showMarksAt(e.clientX));
replaySpeed.addEventListener('click', cycleReplaySpeed);
$('#replay-exit').addEventListener('click', stopReplay);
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
  // リプレイを見に来た人向けに、開始ボタンより上に出す
  $('#start').before(btn);
  if (shared) {
    // 主ボタンはリプレイ、開始は控えめに
    btn.classList.remove('btn-sub');
    $('#start').classList.add('btn-sub');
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
