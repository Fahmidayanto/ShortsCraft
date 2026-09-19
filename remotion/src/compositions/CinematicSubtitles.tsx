import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { DynamicCaptionPlan, DynamicCaptionWord } from "../lib/types";

// ─── Neon glow SVG filter per color ──────────────────────────────────────────

function GlowFilters() {
  const glowColors = [
    { id: "glow-yellow", color: "#E8FF00" },
    { id: "glow-orange", color: "#FF8C00" },
    { id: "glow-purple", color: "#C840FF" },
    { id: "glow-white", color: "#FFFFFF" },
    { id: "glow-green", color: "#82FF00" },
    { id: "glow-cyan", color: "#00E5FF" },
  ];
  return (
    <defs>
      {glowColors.map(({ id, color }) => (
        <filter key={id} id={id} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="6" result="blur1" />
          <feGaussianBlur in="SourceGraphic" stdDeviation="12" result="blur2" />
          <feColorMatrix
            in="blur2"
            type="matrix"
            values={`0 0 0 0 ${hexR(color)} 0 0 0 0 ${hexG(color)} 0 0 0 0 ${hexB(color)} 0 0 0 0.7 0`}
            result="colored"
          />
          <feMerge>
            <feMergeNode in="colored" />
            <feMergeNode in="blur1" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      ))}
    </defs>
  );
}

function hexR(hex: string) {
  return parseInt(hex.slice(1, 3), 16) / 255;
}
function hexG(hex: string) {
  return parseInt(hex.slice(3, 5), 16) / 255;
}
function hexB(hex: string) {
  return parseInt(hex.slice(5, 7), 16) / 255;
}

function glowFilterId(color: string): string {
  const map: Record<string, string> = {
    "#E8FF00": "glow-yellow",
    "#FF8C00": "glow-orange",
    "#C840FF": "glow-purple",
    "#FFFFFF": "glow-white",
    "#82FF00": "glow-green",
    "#00E5FF": "glow-cyan",
  };
  return map[color.toUpperCase()] ?? map[color] ?? "glow-white";
}

// ─── Squiggly underline ───────────────────────────────────────────────────────

interface SquigglyLineProps {
  x0: number;
  y: number;
  x1: number;
  color: string;
  type: "dashed" | "solid" | "zigzag";
  startFrame: number;
  fps: number;
  currentFrame: number;
}

function SquigglyLine({
  x0,
  y,
  x1,
  color,
  type,
  startFrame,
  fps,
  currentFrame,
}: SquigglyLineProps) {
  const drawFrames = Math.round(fps * 0.65);
  const elapsed = currentFrame - startFrame;
  const progress = Math.min(1, Math.max(0, elapsed / drawFrames));

  const totalLen = x1 - x0;

  if (type === "dashed") {
    // Straight dashed line — reveal via clipPath width
    const revealWidth = totalLen * progress;
    return (
      <line
        x1={x0}
        y1={y}
        x2={x0 + revealWidth}
        y2={y}
        stroke={color}
        strokeWidth={3}
        strokeDasharray="10 6"
        strokeLinecap="round"
        opacity={0.9}
      />
    );
  }

  if (type === "zigzag") {
    // Build zigzag polyline points
    const amplitude = 8;
    const step = 18;
    const allPoints: string[] = [];
    for (let px = x0; px <= x1; px += step) {
      const idx = Math.floor((px - x0) / step);
      allPoints.push(`${px},${y + (idx % 2 === 0 ? -amplitude : amplitude)}`);
    }
    allPoints.push(`${x1},${y}`);

    // Reveal proportional points
    const visibleCount = Math.max(2, Math.ceil(allPoints.length * progress));
    const pts = allPoints.slice(0, visibleCount).join(" ");

    return (
      <polyline
        points={pts}
        stroke={color}
        strokeWidth={3}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.95}
      />
    );
  }

  // Solid bezier wave
  const mid = (x0 + x1) / 2;
  const cp1x = x0 + totalLen * 0.25;
  const cp2x = x0 + totalLen * 0.75;
  const wave = 10;

  // Approximate path length for dashoffset animation
  const approxLen = totalLen * 1.15;
  const dashOffset = approxLen * (1 - progress);

  return (
    <path
      d={`M ${x0} ${y} C ${cp1x} ${y - wave} ${cp2x} ${y + wave} ${mid} ${y} C ${mid + totalLen * 0.1} ${y - wave * 0.8} ${cp2x + 20} ${y + wave * 0.6} ${x1} ${y}`}
      stroke={color}
      strokeWidth={3.5}
      fill="none"
      strokeLinecap="round"
      strokeDasharray={approxLen}
      strokeDashoffset={dashOffset}
      opacity={0.95}
    />
  );
}

// ─── Floating emoji ───────────────────────────────────────────────────────────

interface FloatingEmojiProps {
  emoji: string;
  cx: number;
  cy: number;
  startFrame: number;
  fps: number;
  currentFrame: number;
}

function FloatingEmoji({
  emoji,
  cx,
  cy,
  startFrame,
  fps,
  currentFrame,
}: FloatingEmojiProps) {
  const elapsed = currentFrame - startFrame;
  const enterSpring = spring({
    frame: elapsed,
    fps,
    durationInFrames: Math.round(fps * 0.6),
    config: { damping: 10, stiffness: 160 },
  });
  const translateY = interpolate(enterSpring, [0, 1], [40, 0]);
  const scale = interpolate(enterSpring, [0, 1], [0.4, 1]);
  const opacity = Math.min(1, enterSpring);

  return (
    <text
      x={cx}
      y={cy}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={56}
      opacity={opacity}
      transform={`translate(${cx} ${cy}) scale(${scale}) translate(${-cx} ${-cy}) translate(0 ${translateY})`}
    >
      {emoji}
    </text>
  );
}

// ─── Word token renderer ──────────────────────────────────────────────────────

interface WordTokenProps {
  word: DynamicCaptionWord;
  plan: DynamicCaptionPlan;
  currentFrame: number;
  fps: number;
  opacity: number;
}

function WordToken({ word, plan, currentFrame, fps, opacity }: WordTokenProps) {
  const startFrame = (word.startMs / 1000) * fps;
  const elapsed = currentFrame - startFrame;

  const enterSpring = spring({
    frame: elapsed,
    fps,
    durationInFrames: Math.round(fps * 0.3),
    config: { damping: 14, stiffness: 200 },
  });

  const scale = interpolate(enterSpring, [0, 1], [0.72, 1]);
  const wordOpacity = Math.min(1, enterSpring) * opacity;

  const styleVariant = word.styleVariant ?? word.font ?? "regular";
  const isScript = styleVariant === "script" || styleVariant === "neon_script";
  const isSpaced = styleVariant === "spaced" || styleVariant === "letter_space";

  let fontFamily = plan.fontFamily;
  let fontStyle: "normal" | "italic" = "normal";
  let fontSize = word.fontSize;
  let letterSpacing = 0;
  let filterId: string | null = null;

  if (isScript) {
    fontFamily = "Dancing Script, Pacifico, cursive";
    fontStyle = "italic";
    fontSize = word.fontSize * 1.12;
    filterId = glowFilterId(word.color);
  } else if (isSpaced) {
    fontFamily = "Courier New, Courier, monospace";
    letterSpacing = word.fontSize * 0.22;
  }

  const stroke = word.borderColor ?? plan.borderColor;
  const strokeWidth = ((word.borderWidth ?? plan.borderWidth) ?? 2) * 2;

  const transform = `translate(${word.x} ${word.y}) rotate(${word.rotation ?? 0}) scale(${scale})`;

  return (
    <g opacity={wordOpacity} filter={filterId ? `url(#${filterId})` : undefined}>
      {/* Stroke pass for legibility */}
      <text
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily={fontFamily}
        fontStyle={fontStyle}
        fontWeight={isSpaced ? 400 : 900}
        fontSize={fontSize}
        letterSpacing={letterSpacing}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        paintOrder="stroke fill"
        fill={word.color}
        transform={transform}
      >
        {word.text}
      </text>
    </g>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export const CinematicSubtitles: React.FC<{ plan: DynamicCaptionPlan }> = ({
  plan,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const ms = (frame / fps) * 1000;

  const phrase = plan.phrases.find(
    (p) => ms >= p.startMs && ms < p.endMs
  );

  if (!phrase) return null;

  // Phrase fade-in / fade-out
  const phraseEnter = interpolate(
    ms,
    [phrase.startMs, phrase.startMs + 200],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const phraseExit = interpolate(
    ms,
    [phrase.endMs - 180, phrase.endMs],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const phraseOpacity = phraseEnter * phraseExit;

  const activeWords = phrase.words.filter(
    (w) => ms >= w.startMs && ms < w.endMs
  );

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${plan.width} ${plan.height}`}
        preserveAspectRatio="none"
        style={{ overflow: "visible" }}
        aria-label={phrase.words.map((w) => w.text).join(" ")}
      >
        <GlowFilters />

        {activeWords.map((word, idx) => {
          const styleVariant = word.styleVariant ?? word.font ?? "regular";
          const isScript =
            styleVariant === "script" || styleVariant === "neon_script";
          const isSpaced =
            styleVariant === "spaced" || styleVariant === "letter_space";

          const wordStartFrame = (word.startMs / 1000) * fps;

          // Squiggly underline config
          const hasSquiggle = word.decoration === "scribble" && (isScript || isSpaced);
          const squiggleType: "dashed" | "solid" | "zigzag" = isScript
            ? "solid"
            : isSpaced
            ? "dashed"
            : "zigzag";
          const squiggleY = word.y + word.fontSize * 0.52;
          const squiggleX0 = word.x - word.width / 2 + 12;
          const squiggleX1 = word.x + word.width / 2 - 12;

          // Floating emoji — encoded as "emoji:🎉" in borderColor field
          const emojiMatch =
            typeof word.borderColor === "string" &&
            word.borderColor.startsWith("emoji:")
              ? word.borderColor.slice(6)
              : null;

          return (
            <g key={`${word.startMs}-${idx}`}>
              <WordToken
                word={word}
                plan={plan}
                currentFrame={frame}
                fps={fps}
                opacity={phraseOpacity}
              />

              {hasSquiggle && (
                <g opacity={phraseOpacity}>
                  <SquigglyLine
                    x0={squiggleX0}
                    y={squiggleY}
                    x1={squiggleX1}
                    color={word.color}
                    type={squiggleType}
                    startFrame={wordStartFrame}
                    fps={fps}
                    currentFrame={frame}
                  />
                </g>
              )}

              {emojiMatch && word.emphasis && (
                <FloatingEmoji
                  emoji={emojiMatch}
                  cx={word.x + word.width / 2 + 50}
                  cy={word.y + word.fontSize * 0.9}
                  startFrame={wordStartFrame}
                  fps={fps}
                  currentFrame={frame}
                />
              )}
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};

