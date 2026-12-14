import {
  SUPPORTED_EFFECT_IDS,
  type AmAnimatedProp,
  type AmAudioTrack,
  type AmBlendMode,
  type AmEffect,
  type AmEmbedSceneLayer,
  type AmKeyframe,
  type AmLayer,
  type AmMediaSlot,
  type AmNullLayer,
  type AmParsedProject,
  type AmPropType,
  type AmScene,
  type AmShapeLayer,
  type AmTextLayer,
  type AmTransform,
} from "./types";

export function parseAmColor(hex: string | null | undefined, fallback: number[] = [1, 1, 1, 1]): number[] {
  if (!hex) return fallback;
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 8) {
    const a = parseInt(clean.slice(0, 2), 16) / 255;
    const r = parseInt(clean.slice(2, 4), 16) / 255;
    const g = parseInt(clean.slice(4, 6), 16) / 255;
    const b = parseInt(clean.slice(6, 8), 16) / 255;
    return [r, g, b, a];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return [r, g, b, 1];
  }
  return fallback;
}

function parseVec(raw: string | null | undefined, fallback: number[]): number[] {
  if (!raw) return fallback;
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n))) return fallback;
  return parts;
}

function parseTypedValue(type: AmPropType, raw: string | null | undefined, fallback: number | number[] | string | boolean) {
  if (raw == null) return fallback;
  if (type === "float" || type === "int") {
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }
  if (type === "bool") {
    return raw === "true" || raw === "1";
  }
  if (type === "vec2" || type === "vec3") {
    return parseVec(raw, Array.isArray(fallback) ? fallback : [0, 0]);
  }
  if (type === "color") {
    return parseAmColor(raw, Array.isArray(fallback) ? fallback : [1, 1, 1, 1]);
  }
  return raw;
}

function parsePropElement<T extends number | number[] | string | boolean>(
  el: Element | null,
  type: AmPropType,
  fallback: T,
): AmAnimatedProp<T> {
  if (!el) return { type, value: fallback, keyframes: [] };
  const valAttr = el.getAttribute("value");
  const baseVal = parseTypedValue(type, valAttr, fallback) as T;
  const kfEls = Array.from(el.children).filter((c) => c.tagName === "kf");
  const keyframes: AmKeyframe<T>[] = kfEls
    .map((kf) => ({
      t: Number(kf.getAttribute("t") ?? 0),
      v: parseTypedValue(type, kf.getAttribute("v"), baseVal) as T,
      e: kf.getAttribute("e") || undefined,
    }))
    .filter((k) => Number.isFinite(k.t))
    .sort((a, b) => a.t - b.t);

  return {
    type,
    value: keyframes.length > 0 ? keyframes[0].v : baseVal,
    keyframes,
  };
}

function findDirectChild(parent: Element, tagName: string): Element | null {
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].tagName === tagName) return parent.children[i];
  }
  return null;
}

function findDirectChildren(parent: Element, tagName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].tagName === tagName) out.push(parent.children[i]);
  }
  return out;
}

function parseTransform(el: Element, sceneW: number, sceneH: number): AmTransform {
  const tr = findDirectChild(el, "transform");
  const hasParent = Boolean(el.getAttribute("parent"));
  const defaultLoc = hasParent ? [0, 0, 0] : [sceneW / 2, sceneH / 2, 0];
  if (!tr) {
    return {
      location: { type: "vec3", value: defaultLoc, keyframes: [] },
      scale: { type: "vec2", value: [1, 1], keyframes: [] },
      rotation: { type: "float", value: 0, keyframes: [] },
      opacity: { type: "float", value: 1, keyframes: [] },
      pivot: { type: "vec2", value: [0, 0], keyframes: [] },
      skew: { type: "vec2", value: [0, 0], keyframes: [] },
    };
  }
  const lockAttr = tr.getAttribute("lockAspectRatio");
  return {
    location: parsePropElement(findDirectChild(tr, "location"), "vec3", defaultLoc),
    scale: parsePropElement(findDirectChild(tr, "scale"), "vec2", [1, 1]),
    rotation: parsePropElement(findDirectChild(tr, "rotation"), "float", 0),
    opacity: parsePropElement(findDirectChild(tr, "opacity"), "float", 1),
    pivot: parsePropElement(findDirectChild(tr, "pivot"), "vec2", [0, 0]),
    skew: parsePropElement(findDirectChild(tr, "skew"), "vec2", [0, 0]),
    lockAspectRatio: lockAttr === "true",
  };
}

function parseEffects(el: Element, unsupportedSet: Set<string>): AmEffect[] {
  const effEls = findDirectChildren(el, "effect");
  return effEls.map((eff) => {
    const id = eff.getAttribute("id") || "unknown";
    if (!SUPPORTED_EFFECT_IDS.has(id)) {
      unsupportedSet.add(id);
    }
    const props: Record<string, AmAnimatedProp> = {};
    for (const p of findDirectChildren(eff, "property")) {
      const pname = p.getAttribute("name");
      if (!pname) continue;
      const ptype = (p.getAttribute("type") || "float") as AmPropType;
      const fallback =
        ptype === "bool"
          ? false
          : ptype === "vec2"
            ? [0, 0]
            : ptype === "vec3"
              ? [0, 0, 0]
              : ptype === "color"
                ? [0, 0, 0, 1]
                : 0;
      props[pname] = parsePropElement(p, ptype, fallback);
    }
    return {
      id,
      hidden: eff.getAttribute("hidden") === "true",
      locallyApplied: eff.getAttribute("locallyApplied") !== "false",
      props,
    };
  });
}

function parseBlendMode(raw: string | null): AmBlendMode {
  if (!raw) return "normal";
  return raw as AmBlendMode;
}

function parseSceneElement(
  sceneEl: Element,
  assets: Record<string, { mime: string; dataUrl: string }>,
  slotMap: Map<string, AmMediaSlot>,
  unsupportedSet: Set<string>,
): AmScene {
  const width = Number(sceneEl.getAttribute("width")) || 1080;
  const height = Number(sceneEl.getAttribute("height")) || 1920;
  const fps = Number(sceneEl.getAttribute("fps")) || 30;
  const totalTime = Number(sceneEl.getAttribute("totalTime")) || 5000;
  const title = sceneEl.getAttribute("title") || "Alight Motion Preset";
  const bgColor = parseAmColor(sceneEl.getAttribute("bgcolor"), [0, 0, 0, 1]);

  const layers: AmLayer[] = [];
  const audioTracks: AmAudioTrack[] = [];

  for (let i = 0; i < sceneEl.children.length; i++) {
    const child = sceneEl.children[i];
    const tag = child.tagName;
    if (tag === "media" || tag === "bookmark") continue;

    if (tag === "audio") {
      const gainEl = findDirectChild(child, "gain");
      audioTracks.push({
        id: child.getAttribute("id") || `audio-${i}`,
        label: child.getAttribute("label") || "Audio",
        src: child.getAttribute("src") || "",
        startTime: Number(child.getAttribute("startTime")) || 0,
        endTime: Number(child.getAttribute("endTime")) || totalTime,
        inTime: Number(child.getAttribute("inTime")) || 0,
        gain: gainEl ? Number(gainEl.getAttribute("value") ?? 1) : 1,
      });
      continue;
    }

    const base = {
      id: child.getAttribute("id") || `layer-${i}`,
      label: child.getAttribute("label") || tag,
      startTime: Number(child.getAttribute("startTime")) || 0,
      endTime: Number(child.getAttribute("endTime")) || totalTime,
      parent: child.getAttribute("parent") || null,
      blending: parseBlendMode(child.getAttribute("blending")),
      hidden: child.getAttribute("hidden") === "true",
      transform: parseTransform(child, width, height),
      effects: parseEffects(child, unsupportedSet),
    };

    if (tag === "nullobj") {
      const nullLayer: AmNullLayer = { ...base, kind: "nullobj" };
      layers.push(nullLayer);
      continue;
    }

    if (tag === "text") {
      const contentEl = findDirectChild(child, "content");
      const content = contentEl?.textContent || child.getAttribute("label") || "";
      const fontSize = Number(child.getAttribute("size")) || 48;
      const fontFamily = child.getAttribute("font") || "sans-serif";
      const alignRaw = child.getAttribute("align") || "center";
      const align = alignRaw === "left" || alignRaw === "right" ? alignRaw : "center";
      const wrapWidth = Number(child.getAttribute("wrapWidth")) || width * 0.9;
      const colorEl = findDirectChild(child, "fillColor");
      const color = parseAmColor(colorEl?.getAttribute("value") || child.getAttribute("color"), [1, 1, 1, 1]);

      const textLayer: AmTextLayer = {
        ...base,
        kind: "text",
        content,
        fontSize,
        fontFamily,
        color,
        align,
        wrapWidth,
      };
      layers.push(textLayer);
      continue;
    }

    if (tag === "embedScene") {
      const nestedSceneEl = findDirectChild(child, "scene");
      if (!nestedSceneEl) continue;
      const nested = parseSceneElement(nestedSceneEl, assets, slotMap, unsupportedSet);
      const embedLayer: AmEmbedSceneLayer = {
        ...base,
        kind: "embedScene",
        inTime: Number(child.getAttribute("inTime")) || 0,
        scene: nested,
      };
      layers.push(embedLayer);
      continue;
    }

    if (tag === "shape") {
      const shapeType = child.getAttribute("s") || ".rect";
      const fillType = (child.getAttribute("fillType") || "color") as AmShapeLayer["fillType"];
      const fillImage = child.getAttribute("fillImage") || child.getAttribute("fillVideo") || null;
      const mediaFillMode = child.getAttribute("mediaFillMode") === "fit" ? "fit" : "fill";
      const fillColorEl = findDirectChild(child, "fillColor");
      const fillColor = parseAmColor(fillColorEl?.getAttribute("value"), [0, 0, 0, 0]);
      const gradEl = findDirectChild(child, "gradient");
      const gradientStartColor = gradEl ? parseAmColor(gradEl.getAttribute("startColor"), [0, 0, 0, 0]) : undefined;
      const gradientEndColor = gradEl ? parseAmColor(gradEl.getAttribute("endColor"), [0, 0, 0, 1]) : undefined;
      const gradientAngle = gradEl ? Number(gradEl.getAttribute("angle") || 0) : 0;
      const strokeEl = findDirectChild(child, "stroke");
      const strokeColor = strokeEl ? parseAmColor(strokeEl.getAttribute("color"), [1, 1, 1, 1]) : null;
      const strokeWidth = strokeEl ? Number(strokeEl.getAttribute("size")) || 0 : 0;

      const propEls = findDirectChildren(child, "property");
      const sizeEl = propEls.find((p) => p.getAttribute("name") === "size") || null;
      const roundEl = propEls.find((p) => p.getAttribute("name") === "cornerRadius") || null;
      const size = parsePropElement(sizeEl, "vec2", [100, 100]);
      const roundness = roundEl ? Number(roundEl.getAttribute("value")) || 0 : 0;

      let slotId: string | null = null;
      if (fillType === "media" && fillImage) {
        const refName = fillImage.replace(/^amproj:/, "").split("/").pop() || fillImage;
        const existing = slotMap.get(fillImage);
        if (existing) {
          slotId = existing.slotId;
          existing.layerCount += 1;
        } else {
          slotId = `slot-${slotMap.size + 1}`;
          const asset = assets[refName] || assets[fillImage];
          slotMap.set(fillImage, {
            slotId,
            rawRef: fillImage,
            label: base.label && base.label !== "shape" ? base.label : `Media ${slotMap.size + 1}`,
            firstStartTime: base.startTime,
            firstEndTime: base.endTime,
            layerCount: 1,
            defaultDataUrl: asset?.dataUrl ?? null,
            defaultMime: asset?.mime ?? null,
          });
        }
      }

      const shapeLayer: AmShapeLayer = {
        ...base,
        kind: "shape",
        shapeType,
        fillType,
        fillColor,
        gradientStartColor,
        gradientEndColor,
        gradientAngle,
        fillImage,
        slotId,
        mediaFillMode,
        size,
        roundness,
        strokeWidth,
        strokeColor,
      };
      layers.push(shapeLayer);
    }
  }

  return {
    title,
    width,
    height,
    fps,
    totalTime,
    bgColor,
    layers,
    audioTracks,
  };
}

export function parseAmSceneXml(
  xmlText: string,
  assets: Record<string, { mime: string; dataUrl: string }> = {},
): AmParsedProject {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "text/xml");
  const parseError = doc.querySelector("parsererror");
  if (parseError) {
    throw new Error("Invalid Alight Motion XML structure");
  }
  const sceneEl = doc.documentElement;
  if (!sceneEl || sceneEl.tagName !== "scene") {
    throw new Error("Root <scene> element not found");
  }

  const slotMap = new Map<string, AmMediaSlot>();
  const unsupportedSet = new Set<string>();
  const scene = parseSceneElement(sceneEl, assets, slotMap, unsupportedSet);

  return {
    scene,
    mediaSlots: Array.from(slotMap.values()),
    unsupportedEffects: Array.from(unsupportedSet),
    assets,
  };
}
