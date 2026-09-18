import React from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import type {DynamicCaptionPlan} from "../lib/types";
import {getFontStack} from "../lib/fonts";

export const DynamicSubtitles: React.FC<{plan: DynamicCaptionPlan}> = ({plan}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const ms = (frame / fps) * 1000;
  const phrase = plan.phrases.find((item) => ms >= item.startMs && ms < item.endMs);
  if (!phrase) return null;

  const middle = (phrase.words.length - 1) / 2;

  return (
    <AbsoluteFill style={{pointerEvents: "none"}}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${plan.width} ${plan.height}`}
        preserveAspectRatio="none"
        style={{overflow: "visible"}}
        aria-label={phrase.words.map((w) => w.text).join(" ")}
      >
        <defs>
          <filter id="hero-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {phrase.words.map((word, index) => {
          if (ms < word.startMs || ms >= word.endMs) return null;

          const variant = word.styleVariant ?? phrase.variant;
          const startFrame = (word.startMs / 1000) * fps;
          const elapsed = frame - startFrame - index * 1.5;
          const enter = spring({
            frame: elapsed,
            fps,
            durationInFrames: Math.round(0.35 * fps),
            config: {damping: variant === "beast" ? 8 : 12, stiffness: 190},
          });
          const exit = interpolate(ms, [word.endMs - 90, word.endMs], [1, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });

          let x = word.x;
          let y = word.y;
          let rotate = word.rotation ?? 0;
          let scaleX = 0.65 + enter * 0.35;
          let scaleY = scaleX;
          let text = word.text;

          // Per-variant layout and motion physics
          if (variant === "beast") {
            scaleX = 0.25 + enter * 0.75;
            scaleY = scaleX;
            rotate += (1 - enter) * (index % 2 ? 8 : -8);
          } else if (variant === "extrude_3d") {
            y += (1 - enter) * 50;
            scaleX = 0.5 + enter * 0.5;
            scaleY = scaleX;
            if (word.emphasis) {
              scaleX *= 1.08;
              scaleY *= 1.08;
            }
          } else if (variant === "comic") {
            x += (1 - enter) * (index % 2 ? 40 : -40);
            rotate += (1 - enter) * (index % 2 ? -12 : 12);
          } else if (variant === "wipe") {
            const count = Math.max(1, Math.ceil(word.text.length * Math.min(1, enter + 0.1)));
            text = word.text.slice(0, count);
            x += (1 - enter) * 50;
          } else if (variant === "arc") {
            const offset = index - middle;
            y += offset * offset * 18;
            rotate += offset * 6;
            scaleX = 0.75 + enter * 0.25;
            scaleY = 0.9 + enter * 0.1;
          } else if (variant === "glitch" && elapsed < fps * 0.3) {
            x += ((frame + index) % 3 - 1) * 12;
            rotate += (frame + index) % 2 ? 3 : -3;
          }

          const font = getFontStack(word.font ?? plan.fontFamily);
          const stroke = word.borderColor ?? plan.borderColor;
          const strokeWidth = (word.borderWidth ?? plan.borderWidth) * 2;
          const shadow = word.shadow ?? 3;
          const shadowColor = word.shadowColor ?? "#000000";
          const transform = `translate(${x} ${y}) rotate(${rotate}) scale(${scaleX} ${scaleY})`;

          const common = {
            textAnchor: "middle" as const,
            dominantBaseline: "central" as const,
            fontFamily: font,
            fontWeight: 900,
            fontSize: word.fontSize,
            strokeWidth: strokeWidth,
            strokeLinejoin: "round" as const,
            paintOrder: "stroke fill" as const,
          };

          return (
            <g key={`${word.startMs}-${index}`} opacity={Math.min(1, enter) * exit}>
              {/* Variant: Wipe background bar */}
              {variant === "wipe" && enter < 0.95 && (
                <rect
                  x={word.x - word.width / 2}
                  y={word.y - word.fontSize * 0.65}
                  width={word.width * Math.min(1, enter + 0.15)}
                  height={word.fontSize * 1.3}
                  fill={index % 2 ? "#00E5FF" : "#FF00A8"}
                  rx={6}
                />
              )}

              {/* Variant: 3D Extrude — Stacked Isometric Depth Layers */}
              {variant === "extrude_3d" && (
                <>
                  {[6, 5, 4, 3, 2, 1].map((step) => {
                    const depthX = x + step * 2.0;
                    const depthY = y + step * 2.2;
                    return (
                      <text
                        key={`3d-depth-${step}`}
                        {...common}
                        transform={`translate(${depthX} ${depthY}) rotate(${rotate}) scale(${scaleX} ${scaleY})`}
                        fill="#05192d"
                        stroke="#000000"
                        strokeWidth={strokeWidth}
                        opacity={0.8}
                      >
                        {text}
                      </text>
                    );
                  })}
                  {word.emphasis && (
                    <text
                      {...common}
                      transform={transform}
                      fill="#00E5FF"
                      stroke="#00E5FF"
                      strokeWidth={strokeWidth * 1.8}
                      opacity={0.5}
                      filter="url(#hero-glow)"
                    >
                      {text}
                    </text>
                  )}
                </>
              )}

              {/* Variant: Glitch Chromatic Aberration */}
              {variant === "glitch" && elapsed < fps * 0.35 && (
                <>
                  <text
                    {...common}
                    transform={`translate(${x - 9} ${y}) rotate(${rotate}) scale(${scaleX} ${scaleY})`}
                    fill="#00FFFF"
                    stroke="#00FFFF"
                    opacity={0.65}
                  >
                    {text}
                  </text>
                  <text
                    {...common}
                    transform={`translate(${x + 9} ${y}) rotate(${rotate}) scale(${scaleX} ${scaleY})`}
                    fill="#FF0055"
                    stroke="#FF0055"
                    opacity={0.65}
                  >
                    {text}
                  </text>
                </>
              )}

              {/* Front Face Text */}
              <text
                {...common}
                transform={transform}
                fill={word.color}
                stroke={stroke}
                style={{
                  filter: `drop-shadow(${shadow + 2}px ${shadow + 3}px 4px ${shadowColor})`,
                }}
              >
                {text}
              </text>

              {/* 3D Extrude Sparkle badge on hero word */}
              {variant === "extrude_3d" && word.emphasis && (
                <text
                  x={x + word.width / 2 + 10}
                  y={y - word.fontSize * 0.4}
                  fill="#67E8F9"
                  fontSize={word.fontSize * 0.42}
                  fontFamily="sans-serif"
                  fontWeight="bold"
                  opacity={0.95}
                >
                  ✦
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
