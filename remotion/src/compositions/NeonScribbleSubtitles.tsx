import React, { useMemo } from "react";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { loadFont as loadOutfit } from "@remotion/google-fonts/Outfit";
import { loadFont as loadCaveat } from "@remotion/google-fonts/Caveat";
import type { DynamicCaptionPlan, DynamicCaptionPhrase, DynamicCaptionWord } from "../lib/types";

const { fontFamily: outfitFontFamily } = loadOutfit();
const { fontFamily: caveatFontFamily } = loadCaveat();

interface Point {
  x: number;
  y: number;
}

interface BezierSegment {
  p0: Point;
  cp1: Point;
  cp2: Point;
  p1: Point;
  length: number;
}

interface DashItem {
  d: string;
  w: number;
  op: number;
}

interface FormattedWord {
  text: string;
  isScript: boolean;
  scriptColor: string;
  wordStartFrame: number;
  lineIndex: number;
}

function smoothstep(min: number, max: number, val: number): number {
  const x = Math.max(0, Math.min(1, (val - min) / (max - min)));
  return x * x * (3 - 2 * x);
}

function evalCubic(p0: Point, cp1: Point, cp2: Point, p1: Point, t: number): Point {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p0.x + 3 * mt2 * t * cp1.x + 3 * mt * t2 * cp2.x + t2 * t * p1.x,
    y: mt2 * mt * p0.y + 3 * mt2 * t * cp1.y + 3 * mt * t2 * cp2.y + t2 * t * p1.y,
  };
}

function evalCubicDerivative(p0: Point, cp1: Point, cp2: Point, p1: Point, t: number): Point {
  const mt = 1 - t;
  const t2 = t * t;
  return {
    x: 3 * mt * mt * (cp1.x - p0.x) + 6 * mt * t * (cp2.x - cp1.x) + 3 * t2 * (p1.x - cp2.x),
    y: 3 * mt * mt * (cp1.y - p0.y) + 6 * mt * t * (cp2.y - cp1.y) + 3 * t2 * (p1.y - cp2.y),
  };
}

function parseCubicPath(d: string): BezierSegment[] {
  const segments: BezierSegment[] = [];
  const tokens = d.match(/[MCLZz]|[-+]?[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?/gi);
  if (!tokens) return segments;

  let currentPoint: Point = { x: 0, y: 0 };
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token === "M" || token === "m") {
      currentPoint = {
        x: parseFloat(tokens[i + 1]),
        y: parseFloat(tokens[i + 2]),
      };
      i += 3;
    } else if (token === "C" || token === "c") {
      const cp1 = { x: parseFloat(tokens[i + 1]), y: parseFloat(tokens[i + 2]) };
      const cp2 = { x: parseFloat(tokens[i + 3]), y: parseFloat(tokens[i + 4]) };
      const p1 = { x: parseFloat(tokens[i + 5]), y: parseFloat(tokens[i + 6]) };
      const seg: BezierSegment = {
        p0: { ...currentPoint },
        cp1,
        cp2,
        p1,
        length: 0,
      };

      let len = 0;
      let prevPt = seg.p0;
      for (let s = 1; s <= 20; s++) {
        const t = s / 20;
        const pt = evalCubic(seg.p0, seg.cp1, seg.cp2, seg.p1, t);
        len += Math.hypot(pt.x - prevPt.x, pt.y - prevPt.y);
        prevPt = pt;
      }
      seg.length = len;
      segments.push(seg);
      currentPoint = p1;
      i += 7;
    } else {
      i++;
    }
  }
  return segments;
}

function generateTaperedRibbonPath(
  centerlineD: string,
  maxW: number,
  taperInRatio = 0.14,
  taperOutRatio = 0.16
): { d: string; totalLength: number } {
  const segments = parseCubicPath(centerlineD);
  if (segments.length === 0) return { d: "", totalLength: 0 };

  const totalLength = segments.reduce((sum, seg) => sum + seg.length, 0);
  const numSamples = 260;
  const leftPts: Point[] = [];
  const rightPts: Point[] = [];

  for (let i = 0; i <= numSamples; i++) {
    const u = i / numSamples;
    const s = u * totalLength;

    let accumulated = 0;
    let targetSeg = segments[0];
    let localS = 0;
    for (const seg of segments) {
      if (accumulated + seg.length >= s || seg === segments[segments.length - 1]) {
        targetSeg = seg;
        localS = s - accumulated;
        break;
      }
      accumulated += seg.length;
    }

    const t = Math.max(0, Math.min(1, targetSeg.length > 0 ? localS / targetSeg.length : 0));
    const pt = evalCubic(targetSeg.p0, targetSeg.cp1, targetSeg.cp2, targetSeg.p1, t);
    const dpt = evalCubicDerivative(targetSeg.p0, targetSeg.cp1, targetSeg.cp2, targetSeg.p1, t);
    const len = Math.hypot(dpt.x, dpt.y) || 1;
    const nx = -dpt.y / len;
    const ny = dpt.x / len;

    let scale = 1.0;
    if (u < taperInRatio) {
      scale = 0.18 + 0.82 * smoothstep(0, taperInRatio, u);
    } else if (u > 1.0 - taperOutRatio) {
      scale = 0.18 + 0.82 * (1.0 - smoothstep(1.0 - taperOutRatio, 1.0, u));
    }

    const halfW = (maxW * scale) / 2.0;
    leftPts.push({ x: pt.x + nx * halfW, y: pt.y + ny * halfW });
    rightPts.push({ x: pt.x - nx * halfW, y: pt.y - ny * halfW });
  }

  let d = `M ${leftPts[0].x.toFixed(2)} ${leftPts[0].y.toFixed(2)} `;
  for (let i = 1; i < leftPts.length; i++) {
    d += `L ${leftPts[i].x.toFixed(2)} ${leftPts[i].y.toFixed(2)} `;
  }
  for (let i = rightPts.length - 1; i >= 0; i--) {
    d += `L ${rightPts[i].x.toFixed(2)} ${rightPts[i].y.toFixed(2)} `;
  }
  d += "Z";

  return { d, totalLength };
}

function generateDashes(centerlineD: string, sw: number): DashItem[] {
  const segments = parseCubicPath(centerlineD);
  if (segments.length === 0) return [];
  const totalLength = segments.reduce((sum, seg) => sum + seg.length, 0);

  const period = 18;
  const dashLen = 10;
  const numDashes = Math.floor(totalLength / period);
  const dashes: DashItem[] = [];

  function getPt(s: number): Point {
    let accumulated = 0;
    let targetSeg = segments[0];
    let localS = 0;
    for (const seg of segments) {
      if (accumulated + seg.length >= s || seg === segments[segments.length - 1]) {
        targetSeg = seg;
        localS = s - accumulated;
        break;
      }
      accumulated += seg.length;
    }
    const t = Math.max(0, Math.min(1, targetSeg.length > 0 ? localS / targetSeg.length : 0));
    return evalCubic(targetSeg.p0, targetSeg.cp1, targetSeg.cp2, targetSeg.p1, t);
  }

  for (let i = 0; i < numDashes; i++) {
    const sStart = i * period;
    const sEnd = sStart + dashLen;
    if (sEnd > totalLength) break;

    const pA = getPt(sStart);
    const pMid = getPt(sStart + dashLen * 0.5);
    const pB = getPt(sEnd);

    const dashD = `M ${pA.x.toFixed(1)} ${pA.y.toFixed(1)} Q ${pMid.x.toFixed(1)} ${pMid.y.toFixed(1)} ${pB.x.toFixed(1)} ${pB.y.toFixed(1)}`;

    const u = sStart / totalLength;
    let w = sw;
    let op = 1.0;
    if (u < 0.12) {
      const t = u / 0.12;
      w = 1.0 + (sw - 1.0) * (t * t);
      op = 0.55 + 0.45 * t;
    } else if (u > 0.88) {
      const t = (1.0 - u) / 0.12;
      w = 1.0 + (sw - 1.0) * (t * t);
      op = 0.55 + 0.45 * t;
    }

    dashes.push({ d: dashD, w, op });
  }

  return dashes;
}

function isScriptWord(word: DynamicCaptionWord): boolean {
  if (
    word.font === "script" ||
    word.font === "Dancing Script" ||
    word.font === "Caveat" ||
    word.styleVariant === "script" ||
    word.scriptStyle === "script" ||
    word.variant === "script" ||
    (word as { type?: string }).type === "script"
  ) {
    return true;
  }
  const col = word.color?.toLowerCase();
  if (col === "#22c55e" || col === "green") return true;
  if (col === "#00f5d4" || col === "cyan") {
    if (word.font === "sans" || word.styleVariant === "sans") return false;
    return Boolean(word.emphasis);
  }
  return false;
}

interface NeonScribblePhraseProps {
  phrase: DynamicCaptionPhrase;
  phraseIndex: number;
  fps: number;
  width: number;
  height: number;
  frame: number;
}

const NeonScribblePhrase: React.FC<NeonScribblePhraseProps> = ({
  phrase,
  phraseIndex,
  fps,
  width,
  height,
  frame,
}) => {
  const ms = (frame / fps) * 1000;
  const phraseStartFrame = Math.round((phrase.startMs / 1000) * fps);

  const phraseExit =
    1 -
    interpolate(ms, [phrase.endMs - 120, phrase.endMs], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });

  const baseFontSize = phrase.words[0]?.fontSize || 84;

  const formattedWords: FormattedWord[] = useMemo(() => {
    if (
      phrase.words.length === 1 &&
      (phrase.words[0].text.trim().includes(" ") || phrase.words[0].text.includes("\n"))
    ) {
      const single = phrase.words[0];
      const linesRaw = single.text.trim().split(/\r?\n/);
      const isWholeScript = isScriptWord(single);
      const isGreen = single.color?.toLowerCase() === "#22c55e" || single.color?.toLowerCase() === "green";
      const color = isGreen ? "#22C55E" : (single.color || "#00F5D4");

      const result: FormattedWord[] = [];
      let globalWordIdx = 0;

      linesRaw.forEach((lineStr, lineIdx) => {
        const tokens = lineStr.trim().split(/\s+/).filter(Boolean);
        tokens.forEach((tok) => {
          result.push({
            text: tok,
            isScript: isWholeScript,
            scriptColor: color,
            wordStartFrame: phraseStartFrame + Math.round(globalWordIdx * 0.07 * fps),
            lineIndex: lineIdx,
          });
          globalWordIdx++;
        });
      });

      return result;
    }

    return phrase.words.map((w, i) => {
      const isScript = isScriptWord(w);
      const isGreen = w.color?.toLowerCase() === "#22c55e" || w.color?.toLowerCase() === "green";
      const color = isGreen ? "#22C55E" : (w.color || "#00F5D4");

      return {
        text: w.text,
        isScript,
        scriptColor: color,
        wordStartFrame: Math.max(
          phraseStartFrame + Math.round(i * 0.07 * fps),
          Math.round((w.startMs / 1000) * fps)
        ),
        lineIndex: w.lineIndex ?? (phrase.lineIndex ?? 0),
      };
    });
  }, [phrase, phraseStartFrame, fps]);

  const lines: FormattedWord[][] = useMemo(() => {
    const lineMap = new Map<number, FormattedWord[]>();
    formattedWords.forEach((w) => {
      const lIdx = w.lineIndex;
      if (!lineMap.has(lIdx)) {
        lineMap.set(lIdx, []);
      }
      lineMap.get(lIdx)!.push(w);
    });
    return Array.from(lineMap.entries())
      .sort(([a], [b]) => a - b)
      .map(([, words]) => words);
  }, [formattedWords]);

  const hasBadge = Boolean(
    phrase.hasBadge ||
    phrase.words.some((w) => w.hasBadge || w.decoration === "badge")
  );

  const {
    clampedTextW,
    clampedTextH,
    totalBoxW,
    totalBoxH,
    relLeft,
    relTop,
    relRight,
    relBottom,
    badgeSize,
    badgeMarginTop,
  } = useMemo(() => {
    let maxLineWidth = 0;
    lines.forEach((lineWords) => {
      let lineWidth = 0;
      lineWords.forEach((w) => {
        const charW = w.isScript
          ? baseFontSize * 1.28 * 0.48
          : baseFontSize * 0.58;
        lineWidth += w.text.length * charW;
      });
      if (lineWords.length > 1) {
        lineWidth += (lineWords.length - 1) * 16;
      }
      if (lineWidth > maxLineWidth) {
        maxLineWidth = lineWidth;
      }
    });

    const textW = Math.max(300, Math.min(width * 0.85, maxLineWidth));
    const lineHeight = baseFontSize * 1.15;
    const lineGap = 8;
    const textH = lines.length * lineHeight + Math.max(0, lines.length - 1) * lineGap;

    const bSize = Math.round(baseFontSize * 0.86);
    const bMarginTop = Math.round(baseFontSize * 0.28);
    const badgeExtra = hasBadge ? bSize + bMarginTop : 0;

    const isSide = Boolean(phrase.captionSide);
    const padX = isSide ? 30 : 80;
    const padTop = 60;
    const padBottom = 120 + badgeExtra;

    return {
      clampedTextW: textW,
      clampedTextH: textH,
      totalBoxW: textW + padX * 2,
      totalBoxH: textH + padTop + padBottom,
      relLeft: padX,
      relTop: padTop,
      relRight: padX + textW,
      relBottom: padTop + textH,
      badgeSize: bSize,
      badgeMarginTop: bMarginTop,
    };
  }, [lines, baseFontSize, width, hasBadge, phrase.captionSide]);

  const sType = useMemo((): "s-loop" | "rollercoaster-dashed" | "spiral-wave" | "none" => {
    const v = (phrase.variant || "").toLowerCase();
    const st = (phrase.scribbleType || phrase.words[0]?.scribbleType || "").toLowerCase();
    const wv = (phrase.words[0]?.styleVariant || "").toLowerCase();
    const firstWord = phrase.words[0] as (DynamicCaptionWord & { squiggleType?: string }) | undefined;

    if (
      v === "none" ||
      st === "none" ||
      v.includes("inline") ||
      v.includes("stack") ||
      v.includes("multi-line") ||
      v.includes("multi_line")
    ) {
      return "none";
    }
    if (
      st.includes("rollercoaster") ||
      v.includes("rollercoaster") ||
      wv.includes("rollercoaster") ||
      firstWord?.squiggleType === "dashed" ||
      phrase.isDashed
    ) {
      return "rollercoaster-dashed";
    }
    if (st.includes("spiral") || v.includes("spiral") || wv.includes("spiral")) {
      return "spiral-wave";
    }
    if (
      st.includes("s-loop") ||
      st.includes("s_ribbon") ||
      st.includes("s-ribbon") ||
      v.includes("s-loop") ||
      v.includes("s_ribbon") ||
      v.includes("s-ribbon")
    ) {
      return "s-loop";
    }
    if (phrase.words.every((w) => w.decoration === "none") && !phrase.scribbleType && !phrase.variant?.includes("neon_scribble")) {
      return "none";
    }
    return "s-loop";
  }, [phrase]);

  const hasScribble = sType !== "none";

  const scribbleColor = useMemo(() => {
    if (phrase.scribbleColor) return phrase.scribbleColor;
    const wordWithColor = phrase.words.find((w) => w.scribbleColor);
    if (wordWithColor?.scribbleColor) return wordWithColor.scribbleColor;
    const matchGreen = phrase.words.find(
      (w) => w.color?.toLowerCase() === "#22c55e" || w.color?.toLowerCase() === "green"
    );
    if (matchGreen) return "#22C55E";
    return "#00F5D4";
  }, [phrase]);

  const isDashed = phrase.isDashed ?? (sType === "rollercoaster-dashed");

  const centerlineD = useMemo(() => {
    const side = (phrase.captionSide || "").toLowerCase();
    const isRight = side.includes("right");
    const isLeft = side.includes("left");

    if (sType === "rollercoaster-dashed") {
      const baseY = relTop + clampedTextH + 8;
      const p0 = { x: relLeft - (isRight ? 20 : 90), y: baseY + 18 };
      const pApproach = { x: relLeft + clampedTextW * 0.1, y: baseY + 20 };
      const l1_apex = { x: relLeft + clampedTextW * 0.35, y: baseY - 16 };
      const l1_topLt = { x: relLeft + clampedTextW * 0.22, y: baseY - 14 };
      const l1_botLt = { x: relLeft + clampedTextW * 0.19, y: baseY + 10 };
      const l1_cross = { x: relLeft + clampedTextW * 0.28, y: baseY + 24 };
      const arch_apex = { x: relLeft + clampedTextW * 0.55, y: baseY - 14 };
      const l2_top = { x: relLeft + clampedTextW * 0.78, y: baseY - 12 };
      const l2_rt = { x: relLeft + clampedTextW * 0.9, y: baseY + 12 };
      const l2_bot = { x: relLeft + clampedTextW * 0.82, y: baseY + 38 };
      const l2_cross = { x: relLeft + clampedTextW * 0.75, y: baseY + 18 };
      const l2_exitArch = { x: relLeft + clampedTextW * 0.88, y: baseY - 4 };
      const qExit1 = { x: relRight + (isLeft ? 15 : 45), y: baseY + 10 };
      const qExit2 = { x: relRight + (isLeft ? 30 : 105), y: baseY + 18 };

      return (
        `M ${p0.x} ${p0.y} ` +
        `C ${p0.x + 35} ${p0.y + 2}, ${pApproach.x - 35} ${pApproach.y}, ${pApproach.x} ${pApproach.y} ` +
        `C ${pApproach.x + 35} ${pApproach.y}, ${l1_apex.x - 25} ${l1_apex.y + 18}, ${l1_apex.x} ${l1_apex.y} ` +
        `C ${l1_apex.x + 4} ${l1_apex.y - 14}, ${l1_topLt.x + 12} ${l1_topLt.y - 14}, ${l1_topLt.x} ${l1_topLt.y} ` +
        `C ${l1_topLt.x - 14} ${l1_topLt.y + 2}, ${l1_botLt.x - 4} ${l1_botLt.y - 6}, ${l1_botLt.x} ${l1_botLt.y} ` +
        `C ${l1_botLt.x + 4} ${l1_botLt.y + 14}, ${l1_cross.x - 18} ${l1_cross.y + 4}, ${l1_cross.x} ${l1_cross.y} ` +
        `C ${l1_cross.x + 45} ${l1_cross.y + 2}, ${arch_apex.x - 35} ${arch_apex.y}, ${arch_apex.x} ${arch_apex.y} ` +
        `C ${arch_apex.x + 35} ${arch_apex.y}, ${l2_top.x - 25} ${l2_top.y}, ${l2_top.x} ${l2_top.y} ` +
        `C ${l2_top.x + 25} ${l2_top.y}, ${l2_rt.x + 14} ${l2_rt.y - 10}, ${l2_rt.x} ${l2_rt.y} ` +
        `C ${l2_rt.x - 14} ${l2_rt.y + 20}, ${l2_bot.x + 16} ${l2_bot.y + 6}, ${l2_bot.x} ${l2_bot.y} ` +
        `C ${l2_bot.x - 18} ${l2_bot.y - 6}, ${l2_cross.x - 10} ${l2_cross.y + 12}, ${l2_cross.x} ${l2_cross.y} ` +
        `C ${l2_cross.x + 14} ${l2_cross.y - 18}, ${l2_exitArch.x - 25} ${l2_exitArch.y}, ${l2_exitArch.x} ${l2_exitArch.y} ` +
        `C ${l2_exitArch.x + 35} ${l2_exitArch.y}, ${qExit1.x - 25} ${qExit1.y}, ${qExit1.x} ${qExit1.y} ` +
        `C ${qExit1.x + 25} ${qExit1.y}, ${qExit2.x - 25} ${qExit2.y}, ${qExit2.x} ${qExit2.y}`
      );
    }

    if (sType === "spiral-wave") {
      const baseY = relBottom + 12;
      const midX = relLeft + clampedTextW * 0.48;
      const p0 = { x: relLeft - (isRight ? 20 : 75), y: baseY - 4 };
      const p1 = { x: relLeft - 50, y: baseY - 5 };
      const p2 = { x: relLeft - 30, y: baseY - 6 };
      const p3 = { x: relLeft - 10, y: baseY - 6 };
      const q0 = { x: relRight + (isLeft ? 10 : 20), y: baseY + 8 };
      const q1 = { x: relRight + (isLeft ? 20 : 40), y: baseY + 10 };
      const q2 = { x: relRight + (isLeft ? 30 : 60), y: baseY + 13 };
      const q3 = { x: relRight + (isLeft ? 40 : 80), y: baseY + 16 };

      return (
        `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} ` +
        `C ${(p0.x + 8).toFixed(1)} ${p0.y.toFixed(1)}, ${(p1.x - 8).toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} ` +
        `C ${(p1.x + 8).toFixed(1)} ${p1.y.toFixed(1)}, ${(p2.x - 8).toFixed(1)} ${p2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} ` +
        `C ${(p2.x + 8).toFixed(1)} ${p2.y.toFixed(1)}, ${(p3.x - 8).toFixed(1)} ${p3.y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)} ` +
        `C ${(relLeft + 20).toFixed(1)} ${(baseY - 2).toFixed(1)}, ${(midX - 70).toFixed(1)} ${(baseY + 28).toFixed(1)}, ${(midX - 25).toFixed(1)} ${(baseY + 14).toFixed(1)} ` +
        `C ${(midX - 5).toFixed(1)} ${(baseY + 6).toFixed(1)}, ${(midX + 22).toFixed(1)} ${(baseY - 18).toFixed(1)}, ${(midX + 8).toFixed(1)} ${(baseY - 34).toFixed(1)} ` +
        `C ${(midX - 14).toFixed(1)} ${(baseY - 38).toFixed(1)}, ${(midX - 20).toFixed(1)} ${(baseY - 8).toFixed(1)}, ${(midX + 15).toFixed(1)} ${(baseY + 22).toFixed(1)} ` +
        `C ${(midX + 60).toFixed(1)} ${(baseY + 34).toFixed(1)}, ${(relRight - 50).toFixed(1)} ${(baseY - 18).toFixed(1)}, ${(relRight - 20).toFixed(1)} ${(baseY - 12).toFixed(1)} ` +
        `C ${(relRight - 2).toFixed(1)} ${(baseY - 8).toFixed(1)}, ${(relRight + 12).toFixed(1)} ${(baseY - 26).toFixed(1)}, ${(relRight + 2).toFixed(1)} ${(baseY - 34).toFixed(1)} ` +
        `C ${(relRight - 12).toFixed(1)} ${(baseY - 34).toFixed(1)}, ${(relRight - 6).toFixed(1)} ${(baseY - 12).toFixed(1)}, ${q0.x.toFixed(1)} ${q0.y.toFixed(1)} ` +
        `C ${(q0.x + 7).toFixed(1)} ${(q0.y + 1).toFixed(1)}, ${(q1.x - 7).toFixed(1)} ${(q1.y).toFixed(1)}, ${q1.x.toFixed(1)} ${q1.y.toFixed(1)} ` +
        `C ${(q1.x + 7).toFixed(1)} ${(q1.y + 1).toFixed(1)}, ${(q2.x - 7).toFixed(1)} ${(q2.y).toFixed(1)}, ${q2.x.toFixed(1)} ${q2.y.toFixed(1)} ` +
        `C ${(q2.x + 7).toFixed(1)} ${(q2.y + 1).toFixed(1)}, ${(q3.x - 7).toFixed(1)} ${(q3.y).toFixed(1)}, ${q3.x.toFixed(1)} ${q3.y.toFixed(1)}`
      );
    }

    if (sType === "s-loop") {
      const midY = relTop + clampedTextH * 0.52;
      const p0 = { x: relLeft - (isRight ? 15 : 85), y: midY + 12 };
      const p1 = { x: relLeft + clampedTextW * 0.35, y: midY - 6 };
      const p2 = { x: relLeft + clampedTextW * 0.75, y: midY - 14 };
      const pApproach = { x: relRight - 10, y: midY - 16 };
      const rTop = { x: relRight + (isLeft ? 18 : 42), y: midY - 16 };
      const rOut = { x: relRight + (isLeft ? 24 : 58), y: midY + 10 };
      const rBot = { x: relRight + (isLeft ? 22 : 52), y: midY + 32 };
      const rReturn = { x: relRight + (isLeft ? 6 : 12), y: midY + 48 };
      const m1 = { x: relLeft + clampedTextW * 0.55, y: midY + 54 };
      const m2 = { x: relLeft + clampedTextW * 0.2, y: midY + 48 };
      const lTop = { x: relLeft - (isRight ? 10 : 22), y: midY + 42 };
      const lOut = { x: relLeft - (isRight ? 16 : 54), y: midY + 58 };
      const lBot = { x: relLeft - (isRight ? 15 : 52), y: midY + 80 };
      const lReturn = { x: relLeft - (isRight ? 5 : 10), y: midY + 95 };
      const b1 = { x: relLeft + clampedTextW * 0.3, y: midY + 104 };
      const b2 = { x: relLeft + clampedTextW * 0.65, y: midY + 122 };
      const qExit = { x: relLeft + clampedTextW * 0.98, y: midY + 158 };

      return (
        `M ${p0.x} ${p0.y} ` +
        `C ${p0.x + 30} ${p0.y - 8}, ${p1.x - 40} ${p1.y}, ${p1.x} ${p1.y} ` +
        `C ${p1.x + 40} ${p1.y}, ${p2.x - 40} ${p2.y}, ${p2.x} ${p2.y} ` +
        `C ${p2.x + 40} ${p2.y}, ${pApproach.x - 20} ${pApproach.y}, ${pApproach.x} ${pApproach.y} ` +
        `C ${rTop.x} ${rTop.y}, ${rOut.x} ${rOut.y}, ${rBot.x} ${rBot.y} ` +
        `C ${rBot.x - 4} ${rBot.y + 12}, ${rReturn.x + 15} ${rReturn.y - 4}, ${rReturn.x} ${rReturn.y} ` +
        `C ${m1.x + 40} ${m1.y}, ${m1.x - 40} ${m1.y}, ${m2.x} ${m2.y} ` +
        `C ${lTop.x} ${lTop.y}, ${lOut.x} ${lOut.y}, ${lBot.x} ${lBot.y} ` +
        `C ${lBot.x + 2} ${lBot.y + 12}, ${lReturn.x - 14} ${lReturn.y - 2}, ${lReturn.x} ${lReturn.y} ` +
        `C ${b1.x - 30} ${b1.y - 2}, ${b1.x + 30} ${b1.y + 2}, ${b2.x} ${b2.y} ` +
        `C ${b2.x + 40} ${b2.y + 6}, ${qExit.x - 30} ${qExit.y - 12}, ${qExit.x} ${qExit.y}`
      );
    }

    return "";
  }, [sType, relLeft, relRight, relTop, relBottom, clampedTextW, clampedTextH, phrase.captionSide]);

  const sw = 4.0;
  const { ribbonWide, ribbonMid, ribbonCore, ribbonHighlight, totalLength, dashes } = useMemo(() => {
    if (!hasScribble || !centerlineD) {
      return {
        ribbonWide: "",
        ribbonMid: "",
        ribbonCore: "",
        ribbonHighlight: "",
        totalLength: 0,
        dashes: [],
      };
    }

    if (isDashed) {
      const dList = generateDashes(centerlineD, sw);
      const segs = parseCubicPath(centerlineD);
      const tLen = segs.reduce((sum, s) => sum + s.length, 0);
      return {
        ribbonWide: "",
        ribbonMid: "",
        ribbonCore: "",
        ribbonHighlight: "",
        totalLength: tLen,
        dashes: dList,
      };
    }

    const wide = generateTaperedRibbonPath(centerlineD, sw * 3.8, 0.14, 0.16);
    const mid = generateTaperedRibbonPath(centerlineD, sw * 2.0, 0.14, 0.16);
    const core = generateTaperedRibbonPath(centerlineD, sw, 0.14, 0.16);
    const hi = generateTaperedRibbonPath(centerlineD, sw * 0.35, 0.14, 0.16);

    return {
      ribbonWide: wide.d,
      ribbonMid: mid.d,
      ribbonCore: core.d,
      ribbonHighlight: hi.d,
      totalLength: core.totalLength,
      dashes: [],
    };
  }, [centerlineD, isDashed, hasScribble]);

  const delayFrames = Math.round(0.12 * fps);
  const drawDurationFrames = Math.round(0.85 * fps);
  const drawElapsed = frame - (phraseStartFrame + delayFrames);

  const rawProgress = drawElapsed <= 0 ? 0 : Math.min(1, drawElapsed / drawDurationFrames);
  const easedProgress = Easing.bezier(0.16, 1, 0.3, 1)(rawProgress);
  const strokeDashoffset = totalLength * (1 - easedProgress);
  const maskOpacity = interpolate(rawProgress, [0, 0.15], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const posX = useMemo(() => {
    const side = (phrase.captionSide || "").toLowerCase();
    let x = width / 2;
    if (side.includes("left")) {
      x = phrase.verticalSlot === "head" ? width * 0.22 : width * 0.26;
    } else if (side.includes("right")) {
      x = phrase.verticalSlot === "head" ? width * 0.78 : width * 0.74;
    }
    const halfW = totalBoxW / 2;
    return Math.max(halfW + 24, Math.min(width - halfW - 24, x));
  }, [phrase.captionSide, phrase.verticalSlot, width, totalBoxW]);

  const posY = useMemo(() => {
    const side = (phrase.captionSide || "").toLowerCase();
    if (phrase.words[0]?.y && phrase.words[0].y > 0) {
      return Math.max(height * 0.22, Math.min(height * 0.82, phrase.words[0].y));
    }
    if (side) {
      return height * (phrase.verticalSlot === "head" ? 0.32 : 0.52);
    }
    return height * 0.78;
  }, [phrase, height]);

  const maskId = `ribbonDrawMask-${phraseIndex}`;

  const badgeStartFrame = phraseStartFrame + Math.round(0.12 * fps);
  const badgeSpring = spring({
    frame: frame - badgeStartFrame,
    fps,
    config: { mass: 0.4, stiffness: 280, damping: 14 },
  });
  const badgeScale = interpolate(badgeSpring, [0, 1], [0.85, 1]);
  const badgeTranslateY = interpolate(badgeSpring, [0, 1], [18, 0]);
  const badgeOpacity =
    frame < badgeStartFrame
      ? 0
      : interpolate(badgeSpring, [0, 0.6], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });

  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        opacity: phraseExit,
      }}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Caveat:wght@700&family=Outfit:wght@700&display=swap');
      `}</style>
      <div
        style={{
          position: "absolute",
          left: posX,
          top: posY,
          transform: "translate(-50%, -50%)",
          width: totalBoxW,
          height: totalBoxH,
          userSelect: "none",
          pointerEvents: "none",
        }}
        aria-label={formattedWords.map((w) => w.text).join(" ")}
      >
        <div
          style={{
            position: "absolute",
            left: relLeft,
            top: relTop,
            width: clampedTextW,
            height: clampedTextH,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            zIndex: 6,
          }}
        >
          {lines.map((lineWords, lineIdx) => (
            <div
              key={lineIdx}
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "center",
                gap: 16,
                position: "relative",
              }}
            >
              {lineWords.map((w, idx) => {
                const springVal = spring({
                  frame: frame - w.wordStartFrame,
                  fps,
                  config: { mass: 0.4, stiffness: 280, damping: 14 },
                });

                const scale = interpolate(springVal, [0, 1], [0.85, 1]);
                const translateY = interpolate(springVal, [0, 1], [18, 0]);
                const opacity =
                  frame < w.wordStartFrame
                    ? 0
                    : interpolate(springVal, [0, 0.6], [0, 1], {
                        extrapolateLeft: "clamp",
                        extrapolateRight: "clamp",
                      });

                const isGreen = w.scriptColor === "#22C55E";

                if (w.isScript) {
                  return (
                    <span
                      key={idx}
                      style={{
                        fontFamily: caveatFontFamily,
                        fontWeight: 700,
                        fontStyle: "italic",
                        fontSize: Math.round(baseFontSize * 1.28),
                        lineHeight: 0.95,
                        display: "inline-block",
                        position: "relative",
                        padding: "0 4px",
                        color: w.scriptColor,
                        textShadow: isGreen
                          ? "0 0 6px rgba(34, 197, 94, 0.9), 0 0 18px rgba(34, 197, 94, 0.75), 0 0 36px rgba(34, 197, 94, 0.4)"
                          : "0 0 6px rgba(0, 245, 212, 0.9), 0 0 16px rgba(0, 245, 212, 0.75), 0 0 32px rgba(0, 245, 212, 0.4)",
                        transform: `translateY(${translateY}px) scale(${scale})`,
                        opacity,
                        transition: "none",
                      }}
                    >
                      {w.text}
                    </span>
                  );
                }

                return (
                  <span
                    key={idx}
                    style={{
                      fontFamily: outfitFontFamily,
                      fontWeight: 700,
                      fontSize: baseFontSize,
                      color: "#FFFFFF",
                      letterSpacing: "-0.015em",
                      lineHeight: 1.05,
                      textShadow: "0 3px 12px rgba(0, 0, 0, 0.95)",
                      display: "inline-block",
                      transform: `translateY(${translateY}px) scale(${scale})`,
                      opacity,
                      transition: "none",
                    }}
                  >
                    {w.text}
                  </span>
                );
              })}
            </div>
          ))}
        </div>

        {hasBadge && (
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: relBottom + badgeMarginTop,
              transform: `translateX(-50%) translateY(${badgeTranslateY}px) scale(${badgeScale})`,
              width: badgeSize,
              height: badgeSize,
              background: "#0B0E17",
              border: `${Math.max(2.5, Math.round(badgeSize * 0.05))}px solid #FFFFFF`,
              borderRadius: Math.round(badgeSize * 0.28),
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 12px 30px rgba(0, 0, 0, 0.85), 0 0 20px rgba(34, 197, 94, 0.25)",
              zIndex: 7,
              opacity: badgeOpacity,
            }}
          >
            <svg
              style={{
                width: Math.round(badgeSize * 0.64),
                height: Math.round(badgeSize * 0.64),
                fill: "#22C55E",
                filter: "drop-shadow(0 0 8px rgba(34, 197, 94, 0.8))",
              }}
              viewBox="0 0 24 24"
            >
              <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
            </svg>
          </div>
        )}

        {hasScribble && (
          <svg
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              overflow: "visible",
              pointerEvents: "none",
              zIndex: 4,
            }}
            viewBox={`0 0 ${totalBoxW} ${totalBoxH}`}
          >
            <defs>
              <mask
                id={maskId}
                maskUnits="userSpaceOnUse"
                x="-200"
                y="-200"
                width={totalBoxW + 400}
                height={totalBoxH + 400}
              >
                <path
                  d={centerlineD}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth={75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={`${totalLength} ${totalLength}`}
                  strokeDashoffset={strokeDashoffset}
                  opacity={maskOpacity}
                />
              </mask>
            </defs>

            <g mask={`url(#${maskId})`}>
              {isDashed ? (
                <>
                  {dashes.map((dash, i) => (
                    <React.Fragment key={i}>
                      <path
                        d={dash.d}
                        stroke={scribbleColor}
                        strokeWidth={dash.w}
                        strokeLinecap="round"
                        fill="none"
                        style={{
                          opacity: dash.op,
                          filter: `drop-shadow(0 0 ${Math.max(2, dash.w * 1.5)}px ${scribbleColor}) drop-shadow(0 0 ${Math.max(4, dash.w * 3.5)}px ${scribbleColor})`,
                        }}
                      />
                      {dash.w >= 2.8 && (
                        <path
                          d={dash.d}
                          stroke="#FFFFFF"
                          strokeWidth={dash.w * 0.32}
                          strokeLinecap="round"
                          fill="none"
                          style={{ opacity: 0.7 }}
                        />
                      )}
                    </React.Fragment>
                  ))}
                </>
              ) : (
                <>
                  <path
                    d={ribbonWide}
                    fill={scribbleColor}
                    stroke="none"
                    style={{
                      opacity: 0.55,
                      filter: "blur(12px)",
                    }}
                  />
                  <path
                    d={ribbonMid}
                    fill={scribbleColor}
                    stroke="none"
                    style={{
                      opacity: 0.85,
                      filter: `blur(5px) drop-shadow(0 0 10px ${scribbleColor})`,
                    }}
                  />
                  <path
                    d={ribbonCore}
                    fill={scribbleColor}
                    stroke="none"
                    style={{
                      opacity: 1.0,
                      filter: `drop-shadow(0 0 6px ${scribbleColor}) drop-shadow(0 0 18px ${scribbleColor})`,
                    }}
                  />
                  <path
                    d={ribbonHighlight}
                    fill="#FFFFFF"
                    stroke="none"
                    style={{
                      opacity: 0.85,
                      mixBlendMode: "screen",
                    }}
                  />
                </>
              )}
            </g>
          </svg>
        )}
      </div>
    </AbsoluteFill>
  );
};

export const NeonScribbleSubtitles: React.FC<{ plan: DynamicCaptionPlan }> = ({
  plan,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const ms = (frame / fps) * 1000;

  const phraseIndex = plan.phrases.findIndex(
    (p) => ms >= p.startMs && ms < p.endMs
  );
  if (phraseIndex === -1) {
    return null;
  }

  const phrase = plan.phrases[phraseIndex];

  return (
    <NeonScribblePhrase
      key={`phrase-${phraseIndex}-${phrase.startMs}`}
      phrase={phrase}
      phraseIndex={phraseIndex}
      fps={fps}
      width={width}
      height={height}
      frame={frame}
    />
  );
};

