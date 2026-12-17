import React from "react";
import { Composition } from "remotion";
import { ShortVideo } from "./compositions/ShortVideo";
import type { ShortVideoProps } from "./lib/types";
import { shortVideoPropsSchema } from "./lib/types";

const DEFAULT_PROPS: ShortVideoProps = {
  videoUrl: "",
  durationInFrames: 900, // 30s at 30fps
  fps: 30,
  width: 1080,
  height: 1920,
  subtitles: {
    captions: [
      { text: "This", startMs: 0, endMs: 400 },
      { text: "is", startMs: 400, endMs: 600 },
      { text: "a", startMs: 600, endMs: 750 },
      { text: "demo", startMs: 750, endMs: 1200 },
      { text: "of", startMs: 1200, endMs: 1400 },
      { text: "animated", startMs: 1400, endMs: 2000 },
      { text: "subtitles", startMs: 2000, endMs: 2800 },
      { text: "in", startMs: 2800, endMs: 3000 },
      { text: "Remotion", startMs: 3000, endMs: 3800 },
      { text: "with", startMs: 4000, endMs: 4300 },
      { text: "word", startMs: 4300, endMs: 4700 },
      { text: "level", startMs: 4700, endMs: 5100 },
      { text: "highlighting", startMs: 5100, endMs: 6000 },
    ],
    position: "bottom",
    style: {
      fontFamily: "Arial",
      fontSize: 52,
      fontColor: "#FFFFFF",
      highlightColor: "#FFDD00",
      borderColor: "#000000",
      borderWidth: 3,
      bgColor: "#000000",
      bgOpacity: 0,
      animation: "pop",
    },
  },
  hook: {
    text: "POV: You just discovered ShortsCraft",
    position: "top",
    size: "M",
    entranceAnimation: "spring",
    displayDurationSec: 5,
  },
  effects: {
    segments: [
      {
        startSec: 2,
        endSec: 5,
        zoom: 1.2,
        zoomCenterX: 0.5,
        zoomCenterY: 0.35,
        brightness: 1.05,
        contrast: 1.1,
        saturate: 1.15,
      },
      {
        startSec: 8,
        endSec: 12,
        zoom: 1.15,
        zoomCenterX: 0.5,
        zoomCenterY: 0.4,
        brightness: 1,
        contrast: 1,
        saturate: 1,
      },
    ],
  },
};

import { DynamicSubtitles } from "./compositions/DynamicSubtitles";
import { CinematicSubtitles } from "./compositions/CinematicSubtitles";
import { BeveledCutoutSubtitles } from "./compositions/BeveledCutoutSubtitles";
import { SlimeDripSubtitles } from "./compositions/SlimeDripSubtitles";
import { NeonScribbleSubtitles } from "./compositions/NeonScribbleSubtitles";
import { SplitContrastSubtitles } from "./compositions/SplitContrastSubtitles";
import { KineticPopSubtitles } from "./compositions/KineticPopSubtitles";
import type { DynamicCaptionPlan, CinematicCaptionPlan } from "./lib/types";

const DEMO_DYNAMIC_PLAN: DynamicCaptionPlan = {
  width: 1080,
  height: 1920,
  fontFamily: "Impact",
  borderColor: "#000000",
  borderWidth: 4,
  background: "#000000",
  backgroundOpacity: 0,
  styleMode: "multi_style",
  phrases: [
    {
      startMs: 0,
      endMs: 2800,
      variant: "extrude_3d",
      words: [
        { text: "REAL", startMs: 0, endMs: 800, x: 280, y: 1550, width: 180, fontSize: 84, color: "#00E5FF", rotation: 0, decoration: "none", emphasis: true, styleVariant: "extrude_3d" },
        { text: "3D", startMs: 800, endMs: 1600, x: 520, y: 1550, width: 140, fontSize: 96, color: "#FFFFFF", rotation: 0, decoration: "none", emphasis: false, styleVariant: "extrude_3d" },
        { text: "TEXT", startMs: 1600, endMs: 2800, x: 780, y: 1550, width: 220, fontSize: 84, color: "#00E5FF", rotation: 0, decoration: "none", emphasis: true, styleVariant: "extrude_3d" },
      ],
    },
    {
      startMs: 2900,
      endMs: 5600,
      variant: "beast",
      words: [
        { text: "BEAST", startMs: 2900, endMs: 3800, x: 340, y: 1550, width: 240, fontSize: 88, color: "#82FF00", rotation: -4, decoration: "none", emphasis: true, styleVariant: "beast" },
        { text: "MODE", startMs: 3800, endMs: 5600, x: 680, y: 1550, width: 260, fontSize: 88, color: "#FFFFFF", rotation: 4, decoration: "none", emphasis: false, styleVariant: "beast" },
      ],
    },
    {
      startMs: 5700,
      endMs: 8400,
      variant: "glitch",
      words: [
        { text: "CYBER", startMs: 5700, endMs: 7000, x: 360, y: 1550, width: 260, fontSize: 82, color: "#00FFFF", rotation: -2, decoration: "none", emphasis: true, styleVariant: "glitch" },
        { text: "PUNCH", startMs: 7000, endMs: 8400, x: 720, y: 1550, width: 260, fontSize: 82, color: "#FF0055", rotation: 2, decoration: "none", emphasis: true, styleVariant: "glitch" },
      ],
    },
  ],
};

const DEMO_CINEMATIC_PLAN: DynamicCaptionPlan = {
  width: 1920,
  height: 1080,
  fontFamily: 'Inter, Arial, sans-serif',
  borderColor: '#000000',
  borderWidth: 2,
  background: '#000000',
  backgroundOpacity: 0,
  styleMode: 'cinematic_split',
  phrases: [
    {
      startMs: 0,
      endMs: 2500,
      variant: 'cinematic_split',
      words: [
        { text: 'God', startMs: 0, endMs: 600, x: 680, y: 480, width: 160, fontSize: 82, color: '#E8FF00', rotation: 0, decoration: 'scribble', emphasis: true, font: 'script', styleVariant: 'script', borderColor: '#000' },
        { text: 'definitely', startMs: 600, endMs: 1600, x: 960, y: 480, width: 300, fontSize: 82, color: '#FF8C00', rotation: 0, decoration: 'scribble', emphasis: true, font: 'script', styleVariant: 'script', borderColor: '#000' },
        { text: 'has', startMs: 1600, endMs: 2500, x: 1200, y: 480, width: 140, fontSize: 82, color: '#FFFFFF', rotation: 0, decoration: 'none', emphasis: false, font: 'regular', styleVariant: 'regular', borderColor: '#000' },
      ],
    },
    {
      startMs: 2600,
      endMs: 5000,
      variant: 'cinematic_split',
      words: [
        { text: 'the', startMs: 2600, endMs: 3000, x: 720, y: 480, width: 110, fontSize: 82, color: '#FFFFFF', rotation: 0, decoration: 'none', emphasis: false, font: 'regular', styleVariant: 'regular', borderColor: '#000' },
        { text: 'disciples', startMs: 3000, endMs: 4200, x: 1000, y: 480, width: 290, fontSize: 82, color: '#E8FF00', rotation: 0, decoration: 'scribble', emphasis: true, font: 'script', styleVariant: 'script', borderColor: '#000' },
        { text: 'were people too', startMs: 4200, endMs: 5000, x: 1300, y: 480, width: 420, fontSize: 82, color: '#FFFFFF', rotation: 0, decoration: 'none', emphasis: false, font: 'regular', styleVariant: 'regular', borderColor: '#000' },
      ],
    },
    {
      startMs: 5100,
      endMs: 7500,
      variant: 'letter_space',
      words: [
        { text: 'Il y a', startMs: 5100, endMs: 5900, x: 800, y: 480, width: 200, fontSize: 82, color: '#E8D5FF', rotation: 0, decoration: 'none', emphasis: false, font: 'regular', styleVariant: 'regular', borderColor: '#000' },
        { text: '30', startMs: 5900, endMs: 6400, x: 1040, y: 480, width: 120, fontSize: 90, color: '#E8D5FF', rotation: 0, decoration: 'none', emphasis: true, font: 'regular', styleVariant: 'regular', borderColor: '#000' },
        { text: 'albums', startMs: 6400, endMs: 7500, x: 1320, y: 480, width: 350, fontSize: 82, color: '#E8D5FF', rotation: 0, decoration: 'none', emphasis: false, font: 'spaced', styleVariant: 'spaced', borderColor: '#000' },
      ],
    },
    {
      startMs: 7600,
      endMs: 10000,
      variant: 'cinematic_split',
      words: [
        { text: 'and they had', startMs: 7600, endMs: 8600, x: 900, y: 440, width: 480, fontSize: 82, color: '#FFFFFF', rotation: 0, decoration: 'none', emphasis: false, font: 'regular', styleVariant: 'regular', borderColor: '#000' },
        { text: 'their', startMs: 8600, endMs: 9000, x: 800, y: 540, width: 190, fontSize: 82, color: '#FFFFFF', rotation: 0, decoration: 'none', emphasis: false, font: 'regular', styleVariant: 'regular', borderColor: '#000' },
        { text: 'inside jokes', startMs: 9000, endMs: 10000, x: 1100, y: 540, width: 380, fontSize: 82, color: '#FF8C00', rotation: 0, decoration: 'scribble', emphasis: true, font: 'script', styleVariant: 'script', borderColor: '#000' },
      ],
    },
  ],
};

const DEMO_BEVELED_CUTOUT_PLAN: DynamicCaptionPlan = {
  width: 1080,
  height: 1920,
  fontFamily: "'Jolly Lodger', cursive",
  borderColor: "#000000",
  borderWidth: 0,
  background: "#000000",
  backgroundOpacity: 0,
  styleMode: "beveled_cutout",
  phrases: [
    {
      startMs: 0,
      endMs: 6000,
      variant: "beveled_cutout",
      words: [
        {
          text: "like",
          startMs: 0,
          endMs: 6000,
          x: 200,
          y: 30,
          width: 160,
          fontSize: 96,
          color: "#ff9d00",
          rotation: -2,
          decoration: "none",
          emphasis: false,
          styleVariant: "amber",
        },
        {
          text: "you can",
          startMs: 300,
          endMs: 6000,
          x: 80,
          y: 160,
          width: 280,
          fontSize: 96,
          color: "#ff9d00",
          rotation: -5,
          decoration: "none",
          emphasis: false,
          styleVariant: "amber",
        },
        {
          text: "see",
          startMs: 600,
          endMs: 6000,
          x: 420,
          y: 190,
          width: 150,
          fontSize: 96,
          color: "#ffc400",
          rotation: 4,
          decoration: "none",
          emphasis: true,
          styleVariant: "gold",
        },
        {
          text: "here",
          startMs: 900,
          endMs: 6000,
          x: 400,
          y: 320,
          width: 180,
          fontSize: 96,
          color: "#ffc400",
          rotation: 2,
          decoration: "none",
          emphasis: true,
          styleVariant: "gold",
        },
      ],
    },
  ],
};

const DEMO_SLIME_DRIP_PLAN: DynamicCaptionPlan = {
  width: 1080,
  height: 1920,
  fontFamily: "Rubik Wet Paint",
  borderColor: "#000000",
  borderWidth: 4,
  background: "#000000",
  backgroundOpacity: 0,
  styleMode: "slime_drip",
  phrases: [
    {
      startMs: 0,
      endMs: 6000,
      variant: "slime_drip",
      words: [
        {
          text: "HEAR",
          startMs: 0,
          endMs: 6000,
          x: 540,
          y: 880,
          width: 320,
          fontSize: 100,
          color: "#FB740C",
          rotation: -2,
          decoration: "none",
          emphasis: true,
          styleVariant: "magma",
        },
        {
          text: "ME",
          startMs: 300,
          endMs: 6000,
          x: 540,
          y: 1020,
          width: 220,
          fontSize: 100,
          color: "#FB740C",
          rotation: 2,
          decoration: "none",
          emphasis: true,
          styleVariant: "magma",
        },
      ],
    },
  ],
};

const DEMO_NEON_SCRIBBLE_PLAN: DynamicCaptionPlan = {
  width: 1080,
  height: 1920,
  fontFamily: "Outfit",
  borderColor: "#000000",
  borderWidth: 0,
  background: "#000000",
  backgroundOpacity: 0,
  styleMode: "neon_scribble",
  phrases: [
    {
      startMs: 0,
      endMs: 6000,
      variant: "neon_scribble",
      words: [
        {
          text: "So to shift that",
          startMs: 0,
          endMs: 6000,
          x: 540,
          y: 1400,
          width: 700,
          fontSize: 84,
          color: "#00F5D4",
          rotation: 0,
          decoration: "scribble",
          emphasis: true,
          styleVariant: "s-loop",
        },
      ],
    },
  ],
};

const DEMO_SPLIT_CONTRAST_PLAN: DynamicCaptionPlan = {
  width: 1080,
  height: 1920,
  fontFamily: "Space Grotesk",
  borderColor: "#000000",
  borderWidth: 0,
  background: "#000000",
  backgroundOpacity: 0,
  styleMode: "split_contrast",
  highlightColor: "#38BDF8",
  fontColor: "#FFFFFF",
  phrases: [
    {
      startMs: 0,
      endMs: 3000,
      variant: "split_contrast",
      captionSide: null,
      words: [
        { text: "Grow", startMs: 0, endMs: 3000, x: 300, y: 1400, width: 160, fontSize: 64, color: "#FFFFFF", rotation: 0, decoration: "none", emphasis: false, styleVariant: "regular", lineIndex: 0 },
        { text: "your", startMs: 400, endMs: 3000, x: 520, y: 1400, width: 150, fontSize: 64, color: "#FFFFFF", rotation: 0, decoration: "none", emphasis: false, styleVariant: "regular", lineIndex: 0 },
        { text: "audience", startMs: 800, endMs: 3000, x: 760, y: 1400, width: 240, fontSize: 64, color: "#38BDF8", rotation: 0, decoration: "none", emphasis: true, styleVariant: "script", lineIndex: 0 },
      ],
    },
  ],
};

const DEMO_KINETIC_POP_PLAN: DynamicCaptionPlan = {
  width: 1080,
  height: 1920,
  fontFamily: "Space Grotesk",
  borderColor: "#000000",
  borderWidth: 0,
  background: "#000000",
  backgroundOpacity: 0,
  styleMode: "kinetic_pop",
  highlightColor: "#38BDF8",
  fontColor: "#FFFFFF",
  phrases: [
    {
      startMs: 0,
      endMs: 3000,
      variant: "kinetic_pop",
      captionSide: null,
      words: [
        { text: "20", startMs: 0, endMs: 3000, x: 340, y: 1400, width: 110, fontSize: 58, color: "#FFFFFF", rotation: 0, decoration: "none", emphasis: true, styleVariant: "pop", lineIndex: 0 },
        { text: "MINUTES", startMs: 500, endMs: 3000, x: 580, y: 1400, width: 250, fontSize: 58, color: "#FFFFFF", rotation: 0, decoration: "none", emphasis: false, styleVariant: "pop", lineIndex: 0 },
        { text: "DAILY", startMs: 1000, endMs: 3000, x: 820, y: 1400, width: 180, fontSize: 58, color: "#FFFFFF", rotation: 0, decoration: "none", emphasis: false, styleVariant: "pop", lineIndex: 0 },
      ],
    },
  ],
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ShortVideo"
        schema={shortVideoPropsSchema}
        component={ShortVideo}
        durationInFrames={DEFAULT_PROPS.durationInFrames}
        fps={DEFAULT_PROPS.fps}
        width={DEFAULT_PROPS.width}
        height={DEFAULT_PROPS.height}
        defaultProps={DEFAULT_PROPS}
        calculateMetadata={({ props }) => ({
          durationInFrames: props.durationInFrames,
          fps: props.fps,
          width: props.width,
          height: props.height,
        })}
      />
      <Composition
        id="DynamicSubtitlesPreview"
        component={() => <DynamicSubtitles plan={DEMO_DYNAMIC_PLAN} />}
        durationInFrames={300}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="CinematicSubtitlesPreview"
        component={() => <CinematicSubtitles plan={DEMO_CINEMATIC_PLAN as any} />}
        durationInFrames={300}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="BeveledCutoutSubtitlesPreview"
        component={() => <BeveledCutoutSubtitles plan={DEMO_BEVELED_CUTOUT_PLAN as any} />}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="SlimeDripSubtitlesPreview"
        component={() => <SlimeDripSubtitles plan={DEMO_SLIME_DRIP_PLAN as any} />}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="NeonScribbleSubtitlesPreview"
        component={() => <NeonScribbleSubtitles plan={DEMO_NEON_SCRIBBLE_PLAN as any} />}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="SplitContrastSubtitlesPreview"
        component={() => <SplitContrastSubtitles plan={DEMO_SPLIT_CONTRAST_PLAN} />}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="KineticPopSubtitlesPreview"
        component={() => <KineticPopSubtitles plan={DEMO_KINETIC_POP_PLAN} />}
        durationInFrames={180}
        fps={30}
        width={1080}
        height={1920}
      />
    </>
  );
};


