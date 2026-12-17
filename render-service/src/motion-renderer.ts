import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer, { type Browser } from "puppeteer-core";
import {
  buildCustomMotionHtml,
  buildMotionCueHtml,
  threeJsEnabled,
  validateCustomCuePayload,
  type MotionCue,
} from "./motion-templates.js";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export const STAGE_WIDTH = 1080;
export const STAGE_HEIGHT = 1920;

export interface RenderedCue {
  framesDir: string;
  framesPattern: string;
  startNumber: number;
  fps: number;
  startOffset: number;
  duration: number;
  mode: string;
  totalFrames: number;
  mattePath?: string;
}

export function computeDomShrinkScale(
  viewportWidth: number,
  viewportHeight: number,
  scrollWidth: number,
  scrollHeight: number
): number {
  if (viewportWidth <= 0 || viewportHeight <= 0) return 1;
  const sx = scrollWidth > viewportWidth ? viewportWidth / scrollWidth : 1;
  const sy = scrollHeight > viewportHeight ? viewportHeight / scrollHeight : 1;
  const scale = Math.min(sx, sy, 1);
  return Number.isFinite(scale) && scale > 0 ? Math.max(0.25, scale) : 1;
}

export function domQcShouldSkip(report: { visible?: boolean }): boolean {
  return report.visible === false;
}

const FONT_FILES = [
  { family: "Syne", weight: 800, file: "Syne-800.woff2" },
  { family: "Space Grotesk", weight: 500, file: "SpaceGrotesk-500.woff2" },
  { family: "Space Grotesk", weight: 700, file: "SpaceGrotesk-700.woff2" },
  { family: "Instrument Serif", weight: 400, file: "InstrumentSerif-400.woff2" },
  { family: "JetBrains Mono", weight: 500, file: "JetBrainsMono-500.woff2" },
];

function resolveFile(...candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/** GSAP is bundled locally: a CDN would break renders without internet access. */
function readGsapSource(): string {
  const file = resolveFile(
    path.resolve(MODULE_DIR, "../node_modules/gsap/dist/gsap.min.js"),
    path.resolve(MODULE_DIR, "../../node_modules/gsap/dist/gsap.min.js")
  );
  if (!file) {
    throw new Error("GSAP bundle not found. Run npm install in render-service.");
  }
  return fs.readFileSync(file, "utf8");
}

/** Offline Three.js bundle, read only when a cue actually needs 3D. */
export function readThreeSource(): string {
  const file = resolveFile(
    path.resolve(MODULE_DIR, "../assets/vendor/three.iife.min.js"),
    path.resolve(MODULE_DIR, "../../assets/vendor/three.iife.min.js")
  );
  if (!file) {
    throw new Error(
      "Three.js vendor bundle not found. Run npm install (build:vendor) in render-service."
    );
  }
  return fs.readFileSync(file, "utf8");
}

function buildFontCss(): string {
  const dir = path.resolve(MODULE_DIR, "../assets/fonts");
  const rules: string[] = [];
  for (const font of FONT_FILES) {
    const file = path.join(dir, font.file);
    if (!fs.existsSync(file)) continue;
    const base64 = fs.readFileSync(file).toString("base64");
    rules.push(
      `@font-face{font-family:'${font.family}';font-style:normal;font-weight:${font.weight};` +
        `font-display:block;src:url(data:font/woff2;base64,${base64}) format('woff2');}`
    );
  }
  return rules.join("\n");
}

async function resolveBrowserExecutable(): Promise<string | undefined> {
  for (const candidate of [process.env.PUPPETEER_EXECUTABLE_PATH, process.env.CHROME_PATH]) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }

  try {
    // browserExecutable expects an absolute path, so it stays unset here: Remotion
    // then resolves (or downloads) its own headless shell and returns the path.
    const { ensureBrowser } = await import("@remotion/renderer");
    const status = await ensureBrowser({
      chromeMode: "headless-shell",
      onBrowserDownload: () => ({
        version: null,
        onProgress: ({ percent }: { percent: number }) => {
          if (percent % 25 === 0) {
            console.log(`[motion-renderer] downloading Chromium headless shell ${percent}%`);
          }
        },
      }),
    });
    if (status && "path" in status && status.path) return status.path;
  } catch (err) {
    console.warn(
      "[motion-renderer] Remotion browser unavailable:",
      err instanceof Error ? err.message : String(err)
    );
  }

  for (const candidate of localRemotionBrowserCandidates()) {
    if (fs.existsSync(candidate)) return candidate;
  }

  return undefined;
}

/** Remotion keeps its headless shell in <package root>/node_modules/.remotion. */
export function localRemotionBrowserCandidates(): string[] {
  const platform =
    process.platform === "win32"
      ? "win64"
      : process.platform === "darwin"
        ? process.arch === "arm64"
          ? "mac-arm64"
          : "mac-x64"
        : "linux64";
  const executable = platform === "win64" ? "chrome-headless-shell.exe" : "chrome-headless-shell";

  const roots = [
    path.resolve(process.cwd(), "node_modules/.remotion"),
    path.resolve(MODULE_DIR, "../node_modules/.remotion"),
    path.resolve(MODULE_DIR, "../../node_modules/.remotion"),
    path.resolve(process.cwd(), ".remotion"),
  ];

  return roots.map((root) =>
    path.join(root, "chrome-headless-shell", platform, `chrome-headless-shell-${platform}`, executable)
  );
}

/**
 * How many cues may render at the same time.
 * Unset (or 0) uses min(cueCount, 3), a number caps the pool.
 */
export function resolveMotionConcurrency(cueCount: number, envValue?: string): number {
  if (cueCount <= 0) return 1;
  const raw = (envValue ?? process.env.MOTION_RENDER_CONCURRENCY ?? "").trim();
  const parsed = parseInt(raw, 10);
  const requested = Number.isFinite(parsed) && parsed > 0 ? parsed : Math.min(cueCount, 3);
  return Math.max(1, Math.min(cueCount, requested));
}

interface SharedAssets {
  gsapSource: string;
  fontCss: string;
  threeSource?: string;
}

/**
 * Runs the workers over the cues with a bounded pool.
 * Results keep the input order, so the FFmpeg input index of every cue stays
 * the same as the order the caller passed in.
 */
async function runPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let cursor = 0;
  let failed = false;

  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (true) {
      if (failed) return;
      const index = cursor++;
      if (index >= items.length) return;
      try {
        results[index] = { status: "fulfilled", value: await worker(items[index], index) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
        failed = true;
      }
    }
  });

  await Promise.all(runners);
  return results;
}

async function renderSingleCue(
  browser: Browser,
  cue: MotionCue,
  assets: SharedAssets,
  opts: { fps: number; workDir: string },
  createdDirs: string[]
): Promise<RenderedCue | null> {
  const custom = cue.template === "custom_html";

  if (custom && cue.style === "three_3d" && !assets.threeSource) {
    console.warn(`[motion-renderer] cue ${cue.id} skipped: offline Three.js bundle unavailable`);
    return null;
  }

  if (custom) {
    const validation = validateCustomCuePayload(cue.data);
    if (!validation.ok) {
      // One bad custom cue must not take the other cues down with it.
      console.warn(`[motion-renderer] cue ${cue.id} rejected: ${validation.reason}`);
      return null;
    }
  }

  const page = await browser.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => {
    const msg = err instanceof Error ? err.message : String(err);
    pageErrors.push(msg);
    console.error(`[motion-renderer] cue ${cue.id} pageerror: ${msg}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      pageErrors.push(text);
      console.error(`[motion-renderer] cue ${cue.id} console.error: ${text}`);
    }
  });

  try {
    await page.setViewport({ width: STAGE_WIDTH, height: STAGE_HEIGHT, deviceScaleFactor: 1 });

    // No cue may reach the network or local filesystem: only inline data: and about: URLs are allowed.
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const url = request.url();
      if (url.startsWith("data:") || url.startsWith("about:")) {
        request.continue().catch(() => {});
      } else {
        request.abort("blockedbyclient").catch(() => {});
      }
    });

    const html = custom
      ? buildCustomMotionHtml(cue, {
          gsapSource: assets.gsapSource,
          fontCss: assets.fontCss,
          threeSource: cue.style === "three_3d" ? assets.threeSource : undefined,
        })
      : buildMotionCueHtml(cue, { gsapSource: assets.gsapSource, fontCss: assets.fontCss });
    await page.setContent(html, { waitUntil: "load" });
    try {
      await page.waitForFunction(() => Boolean((window as any).OPENER?.ready), { timeout: 20000 });
    } catch (err) {
      const detail = pageErrors.length ? `: ${pageErrors.join("; ")}` : "";
      const base = err instanceof Error ? err.message : String(err);
      throw new Error(`cue ${cue.id} was not ready (${base})${detail}`);
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const domQcOn = (process.env.MOTION_RENDER_DOM_QC ?? "1").trim().toLowerCase() !== "0";
    if (domQcOn) {
      try {
        const isMultiBeat = (Array.isArray(cue.beats) && cue.beats.length >= 2) || cue.duration > 5.5;
        const qcTimes = isMultiBeat
          ? [cue.duration * 0.5, Math.max(0.5, cue.duration - 0.8)]
          : [cue.duration * 0.5];

        let anyVisible = false;
        let worstSw = 0;
        let worstSh = 0;
        let lastVw = STAGE_WIDTH;
        let lastVh = STAGE_HEIGHT;

        for (const sampleTime of qcTimes) {
          await page.evaluate((tSample) => {
            (window as any).OPENER.seek(tSample);
            return new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            });
          }, sampleTime);

          const sample = await page.evaluate(() => {
            const rig = document.querySelector(".rig") as HTMLElement | null;
            const rigRect = rig ? rig.getBoundingClientRect() : null;
            const rigScaleX = rig && rig.offsetWidth > 0 && rigRect ? rigRect.width / rig.offsetWidth : 1;
            const rigScaleY = rig && rig.offsetHeight > 0 && rigRect ? rigRect.height / rig.offsetHeight : 1;
            const rigLeft = rig ? rig.offsetLeft : 0;
            const rigTop = rig ? rig.offsetTop : 0;

            const rigEls = Array.from(document.querySelectorAll(".rig *")).filter(
              (el) => !el.classList.contains("world")
            );
            const visibleEls = rigEls.filter((el) => {
              const r = el.getBoundingClientRect();
              const cs = window.getComputedStyle(el as Element);
              return (
                r.width > 1 &&
                r.height > 1 &&
                cs.display !== "none" &&
                cs.visibility !== "hidden" &&
                Number(cs.opacity || "1") > 0
              );
            });
            const visible = visibleEls.length > 0;

            const isClippedByAncestor = (el: Element): boolean => {
              let cur = el.parentElement;
              while (cur && cur !== rig) {
                const ov = window.getComputedStyle(cur).overflow;
                if (ov === "hidden" || ov === "clip") return true;
                cur = cur.parentElement;
              }
              return false;
            };

            let maxRight = 0;
            let maxBottom = 0;
            for (const el of visibleEls) {
              if (isClippedByAncestor(el)) continue;
              const r = el.getBoundingClientRect();
              const right = rigRect
                ? rigLeft + (r.right - rigRect.left) / (rigScaleX || 1)
                : r.right;
              const bottom = rigRect
                ? rigTop + (r.bottom - rigRect.top) / (rigScaleY || 1)
                : r.bottom;
              if (right > maxRight) maxRight = right;
              if (bottom > maxBottom) maxBottom = bottom;
            }

            return {
              visible,
              vw: window.innerWidth,
              vh: window.innerHeight,
              sw: Math.max(maxRight, 0),
              sh: Math.max(maxBottom, 0),
            };
          });
          if (sample.visible) anyVisible = true;
          if (sample.sw > worstSw) worstSw = sample.sw;
          if (sample.sh > worstSh) worstSh = sample.sh;
          lastVw = sample.vw;
          lastVh = sample.vh;
        }

        const qc = {
          visible: anyVisible,
          overflow: worstSw > lastVw + 1 || worstSh > lastVh + 1,
          vw: lastVw,
          vh: lastVh,
          sw: worstSw,
          sh: worstSh,
        };
        if (domQcShouldSkip(qc)) {
          console.warn(`[motion-renderer] cue ${cue.id} DOM QC: no visible element, skipping cue`);
          if (custom) return null;
        } else if (qc.overflow) {
          const scale = computeDomShrinkScale(qc.vw, qc.vh, qc.sw, qc.sh);
          console.warn(
            `[motion-renderer] cue ${cue.id} DOM QC: overflow ${Math.round(qc.sw)}x${Math.round(qc.sh)}, auto-shrink scale=${scale.toFixed(3)}`
          );
          await page.evaluate((s) => {
            const stage = document.querySelector(".stage") as HTMLElement | null;
            if (stage && s < 1) {
              stage.style.transformOrigin = "center center";
              stage.style.transform = `scale(${s})`;
            }
          }, scale);
        }
      } catch (qcErr) {
        console.warn(
          `[motion-renderer] cue ${cue.id} DOM QC skipped: ${qcErr instanceof Error ? qcErr.message : String(qcErr)}`
        );
      }
      await page.evaluate(() => {
        (window as any).OPENER.seek(0);
      });
    }

    const totalFrames = Math.max(1, Math.round(cue.duration * opts.fps));
    const framesDir = fs.mkdtempSync(path.join(opts.workDir, `bm-cue-${cue.id}-`));
    createdDirs.push(framesDir);

    for (let frame = 0; frame < totalFrames; frame++) {
      const time = frame / opts.fps;
      await page.evaluate((seekTo) => {
        (window as any).OPENER.seek(seekTo);
        // Two frames of breathing room: the screenshot must catch the paint
        // that the seek produced, not the state before it.
        return new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
      }, time);
      await page.screenshot({
        path: path.join(framesDir, `f${String(frame).padStart(5, "0")}.png`),
        type: "png",
        omitBackground: cue.mode === "overlay_card" || cue.mode === "behind_head",
      });
    }

    console.log(
      `[motion-renderer] cue ${cue.id} (${cue.template}/${cue.mode}) -> ${totalFrames} frames`
    );

    return {
      framesDir,
      framesPattern: path.join(framesDir, "f%05d.png"),
      startNumber: 0,
      fps: opts.fps,
      startOffset: cue.start_offset,
      duration: cue.duration,
      mode: cue.mode,
      totalFrames,
      ...(cue.matte_path ? { mattePath: cue.matte_path } : {}),
    };
  } catch (err) {
    if (custom) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[motion-renderer] cue ${cue.id} failed and was skipped: ${msg}`);
      return null;
    }
    throw err;
  } finally {
    try {
      await page.close();
    } catch {}
  }
}

/**
 * Renders every cue to a PNG sequence with headless Chromium.
 * Each frame is produced by seeking the GSAP timeline, so the output is
 * deterministic and identical on every run. Cues render in parallel tabs of
 * one browser, and the result keeps the input order.
 */
export async function renderMotionCues(
  cues: MotionCue[],
  opts: { fps: number; workDir: string }
): Promise<RenderedCue[]> {
  const rendered: RenderedCue[] = [];
  if (!cues.length) return rendered;

  const executablePath = await resolveBrowserExecutable();
  if (!executablePath) {
    throw new Error(
      "No Chromium binary found for motion cue rendering. Set PUPPETEER_EXECUTABLE_PATH to a Chrome/Chromium binary."
    );
  }
  const needsWebgl = cues.some((cue) => cue.style === "three_3d" && threeJsEnabled());
  const gpuArgs = needsWebgl
    ? [
        "--enable-webgl",
        "--ignore-gpu-blocklist",
        "--use-gl=angle",
        `--use-angle=${process.env.MOTION_WEBGL_ANGLE || "swiftshader"}`,
        "--enable-unsafe-swiftshader",
      ]
    : ["--disable-gpu"];
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      "--mute-audio",
      "--font-render-hinting=none",
      ...gpuArgs,
    ],
  });

  const createdDirs: string[] = [];

  try {
    let threeSource: string | undefined;
    if (needsWebgl) {
      try {
        threeSource = readThreeSource();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[motion-renderer] offline Three.js bundle unavailable; three_3d cues skipped: ${msg}`);
      }
    }
    const assets: SharedAssets = {
      gsapSource: readGsapSource(),
      fontCss: buildFontCss(),
      threeSource,
    };
    const concurrency = resolveMotionConcurrency(cues.length);
    console.log(
      `[motion-renderer] rendering ${cues.length} cue(s) with concurrency ${concurrency}`
    );

    const settled = await runPool(cues, concurrency, (cue) =>
      renderSingleCue(browser, cue, assets, opts, createdDirs)
    );

    const failure = settled.find(
      (result): result is PromiseRejectedResult => result?.status === "rejected"
    );
    if (failure) {
      throw failure.reason instanceof Error ? failure.reason : new Error(String(failure.reason));
    }

    for (const result of settled) {
      // A rejected custom cue is skipped, the remaining cues keep their order.
      if (result?.status === "fulfilled" && result.value) rendered.push(result.value);
    }
  } catch (err) {
    // A cue that failed halfway must not leave its frames behind for the ones
    // that already succeeded.
    for (const dir of createdDirs) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
    throw err;
  } finally {
    await browser.close();
  }

  return rendered;
}
