import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCustomMotionHtml,
  buildMotionCueHtml,
  escapeHtml,
  MOTION_TEMPLATE_IDS,
  MOTION_THEMES,
  punchFontSizePx,
  punchWords,
  resolveMotionTheme,
  sanitizeMotionCues,
  splitHighlight,
  validateCustomCuePayload,
  type MotionCue,
} from "./motion-templates.js";
import { buildCueInputArgs, buildOverlayFiltergraph } from "./motion-ffmpeg.js";
import { localRemotionBrowserCandidates, resolveMotionConcurrency } from "./motion-renderer.js";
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
  assert.ok(html.includes("ready: true"));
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
  // A timer would break the deterministic seek, so it is refused too.
  assert.equal(validateCustomCuePayload({ js: "setTimeout(function(){}, 10)" }).ok, false);
  assert.equal(validateCustomCuePayload({ js: "Math.random()" }).ok, false);

  // Size caps: html 12 KB, css and js 8 KB.
  assert.equal(validateCustomCuePayload({ html: "x".repeat(13 * 1024) }).ok, false);
  assert.equal(validateCustomCuePayload({ css: "a".repeat(9 * 1024) }).ok, false);
  assert.equal(validateCustomCuePayload({ js: "a".repeat(9 * 1024) }).ok, false);
  assert.equal(validateCustomCuePayload({ html: "x".repeat(12 * 1024) }).ok, true);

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
