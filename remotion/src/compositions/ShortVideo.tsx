import React from "react";
import { AbsoluteFill, OffthreadVideo } from "remotion";
import type { ShortVideoProps } from "../lib/types";
import { Subtitles } from "./Subtitles";
import { CinematicSubtitles } from "./CinematicSubtitles";
import { HookOverlay } from "./HookOverlay";
import { VideoEffects } from "./VideoEffects";

/**
 * Main composition that layers all post-processing on top of the base video.
 * Uses OffthreadVideo for deterministic headless rendering and studio compatibility.
 */
export const ShortVideo: React.FC<Record<string, unknown>> = (rawProps) => {
  const { videoUrl, subtitles, hook, effects, overlayOnly } =
    rawProps as unknown as ShortVideoProps;

  const hasVideo = Boolean(videoUrl && videoUrl.trim() !== "");

  return (
    <AbsoluteFill style={{ backgroundColor: overlayOnly ? "transparent" : "#0b0f19" }}>
      {/* Layer 1: Base video with optional zoom/color effects (skipped in transparent overlay mode) */}
      {!overlayOnly && (hasVideo ? (
        <VideoEffects config={effects}>
          <OffthreadVideo
            src={videoUrl}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </VideoEffects>
      ) : (
        <AbsoluteFill
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#0f172a",
            color: "#64748b",
            fontFamily: "Inter, -apple-system, sans-serif",
            padding: 40,
            textAlign: "center",
          }}
        >
          <div
            style={{
              width: 90,
              height: 90,
              borderRadius: "50%",
              backgroundColor: "rgba(2, 132, 199, 0.15)",
              border: "2px dashed rgba(2, 132, 199, 0.4)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 24,
              color: "#38bdf8",
              fontSize: 36,
            }}
          >
            ▶
          </div>
          <h2 style={{ color: "#f8fafc", fontSize: 36, fontWeight: 800, margin: "0 0 12px 0", letterSpacing: "-0.02em" }}>
            ShortsCraft Studio Preview
          </h2>
          <p style={{ fontSize: 22, color: "#94a3b8", maxWidth: 650, margin: 0, lineHeight: 1.6 }}>
            Base video URL is empty in current props. Subtitle and Hook overlay preview layers are active above.
          </p>
        </AbsoluteFill>
      ))}

      {/* Layer 2: Animated subtitles (cinematic_split uses rich component, else legacy) */}
      {subtitles &&
        (subtitles.dynamicPlan?.styleMode === "cinematic_split" &&
        subtitles.dynamicPlan ? (
          <CinematicSubtitles plan={subtitles.dynamicPlan} />
        ) : (
          <Subtitles config={subtitles} />
        ))}

      {/* Layer 3: Hook text overlay */}
      {hook && <HookOverlay config={hook} />}
    </AbsoluteFill>
  );
};
