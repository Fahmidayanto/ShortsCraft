/**
 * ShortsCraft Explainer Engine · core/render/browser.mjs
 * Cross-platform local Chrome/Chromium discovery & Playwright-Core launcher.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

function remotionChromeCandidates() {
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
    path.resolve(process.cwd(), "render-service/node_modules/.remotion"),
    path.resolve(process.cwd(), "node_modules/.remotion"),
    path.resolve(process.cwd(), "../render-service/node_modules/.remotion"),
    path.resolve(process.cwd(), "../node_modules/.remotion"),
  ];
  return roots.map((root) =>
    path.join(root, "chrome-headless-shell", platform, `chrome-headless-shell-${platform}`, executable)
  );
}

export function findChromeExecutable() {
  for (const envKey of ["EXPLAINER_CHROME_PATH", "PUPPETEER_EXECUTABLE_PATH", "CHROME_PATH"]) {
    const candidate = process.env[envKey];
    if (candidate && fs.existsSync(candidate)) return candidate;
  }

  for (const candidate of remotionChromeCandidates()) {
    if (fs.existsSync(candidate)) return candidate;
  }

  const candidates = [];
  const platform = os.platform();

  if (platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    );
  } else if (platform === "linux") {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/snap/bin/chromium"
    );
  } else if (platform === "win32") {
    const pf = process.env["PROGRAMFILES"] || "C:\\Program Files";
    const pf86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
    const local = process.env["LOCALAPPDATA"] || "";
    candidates.push(
      path.join(pf, "Google\\Chrome\\Application\\chrome.exe"),
      path.join(pf86, "Google\\Chrome\\Application\\chrome.exe"),
      path.join(local, "Google\\Chrome\\Application\\chrome.exe"),
      path.join(pf, "Microsoft\\Edge\\Application\\msedge.exe")
    );
  }

  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

export function resolveGlMode() {
  const raw = String(process.env.EXPLAINER_GL || "").trim().toLowerCase();
  if (raw === "swiftshader" || raw === "cpu" || raw === "software") return "swiftshader";
  if (raw === "egl" || raw === "gpu") return "egl";
  if (process.platform === "linux") return "egl";
  return "default";
}

export async function launchHeadlessBrowser() {
  const executablePath = findChromeExecutable();
  const glMode = resolveGlMode();
  const args = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--font-render-hinting=none",
    "--hide-scrollbars",
    "--mute-audio",
  ];
  if (glMode === "egl") {
    args.push("--use-gl=angle", "--use-angle=egl");
  } else if (glMode === "swiftshader") {
    args.push("--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader");
  } else {
    args.push("--use-gl=angle");
  }
  const launchOpts = { headless: true, args };
  if (executablePath) {
    launchOpts.executablePath = executablePath;
  }
  return chromium.launch(launchOpts);
}

export function resolveTargetUrl(input, baseUrl, repoRoot) {
  const qIdx = input.indexOf("?");
  const cleanInput = qIdx >= 0 ? input.slice(0, qIdx) : input;
  const extraQuery = qIdx >= 0 ? input.slice(qIdx + 1) : "";

  // Accept style slug (e.g. "vox-halftone"), relative path, or directory containing index.html
  const styleDemo = path.join(repoRoot, "styles", cleanInput, "demo", "index.html");
  if (fs.existsSync(styleDemo)) {
    return {
      urlPath: `/styles/${cleanInput}/demo/index.html`,
      absHtml: styleDemo,
      extraMount: null,
      extraQuery,
    };
  }

  let abs = path.resolve(cleanInput);
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
    if (fs.existsSync(path.join(abs, "demo", "index.html"))) {
      abs = path.join(abs, "demo", "index.html");
    } else {
      abs = path.join(abs, "index.html");
    }
  }

  if (!fs.existsSync(abs)) {
    throw new Error(`Target HTML or style not found: ${cleanInput}`);
  }

  const repoResolved = path.resolve(repoRoot);
  if (abs.startsWith(repoResolved)) {
    const rel = path.relative(repoResolved, abs).split(path.sep).join("/");
    return { urlPath: `/${rel}`, absHtml: abs, extraMount: null, extraQuery };
  }

  const parentDir = path.dirname(abs);
  const fileName = path.basename(abs);
  return {
    urlPath: `/external/${fileName}`,
    absHtml: abs,
    extraMount: parentDir,
    extraQuery,
  };
}
