import React from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import type {DynamicCaptionPlan} from "../lib/types";
import {getFontStack} from "../lib/fonts";

export const DynamicSubtitles: React.FC<{plan: DynamicCaptionPlan}> = ({plan}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const ms = frame / fps * 1000;
  const phrase = plan.phrases.find((item) => ms >= item.startMs && ms < item.endMs);
  if (!phrase) return null;

  return (
    <AbsoluteFill style={{pointerEvents: "none"}}>
      <svg width={width} height={height} viewBox={`0 0 ${plan.width} ${plan.height}`}
        preserveAspectRatio="none" style={{overflow: "hidden"}}
        aria-label={phrase.words.map((word) => word.text).join(" ")}>
        {phrase.words.map((word, index) => {
          if (ms < word.startMs || ms >= word.endMs) return null;

          const variant = word.styleVariant ?? phrase.variant;
          const startFrame = word.startMs / 1000 * fps;
          const elapsed = frame - startFrame - index * 2;
          const enter = spring({
            frame: elapsed,
            fps,
            durationInFrames: Math.round(.38 * fps),
            config: {damping: variant === "beast" ? 8 : 14, stiffness: 180},
          });
          const exit = interpolate(ms, [word.endMs - 100, word.endMs], [1, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          const middle = (phrase.words.length - 1) / 2;
          let x = word.x;
          let y = word.y;
          let rotate = word.rotation ?? 0;
          let scaleX = .65 + enter * .35;
          let scaleY = scaleX;
          let text = word.text;

          if (variant === "beast") {
            scaleX = .2 + enter * .8;
            scaleY = scaleX;
            rotate += (1 - enter) * (index % 2 ? 7 : -7);
          } else if (variant === "extrude_3d") {
            y += (1 - enter) * 55;
            scaleY = .5 + enter * .5;
          } else if (variant === "comic") {
            x += (1 - enter) * (index % 2 ? 45 : -45);
            rotate += (1 - enter) * (index % 2 ? -12 : 12);
          } else if (variant === "wipe") {
            const count = Math.max(1, Math.ceil(word.text.length * Math.min(1, enter)));
            text = word.text.slice(0, count);
            x += (1 - enter) * 65;
          } else if (variant === "arc") {
            const offset = index - middle;
            y += offset * offset * 18;
            rotate += offset * 7;
            scaleX = .72 + enter * .28;
            scaleY = .9 + enter * .1;
          } else if (variant === "glitch" && elapsed < fps * .28) {
            x += ((frame + index) % 3 - 1) * 10;
            rotate += ((frame + index) % 2 ? 3 : -3);
          }

          const font = getFontStack(word.font ?? plan.fontFamily);
          const stroke = word.borderColor ?? plan.borderColor;
          const strokeWidth = word.borderWidth ?? plan.borderWidth;
          const shadow = word.shadow ?? 3;
          const shadowColor = word.shadowColor ?? "#000000";
          const transform = `translate(${x} ${y}) rotate(${rotate}) scale(${scaleX} ${scaleY})`;
          const common = {
            textAnchor: "middle" as const,
            dominantBaseline: "central" as const,
            fontFamily: font,
            fontWeight: 900,
            fontSize: word.fontSize,
            strokeWidth: strokeWidth * 2,
            strokeLinejoin: "round" as const,
            paintOrder: "stroke fill" as const,
          };

          return (
            <g key={`${word.startMs}-${index}`} opacity={Math.min(1, enter) * exit}>
              {variant === "wipe" && enter < .9 && (
                <rect x={word.x - word.width / 2} y={word.y - word.fontSize * .65}
                  width={word.width * Math.min(1, enter + .15)} height={word.fontSize * 1.3}
                  fill={index % 2 ? "#00E5FF" : "#FF00A8"} />
              )}
              {variant === "glitch" && elapsed < fps * .28 && (
                <>
                  <text {...common} transform={`translate(${x - 8} ${y}) rotate(${rotate})`}
                    fill="#00FFFF" stroke="#00FFFF" opacity={.55}>{text}</text>
                  <text {...common} transform={`translate(${x + 8} ${y}) rotate(${rotate})`}
                    fill="#FF0055" stroke="#FF0055" opacity={.55}>{text}</text>
                </>
              )}
              <text {...common} transform={transform} fill={word.color} stroke={stroke}
                style={{filter: `drop-shadow(${shadow}px ${shadow}px 0 ${shadowColor})`}}>
                {text}
              </text>
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
