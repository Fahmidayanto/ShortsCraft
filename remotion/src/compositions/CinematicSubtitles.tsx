import React from "react";
import {
  AbsoluteFill,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
  Easing,
  staticFile,
} from "remotion";
import type {
  DynamicCaptionPlan,
  DynamicCaptionWord,
  CinematicWord,
} from "../lib/types";
import {
  dancingScriptFontFace,
  notoColorEmojiFontFace,
} from "../lib/fonts";

// ─── CSS text-shadow helpers (match demo HTML exactly) ─────────────────────

function regularTextShadow(color: string): string {
  // .word-regular: text-shadow: 2px 3px 6px rgba(0,0,0,0.9)
  return `drop-shadow(2px 3px 6px rgba(0,0,0,0.9))`;
}

function scriptTextShadow(color: string): string {
  // .word-script: text-shadow: 0 0 18px currentColor, 0 0 40px currentColor, 2px 3px 6px rgba(0,0,0,0.8)
  return [
    `drop-shadow(0 0 18px ${color})`,
    `drop-shadow(0 0 40px ${color})`,
    `drop-shadow(2px 3px 6px rgba(0,0,0,0.8))`,
  ].join(" ");
}

function spacedTextShadow(color: string): string {
  // .word-spaced: text-shadow: 2px 3px 6px rgba(0,0,0,0.9)
  return `drop-shadow(2px 3px 6px rgba(0,0,0,0.9))`;
}

// ─── Cubic-bezier easing matching demo: cubic-bezier(0.34, 1.56, 0.64, 1) ────

const wordInEasing = Easing.bezier(0.34, 1.56, 0.64, 1);

function wordInScale(progress: number): number {
  const eased = wordInEasing(progress);
  return 0.72 + (1.0 - 0.72) * eased;
}

function wordInOpacity(progress: number): number {
  return wordInEasing(progress);
}

// ─── Emoji pop animation matching demo ──────────────────────────────────────

const emojiPopEasing = Easing.bezier(0.34, 1.56, 0.64, 1);

function emojiState(progress: number): {
  opacity: number;
  translateY: number;
  scale: number;
} {
  if (progress <= 0) return { opacity: 0, translateY: 30, scale: 0.4 };

  // Keyframes: 0% → 60% → 100%
  if (progress < 0.6) {
    const t = progress / 0.6;
    const eased = emojiPopEasing(t);
    return {
      opacity: Math.max(0, Math.min(1, eased)),
      translateY: 30 + (-10 - 30) * eased,
      scale: 0.4 + (1.15 - 0.4) * eased,
    };
  }
  const t = (progress - 0.6) / 0.4;
  const eased = emojiPopEasing(t);
  return {
    opacity: 1,
    translateY: -10 + (0 - -10) * eased,
    scale: 1.15 + (1 - 1.15) * eased,
  };
}

// ─── Squiggly underline component ───────────────────────────────────────────

interface SquiggleProps {
  type: "dashed" | "solid" | "zigzag";
  color: string;
  startFrame: number;
  fps: number;
  currentFrame: number;
}

const Squiggle: React.FC<SquiggleProps> = ({
  type,
  color,
  startFrame,
  fps,
  currentFrame,
}) => {
  const drawFrames = Math.round(fps * 0.65);
  const elapsed = currentFrame - startFrame;
  const progress = Math.min(1, Math.max(0, elapsed / drawFrames));

  let d = "M 0 0 C 20 -10, 40 10, 50 0 C 60 -8, 80 10, 100 0";
  let strokeWidth = 3.5;
  let strokeDasharray: string | number | undefined = 120;
  let strokeDashoffset: string | number | undefined = 120 * (1 - progress);

  if (type === "dashed") {
    d = "M 0 0 L 100 0";
    strokeWidth = 3;
    strokeDasharray = "10 7";
    strokeDashoffset = undefined;
  } else if (type === "zigzag") {
    d = "M 0 0 L 10 -7 L 20 7 L 30 -7 L 40 7 L 50 -7 L 60 7 L 70 -7 L 80 7 L 90 -7 L 100 0";
    strokeWidth = 2.5;
    strokeDasharray = 150;
    strokeDashoffset = 150 * (1 - progress);
  }

  return (
    <svg
      className="squiggle-wrap"
      viewBox="0 -12 100 24"
      preserveAspectRatio="none"
      style={{
        position: "absolute",
        bottom: -14,
        left: 0,
        width: "100%",
        height: 20,
        overflow: "visible",
        pointerEvents: "none",
      }}
    >
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeDasharray={strokeDasharray}
        strokeDashoffset={strokeDashoffset}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

// ─── Floating emoji component ───────────────────────────────────────────────

interface FloatingEmojiProps {
  emoji: string;
  startFrame: number;
  fps: number;
  currentFrame: number;
}

const FloatingEmoji: React.FC<FloatingEmojiProps> = ({
  emoji,
  startFrame,
  fps,
  currentFrame,
}) => {
  const delayFrames = Math.round(fps * 0.4);
  const durationFrames = Math.round(fps * 0.55);
  const elapsed = currentFrame - startFrame - delayFrames;

  if (elapsed < 0) return null;

  const progress = Math.min(1, elapsed / durationFrames);
  const { opacity, translateY, scale } = emojiState(progress);

  return (
    <div
      className="emoji-float"
      style={{
        position: "absolute",
        right: -60,
        bottom: -50,
        fontSize: 52,
        opacity,
        transform: `translateY(${translateY}px) scale(${scale})`,
        pointerEvents: "none",
        userSelect: "none",
        fontFamily:
          "'Noto Color Emoji', 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif",
        lineHeight: 1,
        zIndex: 10,
      }}
    >
      {emoji}
    </div>
  );
};

// ─── Word token component ───────────────────────────────────────────────────

interface WordTokenProps {
  word: DynamicCaptionWord;
  plan: DynamicCaptionPlan;
  currentFrame: number;
  fps: number;
  scaleY: number;
}

const WordToken: React.FC<WordTokenProps> = ({
  word,
  plan,
  currentFrame,
  fps,
  scaleY,
}) => {
  const startFrame = (word.startMs / 1000) * fps;
  const elapsed = currentFrame - startFrame;

  // Demo: animation: wordIn 0.28s cubic-bezier(0.34, 1.56, 0.64, 1) both
  const enterDurationFrames = Math.round(fps * 0.28);
  const enterProgress = Math.min(1, Math.max(0, elapsed / enterDurationFrames));

  const isWordStarted = elapsed >= 0;
  const scale = isWordStarted ? wordInScale(enterProgress) : 0.72;
  const wordOpacity = isWordStarted ? wordInOpacity(enterProgress) : 0;

  // Determine style from CinematicWord fields or fallback to styleVariant
  const cinematicWord = word as CinematicWord;
  const styleVariant =
    cinematicWord.scriptStyle ??
    word.styleVariant ??
    word.font ??
    "regular";
  const isScript =
    styleVariant === "script" || styleVariant === "neon_script";
  const isSpaced =
    styleVariant === "spaced" || styleVariant === "letter_space";

  const baseFontSize = (word.fontSize || 52) * scaleY;

  let fontFamily = "'Inter', Arial, sans-serif";
  let fontStyle: "normal" | "italic" = "normal";
  let fontWeight: React.CSSProperties["fontWeight"] = 900;
  let fontSize = baseFontSize;
  let letterSpacing: string | undefined = undefined;
  let filterStyle: string | undefined = undefined;
  const wordColor = word.color || "#ffffff";

  if (isScript) {
    fontFamily = "'Dancing Script', 'DancingScript', Pacifico, cursive";
    fontStyle = "italic";
    fontWeight = 700;
    fontSize = baseFontSize * 1.15;
    filterStyle = scriptTextShadow(wordColor);
  } else if (isSpaced) {
    fontFamily = "'Courier New', Courier, monospace";
    fontStyle = "normal";
    fontWeight = 400;
    letterSpacing = "0.22em";
    fontSize = baseFontSize;
    filterStyle = spacedTextShadow(wordColor);
  } else {
    fontFamily = "'Inter', Arial, sans-serif";
    fontStyle = "normal";
    fontWeight = 900;
    fontSize = baseFontSize;
    filterStyle = regularTextShadow(wordColor);
  }

  const hasSquiggle = word.decoration === "scribble";
  const squiggleType: "dashed" | "solid" | "zigzag" =
    cinematicWord.squiggleType ??
    (isScript ? "solid" : isSpaced ? "dashed" : "zigzag");
  const squiggleColor = cinematicWord.squiggleColor ?? wordColor;

  const emojiMatch =
    cinematicWord.floatingEmoji ||
    (typeof word.borderColor === "string" &&
    word.borderColor.startsWith("emoji:")
      ? word.borderColor.slice(6)
      : null);

  const wordClass = isScript
    ? "word-script"
    : isSpaced
    ? "word-spaced"
    : "word-regular";

  return (
    <span
      className={`word ${wordClass}`}
      style={{
        display: "inline-block",
        position: "relative",
        lineHeight: 1.15,
        fontFamily,
        fontStyle,
        fontWeight,
        fontSize,
        letterSpacing,
        color: wordColor,
        filter: filterStyle,
        opacity: wordOpacity,
        transform: `scale(${scale})${
          word.rotation ? ` rotate(${word.rotation}deg)` : ""
        }`,
        transformOrigin: "center bottom",
        whiteSpace: "nowrap",
      }}
    >
      {word.text}

      {hasSquiggle && (
        <Squiggle
          type={squiggleType}
          color={squiggleColor}
          startFrame={startFrame}
          fps={fps}
          currentFrame={currentFrame}
        />
      )}

      {emojiMatch && (
        <FloatingEmoji
          emoji={emojiMatch}
          startFrame={startFrame}
          fps={fps}
          currentFrame={currentFrame}
        />
      )}
    </span>
  );
};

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

  // Demo phrase transitions:
  //   .phrase-wrapper: opacity 0, translateY(12px) → opacity 1, translateY(0) over 0.3s
  //   .phrase-wrapper.exiting: opacity 1→0, translateY(0→-8px) over 0.18s
  const phraseEnter = interpolate(
    ms,
    [phrase.startMs, phrase.startMs + 300],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const phraseExit = 1 - interpolate(
    ms,
    [phrase.endMs - 180, phrase.endMs],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const phraseOpacity = phraseEnter * phraseExit;

  const phraseTranslateY =
    interpolate(phraseEnter, [0, 1], [12, 0]) +
    interpolate(phraseExit, [0, 1], [-8, 0]);

  const scaleY = plan.height ? height / plan.height : 1;
  const firstWordY =
    phrase.words.length > 0 && phrase.words[0].y != null
      ? phrase.words[0].y * scaleY
      : null;

  // phraseTop anchored to phrase.words[0].y - 40, clamped within safe bounds
  const rawTop = firstWordY != null ? firstWordY - 40 : height * 0.72;
  const minTop = height * 0.08;
  const maxTop = height * 0.82;
  const phraseTop = Math.max(minTop, Math.min(maxTop, rawTop));

  const captionSide = phrase.captionSide;

  let containerStyle: React.CSSProperties = {
    position: "absolute",
    left: "5%",
    right: "5%",
    top: phraseTop,
    display: "flex",
    justifyContent: "center",
    pointerEvents: "none",
    opacity: phraseOpacity,
    transform: `translateY(${phraseTranslateY}px)`,
  };

  if (captionSide === "right") {
    containerStyle = {
      position: "absolute",
      right: "6%",
      top: phraseTop,
      maxWidth: "44%",
      pointerEvents: "none",
      opacity: phraseOpacity,
      transform: `translateY(${phraseTranslateY}px)`,
    };
  } else if (captionSide === "left") {
    containerStyle = {
      position: "absolute",
      left: "6%",
      top: phraseTop,
      maxWidth: "44%",
      pointerEvents: "none",
      opacity: phraseOpacity,
      transform: `translateY(${phraseTranslateY}px)`,
    };
  }

  const wrapperStyle: React.CSSProperties = {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent:
      captionSide === "right" || captionSide === "left"
        ? "flex-start"
        : "center",
    gap: "12px 18px",
    position: "relative",
    width: "100%",
  };

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <style>{`
        ${dancingScriptFontFace}
        ${notoColorEmojiFontFace}
        @font-face {
          font-family: 'Dancing Script';
          src: url('${staticFile("fonts/DancingScript-Bold.ttf")}') format('truetype');
          font-weight: 700;
          font-style: normal;
        }
      `}</style>
      <div
        style={containerStyle}
        aria-label={phrase.words.map((w) => w.text).join(" ")}
      >
        <div style={wrapperStyle}>
          {phrase.words.map((word, idx) => (
            <WordToken
              key={`${word.startMs}-${idx}`}
              word={word}
              plan={plan}
              currentFrame={frame}
              fps={fps}
              scaleY={scaleY}
            />
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};
