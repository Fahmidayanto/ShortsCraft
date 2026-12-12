export interface CueOverlay {
  /** PNG sequence pattern for the cue, e.g. /tmp/bm-cue-1/f%05d.png */
  framesPattern: string;
  startNumber: number;
  fps: number;
  startOffset: number;
  duration: number;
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
export function buildOverlayFiltergraph(cues: CueOverlay[]): string {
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
