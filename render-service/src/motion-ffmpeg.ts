export interface CueOverlay {
  /** PNG sequence pattern for the cue, e.g. /tmp/bm-cue-1/f%05d.png */
  framesPattern: string;
  startNumber: number;
  fps: number;
  startOffset: number;
  duration: number;
  mode?: string;
  mattePattern?: string;
  matteStartNumber?: number;
}

/**
 * FFmpeg input for one cue. The offset shifts the sequence timeline so frame 0
 * of the cue lands exactly on start_offset in the final clip.
 */
export function buildCueInputArgs(cue: CueOverlay): string[] {
  return [
    "-itsoffset",
    cue.startOffset.toFixed(3),
    "-framerate",
    String(cue.fps),
    "-start_number",
    String(cue.startNumber),
    "-i",
    cue.framesPattern,
  ];
}

/**
 * One-pass filtergraph: base video [0:v], subtitle sequence [1:v], cue
 * sequences [2:v]..[k:v]. Cues sit below the subtitle layer so captions stay
 * readable while an overlay card is on screen.
 */
export function buildMatteInputArgs(cue: CueOverlay): string[] {
  if (!cue.mattePattern) return [];
  return [
    "-itsoffset",
    cue.startOffset.toFixed(3),
    "-framerate",
    String(cue.fps),
    "-start_number",
    String(cue.matteStartNumber ?? 0),
    "-i",
    cue.mattePattern,
  ];
}

export function buildOverlayFiltergraph(cues: CueOverlay[]): string {
  const behind = cues.filter((cue) => cue.mode === "behind_head" && cue.mattePattern);
  if (behind.length === 0) {
    const parts: string[] = [];
    let previous = "0:v";
    cues.forEach((cue, index) => {
      const input = 2 + index;
      const output = `v${index + 1}`;
      const start = cue.startOffset.toFixed(3);
      const end = (cue.startOffset + cue.duration).toFixed(3);
      parts.push(
        `[${previous}][${input}:v]overlay=0:0:enable='between(t,${start},${end})':eof_action=pass[${output}]`
      );
      previous = output;
    });
    parts.push(`[${previous}][1:v]overlay=0:0:shortest=1:format=auto[v]`);
    return parts.join(";");
  }

  // Behind-head mode: Z1 base -> Z2 behind PNG -> Z3 foreground person matte
  // (alphamerge) -> Z4 other overlays -> Z5 subtitle.
  const parts: string[] = [];
  const splitLabels = Array.from({ length: behind.length + 1 }, (_, i) =>
    i === 0 ? "[base_main]" : `[base_mask_${i}]`
  );
  parts.push(`[0:v]split=${behind.length + 1}${splitLabels.join("")}`);
  let previous = "base_main";
  let nextInput = 2;
  let behindIndex = 0;
  cues.forEach((cue, index) => {
    const cueInput = nextInput++;
    const start = cue.startOffset.toFixed(3);
    const end = (cue.startOffset + cue.duration).toFixed(3);
    const output = `v${index + 1}`;
    if (cue.mode === "behind_head" && cue.mattePattern) {
      const matteInput = nextInput++;
      const maskBase = `base_mask_${behindIndex + 1}`;
      const tmp = `bh_tmp_${index}`;
      const fg = `bh_fg_${index}`;
      parts.push(
        `[${previous}][${cueInput}:v]overlay=0:0:enable='between(t,${start},${end})':eof_action=pass[${tmp}]`
      );
      parts.push(
        `[${maskBase}]format=rgba[${maskBase}_rgba];[${matteInput}:v]format=gray[${matteInput}_gray];[${maskBase}_rgba][${matteInput}_gray]alphamerge[${fg}]`
      );
      parts.push(
        `[${tmp}][${fg}]overlay=0:0:enable='between(t,${start},${end})':eof_action=pass[${output}]`
      );
      behindIndex++;
    } else {
      parts.push(
        `[${previous}][${cueInput}:v]overlay=0:0:enable='between(t,${start},${end})':eof_action=pass[${output}]`
      );
    }
    previous = output;
  });
  parts.push(`[${previous}][1:v]overlay=0:0:shortest=1:format=auto[v]`);
  return parts.join(";");
}
