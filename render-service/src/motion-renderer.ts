import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { buildMotionCueHtml, type MotionCue } from "./motion-templates.js";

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
 * Renders every cue to a PNG sequence with headless Chromium.
 * Each frame is produced by seeking the GSAP timeline, so the output is
 * deterministic and identical on every run.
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
      "--disable-gpu",
    ],
  });

  try {
    const gsapSource = readGsapSource();
    const fontCss = buildFontCss();
    const page = await browser.newPage();
    await page.setViewport({ width: STAGE_WIDTH, height: STAGE_HEIGHT, deviceScaleFactor: 1 });

    const createdDirs: string[] = [];

    try {
      for (const cue of cues) {
        const html = buildMotionCueHtml(cue, { gsapSource, fontCss });
        await page.setContent(html, { waitUntil: "load" });
        await page.waitForFunction(() => Boolean((window as any).OPENER?.ready), { timeout: 20000 });
        await page.evaluate(async () => {
          await document.fonts.ready;
        });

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
            omitBackground: cue.mode === "overlay_card",
          });
        }

        console.log(
          `[motion-renderer] cue ${cue.id} (${cue.template}/${cue.mode}) -> ${totalFrames} frames`
        );

        rendered.push({
          framesDir,
          framesPattern: path.join(framesDir, "f%05d.png"),
          startNumber: 0,
          fps: opts.fps,
          startOffset: cue.start_offset,
          duration: cue.duration,
          mode: cue.mode,
          totalFrames,
        });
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
    }
  } finally {
    await browser.close();
  }

  return rendered;
}
