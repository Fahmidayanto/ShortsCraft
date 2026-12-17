import React, { useMemo } from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { loadFont as loadSpaceGrotesk } from "@remotion/google-fonts/SpaceGrotesk";
import type {
  DynamicCaptionPhrase,
  DynamicCaptionPlan,
  DynamicCaptionWord,
} from "../lib/types";

const { fontFamily: sansFamily } = loadSpaceGrotesk("normal", {
  weights: ["700"],
  subsets: ["latin"],
});

interface KineticPopProps {
  plan: DynamicCaptionPlan;
}

export const KineticPopSubtitles: React.FC<KineticPopProps> = ({ plan }) => {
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
      <KineticPopPhrase key={phraseIndex} phrase={phrase} plan={plan} frame={frame} fps={fps} />
    </AbsoluteFill>
  );
};

interface PhraseProps {
  phrase: DynamicCaptionPhrase;
  plan: DynamicCaptionPlan;
  frame: number;
  fps: number;
}

const KineticPopPhrase: React.FC<PhraseProps> = ({ phrase, plan, frame, fps }) => {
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
    let maxFs = words[0]?.fontSize ?? 50;
    words.forEach((word) => {
      const w = word.width || (word.fontSize || 50) * 0.6 * String(word.text || "").length;
      const cx = word.x || width / 2;
      minX = Math.min(minX, cx - w / 2);
      maxX = Math.max(maxX, cx + w / 2);
      maxFs = Math.max(maxFs, word.fontSize || 50);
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
        gap: 4,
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
            gap: 12,
            flexWrap: "nowrap",
          }}
        >
          {row.map((word) => {
            const originalIndex = (word as any).__index as number;
            const isActive = originalIndex === activeIndex;
            const isStarted = timeMs >= word.startMs;
            const localFrame = frame - Math.round((word.startMs / 1000) * fps);
            const sp = isActive
              ? spring({
                  frame: Math.max(0, localFrame),
                  fps,
                  config: { mass: 0.42, stiffness: 300, damping: 14 },
                  durationInFrames: 12,
                })
              : 0;
            const popScale = isActive ? interpolate(sp, [0, 1], [1.0, 1.18], { extrapolateRight: "clamp" }) : 1;
            const popY = isActive ? interpolate(sp, [0, 1], [0, -4], { extrapolateRight: "clamp" }) : 0;
            const color = isActive
              ? (word.emphasis ? "#FACC15" : accent)
              : "#FFFFFF";
            const opacity = isActive ? 1 : isStarted ? 1 : 0.55;
            const scale = isActive ? popScale : isStarted ? 1 : 0.94;
            const translateY = isActive ? popY : isStarted ? 0 : 4;
            return (
              <span
                key={originalIndex}
                style={{
                  display: "inline-block",
                  fontFamily: `${sansFamily}, Arial, sans-serif`,
                  fontWeight: 700,
                  fontSize: word.fontSize || layout.rowFontSize,
                  lineHeight: 1.02,
                  letterSpacing: "0.01em",
                  color,
                  opacity,
                  transform: `translateY(${translateY}px) scale(${scale})`,
                  transformOrigin: "center bottom",
                  textShadow: "0 2px 8px rgba(0,0,0,0.6)",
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
