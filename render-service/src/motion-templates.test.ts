import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildBehindHeadHtml,
  buildCustomMotionHtml,
  buildMotionCueHtml,
  cuesCanOverlap,
  diversifyMotionCues,
  entranceFromState,
  entranceToState,
  escapeHtml,
  exitToState,
  normalizeCustomMotionCss,
  normalizeCustomMotionHtml,
  normalizeCustomMotionJs,
  motionCueModeWarnings,
  MOTION_ENTRANCES,
  MOTION_EXITS,
  MOTION_PERSONALITIES,
  MOTION_TEMPLATE_IDS,
  MOTION_THEMES,
  punchFontSizePx,
  punchWords,
  resolveMotionTiming,
  resolveMotionTheme,
  sanitizeCssColor,
  sanitizeMotionCues,
  splitHighlight,
  statValueFontSizePx,
  validateCustomCuePayload,
  type MotionCue,
} from "./motion-templates.js";
import { MOTION_ICON_IDS, motionIconSvg, resolveMotionIcon } from "./motion-icons.js";
import { motionCueSchema } from "./motion-cue-schema.js";
import { buildCueInputArgs, buildMatteInputArgs, buildOverlayFiltergraph } from "./motion-ffmpeg.js";
import {
  computeDomShrinkScale,
  domQcShouldSkip,
  localRemotionBrowserCandidates,
  resolveMotionConcurrency,
} from "./motion-renderer.js";
import {
  noteNvencFailure,
  resetNvencAvailability,
  resolveFfmpegEncoderConfig,
  shouldTryNvenc,
} from "./ffmpeg-encoder.js";

const GSAP_STUB = "/* gsap stub */";

function cue(overrides: Partial<MotionCue> = {}): MotionCue {
  return {
    id: "cue_1",
    template: "stat_compare",
    mode: "cutaway",
    start_offset: 8.4,
    duration: 4,
    data: { kicker: "PORTFOLIO RETURN 2026" },
    ...overrides,
  };
}

test("escapeHtml neutralizes markup characters", () => {
  assert.equal(
    escapeHtml(`<script>"x" & 'y'</script>`),
    "&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;"
  );
  assert.equal(escapeHtml(undefined), "");
});

test("generated page exposes the deterministic OPENER contract", () => {
  const html = buildMotionCueHtml(cue(), { gsapSource: GSAP_STUB });
  assert.ok(html.includes("window.OPENER"));
  assert.ok(html.includes("ready: false"));
  assert.ok(html.includes("window.OPENER.ready = true"));
  assert.ok(html.includes("onSeek: function (fn)"));
  assert.ok(html.includes("seek: function (t)"));
  assert.ok(html.includes("tl.pause(0)"));
  assert.ok(html.includes("var DURATION = 4;"));
});

test("transcript text is escaped inside the generated page", () => {
  const html = buildMotionCueHtml(
    cue({ data: { kicker: `<img src=x onerror="alert('1')">` } }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;"));
});

test("every template renders its own markup", () => {
  for (const template of MOTION_TEMPLATE_IDS) {
    const html = buildMotionCueHtml(cue({ template }), { gsapSource: GSAP_STUB });
    assert.ok(html.includes("<!doctype html>"));
    assert.ok(html.includes("OPENER"));
  }
});

test("the new editorial templates bring their own structure", () => {
  const article = buildMotionCueHtml(
    cue({
      template: "article_highlight",
      data: {
        source: "KONTAN",
        headline: "Harga diskon naik jadi 750 persen",
        highlight: "750 persen",
        body: ["Baris pertama artikel"],
        byline: "Redaksi",
      },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(article.includes("article-headline"));
  assert.ok(article.includes("article-body"));

  const terminal = buildMotionCueHtml(
    cue({ template: "terminal_insert", data: { command: "codex skills load", lines: ["skill added"], success: "ready" } }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(terminal.includes("term-body"));
  assert.ok(terminal.includes("data-cmd="));
  assert.ok(terminal.includes("term-cursor"));

  const progress = buildMotionCueHtml(
    cue({ template: "timeline_progress", data: { steps: ["2021", "2023"], notes: ["kecil", "besar"] } }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(progress.includes("tl-node"));
  assert.ok(progress.includes("tl-fill"));

  const cause = buildMotionCueHtml(
    cue({ template: "cause_effect", data: { cause_title: "Sibuk", effect_title: "Fokus" } }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(cause.includes("ce-cause"));
  assert.ok(cause.includes("ce-effect"));

  const mini = buildMotionCueHtml(
    cue({ template: "mini_callout", data: { value: "163", label: "sinyal" } }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(mini.includes("mini-value"));
  assert.ok(mini.includes("mini-label"));
});

test("the surface theme reaches the page", () => {
  for (const theme of MOTION_THEMES) {
    const html = buildMotionCueHtml(cue({ theme }), { gsapSource: GSAP_STUB });
    assert.ok(html.includes(`theme-${theme}`), theme);
  }
});

test("an unknown or legacy theme falls back to the neutral dark surface", () => {
  assert.equal(resolveMotionTheme("warm_light"), "warm_light");
  assert.equal(resolveMotionTheme("clean_dark"), "clean_dark");
  assert.equal(resolveMotionTheme("editorial_dark"), "clean_dark");
  assert.equal(resolveMotionTheme("neon_glow"), "clean_dark");
  assert.equal(resolveMotionTheme(undefined), "clean_dark");
});

test("the camera rig focuses in and pulls back out", () => {
  const cutaway = buildMotionCueHtml(cue(), { gsapSource: GSAP_STUB });
  assert.ok(cutaway.includes('<div class="rig">'));
  assert.ok(cutaway.includes("filter:'blur(5px)'"));
  assert.ok(cutaway.includes("opacity:0"));

  const overlay = buildMotionCueHtml(cue({ mode: "overlay_card" }), { gsapSource: GSAP_STUB });
  assert.ok(overlay.includes("filter:'blur(5px)')") === false);
});

test("generated pages carry no external resource and no colour wash", () => {
  for (const template of MOTION_TEMPLATE_IDS) {
    const html = buildMotionCueHtml(cue({ template }), { gsapSource: GSAP_STUB });
    assert.ok(!html.includes("http://"), template);
    assert.ok(!html.includes("https://"), template);
    assert.ok(!html.includes("radial-gradient"), template);
  }
});

test("the article marker sits behind the highlighted phrase", () => {
  const parts = splitHighlight("Harga diskon naik jadi 750 persen", "750 persen");
  assert.equal(parts.mark, "750 persen");
  assert.equal(parts.before, "Harga diskon naik jadi ");

  // A phrase that is not in the headline is never invented.
  assert.equal(splitHighlight("Harga diskon naik", "tidak ada").mark, "");
  assert.equal(splitHighlight("", "apa saja").before, "");

  const html = buildMotionCueHtml(
    cue({
      template: "article_highlight",
      data: { headline: "Harga diskon naik jadi 750 persen", highlight: "750 persen" },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(html.includes("hl-mark"));
  assert.ok(html.includes("750 persen"));
});

test("terminal text is escaped before it reaches the page", () => {
  const html = buildMotionCueHtml(
    cue({ template: "terminal_insert", data: { command: 'echo "<script>alert(1)</script>"' } }),
    { gsapSource: GSAP_STUB }
  );
  // The page itself carries script tags, so the check targets the command.
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!html.includes("<script>alert(1)"));
});

function customCue(data: Record<string, unknown>): MotionCue {
  return {
    id: "custom_1",
    template: "custom_html",
    mode: "cutaway",
    start_offset: 8,
    duration: 4,
    data,
  };
}

test("custom cue payloads are screened for network, scripts and size", () => {
  assert.equal(validateCustomCuePayload({ html: "<div>ok</div>" }).ok, true);
  assert.equal(validateCustomCuePayload({ html: "<script src='x'></script>" }).ok, false);
  assert.equal(validateCustomCuePayload({ js: "fetch('https://example.com')" }).ok, false);
  assert.equal(validateCustomCuePayload({ js: "new XMLHttpRequest()" }).ok, false);
  assert.equal(validateCustomCuePayload({ js: "window.open('x')" }).ok, false);
  assert.equal(validateCustomCuePayload({ js: "window . open ('x')" }).ok, false);
  assert.equal(
    validateCustomCuePayload({
      html: "<canvas id='sc-3d'></canvas>",
      js: "window.OPENER.onSeek(function (t) { tl.seek(t); });",
    }).ok,
    true
  );
  // A timer would break the deterministic seek, so it is refused too.
  assert.equal(validateCustomCuePayload({ js: "setTimeout(function(){}, 10)" }).ok, false);
  assert.equal(validateCustomCuePayload({ js: "Math.random()" }).ok, false);

  // Size caps: html 32 KB, css and js 12 KB.
  assert.equal(validateCustomCuePayload({ html: "x".repeat(33 * 1024) }).ok, false);
  assert.equal(validateCustomCuePayload({ css: "a".repeat(13 * 1024) }).ok, false);
  assert.equal(validateCustomCuePayload({ js: "a".repeat(13 * 1024) }).ok, false);
  assert.equal(validateCustomCuePayload({ html: "x".repeat(32 * 1024) }).ok, true);
  assert.equal(validateCustomCuePayload({ css: "a".repeat(12 * 1024) }).ok, true);
  assert.equal(validateCustomCuePayload({ js: "a".repeat(12 * 1024) }).ok, true);

  assert.equal(validateCustomCuePayload(null).ok, false);
  assert.equal(validateCustomCuePayload({ html: 42 }).ok, false);
});

test("custom cues only render while the feature flag is on", () => {
  const previous = process.env.ALLOW_CUSTOM_MOTION_HTML;
  try {
    delete process.env.ALLOW_CUSTOM_MOTION_HTML;
    assert.equal(sanitizeMotionCues([customCue({ html: "<div>hi</div>" })]).length, 0);

    process.env.ALLOW_CUSTOM_MOTION_HTML = "1";
    const sanitized = sanitizeMotionCues([customCue({ html: "<div>hi</div>" })]);
    assert.equal(sanitized.length, 1);
    assert.equal(sanitized[0].template, "custom_html");
    // The payload keeps its own budget instead of the 240 char text cap.
    assert.equal(sanitized[0].data?.html, "<div>hi</div>");
  } finally {
    if (previous === undefined) delete process.env.ALLOW_CUSTOM_MOTION_HTML;
    else process.env.ALLOW_CUSTOM_MOTION_HTML = previous;
  }
});

test("the custom shell keeps the seek contract and the rig", () => {
  const html = buildCustomMotionHtml(
    customCue({
      html: "<div class='x'>custom</div>",
      css: ".x{color:red}",
      js: "tl.from('.x', {opacity:0, duration:0.5});",
    }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(html.includes("<div class=\"custom\">"));
  assert.ok(html.includes("<div class='x'>custom</div>"));
  assert.ok(html.includes(".x{color:red}"));
  assert.ok(html.includes("tl.from('.x'"));
  assert.ok(html.includes("var tl = gsap.timeline({paused:true});"));
  assert.ok(html.includes("window.OPENER"));
  assert.ok(html.includes("seek: function (t)"));
  assert.ok(html.includes('<div class="rig">'));
  assert.ok(!html.includes("http://"));
});

test("the custom shell ships illustration helpers above the subtitle band", () => {
  const html = buildCustomMotionHtml(
    customCue({
      html: '<div class="illus-stage"><div class="illus-world"><div class="illus-cam"><svg viewBox="0 0 1080 1300"><path d="M10 10 C 40 80, 90 120, 140 200"/></svg></div></div></div>',
      css: ".illus-stage{background:var(--surface)}",
      js: "tl.to('.illus-cam', {scale:1.15, duration:1});",
    }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(html.includes(".illus-stage{position:absolute;left:0;right:0;top:0;height:84%;overflow:hidden}"));
  assert.ok(html.includes(".illus-world{position:absolute;inset:0;transform-origin:50% 50%}"));
  assert.ok(html.includes(".illus-cam{position:absolute;inset:0;transform-origin:50% 50%}"));
  assert.ok(html.includes("<svg viewBox="));
  assert.ok(html.includes("<path d="));
  assert.ok(html.includes("--surface"));
  assert.ok(html.includes("window.OPENER"));
  assert.ok(html.includes("seek: function (t)"));
});

test("an illustration payload larger than 12 KB but within 32 KB passes validation", () => {
  const paths = Array.from(
    { length: 320 },
    (_, i) => `<path d="M ${i} 0 C ${i + 20} 40, ${i + 60} 80, ${i + 100} 120"/>`
  ).join("");
  const html = `<div class="illus-stage"><svg viewBox="0 0 1080 1300">${paths}</svg></div>`;
  assert.ok(html.length > 12 * 1024);
  assert.ok(html.length <= 32 * 1024);
  assert.equal(validateCustomCuePayload({ html }).ok, true);
  assert.equal(validateCustomCuePayload({ html: html + "x".repeat(21 * 1024) }).ok, false);
});

test("sanitizeMotionCues follows the timing guardrails for the cue count", () => {
  const sanitized = sanitizeMotionCues(
    [
      cue({ id: "a", start_offset: 8, duration: 4 }),
      cue({ id: "b", start_offset: 20, duration: 4 }),
      cue({ id: "c", start_offset: 32, duration: 4 }),
      cue({ id: "d", start_offset: 44, duration: 4 }),
    ],
    65
  );

  assert.equal(sanitized.length, 4);
  assert.deepEqual(
    sanitized.map((item) => item.id),
    ["a", "b", "c", "d"]
  );
});

test("sanitizeMotionCues clamps duration and start", () => {
  const sanitized = sanitizeMotionCues([cue({ start_offset: 1, duration: 99 })]);
  assert.equal(sanitized[0].duration, 5.5);
  assert.equal(sanitized[0].start_offset, 3.5);
});

test("overlay cards may sit closer together than cutaways", () => {
  const loose = sanitizeMotionCues([
    cue({ id: "a", start_offset: 8, duration: 4, mode: "overlay_card" }),
    cue({ id: "b", start_offset: 13.5, duration: 4, mode: "overlay_card" }),
  ]);
  assert.equal(loose.length, 2);

  const mixed = sanitizeMotionCues([
    cue({ id: "a", start_offset: 8, duration: 4, mode: "cutaway" }),
    cue({ id: "b", start_offset: 13.5, duration: 4, mode: "overlay_card" }),
  ]);
  assert.equal(mixed.length, 1);
});

test("sanitizeMotionCues sorts cues by start offset", () => {
  const sanitized = sanitizeMotionCues([
    cue({ id: "late", start_offset: 40, duration: 4 }),
    cue({ id: "early", start_offset: 8, duration: 4 }),
  ]);
  assert.deepEqual(
    sanitized.map((item) => item.id),
    ["early", "late"]
  );
});

test("sanitizeMotionCues rejects unknown templates and overlapping cues", () => {
  const unknown = sanitizeMotionCues([cue({ template: "hologram" as never })]);
  assert.equal(unknown.length, 0);

  const overlapping = sanitizeMotionCues([
    cue({ id: "a", start_offset: 8, duration: 4 }),
    cue({ id: "b", start_offset: 12, duration: 4 }),
  ]);
  assert.equal(overlapping.length, 1);
});

test("sanitizeMotionCues keeps the cue inside the clip tail guard", () => {
  const sanitized = sanitizeMotionCues([cue({ start_offset: 500, duration: 4 })], 20);
  assert.equal(sanitized.length, 1);
  assert.ok(sanitized[0].start_offset + sanitized[0].duration <= 20 - 1.5);
});

test("sanitizeMotionCues tolerates a missing or broken cue list", () => {
  assert.deepEqual(sanitizeMotionCues(undefined), []);
  assert.deepEqual(sanitizeMotionCues("nope"), []);
  assert.deepEqual(sanitizeMotionCues([null, 5]), []);
});

test("filtergraph stacks cues below the subtitle layer", () => {
  const graph = buildOverlayFiltergraph([
    { framesPattern: "/tmp/a/f%05d.png", startNumber: 0, fps: 30, startOffset: 8.4, duration: 4 },
    { framesPattern: "/tmp/b/f%05d.png", startNumber: 0, fps: 30, startOffset: 38, duration: 4.2 },
  ]);

  assert.ok(graph.includes("[0:v][2:v]overlay=0:0:enable='between(t,8.400,12.400)':eof_action=pass[v1]"));
  assert.ok(graph.includes("[v1][3:v]overlay=0:0:enable='between(t,38.000,42.200)':eof_action=pass[v2]"));
  assert.ok(graph.endsWith("[v2][1:v]overlay=0:0:shortest=1:format=auto[v]"));
});

test("filtergraph without cues keeps the original single overlay", () => {
  assert.equal(
    buildOverlayFiltergraph([]),
    "[0:v][1:v]overlay=0:0:shortest=1:format=auto[v]"
  );
});

test("cue input shifts the sequence onto the cue start time", () => {
  const args = buildCueInputArgs({
    framesPattern: "/tmp/a/f%05d.png",
    startNumber: 0,
    fps: 30,
    startOffset: 8.4,
    duration: 4,
  });
  assert.deepEqual(args, [
    "-itsoffset",
    "8.400",
    "-framerate",
    "30",
    "-start_number",
    "0",
    "-i",
    "/tmp/a/f%05d.png",
  ]);
});

test("browser fallback points at the Remotion headless shell cache", () => {
  const candidates = localRemotionBrowserCandidates();
  assert.ok(candidates.length > 0);
  for (const candidate of candidates) {
    assert.ok(candidate.includes("chrome-headless-shell"));
    assert.ok(candidate.includes(".remotion"));
  }
});

test("render concurrency follows the env value and the cue count", () => {
  assert.equal(resolveMotionConcurrency(5, ""), 3);
  assert.equal(resolveMotionConcurrency(2, ""), 2);
  assert.equal(resolveMotionConcurrency(5, "4"), 4);
  assert.equal(resolveMotionConcurrency(5, "0"), 3);
  assert.equal(resolveMotionConcurrency(5, "9"), 5);
  assert.equal(resolveMotionConcurrency(5, "-2"), 3);
  assert.equal(resolveMotionConcurrency(0, "4"), 1);
});

test("the encoder config skips nvenc when hardware acceleration is off", () => {
  assert.equal(resolveFfmpegEncoderConfig({ FFMPEG_HWACCEL: "none" }).tryNvenc, false);
  assert.equal(resolveFfmpegEncoderConfig({ FFMPEG_HWACCEL: "NONE" }).tryNvenc, false);
  assert.equal(resolveFfmpegEncoderConfig({ FFMPEG_HWACCEL: "cuda" }).tryNvenc, true);
  assert.equal(resolveFfmpegEncoderConfig({}).tryNvenc, true);
});

test("the encoder config reads the nvenc and x264 presets", () => {
  const tuned = resolveFfmpegEncoderConfig({ FFMPEG_NVENC_PRESET: "p5", X264_PRESET: "veryfast" });
  assert.equal(tuned.nvencPreset, "p5");
  assert.equal(tuned.x264Preset, "veryfast");

  const fallback = resolveFfmpegEncoderConfig({ FFMPEG_NVENC_PRESET: "turbo", X264_PRESET: "nope" });
  assert.equal(fallback.nvencPreset, "p3");
  assert.equal(fallback.x264Preset, "superfast");

  assert.equal(resolveFfmpegEncoderConfig({}).x264Preset, "superfast");
});

test("a failed nvenc attempt is not repeated on the next clip", () => {
  resetNvencAvailability();
  try {
    assert.equal(shouldTryNvenc({}), true);
    noteNvencFailure();
    assert.equal(shouldTryNvenc({}), false);
    assert.equal(shouldTryNvenc({ FFMPEG_HWACCEL: "cuda" }), false);
    resetNvencAvailability();
    assert.equal(shouldTryNvenc({}), true);
  } finally {
    resetNvencAvailability();
  }
});

test("the punch headline becomes one masked word per token", () => {
  const html = buildMotionCueHtml(
    cue({ template: "kinetic_punch", data: { headline: "Harga diskon naik" } }),
    { gsapSource: GSAP_STUB }
  );

  assert.equal((html.match(/class="word"/g) ?? []).length, 3);
  assert.ok(html.includes('<span class="word"><span class="word-in">Harga</span></span>'));
  // The reveal is a mask reveal, not a fade.
  assert.ok(html.includes("yPercent:110"));
  assert.ok(html.includes("stagger:"));
});

test("the word stagger lands before the camera pulls back", () => {
  const html = buildMotionCueHtml(
    cue({
      template: "kinetic_punch",
      duration: 4,
      data: { headline: "satu dua tiga empat lima" },
    }),
    { gsapSource: GSAP_STUB }
  );

  const match = html.match(/stagger:([0-9.]+)/);
  assert.ok(match);
  const stagger = Number(match![1]);
  assert.ok(stagger > 0 && stagger <= 0.11, String(stagger));
});

test("punch words are escaped before they reach the page", () => {
  const html = buildMotionCueHtml(
    cue({
      template: "kinetic_punch",
      data: { headline: "<script>alert(1)</script> harga" },
    }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(!html.includes("<script>alert(1)"));
  assert.ok(html.includes("&lt;script&gt;"));
});

test("the accent word only lands on a word the headline carries", () => {
  const matched = sanitizeMotionCues([
    cue({
      template: "kinetic_punch",
      data: { headline: "Harga diskon naik", accent_word: "diskon" },
    }),
  ])[0];
  assert.equal(matched.data?.accent_word, "diskon");

  const invented = sanitizeMotionCues([
    cue({
      template: "kinetic_punch",
      data: { headline: "Harga diskon naik", accent_word: "tidak ada" },
    }),
  ])[0];
  assert.equal(invented.data?.accent_word, undefined);

  const html = buildMotionCueHtml(
    cue({
      template: "kinetic_punch",
      data: { headline: "Harga diskon naik", accent_word: "diskon" },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(html.includes("is-accent"));
  assert.ok(html.includes(">diskon</span>"));
});

test("the punch words come from an explicit list or the headline", () => {
  assert.deepEqual(punchWords({ headline: "a b" }), ["a", "b"]);
  assert.deepEqual(punchWords({ headline: "a b", punch_words: ["x", "y"] }), ["x", "y"]);
  assert.deepEqual(punchWords({}), []);
});

test("a name strap always renders over the speaker", () => {
  const sanitized = sanitizeMotionCues([cue({ template: "speaker_strap", mode: "cutaway" })]);
  assert.equal(sanitized[0].mode, "overlay_card");

  const html = buildMotionCueHtml(
    cue({
      template: "speaker_strap",
      mode: "overlay_card",
      data: { title: "Rani", subtitle: "Product", tag: "HOST" },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(html.includes("strap-title"));
  assert.ok(html.includes("strap-sub"));
  assert.ok(html.includes("strap-tag"));
  assert.ok(html.includes("Rani"));
});

test("the punch headline shrinks as the sentence grows", () => {
  assert.equal(punchFontSizePx(["FOKUS"]), 164);
  assert.equal(punchFontSizePx(["Harga", "diskon"]), 164);
  assert.equal(punchFontSizePx(["Harga", "diskon", "naik"]), 136);
  assert.equal(punchFontSizePx(["Harga", "diskon", "naik", "jadi"]), 112);
  assert.equal(punchFontSizePx(["TANPA", "JAKETMU", "KAMU", "SIAPA?"]), 112);
  assert.equal(punchFontSizePx(["x".repeat(40)]), 92);
});

test("a long sentence of many short words still drops to the small face", () => {
  const sentence = ["TANPA", "JAKETMU", "KAMU", "BISA", "APAKAH", "INI", "GILA?"];
  assert.ok(sentence.join(" ").length > 32);
  assert.equal(punchFontSizePx(sentence), 92);
  // The same sentence with the words cut down lands one step higher.
  assert.equal(punchFontSizePx(sentence.slice(0, 4)), 112);
});

test("the punch headline uses the balanced display face", () => {
  const html = buildMotionCueHtml(
    cue({ template: "kinetic_punch", data: { headline: "TANPA JAKETMU KAMU SIAPA?" } }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(/\.punch\{[^}]*font-family:'Space Grotesk'/.test(html));
  assert.ok(!/\.punch\{[^}]*Syne/.test(html));
  assert.ok(html.includes("--punch-size:112px"));
});

test("the key word carries the accent colour, not an underline", () => {
  const html = buildMotionCueHtml(
    cue({
      template: "kinetic_punch",
      data: { headline: "Harga diskon naik", accent_word: "diskon" },
    }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(html.includes(".punch .word-in.is-accent{color:var(--accent)}"));
  assert.ok(!html.includes("text-decoration:underline"));
});

test("the context line also accepts a kicker", () => {
  const kicker = buildMotionCueHtml(
    cue({ template: "kinetic_punch", data: { headline: "FOKUS", kicker: "KONTAK EKONOMI" } }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(kicker.includes('<div class="punch-context">KONTAK EKONOMI</div>'));

  // A subline wins over a kicker, so the cue never shows two context lines.
  const both = buildMotionCueHtml(
    cue({
      template: "kinetic_punch",
      data: { headline: "FOKUS", subline: "Satu hal", kicker: "diabaikan" },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(both.includes('<div class="punch-context">Satu hal</div>'));
  assert.ok(!both.includes("diabaikan"));
});

test("the comparison value shrinks with its length", () => {
  assert.equal(statValueFontSizePx("-8%"), 124);
  assert.equal(statValueFontSizePx("+42%"), 124);
  assert.equal(statValueFontSizePx("MANUAL"), 92);
  assert.equal(statValueFontSizePx("$120K"), 92);
  assert.equal(statValueFontSizePx("AI AGENT"), 72);
  assert.equal(statValueFontSizePx("1234567890123"), 58);
});

test("the comparison values use the balanced face and a fitted size", () => {
  const html = buildMotionCueHtml(
    cue({
      template: "stat_compare",
      data: { left_value: "MANUAL", right_value: "AI AGENT" },
    }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(/\.display\{[^}]*font-family:'Space Grotesk'/.test(html));
  assert.ok(!/\.display\{[^}]*Syne/.test(html));
  assert.ok(html.includes("--val-size:92px"));
  assert.ok(html.includes("--val-size:72px"));
});

test("two labels keep readable bars instead of a sliver", () => {
  const labels = buildMotionCueHtml(
    cue({
      template: "stat_compare",
      data: { left_value: "MANUAL", right_value: "AI AGENT" },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(labels.includes("--h:42%"));
  assert.ok(labels.includes("--h:78%"));
  assert.ok(labels.includes("--tone:var(--accent)"));

  const numbers = buildMotionCueHtml(
    cue({
      template: "stat_compare",
      data: { left_value: "-8%", right_value: "-40%" },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(numbers.includes("--h:20%"));
  assert.ok(numbers.includes("--h:100%"));
});

test("a cutaway panel sits clear of the subtitle band", () => {
  const html = buildMotionCueHtml(
    cue({
      template: "checklist_steps",
      data: { heading: "3 SYARAT", items: ["satu", "dua", "tiga"] },
    }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(
    html.includes(".mode-cutaway .safe{position:absolute;inset:0;padding:120px 84px 260px")
  );
  assert.ok(html.includes(".mode-cutaway .safe .panel{width:100%}"));
  // The quote card keeps its own width, so the shared rule cannot widen it.
  assert.ok(html.includes(".mode-cutaway .safe .quote-card{width:auto}"));
});

test("the six variety templates render their own structure", () => {
  const big = buildMotionCueHtml(
    cue({ template: "big_number", data: { value: "1.2M", label: "Views", icon: "chart_up" } }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(big.includes("bignum-value"));
  assert.ok(big.includes("bignum-label"));
  assert.ok(big.includes("<svg"));

  const donut = buildMotionCueHtml(
    cue({ template: "donut_progress", data: { percent: "72", label: "Retensi", sub: "7 hari" } }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(donut.includes("donut-fill"));
  assert.ok(donut.includes("stroke-dashoffset="));

  const bars = buildMotionCueHtml(
    cue({
      template: "bar_compare",
      data: { title: "Peringkat", items: [{ label: "Manual", value: 42 }, { label: "AI", value: 90 }] },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(bars.includes("bar-row-label"));
  assert.ok(bars.includes("Manual"));

  const grid = buildMotionCueHtml(
    cue({
      template: "icon_grid",
      data: {
        items: [
          { icon: "money", label: "Uang" },
          { icon: "clock", label: "Waktu" },
        ],
      },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(grid.includes("icon-cell"));
  assert.ok(grid.includes("<svg"));

  const burst = buildMotionCueHtml(
    cue({ template: "reaction_burst", data: { text: "NAIK 3X", icon: "rocket" } }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(burst.includes("burst-text"));

  const lower = buildMotionCueHtml(
    cue({
      template: "lower_third",
      data: { title: "RINA", subtitle: "Product Lead", tag: "Guest" },
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(lower.includes("lower-third"));
  assert.ok(lower.includes("lt-title"));
});

test("an icon is drawn as inline svg, never as an emoji character", () => {
  const html = buildMotionCueHtml(
    cue({ template: "big_number", data: { value: "10", label: "Tip", emoji: "💰" } }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(html.includes("<svg"));
  assert.ok(!html.includes("💰"));
  assert.equal(resolveMotionIcon("💰"), "money");
  assert.equal(resolveMotionIcon("chart_up"), "chart_up");
  assert.equal(resolveMotionIcon("not-an-icon"), null);
  assert.equal(MOTION_ICON_IDS.length, 24);
});

test("every icon carries a stroke path and stays offline", () => {
  for (const id of MOTION_ICON_IDS) {
    const svg = motionIconSvg(id, 48);
    assert.ok(svg.includes("<svg"), id);
    assert.ok(svg.includes("</svg>"), id);
    assert.ok(!svg.includes("http"), id);
  }
});

test("a name strap and a lower third always render over the speaker", () => {
  const cues = sanitizeMotionCues([
    { id: "a", template: "lower_third", mode: "cutaway", start_offset: 8, duration: 3, data: {} },
    { id: "b", template: "speaker_strap", mode: "cutaway", start_offset: 20, duration: 3, data: {} },
  ]);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].mode, "overlay_card");
  assert.equal(cues[1].mode, "overlay_card");
});

test("the cue keeps a valid personality, entrance and exit", () => {
  const cues = sanitizeMotionCues([
    {
      id: "a",
      template: "big_number",
      mode: "cutaway",
      start_offset: 8,
      duration: 3,
      personality: "energetic",
      entrance: "slide_left",
      exit: "fade",
      data: {},
    },
    {
      id: "b",
      template: "big_number",
      mode: "cutaway",
      start_offset: 20,
      duration: 3,
      personality: "wild",
      entrance: "spin",
      exit: "explode",
      data: {},
    },
  ]);

  assert.equal(cues[0].personality, "energetic");
  assert.equal(cues[0].entrance, "slide_left");
  assert.equal(cues[0].exit, "fade");
  // An unknown value falls back to the default, never to a broken page.
  assert.equal(cues[1].personality, "firm");
  assert.equal(cues[1].exit, "pull_back");
  assert.ok(MOTION_ENTRANCES.includes(cues[1].entrance as never));
  assert.ok(MOTION_EXITS.includes(cues[1].exit as never));
});

test("the timing follows the personality of the clip", () => {
  const calm = resolveMotionTiming("calm");
  const firm = resolveMotionTiming("firm");
  const energetic = resolveMotionTiming("energetic");

  assert.equal(calm.in, 0.55);
  assert.equal(calm.stagger, 0.14);
  assert.equal(firm.in, 0.45);
  assert.equal(firm.ease, "power3.out");
  assert.equal(energetic.in, 0.3);
  assert.equal(energetic.stagger, 0.07);
  assert.ok(energetic.overshoot > 0);
  // An unknown personality falls back to the firm default.
  assert.equal(resolveMotionTiming(undefined).in, firm.in);
});

test("a repeated template gets a different entrance", () => {
  const base: MotionCue[] = [
    { id: "a", template: "big_number", mode: "cutaway", start_offset: 8, duration: 3 },
    { id: "b", template: "big_number", mode: "cutaway", start_offset: 20, duration: 3 },
  ];

  const first = diversifyMotionCues(base);
  assert.equal(first[0].entrance, "rise");
  assert.equal(first[1].entrance, "slide_left");

  // Running it again changes nothing.
  const second = diversifyMotionCues(first);
  assert.equal(second[0].entrance, first[0].entrance);
  assert.equal(second[1].entrance, first[1].entrance);

  // An explicit entrance is never overwritten, but a repeated one rotates.
  const explicit = diversifyMotionCues([
    { ...base[0], entrance: "rise" },
    { ...base[1], entrance: "rise" },
  ]);
  assert.equal(explicit[0].entrance, "rise");
  assert.equal(explicit[1].entrance, "slide_left");
});

test("three cues in a row with one mode only raise a warning", () => {
  const cues: MotionCue[] = [
    { id: "a", template: "big_number", mode: "cutaway", start_offset: 8, duration: 3 },
    { id: "b", template: "donut_progress", mode: "cutaway", start_offset: 20, duration: 3 },
    { id: "c", template: "icon_grid", mode: "cutaway", start_offset: 32, duration: 3 },
  ];
  const warnings = motionCueModeWarnings(cues);
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes("3 consecutive cues"));

  const mixed = motionCueModeWarnings([
    { ...cues[0], mode: "overlay_card" },
    cues[1],
    cues[2],
  ]);
  assert.equal(mixed.length, 0);
});

test("the entrance and the exit resolve to a concrete state", () => {
  assert.equal(entranceFromState("rise").y, 64);
  assert.equal(entranceFromState("slide_left").x, -80);
  assert.equal(entranceFromState("scale_pop").scale, 0.86);
  assert.equal(entranceFromState("mask_wipe").clipPath, "inset(0 100% 0 0)");
  assert.equal(entranceToState("mask_wipe").clipPath, "inset(0 0% 0 0)");
  assert.equal(entranceToState("rise").opacity, 1);

  assert.equal(exitToState("pull_back").scale, 0.98);
  assert.equal(exitToState("fade").opacity, 0);
  assert.equal(exitToState("slide_out").x, 90);
  assert.equal(exitToState(undefined).scale, 0.98);
});

test("the wire schema keeps the motion language of the cue", () => {
  const parsed = motionCueSchema.parse({
    id: "cue_1",
    template: "big_number",
    mode: "cutaway",
    start_offset: 8,
    duration: 3,
    personality: "energetic",
    entrance: "mask_wipe",
    exit: "slide_out",
    data: { value: "10", label: "Views" },
  });

  // Zod strips unknown keys, so a field missing here never reaches the page.
  assert.equal(parsed.personality, "energetic");
  assert.equal(parsed.entrance, "mask_wipe");
  assert.equal(parsed.exit, "slide_out");
});

test("the style field survives the sanitizer and the wire schema", () => {
  for (const style of ["ink_motion", "clay_motion", "origami"] as const) {
    const cues = sanitizeMotionCues([
      { id: "a", template: "big_number", mode: "cutaway", start_offset: 8, duration: 3, style, data: {} },
    ]);
    assert.equal(cues[0].style, style);
  }

  const invalid = sanitizeMotionCues([
    { id: "a", template: "big_number", mode: "cutaway", start_offset: 8, duration: 3, style: "neon", data: {} },
  ]);
  assert.equal(invalid[0].style, undefined);

  const parsed = motionCueSchema.parse({
    id: "cue_1",
    template: "custom_html",
    start_offset: 8,
    duration: 4,
    style: "origami",
    data: {},
  });
  assert.equal(parsed.style, "origami");
});

test("Syne font references in custom html and css become Space Grotesk 700", () => {
  const css = normalizeCustomMotionCss(
    ".sc-title{font-family:'Syne',sans-serif;font-weight:800;letter-spacing:-.02em}" +
    '.sc-alt{font-family:"Syne",serif;font-weight:800}' +
    ".mono{font-family:'JetBrains Mono',monospace;font-weight:500}" +
    ".serif{font-family:'Instrument Serif',serif;font-weight:400}"
  );
  assert.ok(!/\bSyne\b/i.test(css));
  assert.ok(css.includes(".sc-title{font-family:'Space Grotesk',sans-serif;font-weight:700;"));
  assert.ok(css.includes(".sc-alt{font-family:'Space Grotesk',serif;font-weight:700}"));
  assert.ok(css.includes(".mono{font-family:'JetBrains Mono',monospace;font-weight:500}"));
  assert.ok(css.includes(".serif{font-family:'Instrument Serif',serif;font-weight:400}"));

  const html = normalizeCustomMotionHtml(
    '<svg><text font-family="Syne" font-weight="800">IHSG TURUN 11% SENDIRIAN</text>' +
    '<p style="font-family:\'Syne\';font-weight:800">Title</p>' +
    '<span style="font-family:\'JetBrains Mono\'">11%</span></svg>'
  );
  assert.ok(!/\bSyne\b/i.test(html));
  assert.ok(html.includes('font-family="Space Grotesk"'));
  assert.ok(html.includes('font-family="Space Grotesk" font-weight="700"'));
  assert.ok(!html.includes('font-weight="800"'));
  assert.ok(html.includes("font-family:'Space Grotesk';font-weight:700"));
  assert.ok(html.includes("font-family:'JetBrains Mono'"));

  const built = buildCustomMotionHtml(
    customCue({
      html: '<div class="sc-title" font-family="Syne">IHSG TURUN 11% SENDIRIAN</div>',
      css: ".sc-title{font-family:'Syne',sans-serif;font-weight:800}",
    }),
    { gsapSource: GSAP_STUB }
  );
  assert.ok(!/\bSyne\b/i.test(built));
  assert.ok(built.includes("font-family:'Space Grotesk'"));
});

test("a redeclared tl in custom js is folded into the host timeline", () => {
  assert.equal(
    normalizeCustomMotionJs("const tl = gsap.timeline({paused:false});\ntl.to('.x', {x:10});"),
    "/* reused host tl */\ntl.to('.x', {x:10});"
  );
  assert.equal(
    normalizeCustomMotionJs("var a = 1;\nlet tl = gsap.timeline(); a++;"),
    "var a = 1;\n/* reused host tl */ a++;"
  );
  // Ordinary tweens on the host tl are left alone.
  const plain = "tl.to('.x', {x:10});";
  assert.equal(normalizeCustomMotionJs(plain), plain);

  const html = buildCustomMotionHtml(
    customCue({
      html: '<div class="illus-stage"><svg><path d="M0 0"/></svg></div>',
      js: "const tl = gsap.timeline({paused:false});\ntl.to('.illus-cam', {scale:1.1, duration:1});",
    }),
    { gsapSource: GSAP_STUB }
  );
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 3);
  for (const source of scripts) {
    assert.doesNotThrow(() => new Function(source));
  }
  assert.ok(!html.includes("const tl = gsap.timeline"));
  assert.ok(html.includes("/* reused host tl */"));
  assert.ok(html.includes("window.OPENER.ready = true"));
});

test("custom js runs in an isolated guarded block before OPENER.ready", () => {
  const html = buildCustomMotionHtml(
    customCue({
      html: '<div class="illus-stage"><svg><path d="M0 0"/></svg></div>',
      js: "throw new Error('boom');",
    }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(html.indexOf("window.OPENER = {") > 0);
  const readyFlag = html.indexOf("window.OPENER.ready = true;");
  const script = html.slice(html.indexOf("(function (tl, gsap, DURATION)"));
  assert.ok(script.includes("try {"));
  assert.ok(script.includes("throw new Error('boom');"));
  assert.ok(script.includes("} catch (err) {"));
  assert.ok(script.includes("console.error('[custom-motion-js]'"));
  assert.ok(readyFlag > html.indexOf("throw new Error('boom');"));
});

test("three_3d is opt-in and ABI-injects the offline Three.js bundle only for 3D cues", () => {
  const prevCustom = process.env.ALLOW_CUSTOM_MOTION_HTML;
  const prevThree = process.env.MOTION_ENABLE_THREEJS;
  try {
    process.env.ALLOW_CUSTOM_MOTION_HTML = "1";
    delete process.env.MOTION_ENABLE_THREEJS;
    const baseCue = {
      id: "cube_1",
      template: "custom_html",
      mode: "cutaway",
      start_offset: 8,
      duration: 4,
      style: "three_3d",
      data: { html: '<div class="illus-stage"><canvas id="sc-3d"></canvas></div>' },
    };
    assert.equal(sanitizeMotionCues([baseCue], 60).length, 0);

    process.env.MOTION_ENABLE_THREEJS = "1";
    const cues = sanitizeMotionCues([baseCue], 60);
    assert.equal(cues.length, 1);
    assert.equal(cues[0].style, "three_3d");

    const html = buildCustomMotionHtml(cues[0], {
      gsapSource: GSAP_STUB,
      threeSource: "/* THREE_BUNDLE_STUB */",
    });
    assert.ok(html.includes("/* THREE_BUNDLE_STUB */"));
    assert.ok(html.includes("window.SC_THREE"));
    assert.ok(html.includes("preserveDrawingBuffer: true"));
    assert.ok(html.includes("setSize(1080, 1920, false)"));
    assert.ok(html.includes("onSeek: function (fn)"));
    assert.ok(html.indexOf("window.OPENER.seek(0);") > html.indexOf("window.SC_THREE"));
    assert.ok(html.indexOf("window.OPENER.ready = true;") > html.indexOf("window.OPENER.seek(0);"));

    const html2d = buildCustomMotionHtml(
      customCue({
        html: '<div class="illus-stage"><svg><path d="M0 0"/></svg></div>',
      }),
      { gsapSource: GSAP_STUB, threeSource: "/* THREE_BUNDLE_STUB */" }
    );
    assert.ok(!html2d.includes("/* THREE_BUNDLE_STUB */"));
    assert.ok(!html2d.includes("window.SC_THREE"));
    assert.equal(html2d.includes("onSeek: function (fn)"), true);
  } finally {
    if (prevCustom === undefined) delete process.env.ALLOW_CUSTOM_MOTION_HTML;
    else process.env.ALLOW_CUSTOM_MOTION_HTML = prevCustom;
    if (prevThree === undefined) delete process.env.MOTION_ENABLE_THREEJS;
    else process.env.MOTION_ENABLE_THREEJS = prevThree;
  }
});

test("one clip preserves multiple illustration styles across its custom_html cues", () => {
  const prevCustom = process.env.ALLOW_CUSTOM_MOTION_HTML;
  try {
    process.env.ALLOW_CUSTOM_MOTION_HTML = "1";
    const cues = sanitizeMotionCues(
      [
        { id: "a", template: "custom_html", mode: "cutaway", start_offset: 4, duration: 4, style: "clay_motion", data: { html: "<svg><path d='M0 0'/></svg>" } },
        { id: "b", template: "custom_html", mode: "cutaway", start_offset: 15, duration: 4, style: "ink_motion", data: { html: "<svg><path d='M1 1'/></svg>" } },
        { id: "c", template: "custom_html", mode: "cutaway", start_offset: 26, duration: 4, style: "origami", data: { html: "<svg><path d='M2 2'/></svg>" } },
      ],
      60
    );
    assert.deepEqual(cues.map((item) => item.style), ["clay_motion", "ink_motion", "origami"]);
  } finally {
    if (prevCustom === undefined) delete process.env.ALLOW_CUSTOM_MOTION_HTML;
    else process.env.ALLOW_CUSTOM_MOTION_HTML = prevCustom;
  }
});

test("MOTION_ILLUSTRATION_ONLY drops card templates and keeps custom_html", () => {
  const custom: MotionCue = {
    id: "illus",
    template: "custom_html",
    mode: "cutaway",
    start_offset: 44,
    duration: 4,
    style: "clay_motion",
    data: { html: '<div class="illus-stage"><svg><path d="M0 0"/></svg></div>' },
  };
  const cards: MotionCue[] = [
    { id: "a", template: "stat_compare", mode: "cutaway", start_offset: 8, duration: 4 },
    { id: "b", template: "checklist_steps", mode: "cutaway", start_offset: 20, duration: 4 },
    { id: "c", template: "quote_callout", mode: "cutaway", start_offset: 32, duration: 4 },
  ];
  const prevIllustration = process.env.MOTION_ILLUSTRATION_ONLY;
  const prevCustom = process.env.ALLOW_CUSTOM_MOTION_HTML;
  try {
    process.env.MOTION_ILLUSTRATION_ONLY = "1";
    process.env.ALLOW_CUSTOM_MOTION_HTML = "1";
    const sanitized = sanitizeMotionCues([...cards, custom], 60);
    assert.deepEqual(sanitized.map((item) => item.id), ["illus"]);
    assert.equal(sanitized[0].style, "clay_motion");

    process.env.MOTION_ILLUSTRATION_ONLY = "0";
    assert.equal(sanitizeMotionCues([...cards, custom], 60).length, 4);
  } finally {
    if (prevIllustration === undefined) delete process.env.MOTION_ILLUSTRATION_ONLY;
    else process.env.MOTION_ILLUSTRATION_ONLY = prevIllustration;
    if (prevCustom === undefined) delete process.env.ALLOW_CUSTOM_MOTION_HTML;
    else process.env.ALLOW_CUSTOM_MOTION_HTML = prevCustom;
  }
});

test("buildCustomMotionHtml installs the automatic rig enter and exit", () => {
  const html = buildCustomMotionHtml(
    customCue({
      html: '<div class="illus-stage"><svg><path d="M0 0"/></svg></div>',
      js: "tl.to('.illus-cam', {scale:1.1, duration:1});",
    }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(html.includes("tl.fromTo('.rig', {opacity:0, scale:1.05, filter:'blur(5px)'}"));
  assert.ok(html.includes("duration:0.38, ease:'power3.out'}, 0)"));
  assert.ok(html.includes("tl.to('.rig', {opacity:0, scale:0.96, duration:0.35, ease:'power2.in'}, 3.65)"));
  // The rig handover runs before the cue's own timeline snippet.
  assert.ok(html.indexOf("tl.fromTo('.rig'") < html.indexOf("tl.to('.illus-cam'"));
});

test("the page carries the motion language of the cue", () => {
  const html = buildMotionCueHtml(
    cue({
      template: "big_number",
      personality: "energetic",
      entrance: "scale_pop",
      exit: "slide_out",
      data: { value: "10", label: "x" },
    }),
    { gsapSource: GSAP_STUB }
  );

  assert.ok(html.includes("var MOTION ="));
  assert.ok(html.includes("var ENTRANCE ="));
  assert.ok(html.includes("var EXIT ="));
  assert.ok(html.includes("back.out(1.2)"));
  assert.ok(html.includes("tl.fromTo('.bignum'"));
  assert.ok(html.includes("tl.to('.rig', {...EXIT"));
  assert.ok(MOTION_PERSONALITIES.includes("calm"));
});

test("OPT18: behind_head schema, mode-aware start guard and builder", () => {
  const prevBehind = process.env.MOTION_ENABLE_BEHIND_HEAD;
  const prevCustomAllow = process.env.ALLOW_CUSTOM_MOTION_HTML;
  try {
    process.env.ALLOW_CUSTOM_MOTION_HTML = "1";
    delete process.env.MOTION_ENABLE_BEHIND_HEAD;
    const downgraded = sanitizeMotionCues([
      { id: "bh", template: "custom_html", mode: "behind_head", start_offset: 0.8, duration: 2, style: "ink_motion", data: { html: "<div>ok</div>" } },
    ], 30);
    assert.equal(downgraded.length, 1);
    assert.equal(downgraded[0].mode, "overlay_card");

    process.env.MOTION_ENABLE_BEHIND_HEAD = "1";
    const cues = sanitizeMotionCues([
      { id: "bh", template: "custom_html", mode: "behind_head", start_offset: 0.8, duration: 2, style: "ink_motion", data: { html: "<div>ok</div>" } },
      { id: "sp", template: "custom_html", mode: "overlay_card", start_offset: 12, duration: 2, style: "origami", data: { html: "<div>ok</div>" }, resolved_anchor: { x: 40, y: 500, width: 300, height: 300 } },
    ], 30);
    assert.equal(cues[0].mode, "behind_head");
    assert.equal(cues[0].start_offset, 0.8);
    assert.equal(cues[1].resolved_anchor?.x, 40);
    // cutaway is clamped to >= 3.5s
    const cutCues = sanitizeMotionCues([
      { id: "ct", template: "custom_html", mode: "cutaway", start_offset: 1.0, duration: 3, style: "clay_motion", data: { html: "<div>ok</div>" } },
    ], 30);
    assert.ok(cutCues.length === 1 && cutCues[0].start_offset >= 3.5);

    const parsed = motionCueSchema.parse({
      id: "bh",
      template: "custom_html",
      mode: "behind_head",
      start_offset: 0.8,
      duration: 2,
      resolved_anchor: { x: 1, y: 2, width: 3, height: 4 },
      matte_path: "/tmp/matte/f%05d.png",
      hide_bottom_caption: true,
      data: {},
    });
    assert.equal(parsed.mode, "behind_head");
    assert.equal(parsed.matte_path, "/tmp/matte/f%05d.png");
    assert.equal(parsed.hide_bottom_caption, true);

    const html = buildBehindHeadHtml({
      id: "bh",
      template: "kinetic_punch",
      mode: "behind_head",
      start_offset: 0.8,
      duration: 2,
      resolved_anchor: { x: 100, y: 420, width: 880, height: 420 },
      data: { headline: "IHSG TURUN 11%" },
    }, { gsapSource: GSAP_STUB });
    assert.ok(html.includes("bh-title"));
    assert.ok(html.includes("IHSG TURUN 11%"));
    assert.ok(html.includes("left:100px"));
    assert.ok(html.includes("Space Grotesk"));
    assert.ok(html.includes("onSeek: function (fn)"));
  } finally {
    if (prevBehind === undefined) delete process.env.MOTION_ENABLE_BEHIND_HEAD;
    else process.env.MOTION_ENABLE_BEHIND_HEAD = prevBehind;
    if (prevCustomAllow === undefined) delete process.env.ALLOW_CUSTOM_MOTION_HTML;
    else process.env.ALLOW_CUSTOM_MOTION_HTML = prevCustomAllow;
  }
});

test("OPT18: DOM QC shrink helper and blank-frame guard", () => {
  assert.equal(computeDomShrinkScale(1080, 1920, 1080, 1920), 1);
  assert.equal(computeDomShrinkScale(1080, 1920, 2160, 1920), 0.5);
  assert.equal(computeDomShrinkScale(1080, 1920, 1080, 3840), 0.5);
  assert.equal(domQcShouldSkip({ visible: false }), true);
  assert.equal(domQcShouldSkip({ visible: true }), false);
});

test("OPT18: behind_head filtergraph uses alphamerge and keeps Z ordering", () => {
  const behindCue = {
    framesPattern: "/tmp/a/f%05d.png",
    startNumber: 0,
    fps: 30,
    startOffset: 0.8,
    duration: 2,
    mode: "behind_head",
    mattePattern: "/tmp/m/f%05d.png",
    matteStartNumber: 0,
  };
  const matteArgs = buildMatteInputArgs(behindCue);
  assert.deepEqual(matteArgs, [
    "-itsoffset",
    "0.800",
    "-framerate",
    "30",
    "-start_number",
    "0",
    "-i",
    "/tmp/m/f%05d.png",
  ]);

  const graph = buildOverlayFiltergraph([
    behindCue,
    { framesPattern: "/tmp/b/f%05d.png", startNumber: 0, fps: 30, startOffset: 4.5, duration: 2, mode: "overlay_card" },
  ]);
  assert.ok(graph.includes("split="));
  assert.ok(graph.includes("format=rgba"));
  assert.ok(graph.includes("format=gray"));
  assert.ok(graph.includes("alphamerge"));
  assert.ok(graph.indexOf("alphamerge") > graph.indexOf("overlay"));
  assert.ok(graph.endsWith("[v2][1:v]overlay=0:0:shortest=1:format=auto[v]"));
});

test("a lower third is an overlay card on both sides of the gate", () => {
  const cues = sanitizeMotionCues([
    { id: "a", template: "lower_third", mode: "cutaway", start_offset: 8, duration: 4, data: {} },
  ]);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].mode, "overlay_card");

  // Two overlays only need the short gap, so both cues survive.
  const pair = sanitizeMotionCues([
    { id: "a", template: "lower_third", mode: "cutaway", start_offset: 3.5, duration: 2.5, data: {} },
    { id: "b", template: "stat_compare", mode: "overlay_card", start_offset: 8, duration: 2.5, data: {} },
  ]);
  assert.equal(pair.length, 2);
  assert.equal(pair[0].mode, "overlay_card");
  assert.equal(pair[1].mode, "overlay_card");
});

test("sanitizeCssColor blocks CSS/HTML injection payloads and allows valid colors", () => {
  const payload = "red}</style><script>alert(1)</script>";
  assert.equal(sanitizeCssColor(payload), "#F4BC52");
  assert.equal(sanitizeCssColor("url(https://evil.com/x)"), "#F4BC52");
  assert.equal(sanitizeCssColor(undefined), "#F4BC52");
  assert.equal(sanitizeCssColor("#abc"), "#abc");
  assert.equal(sanitizeCssColor("#F4BC52"), "#F4BC52");
  assert.equal(sanitizeCssColor("rgb(255, 128, 0)"), "rgb(255, 128, 0)");
  assert.equal(sanitizeCssColor("rgba(10, 20, 30, 0.5)"), "rgba(10, 20, 30, 0.5)");

  const html = buildBehindHeadHtml(
    {
      id: "bh_sec",
      template: "kinetic_punch",
      mode: "behind_head",
      start_offset: 0.8,
      duration: 3,
      data: { headline: "SAFE", kicker: "SEC", accent: payload },
    },
    { gsapSource: GSAP_STUB }
  );
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("color:#F4BC52"));
});

test("behind_head custom_html omits world div and kinetic_punch behind_head passes MOTION_ILLUSTRATION_ONLY", () => {
  const customBehindHtml = buildCustomMotionHtml(
    {
      id: "bh_custom",
      template: "custom_html",
      mode: "behind_head",
      start_offset: 0.8,
      duration: 3,
      data: { html: '<div class="bh-badge">OK</div>' },
    },
    { gsapSource: GSAP_STUB }
  );
  assert.ok(!customBehindHtml.includes('<div class="world"></div>'));
  assert.ok(customBehindHtml.includes("mode-behind_head"));

  const prevIllus = process.env.MOTION_ILLUSTRATION_ONLY;
  const prevBehind = process.env.MOTION_ENABLE_BEHIND_HEAD;
  try {
    process.env.MOTION_ILLUSTRATION_ONLY = "1";
    process.env.MOTION_ENABLE_BEHIND_HEAD = "1";
    const cues = sanitizeMotionCues(
      [
        {
          id: "bh_kp",
          template: "kinetic_punch",
          mode: "behind_head",
          start_offset: 0.8,
          duration: 3,
          data: { headline: "BEHIND HEAD" },
        },
        {
          id: "cut_kp",
          template: "kinetic_punch",
          mode: "cutaway",
          start_offset: 8,
          duration: 3,
          data: { headline: "DROPPED" },
        },
      ],
      30
    );
    assert.equal(cues.length, 1);
    assert.equal(cues[0].id, "bh_kp");
    assert.equal(cues[0].mode, "behind_head");
    assert.equal(cues[0].template, "kinetic_punch");
  } finally {
    if (prevIllus === undefined) delete process.env.MOTION_ILLUSTRATION_ONLY;
    else process.env.MOTION_ILLUSTRATION_ONLY = prevIllus;
    if (prevBehind === undefined) delete process.env.MOTION_ENABLE_BEHIND_HEAD;
    else process.env.MOTION_ENABLE_BEHIND_HEAD = prevBehind;
  }
});

test("combo mode allows behind_head and overlay_card cues to overlap", () => {
  assert.equal(cuesCanOverlap("behind_head", "overlay_card"), true);
  assert.equal(cuesCanOverlap("overlay_card", "behind_head"), true);
  assert.equal(cuesCanOverlap("behind_head", "cutaway"), false);
  assert.equal(cuesCanOverlap("overlay_card", "overlay_card"), false);

  const prevBehind = process.env.MOTION_ENABLE_BEHIND_HEAD;
  try {
    process.env.MOTION_ENABLE_BEHIND_HEAD = "1";
    const cues = sanitizeMotionCues(
      [
        {
          id: "bh_1",
          template: "kinetic_punch",
          mode: "behind_head",
          start_offset: 0.8,
          duration: 3.0,
          data: { headline: "HEADLINE" },
        },
        {
          id: "ov_1",
          template: "stat_compare",
          mode: "overlay_card",
          start_offset: 1.8,
          duration: 3.0,
          data: { left_value: "10", right_value: "20" },
        },
      ],
      30
    );
    assert.equal(cues.length, 2);
    assert.deepEqual(
      cues.map((c) => [c.id, c.mode]),
      [
        ["bh_1", "behind_head"],
        ["ov_1", "overlay_card"],
      ]
    );
  } finally {
    if (prevBehind === undefined) delete process.env.MOTION_ENABLE_BEHIND_HEAD;
    else process.env.MOTION_ENABLE_BEHIND_HEAD = prevBehind;
  }
});

test("OPT19: story cues with beats/end_anchor_phrase exceed 5.5s cap and inject window.SC_BEATS + beatAt", () => {
  const prevCustom = process.env.ALLOW_CUSTOM_MOTION_HTML;
  try {
    process.env.ALLOW_CUSTOM_MOTION_HTML = "1";
    const storyCue = {
      id: "story_1",
      template: "custom_html" as const,
      mode: "cutaway" as const,
      start_offset: 13.2,
      duration: 11.0,
      style: "ink_motion" as const,
      end_anchor_phrase: "punya sport car",
      beats: [
        { id: "b1_hook", offset_sec: 0.2, sfx: "ink_scratch", kind: "beat" as const },
        { id: "b2_year", offset_sec: 5.54, sfx: "paper_fold", kind: "beat" as const },
        { id: "b3_car", offset_sec: 9.08, sfx: "whoosh", kind: "beat" as const },
      ],
      data: {
        html: '<div class="sc"><svg><g id="car"></g></svg></div>',
        js: "tl.to('#car', {opacity:1, duration:0.6}, beatAt('b3_car', 8.0));",
      },
    };

    const parsed = motionCueSchema.parse(storyCue);
    assert.equal(parsed.end_anchor_phrase, "punya sport car");
    assert.equal(parsed.beats?.length, 3);

    const sanitized = sanitizeMotionCues([storyCue], 60);
    assert.equal(sanitized.length, 1);
    assert.equal(sanitized[0].duration, 11.0);
    assert.equal(sanitized[0].beats?.length, 3);

    const html = buildCustomMotionHtml(sanitized[0], { gsapSource: GSAP_STUB });
    assert.ok(html.includes("window.SC_BEATS"));
    assert.ok(html.includes('"b3_car":9.08'));
    assert.ok(html.includes("function beatAt(id, fallback)"));
    assert.ok(html.includes("window.beatAt = beatAt;"));
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    for (const source of scripts) {
      assert.doesNotThrow(() => new Function(source));
    }
  } finally {
    if (prevCustom === undefined) delete process.env.ALLOW_CUSTOM_MOTION_HTML;
    else process.env.ALLOW_CUSTOM_MOTION_HTML = prevCustom;
  }
});
