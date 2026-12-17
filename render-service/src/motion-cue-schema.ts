import { z } from "zod";

/**
 * The shape of one motion cue on the wire. Zod strips unknown keys, so every
 * field the renderer needs has to be listed here.
 */
export const motionCueSchema = z.object({
  id: z.string().optional(),
  template: z.string(),
  mode: z.enum(["cutaway", "overlay_card", "behind_head"]).optional(),
  resolved_anchor: z
    .object({
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().optional(),
      height: z.number().optional(),
      top: z.number().optional(),
      bottom: z.number().optional(),
      side: z.string().optional(),
      zone: z.string().optional(),
    })
    .optional(),
  spatial_anchor: z.any().optional(),
  matte_path: z.string().optional(),
  hide_bottom_caption: z.boolean().optional(),
  start_offset: z.number(),
  duration: z.number(),
  anchor_phrase: z.string().optional(),
  end_anchor_phrase: z.string().optional(),
  beats: z
    .array(
      z.object({
        id: z.string(),
        anchor_phrase: z.string().optional(),
        offset_sec: z.number().optional(),
        sfx: z.string().optional(),
        kind: z.enum(["beat", "micro"]).optional(),
      })
    )
    .optional(),
  theme: z.string().optional(),
  // The motion language of the cue: one pacing, one way in, one way out.
  personality: z.string().optional(),
  entrance: z.string().optional(),
  exit: z.string().optional(),
  style: z.string().optional(),
  data: z.record(z.string(), z.any()).optional(),
});
