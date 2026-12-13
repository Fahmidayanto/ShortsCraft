export type X264Preset =
  | "ultrafast"
  | "superfast"
  | "veryfast"
  | "faster"
  | "fast"
  | "medium"
  | "slow"
  | "slower"
  | "veryslow";

export interface FfmpegEncoderConfig {
  tryNvenc: boolean;
  nvencPreset: string;
  x264Preset: X264Preset;
}

const X264_PRESETS = new Set<string>([
  "ultrafast",
  "superfast",
  "veryfast",
  "faster",
  "fast",
  "medium",
  "slow",
  "slower",
  "veryslow",
]);

export function resolveFfmpegEncoderConfig(
  env: NodeJS.ProcessEnv = process.env
): FfmpegEncoderConfig {
  const hwaccel = (env.FFMPEG_HWACCEL || "").trim().toLowerCase();
  const nvencPreset = (env.FFMPEG_NVENC_PRESET || "p3").trim().toLowerCase();
  const x264Preset = (env.X264_PRESET || "superfast").trim().toLowerCase();

  return {
    tryNvenc: hwaccel !== "none",
    nvencPreset: /^p[1-7]$/.test(nvencPreset) ? nvencPreset : "p3",
    x264Preset: (X264_PRESETS.has(x264Preset) ? x264Preset : "superfast") as X264Preset,
  };
}

let nvencFailureSeen = false;

export function shouldTryNvenc(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveFfmpegEncoderConfig(env).tryNvenc && !nvencFailureSeen;
}

export function noteNvencFailure(): void {
  nvencFailureSeen = true;
}

export function resetNvencAvailability(): void {
  nvencFailureSeen = false;
}
