// 全ての調整値はここに集約する。試遊での調整はこのファイルだけで済むようにする。

export interface MaterialDef {
  name: string;
  processedName: string;
  color: string;
  /** 基準単価 */
  basePrice: number;
  /** Lv1 での育成時間（秒） */
  growTime: number;
  /** Lv1 での加工時間（秒）。加工所のレベル倍率がかかる */
  processTime: number;
  /** true の素材はそのままでは箱に詰められず、オーダーにも素材の形では出ない */
  requiresProcessing: boolean;
}

export const CONFIG = {
  /** 制限時間（秒） */
  gameDuration: 360,
  /** 残り何秒で警告音を鳴らすか */
  warningAt: 30,

  materials: [
    { name: '素材1', processedName: '加工品1', color: '#e5484d', basePrice: 200, growTime: 16, processTime: 15, requiresProcessing: false },
    { name: '素材2', processedName: '加工品2', color: '#f5b400', basePrice: 50, growTime: 4, processTime: 5, requiresProcessing: false },
    { name: '素材3', processedName: '加工品3', color: '#30a46c', basePrice: 150, growTime: 12, processTime: 12, requiresProcessing: false },
    { name: '素材4', processedName: '加工品4', color: '#3e8bff', basePrice: 100, growTime: 8, processTime: 8, requiresProcessing: true },
  ] as MaterialDef[],

  /** 加工品の単価 = 基準単価 × この倍率 */
  processedMultiplier: 1.5,

  /** Lv1 での箱の準備時間（秒） */
  boxPrepTime: 6,
  /**
   * レベル別の待ち時間の倍率（index 0 = Lv1）。
   * 素材の育成・加工・箱の準備に共通でかかる（育成は素材画面、加工は加工所、箱は箱画面のレベル）
   */
  levelTimeMultiplier: [1, 0.75, 0.55, 0.4],

  /** レベル別（index 0 = Lv1）の値 */
  warehouseSlots: [1, 2, 3, 4],
  orderInterval: [20, 15, 11, 8],
  /** 現在のレベル → 次のレベルへの費用（index 0 = Lv1→Lv2） */
  levelUpCost: [300, 600, 1000],
  maxLevel: 4,

  /** 1オーダーの品数 */
  orderMinItems: 1,
  orderMaxItems: 4,
  /** 箱の容量（= 1オーダーの最大品数） */
  boxCapacity: 4,
  /** オーダー中の加工品の比率 */
  orderProcessedRatio: 0.4,
  /** 開始時点で届いているオーダー数 */
  initialOrders: 2,
  /** true なら素材4つと箱が準備完了の状態で開始する */
  startReady: true,

  view: {
    /** 吸着: 角速度（°/秒）がこれ以下なら静止とみなす */
    snapVelocityThreshold: 10,
    /** 吸着: 静止がこの時間（ms）続いたら吸着する */
    snapStillTime: 150,
    /** 吸着: イージング時間（ms） */
    snapEaseDuration: 200,
    /** 角速度の平滑化の時定数（ms） */
    velocitySmoothing: 50,
    /** PC: 45度回転のアニメーション時間（ms） */
    stepDuration: 250,
    /** PC: マウスドラッグ 1px あたりの回転角（°） */
    dragSensitivity: 0.25,
    /** この時間（ms）内にジャイロの値が来なければPC操作に切り替える */
    gyroDetectTimeout: 1200,
    /** 正面から何度以上離れたパネルを描画しないか（カメラ背後の描画崩れ対策） */
    hideAngle: 67.5,
  },

  /** シミュレーションの固定ステップ（秒）。リプレイの決定性のため実時間に関係なくこの刻みで進める */
  simStep: 1 / 60,

  replay: {
    /** 視点の回転速度（°/秒）。回転時間 = minTurnTime + 回転角 / turnSpeed */
    turnSpeed: 360,
    /** 視点の回転にかける最短時間（秒） */
    minTurnTime: 0.2,
    /** タップの何秒前にパネルへ到着させるか */
    arriveLead: 0.15,
    /** 選べる再生速度 */
    speeds: [1, 2, 4],
    /** タップ位置の表示時間（ms） */
    tapMarkDuration: 450,
    /** タイムラインの目印をタップで拾う距離（px） */
    markHitRadius: 14,
    /** 目印の吹き出しの表示時間（ms） */
    tipDuration: 3000,
  },

  audio: {
    masterVolume: 0.5,
    /** 後ろ（真後ろ=180°）の画面の音のローパス周波数（Hz） */
    rearLowpass: 2200,
    /** 真後ろの画面の音量倍率 */
    rearGain: 0.55,
  },

  highScoreKey: 'storage-game.highscore',
};

export const PANEL_COUNT = 8;
export const PANEL_STEP = 360 / PANEL_COUNT;
