import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { loadFont } from "@remotion/google-fonts/RubikWetPaint";
import type { DynamicCaptionPlan } from "../lib/types";

const { fontFamily } = loadFont();

export const SlimeDripSubtitles: React.FC<{ plan: DynamicCaptionPlan }> = ({
  plan,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const ms = (frame / fps) * 1000;

  const phrase = plan.phrases.find((p) => ms >= p.startMs && ms < p.endMs);
  if (!phrase) {
    return null;
  }

  const phraseExit = interpolate(
    ms,
    [phrase.endMs - 120, phrase.endMs],
    [1, 0],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }
  );

  const wobble = Math.sin(frame * 0.05) * 1.5;

  return (
    <AbsoluteFill style={{ pointerEvents: "none", opacity: phraseExit }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Rubik+Wet+Paint&display=swap');
      `}</style>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${plan.width || width} ${plan.height || height}`}
        style={{ overflow: "visible" }}
        aria-label={phrase.words.map((w) => w.text).join(" ")}
      >
        <defs>
          <filter
            id="slime-core-erode"
            x="-50%"
            y="-50%"
            width="200%"
            height="200%"
          >
            <feMorphology
              in="SourceGraphic"
              operator="erode"
              radius="3.2"
              result="eroded"
            />
            <feGaussianBlur in="eroded" stdDeviation="0.6" result="smooth" />
            <feComposite in="eroded" in2="smooth" operator="over" />
          </filter>
        </defs>

        {phrase.words.map((word, index) => {
          const startFrame = (word.startMs / 1000) * fps;
          const elapsed = frame - startFrame;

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
              ? interpolate(springVal, [0, 1], [0.35, 1.0])
              : 1.0 + (springVal - 1.0) * 2.45;

          const opacity = interpolate(springVal, [0, 0.7], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });

          const fontSize = word.fontSize || 96;
          const strokeW = word.borderWidth
            ? word.borderWidth > 6
              ? word.borderWidth
              : word.borderWidth * 2.5
            : Math.round(fontSize * 0.1);

          const x =
            word.x !== undefined && word.x !== 0
              ? word.x
              : (plan.width || width) / 2;
          const y =
            word.y !== undefined && word.y !== 0
              ? word.y
              : (plan.height || height) * 0.5 +
                (index - (phrase.words.length - 1) / 2) * fontSize * 1.3;

          const baseRotation = word.rotation || 0;
          const totalRotation = baseRotation + wobble;
          const wordText = word.text.toUpperCase();

          const commonTextProps = {
            textAnchor: "middle" as const,
            dominantBaseline: "central" as const,
            fontFamily,
            fontSize,
            fontWeight: 900,
          };

          return (
            <g
              key={`${word.startMs}-${index}`}
              transform={`translate(${x} ${y}) rotate(${totalRotation}) scale(${scale}) translate(${-x} ${-y})`}
              opacity={opacity}
            >
              <text
                {...commonTextProps}
                x={x + 5}
                y={y + 6}
                fill="#413C56"
                stroke="#413C56"
                strokeWidth={strokeW + 6}
                strokeLinejoin="round"
                strokeLinecap="round"
              >
                {wordText}
              </text>
              <text
                {...commonTextProps}
                x={x}
                y={y}
                fill="#000000"
                stroke="#000000"
                strokeWidth={strokeW}
                strokeLinejoin="round"
                strokeLinecap="round"
              >
                {wordText}
              </text>
              <text
                {...commonTextProps}
                x={x}
                y={y}
                fill="#FB740C"
                stroke="#FB740C"
                strokeWidth={strokeW * 0.4}
                strokeLinejoin="round"
              >
                {wordText}
              </text>
              <text
                {...commonTextProps}
                x={x}
                y={y}
                fill="#FFD304"
                filter="url(#slime-core-erode)"
              >
                {wordText}
              </text>
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
