/**
 * judge.js
 * PictoCode の課題正誤判定・幾何学的図形比較・REPEATルール判定ロジック。
 * ブラウザと Node.js 単体テストの両方から利用できる純粋モジュール。
 */

import { normalizeCode } from "./pictogram.js";

export function normalizeSpeech(text) {
  if (text === undefined || text === null) return "";
  return String(text)
    .replace(/^["'「『]+|["'」』]+$/g, "")
    .replace(/[\s\u3000]/g, "")
    .replace(/[！!？?。、,.・]/g, "")
    .toLowerCase();
}

export function matchTraceItem(tItem, uItem) {
  if (tItem.type !== uItem.type) return false;
  if (tItem.type === "ROTATE") {
    return tItem.part === uItem.part;
  }
  if (tItem.type === "MOVE") {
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

export function checkTraceMatch(targetTrace, userTrace) {
  if (!targetTrace || targetTrace.length === 0) return true;
  if (!userTrace || userTrace.length === 0) return false;

  const lastPenUpIdx = targetTrace.reduce(
    (last, item, idx) => (item.type === "PEN" && item.action === "UP" ? idx : last),
    -1
  );

  let uIdx = 0;
  for (let tIdx = 0; tIdx < targetTrace.length; tIdx++) {
    const tItem = targetTrace[tIdx];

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

// --- REPEAT ルール判定 -------------------------------------------------------

/**
 * 問題文またはタイトルで「REPEATを使わない」指定があるか判定する。
 */
export function isRepeatForbiddenByPrompt(challenge) {
  const combined = `${challenge?.title || ""} ${challenge?.text || ""}`;
  return /(REPEAT|リピート|繰り返し)\s*(を)?\s*(使わ(ず|ない)|使わないで|なし|禁止|不要|NG)/i.test(combined);
}

/**
 * 同一コマンド列（長さ 1〜4 行）が3回以上連続してベタ書きされていないか検出する。
 * （REPEAT の中に記述されている部分も含め、正規化後の行列で判定）
 */
export function hasConsecutiveRepeatedCommands(code, minRepeats = 3) {
  const norm = normalizeCode(code);
  if (!norm) return false;
  const lines = norm.split("\n").map((l) => l.trim()).filter(Boolean);
  for (let blockLen = 1; blockLen <= 4; blockLen++) {
    for (let i = 0; i + blockLen * minRepeats <= lines.length; i++) {
      const first = lines.slice(i, i + blockLen);
      if (first.some((l) => l === "END" || l.startsWith("REPEAT ") || l.startsWith("IF "))) {
        continue;
      }
      const pattern = first.join("\n");
      let matched = true;
      for (let k = 1; k < minRepeats; k++) {
        const next = lines.slice(i + k * blockLen, i + (k + 1) * blockLen).join("\n");
        if (next !== pattern) {
          matched = false;
          break;
        }
      }
      if (matched) return true;
    }
  }
  return false;
}

/**
 * 問題文で指定がない限り REPEAT を使うルールを検証する。
 */
export function checkRepeatRequirement(challenge, rawUserCode, targetState, userSim) {
  const forbidden = isRepeatForbiddenByPrompt(challenge);
  const userRepeatCounts = userSim?.repeatCounts || [];
  const userHasAnyRepeat = userRepeatCounts.length > 0 || /(^|\n)\s*REPEAT\b/i.test(normalizeCode(rawUserCode));
  const userHasEffectiveRepeat = userRepeatCounts.some((n) => n >= 2);

  if (forbidden) {
    if (userHasAnyRepeat) {
      return {
        ok: false,
        reason: "この問題では REPEAT を使わずに書いてみましょう。",
      };
    }
    return { ok: true };
  }

  const targetRepeatCounts = targetState?.repeatCounts || [];
  const targetUsesRepeat = targetRepeatCounts.some((n) => n >= 2);
  if (targetUsesRepeat) {
    if (!userHasEffectiveRepeat || hasConsecutiveRepeatedCommands(rawUserCode, 3)) {
      return {
        ok: false,
        reason: "同じ処理を複数回書くときは、REPEAT（繰り返し）命令を使って書いてみましょう。（問題文で禁止されていない限り REPEAT を使います）",
      };
    }
  }

  return { ok: true };
}

// --- 幾何学的図形判定 -------------------------------------------------------

function normalizeColor(c) {
  return String(c || "#2B2B2E").trim().toUpperCase();
}

function segLength(s) {
  return Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
}

/**
 * 長さ0の線分を除去し、同一直線上で同じ向き・同じ色の連続線分を結合する。
 */
export function cleanAndMergeSegments(segments) {
  const merged = [];
  for (const raw of segments || []) {
    const len = segLength(raw);
    if (len <= 0.5) continue;
    const color = normalizeColor(raw.color);
    const seg = { x1: raw.x1, y1: raw.y1, x2: raw.x2, y2: raw.y2, color };

    if (merged.length > 0) {
      const prev = merged[merged.length - 1];
      const gap = Math.hypot(seg.x1 - prev.x2, seg.y1 - prev.y2);
      if (gap <= 0.5 && prev.color === seg.color) {
        const prevLen = segLength(prev);
        const dot = ((prev.x2 - prev.x1) * (seg.x2 - seg.x1) + (prev.y2 - prev.y1) * (seg.y2 - seg.y1)) / (prevLen * len);
        if (dot >= 0.999) {
          prev.x2 = seg.x2;
          prev.y2 = seg.y2;
          continue;
        }
      }
    }
    merged.push(seg);
  }
  return merged;
}

/**
 * 図形問題として書き出し方向・回転方向・開始点違いを許容すべき問題かどうかを判定する。
 */
export function isShapeChallenge(challenge, targetState) {
  const segments = cleanAndMergeSegments(targetState?.penSegments || []);
  if (segments.length < 2) return false;

  const text = `${challenge?.title || ""} ${challenge?.text || ""}`;
  // 明示的に特定の方向へ進むオープンパス（階段・波線・ジグザグ・グリッド・単線）は方向が重要なため対象外
  if (/階段|ステップ|波線|ジグザグ|フェンス|グリッド|一本の線|赤い線|縦線/.test(text)) {
    return false;
  }

  if (challenge?.kind === "triangle") return true;

  return /三角|四角|正方形|長方形|五角|六角|八角|十角|多角|ひし形|ダイヤ|平行四辺形|十字|クロス|星|五芒星|八芒星|円|扇形|輪郭|窓枠|フレーム|風車|花びら|模様|図形|渦巻|スパイラル|タイル|お家/.test(text);
}

/**
 * 問題文・タイトルで一辺の長さやサイズ指定があるかを判定する。
 */
export function isSizeFlexible(challenge) {
  const text = `${challenge?.title || ""} ${challenge?.text || ""}`;
  const hasExplicitSize = /[一1]辺\s*\d+|長さ(を|が)?\s*\d+|横幅\s*\d+|縦幅\s*\d+|幅\s*\d+|初期値\s*\d+|\(\s*-?\d+\s*,\s*-?\d+\s*\)/.test(text);
  return !hasExplicitSize;
}

/**
 * 「傾いたひし形」「ダイヤ型」など45度傾けた向き自体が題意の問題かどうかを判定する。
 */
export function shouldPreserve45Tilt(challenge, targetState) {
  const text = `${challenge?.title || ""} ${challenge?.text || ""}`;
  if (!/傾いた|斜め|ダイヤ|ひし形/.test(text)) return false;
  const segs = cleanAndMergeSegments(targetState?.penSegments || []);
  if (segs.length === 0) return false;
  // 模範線分がいずれも軸(0/90度)から離れている(例えば45度系)か確認
  return segs.every((s) => {
    const deg = ((Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180) / Math.PI + 360) % 90;
    return deg > 15 && deg < 75;
  });
}

function pointToSegmentDistSq(px, py, s) {
  const vx = s.x2 - s.x1;
  const vy = s.y2 - s.y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-9) return (px - s.x1) ** 2 + (py - s.y1) ** 2;
  let t = ((px - s.x1) * vx + (py - s.y1) * vy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = s.x1 + t * vx;
  const projY = s.y1 + t * vy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

function sampleSegments(segments) {
  const pts = [];
  for (const s of segments) {
    const len = segLength(s);
    const steps = Math.max(2, Math.min(20, Math.ceil(len / 8)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      pts.push({
        x: s.x1 + (s.x2 - s.x1) * t,
        y: s.y1 + (s.y2 - s.y1) * t,
        color: s.color,
      });
    }
  }
  return pts;
}

function boundingDiameter(segments) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of segments) {
    minX = Math.min(minX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    maxX = Math.max(maxX, s.x1, s.x2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }
  return Math.hypot(maxX - minX, maxY - minY);
}

/**
 * q0->q1 を p0->p1 へ写す2D剛体変換（mirror=true の場合は直線 p0-p1 に関する鏡像を含む）を作成する。
 */
function buildRigidTransform(q0x, q0y, q1x, q1y, p0x, p0y, p1x, p1y, mirror) {
  const uAngle = Math.atan2(q1y - q0y, q1x - q0x);
  const tAngle = Math.atan2(p1y - p0y, p1x - p0x);
  const cosU = Math.cos(uAngle);
  const sinU = Math.sin(uAngle);
  const cosT = Math.cos(tAngle);
  const sinT = Math.sin(tAngle);
  const m = mirror ? -1 : 1;

  // u基準座標へ: R(-uAngle) -> mirrorY -> R(tAngle)
  return {
    mirror,
    rotDeg: ((tAngle - (mirror ? -uAngle : uAngle)) * 180) / Math.PI,
    transformPoint(x, y) {
      const dx = x - q0x;
      const dy = y - q0y;
      const lx = dx * cosU + dy * sinU;
      const ly = (-dx * sinU + dy * cosU) * m;
      return {
        x: p0x + lx * cosT - ly * sinT,
        y: p0y + lx * sinT + ly * cosT,
      };
    },
  };
}

function isNinetyDegMultiple(deg, tolerance = 12) {
  const mod = ((deg % 90) + 90) % 90;
  return mod <= tolerance || 90 - mod <= tolerance;
}

/**
 * 2つの線分集合が剛体変換（並進・回転・鏡像、sizeFlexible時は相似拡大縮小）のもとで
 * 幾何学的に一致するかを判定する。
 */
export function matchShapeGeometry(targetRawSegments, userRawSegments, options = {}) {
  const {
    sizeFlexible = false,
    preserveTilt45 = false,
    requireColorMatch = false,
  } = options;

  const targetSegs = cleanAndMergeSegments(targetRawSegments);
  const userSegs = cleanAndMergeSegments(userRawSegments);

  if (targetSegs.length === 0 || userSegs.length === 0) {
    return { matched: false, reason: "no_segments" };
  }

  const totalTargetLen = targetSegs.reduce((sum, s) => sum + segLength(s), 0);
  const totalUserLen = userSegs.reduce((sum, s) => sum + segLength(s), 0);

  if (totalUserLen < 10) {
    return { matched: false, reason: "too_short" };
  }

  let scale = 1;
  if (sizeFlexible) {
    scale = totalTargetLen / totalUserLen;
  } else {
    const ratio = totalUserLen / totalTargetLen;
    if (ratio < 0.85 || ratio > 1.15) {
      return { matched: false, reason: "size_mismatch" };
    }
  }

  if (requireColorMatch) {
    const targetColors = new Set(targetSegs.map((s) => s.color));
    const userColors = new Set(userSegs.map((s) => s.color));
    for (const c of targetColors) {
      if (!userColors.has(c)) {
        return { matched: false, reason: "color_mismatch" };
      }
    }
  }

  if (preserveTilt45) {
    const allUserTilted = userSegs.every((seg) => {
      const deg = ((Math.atan2(seg.y2 - seg.y1, seg.x2 - seg.x1) * 180) / Math.PI + 360) % 90;
      return deg > 15 && deg < 75;
    });
    if (!allUserTilted) {
      return { matched: false, reason: "shape_mismatch" };
    }
  }

  const scaledUserSegs = userSegs.map((s) => ({
    x1: s.x1 * scale,
    y1: s.y1 * scale,
    x2: s.x2 * scale,
    y2: s.y2 * scale,
    color: s.color,
  }));

  // 模範側の最長線分を基準にする
  let refTarget = targetSegs[0];
  let maxTargetSegLen = segLength(refTarget);
  for (const s of targetSegs) {
    const l = segLength(s);
    if (l > maxTargetSegLen) {
      maxTargetSegLen = l;
      refTarget = s;
    }
  }

  const diameter = Math.max(20, boundingDiameter(targetSegs));
  const tol = Math.max(4.5, Math.min(10, diameter * 0.065));
  const tolSq = tol * tol;

  const targetSamples = sampleSegments(targetSegs);

  for (const u of scaledUserSegs) {
    const uLen = segLength(u);
    if (Math.abs(uLen - maxTargetSegLen) > Math.max(5, maxTargetSegLen * 0.18)) {
      continue;
    }
    if (requireColorMatch && u.color !== refTarget.color) {
      continue;
    }

    const candidates = [
      buildRigidTransform(u.x1, u.y1, u.x2, u.y2, refTarget.x1, refTarget.y1, refTarget.x2, refTarget.y2, false),
      buildRigidTransform(u.x2, u.y2, u.x1, u.y1, refTarget.x1, refTarget.y1, refTarget.x2, refTarget.y2, false),
      buildRigidTransform(u.x1, u.y1, u.x2, u.y2, refTarget.x1, refTarget.y1, refTarget.x2, refTarget.y2, true),
      buildRigidTransform(u.x2, u.y2, u.x1, u.y1, refTarget.x1, refTarget.y1, refTarget.x2, refTarget.y2, true),
    ];

    for (const tf of candidates) {
      const transformedUserSegs = scaledUserSegs.map((seg) => {
        const p1 = tf.transformPoint(seg.x1, seg.y1);
        const p2 = tf.transformPoint(seg.x2, seg.y2);
        return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, color: seg.color };
      });

      // 1) target の全サンプル点が transformedUserSegs の近傍にあるか
      let ok = true;
      for (const pt of targetSamples) {
        let bestDistSq = Infinity;
        let bestColorMatch = false;
        for (const us of transformedUserSegs) {
          const dSq = pointToSegmentDistSq(pt.x, pt.y, us);
          if (dSq <= tolSq) {
            if (!requireColorMatch || us.color === pt.color) {
              bestDistSq = Math.min(bestDistSq, dSq);
              bestColorMatch = true;
            }
          }
        }
        if (bestDistSq > tolSq || (requireColorMatch && !bestColorMatch)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      // 2) transformedUserSegs の全サンプル点が targetSegs の近傍にあるか
      const userSamples = sampleSegments(transformedUserSegs);
      for (const pt of userSamples) {
        let bestDistSq = Infinity;
        let bestColorMatch = false;
        for (const ts of targetSegs) {
          const dSq = pointToSegmentDistSq(pt.x, pt.y, ts);
          if (dSq <= tolSq) {
            if (!requireColorMatch || ts.color === pt.color) {
              bestDistSq = Math.min(bestDistSq, dSq);
              bestColorMatch = true;
            }
          }
        }
        if (bestDistSq > tolSq || (requireColorMatch && !bestColorMatch)) {
          ok = false;
          break;
        }
      }

      if (ok) {
        return { matched: true };
      }
    }
  }

  return { matched: false, reason: "shape_mismatch" };
}

// --- 総合判定とフィードバック -----------------------------------------------

function checkItemsMatch(targetItems, userItems) {
  if (!targetItems || targetItems.length === 0) return true;
  const currentItems = userItems || [];
  if (currentItems.length !== targetItems.length) return false;
  return targetItems.every((tItem) =>
    currentItems.some(
      (uItem) => uItem.type === tItem.type && Math.abs(uItem.x - tItem.x) < 5 && Math.abs(uItem.y - tItem.y) < 5
    )
  );
}

export function diagnoseFailureReason({
  challenge,
  rawUserCode,
  currentState,
  targetState,
  userTrace,
  repeatCheck,
  shapeCheck,
}) {
  const hints = [];

  if (repeatCheck && !repeatCheck.ok && repeatCheck.reason) {
    hints.push(repeatCheck.reason);
  }

  if (shapeCheck && !shapeCheck.matched) {
    if (shapeCheck.reason === "no_segments" || shapeCheck.reason === "too_short") {
      hints.push("線が十分に描かれていません。PEN DOWN を使って移動の軌跡を描いてみましょう。");
    } else if (shapeCheck.reason === "color_mismatch") {
      hints.push("ペンの色が問題と合っていないようです。PEN COLOR の指定を確認してみましょう。");
    } else if (shapeCheck.reason === "size_mismatch") {
      hints.push("図形の辺の長さや大きさが問題の指定と合っていないようです。移動距離を確認してみましょう。");
    } else {
      hints.push("描かれた図形の形（辺の数や角度、閉じ方）が目標の図形と合っているか確認してみましょう。");
    }
  }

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

    const isShape = Boolean(shapeCheck);
    if (!isShape && targetState.trace && targetState.trace.length > 0) {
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

    if (!isShape && targetState.pose && currentState.pose) {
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

/**
 * 課題に対する提出コードの総合判定を行う。
 * @returns {{ passed: boolean, advice?: string, feedback?: string }}
 */
export function evaluateChallengeSubmission({ challenge, rawUserCode, currentState, targetState, userSim }) {
  const normUserCode = normalizeCode(rawUserCode).replace(/\s+/g, "");
  const normSampleCode = challenge?.sample ? normalizeCode(challenge.sample).replace(/\s+/g, "") : "";
  const userTrace = userSim ? userSim.trace : [];

  if (!normSampleCode) {
    return { passed: true };
  }

  // 0. REPEAT ルール判定（問題文で非使用指定がない限り REPEAT を使用）
  const repeatCheck = checkRepeatRequirement(challenge, rawUserCode, targetState, userSim);

  // 1. 図形問題判定（書き出し方向・回転方向・開始点違いなどを許容）
  const isShape = isShapeChallenge(challenge, targetState);
  if (isShape) {
    const targetSegs = targetState.penSegments || [];
    const userSegs = userSim?.penSegments || [];
    const requireColorMatch = targetSegs.some((s) => normalizeColor(s.color) !== "#2B2B2E");
    const sizeFlexible = isSizeFlexible(challenge);
    const preserveTilt45 = shouldPreserve45Tilt(challenge, targetState);

    const shapeCheck = matchShapeGeometry(targetSegs, userSegs, {
      sizeFlexible,
      preserveTilt45,
      requireColorMatch,
    });

    // 付加要素（感情・セリフ・アイテム・変数・IF）の一致確認
    const isEmotionOk = !targetState.emotion || targetState.emotion === "NORMAL" || currentState.emotion === targetState.emotion;
    const targetSpeaks = (targetState.trace || []).filter((t) => t.type === "SPEAK");
    const userSpeaks = userTrace.filter((u) => u.type === "SPEAK");
    const isSpeaksOk = targetSpeaks.every((ts) => userSpeaks.some((us) => matchTraceItem(ts, us)));
    const isItemsOk = checkItemsMatch(targetState.items, currentState.items);

    const targetNeedsVar = (targetState.usedVars || []).length > 0 && /変数|LET/i.test(`${challenge.text || ""}`);
    const isVarsOk = !targetNeedsVar || (userSim?.usedVars || []).length > 0;
    const isIfOk = !targetState.usedIf || Boolean(userSim?.usedIf);

    const isCodeMatched = normUserCode.includes(normSampleCode);
    const passed = repeatCheck.ok && ((shapeCheck.matched && isEmotionOk && isSpeaksOk && isItemsOk && isVarsOk && isIfOk) || isCodeMatched);

    if (passed) {
      let advice = "";
      const targetHasPenUp = targetState.trace && targetState.trace.some((t) => t.type === "PEN" && t.action === "UP");
      const userHasPenUp = userTrace.some((u) => u.type === "PEN" && u.action === "UP");
      if (targetHasPenUp && !userHasPenUp) {
        advice = "💡 アドバイス: プログラムの最後に「PEN UP」を入れてペンを上げておくと、ピクトグラムが正面を向いてより綺麗な仕上がりになりますよ！";
      }
      return { passed: true, advice };
    }

    return {
      passed: false,
      feedback: diagnoseFailureReason({
        challenge,
        rawUserCode,
        currentState,
        targetState,
        userTrace,
        repeatCheck,
        shapeCheck,
      }),
    };
  }

  // 2. 通常問題判定（最終状態＋トレース一致、または正規化コード一致）
  let isStateMatched = false;
  if (targetState && currentState.pose) {
    const targetHasPenUp = targetState.trace && targetState.trace.some((t) => t.type === "PEN" && t.action === "UP");
    const userHasPenUp = userTrace.some((u) => u.type === "PEN" && u.action === "UP");
    const ignoreBodyAngle = targetHasPenUp && !userHasPenUp;

    const poseKeys = ["BODY", "LUA", "LLA", "RUA", "RLA", "LUL", "LLL", "RUL", "RLL"];
    const isPoseEqual = poseKeys.every((key) => {
      if (key === "BODY" && ignoreBodyAngle) return true;
      const uAngle = currentState.pose[key] || 0;
      const tAngle = targetState.pose[key] || 0;
      return Math.abs(uAngle - tAngle) < 1;
    });
    const isEmotionEqual = !targetState.emotion || currentState.emotion === targetState.emotion;
    const isItemsMatched = checkItemsMatch(targetState.items, currentState.items);

    const tX = targetState.pose.x || 0;
    const tY = targetState.pose.y || 0;
    const uX = currentState.pose.x || 0;
    const uY = currentState.pose.y || 0;
    const isMoveMatched = Math.abs(tX - uX) < 5 && Math.abs(tY - uY) < 5;

    isStateMatched = isPoseEqual && isEmotionEqual && isItemsMatched && isMoveMatched;
  }

  const isTraceMatched =
    targetState && targetState.trace && targetState.trace.length > 0
      ? checkTraceMatch(targetState.trace, userTrace)
      : true;

  const isCodeMatched = normUserCode.includes(normSampleCode);
  const passed = repeatCheck.ok && ((isStateMatched && isTraceMatched) || isCodeMatched);

  if (passed) {
    let advice = "";
    if (targetState && targetState.trace) {
      const targetHasPenUp = targetState.trace.some((t) => t.type === "PEN" && t.action === "UP");
      const userHasPenUp = userTrace.some((u) => u.type === "PEN" && u.action === "UP");
      if (targetHasPenUp && !userHasPenUp) {
        advice = "💡 アドバイス: プログラムの最後に「PEN UP」を入れてペンを上げておくと、ピクトグラムが正面を向いてより綺麗な仕上がりになりますよ！";
      }
    }
    return { passed: true, advice };
  }

  return {
    passed: false,
    feedback: diagnoseFailureReason({
      challenge,
      rawUserCode,
      currentState,
      targetState,
      userTrace,
      repeatCheck,
    }),
  };
}
