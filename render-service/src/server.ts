import fs from "node:fs";
import path from "node:path";
import express from "express";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { initBundle } from "./bundle.js";
import { executeRender } from "./render-worker.js";
import { sanitizeMotionCues } from "./motion-templates.js";

// Auto-load .env from parent directories if not already provided by container/environment
const envCandidates = [
  path.resolve(import.meta.dirname, "../.env"),
  path.resolve(import.meta.dirname, "../../backend/.env"),
  path.resolve(import.meta.dirname, "../../.env"),
];
for (const envFile of envCandidates) {
  if (fs.existsSync(envFile)) {
    try {
      if (typeof (process as any).loadEnvFile === "function") {
        (process as any).loadEnvFile(envFile);
        console.log(`[server] Loaded env from: ${envFile}`);
        break;
      }
    } catch {}
  }
}

// --- Render status types ---

export type RenderStatus = "queued" | "rendering" | "done" | "error";

export interface RenderJob {
  renderId: string;
  jobId: string;
  clipIndex: number;
  status: RenderStatus;
  progress: number;
  outputUrl?: string;
  error?: string;
}

// In-memory render job map
export const renderJobs = new Map<string, RenderJob>();

// Concurrency queue management (default max 2 parallel renders)
const MAX_CONCURRENT_RENDERS = parseInt(process.env.REMOTION_MAX_CONCURRENT || "2", 10);
let activeRenders = 0;
const renderQueue: Array<() => void> = [];

function pumpRenderQueue(): void {
  while (activeRenders < MAX_CONCURRENT_RENDERS && renderQueue.length > 0) {
    const nextTask = renderQueue.shift();
    if (nextTask) {
      activeRenders++;
      nextTask();
    }
  }
}

// --- Request validation schema ---

const motionCueSchema = z.object({
  id: z.string().optional(),
  template: z.string(),
  mode: z.string().optional(),
  start_offset: z.number(),
  duration: z.number(),
  anchor_phrase: z.string().optional(),
  theme: z.string().optional(),
  data: z.record(z.string(), z.any()).optional(),
});

const renderRequestSchema = z.object({
  jobId: z.string().min(1),
  clipIndex: z.number().int().min(0),
  concurrency: z.union([z.number(), z.string()]).optional(),
  props: z.object({
    videoUrl: z.string(),
    durationInFrames: z.number().int().positive(),
    fps: z.number().positive(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    subtitles: z.any().nullable().optional(),
    hook: z.any().nullable().optional(),
    effects: z.any().nullable().optional(),
    motionCues: z.array(motionCueSchema).optional(),
  }),
});

// --- Express app ---

const app = express();
app.use(express.json({ limit: "10mb" }));

const PORT = parseInt(process.env.PORT || "3100", 10);

const localBackendOutput = path.resolve(import.meta.dirname, "../../backend/output");
const localRootOutput = path.resolve(import.meta.dirname, "../../output");

const outputCandidates = [
  process.env.OUTPUT_DIR,
  localBackendOutput,
  localRootOutput,
  "/output",
].filter(Boolean) as string[];

for (const dir of outputCandidates) {
  if (fs.existsSync(dir)) {
    console.log(`[server] Serving /output from: ${dir}`);
    app.use("/output", express.static(dir));
  }
}

// Health check
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// Submit a render job
app.post("/render", (req, res) => {
  const parsed = renderRequestSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      error: "Invalid request body",
      details: parsed.error.issues,
    });
    return;
  }

  const { jobId, clipIndex, concurrency, props } = parsed.data;
  const renderId = uuidv4();

  const job: RenderJob = {
    renderId,
    jobId,
    clipIndex,
    status: "queued",
    progress: 0,
  };

  renderJobs.set(renderId, job);

  console.log(
    `[render] Queued render ${renderId} for job=${jobId} clip=${clipIndex} concurrency=${concurrency ?? "default"}`
  );

  // Resolve video URL: convert frontend/backend URLs to renderer's own static server
  // The renderer serves /output/* from the shared Docker volume
  let resolvedVideoUrl = props.videoUrl;
  const videoPathMatch = props.videoUrl.match(/\/videos\/([^/]+)\/(.+)$/);
  if (videoPathMatch) {
    resolvedVideoUrl = `http://localhost:${PORT}/output/${videoPathMatch[1]}/${videoPathMatch[2]}`;
    console.log(`[render] Resolved video URL: ${props.videoUrl} -> ${resolvedVideoUrl}`);
  }

  // Queue-aware dispatch - execute immediately or queue if active limit reached
  const runRender = () => {
    executeRender({
      renderId,
      jobId,
      clipIndex,
      concurrency,
      props: {
        videoUrl: resolvedVideoUrl,
        durationInFrames: props.durationInFrames,
        fps: props.fps,
        width: props.width,
        height: props.height,
        subtitles: props.subtitles ?? null,
        hook: props.hook ?? null,
        effects: props.effects ?? null,
        motionCues: sanitizeMotionCues(props.motionCues),
      },
    }).catch((err) => {
      console.error(`[render] Unhandled error for ${renderId}:`, err);
      const existingJob = renderJobs.get(renderId);
      if (existingJob) {
        existingJob.status = "error";
        existingJob.error =
          err instanceof Error ? err.message : "Unknown error";
      }
    }).finally(() => {
      activeRenders--;
      console.log(`[render] Finished render ${renderId}. Active: ${activeRenders}, Queued: ${renderQueue.length}`);
      pumpRenderQueue();
    });
  };

  if (activeRenders < MAX_CONCURRENT_RENDERS) {
    activeRenders++;
    console.log(`[render] Starting render immediately: ${renderId} (Active: ${activeRenders}/${MAX_CONCURRENT_RENDERS})`);
    runRender();
  } else {
    console.log(
      `[render] Concurrency limit reached (${activeRenders}/${MAX_CONCURRENT_RENDERS}). Queuing render ${renderId} (Queue length: ${renderQueue.length + 1})`
    );
    renderQueue.push(runRender);
  }

  res.status(202).json({ renderId, status: "queued" });
});

// Get render status
app.get("/render/:renderId", (req, res) => {
  const { renderId } = req.params;
  const job = renderJobs.get(renderId);

  if (!job) {
    res.status(404).json({ error: "Render not found" });
    return;
  }

  const response: Record<string, unknown> = {
    renderId: job.renderId,
    status: job.status,
  };

  if (job.progress !== undefined) {
    response.progress = job.progress;
  }
  if (job.outputUrl) {
    response.outputUrl = job.outputUrl;
  }
  if (job.error) {
    response.error = job.error;
  }

  res.json(response);
});

process.on("uncaughtException", (err) => {
  console.error("[render-service] Uncaught exception:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("[render-service] Unhandled rejection:", reason);
});

// --- Start server ---

async function main() {
  console.log("[render-service] Initializing Remotion bundle...");
  await initBundle();
  console.log("[render-service] Bundle ready.");

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[render-service] Listening on 0.0.0.0:${PORT}`);
  });
}

main().catch((err) => {
  console.error("[render-service] Fatal error during startup:", err);
  process.exit(1);
});

