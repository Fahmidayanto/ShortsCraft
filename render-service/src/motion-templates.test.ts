import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildMotionCueHtml,
  escapeHtml,
  sanitizeMotionCues,
  type MotionCue,
} from "./motion-templates.js";
import { buildCueInputArgs, buildOverlayFiltergraph } from "./motion-ffmpeg.js";
import { localRemotionBrowserCandidates } from "./motion-renderer.js";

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
  for (const template of ["stat_compare", "checklist_steps", "kinetic_punch", "quote_callout"] as const) {
    const html = buildMotionCueHtml(cue({ template }), { gsapSource: GSAP_STUB });
    assert.ok(html.includes("<!doctype html>"));
    assert.ok(html.includes("OPENER"));
  }
});

test("sanitizeMotionCues keeps at most two cues and clamps duration and start", () => {
  const sanitized = sanitizeMotionCues([
    cue({ id: "a", start_offset: 1, duration: 99 }),
    cue({ id: "b", start_offset: 30, duration: 3 }),
    cue({ id: "c", start_offset: 60, duration: 3 }),
  ]);

  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].duration, 5.5);
  assert.equal(sanitized[0].start_offset, 3.5);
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
