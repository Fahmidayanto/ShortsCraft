import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import type { DynamicCaptionPlan } from "../lib/types";
import { getFontStack } from "../lib/fonts";

const flickerOpacity = (progress: number) => {
  if (progress >= 1) return 1;
  if (progress < .28) return .35 + .65 * progress / .28;
  if (progress < .62) return 1 - .28 * (progress - .28) / .34;
  return .72 + .28 * (progress - .62) / .38;
};

/** Geometry comes from the same planner that writes the exported ASS file. */
export const DynamicSubtitles: React.FC<{ plan: DynamicCaptionPlan }> = ({ plan }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const ms = frame / fps * 1000;
  const unit = Math.min(plan.width / 1080, plan.height / 1920);
  const phrase = plan.phrases.find(p => ms >= p.startMs && ms < p.endMs);
  if (!phrase) return null;

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <svg width={width} height={height} viewBox={`0 0 ${plan.width} ${plan.height}`}
        preserveAspectRatio="none" style={{ overflow: "hidden" }}
        data-caption-variant={phrase.variant} aria-label={phrase.words.map(w => w.text).join(" ")}>
        {phrase.words.map((word, i) => {
          if (ms < word.startMs || ms >= word.endMs) return null;
          const duration = word.endMs - word.startMs;
          const entrance = Math.max(1, Math.min(160, Math.floor(duration / 2)));
          const progress = Math.min(1, (ms - word.startMs) / entrance);
          const flickerProgress = Math.min(1, (ms - word.startMs) / Math.max(1, Math.min(90, duration / 2)));
          const scale = word.emphasis
            ? progress < .7 ? .9 + .17 * progress / .7 : 1.07 - .07 * (progress - .7) / .3
            : .94 + .06 * Math.sqrt(progress);
          const fade = Math.max(0, Math.min(70, Math.floor(duration / 4)));
          const exitOpacity = fade ? Math.min(1, (word.endMs - ms) / fade) : 1;
          const opacity = exitOpacity * flickerOpacity(flickerProgress);
          const badge = word.decoration === "badge";
          const boxWidth = word.width + 18 * unit;
          const boxHeight = word.fontSize * 1.15;
          const scribbleWidth = word.width + 56 * unit;
          const scribbleHeight = word.fontSize * 1.35;
          const left = word.x - scribbleWidth / 2;
          const top = word.y - scribbleHeight / 2;
          const scribbleProgress = Math.max(0, Math.min(1, (progress - .12) / .88));
          const oval = `M ${left + 5 * unit} ${top + scribbleHeight * .55}
            C ${left - 4 * unit} ${top + scribbleHeight * .16}, ${left + scribbleWidth * .18} ${top - 3 * unit}, ${left + scribbleWidth * .49} ${top + 2 * unit}
            C ${left + scribbleWidth * .82} ${top - 2 * unit}, ${left + scribbleWidth + 5 * unit} ${top + scribbleHeight * .18}, ${left + scribbleWidth - 3 * unit} ${top + scribbleHeight * .53}
            C ${left + scribbleWidth + 2 * unit} ${top + scribbleHeight * .84}, ${left + scribbleWidth * .77} ${top + scribbleHeight + 3 * unit}, ${left + scribbleWidth * .47} ${top + scribbleHeight - 2 * unit}
            C ${left + scribbleWidth * .16} ${top + scribbleHeight + 2 * unit}, ${left - 3 * unit} ${top + scribbleHeight * .82}, ${left + 5 * unit} ${top + scribbleHeight * .55}`;
          return (
            <g key={i} opacity={opacity} data-caption-word={word.text}>
              {word.decoration === "scribble" && (
                <>
                  <path d={oval} fill="none" stroke="#FFFFFF" strokeWidth={3.5 * unit}
                    strokeLinecap="round" strokeLinejoin="round" pathLength={1}
                    strokeDasharray={1} strokeDashoffset={1 - scribbleProgress} />
                  <path d={`M ${left + scribbleWidth * .14} ${top + 6 * unit} L ${left + scribbleWidth * .82} ${top - 2 * unit}`}
                    fill="none" stroke="#FFFFFF" strokeWidth={2.5 * unit} strokeLinecap="round"
                    pathLength={1} strokeDasharray={1} strokeDashoffset={1 - scribbleProgress} />
                </>
              )}
              {(badge || plan.backgroundOpacity > 0) && (
                <rect x={word.x - boxWidth / 2} y={word.y - boxHeight / 2}
                  width={boxWidth} height={boxHeight}
                  fill={badge ? word.color : plan.background}
                  fillOpacity={badge ? 1 : plan.backgroundOpacity} />
              )}
              {word.decoration === "underline" && (
                <rect x={word.x - word.width / 2} y={word.y + word.fontSize * .56}
                  width={word.width} height={4 * unit} fill={word.color} />
              )}
              <g transform={`translate(${word.x},${word.y + 12 * unit * (1 - progress)}) rotate(${word.rotation}) scale(${scale})`}>
                <text textAnchor="middle" dominantBaseline="central"
                  fontFamily={getFontStack(plan.fontFamily)} fontWeight={700} fontSize={word.fontSize}
                  fill={badge ? "#161320" : word.color}
                  stroke={badge ? "none" : plan.borderColor} strokeWidth={plan.borderWidth * 2}
                  strokeLinejoin="round" paintOrder="stroke fill"
                  style={{filter: word.emphasis && !badge ? `drop-shadow(0 0 ${8 * unit}px ${word.color})` : undefined}}>
                  {word.text}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
