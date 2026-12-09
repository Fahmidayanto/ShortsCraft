import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { selectComposition, renderMedia } from "@remotion/renderer";
import { getBundleLocation } from "./bundle.js";
import { renderJobs } from "./server.js";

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

async function compositeOverlayWithFfmpeg(
  baseVideoPath: string,
  overlayWebmPath: string,
  outputLocation: string,
  nvencPreset: string
): Promise<"h264_nvenc" | "libx264"> {
  const filter = "[0:v][1:v]overlay=0:0:shortest=1:format=auto[v]";
  const nvencArgs = [
    "-y",
    "-loglevel", "error",
    "-i", baseVideoPath,
    "-c:v", "libvpx",
    "-i", overlayWebmPath,
    "-filter_complex", filter,
    "-map", "[v]",
    "-map", "0:a?",
    "-c:v", "h264_nvenc",
    "-preset", nvencPreset,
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
    console.warn(
      `[render-worker] NVENC overlay composite failed, falling back to libx264:`,
      nvencErr instanceof Error ? nvencErr.message : String(nvencErr)
    );
    const x264Args = [
      "-y",
      "-loglevel", "error",
      "-i", baseVideoPath,
      "-c:v", "libvpx",
      "-i", overlayWebmPath,
      "-filter_complex", filter,
      "-map", "[v]",
      "-map", "0:a?",
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-crf", "20",
      "-pix_fmt", "yuv420p",
      "-c:a", "copy",
      "-movflags", "+faststart",
      outputLocation,
    ];
    await execFileAsync("ffmpeg", x264Args, { maxBuffer: 10 * 1024 * 1024 });
    return "libx264";
  }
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
      x264Preset: "ultrafast" as const,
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
    const nvencPresetRaw = (process.env.FFMPEG_NVENC_PRESET || "p3").trim().toLowerCase();
    const nvencPreset = /^p[1-7]$/.test(nvencPresetRaw) ? nvencPresetRaw : "p3";

    let renderedViaOverlay = false;
    if (localBaseVideo) {
      const overlayLocation = path.join(jobOutputDir, `overlay_${clipIndex}_${timestamp}.webm`);
      console.log(
        `[render-worker] Transparent overlay-only mode active (base=${path.basename(localBaseVideo)}, gl=${useGpu ? resolvedGl : "cpu"})`
      );
      try {
        const overlayComposition = await selectComposition({
          serveUrl: bundleLocation,
          id: "ShortVideo",
          inputProps: { ...props, overlayOnly: true },
        });
        const vp8FastOverride = ({ args }: { type: "pre-stitcher" | "stitcher"; args: string[] }) => {
          const out: string[] = [];
          let injected = false;
          for (let i = 0; i < args.length; i++) {
            const tok = args[i];
            if (tok === "-deadline" || tok === "-cpu-used") {
              i++;
              continue;
            }
            out.push(tok);
            if (!injected && (tok === "libvpx" || tok === "libvpx-vp9")) {
              out.push("-deadline", "realtime", "-cpu-used", "8", "-auto-alt-ref", "0");
              injected = true;
            }
          }
          return out;
        };

        await renderMedia({
          composition: overlayComposition,
          serveUrl: bundleLocation,
          codec: "vp8",
          imageFormat: "png",
          pixelFormat: "yuva420p",
          muted: true,
          overwrite: true,
          outputLocation: overlayLocation,
          concurrency: resolvedConcurrency,
          timeoutInMilliseconds: 120000,
          hardwareAcceleration: useGpu ? "if-possible" : "disable",
          ffmpegOverride: vp8FastOverride,
          chromiumOptions: {
            disableWebSecurity: true,
            ...(useGpu ? { gl: resolvedGl } : {}),
            args: useGpu
              ? baseArgs
              : [...baseArgs, "--disable-gpu", "--disable-accelerated-2d-canvas"],
          } as any,
          onProgress: ({ progress }: { progress: number }) => {
            const percent = Math.min(85, Math.round(progress * 85));
            job.progress = percent;
            if (percent % 10 === 0) {
              console.log(`[render-worker] ${renderId} overlay progress: ${percent}%`);
            }
          },
        });

        job.progress = 88;
        const t0 = Date.now();
        const encoderUsed = await compositeOverlayWithFfmpeg(
          localBaseVideo,
          overlayLocation,
          outputLocation,
          nvencPreset
        );
        console.log(
          `[render-worker] Overlay composited via ${encoderUsed} in ${((Date.now() - t0) / 1000).toFixed(1)}s`
        );
        renderedViaOverlay = true;
      } catch (overlayErr) {
        console.warn(
          `[render-worker] Transparent overlay mode failed for ${renderId}, falling back to full render:`,
          overlayErr instanceof Error ? overlayErr.message : String(overlayErr)
        );
        job.progress = 0;
      } finally {
        try {
          if (fs.existsSync(overlayLocation)) fs.unlinkSync(overlayLocation);
        } catch {}
      }
    }

    if (!renderedViaOverlay) {
      if (useGpu) {
        console.log(
          `[render-worker] GPU acceleration enabled (gl=${resolvedGl}, preset=ultrafast, jpegQ=${jpegQuality}, heap=${heapMb}MB)`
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
