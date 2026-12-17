import React, { useMemo } from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { loadFont as loadSpaceGrotesk } from "@remotion/google-fonts/SpaceGrotesk";
import { loadFont as loadInstrumentSerif } from "@remotion/google-fonts/InstrumentSerif";
import type {
  DynamicCaptionPhrase,
  DynamicCaptionPlan,
  DynamicCaptionWord,
} from "../lib/types";

const { fontFamily: sansFamily } = loadSpaceGrotesk("normal", {
  weights: ["700"],
  subsets: ["latin"],
});
const { fontFamily: serifFamily } = loadInstrumentSerif("italic", {
  weights: ["400"],
  subsets: ["latin"],
});

interface SplitContrastProps {
  plan: DynamicCaptionPlan;
}

export const SplitContrastSubtitles: React.FC<SplitContrastProps> = ({ plan }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeMs = (frame / fps) * 1000;
  const phraseIndex = useMemo(
    () =>
      plan.phrases.findIndex(
        (phrase) => timeMs >= phrase.startMs && timeMs < phrase.endMs
      ),
    [plan.phrases, timeMs]
  );

  if (phraseIndex === -1) return null;
  const phrase = plan.phrases[phraseIndex];
  return (
    <AbsoluteFill>
      <SplitContrastPhrase key={phraseIndex} phrase={phrase} plan={plan} frame={frame} fps={fps} />
    </AbsoluteFill>
  );
};

interface PhraseProps {
  phrase: DynamicCaptionPhrase;
  plan: DynamicCaptionPlan;
  frame: number;
  fps: number;
}

const SplitContrastPhrase: React.FC<PhraseProps> = ({ phrase, plan, frame, fps }) => {
  const { width, height } = useVideoConfig();
  const timeMs = (frame / fps) * 1000;

  const layout = useMemo(() => {
    const words = phrase.words || [];
    const rowsMap = new Map<number, DynamicCaptionWord[]>();
    words.forEach((word, index) => {
      const lineIdx = typeof word.lineIndex === "number" ? word.lineIndex : 0;
      if (!rowsMap.has(lineIdx)) rowsMap.set(lineIdx, []);
      rowsMap.get(lineIdx)!.push({ ...word, __index: index } as DynamicCaptionWord);
    });
    const rows = Array.from(rowsMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, wordsInRow]) => wordsInRow);

    let minX = Infinity;
    let maxX = -Infinity;
    let maxFs = words[0]?.fontSize ?? 52;
    words.forEach((word) => {
      const w = word.width || (word.fontSize || 52) * 0.6 * String(word.text || "").length;
      const cx = word.x || width / 2;
      minX = Math.min(minX, cx - w / 2);
      maxX = Math.max(maxX, cx + w / 2);
      maxFs = Math.max(maxFs, word.fontSize || 52);
    });

    const boxW = Number.isFinite(maxX - minX) ? maxX - minX : (words[0]?.width ?? width * 0.4);
    const side = (phrase.captionSide || "").toLowerCase();
    let posX = words[0]?.x && words[0].x > 0 ? (minX + maxX) / 2 : width / 2;
    if (!(words[0]?.x && words[0].x > 0)) {
      if (side.includes("left")) posX = width * 0.28;
      else if (side.includes("right")) posX = width * 0.72;
    }
    const halfW = Math.max(boxW / 2, 8);
    posX = Math.max(halfW + 24, Math.min(width - halfW - 24, posX));

    let posY = words[0]?.y && words[0].y > 0 ? words[0].y : height * (side ? 0.35 : 0.78);
    posY = Math.max(height * 0.22, Math.min(height * 0.82, posY));
    return { rows, posX, posY, rowFontSize: maxFs };
  }, [phrase, wordsDependency(phrase), width, height]);

  const words = phrase.words || [];
  let activeIndex = -1;
  words.forEach((word, index) => {
    if (timeMs >= word.startMs) activeIndex = index;
  });
  const accent = (plan as any).highlightColor || "#38BDF8";

  return (
    <div
      style={{
        position: "absolute",
        left: layout.posX,
        top: layout.posY,
        transform: "translate(-50%, -50%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 6,
        maxWidth: width - 48,
      }}
    >
      {layout.rows.map((row, rowIdx) => (
        <div
          key={rowIdx}
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "baseline",
            justifyContent: "center",
            gap: 10,
            flexWrap: "nowrap",
          }}
        >
          {row.map((word) => {
            const originalIndex = (word as any).__index as number;
            const isActive = originalIndex === activeIndex;
            const isStarted = timeMs >= word.startMs;
            const localFrame = frame - Math.round((word.startMs / 1000) * fps);
            const sp = isStarted
              ? spring({
                  frame: Math.max(0, localFrame),
                  fps,
                  config: { mass: 0.5, stiffness: 260, damping: 18 },
                  durationInFrames: 12,
                })
              : 0;
            const isEmphasis = Boolean(word.emphasis);
            const script = isEmphasis || word.styleVariant === "script";
            const opacity = isStarted ? interpolate(sp, [0, 1], [0.35, 1], { extrapolateRight: "clamp" }) : 0.35;
            const translateY = isStarted ? interpolate(sp, [0, 1], [8, 0], { extrapolateRight: "clamp" }) : 8;
            const scale = isEmphasis
              ? interpolate(sp, [0, 0.72, 1], [0.94, 1.04, 1.0], { extrapolateRight: "clamp" })
              : 1;
            return (
              <span
                key={originalIndex}
                style={{
                  display: "inline-block",
                  fontFamily: script ? `${serifFamily}, Georgia, serif` : `${sansFamily}, Arial, sans-serif`,
                  fontStyle: script ? "italic" : "normal",
                  fontWeight: script ? 400 : 700,
                  fontSize: (word.fontSize || layout.rowFontSize) * (script ? 1.24 : 1),
                  lineHeight: 1.04,
                  color: isEmphasis ? accent : word.color || "#FFFFFF",
                  opacity,
                  transform: `translateY(${translateY}px) scale(${scale})`,
                  textShadow: "0 2px 6px rgba(0,0,0,0.55)",
                  whiteSpace: "nowrap",
                }}
              >
                {word.text}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};

function wordsDependency(phrase: DynamicCaptionPhrase): string {
  return (phrase.words || []).map((w) => `${w.text}-${w.lineIndex ?? 0}`).join("|");
}
