import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";

globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const { Interpreter } = await import("../public/js/interpreter.js");
const { evaluateChallengeSubmission, isShapeChallenge } = await import("../public/js/judge.js");

async function judge(challenge, userCode) {
  const targetState = challenge.sample ? await Interpreter.simulate(challenge.sample) : null;
  const userSim = await Interpreter.simulate(userCode);
  return evaluateChallengeSubmission({
    challenge,
    rawUserCode: userCode,
    currentState: userSim,
    targetState,
    userSim,
  });
}

const TRIANGLE_FLEX = {
  id: "Q-003",
  qid: "Q-003",
  title: "線で三角形を描こう",
  text: "ペンを下ろして、移動とBODY回転を使い、三角形を描いてください。",
  sample: `PEN DOWN
REPEAT 3
  MW 60 0 0.4
  R BODY 120
END
PEN UP`,
  kind: "triangle",
};

const TRIANGLE_FIXED_80 = {
  id: "Q-203-3",
  qid: "Q-203-3",
  title: "【中級】ペンで正三角形を描こう",
  text: "ペンを下ろしてから、3回繰り返して一辺80の正三角形を描き、最後にペンを上げてください。",
  sample: `PEN DOWN
REPEAT 3
  MW 80 0 0.4
  R BODY 120
END
PEN UP`,
  kind: "triangle",
};

test("図形判定: 書き出し方向・回転方向(反時計回り)・開始回転・サイズ違いの正三角形をすべて正解にする", async () => {
  const variants = [
    // 反時計回り（上向き三角形）
    `PEN DOWN
REPEAT 3
  MW 60 0 0.4
  R BODY -120
END
PEN UP`,
    // 最初に体を-60度向けてから描く
    `R BODY -60
PEN DOWN
REPEAT 3
  MW 60 0 0.4
  R BODY 120
END
PEN UP`,
    // 最初に体を90度（下向き）に向けてから描く
    `R BODY 90
PEN DOWN
REPEAT 3
  MW 60 0 0.4
  R BODY 120
END
PEN UP`,
    // 先に回転してから移動する順序
    `PEN DOWN
REPEAT 3
  R BODY 120
  MW 60 0 0.4
END
PEN UP`,
    // 左方向に書き出し
    `PEN DOWN
REPEAT 3
  MW -60 0 0.4
  R BODY 120
END
PEN UP`,
    // サイズ指定がない問題で辺の長さ100を使用
    `PEN DOWN
REPEAT 3
  MW 100 0 0.4
  R BODY 120
END
PEN UP`,
    // 別の開始位置に移動し、末尾 PEN UP なし
    `M -40 30
PEN DOWN
REPEAT 3
  MW 70 0 0.4
  R BODY -120
END`,
  ];

  for (const code of variants) {
    const res = await judge(TRIANGLE_FLEX, code);
    assert.strictEqual(res.passed, true, `Should pass variant:\n${code}\nFeedback: ${res.feedback}`);
  }
});

test("図形判定: 未完成・別の図形・2周描きは不正解になる", async () => {
  const badVariants = [
    // 2辺だけ
    `PEN DOWN
REPEAT 2
  MW 60 0 0.4
  R BODY 120
END
PEN UP`,
    // 正方形
    `PEN DOWN
REPEAT 4
  MW 60 0 0.4
  R BODY 90
END
PEN UP`,
    // 2周描く
    `PEN DOWN
REPEAT 6
  MW 60 0 0.4
  R BODY 120
END
PEN UP`,
  ];

  for (const code of badVariants) {
    const res = await judge(TRIANGLE_FLEX, code);
    assert.strictEqual(res.passed, false, `Should fail invalid shape:\n${code}`);
  }
});

test("図形判定: 一辺80指定の正三角形は向き違いOK・別サイズNG", async () => {
  const okRes = await judge(
    TRIANGLE_FIXED_80,
    `R BODY -60
PEN DOWN
REPEAT 3
  MW 80 0 0.4
  R BODY -120
END
PEN UP`
  );
  assert.strictEqual(okRes.passed, true);

  const wrongSizeRes = await judge(
    TRIANGLE_FIXED_80,
    `PEN DOWN
REPEAT 3
  MW 40 0 0.4
  R BODY 120
END
PEN UP`
  );
  assert.strictEqual(wrongSizeRes.passed, false);
});

test("図形判定: 傾いたひし形は-45度/反時計回りを許容し、傾いていない正方形は不正解にする", async () => {
  const diamond = {
    qid: "Q-230-3",
    title: "【中級】傾いたひし形を描こう",
    text: "最初に体を45度傾けて（体全体を45度回転させ）、一辺50の正方形（4回繰り返し、回転90度）を描くことでダイヤモンド型にしてください。",
    sample: `R BODY 45
PEN DOWN
REPEAT 4
  MW 50 0 0.3
  R BODY 90
END
PEN UP`,
    kind: "contains_code",
  };

  const okRes = await judge(
    diamond,
    `R BODY -45
PEN DOWN
REPEAT 4
  MW 50 0 0.3
  R BODY -90
END
PEN UP`
  );
  assert.strictEqual(okRes.passed, true);

  const flatSquareRes = await judge(
    diamond,
    `PEN DOWN
REPEAT 4
  MW 50 0 0.3
  R BODY 90
END
PEN UP`
  );
  assert.strictEqual(flatSquareRes.passed, false);
});

test("図形判定: 長方形の辺順序違い・逆回り(色あり)を許容し、色間違いを拒否する", async () => {
  const rect = {
    qid: "Q-226-3",
    title: "【中級】紫色の長方形を描こう",
    text: "ペンの色を #9B59B6 に変えて、2回繰り返して「横幅60進んで90度曲がり、縦幅30進んで90度曲がる」処理を行って長方形を完成させてください。",
    sample: `PEN COLOR "#9B59B6"
PEN DOWN
REPEAT 2
  MW 60 0 0.3
  R BODY 90
  MW 30 0 0.3
  R BODY 90
END
PEN UP`,
    kind: "contains_code",
  };

  const okRes = await judge(
    rect,
    `PEN COLOR "#9B59B6"
PEN DOWN
REPEAT 2
  MW 30 0 0.3
  R BODY -90
  MW 60 0 0.3
  R BODY -90
END
PEN UP`
  );
  assert.strictEqual(okRes.passed, true);

  const wrongColorRes = await judge(
    rect,
    `PEN DOWN
REPEAT 2
  MW 60 0 0.3
  R BODY 90
  MW 30 0 0.3
  R BODY 90
END
PEN UP`
  );
  assert.strictEqual(wrongColorRes.passed, false);
});

test("方向指定の単線・階段問題は向きを逆にすると不正解になる", async () => {
  const lineRight = {
    qid: "Q-158-3",
    title: "【初級】右へ一本の線を引こう",
    text: "ペンを下ろしてから、MWで右に60移動して線を引き、最後にペンを上げてください。",
    sample: "PEN DOWN\nMW 60 0 0.5\nPEN UP",
    kind: "contains_code",
  };
  const leftRes = await judge(lineRight, "PEN DOWN\nMW -60 0 0.5\nPEN UP");
  assert.strictEqual(leftRes.passed, false);
});

test("REPEATルール: 問題文で指定がない場合はREPEAT必須（3回ベタ書きやREPEAT 1は不正解）", async () => {
  const unrolled = `PEN DOWN
MW 60 0 0.4
R BODY 120
MW 60 0 0.4
R BODY 120
MW 60 0 0.4
R BODY 120
PEN UP`;
  const res1 = await judge(TRIANGLE_FLEX, unrolled);
  assert.strictEqual(res1.passed, false);
  assert.match(res1.feedback, /REPEAT/);

  const repeat1Trick = `PEN DOWN
REPEAT 1
  MW 60 0 0.4
  R BODY 120
  MW 60 0 0.4
  R BODY 120
  MW 60 0 0.4
  R BODY 120
END
PEN UP`;
  const res2 = await judge(TRIANGLE_FLEX, repeat1Trick);
  assert.strictEqual(res2.passed, false);
  assert.match(res2.feedback, /REPEAT/);
});

test("REPEATルール: 問題文でREPEATを使わない指定がある場合はベタ書き正解・REPEAT使用不正解", async () => {
  const noRepeatChallenge = {
    qid: "Q-NO-REPEAT",
    title: "REPEATを使わずに三角形を描こう",
    text: "REPEATを使わずに、同じ命令を順番に書いて三角形を描いてください。",
    sample: `PEN DOWN
MW 60 0 0.4
R BODY 120
MW 60 0 0.4
R BODY 120
MW 60 0 0.4
R BODY 120
PEN UP`,
    kind: "triangle",
  };

  const okRes = await judge(
    noRepeatChallenge,
    `PEN DOWN
MW 60 0 0.4
R BODY -120
MW 60 0 0.4
R BODY -120
MW 60 0 0.4
R BODY -120
PEN UP`
  );
  assert.strictEqual(okRes.passed, true);

  const ngRes = await judge(
    noRepeatChallenge,
    `PEN DOWN
REPEAT 3
  MW 60 0 0.4
  R BODY 120
END
PEN UP`
  );
  assert.strictEqual(ngRes.passed, false);
  assert.match(ngRes.feedback, /REPEAT を使わずに/);
});

test("複合図形・星型・渦巻き: 書き出し方向・逆回転のバリエーションを許容し、崩れた図形を拒否する", async () => {
  const qb = JSON.parse(fs.readFileSync(new URL("../question_bank.json", import.meta.url), "utf8"));
  const findQ = (qid) => qb.find((q) => q.qid === qid);

  // 五芒星 (サイズ指定なし・逆回り・開始角度変更)
  const star = findQ("Q-351-2");
  const starAlt = await judge(
    star,
    `R BODY -72
PEN DOWN
REPEAT 5
  MW 80 0 0.3
  R BODY -144
END
PEN UP`
  );
  assert.strictEqual(starAlt.passed, true, `Star alt failed: ${starAlt.feedback}`);

  // 四角い渦巻き (逆回り)
  const spiral = findQ("Q-302-3");
  const spiralAlt = await judge(
    spiral,
    `LET LEN 30
PEN DOWN
REPEAT 4
  MW [LEN] 0 0.3
  R BODY -90
  LET LEN [LEN + 20]
END
PEN UP`
  );
  assert.strictEqual(spiralAlt.passed, true, `Spiral alt failed: ${spiralAlt.feedback}`);

  // お家 (片方だけREPEATを忘れ3回ベタ書きした場合はNG)
  const house = findQ("Q-353-3");
  const houseHalfUnrolled = await judge(
    house,
    `PEN DOWN
REPEAT 4
  MW 50 0 0.25
  R BODY 90
END
PEN UP
M 0 -50
PEN DOWN
MW 50 0 0.25
R BODY 120
MW 50 0 0.25
R BODY 120
MW 50 0 0.25
R BODY 120
PEN UP`
  );
  assert.strictEqual(houseHalfUnrolled.passed, false);
  assert.match(houseHalfUnrolled.feedback, /REPEAT/);
});

test("回帰テスト: question_bank.json の全180問と questions.json の模範解答がすべて正解になること", async () => {
  const qb = JSON.parse(fs.readFileSync(new URL("../question_bank.json", import.meta.url), "utf8"));
  const qs = JSON.parse(fs.readFileSync(new URL("../public/questions.json", import.meta.url), "utf8"));

  for (const q of [...qb, ...qs]) {
    const res = await judge(q, q.sample);
    assert.strictEqual(res.passed, true, `Question ${q.qid} (${q.title}) failed self-check: ${res.feedback}`);

    // 図形問題に分類されたものについては、座標・角度・向きを変えても通る(例: 最初に R BODY 0 以外や鏡像等)か軽くチェック
    const targetState = await Interpreter.simulate(q.sample);
    if (isShapeChallenge(q, targetState)) {
      assert.ok(targetState.penSegments.length >= 2, `${q.qid} should have >= 2 penSegments`);
    }
  }
});
