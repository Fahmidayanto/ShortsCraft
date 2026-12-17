import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { selectComposition, renderMedia, renderFrames } from "@remotion/renderer";
import { getBundleLocation } from "./bundle.js";
import { renderJobs } from "./server.js";
import { buildCueInputArgs, buildMatteInputArgs, buildOverlayFiltergraph, type CueOverlay } from "./motion-ffmpeg.js";
import { renderMotionCues } from "./motion-renderer.js";
import { sanitizeMotionCues, type MotionCue } from "./motion-templates.js";
import {
  noteNvencFailure,
  resolveFfmpegEncoderConfig,
  shouldTryNvenc,
  type FfmpegEncoderConfig,
} from "./ffmpeg-encoder.js";

const execFileAsync = promisify(execFile);

function resolveLocalVideoPath(videoUrl: string, outputDir: string, jobId: string): string | null {
  if (!videoUrl) return null;
  if (fs.existsSync(videoUrl)) return videoUrl;
  const match = videoUrl.match(/\/(?:output|videos)\/([^/]+)\/(.+?)(?:\?.*)?$/);
  if (!match) return null;
  const segJob = decodeURIComponent(match[1]);
  const segFile = decodeURIComponent(match[2]);
  const candidates = [
    path.join(outputDir, segJob, segFile),
    path.join(outputDir, jobId, segFile),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).size > 0) {
      return cand;
    }
  }
  return null;
}

function detectPngSequencePattern(framesDir: string): { pattern: string; startNumber: number } {
  const pngs = fs.readdirSync(framesDir).filter((f) => f.endsWith(".png")).sort();
  if (pngs.length === 0) {
    throw new Error(`No PNG frames generated in ${framesDir}`);
  }
  const m = pngs[0].match(/^(.*?)(\d+)\.png$/);
  if (!m) {
    throw new Error(`Unexpected frame filename format: ${pngs[0]}`);
  }
  const prefix = m[1];
  const digits = m[2].length;
  const startNumber = parseInt(m[2], 10);
  return {
    pattern: path.join(framesDir, `${prefix}%0${digits}d.png`),
    startNumber: isNaN(startNumber) ? 0 : startNumber,
  };
}

async function compositePngOverlayWithFfmpeg(
  baseVideoPath: string,
  framesDir: string,
  fps: number,
  outputLocation: string,
  encoder: FfmpegEncoderConfig,
  cueOverlays: CueOverlay[] = []
): Promise<"h264_nvenc" | "libx264"> {
  const { pattern, startNumber } = detectPngSequencePattern(framesDir);
  const commonInputs = [
    "-y",
    "-loglevel", "error",
    "-i", baseVideoPath,
    "-framerate", String(fps),
    "-start_number", String(startNumber),
    "-i", pattern,
  ];
  for (const cue of cueOverlays) {
    commonInputs.push(...buildCueInputArgs(cue));
    if (cue.mode === "behind_head" && cue.mattePattern) commonInputs.push(...buildMatteInputArgs(cue));
  }
  const filter = buildOverlayFiltergraph(cueOverlays);
  commonInputs.push("-filter_complex", filter, "-map", "[v]", "-map", "0:a?");
  const nvencEnabled = shouldTryNvenc(process.env);
  if (!nvencEnabled) {
    console.log("[render-worker] NVENC skipped, PNG overlay encoded with libx264");
  }
  if (nvencEnabled) {
    const nvencArgs = [
      ...commonInputs,
      "-c:v", "h264_nvenc",
      "-preset", encoder.nvencPreset,
      "-rc", "vbr",
      "-cq", "23",
      "-b:v", "0",
      "-pix_fmt", "yuv420p",
      "-c:a", "copy",
      "-movflags", "+faststart",
      outputLocation,
    ];
    try {
      await execFileAsync("ffmpeg", nvencArgs, { maxBuffer: 10 * 1024 * 1024 });
      return "h264_nvenc";
    } catch (nvencErr) {
      noteNvencFailure();
      console.warn(
        `[render-worker] NVENC PNG overlay composite failed, falling back to libx264:`,
        nvencErr instanceof Error ? nvencErr.message : String(nvencErr)
      );
    }
  }
  const x264Args = [
    ...commonInputs,
    "-c:v", "libx264",
    "-preset", encoder.x264Preset,
    "-crf", "20",
    "-pix_fmt", "yuv420p",
    "-c:a", "copy",
    "-movflags", "+faststart",
    outputLocation,
  ];
  await execFileAsync("ffmpeg", x264Args, { maxBuffer: 10 * 1024 * 1024 });
  return "libx264";
}

export interface RenderParams {
  renderId: string;
  jobId: string;
  clipIndex: number;
  concurrency?: number | string;
  props: {
    videoUrl: string;
    durationInFrames: number;
    fps: number;
    width: number;
    height: number;
    subtitles: unknown;
    hook: unknown;
    effects: unknown;
    motionCues?: MotionCue[];
  };
}

/**
 * Executes a Remotion render in the background.
 * Updates the in-memory render job map with progress and final status.
 */
export async function executeRender(params: RenderParams): Promise<void> {
  const { renderId, jobId, clipIndex, props } = params;
  const job = renderJobs.get(renderId);

  if (!job) {
    console.error(`[render-worker] Job ${renderId} not found in map`);
    return;
  }

  try {
    job.status = "rendering";
    job.progress = 0;

    console.log(
      `[render-worker] Starting render ${renderId} (job=${jobId}, clip=${clipIndex})`
    );

    const bundleLocation = getBundleLocation();

    // Select the composition with the provided input props
    const composition = await selectComposition({
      serveUrl: bundleLocation,
      id: "ShortVideo",
      inputProps: props,
    });

    // Determine output directory and file path
    const localBackendOutput = path.resolve(import.meta.dirname, "../../backend/output");
    const localRootOutput = path.resolve(import.meta.dirname, "../../output");

    const outputCandidates = [
      process.env.OUTPUT_DIR,
      localBackendOutput,
      localRootOutput,
      "/output",
    ].filter(Boolean) as string[];

    const outputDir = outputCandidates.find((d) => fs.existsSync(d)) || localBackendOutput;

    const jobOutputDir = path.join(outputDir, jobId);
    fs.mkdirSync(jobOutputDir, { recursive: true });

    const timestamp = Date.now();
    const outputFileName = `remotion_${clipIndex}_${timestamp}.mp4`;
    const outputLocation = path.join(jobOutputDir, outputFileName);

    console.log(`[render-worker] Output: ${outputLocation}`);

    // Resolve concurrency from params -> process.env.REMOTION_CONCURRENCY -> default 1
    const rawConcurrency = params.concurrency ?? process.env.REMOTION_CONCURRENCY;
    let resolvedConcurrency: number | `${number}%` = 1;

    if (typeof rawConcurrency === "string" && rawConcurrency.endsWith("%")) {
      resolvedConcurrency = rawConcurrency as `${number}%`;
    } else if (rawConcurrency !== undefined && rawConcurrency !== null) {
      const parsedNum = typeof rawConcurrency === "number" ? rawConcurrency : parseInt(String(rawConcurrency), 10);
      resolvedConcurrency = !isNaN(parsedNum) && parsedNum > 0 ? parsedNum : 1;
    }

    console.log(`[render-worker] Concurrency resolved to: ${resolvedConcurrency}`);

    const useGpu = ["1", "true", "yes"].includes(
      (process.env.REMOTION_USE_GPU || "").trim().toLowerCase()
    );
    const validGl = new Set([
      "angle",
      "angle-egl",
      "egl",
      "swangle",
      "swiftshader",
      "vulkan",
    ]);
    const rawGl = (process.env.REMOTION_GL || "angle-egl").trim().toLowerCase();
    const resolvedGl = validGl.has(rawGl) ? (rawGl as any) : "angle-egl";
    const parsedHeapMb = parseInt(process.env.REMOTION_JS_MAX_OLD_SPACE_MB || "4096", 10);
    const heapMb = !isNaN(parsedHeapMb) && parsedHeapMb >= 512 ? parsedHeapMb : 4096;
    const parsedJpegQuality = parseInt(process.env.REMOTION_JPEG_QUALITY || (useGpu ? "80" : "90"), 10);
    const jpegQuality = !isNaN(parsedJpegQuality) && parsedJpegQuality >= 50 && parsedJpegQuality <= 100
      ? parsedJpegQuality
      : 80;

    const encoder = resolveFfmpegEncoderConfig(process.env);

    const faststartFfmpegOverride = ({ type, args }: { type: "pre-stitcher" | "stitcher"; args: string[] }) => {
      if (type !== "stitcher" || args.includes("-movflags") || args.length === 0) return args;
      const out = [...args];
      const outputArg = out.pop()!;
      out.push("-movflags", "+faststart", outputArg);
      return out;
    };

    const baseArgs = [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-web-security",
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-extensions",
      "--disable-sync",
      "--disable-translate",
      "--hide-scrollbars",
      "--metrics-recording-only",
      "--mute-audio",
      "--no-first-run",
      `--js-flags=--max-old-space-size=${heapMb}`,
    ];

    const buildRenderOptions = (enableGpu: boolean) => ({
      composition,
      serveUrl: bundleLocation,
      codec: "h264" as const,
      crf: 22,
      x264Preset: encoder.x264Preset,
      outputLocation,
      concurrency: resolvedConcurrency,
      imageFormat: "jpeg" as const,
      jpegQuality,
      timeoutInMilliseconds: 120000,
      hardwareAcceleration: enableGpu ? ("if-possible" as const) : ("disable" as const),
      ffmpegOverride: faststartFfmpegOverride,
      chromiumOptions: {
        disableWebSecurity: true,
        ...(enableGpu ? { gl: resolvedGl } : {}),
        args: enableGpu
          ? baseArgs
          : [...baseArgs, "--disable-gpu", "--disable-accelerated-2d-canvas"],
      } as any,
      onProgress: ({ progress }: { progress: number }) => {
        const percent = Math.round(progress * 100);
        job.progress = percent;

        if (percent % 10 === 0) {
          console.log(`[render-worker] ${renderId} progress: ${percent}%`);
        }
      },
    });

    const overlayOnlyRequested = ["1", "true", "yes"].includes(
      (process.env.REMOTION_OVERLAY_ONLY || "").trim().toLowerCase()
    );
    const hasVideoEffects = Boolean(
      props.effects &&
      typeof props.effects === "object" &&
      Array.isArray((props.effects as any).segments) &&
      (props.effects as any).segments.length > 0
    );
    const localBaseVideo = overlayOnlyRequested && !hasVideoEffects
      ? resolveLocalVideoPath(props.videoUrl, outputDir, jobId)
      : null;

    let renderedViaOverlay = false;
    if (localBaseVideo) {
      const framesDir = fs.mkdtempSync(path.join(os.tmpdir(), `remotion-frames-${clipIndex}-`));
      const cueFrameDirs: string[] = [];
      console.log(
        `[render-worker] Direct PNG renderFrames -> NVENC mode active (base=${path.basename(localBaseVideo)}, gl=${useGpu ? resolvedGl : "cpu"})`
      );
      try {
        const overlayProps = { ...props, overlayOnly: true };
        const overlayComposition = await selectComposition({
          serveUrl: bundleLocation,
          id: "ShortVideo",
          inputProps: overlayProps,
        });
        const totalFrames = Math.max(1, overlayComposition.durationInFrames || props.durationInFrames);
        let lastLoggedDecile = -1;
        await renderFrames({
          composition: overlayComposition,
          serveUrl: bundleLocation,
          inputProps: overlayProps,
          outputDir: framesDir,
          imageFormat: "png",
          muted: true,
          concurrency: resolvedConcurrency,
          timeoutInMilliseconds: 120000,
          chromiumOptions: {
            disableWebSecurity: true,
            ...(useGpu ? { gl: resolvedGl } : {}),
            args: useGpu
              ? baseArgs
              : [...baseArgs, "--disable-gpu", "--disable-accelerated-2d-canvas"],
          } as any,
          onStart: () => {
            job.progress = 1;
          },
          onFrameUpdate: (framesRendered: number) => {
            const percent = Math.min(88, Math.round((framesRendered / totalFrames) * 88));
            job.progress = percent;
            const decile = Math.floor(percent / 10);
            if (decile > lastLoggedDecile && percent > 0) {
              lastLoggedDecile = decile;
              console.log(`[render-worker] ${renderId} PNG overlay progress: ${percent}% (${framesRendered}/${totalFrames})`);
            }
          },
        });

        const clipDuration = totalFrames / (overlayComposition.fps || props.fps);
        const rawMotionCount = Array.isArray(props.motionCues) ? props.motionCues.length : 0;
        const motionCues = sanitizeMotionCues(props.motionCues, clipDuration);
        if (rawMotionCount > 0 && motionCues.length === 0) {
          console.warn(
            `[render-worker] Dropped all ${rawMotionCount} motion cue(s) for ${renderId} ` +
              `(ALLOW_CUSTOM_MOTION_HTML=${process.env.ALLOW_CUSTOM_MOTION_HTML ?? "unset"}, ` +
              `MOTION_ILLUSTRATION_ONLY=${process.env.MOTION_ILLUSTRATION_ONLY ?? "unset"})`
          );
        }
        let cueOverlays: CueOverlay[] = [];
        if (motionCues.length > 0) {
          job.progress = 89;
          try {
            const renderedCues = await renderMotionCues(motionCues, {
              fps: overlayComposition.fps || props.fps,
              workDir: os.tmpdir(),
            });
            cueFrameDirs.push(...renderedCues.map((cue) => cue.framesDir));
            cueOverlays = renderedCues.map((cue) => ({
              framesPattern: cue.framesPattern,
              startNumber: cue.startNumber,
              fps: cue.fps,
              startOffset: cue.startOffset,
              duration: cue.duration,
              mode: cue.mode,
              ...(cue.mattePath ? { mattePattern: cue.mattePath, matteStartNumber: 0 } : {}),
            }));
          } catch (cueErr) {
            console.warn(
              `[render-worker] Motion cue render failed for ${renderId}, continuing without cues:`,
              cueErr instanceof Error ? cueErr.message : String(cueErr)
            );
            cueOverlays = [];
          }
        }

        job.progress = 90;
        const t0 = Date.now();
        const encoderUsed = await compositePngOverlayWithFfmpeg(
          localBaseVideo,
          framesDir,
          overlayComposition.fps || props.fps,
          outputLocation,
          encoder,
          cueOverlays
        );
        console.log(
          `[render-worker] Direct PNG overlay composited via ${encoderUsed} in ${((Date.now() - t0) / 1000).toFixed(1)}s` +
            (cueOverlays.length ? ` (${cueOverlays.length} motion cue(s))` : "")
        );
        renderedViaOverlay = true;
      } catch (overlayErr) {
        console.warn(
          `[render-worker] Direct PNG overlay mode failed for ${renderId}, falling back to full render:`,
          overlayErr instanceof Error ? overlayErr.message : String(overlayErr)
        );
        job.progress = 0;
      } finally {
        for (const dir of [framesDir, ...cueFrameDirs]) {
          try {
            fs.rmSync(dir, { recursive: true, force: true });
          } catch {}
        }
      }
    }

    if (!renderedViaOverlay) {
      if (useGpu) {
        console.log(
          `[render-worker] GPU acceleration enabled (gl=${resolvedGl}, preset=${encoder.x264Preset}, jpegQ=${jpegQuality}, heap=${heapMb}MB)`
        );
        try {
          await renderMedia(buildRenderOptions(true));
        } catch (gpuErr) {
          console.warn(
            `[render-worker] GPU render failed for ${renderId}, falling back to CPU:`,
            gpuErr instanceof Error ? gpuErr.message : String(gpuErr)
          );
          job.progress = 0;
          await renderMedia(buildRenderOptions(false));
        }
      } else {
        await renderMedia(buildRenderOptions(false));
      }
    }

    // Success
    job.status = "done";
    job.progress = 100;
    job.outputUrl = outputLocation;

    console.log(`[render-worker] Render ${renderId} completed: ${outputLocation}`);
  } catch (err) {
    job.status = "error";
    job.error = err instanceof Error ? err.message : String(err);

    console.error(`[render-worker] Render ${renderId} failed:`, err);
  }
}
