import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { loadFont } from "@remotion/google-fonts/JollyLodger";
import type { DynamicCaptionPlan, DynamicCaptionWord } from "../lib/types";

const { fontFamily } = loadFont();

const AMBER_TEXT_SHADOW =
  "-1px -1px 0 #ffe082, 0px -1px 0 #ffd54f, 1px 1px 0 #ff8f00, 2px 2px 0 #f57c00, 3px 3px 0 #ef6c00, 4px 4px 0 #e65100, 5px 5px 0 #d84315, 6px 6px 0 #bf360c, 7px 7px 0 #3e1000, 8px 8px 0 #1a0500, 9px 9px 16px rgba(0,0,0,0.85), 12px 14px 24px rgba(0,0,0,0.45)";
const AMBER_COLOR = "#ff9d00";

const GOLD_TEXT_SHADOW =
  "-1px -1px 0 #fff9c4, 0px -1px 0 #fff59d, 1px 1px 0 #ffb300, 2px 2px 0 #ffa000, 3px 3px 0 #ff8f00, 4px 4px 0 #f57c00, 5px 5px 0 #e65100, 6px 6px 0 #bf360c, 7px 7px 0 #3e1000, 8px 8px 0 #1a0500, 9px 9px 16px rgba(0,0,0,0.85), 12px 14px 24px rgba(0,0,0,0.45)";
const GOLD_COLOR = "#ffc400";

const DEFAULT_ROTATIONS = [-2, -5, 4, 2, -3, 3, -4, 2];

const DEFAULT_COORDINATES = [
  { x: 200, y: 30 },
  { x: 80, y: 160 },
  { x: 420, y: 190 },
  { x: 400, y: 320 },
  { x: 140, y: 440 },
  { x: 380, y: 560 },
];

interface CutoutWordProps {
  word: DynamicCaptionWord;
  index: number;
  currentFrame: number;
  fps: number;
  isAbsoluteCoords?: boolean;
}

const CutoutWord: React.FC<CutoutWordProps> = ({
  word,
  index,
  currentFrame,
  fps,
  isAbsoluteCoords,
}) => {
  const startFrame = (word.startMs / 1000) * fps;
  const elapsed = currentFrame - startFrame;

  if (elapsed < 0) {
    return null;
  }

  const springVal = spring({
    frame: elapsed,
    fps,
    config: { mass: 0.4, stiffness: 280, damping: 14 },
  });

  const scale =
    springVal <= 1
      ? interpolate(springVal, [0, 1], [0.4, 1.0])
      : 1.0 + (springVal - 1.0) * 2.0;

  const opacity = interpolate(springVal, [0, 0.7], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const isGold = Boolean(
    word.emphasis ||
      word.styleVariant === "gold" ||
      word.color?.toLowerCase() === "#ffc400"
  );
  const color = isGold ? GOLD_COLOR : AMBER_COLOR;
  const textShadow = isGold ? GOLD_TEXT_SHADOW : AMBER_TEXT_SHADOW;

  const rotation =
    word.rotation !== undefined && word.rotation !== 0
      ? word.rotation
      : DEFAULT_ROTATIONS[index % DEFAULT_ROTATIONS.length];

  const defaultCoord = DEFAULT_COORDINATES[index % DEFAULT_COORDINATES.length];
  const posX =
    word.x !== undefined && (word.x !== 0 || word.y !== 0)
      ? word.x
      : defaultCoord.x;
  const posY =
    word.y !== undefined && (word.x !== 0 || word.y !== 0)
      ? word.y
      : defaultCoord.y;

  const fontSize = word.fontSize || 96;

  return (
    <div
      style={{
        position: "absolute",
        left: posX,
        top: posY,
        fontFamily: `${fontFamily}, cursive`,
        fontSize,
        lineHeight: 0.95,
        fontWeight: 400,
        textTransform: "lowercase",
        letterSpacing: "0.02em",
        userSelect: "none",
        whiteSpace: "nowrap",
        color,
        textShadow,
        opacity,
        transformOrigin: "center center",
        transform: isAbsoluteCoords
          ? `translate(-50%, -50%) scale(${scale}) rotate(${rotation}deg)`
          : `scale(${scale}) rotate(${rotation}deg)`,
      }}
    >
      {word.text.toLowerCase()}
    </div>
  );
};

export const BeveledCutoutSubtitles: React.FC<{ plan: DynamicCaptionPlan }> = ({
  plan,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const ms = (frame / fps) * 1000;

  const phrase = plan.phrases.find((p) => ms >= p.startMs && ms < p.endMs);
  if (!phrase) {
    return null;
  }

  const phraseExit =
    1 -
    interpolate(ms, [phrase.endMs - 120, phrase.endMs], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });

  const isAbsoluteCoords = phrase.words.some(
    (w) => w.x !== undefined && w.y !== undefined && (w.x > 0 || w.y > 0)
  );

  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        opacity: phraseExit,
      }}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Jolly+Lodger&display=swap');
      `}</style>
      <div
        style={
          isAbsoluteCoords
            ? {
                position: "absolute",
                inset: 0,
                width,
                height,
              }
            : {
                position: "relative",
                width: 700,
                height: 480,
              }
        }
        aria-label={phrase.words.map((w) => w.text).join(" ")}
      >
        {phrase.words.map((word, idx) => (
          <CutoutWord
            key={`${word.startMs}-${idx}`}
            word={word}
            index={idx}
            currentFrame={frame}
            fps={fps}
            isAbsoluteCoords={isAbsoluteCoords}
          />
        ))}
      </div>
    </AbsoluteFill>
  );
};
