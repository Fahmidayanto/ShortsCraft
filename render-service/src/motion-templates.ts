export type MotionTemplateId =
  | "stat_compare"
  | "checklist_steps"
  | "kinetic_punch"
  | "quote_callout";

export type MotionMode = "cutaway" | "overlay_card";

export interface MotionCue {
  id: string;
  template: MotionTemplateId;
  mode: MotionMode;
  start_offset: number;
  duration: number;
  theme?: string;
  data?: Record<string, unknown>;
}

export const MOTION_TEMPLATE_IDS: MotionTemplateId[] = [
  "stat_compare",
  "checklist_steps",
  "kinetic_punch",
  "quote_callout",
];

export const MOTION_MODES: MotionMode[] = ["cutaway", "overlay_card"];

export const MOTION_CUE_MAX = 2;
export const MOTION_CUE_MIN_DURATION = 2.5;
export const MOTION_CUE_MAX_DURATION = 5.5;
export const MOTION_CUE_MIN_START = 3.5;
export const MOTION_CUE_MIN_GAP = 3.0;
export const MOTION_CUE_TAIL_GUARD = 1.5;

/**
 * Validates and clamps the cue list that reaches the renderer.
 * Guardrails: at most two cues, safe durations, no collision with the auto-hook
 * at the head of the clip, and enough air between cues.
 */
export function sanitizeMotionCues(cues: unknown, clipDuration?: number): MotionCue[] {
  if (!Array.isArray(cues)) return [];

  const accepted: MotionCue[] = [];

  for (const raw of cues) {
    if (accepted.length >= MOTION_CUE_MAX) break;
    if (!raw || typeof raw !== "object") continue;

    const source = raw as Record<string, unknown>;
    const template = String(source.template ?? "");
    if (!MOTION_TEMPLATE_IDS.includes(template as MotionTemplateId)) continue;

    const durationRaw = Number(source.duration);
    if (!isFinite(durationRaw)) continue;
    const duration = Math.min(
      MOTION_CUE_MAX_DURATION,
      Math.max(MOTION_CUE_MIN_DURATION, durationRaw)
    );

    const startRaw = Number(source.start_offset);
    if (!isFinite(startRaw)) continue;
    let startOffset = Math.max(MOTION_CUE_MIN_START, startRaw);

    if (clipDuration && isFinite(clipDuration)) {
      const latest = clipDuration - MOTION_CUE_TAIL_GUARD - duration;
      if (latest < MOTION_CUE_MIN_START) continue;
      startOffset = Math.min(startOffset, latest);
    }

    const collides = accepted.some(
      (cue) =>
        startOffset < cue.start_offset + cue.duration + MOTION_CUE_MIN_GAP &&
        cue.start_offset < startOffset + duration + MOTION_CUE_MIN_GAP
    );
    if (collides) continue;

    accepted.push({
      id: String(source.id ?? `cue_${accepted.length + 1}`),
      template: template as MotionTemplateId,
      mode: source.mode === "overlay_card" ? "overlay_card" : "cutaway",
      start_offset: startOffset,
      duration,
      theme: typeof source.theme === "string" ? source.theme : "editorial_dark",
      data: sanitizeCueData(source.data),
    });
  }

  return accepted;
}

function sanitizeCueData(raw: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== "object") return out;

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string") {
      out[key] = value.slice(0, 240);
    } else if (typeof value === "number" && isFinite(value)) {
      out[key] = value;
    } else if (typeof value === "boolean") {
      out[key] = value;
    } else if (Array.isArray(value)) {
      out[key] = value
        .filter((item) => typeof item === "string")
        .map((item) => (item as string).slice(0, 140))
        .slice(0, 6);
    }
  }

  return out;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Transcript text lands inside a generated page, so every string is escaped. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

function text(data: Record<string, unknown>, key: string, fallback = ""): string {
  const value = data?.[key];
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return fallback;
}

function list(data: Record<string, unknown>, key: string): string[] {
  const value = data?.[key];
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item : typeof item === "number" ? String(item) : ""))
    .filter((item) => item.length > 0);
}

/** Splits "-8%" into parts so the counter can roll the number while the affixes stay still. */
function splitNumeric(raw: string): {
  prefix: string;
  num: number;
  suffix: string;
  plus: boolean;
  roll: boolean;
} {
  const match = raw.match(/^([^\d+-]*)([+-]?)(\d+(?:[.,]\d+)?)(.*)$/);
  if (!match) return { prefix: "", num: 0, suffix: raw, plus: false, roll: false };
  const num = parseFloat(match[3].replace(",", ".")) || 0;
  return {
    prefix: match[1],
    num: match[2] === "-" ? -num : num,
    suffix: match[4],
    plus: match[2] === "+",
    roll: Number.isInteger(num),
  };
}

/** Rolling a rounded number would lie (11,6 becomes 12), so decimals keep their raw text. */
function numericAttrs(raw: string): { attrs: string; display: string } {
  const parts = splitNumeric(raw);
  if (!parts.roll) return { attrs: "", display: raw };
  const attrs = `data-num="${parts.num}" data-prefix="${escapeHtml(parts.prefix)}" data-suffix="${escapeHtml(
    parts.suffix
  )}" data-plus="${parts.plus ? "1" : "0"}"`;
  return { attrs, display: raw };
}

const BASE_CSS = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1920px;overflow:hidden;background:transparent}
:root{
  --ink:#F4F1EA; --ink-dim:#8E8A83; --line:rgba(244,241,234,.16);
  --accent:#E4FF4F; --positive:#4FE08A; --danger:#FF5B45; --panel:#101013;
}
.stage{position:relative;width:1080px;height:1920px;overflow:hidden;
  font-family:'Space Grotesk',system-ui,sans-serif;color:var(--ink);
  background:#08080A;-webkit-font-smoothing:antialiased}
.mode-overlay_card .stage{background:transparent}
.world{position:absolute;inset:0;
  background:
    radial-gradient(120% 80% at 50% -10%, #23232B 0%, #0C0C10 55%, #07070A 100%),
    linear-gradient(160deg, rgba(228,255,79,.10), rgba(0,0,0,0) 42%)}
.world::after{content:"";position:absolute;inset:0;
  background:radial-gradient(70% 45% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,.65) 100%)}
.camera{position:absolute;inset:0;transform-origin:50% 45%}
.pad{position:absolute;inset:0;padding:132px 84px}
.kicker{font-family:'JetBrains Mono',monospace;font-size:30px;letter-spacing:.14em;
  text-transform:uppercase;color:var(--ink-dim)}
.display{font-family:'Syne',system-ui,sans-serif;font-weight:800;line-height:.92;
  letter-spacing:-.02em}
.mono{font-family:'JetBrains Mono',monospace;font-variant-numeric:tabular-nums}
.mode-overlay_card .safe{position:absolute;left:76px;right:76px;top:18%;bottom:38%}
.panel{background:linear-gradient(180deg, rgba(22,22,26,.96), rgba(12,12,15,.96));
  border:1px solid var(--line);border-radius:26px;padding:56px 52px;
  box-shadow:0 40px 90px rgba(0,0,0,.55)}
`;

const STAT_COMPARE_CSS = `
.compare{position:absolute;left:84px;right:84px;top:34%;display:flex;gap:56px;align-items:flex-end}
.col{flex:1;display:flex;flex-direction:column;gap:22px}
.bar{position:relative;height:520px;background:rgba(244,241,234,.07);
  border:1px solid var(--line);border-radius:18px;overflow:hidden}
.fill{position:absolute;left:0;right:0;bottom:0;height:var(--h,100%);transform-origin:50% 100%;
  background:linear-gradient(180deg, var(--tone), rgba(0,0,0,.25))}
.col-label{font-size:30px;letter-spacing:.10em;text-transform:uppercase;color:var(--ink-dim)}
.col-value{font-size:132px}
.stamp{position:absolute;right:88px;top:20%;padding:20px 34px;border:3px solid var(--accent);
  color:var(--accent);font-size:40px;letter-spacing:.08em;transform:rotate(-7deg);
  background:rgba(8,8,10,.72)}
.foot{position:absolute;left:84px;bottom:150px;font-family:'JetBrains Mono',monospace;
  font-size:26px;color:var(--ink-dim)}
`;

const CHECKLIST_CSS = `
.card-head{display:flex;flex-direction:column;gap:18px;margin-bottom:34px}
.rule{width:120px;height:8px;background:var(--accent)}
.heading{font-family:'Syne',system-ui,sans-serif;font-weight:800;font-size:76px;line-height:.98;
  letter-spacing:-.02em}
.rows{list-style:none;display:flex;flex-direction:column;gap:26px}
.row{display:flex;align-items:flex-start;gap:26px;padding:26px 24px;
  border-left:3px solid var(--line)}
.check{width:52px;height:52px;flex:none;overflow:visible}
.check path{fill:none;stroke:var(--accent);stroke-width:2.6;stroke-linecap:round;
  stroke-linejoin:round;stroke-dasharray:40;stroke-dashoffset:40}
.row-text{font-size:44px;line-height:1.16;font-weight:500}
`;

const PUNCH_CSS = `
.stage-wrap{position:absolute;inset:0;display:flex;flex-direction:column;
  align-items:center;justify-content:center;gap:44px;padding:0 90px;text-align:center}
.punch-wrap{position:relative}
.punch{position:relative;z-index:1;font-family:'Syne',system-ui,sans-serif;font-weight:800;font-size:168px;line-height:.9;
  letter-spacing:-.03em;transform-style:preserve-3d}
.marker{position:absolute;top:-18%;left:-45%;width:42%;height:136%;z-index:0;
  background:var(--accent);transform:skewX(-14deg) rotate(-2.5deg)}
.sub{font-size:38px;color:var(--ink-dim);max-width:820px;line-height:1.25}
.streak{position:absolute;left:-30%;width:160%;height:6px;background:var(--accent);opacity:.85}
`;

const QUOTE_CSS = `
.quote-card{position:absolute;left:76px;right:76px;top:20%}
.big{font-family:'Syne',system-ui,sans-serif;font-weight:800;font-size:200px;line-height:.9;
  letter-spacing:-.04em}
.quote-line{font-size:40px;color:var(--ink-dim);margin-top:22px}
.progress{position:absolute;left:0;right:0;bottom:56px;height:10px;background:rgba(244,241,234,.12)}
.progress span{display:block;height:100%;width:0;background:var(--accent)}
`;

const TEMPLATE_CSS: Record<MotionTemplateId, string> = {
  stat_compare: STAT_COMPARE_CSS,
  checklist_steps: CHECKLIST_CSS,
  kinetic_punch: PUNCH_CSS,
  quote_callout: QUOTE_CSS,
};

const ROLL_JS = `
function rollCount(el, tl, at){
  if (!el.getAttribute('data-num')) { return; }
  var target = parseFloat(el.getAttribute('data-num')) || 0;
  var pre = el.getAttribute('data-prefix') || '';
  var suf = el.getAttribute('data-suffix') || '';
  var plus = el.getAttribute('data-plus') === '1';
  var proxy = {v:0};
  el.textContent = pre + '0' + suf;
  tl.to(proxy, {v:target, duration:0.85, ease:'power2.out', onUpdate:function(){
    var rounded = Math.round(proxy.v);
    var sign = rounded < 0 ? '-' : (plus && rounded > 0 ? '+' : '');
    el.textContent = pre + sign + Math.abs(rounded) + suf;
  }}, at);
}
`;

function statCompareMarkup(data: Record<string, unknown>): string {
  const left = numericAttrs(text(data, "left_value", "0"));
  const right = numericAttrs(text(data, "right_value", "0"));
  const tone = (name: string, fallback: string) => {
    const value = text(data, name, fallback);
    return value === "positive" ? "var(--positive)" : value === "danger" ? "var(--danger)" : "var(--ink)";
  };
  // Bar height carries the comparison, so the two columns are read against each other.
  const magnitudes = [Math.abs(splitNumeric(text(data, "left_value", "0")).num), Math.abs(splitNumeric(text(data, "right_value", "0")).num)];
  const peak = Math.max(...magnitudes, 1);
  const heights = magnitudes.map((value) => `${Math.max(18, Math.round((value / peak) * 100))}%`);
  return `
    <div class="world"></div>
    <div class="camera">
      <div class="pad">
        <div class="kicker">${escapeHtml(text(data, "kicker", "DATA POINT"))}</div>
        <div class="compare">
          <div class="col">
            <div class="bar"><span class="fill" style="--h:${heights[0]};--tone:${tone("left_tone", "neutral")}"></span></div>
            <div class="col-label">${escapeHtml(text(data, "left_label", "LEFT"))}</div>
            <div class="col-value display" ${left.attrs}>${escapeHtml(left.display)}</div>
          </div>
          <div class="col">
            <div class="bar"><span class="fill" style="--h:${heights[1]};--tone:${tone("right_tone", "neutral")}"></span></div>
            <div class="col-label">${escapeHtml(text(data, "right_label", "RIGHT"))}</div>
            <div class="col-value display" ${right.attrs}>${escapeHtml(right.display)}</div>
          </div>
        </div>
        <div class="stamp mono">${escapeHtml(text(data, "stamp", "DELTA"))}</div>
        <div class="foot">${escapeHtml(text(data, "footnote", ""))}</div>
      </div>
    </div>`;
}

function checklistMarkup(data: Record<string, unknown>): string {
  const items = list(data, "items");
  const rows = items
    .map(
      (item) => `
      <li class="row">
        <svg class="check" viewBox="0 0 24 24"><path d="M4 12.6 L9.4 18 L20 6.2"/></svg>
        <span class="row-text">${escapeHtml(item)}</span>
      </li>`
    )
    .join("");
  return `
    <div class="camera">
      <div class="safe">
        <div class="panel">
          <div class="card-head">
            <span class="rule"></span>
            <h2 class="heading">${escapeHtml(text(data, "heading", "POINTS"))}</h2>
          </div>
          <ul class="rows">${rows}</ul>
        </div>
      </div>
    </div>`;
}

function punchMarkup(data: Record<string, unknown>): string {
  return `
    <div class="world"></div>
    <div class="camera">
      <div class="stage-wrap">
        <div class="punch-wrap">
          <span class="marker"></span>
          <h1 class="punch">${escapeHtml(text(data, "headline", "HEADLINE"))}</h1>
        </div>
        <div class="sub">${escapeHtml(text(data, "subline", ""))}</div>
      </div>
      <span class="streak" style="top:34%"></span>
    </div>`;
}

function quoteMarkup(data: Record<string, unknown>): string {
  const raw = text(data, "value", "0");
  const parts = numericAttrs(raw);
  return `
    <div class="camera">
      <div class="safe">
        <div class="panel quote-card">
          <div class="big" ${parts.attrs}>${escapeHtml(parts.display)}</div>
          <div class="quote-line">${escapeHtml(text(data, "context", ""))}</div>
          <div class="progress"><span></span></div>
        </div>
      </div>
    </div>`;
}

const TEMPLATE_MARKUP: Record<MotionTemplateId, (data: Record<string, unknown>) => string> = {
  stat_compare: statCompareMarkup,
  checklist_steps: checklistMarkup,
  kinetic_punch: punchMarkup,
  quote_callout: quoteMarkup,
};

/** Timeline per template. Every value is a function of timeline time, so a seek is reproducible. */
function buildTimelineJs(cue: MotionCue): string {
  const duration = Math.max(0.5, Number(cue.duration) || 4);
  const template = cue.template;

  if (template === "stat_compare") {
    return `
      var tl = gsap.timeline({paused:true});
      tl.fromTo('.camera', {scale:1.07, y:46}, {scale:1, y:0, duration:${duration}, ease:'power2.out'}, 0);
      tl.from('.kicker', {xPercent:-14, opacity:0, duration:0.4, ease:'power3.out'}, 0.1);
      var bars = document.querySelectorAll('.bar .fill');
      for (var i = 0; i < bars.length; i++) {
        tl.from(bars[i], {scaleY:0, duration:0.85, ease:'back.out(1.7)'}, 0.2 + i * 0.12);
      }
      var values = document.querySelectorAll('.col-value');
      for (var v = 0; v < values.length; v++) { rollCount(values[v], tl, 0.42 + v * 0.1); }
      tl.from('.col-label', {y:26, opacity:0, duration:0.45, ease:'power2.out'}, 0.5);
      tl.from('.stamp', {scale:2.1, rotate:-16, opacity:0, duration:0.5, ease:'back.out(2.1)'}, 1.15);
      tl.from('.foot', {y:20, opacity:0, duration:0.4}, 1.5);
      tl.to('.camera', {x:-16, duration:${duration}, ease:'none'}, 0);`;
  }

  if (template === "checklist_steps") {
    return `
      var tl = gsap.timeline({paused:true});
      tl.from('.panel', {y:70, opacity:0, duration:0.6, ease:'power3.out'}, 0);
      tl.from('.rule', {scaleX:0, transformOrigin:'0% 50%', duration:0.45, ease:'power3.out'}, 0.12);
      tl.from('.heading', {y:34, opacity:0, duration:0.5, ease:'power3.out'}, 0.2);
      var rows = document.querySelectorAll('.row');
      for (var i = 0; i < rows.length; i++) {
        tl.from(rows[i], {x:-54, opacity:0, duration:0.5, ease:'back.out(1.3)'}, 0.42 + i * 0.16);
        var check = rows[i].querySelector('.check path');
        if (check) { tl.to(check, {strokeDashoffset:0, duration:0.4, ease:'power2.inOut'}, 0.62 + i * 0.16); }
      }
      tl.to('.camera', {y:-14, duration:${duration}, ease:'none'}, 0);`;
  }

  if (template === "kinetic_punch") {
    return `
      var tl = gsap.timeline({paused:true});
      tl.fromTo('.camera', {scale:1.1, rotateY:-9, rotateX:5}, {scale:1, rotateY:0, rotateX:0, duration:0.85, ease:'power3.out'}, 0);
      tl.from('.punch', {y:70, opacity:0, duration:0.55, ease:'power3.out'}, 0.08);
      tl.fromTo('.marker', {left:'-45%'}, {left:'112%', duration:0.7, ease:'power2.inOut'}, 0.3);
      tl.from('.sub', {y:28, opacity:0, duration:0.45, ease:'power2.out'}, 0.55);
      tl.fromTo('.streak', {scaleX:0, transformOrigin:'0% 50%'}, {scaleX:1, duration:0.5, ease:'power3.out'}, 0.2);
      tl.to('.camera', {x:5, duration:0.07, repeat:${Math.max(4, Math.round(duration * 9))}, yoyo:true, ease:'sine.inOut'}, 0.7);
      tl.to('.marker', {rotate:-5, duration:0.5, yoyo:true, repeat:1, ease:'sine.inOut'}, 1);`;
  }

  return `
      var tl = gsap.timeline({paused:true});
      tl.from('.panel', {y:64, opacity:0, duration:0.55, ease:'power3.out'}, 0);
      var big = document.querySelector('.big');
      if (big) { rollCount(big, tl, 0.25); }
      tl.from('.quote-line', {y:24, opacity:0, duration:0.45, ease:'power2.out'}, 0.75);
      tl.fromTo('.progress span', {width:'0%'}, {width:'100%', duration:${duration - 0.4}, ease:'none'}, 0.2);
      tl.to('.camera', {y:-12, duration:${duration}, ease:'none'}, 0);`;
}

/**
 * Builds the self-contained page for one cue.
 * `gsapSource` is the local GSAP bundle (never a CDN) so renders work offline.
 */
export function buildMotionCueHtml(
  cue: MotionCue,
  opts: { gsapSource: string; fontCss?: string }
): string {
  const template = TEMPLATE_MARKUP[cue.template] ? cue.template : "kinetic_punch";
  const data = cue.data && typeof cue.data === "object" ? cue.data : {};
  const duration = Math.max(0.5, Number(cue.duration) || 4);
  const mode = cue.mode === "overlay_card" ? "overlay_card" : "cutaway";
  const markup = TEMPLATE_MARKUP[template](data);
  const body = mode === "cutaway" && !markup.includes('class="world"')
    ? '<div class="world"></div>' + markup
    : markup;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
${opts.fontCss ?? ""}
${BASE_CSS}
${TEMPLATE_CSS[template]}
</style>
</head>
<body class="mode-${mode}">
<div class="stage mode-${mode}">
${body}
</div>
<script>${opts.gsapSource}</script>
<script>
${ROLL_JS}
var DURATION = ${duration};
${buildTimelineJs({ ...cue, template, duration })}
tl.pause(0);
window.OPENER = {
  ready: true,
  DURATION: DURATION,
  tl: tl,
  seek: function (t) {
    tl.pause();
    tl.time(Math.max(0, Math.min(Number(t) || 0, DURATION)));
  }
};
(function () {
  if (location.search.indexOf('debug') < 0) { return; }
  var wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;left:0;right:0;bottom:0;padding:18px 24px;background:rgba(0,0,0,.85);font:20px monospace;color:#fff;display:flex;gap:18px;align-items:center;z-index:99';
  var input = document.createElement('input');
  input.type = 'range'; input.min = '0'; input.max = String(DURATION); input.step = '0.033';
  input.value = '0'; input.style.flex = '1';
  var label = document.createElement('span');
  label.textContent = '0.00s';
  input.addEventListener('input', function () {
    var t = parseFloat(input.value) || 0;
    window.OPENER.seek(t);
    label.textContent = t.toFixed(2) + 's';
  });
  wrap.appendChild(input); wrap.appendChild(label);
  document.body.appendChild(wrap);
})();
</script>
</body>
</html>`;
}
