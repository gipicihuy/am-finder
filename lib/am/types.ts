export type AmPropType = "float" | "int" | "bool" | "vec2" | "vec3" | "color" | "string";

export interface AmKeyframe<T = number | number[] | string | boolean> {
  t: number;
  v: T;
  e?: string;
}

export interface AmAnimatedProp<T = number | number[] | string | boolean> {
  type: AmPropType;
  value: T;
  keyframes: AmKeyframe<T>[];
}

export interface AmEffect {
  id: string;
  hidden: boolean;
  locallyApplied: boolean;
  props: Record<string, AmAnimatedProp>;
}

export interface AmTransform {
  location: AmAnimatedProp<number[]>;
  scale: AmAnimatedProp<number[]>;
  rotation: AmAnimatedProp<number>;
  opacity: AmAnimatedProp<number>;
  pivot: AmAnimatedProp<number[]>;
  skew: AmAnimatedProp<number[]>;
  lockAspectRatio?: boolean;
}

export type AmBlendMode =
  | "normal"
  | "mask"
  | "screen"
  | "linear-dodge"
  | "lighter-color"
  | "multiply"
  | "overlay"
  | "lighten"
  | "darken"
  | "subtract"
  | "exclude"
  | "diff"
  | "soft-light"
  | "color-dodge"
  | "linear-burn"
  | "darker-color";

export interface AmLayerBase {
  id: string;
  kind: "shape" | "text" | "nullobj" | "embedScene";
  label: string;
  startTime: number;
  endTime: number;
  parent: string | null;
  blending: AmBlendMode;
  hidden: boolean;
  transform: AmTransform;
  effects: AmEffect[];
}

export interface AmShapeLayer extends AmLayerBase {
  kind: "shape";
  shapeType: string;
  fillType: "media" | "color" | "gradient" | "intrinsic" | "none";
  fillColor: number[];
  gradientStartColor?: number[];
  gradientEndColor?: number[];
  gradientAngle?: number;
  fillImage: string | null;
  slotId: string | null;
  mediaFillMode: "fill" | "fit";
  size: AmAnimatedProp<number[]>;
  roundness: number;
  strokeWidth: number;
  strokeColor: number[] | null;
}

export interface AmTextLayer extends AmLayerBase {
  kind: "text";
  content: string;
  fontSize: number;
  fontFamily: string;
  color: number[];
  align: "left" | "center" | "right";
  wrapWidth: number;
}

export interface AmNullLayer extends AmLayerBase {
  kind: "nullobj";
}

export interface AmEmbedSceneLayer extends AmLayerBase {
  kind: "embedScene";
  inTime: number;
  scene: AmScene;
}

export type AmLayer = AmShapeLayer | AmTextLayer | AmNullLayer | AmEmbedSceneLayer;

export interface AmAudioTrack {
  id: string;
  label: string;
  src: string;
  startTime: number;
  endTime: number;
  inTime: number;
  gain: number;
}

export interface AmMediaSlot {
  slotId: string;
  rawRef: string;
  label: string;
  firstStartTime: number;
  firstEndTime: number;
  layerCount: number;
  defaultDataUrl: string | null;
  defaultMime: string | null;
}

export interface AmScene {
  title: string;
  width: number;
  height: number;
  fps: number;
  totalTime: number;
  bgColor: number[];
  layers: AmLayer[];
  audioTracks: AmAudioTrack[];
}

export interface AmParsedProject {
  scene: AmScene;
  mediaSlots: AmMediaSlot[];
  unsupportedEffects: string[];
  assets: Record<string, { mime: string; dataUrl: string }>;
}

export const SUPPORTED_EFFECT_IDS = new Set<string>([
  "com.alightcreative.effects.exposure",
  "com.alightcreative.effects.lift",
  "com.alightcreative.effects.satvib",
  "com.alightcreative.effects.tile",
  "com.alightcreative.effects.wavewarp2",
  "com.alightcreative.effects.oscillate3",
  "com.alightcreative.effects.oscillate",
  "com.alightcreative.effects.motionblur4",
  "com.alightcreative.effects.motionblur3",
  "com.alightcreative.effects.motionblur2",
  "com.alightcreative.effects.swing2",
  "com.alightcreative.effects.swing",
  "com.alightcreative.effects.gaussianblur",
  "com.alightcreative.effects.dblur",
  "com.alightcreative.effects.zoomblur3",
  "com.alightcreative.effects.stretch2",
  "com.alightcreative.effects.pulsate2",
  "com.alightcreative.effects.lumakey3",
  "com.alightcreative.effects.sharpen",
  "com.alightcreative.effects.fade",
  "com.alightcreative.effects.circularripple2",
  "com.alightcreative.effects.blink2",
  "com.alightcreative.effects.randomdisplace",
  "com.alightcreative.effects.mirror",
  "com.alightcreative.effects.rgbsep",
  "com.alightcreative.gradientoverlay2",
  "com.alightcreative.effects.wipe2",
  "com.alightcreative.effects.vignette",
  "com.alightcreative.effects.hueshift",
  "com.alightcreative.effects.brightcont2",
  "com.alightcreative.effects.flip3",
  "com.alightcreative.effects.transform",
  "com.alightcreative.effects.swirl4",
  "com.alightcreative.effects.spin",
  "com.alightcreative.effects.displacemap3",
  "com.alightcreative.effects.colorhot",
  "com.alightcreative.effects.chromakey",
  "com.alightcreative.replacecolor",
  "com.alightcreative.fourcolorgradient",
  "com.alightcreative.effects.innerblur",
  "com.alightcreative.effects.edgeglow",
  "com.alightcreative.effects.streaks",
  "com.alightcreative.effects.shake2",
  "com.alightcreative.effects.turbulentdisplace",
  "com.alightcreative.effects.pixelate2",
  "com.alightcreative.effects.swirl3",
  "com.alightcreative.effects.displacemaprad",
  "com.alightcreative.effects.spinblur2",
  "com.alightcreative.effects.fractalwarp4",
  "com.alightcreative.effects.colorize",
  "com.alightcreative.effects.lensblur2",
  "com.alightcreative.effects.glowscan",
  "com.alightcreative.effects.textspacing",
  "com.alightcreative.effects.texttransform",
  "com.alightcreative.effects.drawing.progress",
]);
