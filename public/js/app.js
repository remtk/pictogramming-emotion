import { renderSVG, EMOTIONS, createInitialPose, normalizeCode } from "./pictogram.js";
import { Interpreter } from "./interpreter.js";

// -------------------- API base URL 設定 --------------------
// Netlify のリダイレクト設定により /api/question-bank が自動的に
// Netlify Function (/.netlify/functions/question-bank) に転送される。
// そのため API_BASE は常に空文字（相対パス）でOK。
const API_BASE = "";

const stage = document.getElementById("pictogram-stage");
const speechBubble = document.getElementById("speech-bubble");
const codeInput = document.getElementById("code-input");
const consolePanel = document.getElementById("console-panel");
const emotionPalette = document.getElementById("emotion-palette");
const referenceContent = document.getElementById("reference-content");

const btnRun = document.getElementById("btn-run");
const btnStop = document.getElementById("btn-stop");
const btnReset = document.getElementById("btn-reset");
const btnClear = document.getElementById("btn-clear");
const challengeCount = document.getElementById("challenge-count");
const challengeResult = document.getElementById("challenge-result");
const challengeTitle = document.getElementById("challenge-title");
const challengeText = document.getElementById("challenge-text");
const challengeHint = document.getElementById("challenge-hint");
const btnChallengePrev = document.getElementById("btn-challenge-prev");
const btnChallengeNext = document.getElementById("btn-challenge-next");
const btnChallengeHint = document.getElementById("btn-challenge-hint");
const btnChallengeGiveup = document.getElementById("btn-challenge-giveup");
const challengeGiveup = document.getElementById("challenge-giveup");
const challengeGiveupCode = document.getElementById("challenge-giveup-code");
const btnChallengeGiveupCopy = document.getElementById("btn-challenge-giveup-copy");
const btnChallengeAdmin = document.getElementById("btn-challenge-admin");
const ADMIN_PASSWORD = "K4narioFi"; // 管理者パスワード
let isAdminMode = false;
let isCreateMode = false;

// Click brand (logo) to unlock admin mode (hidden alternative)
const brandDiv = document.querySelector('.brand');
brandDiv?.addEventListener('click', () => {
  if (isAdminMode) {
    const isHidden = !challengeAdminModal.classList.contains('active');
    if (isHidden) {
      if (isCreateMode) closeChallengeEditor();
      openChallengeEditor();
    } else {
      closeChallengeEditor();
    }
    return;
  }
  const input = prompt("管理者パスワードを入力してください");
  if (input === null) return;
  if (input !== ADMIN_PASSWORD) { alert("パスワードが違います"); return; }
  isAdminMode = true;
  appendConsole("管理者モードで問題を編集できます", "ok");
  if (isCreateMode) closeChallengeEditor();
  openChallengeEditor();
});
const btnChallengeSubmit = document.getElementById("btn-challenge-submit");
const btnChallengeAdd = document.getElementById("btn-challenge-add");
const challengeEditor = document.getElementById("challenge-editor");
const challengeEditTitle = document.getElementById("challenge-edit-title");
const challengeEditText = document.getElementById("challenge-edit-text");
const challengeEditHint = document.getElementById("challenge-edit-hint");
const challengeEditSample = document.getElementById("challenge-edit-sample");
const challengeEditKind = document.getElementById("challenge-edit-kind");
const btnChallengeSave = document.getElementById("btn-challenge-save");
const btnChallengeReset = document.getElementById("btn-challenge-reset");
const btnChallengeDelete = document.getElementById("btn-challenge-delete");
const challengeAdminModal = document.getElementById("challenge-admin-modal");
const btnChallengeModalClose = document.getElementById("btn-challenge-modal-close");
const btnAIGenerate = document.getElementById("btn-ai-generate");
const aiDifficulty = document.getElementById("ai-difficulty");
const aiCondition = document.getElementById("ai-condition");

/**
 * 手動・AI作問コードの妥当性を二重チェック（ローカル実行シミュレーション ＋ Gemini AI判定）
 */
async function validateChallengeCode(challenge) {
  // 1. 基本チェック
  if (!challenge.title || !challenge.title.trim()) {
    return { ok: false, message: "問題タイトルが空です。" };
  }
  if (!challenge.sample || !challenge.sample.trim()) {
    return { ok: false, message: "正解コードが入力されていません。" };
  }

  // 2. ローカル構文解析・シミュレーションチェック
  try {
    const sim = await Interpreter.simulate(challenge.sample);
    if (!sim) {
      return { ok: false, message: "正解コードのシミュレーション実行に失敗しました。" };
    }
  } catch (err) {
    return { ok: false, message: `正解コードに構文エラーがあります:\n${err.message}` };
  }

  // 3. サーバー側 Gemini AI による整合性チェック
  try {
    const res = await fetch("/api/validate-challenge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(challenge),
    });
    if (res.ok) {
      const val = await res.json();
      if (val && val.valid === false) {
        return { ok: false, message: `【AI検証でエラーが検出されました】\n${val.reason}` };
      }
    }
  } catch (e) {
    // ネットワークエラー時もローカルシミュレーションが通っていれば許可
    console.warn("AI validation API skipped or failed:", e);
  }

  return { ok: true };
}

// --- 管理者タブ切り替え ---
const adminTabs = document.querySelectorAll(".admin-tab");
const adminTabPanes = document.querySelectorAll(".admin-tab-pane");
adminTabs.forEach(tab => {
  tab.addEventListener("click", () => {
    adminTabs.forEach(t => t.classList.toggle("active", t === tab));
    const targetId = tab.dataset.adminTab;
    adminTabPanes.forEach(pane => pane.classList.toggle("active", pane.id === targetId));
    // バンクタブに切り替えたら即読み込み
    if (targetId === "tab-bank") loadQuestionBank();
  });
});

if (btnChallengeModalClose) {
  btnChallengeModalClose.addEventListener("click", closeChallengeEditor);
}

let currentState = {
  pose: createInitialPose(),
  emotion: "NORMAL",
  penDown: false,
  penPath: [],
  penColor: "#2B2B2E",
  items: [],
  walkPhase: undefined,
  walkDir: 1,
};

function draw() {
  stage.querySelectorAll("svg").forEach((el) => el.remove());
  stage.insertAdjacentHTML(
    "beforeend",
    renderSVG(currentState.pose, {
      emotion: currentState.emotion,
      penPath: currentState.penPath,
      penColor: currentState.penColor,
      items: currentState.items,
      walkPhase: currentState.walkPhase,
      walkDir: currentState.walkDir,
    })
  );
  updateActivePalette();
}

function updateActivePalette() {
  emotionPalette.querySelectorAll(".emotion-chip").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.emo === currentState.emotion);
  });
}

function appendConsole(msg, level = "info") {
  const line = document.createElement("div");
  line.className = `console-line ${level}`;
  const time = new Date().toLocaleTimeString("ja-JP", { hour12: false });
  line.textContent = `[${time}] ${msg}`;
  consolePanel.appendChild(line);
  consolePanel.scrollTop = consolePanel.scrollHeight;
}

function showSpeech(text) {
  speechBubble.textContent = text;
  speechBubble.classList.add("visible");
  clearTimeout(showSpeech._t);
  showSpeech._t = setTimeout(() => speechBubble.classList.remove("visible"), 1400);
}

const interpreter = new Interpreter({
  onPoseChange: (state) => {
    currentState = state;
    draw();
  },
  onConsole: appendConsole,
  onSpeak: showSpeech,
  onDone: async () => {
    btnRun.disabled = false;
    btnStop.disabled = true;
    addLogHistory("プログラムの実行が完了しました", "done");
    await evaluateCurrentChallenge();
  },
  onCommandExecuted: (cmd, details) => {
    handleCommandLog(cmd, details);
  }
});

draw();

// --- 感情パレット生成 -----------------------------------
function buildEmotionPalette() {
  emotionPalette.innerHTML = "";
  Object.values(EMOTIONS).forEach((emo) => {
    const chip = document.createElement("button");
    chip.className = "emotion-chip";
    chip.dataset.emo = emo.key;
    chip.innerHTML = `<span class="swatch" style="background:${emo.color}"></span>${emo.label}`;
    chip.title = `EMOTION ${emo.aliases[1] || emo.key} をコードに追加`;
    chip.addEventListener("click", () => {
      insertAtCursor(`EMOTION ${emo.aliases[1] || emo.key}\n`);
    });
    emotionPalette.appendChild(chip);
  });
  updateActivePalette();
}
buildEmotionPalette();

function insertAtCursor(text) {
  const start = codeInput.selectionStart;
  const end = codeInput.selectionEnd;
  const before = codeInput.value.slice(0, start);
  const after = codeInput.value.slice(end);
  codeInput.value = before + text + after;
  const pos = start + text.length;
  codeInput.setSelectionRange(pos, pos);
  codeInput.focus();
}

// --- 実行制御 -----------------------------------------------------------
btnRun.addEventListener("click", async () => {
  // 実行のたびに今回の統計情報をリセットする（送信用）
  currentRunStats = {
    emotions: { "JOY": 0, "SAD": 0, "ANGRY": 0, "SURPRISE": 0, "NORMAL": 0 },
    lineDrawCount: 0,
    lineDrawLength: 0,
  };
  
  btnRun.disabled = true;
  btnStop.disabled = false;
  addLogHistory("プログラムの実行を開始します", "start");
  await interpreter.run(codeInput.value);
});

btnStop.addEventListener("click", () => {
  interpreter.stop();
});

btnReset.addEventListener("click", () => {
  interpreter.stop();
  interpreter.reset();
  currentState = {
    pose: createInitialPose(),
    emotion: "NORMAL",
    penDown: false,
    penPath: [],
    penColor: "#2B2B2E",
    items: [],
    walkPhase: undefined,
    walkDir: 1,
  };
  draw();
  btnRun.disabled = false;
  btnStop.disabled = true;
});

btnClear.addEventListener("click", () => {
  codeInput.value = "";
  codeInput.focus();
});



btnStop.disabled = true;

// --- サンプルコード -------------------------------------------------------
const SAMPLES = {
  basic: `// 基本サンプル：バンザイ
R LUA 165
R RUA -165`,
  emotion: `// 感情サンプル：喜び→驚き→悲しみと遷移する
EMOTION 喜び 0.8
SP "やったー！"
WAIT 1
EMOTION 驚き 0.5
SP "えっ！？"
WAIT 1
EMOTION 悲しみ 1
SP "そんな…"
WAIT 1
EMOTION 普通 0.6`,
  graphics: `// 図形サンプル：ピクトグラフィックスで三角形を描く
PEN DOWN
REPEAT 3
  MW 60 0 0.6
  R BODY 120
END
PEN UP
EMOTION 喜び`,
  graphics2: `// 図形サンプル2
PEN DOWN
REPEAT 8
  MW 120 0 0.6
  R BODY 135
END
PEN UP
EMOTION 喜び`,
  items: `// アイテム配置サンプル：リンゴと星を配置
ITEM CLEAR
ITEM リンゴ -80 -20 1.5
ITEM 星 80 -40 2.0
EMOTION 喜び 0.8
SP "わーい！"
WAIT 1.5
EMOTION 普通 0.6
ITEM CLEAR
SP "片付けたよ"`,
  itemAction: `// アイテム動作サンプル
ITEM ボール -220 -85 2.0
IMW ボール 220 0 3
IK 右腕 15 -85
IK 左腕 -15 -85
SP "キャッチ"`,
  ik: `//ボールキャッチ
ITEM CLEAR
ITEM ボール 0 -85 2.0
IK 右腕 15 -85
IK 左腕 -15 -85
SP "キャッチ"`,
};

const sampleSelect = document.getElementById("sample-select");
if (sampleSelect) {
  sampleSelect.addEventListener("change", (e) => {
    const val = e.target.value;
    if (SAMPLES[val]) {
      codeInput.value = SAMPLES[val];
      codeInput.focus();
    }
  });
}

document.getElementById("btn-console-clear")?.addEventListener("click", () => {
  consolePanel.innerHTML = "";
});

document.getElementById("btn-sample-basic")?.addEventListener("click", () => {
  codeInput.value = SAMPLES.basic;
});
document.getElementById("btn-sample-emotion")?.addEventListener("click", () => {
  codeInput.value = SAMPLES.emotion;
});
document.getElementById("btn-sample-graphics")?.addEventListener("click", () => {
  codeInput.value = SAMPLES.graphics;
});
document.getElementById("btn-sample-graphics2")?.addEventListener("click", () => {
  codeInput.value = SAMPLES.graphics2;
});
document.getElementById("btn-sample-item")?.addEventListener("click", () => {
  codeInput.value = SAMPLES.items;
});
document.getElementById("btn-sample-item-action")?.addEventListener("click", () => {
  codeInput.value = SAMPLES.itemAction;
});
document.getElementById("btn-sample-ik")?.addEventListener("click", () => {
  codeInput.value = SAMPLES.ik;
});

// --- 命令リファレンス -------------------------------------------------------
const REFERENCE = [
  {
    group: "部位指定用コード一覧",
    items: [
      { code: "BODY または 体", desc: "体全体（胴体）" },
      { code: "LUA または 左上腕", desc: "左の二の腕" },
      { code: "LLA または 左前腕", desc: "左の肘から先" },
      { code: "RUA または 右上腕", desc: "右の二の腕" },
      { code: "RLA または 右前腕", desc: "右の肘から先" },
      { code: "LUL または 左上腿", desc: "左の太もも" },
      { code: "LLL または 左下腿", desc: "左の膝から下" },
      { code: "RUL または 右上腿", desc: "右の太もも" },
      { code: "RLL または 右下腿", desc: "右の膝から下" },
    ],
  },
  {
    group: "ピクトアニメーション命令",
    items: [
      { code: "R 部位 角度", desc: "指定した部位を瞬時に回転させる（例: R 左上腕 -90）" },
      { code: "RW 部位 角度 秒", desc: "指定秒数をかけて部位を回転させる（アニメーション）" },
      { code: "M x y", desc: "体全体を瞬時に平行移動する" },
      { code: "MW x y 秒", desc: "指定秒数をかけて体全体を平行移動する" },
    ],
  },
  {
    group: "ピクトグラフィックス命令",
    items: [
      { code: "PEN DOWN", desc: "ペンを下げて移動の軌跡を描き始める" },
      { code: "PEN UP", desc: "ペンを上げて描画を止める" },
      { code: "PEN COLOR \"#色\"", desc: "描画する線の色を変更する" },
    ],
  },
  {
    group: "共通命令",
    items: [
      { code: "REPEAT n ... END", desc: "n回繰り返す" },
      { code: "IF [式] ... END", desc: "式が真のときだけ実行する" },
      { code: "LET 変数 値", desc: "変数に値を代入する" },
      { code: "WAIT 秒", desc: "指定秒数待機する" },
      { code: "SP \"文字列\"", desc: "吹き出しでセリフを表示する" },
    ],
  },
  {
    group: "感情表現命令",
    emotion: true,
    items: [
      { code: "EMOTION 喜び [秒]", desc: "喜びの表情・ポーズ・色オーラに遷移する" },
      { code: "EMOTION 悲しみ [秒]", desc: "悲しみの表情・ポーズ・色オーラに遷移する" },
      { code: "EMOTION 怒り [秒]", desc: "怒りの表情・ポーズ・色オーラに遷移する" },
      { code: "EMOTION 驚き [秒]", desc: "驚きの表情・ポーズ・色オーラに遷移する" },
      { code: "EMOTION 普通 [秒]", desc: "通常の表情・色に戻す" },
    ],
  },
  {
    group: "アイテム操作命令",
    items: [
      { code: "ITEM 種類 x y [倍率]", desc: "指定座標にアイテムを配置（リンゴ, 星, ハート, 剣, ボール）" },
      { code: "ITEM CLEAR", desc: "配置したアイテムをすべて消去する" },
      { code: "IM 種類 x y", desc: "指定したアイテムを瞬時に平行移動する" },
      { code: "IMW 種類 x y 秒", desc: "指定秒数をかけてアイテムを平行移動する" },
    ],
  },
  {
    group: "座標指定（IK）命令",
    items: [
      { code: "IK 部位 x y", desc: "指定した手足を座標(x,y)に瞬時に移動させる（部位: 左腕, 右腕, 左脚, 右脚）" },
      { code: "IKW 部位 x y 秒", desc: "指定秒数をかけて手足を座標(x,y)に移動させる" },
    ],
  },
];

function buildReference() {
  referenceContent.innerHTML = "";
  REFERENCE.forEach((group) => {
    const wrap = document.createElement("div");
    wrap.className = "ref-group";
    const h4 = document.createElement("h4");
    h4.textContent = group.group;
    wrap.appendChild(h4);
    group.items.forEach((item) => {
      const div = document.createElement("div");
      div.className = "ref-item" + (group.emotion ? " emotion-ref" : "");
      div.innerHTML = `${escapeHtml(item.code)}<span class="desc">${escapeHtml(item.desc)}</span>`;
      div.addEventListener("click", () => insertAtCursor(item.code.replace(/\[式\]/, "[X >= 5]").replace(/\[秒\]/, "0.8") + "\n"));
      wrap.appendChild(div);
    });
    referenceContent.appendChild(wrap);
  });
}
buildReference();

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

codeInput.value = SAMPLES.emotion;
codeInput?.addEventListener("input", saveCurrentChallengeProgress);

// --- デフォルト問題の定義 ----------------------------------------------------
const DEFAULT_CHALLENGES = [
  {
    id: "Q-001",
    qid: "Q-001",
    title: "喜びの表情にしよう",
    text: "EMOTION命令を使って、ピクトグラムを喜びの状態にしてください。",
    hint: "感情の変更には EMOTION [感情名] [秒数] を使います（JOY を指定）。",
    sample: `// 問題1: 喜びの表情にしよう
EMOTION JOY 0`,
    kind: "joy",
    check: ({ state, code }) => state.emotion === "JOY" || /EMOTION\s+(JOY|喜び|よろこび)/i.test(code),
    success: "正解です。喜びの感情にできています。",
    failure: "まだ喜びになっていません。EMOTION JOY を使ってみましょう。",
  },
  {
    id: "Q-002",
    qid: "Q-002",
    title: "セリフを表示しよう",
    text: "SP命令を使って、ピクトグラムにひとこと話させてください。",
    hint: "セリフの表示には SP \"文字列\" を使います。",
    sample: `// 問題2: セリフを表示しよう
SP "こんにちは"`,
    kind: "speech",
    check: ({ code }) => /(^|\n)\s*SP\s+"/i.test(code),
    success: "正解です。吹き出しを表示できています。",
    failure: "SP \"文字\" の形でセリフを書いてみましょう。",
  },
  {
    id: "Q-003",
    qid: "Q-003",
    title: "線で三角形を描こう",
    text: "ペンを下ろして、移動とBODY回転を使い、三角形を描いてください。",
    hint: "3回の繰り返しには REPEAT 3 ... END を使います。線の描画開始には PEN DOWN、終了には PEN UP を使います。部位の回転には R 部位 角度 を使います（BODY 120）。",
    sample: `// 問題3: 線で三角形を描こう
PEN DOWN
REPEAT 3
  MW 60 0 0.4
  R BODY 120
END
PEN UP`,
    kind: "triangle",
    check: ({ code, stats }) =>
      /PEN\s+DOWN/i.test(code) &&
      /R\s+BODY\s+120/i.test(code) &&
      (stats.lineDrawCount >= 3 || /REPEAT\s+3/i.test(code)),
    success: "正解です。三角形を描くための命令が使えています。",
    failure: "PEN DOWN、3回の移動、R BODY 120 が入っているか確認しましょう。",
  },
];

const CHALLENGES = DEFAULT_CHALLENGES.map(c => ({ ...c }));

let currentChallengeIndex = 0;
const challengeTrialCounts = {}; // 問題ごとの実行試行回数 { "1_タイトル": 回数 }
const challengeProgress = {}; // 問題ごとの判定・入力状態（同一セッション内で保持）
const sessionHistory = {
  solvedMap: new Map(), // key=qid or id
  createdList: []       // { qid, title, difficulty, createdAt }
};
let practiceMode = "default"; // default | community
let practiceDifficulty = null;
let defaultPracticeSnapshot = null;
let defaultPracticeIndex = 0;
const LEARNING_STATE_STORAGE_KEY = "pictocode_learning_state_v1";

const DIFFICULTY_LABELS = { "1": "初級", "2": "中級", "3": "上級" };

function challengeProgressKey(challenge, index) {
  if (!challenge) return `idx_${index}`;
  if (challenge.id) return `${practiceMode}:${challenge.id}`;
  return `${practiceMode}:${index}:${challenge.title || "untitled"}`;
}

function currentResultStatus() {
  if (!challengeResult) return "";
  if (challengeResult.classList.contains("pass")) return "pass";
  if (challengeResult.classList.contains("fail")) return "fail";
  return "";
}

// 復元が終わるまでは保存しない。
// 起動直後の描画で空の状態を保存してしまい、前回のデータを上書きして消していたため。
let learningStateReady = false;

function persistLearningState() {
  if (!learningStateReady) return;
  const state = {
    practiceMode,
    practiceDifficulty,
    currentChallengeIndex,
    defaultPracticeIndex,
    challengeProgress,
    challengeTrialCounts,
    solvedHistory: Array.from(sessionHistory.solvedMap.values()),
    createdList: sessionHistory.createdList,
    communityChallenges: practiceMode === "community" ? CHALLENGES : null,
  };
  try {
    localStorage.setItem(LEARNING_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch (_) {}
}

function restoreLearningState() {
  let state = null;
  try {
    state = JSON.parse(localStorage.getItem(LEARNING_STATE_STORAGE_KEY) || "null");
  } catch (_) {}
  if (!state || typeof state !== "object") return;

  if (state.challengeProgress && typeof state.challengeProgress === "object") {
    Object.assign(challengeProgress, state.challengeProgress);
  }
  if (state.challengeTrialCounts && typeof state.challengeTrialCounts === "object") {
    Object.assign(challengeTrialCounts, state.challengeTrialCounts);
  }
  if (Array.isArray(state.solvedHistory)) {
    state.solvedHistory.forEach((item) => {
      if (item?.qid) sessionHistory.solvedMap.set(item.qid, item);
    });
  }
  if (Array.isArray(state.createdList)) {
    sessionHistory.createdList.push(...state.createdList);
  }

  if (state.practiceMode === "community" && Array.isArray(state.communityChallenges) && state.communityChallenges.length > 0) {
    defaultPracticeSnapshot = CHALLENGES.map((challenge) => ({ ...challenge }));
    defaultPracticeIndex = Number.isInteger(state.defaultPracticeIndex) ? state.defaultPracticeIndex : 0;
    practiceMode = "community";
    practiceDifficulty = state.practiceDifficulty || null;
    CHALLENGES.splice(0, CHALLENGES.length, ...state.communityChallenges);
  }

  const savedIndex = Number.isInteger(state.currentChallengeIndex) ? state.currentChallengeIndex : 0;
  currentChallengeIndex = Math.max(0, Math.min(savedIndex, CHALLENGES.length - 1));
}

function saveCurrentChallengeProgress() {
  const challenge = CHALLENGES[currentChallengeIndex];
  if (!challenge) return;
  const key = challengeProgressKey(challenge, currentChallengeIndex);
  challengeProgress[key] = {
    resultText: challengeResult?.textContent || "未実行",
    resultStatus: currentResultStatus(),
    code: codeInput?.value ?? "",
    hintShown: !!(challengeHint && !challengeHint.hidden),
    giveupShown: !!(challengeGiveup && !challengeGiveup.hidden),
  };
  persistLearningState();
}

function applySavedChallengeProgress(challenge) {
  const key = challengeProgressKey(challenge, currentChallengeIndex);
  const saved = challengeProgress[key];
  if (!saved) {
    setChallengeResult("未実行");
    if (challengeHint) challengeHint.hidden = true;
    if (btnChallengeHint) btnChallengeHint.textContent = "💡 ヒント";
    if (challengeGiveup) challengeGiveup.hidden = true;
    if (btnChallengeGiveup) btnChallengeGiveup.textContent = "🏳️ ギブアップ";
    return;
  }

  setChallengeResult(saved.resultText || "未実行", saved.resultStatus || "");
  if (codeInput) codeInput.value = saved.code || "";
  if (challengeHint) challengeHint.hidden = !saved.hintShown;
  if (btnChallengeHint) btnChallengeHint.textContent = saved.hintShown ? "ヒント非表示" : "💡 ヒント";
  if (challengeGiveup) {
    challengeGiveup.hidden = !saved.giveupShown;
    if (saved.giveupShown && challengeGiveupCode) {
      challengeGiveupCode.textContent = challenge.sample || "// 正解コードが登録されていません";
    }
  }
  if (btnChallengeGiveup) btnChallengeGiveup.textContent = saved.giveupShown ? "正解を隠す" : "🏳️ ギブアップ";
}

function updatePracticeModeUI() {
  const badge = document.getElementById("challenge-badge");
  const exitBtn = document.getElementById("btn-exit-community");
  if (practiceMode === "community") {
    const label = DIFFICULTY_LABELS[practiceDifficulty] || "";
    if (badge) badge.textContent = `🧩 みんなの問題${label ? ` · ${label}` : ""}`;
    if (exitBtn) exitBtn.hidden = false;
  } else {
    if (badge) badge.textContent = "🎯 課題";
    if (exitBtn) exitBtn.hidden = true;
  }
}

function setChallengeResult(text, status = "") {
  if (!challengeResult) return;
  challengeResult.textContent = text;
  challengeResult.classList.toggle("pass", status === "pass");
  challengeResult.classList.toggle("fail", status === "fail");
}

function recordCurrentChallengeToHistory() {
  const challenge = CHALLENGES[currentChallengeIndex];
  if (!challenge) return;
  const qid = challenge.qid || challenge.id || `Q-${currentChallengeIndex + 1}`;
  const diffLabel = DIFFICULTY_LABELS[challenge.difficulty || detectQuestionDifficulty(challenge)] || "通常";

  const saved = challengeProgress[challengeProgressKey(challenge, currentChallengeIndex)];
  const resText = saved?.resultText || challengeResult?.textContent || "未実行";
  const resStatus = saved?.resultStatus || currentResultStatus() || "";

  sessionHistory.solvedMap.set(qid, {
    qid: qid,
    title: challenge.title || `問題 ${currentChallengeIndex + 1}`,
    diffLabel: diffLabel,
    resultText: resText,
    resultStatus: resStatus,
    challenge: { ...challenge },
    setIndex: currentChallengeIndex,
    practiceMode: practiceMode,
  });
  persistLearningState();
}

function renderChallenge() {
  const challenge = CHALLENGES[currentChallengeIndex];
  if (!challenge || !challengeTitle) return;

  const qid = challenge.qid || challenge.id || `Q-${currentChallengeIndex + 1}`;
  const qidBadge = document.getElementById("challenge-qid-badge");
  if (qidBadge) {
    qidBadge.textContent = `ID: ${qid}`;
    qidBadge.title = `問題の固定ID: ${qid}`;
  }

  challengeCount.textContent = `問題 ${currentChallengeIndex + 1}/${CHALLENGES.length}`;
  challengeTitle.textContent = challenge.title;
  challengeText.textContent = challenge.text;
  challengeHint.textContent = challenge.hint;
  btnChallengePrev.disabled = currentChallengeIndex === 0;
  btnChallengeNext.disabled = currentChallengeIndex === CHALLENGES.length - 1;
  updatePracticeModeUI();
  applySavedChallengeProgress(challenge);
  recordCurrentChallengeToHistory();
}

function normalizeSpeech(text) {
  if (text === undefined || text === null) return "";
  return String(text)
    .replace(/^["'「『]+|["'」』]+$/g, "") // 前後のクォートや鉤括弧除去
    .replace(/[\s\u3000]/g, "")           // 空白文字除去
    .replace(/[！!？?。、,.・]/g, "")     // 句読点・感嘆符の軽微な差異を許容
    .toLowerCase();
}

function matchTraceItem(tItem, uItem) {
  if (tItem.type !== uItem.type) return false;
  if (tItem.type === "ROTATE") {
    return tItem.part === uItem.part;
  }
  if (tItem.type === "MOVE") {
    // 移動の方向（正負）が一致しているかを検証（右→上 などの順序違いを正しく判定）
    const signXMatches = Math.sign(tItem.x || 0) === Math.sign(uItem.x || 0);
    const signYMatches = Math.sign(tItem.y || 0) === Math.sign(uItem.y || 0);
    return signXMatches && signYMatches;
  }
  if (tItem.type === "SPEAK") {
    if (tItem.text !== undefined && uItem.text !== undefined) {
      return normalizeSpeech(tItem.text) === normalizeSpeech(uItem.text);
    }
    return true;
  }
  if (tItem.type === "EMOTION") {
    return tItem.emotion === uItem.emotion;
  }
  if (tItem.type === "PEN") {
    return tItem.action === uItem.action;
  }
  if (tItem.type === "ITEM") {
    return tItem.item === uItem.item;
  }
  if (tItem.type === "ITEM_MOVE") {
    const signX = Math.sign(tItem.dx || 0) === Math.sign(uItem.dx || 0);
    const signY = Math.sign(tItem.dy || 0) === Math.sign(uItem.dy || 0);
    return (!tItem.item || tItem.item === uItem.item) && signX && signY;
  }
  return true;
}

function checkTraceMatch(targetTrace, userTrace) {
  if (!targetTrace || targetTrace.length === 0) return true;
  if (!userTrace || userTrace.length === 0) return false;

  // 模範解答内の「最後の PEN UP」のインデックスを取得（末尾のPEN UPは任意とする）
  const lastPenUpIdx = targetTrace.reduce(
    (last, item, idx) => (item.type === "PEN" && item.action === "UP" ? idx : last),
    -1
  );

  let uIdx = 0;
  for (let tIdx = 0; tIdx < targetTrace.length; tIdx++) {
    const tItem = targetTrace[tIdx];

    // 描き終わりの PEN UP は、ユーザー側になくても手順一致とみなす
    if (tIdx === lastPenUpIdx) {
      const userHasPenUp = userTrace.some((u) => u.type === "PEN" && u.action === "UP");
      if (!userHasPenUp) {
        continue;
      }
    }

    let found = false;
    for (let i = uIdx; i < userTrace.length; i++) {
      const uItem = userTrace[i];
      if (matchTraceItem(tItem, uItem)) {
        found = true;
        uIdx = i + 1;
        break;
      }
    }

    if (!found) return false;
  }
  return true;
}

function diagnoseFailureReason({ challenge, rawUserCode, currentState, targetState, userTrace }) {
  const hints = [];

  if (challenge.kind === "joy" && currentState.emotion !== "JOY") {
    hints.push("ピクトグラムの感情が「喜び（JOY）」になっていません。EMOTION JOY を使ってみましょう。");
  } else if (challenge.kind === "sad" && currentState.emotion !== "SAD") {
    hints.push("ピクトグラムの感情が「悲しみ（SAD）」になっていません。EMOTION SAD を使ってみましょう。");
  } else if (challenge.kind === "angry" && currentState.emotion !== "ANGRY") {
    hints.push("ピクトグラムの感情が「怒り（ANGRY）」になっていません。EMOTION ANGRY を使ってみましょう。");
  } else if (challenge.kind === "surprise" && currentState.emotion !== "SURPRISE") {
    hints.push("ピクトグラムの感情が「驚き（SURPRISE）」になっていません。EMOTION SURPRISE を使ってみましょう。");
  } else if (challenge.kind === "speech" && !/(^|\n)\s*SP\s+"/i.test(rawUserCode)) {
    hints.push("セリフ（吹き出し）が表示されていません。SP \"セリフ\" を指定してみましょう。");
  }

  if (targetState) {
    if (targetState.emotion && currentState.emotion !== targetState.emotion) {
      const emoMap = { JOY: "喜び", SAD: "悲しみ", ANGRY: "怒り", SURPRISE: "驚き", NORMAL: "普通" };
      hints.push(`感情が目標（${emoMap[targetState.emotion] || targetState.emotion}）になっていません。EMOTION命令を確認しましょう。`);
    }

    if (targetState.trace && targetState.trace.length > 0) {
      // 感情とセリフの順序違いのチェック
      const uTrace = userTrace || [];
      const tEmoIdx = targetState.trace.findIndex((t) => t.type === "EMOTION");
      const tSpkIdx = targetState.trace.findIndex((t) => t.type === "SPEAK");
      const uEmoIdx = uTrace.findIndex((u) => u.type === "EMOTION");
      const uSpkIdx = uTrace.findIndex((u) => u.type === "SPEAK");
      if (tEmoIdx >= 0 && tSpkIdx >= 0 && uEmoIdx >= 0 && uSpkIdx >= 0) {
        if (tEmoIdx < tSpkIdx && uEmoIdx > uSpkIdx) {
          hints.push("命令の順番が違います。セリフを言う前に感情（EMOTION）を変えてみましょう。");
        } else if (tEmoIdx > tSpkIdx && uEmoIdx < uSpkIdx) {
          hints.push("命令の順番が違います。感情を変える前にセリフ（SP）を表示してみましょう。");
        }
      }

      const targetHasMove = targetState.trace.some((t) => t.type === "MOVE");
      const userHasMove = /M\s|MW\s/i.test(rawUserCode);
      if (targetHasMove && !userHasMove) {
        hints.push("途中の移動（M / MW命令）が実行されていません。ピクトグラムを移動させてみましょう。");
      }

      const targetHasRotate = targetState.trace.some((t) => t.type === "ROTATE");
      const userHasRotate = /R\s|RW\s/i.test(rawUserCode);
      if (targetHasRotate && !userHasRotate) {
        hints.push("部位の回転（R / RW命令）が実行されていません。身体を回転させてみましょう。");
      }

      const targetSpeaks = targetState.trace.filter((t) => t.type === "SPEAK");
      const userHasSpeak = /(^|\n)\s*SP\s+"/i.test(rawUserCode);
      if (targetSpeaks.length > 0) {
        if (!userHasSpeak) {
          hints.push("セリフ（吹き出し）が表示されていません。SP \"セリフ\" を指定してみましょう。");
        } else {
          const expectedSpeaks = targetSpeaks.map((s) => `「${s.text}」`).join("、");
          hints.push(`セリフの内容が目標と合っているか確認してください。（目標: ${expectedSpeaks}）`);
        }
      }
    }

    if (targetState.pose && currentState.pose) {
      const diffParts = [];
      const partNamesJp = {
        BODY: "体(BODY)",
        LUA: "左腕・左上腕(LUA)",
        LLA: "左ひじ・左前腕(LLA)",
        RUA: "右腕・右上腕(RUA)",
        RLA: "右ひじ・右前腕(RLA)",
        LUL: "左脚・左上腿(LUL)",
        LLL: "左ひざ・左下腿(LLL)",
        RUL: "右脚・右上腿(RUL)",
        RLL: "右ひざ・右下腿(RLL)",
      };
      for (const part of Object.keys(partNamesJp)) {
        const uAngle = currentState.pose[part] || 0;
        const tAngle = targetState.pose[part] || 0;
        if (Math.abs(uAngle - tAngle) >= 1) {
          diffParts.push(partNamesJp[part]);
        }
      }
      if (diffParts.length > 0) {
        hints.push(`ピクトグラムのポーズ（角度）が目標と違います。特に 【${diffParts.slice(0, 3).join("、")}】 の角度を確認してみましょう。`);
      }
    }
  }

  if (hints.length === 0) {
    return challenge.failure || "目標の動作やコード内容と一致していません。命令の種類や順序をもう一度確認してみましょう。";
  }
  return `💡 ヒント:\n・` + hints.join("\n・");
}

async function evaluateCurrentChallenge() {
  const challenge = CHALLENGES[currentChallengeIndex];
  if (!challenge) return;

  // 実行時エラーまたは構文エラーが発生している場合は無条件で不合格
  if (interpreter.lastError) {
    setChallengeResult("もう少し", "fail");
    saveCurrentChallengeProgress();
    appendConsole(`⚠️ プログラム実行中にエラーが発生したため不合格となります: ${interpreter.lastError}`, "warn");
    recordCurrentChallengeToHistory();
    return;
  }

  let passed = false;
  const rawUserCode = codeInput.value || "";
  const normUserCode = normalizeCode(rawUserCode).replace(/\s+/g, "");

  // 正解サンプルコードが存在する場合、非同期なしシミュレーションで目標の最終状態・トレースを算出
  let targetState = null;
  let normSampleCode = "";
  if (challenge.sample) {
    try {
      targetState = await Interpreter.simulate(challenge.sample);
    } catch (e) {}
    normSampleCode = normalizeCode(challenge.sample).replace(/\s+/g, "");
  }

  // ユーザーコードのシミュレーション（エラー検出含む）
  let userSim = null;
  let userSimError = null;
  try {
    userSim = await Interpreter.simulate(rawUserCode);
  } catch (e) {
    userSimError = e;
  }

  if (userSimError) {
    setChallengeResult("もう少し", "fail");
    saveCurrentChallengeProgress();
    appendConsole(`⚠️ プログラムに構文・実行エラーが含まれています: ${userSimError.message}`, "warn");
    recordCurrentChallengeToHistory();
    return;
  }

  const userTrace = userSim ? userSim.trace : (interpreter.executionTrace || []);

  // 1. ポーズ（回転角度）と感情、アイテム、移動の状態一致チェック
  let isStateMatched = false;
  if (targetState && currentState.pose) {
    // 模範解答に PEN UP があり、ユーザーが PEN UP していない場合は BODY角度の差を許容
    const targetHasPenUp = targetState.trace && targetState.trace.some((t) => t.type === "PEN" && t.action === "UP");
    const userHasPenUp = userTrace.some((u) => u.type === "PEN" && u.action === "UP");
    const ignoreBodyAngle = targetHasPenUp && !userHasPenUp;

    const poseKeys = ["BODY", "LUA", "LLA", "RUA", "RLA", "LUL", "LLL", "RUL", "RLL"];
    const isPoseEqual = poseKeys.every((key) => {
      if (key === "BODY" && ignoreBodyAngle) return true;
      const uAngle = currentState.pose[key] || 0;
      const tAngle = targetState.pose[key] || 0;
      return Math.abs(uAngle - tAngle) < 1; // 誤差1度未満
    });
    const isEmotionEqual = !targetState.emotion || currentState.emotion === targetState.emotion;

    // アイテムの一致チェック
    let isItemsMatched = true;
    if (targetState.items && targetState.items.length > 0) {
      const currentItems = currentState.items || [];
      if (currentItems.length !== targetState.items.length) {
        isItemsMatched = false;
      } else {
        isItemsMatched = targetState.items.every((tItem) => {
          return currentItems.some((uItem) => {
            return uItem.type === tItem.type && Math.abs(uItem.x - tItem.x) < 5 && Math.abs(uItem.y - tItem.y) < 5;
          });
        });
      }
    }

    // 移動(M/MW)の一致チェック
    let isMoveMatched = true;
    const tX = targetState.pose.x || 0;
    const tY = targetState.pose.y || 0;
    const uX = currentState.pose.x || 0;
    const uY = currentState.pose.y || 0;
    if (Math.abs(tX - uX) >= 5 || Math.abs(tY - uY) >= 5) {
      isMoveMatched = false;
    }

    isStateMatched = isPoseEqual && isEmotionEqual && isItemsMatched && isMoveMatched;
  }

  // 2. 動作ステップ（トレース）の一致チェック（途中の動作スキップを防止）
  let isTraceMatched = false;
  if (targetState && targetState.trace && targetState.trace.length > 0) {
    isTraceMatched = checkTraceMatch(targetState.trace, userTrace);
  } else {
    isTraceMatched = true;
  }

  // 3. 表記ゆれ統一（「体」→「BODY」など）後のコード比較チェック
  let isCodeMatched = false;
  if (normSampleCode.length > 0) {
    isCodeMatched = normUserCode.includes(normSampleCode);
  }

  // すべての問題で総合自動判定（最終状態一致＋動作手順トレース一致、または正規化コード一致）
  if (normSampleCode.length > 0) {
    passed = (isStateMatched && isTraceMatched) || isCodeMatched;
  } else {
    passed = true;
  }

  setChallengeResult(passed ? "できました" : "もう少し", passed ? "pass" : "fail");
  saveCurrentChallengeProgress();
  if (passed) {
    appendConsole(challenge.success || "正解です！お見事です。", "ok");
    // 教育的アドバイス: 模範解答にPEN UPがあるが、ユーザーコードにない場合
    if (targetState && targetState.trace) {
      const targetHasPenUp = targetState.trace.some((t) => t.type === "PEN" && t.action === "UP");
      const userHasPenUp = userTrace.some((u) => u.type === "PEN" && u.action === "UP");
      if (targetHasPenUp && !userHasPenUp) {
        appendConsole("💡 アドバイス: プログラムの最後に「PEN UP」を入れてペンを上げておくと、ピクトグラムが正面を向いてより綺麗な仕上がりになりますよ！", "info");
      }
    }
  } else {
    const feedbackMsg = diagnoseFailureReason({ challenge, rawUserCode, currentState, targetState, userTrace });
    appendConsole(feedbackMsg, "warn");
  }

  // 同一問題に対する試行回数をカウント＆記録
  const qNumber = currentChallengeIndex + 1;
  const qKey = challenge.title ? `${qNumber}_${challenge.title}` : `q_${qNumber}`;
  challengeTrialCounts[qKey] = (challengeTrialCounts[qKey] || 0) + 1;
  const trialCount = challengeTrialCounts[qKey];

  // 履歴の判定状態を更新
  const qid = challenge.qid || challenge.id || `Q-${qNumber}`;
  const historyItem = sessionHistory.solvedMap.get(qid);
  if (historyItem) {
    historyItem.resultText = passed ? "できました！" : "もう少し！";
    historyItem.resultStatus = passed ? "pass" : "fail";
    sessionHistory.solvedMap.set(qid, historyItem);
  }
  persistLearningState();

  sendChallengeLog({
    questionNumber: qNumber,
    questionTitle: `[${qid}] ${challenge.title || `問題 ${qNumber}`}`,
    trialCount: trialCount,
    result: passed ? "正解" : "不正解",
    code: rawUserCode,
  });
}

btnChallengePrev?.addEventListener("click", () => {
  saveCurrentChallengeProgress();
  currentChallengeIndex = Math.max(0, currentChallengeIndex - 1);
  renderChallenge();
  if (challengeAdminModal.classList.contains("active") && isAdminMode) openChallengeEditor();
});

btnChallengeNext?.addEventListener("click", () => {
  saveCurrentChallengeProgress();
  currentChallengeIndex = Math.min(CHALLENGES.length - 1, currentChallengeIndex + 1);
  renderChallenge();
  if (challengeAdminModal.classList.contains("active") && isAdminMode) openChallengeEditor();
});

btnChallengeHint?.addEventListener("click", () => {
  challengeHint.hidden = !challengeHint.hidden;
  btnChallengeHint.textContent = challengeHint.hidden ? "💡 ヒント" : "ヒント非表示";
});

const btnChallengeToggle = document.getElementById("btn-challenge-toggle");
const challengeBody = document.getElementById("challenge-body");
btnChallengeToggle?.addEventListener("click", () => {
  if (!challengeBody) return;
  const isHidden = challengeBody.style.display === "none";
  challengeBody.style.display = isHidden ? "" : "none";
  btnChallengeToggle.textContent = isHidden ? "▲ 折りたたむ" : "▼ 課題を表示";
});

btnChallengeGiveup?.addEventListener("click", () => {
  if (!challengeGiveup) return;
  if (!challengeGiveup.hidden) {
    challengeGiveup.hidden = true;
    btnChallengeGiveup.textContent = "🏳️ ギブアップ";
    return;
  }
  const ok = window.confirm("ギブアップして正解コード例を表示しますか？\n（いつでも確認・復習できます）");
  if (!ok) return;

  const challenge = CHALLENGES[currentChallengeIndex];
  const sampleCode = challenge?.sample || "// 正解コードが登録されていません";
  if (challengeGiveupCode) {
    challengeGiveupCode.textContent = sampleCode;
  }
  challengeGiveup.hidden = false;
  btnChallengeGiveup.textContent = "正解を隠す";
  appendConsole(`🏳️ 問題「${challenge?.title || ""}」をギブアップしました。正解コード例を確認してみましょう。`, "info");
  saveCurrentChallengeProgress();

  // ギブアップ時のアダプティブ調整（次の問題を同等またはやさしい問題に調整）
  adaptOnGiveup();

  // ギブアップログ送信
  const qNumber = currentChallengeIndex + 1;
  const qKey = challenge?.title ? `${qNumber}_${challenge.title}` : `q_${qNumber}`;
  const trialCount = challengeTrialCounts[qKey] || 0;
  sendChallengeLog({
    questionNumber: qNumber,
    questionTitle: challenge?.title || `問題 ${qNumber}`,
    trialCount: trialCount,
    result: "ギブアップ",
    code: codeInput.value || "",
  });
});

btnChallengeGiveupCopy?.addEventListener("click", () => {
  const challenge = CHALLENGES[currentChallengeIndex];
  if (!challenge || !challenge.sample) {
    appendConsole("正解コードが登録されていません。", "warn");
    return;
  }
  codeInput.value = challenge.sample;
  codeInput.focus();
  appendConsole("📋 正解コードをエディタに読み込みました。「実行 ▶」を押して動作を確認してみましょう！", "ok");
});

renderChallenge();

// --- 問題編集（管理者モード） -----------------------------------------------
// 合言葉で管理者モードを解除し、問題を自由に編集・保存できる。
// 保存先はサーバーの questions.json → 全ユーザーに一括反映される。

function applyChallengesData(data) {
  if (!Array.isArray(data) || data.length === 0) return false;
  CHALLENGES.length = 0;
  data.forEach((s, i) => {
    const def = DEFAULT_CHALLENGES[i];
    CHALLENGES.push({
      id: s.id || (def ? def.id : `Q-00${i + 1}`),
      qid: s.qid || s.id || (def ? def.qid : `Q-00${i + 1}`),
      title: s.title || (def ? def.title : `問題 ${i + 1}`),
      text: s.text || (def ? def.text : ""),
      hint: s.hint || (def ? def.hint : ""),
      sample: s.sample || (def ? def.sample : ""),
      kind: s.kind || (def ? def.kind : "any"),
      check: def ? def.check : undefined,
      success: def ? def.success : undefined,
      failure: def ? def.failure : undefined,
    });
  });
  return true;
}

// 起動時に問題を読み込む。GAS → ローカルサーバー → localStorage の順にフォールバック
async function loadChallengesFromStorage() {
  // 1. GASから読み込み試み
  try {
    const res = await fetch(GAS_URL + "?action=getChallenges");
    if (res.ok) {
      const data = await res.json();
      if (applyChallengesData(data)) return;
    }
  } catch (e) { /* GAS失敗は無視 */ }

  // 2. ローカルサーバー/静的ファイルから読み込み試み
  try {
    const res = await fetch("/questions.json?t=" + new Date().getTime());
    if (res.ok) {
      const data = await res.json();
      if (applyChallengesData(data)) return;
    }
  } catch (e) { /* ローカルサーバー失敗は無視 */ }
}

// 問題を保存。GASとローカルサーバーの両方に送る
async function saveChallengesToStorage() {
  const data = CHALLENGES.map(c => ({
    title: c.title, text: c.text, hint: c.hint, sample: c.sample, kind: c.kind || "any",
  }));
  const payload = JSON.stringify({ action: "saveChallenges", challenges: data });

  // GASに保存（no-corsなのでレスポンスは読めないがサーバー側に保存される）
  fetch(GAS_URL, {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain" },
    body: payload,
  }).catch(() => {});

  // ローカルサーバーにも保存試み
  try {
    const res = await fetch("/api/challenges", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (res.ok) return; // ローカル保存成功
  } catch (e) { /* ローカルサーバーがない場合 */ }

  // netlify環境ではローカルサーバーがないのでGASのno-cors送信のみになる。
  // GAS側で saveChallenges アクションを実装する必要がある。
}

function openChallengeEditor() {
  const modalTitle = document.getElementById("admin-modal-title");
  const tabsBar = document.getElementById("admin-tabs-bar");

  if (isCreateMode) {
    if (modalTitle) modalTitle.textContent = "✨ 問題の作成";
    if (tabsBar) tabsBar.style.display = "none"; // 一般作成時はタブを非表示

    challengeEditTitle.value  = "";
    challengeEditText.value   = "";
    challengeEditHint.value   = "";
    challengeEditSample.value = "";
    if (challengeEditKind) challengeEditKind.value = "contains_code";
    btnChallengeSave.style.display = "none";
    btnChallengeReset.style.display = "none";
    if (btnChallengeDelete) btnChallengeDelete.style.display = "none";
    btnChallengeAdd.style.display = "";
    btnChallengeSubmit.textContent = "問題を生成";
  } else if (isAdminMode) {
    if (modalTitle) modalTitle.textContent = "🛠️ 管理者メニュー";
    if (tabsBar) tabsBar.style.display = ""; // 管理者ログイン時のみタブを表示

    const c = CHALLENGES[currentChallengeIndex];
    if (c) {
      challengeEditTitle.value  = c.title || "";
      challengeEditText.value   = c.text || "";
      challengeEditHint.value   = c.hint || "";
      challengeEditSample.value = c.sample || "";
      if (challengeEditKind) challengeEditKind.value = c.kind || "contains_code";
    }
    btnChallengeSave.style.display = "";
    btnChallengeReset.style.display = "";
    if (btnChallengeDelete) btnChallengeDelete.style.display = "";
    btnChallengeAdd.style.display = "";
    btnChallengeAdmin.textContent = "🔓 編集中";
  }
  // 常に「作成・編集」タブをアクティブにして開く
  adminTabs.forEach(t => t.classList.toggle("active", t.dataset.adminTab === "tab-editor"));
  adminTabPanes.forEach(p => p.classList.toggle("active", p.id === "tab-editor"));
  challengeAdminModal.classList.add("active");
}

function closeChallengeEditor() {
  challengeAdminModal.classList.remove("active");
  if (isCreateMode) {
    btnChallengeSubmit.textContent = "問題を生成";
    isCreateMode = false;
  }
  if (isAdminMode) {
    btnChallengeAdmin.textContent = "🔒 編集ロック解除";
  }
}

btnChallengeSubmit?.addEventListener("click", () => {
  const isHidden = !challengeAdminModal.classList.contains("active");
  if (isHidden) {
    if (isAdminMode) closeChallengeEditor();
    isCreateMode = true;
    openChallengeEditor();
  } else if (isCreateMode) {
    closeChallengeEditor();
  } else if (isAdminMode) {
    closeChallengeEditor();
    isCreateMode = true;
    openChallengeEditor();
  }
});

btnChallengeAdd?.addEventListener("click", async () => {
  const newChallenge = {
    title: challengeEditTitle.value || "無題",
    text: challengeEditText.value || "",
    hint: challengeEditHint.value || "",
    sample: challengeEditSample.value || "",
    kind: "contains_code",
    difficulty: aiDifficulty?.value || "",
  };

  const originalBtnText = btnChallengeAdd.textContent;
  btnChallengeAdd.textContent = "検証中...";
  btnChallengeAdd.disabled = true;

  try {
    // 登録前のコード妥当性検証（構文解析 ＋ AI判定）
    const validation = await validateChallengeCode(newChallenge);
    if (!validation.ok) {
      alert(`⚠️ 問題コードにエラーがあるため登録できません:\n\n${validation.message}`);
      appendConsole(`問題登録を中断しました: ${validation.message}`, "error");
      return;
    }

    btnChallengeAdd.textContent = "保存中...";

    // デフォルト問題セット（CHALLENGES）には追加せず、問題バンクに蓄積する
    const res = await fetch(`${API_BASE}/api/question-bank`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newChallenge),
    });
    const result = await res.json();
    if (!res.ok || !result.success) throw new Error(result.error || "保存失敗");
    
    appendConsole(`💾 問題「${newChallenge.title}」を問題バンクに蓄積しました（バンク合計: ${result.total} 問）`, "ok");
    alert(`問題「${newChallenge.title}」を問題バンクに蓄積しました！（合計: ${result.total}問）`);

    // セッション履歴に追加
    sessionHistory.createdList.push({
      qid: result.qid || newChallenge.qid || `NEW-${sessionHistory.createdList.length + 1}`,
      title: newChallenge.title,
      difficulty: DIFFICULTY_LABELS[newChallenge.difficulty] || "通常",
      createdAt: new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    });
    persistLearningState();

    // バンクリストを更新
    if (typeof loadQuestionBank === "function") {
      loadQuestionBank();
    }

    closeChallengeEditor();
  } catch (e) {
    appendConsole(`問題バンクへの保存に失敗しました: ${e.message}`, "error");
    alert(`保存に失敗しました: ${e.message}`);
  } finally {
    btnChallengeAdd.textContent = originalBtnText;
    btnChallengeAdd.disabled = false;
  }
});

btnAIGenerate?.addEventListener("click", async () => {
  const originalText = btnAIGenerate.textContent;
  btnAIGenerate.textContent = "⏳ AIが作成中...";
  btnAIGenerate.disabled = true;

  try {
    const diff = aiDifficulty.value;
    const conditionVal = aiCondition?.value?.trim() || "";
    // ローカル server.js へ条件も含めてリクエスト
    let data = null;
    try {
      const url = `/api/generate-challenge?difficulty=${encodeURIComponent(diff)}&condition=${encodeURIComponent(conditionVal)}`;
      const localRes = await fetch(url);
      if (localRes.ok) data = await localRes.json();
      else {
        const errBody = await localRes.json().catch(() => ({}));
        throw new Error(errBody.error || "local generate failed");
      }
    } catch (localErr) {
      const gasUrl = `${GAS_URL}?action=generateChallenge&difficulty=${encodeURIComponent(diff)}&condition=${encodeURIComponent(conditionVal)}`;
      const gasRes = await fetch(gasUrl);
      if (!gasRes.ok) throw localErr;
      data = await gasRes.json();
    }

    if (data.error) throw new Error(data.error);
    challengeEditTitle.value = data.title || "";
    challengeEditText.value = data.text || "";
    challengeEditHint.value = data.hint || "";
    challengeEditSample.value = data.sample || "";
    if (challengeEditKind) challengeEditKind.value = data.kind || "contains_code";
    appendConsole(`AIが問題を生成しました！${conditionVal ? `（条件: ${conditionVal}）` : ""}`, "ok");
  } catch (err) {
    console.error("AI Generate Error:", err);
    appendConsole("AI生成に失敗しました。.env の GEMINI_API_KEY を確認してください。", "error");
    alert(`AI生成に失敗しました: ${err.message}`);
  } finally {
    btnAIGenerate.textContent = originalText;
    btnAIGenerate.disabled = false;
  }
});

btnChallengeAdmin?.addEventListener("click", () => {
  if (isAdminMode) {
    const isHidden = !challengeAdminModal.classList.contains("active");
    if (isHidden) {
      if (isCreateMode) closeChallengeEditor();
      openChallengeEditor();
    } else if (!isCreateMode) {
      closeChallengeEditor();
    } else {
      closeChallengeEditor();
      openChallengeEditor();
    }
    return;
  }
  const input = prompt("管理者パスワードを入力してください");
  if (input === null) return;
  if (input !== ADMIN_PASSWORD) { alert("パスワードが違います"); return; }
  isAdminMode = true;
  appendConsole("管理者モードで問題を編集できます", "ok");
  if (isCreateMode) closeChallengeEditor();
  openChallengeEditor();
});

btnChallengeSave?.addEventListener("click", async () => {
  if (!isAdminMode) return;
  const c = CHALLENGES[currentChallengeIndex];
  const updatedChallenge = {
    title: challengeEditTitle.value,
    text: challengeEditText.value,
    hint: challengeEditHint.value,
    sample: challengeEditSample.value,
    kind: "contains_code",
  };

  const originalSaveText = btnChallengeSave.textContent;
  btnChallengeSave.textContent = "検証中...";
  btnChallengeSave.disabled = true;

  try {
    const validation = await validateChallengeCode(updatedChallenge);
    if (!validation.ok) {
      alert(`⚠️ 問題コードにエラーがあるため保存できません:\n\n${validation.message}`);
      appendConsole(`問題保存を中断しました: ${validation.message}`, "error");
      return;
    }

    c.title  = updatedChallenge.title;
    c.text   = updatedChallenge.text;
    c.hint   = updatedChallenge.hint;
    c.sample = updatedChallenge.sample;
    c.kind   = updatedChallenge.kind;

    await saveChallengesToStorage();
    renderChallenge();
    closeChallengeEditor(); // 保存成功時にエディタを閉じる
    appendConsole(`問題 ${currentChallengeIndex + 1} を保存しました（全ユーザーに反映）`, "ok");
  } catch (e) {
    appendConsole("保存に失敗しました。サーバーが起動しているか確認してください。", "error");
    alert(`保存に失敗しました: ${e.message}`);
  } finally {
    btnChallengeSave.textContent = originalSaveText;
    btnChallengeSave.disabled = false;
  }
});

btnChallengeReset?.addEventListener("click", async () => {
  if (!isAdminMode) return;
  const challengeNum = currentChallengeIndex + 1;
  if (!confirm(`問題 ${challengeNum} を初期状態（デフォルト内容）に戻しますか？`)) return;

  const defaultItem = DEFAULT_CHALLENGES[currentChallengeIndex];
  if (defaultItem) {
    CHALLENGES[currentChallengeIndex] = { ...defaultItem };
  } else {
    CHALLENGES[currentChallengeIndex] = {
      title: `問題 ${challengeNum}`,
      text: "",
      hint: "",
      sample: "",
      kind: "any",
    };
  }

  try {
    await saveChallengesToStorage();
    renderChallenge();
    closeChallengeEditor();
    appendConsole(`問題 ${challengeNum} をリセットしました`, "ok");
  } catch (e) {
    appendConsole("リセットに失敗しました", "error");
  }
});

btnChallengeDelete?.addEventListener("click", async () => {
  if (!isAdminMode) return;
  if (CHALLENGES.length <= 1) {
    alert("これ以上問題を削除できません。最低1つの問題が必要です。");
    return;
  }
  const challengeNum = currentChallengeIndex + 1;
  const currentTitle = CHALLENGES[currentChallengeIndex]?.title || "";
  if (!confirm(`問題 ${challengeNum}（${currentTitle}）を削除しますか？`)) return;

  CHALLENGES.splice(currentChallengeIndex, 1);
  if (currentChallengeIndex >= CHALLENGES.length) {
    currentChallengeIndex = CHALLENGES.length - 1;
  }

  try {
    await saveChallengesToStorage();
    renderChallenge();
    closeChallengeEditor();
    appendConsole(`問題 ${challengeNum} を削除しました（残 ${CHALLENGES.length} 問）`, "ok");
  } catch (e) {
    appendConsole("削除に失敗しました", "error");
  }
});

// 起動時にサーバーから問題を読み込み、再描画
loadChallengesFromStorage().catch(() => {}).then(() => {
  try {
    restoreLearningState();
  } catch (e) {
    console.warn("学習状態の復元に失敗しました:", e);
  }
  learningStateReady = true; // ここから保存を有効にする
  renderChallenge();
});

// --- 問題バンク管理（管理者用） ------------------------------------------
const KIND_LABELS = {
  contains_code: "💻 総合判定（手順・姿勢一致）",
  triangle: "📐 三角形",
  speech: "💬 セリフ",
  any: "✅ 実行OK",
};

// 問題バンク取得用ヘルパー（API取得に失敗または空の場合、同梱された静的JSONにフォールバック）
async function fetchQuestionBankData() {
  try {
    const res = await fetch(`${API_BASE}/api/question-bank`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        return data;
      }
    }
  } catch (e) {
    console.warn("API経由での問題バンク取得に失敗、静的JSONフォールバックを試行:", e);
  }

  // フォールバック: public/question_bank.json から読み込む
  try {
    const fallbackRes = await fetch("./question_bank.json");
    if (fallbackRes.ok) {
      const fallbackData = await fallbackRes.json();
      if (Array.isArray(fallbackData) && fallbackData.length > 0) {
        console.log(`静的JSONから ${fallbackData.length} 問の問題をロードしました`);
        return fallbackData;
      }
    }
  } catch (e) {
    console.error("静的JSONからの読み込みにも失敗:", e);
  }

  return [];
}

let cachedBankData = [];

function renderFilteredBank() {
  const bankList = document.getElementById("bank-list");
  const countLabel = document.getElementById("bank-count-label");
  const searchInput = document.getElementById("bank-search-input");
  const diffFilter = document.getElementById("bank-diff-filter");
  if (!bankList) return;

  const query = (searchInput?.value || "").trim().toLowerCase();
  const selectedDiff = diffFilter?.value || "";

  let filtered = [...cachedBankData];

  // 難易度フィルター
  if (selectedDiff) {
    filtered = filtered.filter(q => detectQuestionDifficulty(q) === selectedDiff);
  }

  // キーワード/ID検索フィルター
  if (query) {
    filtered = filtered.filter(q => {
      const qid = String(q.qid || q.id || "").toLowerCase();
      const title = String(q.title || "").toLowerCase();
      const text = String(q.text || "").toLowerCase();
      return qid.includes(query) || title.includes(query) || text.includes(query);
    });
  }

  if (countLabel) {
    const isFiltered = query || selectedDiff;
    countLabel.textContent = isFiltered
      ? `🔍 検索結果: ${filtered.length} / ${cachedBankData.length} 問`
      : `📦 蓄積済み問題: ${cachedBankData.length} 問`;
  }

  if (filtered.length === 0) {
    bankList.innerHTML = `
      <div class="bank-empty">
        <span class="bank-empty-icon">🔍</span>
        条件に一致する問題が見つかりませんでした。<br>
        <small style="color:var(--ink-soft);">検索キーワードや難易度フィルターを変更してください。</small>
      </div>`;
    return;
  }

  bankList.innerHTML = "";
  // 新しい順（末尾が最新）に逆順表示
  [...filtered].reverse().forEach((q, idx) => {
    const item = document.createElement("div");
    item.className = "bank-item";

    const createdAt = q.createdAt
      ? new Date(q.createdAt).toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      : "不明";

    const num = filtered.length - idx;
    const qid = q.qid || q.id || "未採番";
    const diff = detectQuestionDifficulty(q);
    const diffBadge = diff ? `<span style="background:${diff === '3' ? '#fee2e2; color:#991b1b' : diff === '2' ? '#fef3c7; color:#92400e' : '#dcfce7; color:#166534'}; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:700;">${DIFFICULTY_LABELS[diff]}</span>` : "";

    item.innerHTML = `
      <div class="bank-item-info">
        <div class="bank-item-title" style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span style="color:var(--ink-soft); font-size:11px;">#${num}</span>
          <span style="background:#e0e7ff; color:#3730a3; padding:2px 8px; border-radius:4px; font-weight:700; font-size:11px; font-family:var(--font-mono); letter-spacing:0.5px;">ID: ${escapeHtml(qid)}</span>
          ${diffBadge}
          <span style="font-weight:700;">${escapeHtml(q.title || "無題")}</span>
        </div>
        <div class="bank-item-meta">
          <span>🕐 ${createdAt}</span>
        </div>
        <div class="bank-item-text">${escapeHtml(q.text || "")}</div>
      </div>
      <div class="bank-item-actions">
        <button class="btn ghost bank-btn" data-action="detail" data-id="${escapeHtml(q.id)}">詳細</button>
        <button class="btn danger bank-btn" data-action="delete" data-id="${escapeHtml(q.id)}" data-title="${escapeHtml(q.title || "無題")}">削除</button>
      </div>`;

    // 詳細ボタン：フォームにデータを流し込んで作成・編集タブへ
    item.querySelector("[data-action='detail']").addEventListener("click", () => {
      challengeEditTitle.value  = q.title || "";
      challengeEditText.value   = q.text || "";
      challengeEditHint.value   = q.hint || "";
      challengeEditSample.value = q.sample || "";
      if (challengeEditKind) challengeEditKind.value = q.kind || "contains_code";
      // 作成・編集タブへ切り替え
      adminTabs.forEach(t => t.classList.toggle("active", t.dataset.adminTab === "tab-editor"));
      adminTabPanes.forEach(p => p.classList.toggle("active", p.id === "tab-editor"));
      appendConsole(`📋 バンクから「[${qid}] ${q.title}」を編集エリアに読み込みました`, "info");
    });

    // 削除ボタン
    item.querySelector("[data-action='delete']").addEventListener("click", async (e) => {
      const id = e.currentTarget.dataset.id;
      const title = e.currentTarget.dataset.title;
      if (!confirm(`「[${qid}] ${title}」を問題バンクから削除しますか？`)) return;

      try {
        const delRes = await fetch(`${API_BASE}/api/question-bank/${encodeURIComponent(id)}`, { method: "DELETE" });
        const result = await delRes.json();
        if (!delRes.ok || !result.success) throw new Error(result.error || "削除失敗");
        appendConsole(`🗑️ 「${title}」を問題バンクから削除しました（残 ${result.total} 問）`, "ok");
        loadQuestionBank(); // 再読み込み
      } catch (err) {
        appendConsole(`削除に失敗しました: ${err.message}`, "error");
      }
    });

    bankList.appendChild(item);
  });
}

async function loadQuestionBank() {
  const bankList = document.getElementById("bank-list");
  const countLabel = document.getElementById("bank-count-label");
  if (!bankList) return;

  bankList.innerHTML = `<div class="bank-empty"><span class="bank-empty-icon">⏳</span>読み込み中...</div>`;
  if (countLabel) countLabel.textContent = "読み込み中...";

  try {
    const bank = await fetchQuestionBankData();
    cachedBankData = Array.isArray(bank) ? bank : [];
    renderFilteredBank();
  } catch (err) {
    bankList.innerHTML = `<div class="bank-empty"><span class="bank-empty-icon">⚠️</span>読み込みに失敗しました<br><small>${escapeHtml(err.message)}</small></div>`;
    if (countLabel) countLabel.textContent = "取得エラー";
  }
}

// 検索入力＆難易度フィルターイベント
document.getElementById("bank-search-input")?.addEventListener("input", renderFilteredBank);
document.getElementById("bank-diff-filter")?.addEventListener("change", renderFilteredBank);

// 更新ボタン
document.getElementById("btn-bank-refresh")?.addEventListener("click", loadQuestionBank);

function detectQuestionDifficulty(q) {
  const d = String(q?.difficulty || "").trim();
  if (d === "1" || d === "2" || d === "3") return d;
  const title = q?.title || "";
  if (/【上級】/.test(title) || /^上級/.test(title)) return "3";
  if (/【中級】/.test(title) || /^中級/.test(title)) return "2";
  if (/【初級】/.test(title) || /^初級/.test(title)) return "1";
  if (title.includes("上級")) return "3";
  if (title.includes("中級")) return "2";
  if (title.includes("初級")) return "1";
  return "";
}

function shuffleArray(items) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// アダプティブ出題用の残り問題プール
let adaptivePools = { 1: [], 2: [], 3: [] };

function toPlayableChallenge(q, i) {
  const diff = detectQuestionDifficulty(q);
  const subDiffMatch = String(q.qid || "").match(/-([1-3])$/);
  const subDiff = q.subDifficulty || (subDiffMatch ? parseInt(subDiffMatch[1], 10) : 1);
  const baseQid = q.qid || q.id || `Q-${diff ? diff + "00" : ""}${i + 1}`;
  const qid = String(baseQid).match(/-[1-3]$/) ? baseQid : `${baseQid}-${subDiff}`;

  return {
    id: q.id || `community_${i}_${q.title || "untitled"}`,
    qid: qid,
    title: q.title || `問題 ${i + 1}`,
    text: q.text || "",
    hint: q.hint || "",
    sample: q.sample || "",
    kind: q.kind || "contains_code",
    difficulty: diff,
    subDifficulty: subDiff,
  };
}

function buildAdaptiveSequence(rawQuestions, count) {
  // 難易度（★1, ★2, ★3）ごとにプールを分ける
  const p1 = shuffleArray(rawQuestions.filter((q) => (q.subDifficulty || 1) === 1));
  const p2 = shuffleArray(rawQuestions.filter((q) => (q.subDifficulty || 1) === 2));
  const p3 = shuffleArray(rawQuestions.filter((q) => (q.subDifficulty || 1) === 3));

  adaptivePools = { 1: p1, 2: p2, 3: p3 };

  // 目標難易度ステップの決定（最初は★1からスタートし、徐々に★2、★3へステップアップ）
  const seq = [];
  for (let i = 0; i < count; i++) {
    const ratio = count === 1 ? 0 : i / (count - 1);
    if (ratio < 0.34) {
      seq.push(1); // 前半: ★1（入門・基礎）
    } else if (ratio < 0.74) {
      seq.push(2); // 中盤: ★2（標準）
    } else {
      seq.push(3); // 終盤: ★3（発展・応用）
    }
  }

  // シーケンスに沿ってプールから問題を取り出す
  const challengeSet = [];
  seq.forEach((targetSub, idx) => {
    let chosen = null;
    if (adaptivePools[targetSub] && adaptivePools[targetSub].length > 0) {
      chosen = adaptivePools[targetSub].pop();
    } else {
      // 指定プールの問題が尽きた場合は隣接プールから取得
      for (const alt of [targetSub === 1 ? 2 : 1, 3, 2, 1]) {
        if (adaptivePools[alt] && adaptivePools[alt].length > 0) {
          chosen = adaptivePools[alt].pop();
          break;
        }
      }
    }
    if (chosen) {
      challengeSet.push(toPlayableChallenge(chosen, idx));
    }
  });

  return challengeSet;
}

function adaptOnGiveup() {
  if (practiceMode !== "community") return;
  const currentQ = CHALLENGES[currentChallengeIndex];
  if (!currentQ) return;
  const currentSub = currentQ.subDifficulty || 2;

  // 次の問題（currentChallengeIndex + 1）以降があれば調整
  const nextIdx = currentChallengeIndex + 1;
  if (nextIdx < CHALLENGES.length) {
    const nextQ = CHALLENGES[nextIdx];
    const nextSub = nextQ.subDifficulty || 2;

    // 次の問題が現在の問題以上の場合、または現在★2/★3でギブアップした場合、同等または1段易しいレベルに差し替え
    const targetSub = Math.max(1, Math.min(nextSub - 1, currentSub - 1));

    let replacement = null;
    if (adaptivePools[targetSub] && adaptivePools[targetSub].length > 0) {
      replacement = adaptivePools[targetSub].pop();
    } else if (adaptivePools[1] && adaptivePools[1].length > 0) {
      replacement = adaptivePools[1].pop();
    } else if (adaptivePools[2] && adaptivePools[2].length > 0) {
      replacement = adaptivePools[2].pop();
    }

    if (replacement) {
      CHALLENGES[nextIdx] = toPlayableChallenge(replacement, nextIdx);
      appendConsole("🌱 ギブアップを受けて、次の問題を解きやすい基礎的な問題に調整しました。リラックスして挑戦してみましょう！", "info");
    }
  }
}

function replaceChallengeSet(list) {
  CHALLENGES.length = 0;
  list.forEach((item) => CHALLENGES.push(item));
  currentChallengeIndex = 0;
}

function openCommunityModal() {
  document.getElementById("community-modal")?.classList.add("active");
}

function closeCommunityModal() {
  document.getElementById("community-modal")?.classList.remove("active");
}

async function startCommunitySet(diff) {
  saveCurrentChallengeProgress();
  let bank = [];
  try {
    bank = await fetchQuestionBankData();
  } catch (err) {
    alert(`問題バンクの読み込みに失敗しました: ${err.message}`);
    return;
  }

  const filtered = (Array.isArray(bank) ? bank : [])
    .filter((q) => detectQuestionDifficulty(q) === String(diff));

  if (filtered.length === 0) {
    alert(`${DIFFICULTY_LABELS[diff] || "選択した難易度"}の問題がまだありません。`);
    return;
  }

  if (practiceMode === "default") {
    defaultPracticeSnapshot = CHALLENGES.map((c) => ({ ...c }));
    defaultPracticeIndex = currentChallengeIndex;
  }

  const selectedCountRadio = document.querySelector('input[name="community-qcount"]:checked');
  const count = selectedCountRadio ? parseInt(selectedCountRadio.value, 10) : 5;

  // 簡単な問題（★1）から順にステップアップするアダプティブ問題セットを生成
  const set = buildAdaptiveSequence(filtered, count);

  practiceMode = "community";
  practiceDifficulty = String(diff);
  replaceChallengeSet(set);
  closeCommunityModal();
  renderChallenge();
  appendConsole(`🧩 みんなの問題（${DIFFICULTY_LABELS[diff]}）を ${set.length} 問出題します。（基礎から順にステップアップ！）`, "ok");
}

function exitCommunitySet() {
  saveCurrentChallengeProgress();
  if (defaultPracticeSnapshot && defaultPracticeSnapshot.length > 0) {
    replaceChallengeSet(defaultPracticeSnapshot);
    currentChallengeIndex = Math.min(defaultPracticeIndex, CHALLENGES.length - 1);
  }
  practiceMode = "default";
  practiceDifficulty = null;
  renderChallenge();
  appendConsole("通常の課題に戻りました。", "ok");
}

document.getElementById("btn-community-mode")?.addEventListener("click", openCommunityModal);
document.getElementById("btn-community-modal-close")?.addEventListener("click", closeCommunityModal);
document.getElementById("community-modal")?.addEventListener("click", (e) => {
  if (e.target?.id === "community-modal") closeCommunityModal();
});
document.querySelectorAll(".community-diff-card").forEach((btn) => {
  btn.addEventListener("click", () => startCommunitySet(btn.dataset.diff));
});
document.getElementById("btn-exit-community")?.addEventListener("click", exitCommunitySet);

// --- ログデータ管理 --------------------------------------------------------
const SESSION_ID_STORAGE_KEY = "pictocode_session_id";
let sessionId = "";
try {
  sessionId = localStorage.getItem(SESSION_ID_STORAGE_KEY) || "";
} catch (_) {}
if (!sessionId) {
  sessionId = Math.random().toString(36).substring(2, 10);
  try { localStorage.setItem(SESSION_ID_STORAGE_KEY, sessionId); } catch (_) {}
}
const displaySessionEl = document.getElementById("display-session-id");
if (displaySessionEl) displaySessionEl.textContent = sessionId;
const modalSessionEl = document.getElementById("modal-session-id");
if (modalSessionEl) modalSessionEl.textContent = sessionId;

let runLog = {
  stats: {
    emotions: {
      "JOY": 0,
      "SAD": 0,
      "ANGRY": 0,
      "SURPRISE": 0,
      "NORMAL": 0,
    },
    lineDrawCount: 0,
    lineDrawLength: 0,
  },
  history: [],
};

let currentRunStats = {
  emotions: { "JOY": 0, "SAD": 0, "ANGRY": 0, "SURPRISE": 0, "NORMAL": 0 },
  lineDrawCount: 0,
  lineDrawLength: 0,
};

const emotionLabels = {
  "JOY": "喜び",
  "SAD": "悲しみ",
  "ANGRY": "怒り",
  "SURPRISE": "驚き",
  "NORMAL": "普通"
};

function clearLog() {
  runLog = {
    stats: {
      emotions: {
        "JOY": 0,
        "SAD": 0,
        "ANGRY": 0,
        "SURPRISE": 0,
        "NORMAL": 0,
      },
      lineDrawCount: 0,
      lineDrawLength: 0,
    },
    history: [],
  };
  updateLogUI();
}

function addLogHistory(text, type = "info") {
  const time = new Date().toLocaleTimeString("ja-JP", { hour12: false });
  runLog.history.push({ time, text, type });
}

// GASへ直接送信するURL（netlifyかローカルサーバーどちらからでも動く）
const GAS_URL = "https://script.google.com/macros/s/AKfycbz_1wXsaydCFO5g_SffaOK_DGoBdq4BLjwXIjCcBVbgCLb-Y6cDq1IEaIpHW9vIb3Zp/exec";

function sendChallengeLog({ questionNumber = "", questionTitle = "", trialCount = 1, result = "", code = "" } = {}) {
  const timestamp = new Date().toISOString();
  const payload = {
    timestamp,
    sessionId: sessionId,
    questionNumber: questionNumber,
    questionTitle: questionTitle,
    trialCount: trialCount,
    result: result,
    code: code,
  };

  // GASへ直接送信（no-cors）
  if (GAS_URL) {
    fetch(GAS_URL, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(payload),
    }).catch(err => console.warn("GASログ送信失敗:", err));
  }

  // ローカルサーバーへ送信（CSVバックアップ）
  fetch("/api/logs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

function sendComprehensiveLog(code) {
  const challenge = CHALLENGES[currentChallengeIndex];
  const qNumber = currentChallengeIndex + 1;
  const qKey = challenge?.title ? `${qNumber}_${challenge.title}` : `q_${qNumber}`;
  const trialCount = challengeTrialCounts[qKey] || 1;
  sendChallengeLog({
    questionNumber: qNumber,
    questionTitle: challenge?.title || `問題 ${qNumber}`,
    trialCount: trialCount,
    result: "実行",
    code: code || codeInput.value || "",
  });
}

function handleCommandLog(cmd, details) {
  if (cmd === "EMOTION") {
    const { emotion, label, duration } = details;
    runLog.stats.emotions[emotion] = (runLog.stats.emotions[emotion] || 0) + 1;
    currentRunStats.emotions[emotion] = (currentRunStats.emotions[emotion] || 0) + 1;
    addLogHistory(`感情を「${label}」に変更しました（${duration}秒）`, "info");
  } else if (cmd === "MOVE") {
    const { x, y, dx, dy, penDown } = details;
    if (penDown) {
      const length = Math.round(Math.sqrt(dx * dx + dy * dy));
      runLog.stats.lineDrawCount += 1;
      runLog.stats.lineDrawLength += length;
      currentRunStats.lineDrawCount += 1;
      currentRunStats.lineDrawLength += length;
      addLogHistory(`線を描画しました (長さ: ${length}px)`, "info");
    } else {
      const length = Math.round(Math.sqrt(dx * dx + dy * dy));
      addLogHistory(`ピクトグラムを移動しました (距離: ${length}px)`, "info");
    }
  } else if (cmd === "PEN") {
    const { mode } = details;
    if (mode === "DOWN") {
      addLogHistory(`ペンを下げました`, "info");
    } else if (mode === "UP") {
      addLogHistory(`ペンを上げました`, "info");
    }
  } else if (cmd === "ITEM") {
    const { type, x, y, scale } = details;
    addLogHistory(`アイテム「${type}」を (${x}, ${y}) に配置しました`, "info");
  } else if (cmd === "IM" || cmd === "IMW") {
    const { type, dx, dy } = details;
    const length = Math.round(Math.sqrt(dx * dx + dy * dy));
    addLogHistory(`アイテム「${type}」を移動しました (距離: ${length}px)`, "info");
  } else if (cmd === "ITEM_CLEAR") {
    addLogHistory(`すべてのアイテムを消去しました`, "info");
  }
}

function updateLogUI() {
  document.getElementById("stat-line-count").textContent = `${runLog.stats.lineDrawCount} 回`;
  document.getElementById("stat-line-length").textContent = `${runLog.stats.lineDrawLength} px`;

  const emotionsList = document.getElementById("stats-emotions-list");
  if (emotionsList) {
    emotionsList.innerHTML = "";
    Object.keys(runLog.stats.emotions).forEach(key => {
      const card = document.createElement("div");
      card.className = "stat-emotion-card";
      const label = emotionLabels[key] || key;
      const count = runLog.stats.emotions[key];
      card.innerHTML = `<span class="count">${count}</span><span class="label">${label}</span>`;
      emotionsList.appendChild(card);
    });
  }

  const historyList = document.getElementById("history-log-list");
  if (historyList) {
    historyList.innerHTML = "";
    if (runLog.history.length === 0) {
      historyList.innerHTML = `<div class="log-item" style="color:var(--ink-soft); font-style:italic;">ログ履歴はありません。プログラムを実行すると記録されます。</div>`;
    } else {
      runLog.history.forEach(item => {
        const div = document.createElement("div");
        div.className = `log-item ${item.type}`;
        div.innerHTML = `<span class="log-time">[${item.time}]</span><span class="log-text">${escapeHtml(item.text)}</span>`;
        historyList.appendChild(div);
      });
      historyList.scrollTop = historyList.scrollHeight;
    }
  }
}

// --- モーダル制御 ---------------------------------------------------------
const logModal = document.getElementById("log-modal");
const btnLogTrigger = document.getElementById("btn-log-trigger");
const btnModalClose = document.getElementById("btn-modal-close");
const btnModalCloseFooter = document.getElementById("btn-modal-close-footer");
const btnLogClear = document.getElementById("btn-log-clear");

btnLogTrigger?.addEventListener("click", () => {
  updateLogUI();
  logModal?.classList.add("active");
});

const closeModal = () => {
  logModal?.classList.remove("active");
};

btnModalClose?.addEventListener("click", closeModal);
btnModalCloseFooter?.addEventListener("click", closeModal);
logModal?.addEventListener("click", (e) => {
  if (e.target === logModal) closeModal();
});

btnLogClear?.addEventListener("click", () => {
  if (confirm("ログと統計情報をクリアしますか？")) {
    clearLog();
  }
});

// 初期適用
clearLog();

// --- 座標表示ツールチップ ・ ドラッグ共通 ---
const stageEl = document.getElementById("pictogram-stage");
const coordTooltip = document.getElementById("coord-tooltip");

// --- ピクトグラム・アイテムのドラッグ移動 -----------------------------------------
(function setupDrag() {
  let dragging = false;
  let dragTarget = null; // 'pictogram' | { itemIndex: number }
  let dragStartSvgX = 0, dragStartSvgY = 0;
  let dragStartValX = 0, dragStartValY = 0;

  function toSvgCoord(e) {
    const svg = stageEl.querySelector("svg");
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * 400,
      y: ((clientY - rect.top) / rect.height) * 400,
    };
  }

  function isOnPictogram(e) {
    const part = e.target?.getAttribute("data-part");
    return part === "HEAD" || part === "BODY" || part === "TORSO";
  }

  // クリックしたSVG要素がアイテムかどうか判定し、対応する items のインデックスを返す
  function getItemIndex(e) {
    let el = e.target;
    while (el && el !== stageEl) {
      const idxStr = el.getAttribute("data-index");
      if (idxStr !== null) {
        return parseInt(idxStr, 10);
      }
      el = el.parentElement;
    }
    return -1;
  }

  function onPointerDown(e) {
    if (interpreter._running) return;
    const coord = toSvgCoord(e);
    if (!coord) return;

    // アイテムを優先チェック
    const itemIdx = getItemIndex(e);
    if (itemIdx >= 0) {
      dragging = true;
      dragTarget = { itemIndex: itemIdx };
      dragStartSvgX = coord.x;
      dragStartSvgY = coord.y;
      dragStartValX = currentState.items[itemIdx].x;
      dragStartValY = currentState.items[itemIdx].y;
      stageEl.style.cursor = "grabbing";
      e.preventDefault();
      return;
    }

    if (isOnPictogram(e)) {
      dragging = true;
      dragTarget = "pictogram";
      dragStartSvgX = coord.x;
      dragStartSvgY = coord.y;
      dragStartValX = currentState.pose.x || 0;
      dragStartValY = currentState.pose.y || 0;
      stageEl.style.cursor = "grabbing";
      e.preventDefault();
    }
  }

  function onPointerMove(e) {
    if (!dragging) return;
    const coord = toSvgCoord(e);
    if (!coord) return;
    const dx = coord.x - dragStartSvgX;
    const dy = coord.y - dragStartSvgY;

    if (dragTarget === "pictogram") {
      currentState.pose.x = dragStartValX + dx;
      currentState.pose.y = dragStartValY + dy;
    } else if (dragTarget?.itemIndex >= 0) {
      const item = currentState.items[dragTarget.itemIndex];
      if (item) {
        item.x = dragStartValX + dx;
        item.y = dragStartValY + dy;
      }
    }
    draw();
    e.preventDefault();
  }

  function onPointerUp() {
    if (!dragging) return;
    dragging = false;
    dragTarget = null;
    stageEl.style.cursor = "";
  }

  stageEl.addEventListener("mousedown", onPointerDown);
  window.addEventListener("mousemove", onPointerMove);
  window.addEventListener("mouseup", onPointerUp);
  stageEl.addEventListener("touchstart", onPointerDown, { passive: false });
  window.addEventListener("touchmove", onPointerMove, { passive: false });
  window.addEventListener("touchend", onPointerUp);

  stageEl.addEventListener("mouseover", (e) => {
    if (interpreter._running) return;
    if (isOnPictogram(e) || getItemIndex(e) >= 0) stageEl.style.cursor = "grab";
  });
  stageEl.addEventListener("mouseout", () => {
    if (!dragging) stageEl.style.cursor = "";
  });
})();

// --- 座標表示ツールチップ ---------------------------------------------------
if (stageEl && coordTooltip) {
  stageEl.addEventListener("mouseenter", () => {
    coordTooltip.style.display = "block";
  });

  stageEl.addEventListener("mouseleave", () => {
    coordTooltip.style.display = "none";
  });

  stageEl.addEventListener("mousemove", (e) => {
    const svg = stageEl.querySelector("svg");
    if (!svg) return;

    const rect = svg.getBoundingClientRect();
    const rx = e.clientX - rect.left;
    const ry = e.clientY - rect.top;

    if (rx < 0 || rx > rect.width || ry < 0 || ry > rect.height) {
      coordTooltip.style.display = "none";
      return;
    }
    coordTooltip.style.display = "block";

    // SVG(viewBox=400x400)に対する相対座標
    const svgX = (rx / rect.width) * 400;
    const svgY = (ry / rect.height) * 400;

    // 中央(200, 200)を原点としたコマンド用の座標系
    const cmdX = Math.round(svgX - 200);
    const cmdY = Math.round(svgY - 200);

    coordTooltip.textContent = `X: ${cmdX}, Y: ${cmdY}`;

    // ツールチップの位置をカーソルに追従
    const stageRect = stageEl.getBoundingClientRect();
    const tx = e.clientX - stageRect.left + 12;
    const ty = e.clientY - stageRect.top + 12;
    coordTooltip.style.transform = `translate(${tx}px, ${ty}px)`;
  });
}

// --- 📖 取扱説明書（使い方ガイド）モーダルの制御 ---------------------------
(function setupManualModal() {
  const manualModal = document.getElementById("manual-modal");
  const btnManualTrigger = document.getElementById("btn-manual-trigger");
  const btnManualClose = document.getElementById("btn-manual-close");
  const btnManualFooterClose = document.getElementById("btn-manual-footer-close");

  if (!manualModal) return;

  const openManual = () => {
    manualModal.classList.add("active");
  };

  const closeManual = () => {
    manualModal.classList.remove("active");
  };

  btnManualTrigger?.addEventListener("click", openManual);
  btnManualClose?.addEventListener("click", closeManual);
  btnManualFooterClose?.addEventListener("click", closeManual);

  manualModal.addEventListener("click", (e) => {
    if (e.target === manualModal) closeManual();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && manualModal.classList.contains("active")) {
      closeManual();
    }
  });

  // タブ切り替え
  const tabs = manualModal.querySelectorAll(".manual-tab");
  const panes = manualModal.querySelectorAll(".manual-tab-pane");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetId = tab.dataset.tab;
      tabs.forEach((t) => t.classList.toggle("active", t === tab));
      panes.forEach((pane) => pane.classList.toggle("active", pane.id === targetId));
    });
  });
})();

// --- 📋 履歴・解いた問題モーダルの制御 ----------------------------------
(function setupHistoryModal() {
  const historyModal = document.getElementById("history-modal");
  const btnHistoryTrigger = document.getElementById("btn-history-trigger");
  const btnHistoryClose = document.getElementById("btn-history-modal-close");
  const btnHistoryFooterClose = document.getElementById("btn-history-footer-close");
  const tabBtnSolved = document.getElementById("tab-btn-history-solved");
  const tabBtnCreated = document.getElementById("tab-btn-history-created");
  const paneSolved = document.getElementById("history-pane-solved");
  const paneCreated = document.getElementById("history-pane-created");
  const solvedCountEl = document.getElementById("history-solved-count");
  const createdCountEl = document.getElementById("history-created-count");
  const solvedListEl = document.getElementById("history-solved-list");
  const createdListEl = document.getElementById("history-created-list");

  if (!historyModal) return;

  function renderHistory() {
    const solvedList = Array.from(sessionHistory.solvedMap.values());
    const createdList = sessionHistory.createdList;

    if (solvedCountEl) solvedCountEl.textContent = solvedList.length;
    if (createdCountEl) createdCountEl.textContent = createdList.length;

    // 1. 解いた問題
    if (solvedListEl) {
      if (solvedList.length === 0) {
        solvedListEl.innerHTML = '<p style="text-align:center; color:var(--ink-soft); font-size:13px; padding:24px 0;">まだ解いた問題がありません。「みんなの問題を解く」から挑戦してみましょう！</p>';
      } else {
        let html = '<table style="width:100%; border-collapse:collapse; font-size:13px; text-align:left;">';
        html += '<thead><tr style="border-bottom:2px solid var(--line); color:var(--ink-soft);"><th style="padding:8px 6px;">問題ID</th><th style="padding:8px 6px;">難易度</th><th style="padding:8px 6px;">タイトル</th><th style="padding:8px 6px;">判定</th><th style="padding:8px 6px; text-align:right;">操作</th></tr></thead><tbody>';
        solvedList.forEach((item, historyIndex) => {
          let statusBadge = '<span style="color:var(--ink-soft); font-size:11px;">未実行</span>';
          if (item.resultStatus === "pass" || item.resultText.includes("できました")) {
            statusBadge = '<span style="color:#059669; font-weight:700; font-size:12px;">🎉 できました</span>';
          } else if (item.resultStatus === "fail" || item.resultText.includes("もう少し")) {
            statusBadge = '<span style="color:#dc2626; font-weight:700; font-size:12px;">⚠️ もう少し</span>';
          }
          html += `<tr style="border-bottom:1px solid var(--line);">
            <td style="padding:8px 6px;"><span style="font-family:monospace; font-weight:800; background:#e0e7ff; color:#3730a3; padding:2px 6px; border-radius:4px; font-size:12px;">${escapeHtml(item.qid)}</span></td>
            <td style="padding:8px 6px; font-size:11px; color:var(--ink-soft);">${escapeHtml(item.diffLabel || "通常")}</td>
            <td style="padding:8px 6px; font-weight:600; color:var(--ink);">${escapeHtml(item.title)}</td>
            <td style="padding:8px 6px;">${statusBadge}</td>
            <td style="padding:8px 6px; text-align:right;">
              <button type="button" class="btn ghost btn-jump-challenge" data-history-index="${historyIndex}" style="padding:3px 8px; font-size:11px; cursor:pointer;">開く</button>
            </td>
          </tr>`;
        });
        html += '</tbody></table>';
        solvedListEl.innerHTML = html;

        solvedListEl.querySelectorAll(".btn-jump-challenge").forEach((btn) => {
          btn.addEventListener("click", () => {
            const item = solvedList[parseInt(btn.dataset.historyIndex, 10)];
            if (!item?.challenge) return;

            saveCurrentChallengeProgress();
            if (item.practiceMode === "default") {
              practiceMode = "default";
              practiceDifficulty = null;
              replaceChallengeSet(defaultPracticeSnapshot?.length ? defaultPracticeSnapshot : DEFAULT_CHALLENGES.map((challenge) => ({ ...challenge })));
            } else {
              if (practiceMode === "default") {
                defaultPracticeSnapshot = CHALLENGES.map((challenge) => ({ ...challenge }));
                defaultPracticeIndex = currentChallengeIndex;
              }
              practiceMode = "community";
              practiceDifficulty = item.challenge.difficulty || null;
              replaceChallengeSet([item.challenge]);
            }

            const targetIdx = CHALLENGES.findIndex((challenge) =>
              (challenge.qid || challenge.id) === item.qid
            );
            currentChallengeIndex = targetIdx >= 0 ? targetIdx : 0;
            renderChallenge();
            closeHistory();
          });
        });
      }
    }

    // 2. 作成した問題
    if (createdListEl) {
      if (createdList.length === 0) {
        createdListEl.innerHTML = '<p style="text-align:center; color:var(--ink-soft); font-size:13px; padding:24px 0;">このセッションで新しく追加された問題はまだありません。</p>';
      } else {
        let html = '<table style="width:100%; border-collapse:collapse; font-size:13px; text-align:left;">';
        html += '<thead><tr style="border-bottom:2px solid var(--line); color:var(--ink-soft);"><th style="padding:8px 6px;">問題ID</th><th style="padding:8px 6px;">難易度</th><th style="padding:8px 6px;">タイトル</th><th style="padding:8px 6px; text-align:right;">追加時刻</th></tr></thead><tbody>';
        createdList.forEach((item) => {
          html += `<tr style="border-bottom:1px solid var(--line);">
            <td style="padding:8px 6px;"><span style="font-family:monospace; font-weight:800; background:#fef3c7; color:#92400e; padding:2px 6px; border-radius:4px; font-size:12px;">${escapeHtml(item.qid)}</span></td>
            <td style="padding:8px 6px; font-size:11px; color:var(--ink-soft);">${escapeHtml(item.difficulty || "通常")}</td>
            <td style="padding:8px 6px; font-weight:600; color:var(--ink);">${escapeHtml(item.title)}</td>
            <td style="padding:8px 6px; text-align:right; font-size:11px; color:var(--ink-soft); font-family:monospace;">${escapeHtml(item.createdAt)}</td>
          </tr>`;
        });
        html += '</tbody></table>';
        createdListEl.innerHTML = html;
      }
    }
  }

  const openHistory = () => {
    recordCurrentChallengeToHistory();
    renderHistory();
    historyModal.classList.add("active");
  };

  const closeHistory = () => {
    historyModal.classList.remove("active");
  };

  btnHistoryTrigger?.addEventListener("click", openHistory);
  btnHistoryClose?.addEventListener("click", closeHistory);
  btnHistoryFooterClose?.addEventListener("click", closeHistory);

  historyModal.addEventListener("click", (e) => {
    if (e.target === historyModal) closeHistory();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && historyModal.classList.contains("active")) {
      closeHistory();
    }
  });

  tabBtnSolved?.addEventListener("click", () => {
    tabBtnSolved.classList.add("active");
    tabBtnCreated?.classList.remove("active");
    if (paneSolved) paneSolved.style.display = "";
    if (paneCreated) paneCreated.style.display = "none";
  });

  tabBtnCreated?.addEventListener("click", () => {
    tabBtnCreated.classList.add("active");
    tabBtnSolved?.classList.remove("active");
    if (paneCreated) paneCreated.style.display = "";
    if (paneSolved) paneSolved.style.display = "none";
  });
})();

// --- 起動時チュートリアル ------------------------------------------------
(function setupFirstRunTutorial() {
  const root = document.getElementById("tutorial-root");
  const spotlight = document.getElementById("tutorial-spotlight");
  const card = document.getElementById("tutorial-card");
  const titleEl = document.getElementById("tutorial-title");
  const bodyEl = document.getElementById("tutorial-body");
  const progressEl = document.getElementById("tutorial-progress");
  const btnNext = document.getElementById("tutorial-next");
  const btnPrev = document.getElementById("tutorial-prev");
  const btnSkip = document.getElementById("tutorial-skip");
  if (!root || !card) return;

  const steps = [
    {
      title: "ここが今日の課題です",
      body: "画面中央上に問題文が出ます。まずはこのお題を読んでから、下の入力欄に命令を書いてみましょう。",
      target: "#challenge-panel",
    },
    {
      title: "ここに命令を書きます",
      body: "ピクトグラムを動かす命令を入力します。右の「入力可能命令一覧」や、左下の感情パレットも使えます。",
      target: "#code-area-wrap",
    },
    {
      title: "「実行 ▶」で動かします",
      body: "書けたらこのボタンを押してください。ピクトグラムが動き、お題どおりなら「できました」になります。詰まったらヒントやギブアップも使えます。",
      target: "#btn-run",
    },
    {
      title: "問題を増やして遊ぶ",
      body: "「みんなの問題を解く」で難易度別の問題セットに挑戦できます。くわしい命令の説明は「使い方ガイド」にあります。",
      target: "#btn-community-mode",
    },
  ];

  let index = 0;

  function placeCard(targetRect) {
    const margin = 12;
    const cardW = card.offsetWidth || 360;
    const cardH = card.offsetHeight || 180;
    let left = targetRect.left;
    let top = targetRect.bottom + margin;
    if (top + cardH > window.innerHeight - 8) {
      top = Math.max(8, targetRect.top - cardH - margin);
    }
    if (left + cardW > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - cardW - 16);
    }
    if (left < 8) left = 8;
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  function highlight(step) {
    const el = document.querySelector(step.target);
    const pad = 6;
    if (el) {
      const r = el.getBoundingClientRect();
      spotlight.style.display = "block";
      spotlight.style.top = `${Math.max(0, r.top - pad)}px`;
      spotlight.style.left = `${Math.max(0, r.left - pad)}px`;
      spotlight.style.width = `${r.width + pad * 2}px`;
      spotlight.style.height = `${r.height + pad * 2}px`;
      placeCard(r);
    } else {
      spotlight.style.display = "none";
      card.style.left = "50%";
      card.style.top = "24px";
      card.style.transform = "translateX(-50%)";
    }
  }

  function render() {
    const step = steps[index];
    titleEl.textContent = step.title;
    bodyEl.textContent = step.body;
    progressEl.textContent = `${index + 1} / ${steps.length}`;
    btnPrev.hidden = index === 0;
    btnNext.textContent = index === steps.length - 1 ? "はじめる" : "次へ";
    card.style.transform = "";
    highlight(step);
  }

  function openTutorial() {
    index = 0;
    root.hidden = false;
    render();
  }

  function closeTutorial() {
    root.hidden = true;
  }

  btnNext?.addEventListener("click", () => {
    if (index >= steps.length - 1) {
      closeTutorial();
      return;
    }
    index += 1;
    render();
  });
  btnPrev?.addEventListener("click", () => {
    if (index > 0) {
      index -= 1;
      render();
    }
  });
  btnSkip?.addEventListener("click", closeTutorial);
  document.getElementById("btn-tutorial-trigger")?.addEventListener("click", openTutorial);
  window.addEventListener("resize", () => {
    if (!root.hidden) highlight(steps[index]);
  });

  requestAnimationFrame(() => openTutorial());
})();
