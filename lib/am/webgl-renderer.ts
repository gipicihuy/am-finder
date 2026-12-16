import { evaluateAnyProp, evaluateNumberProp, evaluateVecProp, integrateNumberProp } from "./easing";
import { simplexNoise3 } from "./noise";
import type {
  AmBlendMode,
  AmEffect,
  AmEmbedSceneLayer,
  AmLayer,
  AmParsedProject,
  AmScene,
  AmShapeLayer,
  AmTextLayer,
} from "./types";

export interface SlotMediaSource {
  kind: "image" | "video";
  element: HTMLImageElement | HTMLVideoElement;
  width: number;
  height: number;
}

interface FboTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

const QUAD_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const LAYER_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;
uniform mat3 uMatrix;
uniform vec2 uResolution;
uniform int uTileOn;
out vec2 vUv;
out vec2 vWorld;
void main() {
  vUv = aUv;
  if (uTileOn == 1) {
    vWorld = vec2(
      (aPos.x * 0.5 + 0.5) * uResolution.x,
      (1.0 - (aPos.y * 0.5 + 0.5)) * uResolution.y
    );
    gl_Position = vec4(aPos, 0.0, 1.0);
  } else {
    vec3 world = uMatrix * vec3(aPos, 1.0);
    vWorld = world.xy;
    vec2 ndc = vec2(
      (world.x / uResolution.x) * 2.0 - 1.0,
      1.0 - (world.y / uResolution.y) * 2.0
    );
    gl_Position = vec4(ndc, 0.0, 1.0);
  }
}`;

const LAYER_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
in vec2 vWorld;
uniform sampler2D uTex;
uniform int uUseTex;
uniform vec4 uColor;
uniform vec4 uGradEnd;
uniform float uGradAngle;
uniform float uOpacity;
uniform int uShapeKind; // 0=rect, 1=roundrect, 2=circle
uniform float uRoundness;
uniform vec2 uSize;
uniform vec4 uUvRect; // offsetX, offsetY, scaleX, scaleY
uniform int uTileOn;
uniform mat3 uInvMatrix;
uniform vec4 uTileParams; // scale, phase, angleRad, mirrorFlag + 2*vertoffs
uniform vec2 uResolution;
uniform int uScreenSample;
out vec4 outColor;

vec2 applyTileUv(vec2 uv, vec4 tp) {
  bool vertoffs = tp.w >= 1.5;
  bool mirror = (tp.w > 0.5 && tp.w < 1.5) || tp.w > 2.5;
  if (vertoffs) {
    uv.y += step(1.0, mod(uv.x, 2.0)) * tp.y;
  } else {
    uv.x += step(1.0, mod(uv.y, 2.0)) * tp.y;
  }
  if (mirror) {
    uv = abs(mod(uv - vec2(1.0), vec2(2.0)) - vec2(1.0));
  } else {
    uv = mod(uv, vec2(1.0));
  }
  vec2 pixelSize = 1.0 / max(uSize, vec2(1.0));
  uv = (uv - 0.5) / (max(vec2(0.005), tp.xx) + pixelSize * 4.0);
  float aspect = uSize.x / max(1.0, uSize.y);
  uv.x *= aspect;
  float ang = tp.z;
  if (abs(ang) > 0.0001) {
    float c = cos(ang), s = sin(ang);
    uv = vec2(uv.x * c + uv.y * s, -uv.x * s + uv.y * c);
  }
  uv.x /= aspect;
  return uv + 0.5;
}

void main() {
  vec2 uv = vUv;
  if (uTileOn == 1) {
    vec3 loc = uInvMatrix * vec3(vWorld, 1.0);
    uv = loc.xy * 0.5 + 0.5;
    uv = applyTileUv(uv, uTileParams);
  }
  vec2 sampleUv = uv * uUvRect.zw + uUvRect.xy;
  if (uScreenSample == 1) {
    sampleUv = vec2(vWorld.x / uResolution.x, 1.0 - vWorld.y / uResolution.y);
  }
  vec4 base = uColor;
  if (uUseTex == 1) {
    base = texture(uTex, clamp(sampleUv, 0.0, 1.0));
  } else if (uUseTex == 2) {
    vec2 gdir = vec2(cos(uGradAngle), sin(uGradAngle));
    float gt = clamp(dot(uv - 0.5, gdir) + 0.5, 0.0, 1.0);
    base = mix(uColor, uGradEnd, gt);
  }
  float alpha = base.a * uOpacity;
  if (uTileOn == 0) {
    if (uShapeKind == 2) {
      vec2 p = uv * 2.0 - 1.0;
      float d = length(p);
      float aa = fwidth(d);
      alpha *= 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
    } else if (uShapeKind == 1 && uRoundness > 0.0) {
      vec2 halfSize = uSize * 0.5;
      vec2 p = abs((uv - 0.5) * uSize) - (halfSize - vec2(uRoundness));
      float d = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0) - uRoundness;
      alpha *= 1.0 - smoothstep(-1.0, 1.0, d);
    }
  }
  outColor = vec4(base.rgb * alpha, alpha);
}`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
uniform sampler2D uDst;
uniform sampler2D uSrc;
uniform int uBlendMode;
uniform float uLayerOpacity;
out vec4 outColor;

vec3 blendOverlay(vec3 b, vec3 s) {
  return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b));
}

void main() {
  vec4 dst = texture(uDst, vUv);
  vec4 src = texture(uSrc, vUv) * uLayerOpacity;
  if (uBlendMode == 9) {
    // AM "mask": the layer's alpha clips everything already composited below it.
    outColor = dst * clamp(src.a, 0.0, 1.0);
    return;
  }
  float sa = clamp(src.a, 0.0, 1.0);
  if (sa <= 0.0001) {
    outColor = dst;
    return;
  }
  vec3 s = src.rgb / max(sa, 0.0001);
  vec3 d = dst.a > 0.0001 ? dst.rgb / dst.a : vec3(0.0);
  vec3 blended = s;

  if (uBlendMode == 1) { // screen
    blended = 1.0 - (1.0 - d) * (1.0 - s);
  } else if (uBlendMode == 2) { // linear-dodge / add
    blended = min(d + s, 1.0);
  } else if (uBlendMode == 3) { // multiply
    blended = d * s;
  } else if (uBlendMode == 4) { // overlay
    blended = blendOverlay(d, s);
  } else if (uBlendMode == 5) { // lighten / lighter-color
    blended = max(d, s);
  } else if (uBlendMode == 6) { // darken
    blended = min(d, s);
  } else if (uBlendMode == 7) { // subtract
    blended = max(d - s, 0.0);
  } else if (uBlendMode == 8) { // exclude / diff
    blended = d + s - 2.0 * d * s;
  }

  vec3 outRgb = mix(d, blended, sa);
  float outA = sa + dst.a * (1.0 - sa);
  if (uBlendMode == 2) {
    outColor = vec4(clamp(dst.rgb + src.rgb, 0.0, 1.0), clamp(dst.a + sa, 0.0, 1.0));
  } else {
    outColor = vec4(outRgb * outA, outA);
  }
}`;

const EFFECT_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
uniform sampler2D uTex;
uniform sampler2D uBgTex;
uniform vec2 uTexel;
uniform vec2 uResolution;
uniform mat3 uLayerInv;
uniform mat3 uLayerMat;
uniform int uEffectId;
uniform vec4 uP0;
uniform vec4 uP1;
uniform vec4 uP2;
uniform vec4 uP3;
uniform vec4 uP4;
uniform vec4 uP5;
uniform vec4 uP6;
out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hueShift(vec3 col, float angleRad) {
  const vec3 k = vec3(0.57735);
  float c = cos(angleRad);
  return col * c + cross(k, col) * sin(angleRad) + k * dot(k, col) * (1.0 - c);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p, float octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 6; i++) {
    if (float(i) >= octaves) break;
    sum += vnoise(p) * amp;
    norm += amp;
    p *= 2.03;
    amp *= 0.5;
  }
  return norm > 0.0 ? sum / norm : 0.0;
}

// Alight Motion works on straight-alpha colors; this renderer composites premultiplied.
vec4 toStraight(vec4 c) {
  return c.a > 0.0001 ? vec4(c.rgb / c.a, c.a) : vec4(0.0, 0.0, 0.0, c.a);
}
vec4 toPremul(vec4 c) {
  return vec4(c.rgb * c.a, c.a);
}
// Coordinates inside the layer's bounding box (AM's acLayerNorm).
vec2 layerNorm() {
  vec2 worldPx = vec2(vUv.x, 1.0 - vUv.y) * uResolution;
  return (uLayerInv * vec3(worldPx, 1.0)).xy * 0.5 + 0.5;
}
// Layer-normalized coordinates back to screen-normalized (AM's acLayerToScreen).
vec2 layerToScreen(vec2 ln) {
  vec2 uv = (uLayerMat * vec3(ln * 2.0 - 1.0, 1.0)).xy / uResolution;
  return vec2(uv.x, 1.0 - uv.y);
}

void main() {
  // 1: tile (scale, phase, angleRad, mirrorFlag + 2*vertoffs)
  //     Screen-space pass (locallyApplied=false): wraps layerNorm() and maps via layerToScreen()
  if (uEffectId == 1) {
    vec2 uv = layerNorm();
    bool vertoffs = uP0.w >= 1.5;
    bool mirror = (uP0.w > 0.5 && uP0.w < 1.5) || uP0.w > 2.5;
    if (vertoffs) {
      uv.y += step(1.0, mod(uv.x, 2.0)) * uP0.y;
    } else {
      uv.x += step(1.0, mod(uv.y, 2.0)) * uP0.y;
    }
    if (mirror) {
      uv = abs(mod(uv - vec2(1.0), vec2(2.0)) - vec2(1.0));
    } else {
      uv = mod(uv, vec2(1.0));
    }
    float sc = max(0.05, uP0.x);
    uv = (uv - 0.5) / sc + 0.5;
    float ang = uP0.z;
    if (abs(ang) > 0.0001) {
      vec2 d = uv - 0.5;
      float c = cos(ang), s = sin(ang);
      uv = vec2(d.x * c + d.y * s, -d.x * s + d.y * c) + 0.5;
    }
    vec2 screenUv = layerToScreen(clamp(uv, 0.0, 1.0));
    outColor = texture(uTex, clamp(screenUv, 0.0, 1.0));
    return;
  }

  // 2: wavewarp2 (phase, a1Rad, m1, m2) + uP1(a2Rad, damping, dampingSpace, dampingOrigin)
  //    + uP2(screenSpace, 0, 0, 0)
  if (uEffectId == 2) {
    vec2 st = uP2.x > 0.5 ? vUv : layerNorm();
    vec2 rawV = vec2(cos(uP0.y), -sin(uP0.y));
    float rawP = dot(st, rawV);
    float spaceDamp = 1.0;
    if (uP1.z < 0.0) {
      spaceDamp = 1.0 - clamp(abs(rawP - uP1.w), 0.0, 1.0) * (0.0 - uP1.z);
    } else if (uP1.z > 0.0) {
      spaceDamp = 1.0 - (1.0 - clamp(abs(rawP - uP1.w), 0.0, 1.0)) * uP1.z;
    }
    float space = uP0.z * spaceDamp;
    vec2 v = vec2(cos(uP0.y), -sin(uP0.y)) * space;
    float p = dot(st, v);
    float ddist = abs(p / max(space, 0.0001));
    float damp = 1.0;
    if (uP1.y < 0.0) {
      damp = 1.0 - clamp(abs(ddist - uP1.w), 0.0, 1.0) * (0.0 - uP1.y);
    } else if (uP1.y > 0.0) {
      damp = 1.0 - (1.0 - clamp(abs(ddist - uP1.w), 0.0, 1.0)) * uP1.y;
    }
    vec2 offs = vec2(cos(uP1.x), -sin(uP1.x)) * (uP0.w * damp) / 100.0;
    offs *= sin(p + uP0.x * 6.28318);
    outColor = texture(uTex, clamp(vUv + offs, 0.0, 1.0));
    return;
  }

  // 3: circularripple2 (freq, strength, phase, radius) + uP1(feather, aspect, 0, 0)
  if (uEffectId == 3) {
    vec2 st = vUv - 0.5;
    float aspect = max(0.1, uP1.y);
    st.y *= aspect;
    float dist = length(st);
    float radius = uP0.w;
    float featherSize = radius * 0.5 * uP1.x;
    float innerR = max(0.0, radius - featherSize);
    float outerR = max(innerR + 0.0001, radius + featherSize);
    float damping = smoothstep(outerR, innerR, dist);
    vec2 offs = sin(dist * uP0.x * 6.28318 + uP0.z * 6.28318) * (uP0.y * 0.5) * normalize(st + 1e-5) * damping;
    st += offs;
    st.y /= aspect;
    st += 0.5;
    outColor = texture(uTex, clamp(st, 0.0, 1.0));
    return;
  }

  // 4: randomdisplace (mag, seed, evolution, scatter)
  if (uEffectId == 4) {
    vec2 cell = floor(vUv * mix(10.0, 80.0, uP0.w));
    float rx = hash12(cell + vec2(uP0.y, uP0.z)) - 0.5;
    float ry = hash12(cell + vec2(uP0.y + 19.3, uP0.z + 7.1)) - 0.5;
    vec2 uv = vUv + vec2(rx, ry) * (uP0.x * 0.0015);
    outColor = texture(uTex, clamp(uv, 0.0, 1.0));
    return;
  }

  // 5: mirror (offset, type, blendMode, alpha)
  if (uEffectId == 5) {
    vec2 st = layerNorm();
    if (uP0.y > 0.5) {
      st.y = 1.0 - st.y;
      st.y += uP0.x;
    } else {
      st.x = 1.0 - st.x;
      st.x += uP0.x;
    }
    vec4 texColor = toStraight(texture(uTex, vUv));
    vec4 color = toStraight(texture(uTex, clamp(layerToScreen(st), 0.0, 1.0)));
    int bm = int(uP0.z + 0.5);
    vec4 result;
    if (bm == 1) {
      result = vec4((texColor.rgb / max(texColor.a, 0.0001)) * color.rgb, 1.0) * texColor.a;
    } else if (bm == 2) {
      result = vec4(1.0 - ((1.0 - texColor.rgb / max(texColor.a, 0.0001)) * (1.0 - color.rgb)), 1.0) * texColor.a;
    } else if (bm == 3) {
      result = texColor * (1.0 - color.a) + color;
    } else if (bm == 4) {
      result = color * (1.0 - texColor.a) + texColor;
    } else {
      result = color;
    }
    outColor = toPremul(mix(texColor, result, uP0.w));
    return;
  }

  // 6: gaussianblur / motionblur (dx, dy, radius, 0)
  if (uEffectId == 6) {
    vec2 stepUv = uP0.xy * uTexel * max(0.5, uP0.z);
    vec4 sum = texture(uTex, vUv) * 0.227027;
    sum += texture(uTex, clamp(vUv + stepUv * 1.3846, 0.0, 1.0)) * 0.316216;
    sum += texture(uTex, clamp(vUv - stepUv * 1.3846, 0.0, 1.0)) * 0.316216;
    sum += texture(uTex, clamp(vUv + stepUv * 3.2307, 0.0, 1.0)) * 0.070270;
    sum += texture(uTex, clamp(vUv - stepUv * 3.2307, 0.0, 1.0)) * 0.070270;
    outColor = sum;
    return;
  }

  // 7: sharpen (strength, radius, 0, 0)
  if (uEffectId == 7) {
    vec2 fragSize = uTexel * max(1.0, uP0.y);
    vec4 w = texture(uTex, vUv - vec2(fragSize.x, 0.0));
    vec4 e = texture(uTex, vUv + vec2(fragSize.x, 0.0));
    vec4 n = texture(uTex, vUv + vec2(0.0, fragSize.y));
    vec4 s = texture(uTex, vUv - vec2(0.0, fragSize.y));
    vec4 c = texture(uTex, vUv);
    float centerWeight = 1.0 + uP0.x * 4.0;
    float sideWeight = -uP0.x;
    outColor = n * sideWeight + s * sideWeight + e * sideWeight + w * sideWeight + c * centerWeight;
    return;
  }

  // 8: rgbsep (strength, angleRad, centerChannel, mode)
  if (uEffectId == 8) {
    vec2 ln = layerNorm();
    vec2 off = vec2(cos(uP0.y), -sin(uP0.y)) * (uP0.x / 8.0);
    vec4 colorLow = toStraight(texture(uTex, clamp(layerToScreen(ln - off), 0.0, 1.0)));
    vec4 colorHigh = toStraight(texture(uTex, clamp(layerToScreen(ln + off), 0.0, 1.0)));
    vec4 colorMid = toStraight(texture(uTex, vUv));
    vec4 sep;
    int cc = int(uP0.z + 0.5);
    if (cc == 0) sep = vec4(colorMid.r, colorLow.g, colorHigh.b, 1.0);
    else if (cc == 1) sep = vec4(colorLow.r, colorMid.g, colorHigh.b, 1.0);
    else sep = vec4(colorLow.r, colorHigh.g, colorMid.b, 1.0);
    int md = int(uP0.w + 0.5);
    if (md == 0) {
      outColor = sep * colorMid.a;
    } else if (md == 2) {
      outColor = toPremul(vec4(sep.rgb, colorMid.a));
    } else {
      vec4 mixed = (vec4(sep.r, 0.0, 0.0, sep.r) + vec4(0.0, sep.g, 0.0, sep.g) + vec4(0.0, 0.0, sep.b, sep.b)) / 3.0;
      float l = dot(vec3(0.2126, 0.7152, 0.0722), colorMid.rgb);
      outColor = toPremul(vec4(mixed.rgb + l * (1.0 - mixed.a), max(mixed.a, l)));
    }
    return;
  }

  // 9: exposure (exposure, gamma, offset, 0)
  if (uEffectId == 9) {
    vec4 c = toStraight(texture(uTex, vUv));
    vec3 rgb = c.rgb + vec3(uP0.z) * c.a;
    rgb = pow(max(rgb, 0.0), vec3(1.0 / max(0.01, uP0.y)));
    rgb = rgb * pow(2.0, uP0.x);
    outColor = toPremul(vec4(clamp(rgb, 0.0, 1.0), c.a));
    return;
  }

  // 10: satvib (saturation, vib, 0, 0)
  if (uEffectId == 10) {
    vec4 c = toStraight(texture(uTex, vUv));
    vec3 yuv = vec3(
      dot(c.rgb, vec3(0.299, 0.587, 0.114)),
      dot(c.rgb, vec3(-0.14713, -0.28886, 0.436)),
      dot(c.rgb, vec3(0.615, -0.51499, -0.10001))
    );
    float origSat = min(1.0, length(yuv.yz) * 2.5);
    vec2 satUV = yuv.yz * uP0.y;
    yuv.yz = mix(satUV, yuv.yz, origSat);
    yuv.yz *= (uP0.x + 1.0);
    vec3 rgb = vec3(
      yuv.x + 1.13983 * yuv.z,
      yuv.x - 0.39465 * yuv.y - 0.58060 * yuv.z,
      yuv.x + 2.03211 * yuv.y
    );
    outColor = toPremul(vec4(clamp(rgb, 0.0, 1.0), c.a));
    return;
  }

  // 11: brightcont2 (brightness, contrast, 0, 0)
  if (uEffectId == 11) {
    vec4 c = toStraight(texture(uTex, vUv));
    vec3 yuv = vec3(
      dot(c.rgb, vec3(0.299, 0.587, 0.114)),
      dot(c.rgb, vec3(-0.14713, -0.28886, 0.436)),
      dot(c.rgb, vec3(0.615, -0.51499, -0.10001))
    );
    yuv.x = (yuv.x - 0.5 * c.a) * (uP0.y + 1.0) + 0.5 * c.a + uP0.x * c.a;
    vec3 rgb = vec3(
      yuv.x + 1.13983 * yuv.z,
      yuv.x - 0.39465 * yuv.y - 0.58060 * yuv.z,
      yuv.x + 2.03211 * yuv.y
    );
    outColor = toPremul(vec4(clamp(rgb, 0.0, 1.0), c.a));
    return;
  }

  // 12: hueshift (hueDeg, 0, 0, 0)
  if (uEffectId == 12) {
    vec4 c = toStraight(texture(uTex, vUv));
    vec3 yuv = vec3(
      dot(c.rgb, vec3(0.299, 0.587, 0.114)),
      dot(c.rgb, vec3(-0.14713, -0.28886, 0.436)),
      dot(c.rgb, vec3(0.615, -0.51499, -0.10001))
    );
    float rad = radians(uP0.x);
    float cs = cos(rad), sn = sin(rad);
    vec2 uvRot = vec2(yuv.y * cs - yuv.z * sn, yuv.y * sn + yuv.z * cs);
    vec3 rgb = vec3(
      yuv.x + 1.13983 * uvRot.y,
      yuv.x - 0.39465 * uvRot.x - 0.58060 * uvRot.y,
      yuv.x + 2.03211 * uvRot.x
    );
    outColor = toPremul(vec4(clamp(rgb, 0.0, 1.0), c.a));
    return;
  }

  // 13: vignette (scale, strength, feather, roundness) + uP1(overlayRgb, tint) + uP2(punchout,0,0,0)
  if (uEffectId == 13) {
    vec2 st = layerNorm() - 0.5;
    st *= 2.0;
    st /= (uP0.x + uP0.z / 4.0);
    float n = uP0.w + 1.0;
    float d = pow(abs(st.x), n) + pow(abs(st.y), n);
    float p = smoothstep(1.0 - uP0.z, 1.0, d);
    vec4 straightColor = toStraight(texture(uTex, vUv));
    vec4 darkColor = straightColor;
    darkColor.rgb *= darkColor.rgb;
    darkColor.rgb = mix(darkColor.rgb, uP1.xyz * straightColor.a, uP1.w);
    vec4 result;
    if (uP2.x > 0.5) {
      result = mix(straightColor, vec4(0.0), p * uP0.y);
    } else {
      result = mix(straightColor, darkColor, p * uP0.y);
    }
    outColor = toPremul(result);
    return;
  }

  // 14: wipe2 (start, end, angleRad, feather)
  if (uEffectId == 14) {
    float adjFeather = uP0.w / 100.0;
    vec2 v = normalize(vec2(cos(uP0.z), -sin(uP0.z)));
    float proj = dot(layerNorm() - 0.5, v) + 0.5;
    float e0 = uP0.x - adjFeather;
    float p0 = abs(e0 - uP0.x) < 1e-6 ? step(e0, proj) : smoothstep(e0, uP0.x, proj);
    float e1 = uP0.y + adjFeather;
    float p1 = 1.0 - (abs(uP0.y - e1) < 1e-6 ? step(uP0.y, proj) : smoothstep(uP0.y, e1, proj));
    outColor = texture(uTex, vUv) * p0 * p1;
    return;
  }

  // 15: zoomblur3 (strength, 0, 0, 0)
  if (uEffectId == 15) {
    vec2 dir = vUv - 0.5;
    float str = clamp(uP0.x, 0.0, 1.5);
    vec4 acc = vec4(0.0);
    for (int i = 0; i < 8; i++) {
      float fi = float(i) / 7.0;
      vec2 suv = 0.5 + dir * (1.0 - fi * str * 0.55);
      acc += texture(uTex, clamp(suv, 0.0, 1.0));
    }
    outColor = acc / 8.0;
    return;
  }

  // 16: stretch2 (scale, angleRad, 0, 0) + uP2(contentOnly, 0, 0, 0)
  if (uEffectId == 16) {
    float sc = max(0.0001, uP0.x);
    float ang = uP0.y;
    float c = cos(ang), s = sin(ang);
    vec2 d = layerNorm() - 0.5;
    vec2 r = vec2(d.x * c + d.y * s, -d.x * s + d.y * c);
    r.x /= sc;
    vec2 sampleCoord = vec2(r.x * c - r.y * s, r.x * s + r.y * c) + 0.5;
    vec2 screen = layerToScreen(sampleCoord);
    vec4 texColor = texture(uTex, vUv);
    if (uP2.x > 0.5) {
      outColor = texture(uTex, clamp(screen, 0.0, 1.0)) * texColor.a;
    } else {
      outColor = texture(uTex, clamp(screen, 0.0, 1.0));
    }
    return;
  }

  // 17: lumakey3 (low, high, feather, invert) + uP1(weighted, 0, 0, 0)
  if (uEffectId == 17) {
    vec4 c = texture(uTex, vUv);
    vec4 straightColor = toStraight(c);
    vec3 weights = uP1.x > 0.5 ? vec3(0.2126, 0.7152, 0.0722) : vec3(0.3333, 0.3334, 0.3333);
    float luma = dot(straightColor.rgb, weights);
    float lowB = (uP0.x * (1.0 + uP0.z)) - 0.001;
    float lowA = lowB - max(uP0.z, 0.00001);
    float highA = (uP0.y * (1.0 + uP0.z) - uP0.z) + 0.001;
    float highB = highA + max(uP0.z, 0.00001);
    float lowBlend = smoothstep(lowA, lowB, luma);
    float highBlend = 1.0 - smoothstep(highA, highB, luma);
    float alpha = min(lowBlend, highBlend);
    if (uP0.w > 0.5) alpha = 1.0 - alpha;
    outColor = c * alpha;
    return;
  }

  // 18: swirl4 (strength, radius, aspect, 0)
  if (uEffectId == 18) {
    vec2 st = vUv - 0.5;
    float aspect = max(0.1, uP0.z);
    st.y *= aspect;
    float dist = length(st);
    float r = max(0.05, uP0.y);
    float factor = max(0.0, 1.0 - dist / r);
    float ang = factor * factor * uP0.x * 6.28318;
    float cs = cos(ang), sn = sin(ang);
    st = vec2(st.x * cs - st.y * sn, st.x * sn + st.y * cs);
    st.y /= aspect;
    outColor = texture(uTex, clamp(st + 0.5, 0.0, 1.0));
    return;
  }

  // 19: displacemap3 (offX, offY, invert, fromctr)
  // Samples background (uBgTex) displaced by current layer's luma (uTex)
  if (uEffectId == 19) {
    vec4 base = toStraight(texture(uTex, vUv));
    float luma = dot(base.rgb, vec3(0.299, 0.587, 0.114));
    float d = (luma - 0.5) * (uP0.z > 0.5 ? -1.0 : 1.0);
    vec2 disp;
    if (uP0.w > 0.5) {
      vec2 dir = normalize(vUv - 0.5 + vec2(0.0001));
      disp = dir * (uP0.x * 0.0025) * d;
    } else {
      disp = vec2(uP0.x, uP0.y) * d * 0.0025;
    }
    vec2 uv = clamp(vUv + disp, 0.0, 1.0);
    vec4 bg = texture(uBgTex, uv);
    outColor = vec4(bg.rgb * base.a, bg.a * base.a);
    return;
  }

  // 20: colorhot (hueDeg, satDelta, valDelta, tintAmount) + uP1(tintHueDeg, 0, 0, 0)
  if (uEffectId == 20) {
    vec4 c = texture(uTex, vUv);
    vec3 rgb = c.a > 0.001 ? c.rgb / c.a : c.rgb;
    rgb = clamp(hueShift(rgb, radians(uP0.x)), 0.0, 1.0);
    float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    rgb = mix(vec3(luma), rgb, clamp(1.0 + uP0.y, 0.0, 2.5));
    rgb = clamp(rgb + vec3(uP0.z), 0.0, 1.0);
    if (uP0.w > 0.001) {
      vec3 tintRgb = clamp(hueShift(vec3(1.0, 0.3, 0.2), radians(uP1.x)), 0.0, 1.0);
      rgb = mix(rgb, rgb * tintRgb * 1.4, clamp(uP0.w, 0.0, 1.0));
    }
    outColor = vec4(rgb * c.a, c.a);
    return;
  }

  // 21: chromakey / edgeglow / streaks / gradientoverlay2
  if (uEffectId == 21) {
    vec4 c = texture(uTex, vUv);
    vec2 d = uTexel * 2.0;
    vec4 gx = texture(uTex, vUv + vec2(d.x, 0.0)) - texture(uTex, vUv - vec2(d.x, 0.0));
    vec4 gy = texture(uTex, vUv + vec2(0.0, d.y)) - texture(uTex, vUv - vec2(0.0, d.y));
    float edge = length(gx.rgb) + length(gy.rgb);
    outColor = vec4(clamp(c.rgb + vec3(edge * uP0.x), 0.0, 1.0), c.a);
    return;
  }

  // 22: turbulentdisplace (posX, posY, intensity, scale) + uP1(evolution, stretch, seed, direction)
  if (uEffectId == 22) {
    float scl = max(1.0, uP0.w);
    vec2 p = vUv * (100.0 / scl) + vec2(uP1.z * 7.0, uP1.x);
    if (uP1.y > 0.001) p.y *= 1.0 + uP1.y * 5.0;
    float n1 = fbm(p, 2.0);
    float n2 = fbm(p + vec2(5.2, 1.3), 2.0);
    vec2 offs = vec2(n1 - 0.5, n2 - 0.5) * (uP0.z * 0.0025);
    if (uP1.w > 1.5) {
      offs = offs.yx;
    } else if (uP1.w > 0.5) {
      offs.y = 0.0;
    }
    offs += uP0.xy * 0.001;
    outColor = texture(uTex, clamp(vUv + offs, 0.0, 1.0));
    return;
  }

  // 23: pixelate2 (size, stretchX, stretchY, angleRad) + uP1(vignette, threshold, saturation, 0)
  if (uEffectId == 23) {
    float size = max(1.0, uP0.x);
    vec2 stretch = vec2(max(0.01, uP0.y), max(0.01, uP0.z));
    float ang = uP0.w;
    float c = cos(ang);
    float s = sin(ang);
    vec2 uv = vUv - 0.5;
    uv = vec2(uv.x * c + uv.y * s, -uv.x * s + uv.y * c);
    vec2 res = 1.0 / max(uTexel, vec2(1e-6));
    vec2 blocks = max(vec2(1.0), res / (vec2(size) * stretch));
    uv = (floor(uv * blocks + 0.5)) / blocks;
    uv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + 0.5;
    vec4 col = texture(uTex, clamp(uv, 0.0, 1.0));
    vec3 rgb = col.a > 0.001 ? col.rgb / col.a : col.rgb;
    if (uP1.y > 0.001) {
      float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
      rgb = luma > uP1.y ? vec3(1.0) : vec3(0.0);
    }
    if (abs(uP1.z) > 0.001) {
      float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
      rgb = mix(vec3(luma), rgb, clamp(1.0 + uP1.z, 0.0, 2.5));
    }
    if (uP1.x > 0.001) {
      float d = length(vUv - 0.5) * 1.4142;
      rgb *= 1.0 - smoothstep(0.55, 1.0, d) * clamp(uP1.x, 0.0, 1.0);
    }
    outColor = vec4(clamp(rgb, 0.0, 1.0) * col.a, col.a);
    return;
  }

  // 25: displacemaprad (offsAngleRad, offsRadius, typeX, typeY) + uP1(edges, fromctr, invert, 0)
  if (uEffectId == 25) {
    vec2 d = vUv - 0.5;
    float r = length(d);
    float a = atan(d.y, d.x);
    vec2 dir = vec2(cos(a + uP0.x), sin(a + uP0.x));
    float amt = uP0.y * (uP1.y > 0.5 ? r : 1.0) * 0.005;
    if (uP1.z > 0.5) amt = -amt;
    vec2 uv = vUv + dir * amt;
    if (uP1.x > 0.5) uv = clamp(uv, 0.0, 1.0);
    outColor = texture(uTex, uv);
    return;
  }

  // 26: spinblur2 (angleRad, 0, 0, 0)
  if (uEffectId == 26) {
    float ang = uP0.x;
    vec4 acc = vec4(0.0);
    float wsum = 0.0;
    for (int i = 0; i < 12; i++) {
      float f = float(i) / 11.0 - 0.5;
      float a = ang * f;
      float c = cos(a);
      float s = sin(a);
      vec2 d = vUv - 0.5;
      vec2 uv = vec2(d.x * c - d.y * s, d.x * s + d.y * c) + 0.5;
      float w = 1.0 - abs(f) * 0.5;
      acc += texture(uTex, clamp(uv, 0.0, 1.0)) * w;
      wsum += w;
    }
    outColor = acc / max(wsum, 0.001);
    return;
  }

  // 27: fractalwarp4 (mag, intensity, octaves, scale) + uP1(parX, parY, seed, 0)
  if (uEffectId == 27) {
    float oct = max(1.0, uP0.z);
    float scl = max(0.05, uP0.w);
    vec2 p = vUv * scl * 6.0 + uP1.xy + uP1.z;
    float n1 = fbm(p, oct);
    float n2 = fbm(p + vec2(13.7, 7.1), oct);
    vec2 offs = vec2(n1 - 0.5, n2 - 0.5) * (uP0.x * 0.01 * uP0.y);
    outColor = texture(uTex, clamp(vUv + offs, 0.0, 1.0));
    return;
  }

  // 28: colorize (tintR, tintG, tintB, 0)
  if (uEffectId == 28) {
    vec4 c = texture(uTex, vUv);
    vec3 rgb = c.a > 0.001 ? c.rgb / c.a : c.rgb;
    float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 tint = uP0.xyz;
    if (max(abs(tint.r), max(abs(tint.g), abs(tint.b))) > 1.5) {
      // AM stores this tint as hue degrees plus two small factors.
      float h = radians(tint.x);
      tint = vec3(
        0.5 + 0.5 * cos(h),
        0.5 + 0.5 * cos(h - 2.0944),
        0.5 + 0.5 * cos(h + 2.0944)
      );
    }
    tint = clamp(tint, 0.0, 1.0);
    vec3 tinted = tint * (0.35 + luma * 1.3);
    outColor = vec4(mix(rgb, tinted, 0.75) * c.a, c.a);
    return;
  }

  // 29: lensblur2 (strength, radius, 0, 0)
  if (uEffectId == 29) {
    float strength = clamp(uP0.x, 0.0, 2.0);
    float radius = max(0.0, uP0.y);
    vec4 acc = texture(uTex, vUv);
    float wsum = 1.0;
    for (int i = 0; i < 16; i++) {
      float fi = (float(i) + 0.5) / 16.0;
      float a = fi * 6.28318;
      float rr = sqrt(fi) * radius * 0.12;
      vec2 offs = vec2(cos(a), sin(a)) * rr;
      acc += texture(uTex, clamp(vUv + offs, 0.0, 1.0));
      wsum += 1.0;
    }
    vec4 blurred = acc / wsum;
    outColor = mix(texture(uTex, vUv), blurred, strength);
    return;
  }

  // 30: fourcolorgradient (offset1/2 di uP0.xy/zw, offset3/4 di uP1.xy/zw,
  //     blend uP2.x, alpha uP2.y, blendMode uP2.z) + warna di uP3..uP6
  if (uEffectId == 30) {
    vec4 texColor = toStraight(texture(uTex, vUv));
    vec2 st = layerNorm();
    st.y = 1.0 - st.y; // AM memakai koordinat layer y-ke-bawah
    float blendAmt = max(0.05, uP2.x);
    float t1 = length(st - vec2(uP0.x, -uP0.y) / 500.0);
    float t2 = length(st - vec2(uP0.z, -uP0.w) / 500.0);
    float t3 = length(st - vec2(uP1.x, -uP1.y) / 500.0);
    float t4 = length(st - vec2(uP1.z, -uP1.w) / 500.0);
    float sw1 = smoothstep(0.0, 1.0, clamp(1.0 - t1, 0.0, 1.0));
    float sw2 = smoothstep(0.0, 1.0, clamp(1.0 - t2, 0.0, 1.0));
    float sw3 = smoothstep(0.0, 1.0, clamp(1.0 - t3, 0.0, 1.0));
    float sw4 = smoothstep(0.0, 1.0, clamp(1.0 - t4, 0.0, 1.0));
    float w1 = pow(max(sw1, 1e-4), 1.0 / blendAmt);
    float w2 = pow(max(sw2, 1e-4), 1.0 / blendAmt);
    float w3 = pow(max(sw3, 1e-4), 1.0 / blendAmt);
    float w4 = pow(max(sw4, 1e-4), 1.0 / blendAmt);
    vec4 color = (uP3 * w1 + uP4 * w2 + uP5 * w3 + uP6 * w4) / max(w1 + w2 + w3 + w4, 1e-4);
    color.a = 1.0;
    int bm = int(uP2.z + 0.5);
    vec4 result;
    if (bm == 1) {
      result = vec4((texColor.rgb / max(texColor.a, 1e-4)) * color.rgb, 1.0) * texColor.a;
    } else if (bm == 2) {
      result = vec4(1.0 - ((1.0 - texColor.rgb / max(texColor.a, 1e-4)) * (1.0 - color.rgb)), 1.0) * texColor.a;
    } else {
      result = vec4(color.rgb, 1.0) * texColor.a;
    }
    outColor = toPremul(mix(texColor, result, clamp(uP2.y, 0.0, 1.0)));
    return;
  }

  // 31: replacecolor (oldR,oldG,oldB,oldA di uP0; newR,newG,newB,newA di uP1;
  //     threshold, feather, alpha, lockLuminance di uP2)
  if (uEffectId == 31) {
    vec4 texColor = toStraight(texture(uTex, vUv));
    vec3 srcColor = texColor.a > 0.0001 ? texColor.rgb / texColor.a : texColor.rgb;
    mat3 rgb2yuv = mat3(
      0.299, 0.587, 0.114,
      -0.14713, -0.28886, 0.436,
      0.615, -0.51499, -0.10001
    );
    mat3 yuv2rgb = mat3(
      1.0, 0.0, 1.13983,
      1.0, -0.39465, -0.58060,
      1.0, 2.03211, 0.0
    );
    vec3 oldColorYUV = uP0.rgb * rgb2yuv;
    vec3 srcColorYUV = srcColor * rgb2yuv;
    vec3 diffYUV = abs(oldColorYUV - srcColorYUV);
    diffYUV.yz *= 4.0;
    diffYUV.x *= 0.5;
    float diff = length(diffYUV);
    float thr = uP2.x;
    float fth = max(uP2.y, 0.0005);
    float lo = max(thr - fth, 0.0);
    float hi = min(thr + fth, 4.0);
    float p = smoothstep(hi, min(lo, hi - 0.0005), diff);
    vec3 newColorAdjRGB = uP1.a > 0.0001 ? uP1.rgb / uP1.a : uP1.rgb;
    if (uP2.w > 0.5) {
      vec3 newColorAdjYUV = newColorAdjRGB * rgb2yuv;
      newColorAdjYUV.x = srcColorYUV.x;
      newColorAdjRGB = newColorAdjYUV * yuv2rgb;
    } else {
      newColorAdjRGB = srcColor - (uP0.rgb / max(uP0.a, 0.0001)) + newColorAdjRGB;
    }
    vec4 replaced = vec4(mix(srcColor, newColorAdjRGB, p), 1.0) * texColor.a;
    outColor = toPremul(mix(texColor, replaced, uP1.a * uP2.z));
    return;
  }

  // 32: lineblur velocity (dirX, dirY, radiusPx, 0)
  if (uEffectId == 32) {
    vec2 dir = uP0.xy;
    float radius = max(0.0, uP0.z);
    int n = int(clamp(radius * 0.5, 2.0, 32.0));
    vec4 acc = vec4(0.0);
    float wsum = 0.0;
    for (int i = 0; i < 32; i++) {
      if (i >= n) break;
      float f = float(i) / float(max(n - 1, 1)) - 0.5;
      float w = 1.0 - abs(f);
      vec2 uv = vUv + dir * (radius * f) * uTexel;
      acc += texture(uTex, clamp(uv, 0.0, 1.0)) * w;
      wsum += w;
    }
    outColor = acc / max(wsum, 0.0001);
    return;
  }

  // 33: gradientoverlay2 (angleRad, offX, offY, scale) + uP1(alpha, gradType, blendMode, 0)
  //     + uP2 color1, uP3 color2
  if (uEffectId == 33) {
    vec4 texColor = toStraight(texture(uTex, vUv));
    float a = uP0.x;
    float c = cos(a), s = sin(a);
    vec2 st = layerNorm();
    st.y = 1.0 - st.y;
    st -= 0.5;
    st -= vec2(uP0.y, -uP0.z) / 500.0;
    st /= max(0.01, uP0.w);
    st = vec2(st.x * s - st.y * c, st.x * c + st.y * s);
    st += 0.5;
    int gt = int(uP1.y + 0.5);
    float t;
    if (gt == 1) {
      t = length(st - 0.5) * 2.0;
    } else if (gt == 2) {
      vec2 xy = st - 0.5;
      float aa = atan(xy.x, xy.y);
      float bb = atan(0.0, 1.0);
      t = mod((aa - bb) + 6.28, 6.28) / 6.28;
    } else {
      t = st.x;
    }
    t = clamp(t, 0.0, 1.0);
    vec4 color = mix(uP2, uP3, t);
    int bm = int(uP1.z + 0.5);
    vec4 result;
    if (bm == 1) {
      result = vec4((texColor.rgb / max(texColor.a, 1e-4)) * color.rgb, 1.0) * texColor.a;
    } else if (bm == 2) {
      result = vec4(1.0 - ((1.0 - texColor.rgb / max(texColor.a, 1e-4)) * (1.0 - color.rgb)), 1.0) * texColor.a;
    } else {
      result = vec4(color.rgb, 1.0) * texColor.a;
    }
    outColor = toPremul(mix(texColor, result, uP1.x * color.a));
    return;
  }

  // 34: glowscan (threshold, radius, power, blend) + uP1(fill, alpha, 0, 0) + uP2 fillColor
  //     uTex = hblur, uBgTex = inputImg
  if (uEffectId == 34) {
    vec4 baseColor = toStraight(texture(uTex, vUv));
    vec4 mainColor = toStraight(texture(uBgTex, vUv)) * uP1.x;
    float luma = dot(baseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    float threshold = uP0.x;
    float radius = max(0.0, uP0.y);
    float power = max(0.0, uP0.z);
    float blend = clamp(uP0.w, 0.0, 1.0);
    float adjThreshold = threshold * (1.0 + radius) - radius;
    if (radius > 0.0001 && luma >= adjThreshold && luma <= adjThreshold + radius) {
      float halfRadius = max(radius * 0.5, 0.0001);
      float linearPos = abs((luma - adjThreshold - halfRadius) / halfRadius);
      vec4 mixCol = max(vec4(0.0), mix(baseColor, uP2 * luma, blend * 0.99));
      vec4 expVal = max(vec4(0.0001), vec4(power) * (linearPos * linearPos));
      vec4 glow = pow(mixCol, expVal);
      mainColor = mix(mainColor, baseColor + glow, clamp(uP1.y, 0.0, 1.0));
    }
    outColor = toPremul(clamp(mainColor, 0.0, 1.0));
    return;
  }

  // 35: drawing.progress (startFrac, endFrac, 0, 0)
  if (uEffectId == 35) {
    vec4 texColor = texture(uTex, vUv);
    vec2 d = layerNorm() - 0.5;
    float p = mod(atan(d.x, -d.y) + 6.2831853, 6.2831853) / 6.2831853;
    float lo = min(uP0.x, uP0.y);
    float hi = max(uP0.x, uP0.y);
    if (p < lo || p > hi) {
      outColor = vec4(0.0);
      return;
    }
    outColor = texColor;
    return;
  }

  outColor = texture(uTex, vUv);
}`;

function mat3Identity(): number[] {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

function mat3Mul(a: number[], b: number[]): number[] {
  return [
    a[0] * b[0] + a[3] * b[1] + a[6] * b[2],
    a[1] * b[0] + a[4] * b[1] + a[7] * b[2],
    a[2] * b[0] + a[5] * b[1] + a[8] * b[2],
    a[0] * b[3] + a[3] * b[4] + a[6] * b[5],
    a[1] * b[3] + a[4] * b[4] + a[7] * b[5],
    a[2] * b[3] + a[5] * b[4] + a[8] * b[5],
    a[0] * b[6] + a[3] * b[7] + a[6] * b[8],
    a[1] * b[6] + a[4] * b[7] + a[7] * b[8],
    a[2] * b[6] + a[5] * b[7] + a[8] * b[8],
  ];
}

function mat3Invert(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-8) return mat3Identity();
  const inv = 1 / det;
  return [
    A * inv, (c * h - b * i) * inv, (b * f - c * e) * inv,
    B * inv, (a * i - c * g) * inv, (c * d - a * f) * inv,
    C * inv, (b * g - a * h) * inv, (a * e - b * d) * inv,
  ];
}

function mat3Transform(
  tx: number,
  ty: number,
  rotDeg: number,
  sx: number,
  sy: number,
  px: number,
  py: number,
  skewX = 0,
  skewY = 0,
  orientationDeg = 0,
  size = 1,
): number[] {
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const orad = (orientationDeg * Math.PI) / 180;
  const oc = Math.cos(orad);
  const os = Math.sin(orad);
  // Urutan dari Transform.getOptiMatrix() di APK:
  // T(location) * T(pivot) * R(rotation) * S(scale) * Skew * T(-pivot)
  // * R(orientation) * S(size)
  const translate = [1, 0, 0, 0, 1, 0, tx, ty, 1];
  const pivot = [1, 0, 0, 0, 1, 0, px, py, 1];
  const rot = [c, s, 0, -s, c, 0, 0, 0, 1];
  const scale = [sx, 0, 0, 0, sy, 0, 0, 0, 1];
  // Android preSkew(kx, ky) = [[1, kx], [ky, 1]]; AM memanggil (skew.y, skew.x).
  const skew = [1, skewX, 0, skewY, 1, 0, 0, 0, 1];
  const pivotBack = [1, 0, 0, 0, 1, 0, -px, -py, 1];
  const orient = [oc, os, 0, -os, oc, 0, 0, 0, 1];
  const sizeScale = [size, 0, 0, 0, size, 0, 0, 0, 1];
  return mat3Mul(
    translate,
    mat3Mul(
      pivot,
      mat3Mul(
        rot,
        mat3Mul(
          scale,
          mat3Mul(skew, mat3Mul(pivotBack, mat3Mul(orient, sizeScale))),
        ),
      ),
    ),
  );
}

function triangle(x: number): number {
  const f = ((x % 1) + 1) % 1;
  return 1 - 4 * Math.abs(f - 0.5);
}

function blendModeToInt(mode: AmBlendMode): number {
  switch (mode) {
    case "mask":
      return 9;
    case "screen":
      return 1;
    case "linear-dodge":
    case "color-dodge":
      return 2;
    case "multiply":
    case "linear-burn":
      return 3;
    case "overlay":
    case "soft-light":
      return 4;
    case "lighten":
    case "lighter-color":
      return 5;
    case "darken":
    case "darker-color":
      return 6;
    case "subtract":
      return 7;
    case "exclude":
    case "diff":
      return 8;
    default:
      return 0;
  }
}

export class AmWebGLRenderer {
  private gl: WebGL2RenderingContext;
  private width: number;
  private height: number;
  private quadVao!: WebGLVertexArrayObject;
  private quadBuf!: WebGLBuffer;
  private layerProg!: WebGLProgram;
  private compositeProg!: WebGLProgram;
  private effectProg!: WebGLProgram;
  private fboScene!: FboTarget;
  private fboLayerA!: FboTarget;
  private fboLayerB!: FboTarget;
  private fboComposite!: FboTarget;
  private fboEffectScratch!: FboTarget;
  private slotTextures = new Map<string, { tex: WebGLTexture; src: SlotMediaSource; lastVideoTime?: number }>();
  private placeholderTextures = new Map<string, WebGLTexture>();
  private textTextures = new Map<string, { tex: WebGLTexture; width: number; height: number }>();
  private dynamicTextTextures = new Map<string, { tex: WebGLTexture; canvas: HTMLCanvasElement; width: number; height: number }>();
  private shapeStrokeTextures = new Map<string, { tex: WebGLTexture; width: number; height: number }>();
  private embedFbos = new Map<string, FboTarget>();
  private disposed = false;
  /** true di antara event webglcontextlost dan webglcontextrestored. */
  private contextLost = false;
  private handleContextLost = (event: Event) => {
    // preventDefault wajib: tanpa itu browser tidak pernah mengirim event restored.
    event.preventDefault();
    this.contextLost = true;
    this.uniformCache.clear();
  };
  private handleContextRestored = () => {
    this.contextLost = false;
    try {
      this.rebuildAfterContextRestore();
    } catch {
      /* biarkan frame berikutnya mencoba lagi */
    }
  };
  // Lokasi uniform di-cache per program: getUniformLocation tiap frame itu mahal
  // dan bikin GC jalan terus di Android.
  private uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  // Layer transform for the effect currently being run, so shaders can use
  // AM's acLayerNorm / acLayerToScreen coordinates instead of raw screen UV.
  private effectLayerMat: number[] = mat3Identity();
  private effectLayerInv: number[] = mat3Identity();

  private uLoc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    let map = this.uniformCache.get(prog);
    if (!map) {
      map = new Map();
      this.uniformCache.set(prog, map);
    }
    if (map.has(name)) return map.get(name) ?? null;
    const loc = this.gl.getUniformLocation(prog, name);
    map.set(name, loc);
    return loc;
  }

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    this.width = width;
    this.height = height;
    canvas.width = width;
    canvas.height = height;

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error("WebGL2 tidak tersedia di browser ini");
    }
    this.gl = gl;
    this.initGlResources();

    canvas.addEventListener("webglcontextlost", this.handleContextLost, false);
    canvas.addEventListener("webglcontextrestored", this.handleContextRestored, false);
  }

  /** Semua resource GPU di sini. Dipanggil ulang setelah context restored. */
  private initGlResources() {
    const gl = this.gl;
    this.layerProg = this.compileProgram(LAYER_VS, LAYER_FS);
    this.compositeProg = this.compileProgram(QUAD_VS, COMPOSITE_FS);
    this.effectProg = this.compileProgram(QUAD_VS, EFFECT_FS);

    this.quadVao = gl.createVertexArray()!;
    this.quadBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, 1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null);

    this.fboScene = this.createFbo(this.width, this.height);
    this.fboLayerA = this.createFbo(this.width, this.height);
    this.fboLayerB = this.createFbo(this.width, this.height);
    this.fboComposite = this.createFbo(this.width, this.height);
    this.fboEffectScratch = this.createFbo(this.width, this.height);
  }

  /**
   * Setelah WebGL context hilang (umum di Android Chrome saat VRAM penuh),
   * semua handle GPU lama tidak valid. Buat ulang semuanya dari sumber JS
   * yang masih kita pegang.
   */
  private rebuildAfterContextRestore() {
    const gl = this.gl;
    this.uniformCache.clear();
    for (const [, fbo] of this.embedFbos) this.deleteFbo(fbo);
    this.embedFbos.clear();
    this.textTextures.clear();
    this.dynamicTextTextures.clear();
    this.shapeStrokeTextures.clear();
    this.placeholderTextures.clear();

    this.initGlResources();

    for (const [, entry] of this.slotTextures) {
      entry.tex = this.uploadSlotTexture(entry.src);
      entry.lastVideoTime = undefined;
    }
  }

  public resize(width: number, height: number) {
    if (this.disposed) return;
    if (this.width === width && this.height === height) return;
    this.width = width;
    this.height = height;
    const gl = this.gl;
    gl.canvas.width = width;
    gl.canvas.height = height;
    this.deleteFbo(this.fboScene);
    this.deleteFbo(this.fboLayerA);
    this.deleteFbo(this.fboLayerB);
    this.deleteFbo(this.fboComposite);
    this.deleteFbo(this.fboEffectScratch);
    this.fboScene = this.createFbo(width, height);
    this.fboLayerA = this.createFbo(width, height);
    this.fboLayerB = this.createFbo(width, height);
    this.fboComposite = this.createFbo(width, height);
    this.fboEffectScratch = this.createFbo(width, height);
  }

  private uploadSlotTexture(src: SlotMediaSource): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src.element);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    return tex;
  }

  public setSlotMedia(slotId: string, src: SlotMediaSource) {
    if (this.disposed) return;
    const existing = this.slotTextures.get(slotId);
    if (existing) this.gl.deleteTexture(existing.tex);
    this.slotTextures.set(slotId, { tex: this.uploadSlotTexture(src), src });
  }

  public async seekVideos(timeMs: number): Promise<void> {
    const targetSec = Math.max(0, timeMs / 1000);
    const promises: Promise<void>[] = [];
    for (const [, entry] of this.slotTextures) {
      if (entry.src.kind !== "video") continue;
      const vid = entry.src.element as HTMLVideoElement;
      if (!Number.isFinite(vid.duration) || vid.duration <= 0) continue;
      const wrapped = targetSec % vid.duration;
      if (Math.abs(vid.currentTime - wrapped) < 0.01) continue;
      promises.push(
        new Promise((resolve) => {
          const onSeeked = () => {
            vid.removeEventListener("seeked", onSeeked);
            resolve();
          };
          vid.addEventListener("seeked", onSeeked, { once: true });
          vid.currentTime = wrapped;
          setTimeout(resolve, 120);
        }),
      );
    }
    if (promises.length > 0) await Promise.all(promises);
  }

  public syncVideosLive(timeMs: number, playing: boolean) {
    const targetSec = Math.max(0, timeMs / 1000);
    for (const [, entry] of this.slotTextures) {
      if (entry.src.kind !== "video") continue;
      const vid = entry.src.element as HTMLVideoElement;
      if (!Number.isFinite(vid.duration) || vid.duration <= 0) continue;
      if (playing) {
        if (vid.paused) {
          vid.currentTime = targetSec % vid.duration;
          void vid.play().catch(() => {});
        }
      } else {
        if (!vid.paused) vid.pause();
        const wrapped = targetSec % vid.duration;
        if (Math.abs(vid.currentTime - wrapped) > 0.04) {
          vid.currentTime = wrapped;
        }
      }
    }
  }

  public render(project: AmParsedProject, timeMs: number) {
    if (this.disposed || this.contextLost) return;
    const gl = this.gl;
    // Update video textures before drawing
    for (const [, entry] of this.slotTextures) {
      if (entry.src.kind === "video") {
        const vid = entry.src.element as HTMLVideoElement;
        // Upload hanya saat frame video benar-benar berganti.
        if (vid.readyState >= 2 && entry.lastVideoTime !== vid.currentTime) {
          entry.lastVideoTime = vid.currentTime;
          gl.bindTexture(gl.TEXTURE_2D, entry.tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, vid);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        }
      }
    }

    this.renderSceneToFbo(project.scene, timeMs, this.fboScene);

    // Blit fboScene to default framebuffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.effectProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboScene.tex);
    gl.uniform1i(this.uLoc(this.effectProg, "uTex"), 0);
    gl.uniform1i(this.uLoc(this.effectProg, "uEffectId"), 0);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private renderSceneToFbo(scene: AmScene, timeMs: number, targetFbo: FboTarget) {
    const gl = this.gl;
    const bg = scene.bgColor;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo);
    gl.viewport(0, 0, targetFbo.width, targetFbo.height);
    gl.clearColor(bg[0], bg[1], bg[2], bg[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const byId = new Map<string, AmLayer>();
    for (const l of scene.layers) byId.set(l.id, l);

    const scaleX = targetFbo.width / scene.width;
    const scaleY = targetFbo.height / scene.height;

    const evalLayerMatrix = (
      layer: AmLayer,
      tMs: number,
      visited = new Set<string>(),
    ): { mat: number[]; opacity: number } => {
      if (visited.has(layer.id)) return { mat: mat3Identity(), opacity: 1 };
      visited.add(layer.id);
      const dur = Math.max(1, layer.endTime - layer.startTime);
      const normT = (tMs - layer.startTime) / dur;
      const loc = evaluateVecProp(layer.transform.location, normT);
      const sc = evaluateVecProp(layer.transform.scale, normT);
      let rot = evaluateNumberProp(layer.transform.rotation, normT);
      let op = evaluateNumberProp(layer.transform.opacity, normT);
      const piv = evaluateVecProp(layer.transform.pivot, normT);
      const skew = evaluateVecProp(layer.transform.skew, normT);

      let tx = loc[0] ?? scene.width / 2;
      let ty = loc[1] ?? scene.height / 2;
      let sx = sc[0] ?? 1;
      let sy = sc[1] ?? 1;

      // Apply transform-stage effects using scene-global time for continuous phase
      const tSec = tMs / 1000;
      for (const eff of layer.effects) {
        if (eff.hidden) continue;
        if (eff.id === "com.alightcreative.effects.oscillate3") {
          const dir = Math.round(evaluateAnyProp(eff.props.direction, normT, 0));
          const freqAccum = integrateNumberProp(eff.props.freq as never, tMs, layer.startTime, layer.endTime, 2);
          const mag = evaluateAnyProp(eff.props.mag, normT, 25);
          const angle = (evaluateAnyProp(eff.props.angle, normT, 45) * Math.PI) / 180;
          const phase = evaluateAnyProp(eff.props.phase, normT, 0);
          const waveType = evaluateAnyProp(eff.props.type, normT, 0);
          const dx = Math.sin((90 * Math.PI) / 180 - angle);
          const dy = Math.cos((90 * Math.PI) / 180 - angle);
          const arg = freqAccum * 2 + phase * 2;
          const wave = waveType >= 0.5 ? triangle(arg / 2 + phase) : Math.sin(arg * Math.PI);
          if (dir === 1) {
            const zScale = 1 / Math.max(0.15, 1 - (mag * wave) / 1000);
            sx *= zScale;
            sy *= zScale;
          } else if (dir === 2) {
            tx += dx * mag * wave;
            ty += dy * mag * wave;
            const arg2 = freqAccum * 2 + (phase + 0.25) * 2;
            const wave2 = waveType >= 0.5 ? triangle(arg2 / 2 + phase + 0.125) : Math.sin(arg2 * Math.PI);
            const zScale = 1 / Math.max(0.15, 1 - (mag * wave2) / 1000);
            sx *= zScale;
            sy *= zScale;
          } else {
            tx += dx * mag * wave;
            ty += dy * mag * wave;
          }
        } else if (eff.id === "com.alightcreative.effects.oscillate") {
          const freqAccum = integrateNumberProp(eff.props.freq as never, tMs, layer.startTime, layer.endTime, 1);
          const mag = evaluateAnyProp(eff.props.mag, normT, 0);
          const angle = (evaluateAnyProp(eff.props.angle, normT, 0) * Math.PI) / 180;
          const waveType = evaluateAnyProp(eff.props.type, normT, 0);
          const wave = waveType >= 0.5 ? triangle(freqAccum / 2) : Math.sin(freqAccum * Math.PI);
          tx += Math.sin(angle) * mag * wave;
          ty += Math.cos(angle) * mag * wave;
        } else if (eff.id === "com.alightcreative.effects.shake2") {
          const mag = evaluateAnyProp(eff.props.mag, normT, 50);
          const freqAccum = integrateNumberProp(eff.props.freq as never, tMs, layer.startTime, layer.endTime, 2);
          const angle = (evaluateAnyProp(eff.props.angle, normT, 45) * Math.PI) / 180;
          const seed = evaluateAnyProp(eff.props.seed, normT, 0);
          const evolution = evaluateAnyProp(eff.props.evolution, normT, 0) + freqAccum;
          const slack = evaluateAnyProp(eff.props.slack, normT, 0.25);
          const zshake = evaluateAnyProp(eff.props.zshake, normT, 0);
          const dx = simplexNoise3(evolution, seed * 49235.319798, 0) * mag;
          const dy = simplexNoise3(evolution + 7468.329, seed * 19337.940385, 0) * mag * slack;
          const dz = simplexNoise3(evolution + 14192.277, seed * 71401.168533, 0) * zshake;
          const ca = Math.cos(angle);
          const sa = Math.sin(angle);
          tx += dx * ca - dy * sa;
          ty += dx * sa + dy * ca;
          void dz;
        } else if (eff.id === "com.alightcreative.effects.swing2") {
          const a1 = evaluateAnyProp(eff.props.a1, normT, -30);
          const a2 = evaluateAnyProp(eff.props.a2, normT, 30);
          const freqAccum = integrateNumberProp(eff.props.freq as never, tMs, layer.startTime, layer.endTime, 2);
          const phase = evaluateAnyProp(eff.props.phase, normT, 0);
          const waveType = evaluateAnyProp(eff.props.type, normT, 0);
          const arg = freqAccum + phase;
          const m = waveType >= 0.5 ? triangle(arg / 2) : Math.sin(arg * Math.PI);
          rot += (a2 - a1) * ((m + 1) / 2) + a1;
        } else if (eff.id === "com.alightcreative.effects.swing") {
          const a1 = evaluateAnyProp(eff.props.a1, normT, -30);
          const a2 = evaluateAnyProp(eff.props.a2, normT, 30);
          const freqAccum = integrateNumberProp(eff.props.freq as never, tMs, layer.startTime, layer.endTime, 2);
          const phase = evaluateAnyProp(eff.props.phase, normT, 0);
          const waveType = evaluateAnyProp(eff.props.type, normT, 0);
          const arg = freqAccum + phase;
          const m = waveType >= 0.5 ? triangle(arg / 2) : Math.sin(arg * Math.PI);
          rot += (a2 - a1) * ((m + 1) / 2) + a1;
        } else if (eff.id === "com.alightcreative.effects.transform") {
          const off = eff.props.offset ? evaluateVecProp(eff.props.offset as never, normT) : [0, 0];
          const esc = evaluateAnyProp(eff.props.scale, normT, 1);
          const eang = evaluateAnyProp(eff.props.angle, normT, 0);
          tx += off[0] || 0;
          ty += off[1] || 0;
          sx *= esc;
          sy *= esc;
          rot += eang;
        } else if (eff.id === "com.alightcreative.effects.fade") {
          const inT = evaluateAnyProp(eff.props.inTime, normT, 0);
          const outT = evaluateAnyProp(eff.props.outTime, normT, 0);
          const elapsedSec = (tMs - layer.startTime) / 1000;
          const remainSec = (layer.endTime - tMs) / 1000;
          if (inT > 0.001 && elapsedSec < inT) op *= Math.max(0, elapsedSec / inT);
          if (outT > 0.001 && remainSec < outT) op *= Math.max(0, remainSec / outT);
        } else if (eff.id === "com.alightcreative.effects.blink2") {
          const freq = evaluateAnyProp(eff.props.freq, normT, 8);
          const wave = Math.sin(tSec * freq * Math.PI * 2);
          op *= wave >= 0 ? 1 : 0.08;
        } else if (eff.id === "com.alightcreative.effects.flip3") {
          const angle = evaluateAnyProp(eff.props.angle, normT, 0);
          const c = Math.cos((angle * Math.PI) / 180);
          sx *= c;
        } else if (eff.id === "com.alightcreative.effects.pulsate2") {
          const minS = evaluateAnyProp(eff.props.minsize, normT, 0.9);
          const maxS = evaluateAnyProp(eff.props.maxsize, normT, 1.1);
          const freqAccum = integrateNumberProp(eff.props.freq as never, tMs, layer.startTime, layer.endTime, 2);
          const phase = evaluateAnyProp(eff.props.phase, normT, 0);
          const waveType = evaluateAnyProp(eff.props.type, normT, 0);
          const arg = freqAccum + phase;
          const m = waveType >= 0.5 ? triangle(arg / 2) : Math.sin(arg * Math.PI);
          const ps = (maxS - minS) * ((m + 1) / 2) + minS;
          sx *= ps;
          sy *= ps;
        } else if (eff.id === "com.alightcreative.effects.spin") {
          const rpmAccum = integrateNumberProp(eff.props.rpm as never, tMs, layer.startTime, layer.endTime, 0);
          rot += rpmAccum * 6.0;
        } else if (eff.id === "com.alightcreative.effects.randomdisplace") {
          const mag = evaluateAnyProp(eff.props.mag, normT, 50);
          const evo = evaluateAnyProp(eff.props.evolution, normT, 0);
          const seed = evaluateAnyProp(eff.props.seed, normT, 0);
          const scatter = evaluateAnyProp(eff.props.scatter, normT, 0.5);
          const dx = simplexNoise3(
            (tx * scatter) / 50 + seed * 54623.245,
            (ty * scatter) / 500,
            evo + seed * 49235.319798,
          );
          const dy = simplexNoise3(
            (tx * scatter) / 50,
            (ty * scatter) / 500 + seed * 8723.5647,
            evo + 7468.329 + seed * 19337.940385,
          );
          tx += dx * mag;
          ty += dy * mag;
        }
      }

      const localMat = mat3Transform(
        tx,
        ty,
        rot,
        sx,
        sy,
        piv[0] || 0,
        piv[1] || 0,
        skew[0] || 0,
        skew[1] || 0,
      );
      if (layer.parent && byId.has(layer.parent)) {
        const p = evalLayerMatrix(byId.get(layer.parent)!, tMs, visited);
        return { mat: mat3Mul(p.mat, localMat), opacity: op * p.opacity };
      }
      return { mat: localMat, opacity: op };
    };

    // Alight Motion renders layers bottom-to-top in XML document order (later layers on top)
    for (const layer of scene.layers) {
      if (layer.hidden || layer.kind === "nullobj") continue;
      if (timeMs < layer.startTime || timeMs > layer.endTime) continue;

      const dur = Math.max(1, layer.endTime - layer.startTime);
      const normT = (timeMs - layer.startTime) / dur;
      const { mat, opacity } = evalLayerMatrix(layer, timeMs);
      if (opacity <= 0.001) continue;

      const hasLift = layer.effects.some((e) => !e.hidden && e.id === "com.alightcreative.effects.lift");
      const hasShaderEffects = layer.effects.some((e) => !e.hidden && this.isShaderEffect(e.id));

      // Draw layer into fboLayerA
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboLayerA.fbo);
      gl.viewport(0, 0, this.fboLayerA.width, this.fboLayerA.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      // A lift (Copy Background) layer samples what is already behind it, but
      // still goes through the layer's own shape/transform/opacity.
      this.drawLayerGeometry(
        layer,
        normT,
        timeMs,
        mat,
        opacity,
        scaleX,
        scaleY,
        targetFbo.width,
        targetFbo.height,
        hasLift ? targetFbo.tex : null,
      );

      let curSrc = this.fboLayerA;
      let curDst = this.fboLayerB;

      // Compute instantaneous screen-space velocity for velocity-driven motion blur
      const prevT = Math.max(layer.startTime, timeMs - 16);
      const prevM = evalLayerMatrix(layer, prevT);
      const curSc = Math.hypot(mat[0], mat[1]);
      const prevSc = Math.hypot(prevM.mat[0], prevM.mat[1]);
      const motionVec = [
        (mat[6] - prevM.mat[6]) * scaleX,
        (mat[7] - prevM.mat[7]) * scaleY,
        curSc - prevSc,
      ];

      if (hasShaderEffects) {
        for (const eff of layer.effects) {
          if (eff.hidden) continue;
          const applied = this.applyShaderEffect(
            eff,
            normT,
            timeMs - layer.startTime,
            curSrc,
            curDst,
            motionVec,
            targetFbo.tex,
          );
          if (applied) {
            const tmp = curSrc;
            curSrc = curDst;
            curDst = tmp;
          }
        }
      }

      // Composite curSrc onto targetFbo via fboComposite
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboComposite.fbo);
      gl.viewport(0, 0, this.fboComposite.width, this.fboComposite.height);
      gl.useProgram(this.compositeProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, targetFbo.tex);
      gl.uniform1i(this.uLoc(this.compositeProg, "uDst"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, curSrc.tex);
      gl.uniform1i(this.uLoc(this.compositeProg, "uSrc"), 1);
      gl.uniform1i(this.uLoc(this.compositeProg, "uBlendMode"), blendModeToInt(layer.blending));
      gl.uniform1f(this.uLoc(this.compositeProg, "uLayerOpacity"), 1.0);
      gl.bindVertexArray(this.quadVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Copy fboComposite back to targetFbo
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo);
      gl.viewport(0, 0, targetFbo.width, targetFbo.height);
      gl.useProgram(this.effectProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboComposite.tex);
      gl.uniform1i(this.uLoc(this.effectProg, "uTex"), 0);
      gl.uniform1i(this.uLoc(this.effectProg, "uEffectId"), 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  private drawLayerGeometry(
    layer: AmLayer,
    normT: number,
    timeMs: number,
    mat: number[],
    opacity: number,
    scaleX: number,
    scaleY: number,
    resW: number,
    resH: number,
    liftTex: WebGLTexture | null = null,
  ) {
    const gl = this.gl;
    let w = 200;
    let h = 200;
    let tex: WebGLTexture | null = null;
    let texW = 0;
    let texH = 0;
    let fillMode: "fill" | "fit" = "fill";
    let color: number[] = [1, 1, 1, 1];
    let gradEnd: number[] = [0, 0, 0, 0];
    let gradAngle = 0;
    let useGradient = false;
    let shapeKind = 0;
    let roundness = 0;
    let screenSample = 0;

    if (layer.kind === "shape") {
      const s = layer as AmShapeLayer;
      const sz = evaluateVecProp(s.size, normT);
      w = (sz[0] ?? 100) * 2;
      h = (sz[1] ?? 100) * 2;
      color = s.fillColor;
      fillMode = s.mediaFillMode;
      if (s.shapeType === ".circle") shapeKind = 2;
      else if (s.shapeType === ".roundrect") {
        shapeKind = 1;
        roundness = s.roundness || 24;
      }
      if (s.fillType === "media") {
        if (!s.slotId && !liftTex) {
          return;
        }
        if (s.slotId && this.slotTextures.has(s.slotId)) {
          const entry = this.slotTextures.get(s.slotId)!;
          tex = entry.tex;
          texW = entry.src.width;
          texH = entry.src.height;
        } else if (s.slotId) {
          tex = this.getOrCreatePlaceholderTexture(s.slotId);
          texW = 720;
          texH = 1280;
        }
      } else if (s.fillType === "gradient") {
        useGradient = true;
        color = s.gradientStartColor ?? [0, 0, 0, 0];
        gradEnd = s.gradientEndColor ?? [0, 0, 0, 0.85];
        gradAngle = ((s.gradientAngle ?? 90) * Math.PI) / 180;
      } else if (s.fillType === "none" && !liftTex) {
        if (s.strokeWidth > 0 && s.strokeColor) {
          const stEntry = this.getOrCreateShapeStrokeTexture(s, w, h);
          tex = stEntry.tex;
          texW = stEntry.width;
          texH = stEntry.height;
        } else {
          return;
        }
      }
    } else if (layer.kind === "text") {
      const t = layer as AmTextLayer;
      const tEntry = this.getOrCreateTextTexture(t, normT);
      tex = tEntry.tex;
      w = tEntry.width;
      h = tEntry.height;
      texW = w;
      texH = h;
    } else if (layer.kind === "embedScene") {
      const em = layer as AmEmbedSceneLayer;
      let fbo = this.embedFbos.get(em.id);
      if (!fbo) {
        fbo = this.createFbo(this.width, this.height);
        this.embedFbos.set(em.id, fbo);
      }
      const localTime = timeMs - em.startTime + em.inTime;
      this.renderSceneToFbo(em.scene, localTime, fbo);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboLayerA.fbo);
      gl.viewport(0, 0, this.fboLayerA.width, this.fboLayerA.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      tex = fbo.tex;
      w = em.scene.width;
      h = em.scene.height;
      texW = w;
      texH = h;
    }

    if (liftTex) {
      tex = liftTex;
      texW = resW;
      texH = resH;
      screenSample = 1;
    }

    const sizeMat = [w * 0.5, 0, 0, 0, h * 0.5, 0, 0, 0, 1];
    const sceneScaleMat = [scaleX, 0, 0, 0, scaleY, 0, 0, 0, 1];
    const finalMat = mat3Mul(sceneScaleMat, mat3Mul(mat, sizeMat));
    this.effectLayerMat = finalMat;
    this.effectLayerInv = mat3Invert(finalMat);

    // Aspect-ratio cover/contain UV rect (flip Y for OpenGL FBO embedScene textures)
    let uvRect = layer.kind === "embedScene" ? [0, 1, 1, -1] : [0, 0, 1, 1];
    if (tex && texW > 0 && texH > 0 && w > 0 && h > 0 && layer.kind !== "embedScene") {
      const boxRatio = w / h;
      const imgRatio = texW / texH;
      if (fillMode === "fill") {
        if (imgRatio > boxRatio) {
          const sx = boxRatio / imgRatio;
          uvRect = [(1 - sx) * 0.5, 0, sx, 1];
        } else {
          const sy = imgRatio / boxRatio;
          uvRect = [0, (1 - sy) * 0.5, 1, sy];
        }
      }
    }

    // Check layer-local tile effect (only in layerProg when locallyApplied=true)
    const tileEff = layer.effects.find((e) => !e.hidden && e.locallyApplied && e.id === "com.alightcreative.effects.tile");
    let tileOn = 0;
    let tileParams = [1, 0, 0, 0];
    if (tileEff && tex) {
      tileOn = 1;
      const tsc = evaluateAnyProp(tileEff.props.scale, normT, 1);
      const tph = evaluateAnyProp(tileEff.props.phase, normT, 0);
      const tang = (evaluateAnyProp(tileEff.props.angle, normT, 0) * Math.PI) / 180;
      const tmir = evaluateAnyProp(tileEff.props.mirror, normT, 0) > 0.5 ? 1 : 0;
      const tvert = evaluateAnyProp(tileEff.props.vertoffs, normT, 0) > 0.5 ? 2 : 0;
      tileParams = [tsc, tph, tang, tmir + tvert];
    }

    gl.useProgram(this.layerProg);
    gl.uniformMatrix3fv(this.uLoc(this.layerProg, "uMatrix"), false, finalMat);
    gl.uniformMatrix3fv(this.uLoc(this.layerProg, "uInvMatrix"), false, mat3Invert(finalMat));
    gl.uniform2f(this.uLoc(this.layerProg, "uResolution"), resW, resH);
    gl.uniform1i(this.uLoc(this.layerProg, "uUseTex"), tex ? 1 : useGradient ? 2 : 0);
    gl.uniform4f(this.uLoc(this.layerProg, "uColor"), color[0], color[1], color[2], color[3]);
    gl.uniform4f(this.uLoc(this.layerProg, "uGradEnd"), gradEnd[0], gradEnd[1], gradEnd[2], gradEnd[3]);
    gl.uniform1f(this.uLoc(this.layerProg, "uGradAngle"), gradAngle);
    gl.uniform1f(this.uLoc(this.layerProg, "uOpacity"), opacity);
    gl.uniform1i(this.uLoc(this.layerProg, "uShapeKind"), shapeKind);
    gl.uniform1f(this.uLoc(this.layerProg, "uRoundness"), roundness);
    gl.uniform2f(this.uLoc(this.layerProg, "uSize"), w, h);
    gl.uniform4f(this.uLoc(this.layerProg, "uUvRect"), uvRect[0], uvRect[1], uvRect[2], uvRect[3]);
    gl.uniform1i(this.uLoc(this.layerProg, "uTileOn"), tileOn);
    gl.uniform4f(this.uLoc(this.layerProg, "uTileParams"), tileParams[0], tileParams[1], tileParams[2], tileParams[3]);
    gl.uniform1i(this.uLoc(this.layerProg, "uScreenSample"), screenSample);

    if (tex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this.uLoc(this.layerProg, "uTex"), 0);
    }

    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private isShaderEffect(id: string): boolean {
    return (
      id === "com.alightcreative.effects.tile" ||
      id === "com.alightcreative.effects.wavewarp2" ||
      id === "com.alightcreative.effects.circularripple2" ||
      id === "com.alightcreative.effects.mirror" ||
      id === "com.alightcreative.effects.gaussianblur" ||
      id === "com.alightcreative.effects.dblur" ||
      id === "com.alightcreative.effects.zoomblur3" ||
      id === "com.alightcreative.effects.stretch2" ||
      id === "com.alightcreative.effects.lumakey3" ||
      id === "com.alightcreative.effects.swirl4" ||
      id === "com.alightcreative.effects.displacemap3" ||
      id === "com.alightcreative.effects.colorhot" ||
      id === "com.alightcreative.effects.edgeglow" ||
      id === "com.alightcreative.effects.streaks" ||
      id === "com.alightcreative.effects.innerblur" ||
      id === "com.alightcreative.effects.motionblur4" ||
      id === "com.alightcreative.effects.motionblur3" ||
      id === "com.alightcreative.effects.motionblur2" ||
      id === "com.alightcreative.effects.sharpen" ||
      id === "com.alightcreative.effects.rgbsep" ||
      id === "com.alightcreative.effects.exposure" ||
      id === "com.alightcreative.effects.satvib" ||
      id === "com.alightcreative.effects.brightcont2" ||
      id === "com.alightcreative.effects.hueshift" ||
      id === "com.alightcreative.effects.vignette" ||
      id === "com.alightcreative.effects.wipe2" ||
      id === "com.alightcreative.effects.turbulentdisplace" ||
      id === "com.alightcreative.effects.pixelate2" ||
      id === "com.alightcreative.effects.swirl3" ||
      id === "com.alightcreative.effects.displacemaprad" ||
      id === "com.alightcreative.effects.spinblur2" ||
      id === "com.alightcreative.effects.fractalwarp4" ||
      id === "com.alightcreative.effects.colorize" ||
      id === "com.alightcreative.effects.lensblur2" ||
      id === "com.alightcreative.fourcolorgradient" ||
      id === "com.alightcreative.blend.fourcolorgradient" ||
      id === "com.alightcreative.replacecolor" ||
      id === "com.alightcreative.gradientoverlay" ||
      id === "com.alightcreative.gradientoverlay2" ||
      id === "com.alightcreative.effects.glowscan" ||
      id === "com.alightcreative.effects.drawing.progress"
    );
  }

  private applyShaderEffect(
    eff: AmEffect,
    normT: number,
    elapsedMs: number,
    src: FboTarget,
    dst: FboTarget,
    motionVec: number[] = [0, 0],
    bgTex: WebGLTexture | null = null,
  ): boolean {
    const gl = this.gl;
    let effectCode = 0;
    let p0 = [0, 0, 0, 0];

    switch (eff.id) {
      case "com.alightcreative.effects.tile": {
        if (eff.locallyApplied) return false;
        effectCode = 1;
        const sc = evaluateAnyProp(eff.props.scale, normT, 1);
        const phase = evaluateAnyProp(eff.props.phase, normT, 0);
        const ang = (evaluateAnyProp(eff.props.angle, normT, 0) * Math.PI) / 180;
        const mirror = evaluateAnyProp(eff.props.mirror, normT, 0) > 0.5 ? 1 : 0;
        const vertoffs = evaluateAnyProp(eff.props.vertoffs, normT, 0) > 0.5 ? 2 : 0;
        p0 = [sc, phase, ang, mirror + vertoffs];
        break;
      }
      case "com.alightcreative.effects.wavewarp2": {
        effectCode = 2;
        const a1 = (evaluateAnyProp(eff.props.a1d, normT, 0) * Math.PI) / 180;
        const a2 = a1 + (evaluateAnyProp(eff.props.a2d, normT, 90) * Math.PI) / 180;
        p0 = [
          evaluateAnyProp(eff.props.phase, normT, 0),
          a1,
          evaluateAnyProp(eff.props.m1, normT, 20),
          evaluateAnyProp(eff.props.m2, normT, 4),
        ];
        this.runEffectPass(
          effectCode,
          p0,
          src,
          dst,
          [
            a2,
            evaluateAnyProp(eff.props.damping, normT, 0),
            evaluateAnyProp(eff.props.dampingSpace, normT, 0),
            evaluateAnyProp(eff.props.dampingOrigin, normT, 0.5),
          ],
          [evaluateAnyProp(eff.props.screenSpace, normT, 0), 0, 0, 0],
        );
        return true;
      }
      case "com.alightcreative.effects.circularripple2": {
        effectCode = 3;
        p0 = [
          evaluateAnyProp(eff.props.frequency, normT, 20),
          evaluateAnyProp(eff.props.strength, normT, 0.025),
          evaluateAnyProp(eff.props.phase, normT, 0),
          evaluateAnyProp(eff.props.radius, normT, 0.3),
        ];
        const feather = evaluateAnyProp(eff.props.feather, normT, 0.1);
        const aspect = dst.height / Math.max(1, dst.width);
        this.runEffectPass(effectCode, p0, src, dst, [feather, aspect, 0, 0]);
        return true;
      }
      case "com.alightcreative.effects.randomdisplace": {
        effectCode = 4;
        p0 = [
          evaluateAnyProp(eff.props.mag, normT, 0),
          evaluateAnyProp(eff.props.seed, normT, 0.3),
          evaluateAnyProp(eff.props.evolution, normT, 0),
          evaluateAnyProp(eff.props.scatter, normT, 0.5),
        ];
        break;
      }
      case "com.alightcreative.effects.mirror": {
        effectCode = 5;
        p0 = [
          evaluateAnyProp(eff.props.offset, normT, 0),
          evaluateAnyProp(eff.props.type, normT, 0),
          evaluateAnyProp(eff.props.blendMode, normT, 0),
          evaluateAnyProp(eff.props.alpha, normT, 1),
        ];
        break;
      }
      case "com.alightcreative.effects.gaussianblur": {
        const str = evaluateAnyProp(eff.props.strength, normT, 0);
        if (str <= 0.001) return false;
        this.runEffectPass(6, [1, 0, str * 14, 0], src, dst);
        this.runEffectPass(6, [0, 1, str * 14, 0], dst, src);
        // Copy back so result sits in dst
        this.runEffectPass(0, [0, 0, 0, 0], src, dst);
        return true;
      }
      case "com.alightcreative.effects.dblur": {
        const str = evaluateAnyProp(eff.props.strength, normT, 0);
        if (str <= 0.001) return false;
        const ang = (evaluateAnyProp(eff.props.angle, normT, 0) * Math.PI) / 180;
        effectCode = 6;
        p0 = [Math.cos(ang), Math.sin(ang), str * 24, 0];
        break;
      }
      case "com.alightcreative.effects.motionblur4":
      case "com.alightcreative.effects.motionblur3":
      case "com.alightcreative.effects.motionblur2": {
        const tune = evaluateAnyProp(eff.props.tune, normT, 1);
        const usePos = evaluateAnyProp(eff.props.usePos, normT, 1) > 0.5;
        const useScale = evaluateAnyProp(eff.props.useScale, normT, 1) > 0.5;
        const speed = usePos ? Math.hypot(motionVec[0] ?? 0, motionVec[1] ?? 0) : 0;
        const radius = Math.min(200, speed * tune);
        const scaleVel = useScale ? Math.abs(motionVec[2] ?? 0) * 1.4 * tune : 0;
        if (radius > 0.4) {
          effectCode = 32;
          p0 = [
            (motionVec[0] ?? 0) / Math.max(1e-5, speed),
            (motionVec[1] ?? 0) / Math.max(1e-5, speed),
            radius,
            0,
          ];
          break;
        }
        if (scaleVel > 0.015) {
          effectCode = 8;
          p0 = [0, 0, Math.min(0.45, scaleVel), 0];
          break;
        }
        return false;
      }
      case "com.alightcreative.effects.sharpen": {
        effectCode = 7;
        p0 = [evaluateAnyProp(eff.props.strength, normT, 0), evaluateAnyProp(eff.props.radius, normT, 1), 0, 0];
        break;
      }
      case "com.alightcreative.effects.rgbsep": {
        effectCode = 8;
        p0 = [
          evaluateAnyProp(eff.props.strength, normT, 0.15),
          (evaluateAnyProp(eff.props.angle, normT, 0) * Math.PI) / 180,
          evaluateAnyProp(eff.props.centerChannel, normT, 1),
          evaluateAnyProp(eff.props.mode, normT, 2),
        ];
        break;
      }
      case "com.alightcreative.effects.exposure": {
        effectCode = 9;
        p0 = [
          evaluateAnyProp(eff.props.exposure, normT, 0),
          evaluateAnyProp(eff.props.gamma, normT, 1),
          evaluateAnyProp(eff.props.offset, normT, 0),
          0,
        ];
        break;
      }
      case "com.alightcreative.effects.satvib": {
        effectCode = 10;
        p0 = [evaluateAnyProp(eff.props.saturation, normT, 0), evaluateAnyProp(eff.props.vib, normT, 0), 0, 0];
        break;
      }
      case "com.alightcreative.effects.brightcont2": {
        effectCode = 11;
        p0 = [
          evaluateAnyProp(eff.props.brightness, normT, 0),
          evaluateAnyProp(eff.props.contrast, normT, 0),
          0,
          0,
        ];
        break;
      }
      case "com.alightcreative.effects.hueshift": {
        effectCode = 12;
        p0 = [evaluateAnyProp(eff.props.hue, normT, 0), 0, 0, 0];
        break;
      }
      case "com.alightcreative.effects.vignette": {
        effectCode = 13;
        p0 = [
          evaluateAnyProp(eff.props.scale, normT, 0.95),
          evaluateAnyProp(eff.props.strength, normT, 0.8),
          evaluateAnyProp(eff.props.feather, normT, 0.5),
          evaluateAnyProp(eff.props.roundness, normT, 1.5),
        ];
        const overlay = eff.props.overlaycolor
          ? evaluateVecProp(eff.props.overlaycolor as never, normT)
          : [0, 0, 0, 1];
        this.runEffectPass(
          effectCode,
          p0,
          src,
          dst,
          [overlay[0] ?? 0, overlay[1] ?? 0, overlay[2] ?? 0, evaluateAnyProp(eff.props.tint, normT, 0.2)],
          [evaluateAnyProp(eff.props.punchout, normT, 0), 0, 0, 0],
        );
        return true;
      }
      case "com.alightcreative.effects.wipe2": {
        effectCode = 14;
        p0 = [
          evaluateAnyProp(eff.props.start, normT, 0),
          evaluateAnyProp(eff.props.end, normT, 1),
          (evaluateAnyProp(eff.props.angle, normT, 0) * Math.PI) / 180,
          evaluateAnyProp(eff.props.feather, normT, 1),
        ];
        break;
      }
      case "com.alightcreative.effects.zoomblur3": {
        const str = evaluateAnyProp(eff.props.strength, normT, 0);
        if (str <= 0.001) return false;
        effectCode = 15;
        p0 = [str, 0, 0, 0];
        break;
      }
      case "com.alightcreative.effects.stretch2": {
        effectCode = 16;
        p0 = [
          evaluateAnyProp(eff.props.scale, normT, 1),
          (evaluateAnyProp(eff.props.angle, normT, 0) * Math.PI) / 180,
          0,
          0,
        ];
        this.runEffectPass(effectCode, p0, src, dst, [0, 0, 0, 0], [
          evaluateAnyProp(eff.props.contentOnly, normT, 0),
          0,
          0,
          0,
        ]);
        return true;
      }
      case "com.alightcreative.effects.lumakey3": {
        effectCode = 17;
        p0 = [
          evaluateAnyProp(eff.props.lowThreshold, normT, 0),
          evaluateAnyProp(eff.props.highThreshold, normT, 1),
          evaluateAnyProp(eff.props.feather, normT, 0.05),
          evaluateAnyProp(eff.props.invert, normT, 0),
        ];
        this.runEffectPass(effectCode, p0, src, dst, [
          evaluateAnyProp(eff.props.weighted, normT, 1),
          0,
          0,
          0,
        ]);
        return true;
      }
      case "com.alightcreative.effects.swirl4": {
        effectCode = 18;
        const aspect = dst.height / Math.max(1, dst.width);
        p0 = [
          evaluateAnyProp(eff.props.strength, normT, 0.05),
          evaluateAnyProp(eff.props.radius, normT, 0.8),
          aspect,
          0,
        ];
        break;
      }
      case "com.alightcreative.effects.displacemap3": {
        effectCode = 19;
        const offs = eff.props.offs ? evaluateVecProp(eff.props.offs as never, normT) : [0, 0];
        p0 = [
          offs[0] ?? 0,
          offs[1] ?? 0,
          evaluateAnyProp(eff.props.invert, normT, 0),
          evaluateAnyProp(eff.props.fromctr, normT, 0),
        ];
        break;
      }
      case "com.alightcreative.effects.colorhot": {
        effectCode = 20;
        const col = eff.props.color ? evaluateVecProp(eff.props.color as never, normT) : [0, 0, 0];
        const tint = eff.props.tint ? evaluateVecProp(eff.props.tint as never, normT) : [0, 0, 0];
        p0 = [col[0] ?? 0, col[1] ?? 0, col[2] ?? 0, tint[1] ?? 0];
        this.runEffectPass(effectCode, p0, src, dst, [tint[0] ?? 0, 0, 0, 0]);
        return true;
      }
      case "com.alightcreative.effects.edgeglow":
      case "com.alightcreative.effects.streaks":
      case "com.alightcreative.effects.innerblur": {
        effectCode = 21;
        p0 = [evaluateAnyProp(eff.props.strength, normT, 0.25), 0, 0, 0];
        break;
      }
      case "com.alightcreative.effects.turbulentdisplace": {
        effectCode = 22;
        const pos = eff.props.position ? evaluateVecProp(eff.props.position as never, normT) : [0, 0];
        p0 = [
          pos[0] ?? 0,
          pos[1] ?? 0,
          evaluateAnyProp(eff.props.intensity, normT, 0),
          evaluateAnyProp(eff.props.scale, normT, 20),
        ];
        const p1 = [
          evaluateAnyProp(eff.props.evolution, normT, 0),
          evaluateAnyProp(eff.props.stretch, normT, 0),
          evaluateAnyProp(eff.props.seed, normT, 0),
          evaluateAnyProp(eff.props.direction, normT, 0),
        ];
        this.runEffectPass(effectCode, p0, src, dst, p1);
        return true;
      }
      case "com.alightcreative.effects.pixelate2": {
        effectCode = 23;
        const stretch = eff.props.stretch ? evaluateVecProp(eff.props.stretch as never, normT) : [1, 1];
        p0 = [
          evaluateAnyProp(eff.props.size, normT, 1),
          stretch[0] ?? 1,
          stretch[1] ?? 1,
          (evaluateAnyProp(eff.props.angle, normT, 0) * Math.PI) / 180,
        ];
        this.runEffectPass(effectCode, p0, src, dst, [
          evaluateAnyProp(eff.props.vignette, normT, 0),
          evaluateAnyProp(eff.props.threshold, normT, 0),
          evaluateAnyProp(eff.props.saturation, normT, 0),
          0,
        ]);
        return true;
      }
      case "com.alightcreative.effects.swirl3": {
        effectCode = 18;
        const aspect = dst.height / Math.max(1, dst.width);
        p0 = [
          evaluateAnyProp(eff.props.strength, normT, 0.05),
          evaluateAnyProp(eff.props.radius, normT, 0.5),
          aspect,
          0,
        ];
        break;
      }
      case "com.alightcreative.effects.displacemaprad": {
        effectCode = 25;
        p0 = [
          (evaluateAnyProp(eff.props.offsAngle, normT, 0) * Math.PI) / 180,
          evaluateAnyProp(eff.props.offsRadius, normT, 0),
          evaluateAnyProp(eff.props.typex, normT, 0),
          evaluateAnyProp(eff.props.typey, normT, 0),
        ];
        this.runEffectPass(effectCode, p0, src, dst, [
          evaluateAnyProp(eff.props.edges, normT, 0),
          evaluateAnyProp(eff.props.fromctr, normT, 0),
          evaluateAnyProp(eff.props.invert, normT, 0),
          0,
        ]);
        return true;
      }
      case "com.alightcreative.effects.spinblur2": {
        effectCode = 26;
        p0 = [(evaluateAnyProp(eff.props.angle, normT, 0) * Math.PI) / 180, 0, 0, 0];
        break;
      }
      case "com.alightcreative.effects.fractalwarp4": {
        effectCode = 27;
        p0 = [
          evaluateAnyProp(eff.props.mag, normT, 0),
          evaluateAnyProp(eff.props.intensity, normT, 1),
          evaluateAnyProp(eff.props.octaves, normT, 3),
          evaluateAnyProp(eff.props.scale, normT, 1),
        ];
        const parr = eff.props.parr ? evaluateVecProp(eff.props.parr as never, normT) : [0, 0];
        this.runEffectPass(effectCode, p0, src, dst, [
          parr[0] ?? 0,
          parr[1] ?? 0,
          evaluateAnyProp(eff.props.seed, normT, 0),
          0,
        ]);
        return true;
      }
      case "com.alightcreative.effects.colorize": {
        effectCode = 28;
        const tint = eff.props.tint ? evaluateVecProp(eff.props.tint as never, normT) : [0, 0, 0];
        p0 = [tint[0] ?? 0, tint[1] ?? 0, tint[2] ?? 0, 0];
        break;
      }
      case "com.alightcreative.effects.lensblur2": {
        effectCode = 29;
        p0 = [
          evaluateAnyProp(eff.props.strength, normT, 0),
          evaluateAnyProp(eff.props.radius, normT, 0),
          0,
          0,
        ];
        break;
      }
      case "com.alightcreative.fourcolorgradient":
      case "com.alightcreative.blend.fourcolorgradient": {
        effectCode = 30;
        const col = (name: string, fb: number[]) => {
          const prop = eff.props[name];
          if (!prop) return fb;
          const v = evaluateVecProp(prop as never, normT);
          return [v[0] ?? fb[0], v[1] ?? fb[1], v[2] ?? fb[2], v[3] ?? fb[3]];
        };
        const off = (name: string, fb: number[]) => {
          const prop = eff.props[name];
          if (!prop) return fb;
          const v = evaluateVecProp(prop as never, normT);
          return [v[0] ?? fb[0], v[1] ?? fb[1]];
        };
        const o1 = off("offset1", [0, -500]);
        const o2 = off("offset2", [500, -500]);
        const o3 = off("offset3", [500, 0]);
        const o4 = off("offset4", [0, 0]);
        this.runEffectPass(
          effectCode,
          [o1[0], o1[1], o2[0], o2[1]],
          src,
          dst,
          [o3[0], o3[1], o4[0], o4[1]],
          [
            evaluateAnyProp(eff.props.blend, normT, 1),
            evaluateAnyProp(eff.props.alpha, normT, 0.75),
            evaluateAnyProp(eff.props.blendMode, normT, 0),
            0,
          ],
          null,
          col("color1", [1, 0, 0, 1]),
          col("color2", [0, 1, 0, 1]),
          col("color3", [0, 0, 1, 1]),
          col("color4", [1, 0, 1, 1]),
        );
        return true;
      }
      case "com.alightcreative.replacecolor": {
        effectCode = 31;
        const oldC = eff.props.oldcolor ? evaluateVecProp(eff.props.oldcolor as never, normT) : [1, 0, 0, 1];
        const newC = eff.props.newcolor ? evaluateVecProp(eff.props.newcolor as never, normT) : [0, 0, 1, 1];
        this.runEffectPass(
          effectCode,
          [oldC[0] ?? 1, oldC[1] ?? 0, oldC[2] ?? 0, oldC[3] ?? 1],
          src,
          dst,
          [newC[0] ?? 0, newC[1] ?? 0, newC[2] ?? 1, newC[3] ?? 1],
          [
            evaluateAnyProp(eff.props.threshold, normT, 0.25),
            evaluateAnyProp(eff.props.feather, normT, 0.25),
            evaluateAnyProp(eff.props.alpha, normT, 1),
            evaluateAnyProp(eff.props.lockLuminance, normT, 0),
          ],
        );
        return true;
      }
      case "com.alightcreative.gradientoverlay2":
      case "com.alightcreative.gradientoverlay": {
        effectCode = 33;
        const off = eff.props.offset ? evaluateVecProp(eff.props.offset as never, normT) : [0, 0];
        const c1 = eff.props.color1 ? evaluateVecProp(eff.props.color1 as never, normT) : [0.93, 0.33, 0.2, 1];
        const c2 = eff.props.color2 ? evaluateVecProp(eff.props.color2 as never, normT) : [1, 0.93, 0.53, 1];
        this.runEffectPass(
          effectCode,
          [
            (evaluateAnyProp(eff.props.angle, normT, 0) * Math.PI) / 180,
            off[0] ?? 0,
            off[1] ?? 0,
            evaluateAnyProp(eff.props.scale, normT, 1),
          ],
          src,
          dst,
          [
            evaluateAnyProp(eff.props.alpha, normT, 0.75),
            evaluateAnyProp(eff.props.gradType, normT, 0),
            evaluateAnyProp(eff.props.blendMode, normT, 0),
            0,
          ],
          [c1[0] ?? 0, c1[1] ?? 0, c1[2] ?? 0, c1[3] ?? 1],
          null,
          [c2[0] ?? 1, c2[1] ?? 1, c2[2] ?? 1, c2[3] ?? 1],
        );
        return true;
      }
      case "com.alightcreative.effects.glowscan": {
        const threshold = evaluateAnyProp(eff.props.threshold, normT, 0.5);
        const radius = evaluateAnyProp(eff.props.radius, normT, 0.1);
        const power = evaluateAnyProp(eff.props.power, normT, 2.0);
        const strength = evaluateAnyProp(eff.props.strength, normT, 0.05);
        const blend = evaluateAnyProp(eff.props.blend, normT, 0);
        const fill = evaluateAnyProp(eff.props.fill, normT, 1);
        const alpha = evaluateAnyProp(eff.props.alpha, normT, 1);
        const fc = eff.props.fillColor
          ? evaluateVecProp(eff.props.fillColor as never, normT)
          : [0, 0.5333, 1, 1];
        const fillColor = [fc[0] ?? 0, fc[1] ?? 0.5333, fc[2] ?? 1, 1];
        let blurSrc: FboTarget = src;
        if (strength > 0.001) {
          this.runEffectPass(6, [1, 0, strength * 14, 0], src, dst);
          this.runEffectPass(6, [0, 1, strength * 14, 0], dst, this.fboEffectScratch);
          blurSrc = this.fboEffectScratch;
        }
        this.runEffectPass(
          34,
          [threshold, radius, power, blend],
          blurSrc,
          dst,
          [fill, alpha, 0, 0],
          fillColor,
          src.tex,
        );
        return true;
      }
      case "com.alightcreative.effects.drawing.progress": {
        const start = evaluateAnyProp(eff.props.start, normT, 0);
        const end = evaluateAnyProp(eff.props.end, normT, 100);
        effectCode = 35;
        p0 = [Math.max(0, Math.min(1, start / 100)), Math.max(0, Math.min(1, end / 100)), 0, 0];
        break;
      }
      default:
        return false;
    }

    this.runEffectPass(effectCode, p0, src, dst, [0, 0, 0, 0], [0, 0, 0, 0], bgTex);
    return true;
  }

  private runEffectPass(
    effectCode: number,
    p0: number[],
    src: FboTarget,
    dst: FboTarget,
    p1: number[] = [0, 0, 0, 0],
    p2: number[] = [0, 0, 0, 0],
    bgTex: WebGLTexture | null = null,
    p3: number[] = [0, 0, 0, 0],
    p4: number[] = [0, 0, 0, 0],
    p5: number[] = [0, 0, 0, 0],
    p6: number[] = [0, 0, 0, 0],
  ) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, dst.width, dst.height);
    gl.useProgram(this.effectProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(this.uLoc(this.effectProg, "uTex"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bgTex ?? src.tex);
    gl.uniform1i(this.uLoc(this.effectProg, "uBgTex"), 1);
    gl.uniform2f(this.uLoc(this.effectProg, "uTexel"), 1 / src.width, 1 / src.height);
    gl.uniform2f(this.uLoc(this.effectProg, "uResolution"), dst.width, dst.height);
    gl.uniformMatrix3fv(this.uLoc(this.effectProg, "uLayerInv"), false, this.effectLayerInv);
    gl.uniformMatrix3fv(this.uLoc(this.effectProg, "uLayerMat"), false, this.effectLayerMat);
    gl.uniform1i(this.uLoc(this.effectProg, "uEffectId"), effectCode);
    gl.uniform4f(this.uLoc(this.effectProg, "uP0"), p0[0], p0[1], p0[2], p0[3]);
    gl.uniform4f(this.uLoc(this.effectProg, "uP1"), p1[0], p1[1], p1[2], p1[3]);
    gl.uniform4f(this.uLoc(this.effectProg, "uP2"), p2[0], p2[1], p2[2], p2[3]);
    gl.uniform4f(this.uLoc(this.effectProg, "uP3"), p3[0], p3[1], p3[2], p3[3]);
    gl.uniform4f(this.uLoc(this.effectProg, "uP4"), p4[0], p4[1], p4[2], p4[3]);
    gl.uniform4f(this.uLoc(this.effectProg, "uP5"), p5[0], p5[1], p5[2], p5[3]);
    gl.uniform4f(this.uLoc(this.effectProg, "uP6"), p6[0], p6[1], p6[2], p6[3]);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private getOrCreatePlaceholderTexture(slotId: string): WebGLTexture {
    const cached = this.placeholderTextures.get(slotId);
    if (cached) return cached;

    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 1280;
    const ctx = canvas.getContext("2d")!;

    // Rich default preview scene (sky, sun glow, stylized silhouette, crisp geometric accents)
    const idx = Number(slotId.replace(/\D+/g, "")) || 1;
    const hues = [160, 205, 280, 330, 35];
    const h0 = hues[(idx - 1) % hues.length];
    const h1 = (h0 + 55) % 360;

    const bg = ctx.createLinearGradient(0, 0, 720, 1280);
    bg.addColorStop(0, `hsl(${h0}, 65%, 28%)`);
    bg.addColorStop(0.55, `hsl(${h1}, 70%, 18%)`);
    bg.addColorStop(1, "#0b0e14");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 720, 1280);

    // Glowing orb
    const orb = ctx.createRadialGradient(360, 440, 20, 360, 440, 320);
    orb.addColorStop(0, `hsla(${h0}, 95%, 72%, 0.95)`);
    orb.addColorStop(0.45, `hsla(${h1}, 90%, 55%, 0.35)`);
    orb.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, 720, 1280);

    // Diagonal grid lines so tile/wave/blur/rgbsep are immediately visible
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 2;
    for (let y = 80; y < 1280; y += 120) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(720, y);
      ctx.stroke();
    }

    // Mountain / skyline silhouette
    ctx.fillStyle = "rgba(10, 14, 20, 0.82)";
    ctx.beginPath();
    ctx.moveTo(0, 980);
    ctx.lineTo(180, 760);
    ctx.lineTo(360, 880);
    ctx.lineTo(540, 690);
    ctx.lineTo(720, 910);
    ctx.lineTo(720, 1280);
    ctx.lineTo(0, 1280);
    ctx.closePath();
    ctx.fill();

    // Subtle slot badge
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(28, 28, 170, 52);
    ctx.strokeStyle = `hsl(${h0}, 90%, 62%)`;
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 28, 170, 52);
    ctx.fillStyle = "#f2f2f3";
    ctx.font = "700 26px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`Slot #${idx}`, 113, 54);

    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    this.placeholderTextures.set(slotId, tex);
    return tex;
  }

  private getOrCreateShapeStrokeTexture(
    layer: AmShapeLayer,
    w: number,
    h: number,
  ): { tex: WebGLTexture; width: number; height: number } {
    const rw = Math.max(16, Math.min(2048, Math.round(w)));
    const rh = Math.max(16, Math.min(2048, Math.round(h)));
    const sw = Math.max(1, layer.strokeWidth || 4);
    const sc = layer.strokeColor ?? [1, 1, 1, 1];
    const key = `${layer.id}:${rw}x${rh}:${sw}:${sc.join(",")}`;
    const cached = this.shapeStrokeTextures.get(key);
    if (cached) return cached;

    const canvas = document.createElement("canvas");
    canvas.width = rw;
    canvas.height = rh;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, rw, rh);
    ctx.strokeStyle = `rgba(${Math.round((sc[0] ?? 1) * 255)},${Math.round((sc[1] ?? 1) * 255)},${Math.round((sc[2] ?? 1) * 255)},${sc[3] ?? 1})`;
    ctx.lineWidth = sw;
    const pad = sw / 2;
    const iw = Math.max(1, rw - sw);
    const ih = Math.max(1, rh - sw);
    if (layer.shapeType === ".circle") {
      ctx.beginPath();
      ctx.ellipse(rw / 2, rh / 2, iw / 2, ih / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (layer.shapeType === ".roundrect") {
      const r = Math.min(layer.roundness || 24, iw / 2, ih / 2);
      ctx.beginPath();
      ctx.roundRect(pad, pad, iw, ih, r);
      ctx.stroke();
    } else {
      ctx.strokeRect(pad, pad, iw, ih);
    }

    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);

    const out = { tex, width: rw, height: rh };
    this.shapeStrokeTextures.set(key, out);
    return out;
  }

  private getOrCreateTextTexture(layer: AmTextLayer, normT = 0): { tex: WebGLTexture; width: number; height: number } {
    const spacingEff = layer.effects.find((e) => e.id === "com.alightcreative.effects.textspacing");
    const transformEff = layer.effects.find((e) => e.id === "com.alightcreative.effects.texttransform");

    if (!spacingEff && !transformEff) {
      const key = `${layer.id}:${layer.content}:${layer.fontSize}`;
      const cached = this.textTextures.get(key);
      if (cached) return cached;

      const canvas = document.createElement("canvas");
      const w = Math.max(128, Math.min(2048, Math.ceil(layer.wrapWidth || 900)));
      const h = Math.max(128, Math.ceil(layer.fontSize * 4));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, w, h);
      ctx.font = `700 ${layer.fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.textBaseline = "middle";
      ctx.textAlign = layer.align;
      const [r, g, b, a] = layer.color;
      ctx.fillStyle = `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
      const x = layer.align === "left" ? 16 : layer.align === "right" ? w - 16 : w / 2;
      const lines = layer.content.split(/\r?\n/);
      const lineH = layer.fontSize * 1.2;
      const startY = h / 2 - ((lines.length - 1) * lineH) / 2;
      lines.forEach((line, idx) => {
        ctx.fillText(line, x, startY + idx * lineH, w - 32);
      });

      const gl = this.gl;
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);

      const out = { tex, width: w, height: h };
      this.textTextures.set(key, out);
      return out;
    }

    const lines = layer.content.split(/\r?\n/);
    const letterSp = spacingEff ? evaluateAnyProp(spacingEff.props.letterspacing, normT, 0) * layer.fontSize * 0.5 : 0;
    const lineMult = spacingEff ? Math.max(0.1, evaluateAnyProp(spacingEff.props.linespacing, normT, 1)) : 1;
    const lineH = layer.fontSize * 1.2 * lineMult;

    const w = Math.max(128, Math.min(2048, Math.ceil(layer.wrapWidth || 900)));
    const h = Math.max(128, Math.min(2048, Math.ceil(Math.max(layer.fontSize * 4, lines.length * lineH + layer.fontSize * 2))));

    let dyn = this.dynamicTextTextures.get(layer.id);
    if (!dyn) {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const tex = this.gl.createTexture()!;
      this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
      dyn = { tex, canvas, width: w, height: h };
      this.dynamicTextTextures.set(layer.id, dyn);
    } else if (dyn.width !== w || dyn.height !== h) {
      dyn.canvas.width = w;
      dyn.canvas.height = h;
      dyn.width = w;
      dyn.height = h;
    }

    const ctx = dyn.canvas.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.font = `700 ${layer.fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    const [br, bg, bb, ba] = layer.color;
    const startY = h / 2 - ((lines.length - 1) * lineH) / 2;

    // Bangun daftar unit (letter / word / line)
    const compMode = transformEff ? Math.round(evaluateAnyProp(transformEff.props.component, normT, 1)) : 1;
    type TextUnit = { text: string; cx: number; cy: number; x: number; y: number };
    const units: TextUnit[] = [];

    lines.forEach((line, li) => {
      const ly = startY + li * lineH;
      const chars = Array.from(line);
      const charWidths = chars.map((ch) => ctx.measureText(ch).width);
      const totalW = charWidths.reduce((a, b) => a + b, 0) + Math.max(0, chars.length - 1) * letterSp;
      let cursorX = layer.align === "left" ? 16 : layer.align === "right" ? w - 16 - totalW : (w - totalW) / 2;

      if (compMode === 3) {
        units.push({ text: line, cx: cursorX + totalW / 2, cy: ly, x: cursorX, y: ly });
        return;
      }
      if (compMode === 2) {
        let word = "";
        let wx = cursorX;
        let ww = 0;
        for (let ci = 0; ci < chars.length; ci++) {
          const ch = chars[ci];
          const cw = charWidths[ci] + (ci < chars.length - 1 ? letterSp : 0);
          if (/\s/.test(ch)) {
            if (word) {
              units.push({ text: word, cx: wx + ww / 2, cy: ly, x: wx, y: ly });
              word = "";
              ww = 0;
            }
            wx = cursorX + cw;
          } else {
            if (!word) wx = cursorX;
            word += ch;
            ww += cw;
          }
          cursorX += cw;
        }
        if (word) units.push({ text: word, cx: wx + ww / 2, cy: ly, x: wx, y: ly });
        return;
      }
      for (let ci = 0; ci < chars.length; ci++) {
        const ch = chars[ci];
        const cw = charWidths[ci];
        units.push({ text: ch, cx: cursorX + cw / 2, cy: ly, x: cursorX, y: ly });
        cursorX += cw + letterSp;
      }
    });

    if (transformEff && units.length > 0) {
      const tStart = evaluateAnyProp(transformEff.props.start, normT, 0);
      const tEnd = evaluateAnyProp(transformEff.props.end, normT, 1);
      const tPhase = evaluateAnyProp(transformEff.props.phase, normT, 0);
      const tAnchor = Math.round(evaluateAnyProp(transformEff.props.anchor, normT, 0));
      const tOffset = transformEff.props.offset ? evaluateVecProp(transformEff.props.offset as never, normT) : [0, 0];
      const tAngle = (evaluateAnyProp(transformEff.props.angle, normT, 0) * Math.PI) / 180;
      const tScale = evaluateAnyProp(transformEff.props.scale, normT, 0);
      const tStretch = evaluateAnyProp(transformEff.props.stretch, normT, 0);
      const tAlpha = evaluateAnyProp(transformEff.props.alpha, normT, 0);
      const useFill = evaluateAnyProp(transformEff.props.useFillColor, normT, 0) > 0.5;
      const fc = transformEff.props.fillColor ? evaluateVecProp(transformEff.props.fillColor as never, normT) : [0, 1, 0, 1];
      const easeIn = evaluateAnyProp(transformEff.props.easeIn, normT, 0);
      const easeOut = evaluateAnyProp(transformEff.props.easeOut, normT, 0);
      const overlap = Math.max(0, evaluateAnyProp(transformEff.props.overlap, normT, 0));
      const shape = Math.round(evaluateAnyProp(transformEff.props.shape, normT, 0));
      const randOrder = evaluateAnyProp(transformEff.props.randomOrder, normT, 0) > 0.5;
      const seed = evaluateAnyProp(transformEff.props.seed, normT, 0);

      const n = units.length;
      const indices = Array.from({ length: n }, (_, i) => i);
      if (randOrder && n > 1) {
        indices.sort((a, b) => {
          const ha = Math.sin((a + 1) * 12.9898 + seed * 78.233) * 43758.5453;
          const hb = Math.sin((b + 1) * 12.9898 + seed * 78.233) * 43758.5453;
          return (ha - Math.floor(ha)) - (hb - Math.floor(hb));
        });
      }

      const lo = Math.min(tStart, tEnd) + tPhase;
      const hi = Math.max(tStart, tEnd) + tPhase;
      const span = Math.max(1e-4, hi - lo);
      const halfSpan = span * 0.5;
      const feather = Math.max(1e-4, (1 + overlap) / Math.max(1, n));

      units.forEach((u, idx) => {
        const orderPos = n > 1 ? indices.indexOf(idx) / (n - 1) : 0.5;
        let weight = 0;
        if (shape === 0) {
          if (orderPos >= lo && orderPos <= hi) weight = 1;
          else if (orderPos >= lo - feather && orderPos < lo) weight = (orderPos - (lo - feather)) / feather;
          else if (orderPos > hi && orderPos <= hi + feather) weight = 1 - (orderPos - hi) / feather;
        } else {
          const mid = (lo + hi) * 0.5;
          const dist = Math.abs(orderPos - mid) / Math.max(1e-4, halfSpan + feather * 0.5);
          if (dist <= 1) {
            weight = shape === 2 ? 1 - dist : 0.5 + 0.5 * Math.cos(dist * Math.PI);
          }
        }
        weight = Math.max(0, Math.min(1, weight));
        if (easeIn !== 0 || easeOut !== 0) {
          const pIn = Math.max(0.2, 1 + easeIn);
          const pOut = Math.max(0.2, 1 + easeOut);
          weight = Math.pow(weight, (pIn + pOut) * 0.5);
        }

        const ax = tAnchor === 1 ? u.cx : w / 2;
        const ay = tAnchor === 1 ? u.cy : h / 2;
        const scX = 1 + tScale * weight;
        const scY = 1 + (tScale + tStretch) * weight;
        const alphaMul = Math.max(0, Math.min(1, 1 + tAlpha * weight));
        const cr = useFill ? br + ((fc[0] ?? 0) - br) * weight : br;
        const cg = useFill ? bg + ((fc[1] ?? 1) - bg) * weight : bg;
        const cb = useFill ? bb + ((fc[2] ?? 0) - bb) * weight : bb;

        ctx.save();
        ctx.globalAlpha = ba * alphaMul;
        ctx.fillStyle = `rgb(${Math.round(cr * 255)},${Math.round(cg * 255)},${Math.round(cb * 255)})`;
        ctx.translate(ax + (tOffset[0] ?? 0) * weight, ay - (tOffset[1] ?? 0) * weight);
        ctx.rotate(tAngle * weight);
        ctx.scale(scX, scY);
        ctx.fillText(u.text, u.x - ax, u.y - ay);
        ctx.restore();
      });
    } else {
      ctx.fillStyle = `rgba(${Math.round(br * 255)},${Math.round(bg * 255)},${Math.round(bb * 255)},${ba})`;
      for (const u of units) {
        ctx.fillText(u.text, u.x, u.y);
      }
    }

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, dyn.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, dyn.canvas);
    return { tex: dyn.tex, width: dyn.width, height: dyn.height };
  }

  private createFbo(width: number, height: number): FboTarget {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, width, height };
  }

  private deleteFbo(target: FboTarget) {
    const gl = this.gl;
    gl.deleteFramebuffer(target.fbo);
    gl.deleteTexture(target.tex);
  }

  private compileProgram(vsSrc: string, fsSrc: string): WebGLProgram {
    const gl = this.gl;
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, vsSrc);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      throw new Error(`VS compile error: ${gl.getShaderInfoLog(vs)}`);
    }

    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, fsSrc);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error(`FS compile error: ${gl.getShaderInfoLog(fs)}`);
    }

    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
    }
    return prog;
  }

  public dispose() {
    this.uniformCache.clear();
    if (this.disposed) return;
    this.gl.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
    this.gl.canvas.removeEventListener("webglcontextrestored", this.handleContextRestored);
    this.disposed = true;
    const gl = this.gl;
    this.deleteFbo(this.fboScene);
    this.deleteFbo(this.fboLayerA);
    this.deleteFbo(this.fboLayerB);
    this.deleteFbo(this.fboComposite);
    this.deleteFbo(this.fboEffectScratch);
    for (const [, fbo] of this.embedFbos) this.deleteFbo(fbo);
    this.embedFbos.clear();
    for (const [, entry] of this.slotTextures) gl.deleteTexture(entry.tex);
    this.slotTextures.clear();
    for (const [, tex] of this.placeholderTextures) gl.deleteTexture(tex);
    this.placeholderTextures.clear();
    for (const [, entry] of this.textTextures) gl.deleteTexture(entry.tex);
    this.textTextures.clear();
    for (const [, entry] of this.dynamicTextTextures) gl.deleteTexture(entry.tex);
    this.dynamicTextTextures.clear();
    for (const [, entry] of this.shapeStrokeTextures) gl.deleteTexture(entry.tex);
    this.shapeStrokeTextures.clear();
    gl.deleteBuffer(this.quadBuf);
    gl.deleteVertexArray(this.quadVao);
    gl.deleteProgram(this.layerProg);
    gl.deleteProgram(this.compositeProg);
    gl.deleteProgram(this.effectProg);
    const lose = gl.getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
  }
}
