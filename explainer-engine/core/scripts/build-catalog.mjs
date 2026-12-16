#!/usr/bin/env node
// explainer-video · scripts/build-catalog.mjs
// Generates `styles/INDEX.md` and `skills/explainer-video/references/style-catalog.md`
// from `styles/<id>/style.json`.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");

export function loadAllStyles() {
  const stylesDir = path.join(REPO_ROOT, "styles");
  const dirs = fs.readdirSync(stylesDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  const list = [];
  for (const d of dirs) {
    const p = path.join(stylesDir, d.name, "style.json");
    if (!fs.existsSync(p)) continue;
    const meta = JSON.parse(fs.readFileSync(p, "utf-8"));
    list.push(meta);
  }
  list.sort((a, b) => (a.order || 999) - (b.order || 999));
  return list;
}

const STATION_CATEGORY = {
  "01-product-launch": "Tech & Dev",
  "02-viral-shorts": "3D Cinema",
  "03-ai-tech": "Tech & Dev",
  "04-documentary": "Editorial / Vox",
  "05-finance-maps": "Finance & Data",
  "06-science-3d": "Science & Math",
  "07-courses-books": "Editorial / Vox",
  "08-creative-brand": "3D Cinema",
};

const MAP_HISTORY_RE = /(map|territor|battle|military|naval|convoy|tactic|empire|history|geopolit|frontline|border|cartograph|voyage|expedition)/i;
const FINANCE_RE = /(finance|money|stock|market|econom|cashflow|wealth|compounding|macro|invest|bank|receipt|cost|price|tax|budget|revenue)/i;

function detectEngine(styleId) {
  try {
    const demoPath = path.join(REPO_ROOT, "styles", styleId, "demo", "index.html");
    const head = fs.readFileSync(demoPath, "utf-8");
    if (/\bTHREE\s*\.|from\s+["']three["']|import\s*\*\s*as\s+THREE/i.test(head)) return "threejs";
  } catch {}
  return "canvas";
}

function resolveCategory(meta) {
  const id = String(meta.id || "");
  const blob = [id, meta.titleEn || "", ...(meta.bestForEn || []), ...(meta.tech || [])].join(" ");
  if (meta.station === "05-finance-maps") {
    if (MAP_HISTORY_RE.test(blob) && !FINANCE_RE.test(blob)) return "Map & History";
    return "Finance & Data";
  }
  return STATION_CATEGORY[meta.station] || "Editorial / Vox";
}

export function buildCatalogEntries(styles) {
  return styles.map((meta) => ({
    id: meta.id,
    name: meta.titleEn || meta.id,
    category: resolveCategory(meta),
    tags: Array.from(new Set([...(meta.bestForEn || []), ...(meta.tech || [])])).slice(0, 6),
    aspect_support: meta.supports || ["16:9", "9:16"],
    engine: detectEngine(meta.id),
    description: meta.taglineEn || meta.demoTitleEn || "",
    bgm: meta.bgm || "editorial_pulse",
    palette: meta.palette || [],
    fps: meta.fps || 30,
    duration: meta.duration || 12,
  }));
}

export function groupByStation(styles) {
  const map = new Map();
  for (const s of styles) {
    if (!map.has(s.station)) {
      map.set(s.station, {
        id: s.station,
        titleEn: s.stationTitleEn,
        titleZh: s.stationTitleZh,
        styles: [],
      });
    }
    map.get(s.station).styles.push(s);
  }
  return Array.from(map.values());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const styles = loadAllStyles();
  const stations = groupByStation(styles);

  let indexMd = `# Style Index · 100+ YouTube 3D & Animation Styles and Developer 3D Launches\n\n`;
  indexMd += `> **${styles.length} deterministic templates across ${stations.length} categories**. Render **16:9 YouTube** and **9:16 Shorts** in pure code at **$0 AI generation cost**. Generated from \`styles/*/style.json\`.\n\n`;

  for (const st of stations) {
    indexMd += `## ${st.id.slice(0, 2)} · ${st.titleEn} (${st.titleZh})\n\n`;
    indexMd += `| # | Slug | Style (EN / 中文) | Demo Film | Best For | BGM | YouTube Benchmark |\n`;
    indexMd += `| :---: | :--- | :--- | :--- | :--- | :--- | :--- |\n`;
    for (const s of st.styles) {
      const channel = s.benchmarkChannel;
      const subscribers = channel?.subscribersDisplay;
      const cells = [
        String(s.order).padStart(2, "0"),
        `[\`${s.id}\`](${s.id}/STYLE.md)`,
        `**${s.titleEn}**<br>${s.titleZh}`,
        `*${s.demoTitleEn}*`,
        (s.bestForEn || []).slice(0, 2).join(", "),
        `\`${s.bgm}\``,
        channel ? channel.handle + (subscribers ? ` (${subscribers})` : "") : "-",
      ];
      indexMd += `| ${cells.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |\n`;
    }
    indexMd += `\n`;
  }

  fs.writeFileSync(path.join(REPO_ROOT, "styles/INDEX.md"), indexMd, "utf-8");
  const catalog = {
    engine: "shortscraft-explainer-engine",
    version: 1,
    total: styles.length,
    categories: Array.from(new Set(buildCatalogEntries(styles).map((entry) => entry.category))).sort(),
    styles: buildCatalogEntries(styles),
  };
  fs.writeFileSync(path.join(REPO_ROOT, "styles/catalog.json"), JSON.stringify(catalog, null, 2), "utf-8");

  console.log(`Generated styles/INDEX.md and styles/catalog.json (${styles.length} styles across ${stations.length} stations).`);
}
