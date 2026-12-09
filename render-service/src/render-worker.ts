import fs from "node:fs";
import path from "node:path";
import { selectComposition, renderMedia } from "@remotion/renderer";
import { getBundleLocation } from "./bundle.js";
import { renderJobs } from "./server.js";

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
