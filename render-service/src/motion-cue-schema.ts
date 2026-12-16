import { z } from "zod";

/**
 * The shape of one motion cue on the wire. Zod strips unknown keys, so every
 * field the renderer needs has to be listed here.
 */
export const motionCueSchema = z.object({
  id: z.string().optional(),
  template: z.string(),
  mode: z.string().optional(),
  start_offset: z.number(),
  duration: z.number(),
  anchor_phrase: z.string().optional(),
  theme: z.string().optional(),
  // The motion language of the cue: one pacing, one way in, one way out.
  personality: z.string().optional(),
  entrance: z.string().optional(),
  exit: z.string().optional(),
  style: z.string().optional(),
  data: z.record(z.string(), z.any()).optional(),
});
