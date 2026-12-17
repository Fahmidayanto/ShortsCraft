import { z } from "zod";

// --- Word-level caption ---
export interface CaptionWord {
  text: string;
  startMs: number;
  endMs: number;
}

// --- Subtitle config ---
export type SubtitleAnimation = "none" | "word-highlight" | "pop" | "karaoke";
export type SubtitlePosition = "top" | "middle" | "bottom";

export interface SubtitleStyle {
  fontFamily: string;
  fontSize: number;
  fontColor: string;
  highlightColor: string;
  borderColor: string;
  borderWidth: number;
  bgColor: string;
  bgOpacity: number;
  animation: SubtitleAnimation;
}

export interface DynamicCaptionWord {
  text: string;
  startMs: number;
  endMs: number;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  color: string;
  rotation: number;
  decoration: "none" | "badge" | "underline" | "scribble";
  emphasis: boolean;
  borderColor?: string;
  borderWidth?: number;
  shadow?: number;
  shadowColor?: string;
  font?: string;
  styleVariant?: string;
  scriptStyle?: "regular" | "script" | "spaced";
  squiggleColor?: string;
  squiggleType?: "dashed" | "solid" | "zigzag";
  floatingEmoji?: string;
  variant?: string;
  scribbleType?: string;
  scribbleColor?: string;
  hasBadge?: boolean;
  isDashed?: boolean;
  lineIndex?: number;
}

export interface DynamicCaptionPhrase {
  startMs: number;
  endMs: number;
  variant: string;
  captionSide?: string | null;
  words: DynamicCaptionWord[];
  scribbleType?: string;
  scribbleColor?: string;
  hasBadge?: boolean;
  isDashed?: boolean;
  lineIndex?: number;
  verticalSlot?: "head" | "shoulder" | "bottom" | string;
}

export interface DynamicCaptionPlan {
  width: number;
  height: number;
  fontFamily: string;
  borderColor: string;
  borderWidth: number;
  background: string;
  backgroundOpacity: number;
  styleMode?: string;
  highlightColor?: string;
  fontColor?: string;
  phrases: DynamicCaptionPhrase[];
}

export interface SubtitleConfig {
  dynamicPlan?: DynamicCaptionPlan;
  captions: CaptionWord[];
  position: SubtitlePosition;
  style: SubtitleStyle;
}

// --- Hook config ---
export type HookPosition = "top" | "center" | "bottom";
export type HookSize = "S" | "M" | "L";
export type HookEntrance = "spring" | "fade" | "slide-up" | "none";

export type HookStyle =
  | "classic"
  | "dark"
  | "yellow"
  | "red"
  | "outline"
  | "outline_yellow";

export interface HookConfig {
  text: string;
  position: HookPosition;
  size: HookSize;
  entranceAnimation: HookEntrance;
  displayDurationSec: number;
  style?: HookStyle;
  topPercent?: number;
}

// --- Effects config ---
export interface EffectSegment {
  startSec: number;
  endSec: number;
  zoom: number;
  zoomCenterX: number;
  zoomCenterY: number;
  brightness: number;
  contrast: number;
  saturate: number;
}

export interface EffectsConfig {
  segments: EffectSegment[];
}

// --- Main composition props ---
export interface ShortVideoProps {
  videoUrl: string;
  durationInFrames: number;
  fps: number;
  width: number;
  height: number;
  subtitles: SubtitleConfig | null;
  hook: HookConfig | null;
  effects: EffectsConfig | null;
  overlayOnly?: boolean;
}

// --- Zod schemas for validation (used by render service) ---
export const captionWordSchema = z.object({
  text: z.string(),
  startMs: z.number(),
  endMs: z.number(),
});

export const subtitleStyleSchema = z.object({
  fontFamily: z.string(),
  fontSize: z.number(),
  fontColor: z.string(),
  highlightColor: z.string(),
  borderColor: z.string(),
  borderWidth: z.number(),
  bgColor: z.string(),
  bgOpacity: z.number().min(0).max(1),
  animation: z.enum(["none", "word-highlight", "pop", "karaoke"]),
});

export const dynamicCaptionWordSchema = z.object({
  text: z.string(),
  startMs: z.number().min(0),
  endMs: z.number().positive(),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  fontSize: z.number().positive(),
  color: z.string(),
  rotation: z.number(),
  decoration: z.enum(["none", "badge", "underline", "scribble"]),
  emphasis: z.boolean(),
  borderColor: z.string().optional(),
  borderWidth: z.number().min(0).optional(),
  shadow: z.number().min(0).optional(),
  shadowColor: z.string().optional(),
  font: z.string().optional(),
  styleVariant: z.string().optional(),
  // Cinematic fields (ignored by DynamicSubtitles, used by CinematicSubtitles)
  scriptStyle: z.enum(['regular', 'script', 'spaced']).optional(),
  squiggleColor: z.string().optional(),
  squiggleType: z.enum(['dashed', 'solid', 'zigzag']).optional(),
  floatingEmoji: z.string().optional(),
  // Neon Scribble fields
  variant: z.string().optional(),
  scribbleType: z.string().optional(),
  scribbleColor: z.string().optional(),
  hasBadge: z.boolean().optional(),
  isDashed: z.boolean().optional(),
  lineIndex: z.number().optional(),
});

export const dynamicCaptionPhraseSchema = z.object({
  startMs: z.number().min(0),
  endMs: z.number().positive(),
  variant: z.string(),
  captionSide: z.string().nullable().optional(),
  words: z.array(dynamicCaptionWordSchema),
  // Neon Scribble fields
  scribbleType: z.string().optional(),
  scribbleColor: z.string().optional(),
  hasBadge: z.boolean().optional(),
  isDashed: z.boolean().optional(),
  lineIndex: z.number().optional(),
});

export const dynamicCaptionPlanSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
  fontFamily: z.string(),
  borderColor: z.string(),
  borderWidth: z.number().min(0),
  background: z.string(),
  backgroundOpacity: z.number().min(0).max(1),
  styleMode: z.string().optional(),
  highlightColor: z.string().optional(),
  fontColor: z.string().optional(),
  phrases: z.array(dynamicCaptionPhraseSchema),
});

export const subtitleConfigSchema = z.object({
  dynamicPlan: dynamicCaptionPlanSchema.optional(),
  captions: z.array(captionWordSchema),
  position: z.enum(["top", "middle", "bottom"]),
  style: subtitleStyleSchema,
});

export const hookConfigSchema = z.object({
  text: z.string(),
  position: z.enum(["top", "center", "bottom"]),
  size: z.enum(["S", "M", "L"]),
  entranceAnimation: z.enum(["spring", "fade", "slide-up", "none"]),
  displayDurationSec: z.number().positive(),
  style: z
    .enum(["classic", "dark", "yellow", "red", "outline", "outline_yellow"])
    .default("classic"),
  topPercent: z.number().optional(),
});

export const effectSegmentSchema = z.object({
  startSec: z.number().min(0),
  endSec: z.number().positive(),
  zoom: z.number().min(0.5).max(3),
  zoomCenterX: z.number().min(0).max(1),
  zoomCenterY: z.number().min(0).max(1),
  brightness: z.number().min(0).max(3),
  contrast: z.number().min(0).max(3),
  saturate: z.number().min(0).max(3),
});

export const effectsConfigSchema = z.object({
  segments: z.array(effectSegmentSchema),
});

export const shortVideoPropsSchema = z.object({
  videoUrl: z.string(),
  durationInFrames: z.number().int().positive(),
  fps: z.number().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  subtitles: subtitleConfigSchema.nullable(),
  hook: hookConfigSchema.nullable(),
  effects: effectsConfigSchema.nullable(),
  overlayOnly: z.boolean().optional(),
});

export const cinematicWordStyleSchema = z.enum(['regular', 'script', 'spaced']);
export const squiggleTypeSchema = z.enum(['dashed', 'solid', 'zigzag']);

// Cinematic split layout word style
export type CinematicWordStyle = 'regular' | 'script' | 'spaced';

export type SquiggleType = 'dashed' | 'solid' | 'zigzag';

// Extended word with cinematic fields — compatible with DynamicCaptionWord
export interface CinematicWord extends DynamicCaptionWord {
  scriptStyle?: CinematicWordStyle;
  squiggleColor?: string;
  squiggleType?: SquiggleType;
  floatingEmoji?: string;
}

// Cinematic phrase
export interface CinematicPhrase {
  startMs: number;
  endMs: number;
  variant: 'cinematic_split' | 'letter_space' | 'neon_script' | string;
  words: CinematicWord[];
  captionSide?: string | null;
}

// Plan specifically for cinematic style
export interface CinematicCaptionPlan extends Omit<DynamicCaptionPlan, 'phrases'> {
  phrases: CinematicPhrase[];
}
