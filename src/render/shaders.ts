import * as THREE from 'three';

/** Uniforms partagés par le terrain, l'eau et le ciel (mêmes objets : une mise à jour sert partout). */
export interface SharedUniforms {
  [k: string]: THREE.IUniform;
  uImpact: { value: THREE.Vector4 };
  uTime: { value: number };
  uSun: { value: THREE.Vector3 };
  uSize: { value: THREE.Vector2 };
  uZoom: { value: number };
  uFogColor: { value: THREE.Vector3 };
  uFogNear: { value: number };
  uFogFar: { value: number };
  uHover: { value: THREE.Vector2 };
  /** x, z (centre), rayon, genre (0 aucun, 1 construction, 2 bombe A, 3 bombe H). */
  uPrev: { value: THREE.Vector4 };
  uPrevOk: { value: number };
  /** x, z, rayon, genre (1 abri, 2 batterie, 3 SAM ami, 4 adverse, 5 recharge). */
  uZone: { value: THREE.Vector4[] };
  uZoneN: { value: number };
}

export const MAX_ZONES = 32;

export function makeSharedUniforms(w: number, h: number): SharedUniforms {
  return {
    uImpact: { value: new THREE.Vector4(0, 0, 0, 10) },
    uTime: { value: 0 },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uSize: { value: new THREE.Vector2(w, h) },
    uZoom: { value: 4 },
    uFogColor: { value: new THREE.Vector3(0.64, 0.77, 0.88) },
    uFogNear: { value: 1000 },
    uFogFar: { value: 3000 },
    uHover: { value: new THREE.Vector2(-1, -1) },
    uPrev: { value: new THREE.Vector4(0, 0, 0, 0) },
    uPrevOk: { value: 1 },
    uZone: { value: Array.from({ length: MAX_ZONES }, () => new THREE.Vector4()) },
    uZoneN: { value: 0 },
  };
}

/** Bruit de valeur, brume. */
export const GLSL_COMMON = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec3 skyColor(vec3 d) {
  float t = pow(clamp(d.y, 0.0, 1.0), 0.5);
  return mix(uFogColor, vec3(0.20, 0.44, 0.80), t);
}
vec3 applyFog(vec3 col, float dist) {
  float f = clamp((dist - uFogNear) / max(1.0, uFogFar - uFogNear), 0.0, 1.0);
  return mix(col, uFogColor, f);
}
`;

/** Survol, aperçus de construction et de frappe, zones d'effet : dessinés dans le terrain et dans l'eau. */
export const GLSL_OVERLAY = /* glsl */ `
uniform vec4 uImpact;
vec3 impactLight(vec3 color, vec2 p) {
  if (uImpact.w >= 5.0) return color;
  float d = length(p - uImpact.xy) / max(1.0, uImpact.z);
  float wave = exp(-abs(d - uImpact.w * 1.2) * 23.0) * exp(-uImpact.w * 1.4);
  return color + vec3(1., 0.52, 0.19) * (wave + 1.2 * exp(-d * 0.78 - uImpact.w * 2.4));
}
uniform vec2 uHover;
uniform vec4 uPrev;
uniform float uPrevOk;
uniform vec4 uZone[${MAX_ZONES}];
uniform int uZoneN;

void ovAdd(inout vec4 acc, vec3 c, float a) {
  float oa = a + acc.a * (1.0 - a);
  if (oa < 1e-4) return;
  acc.rgb = (c * a + acc.rgb * acc.a * (1.0 - a)) / oa;
  acc.a = oa;
}
float ovLine(float d, float pw, float width) {
  return 1.0 - smoothstep(pw * width * 0.5, pw * (width * 0.5 + 1.1), d);
}
float ovDash(vec2 p, vec2 c, float R, float pw, float period, float duty) {
  float s = atan(p.y - c.y, p.x - c.x) * R / pw;
  return step(fract(s / period), duty);
}

vec4 overlay(vec2 p, float pw) {
  vec4 acc = vec4(0.0);
  // Zones d'effet
  for (int i = 0; i < ${MAX_ZONES}; i++) {
    if (i >= uZoneN) break;
    vec4 z = uZone[i];
    float d = length(p - z.xy);
    if (d > z.z + pw * 4.0) continue;
    if (z.w > 2.5) {
      bool waiting = z.w > 4.5;
      vec3 ink = waiting ? vec3(.79,.81,.89) : (z.w > 3.5 ? vec3(1.,.39,.24) : vec3(.22,.96,.98));
      float dash = waiting ? ovDash(p, z.xy, z.z, pw, 11., .41) : 1.;
      float dist = abs(d - z.z);
      ovAdd(acc, ink, step(d,z.z) * (waiting ? .016 : .055));
      ovAdd(acc, vec3(.01,.08,.14), ovLine(dist, pw, 4.) * dash * .63);
      ovAdd(acc, ink, ovLine(dist, pw, 1.65) * dash * .99);
      continue;
    }
    vec3 c = z.w > 1.5 ? vec3(1.0, 0.72, 0.30) : vec3(0.62, 0.86, 1.0);
    float fill = z.w > 1.5 ? 0.09 : 0.06;
    float ln = ovLine(abs(d - z.z), pw, 2.0) * ovDash(p, z.xy, z.z, pw, 14.0, 0.55) * (z.w > 1.5 ? 0.9 : 0.55);
    ovAdd(acc, c, step(d, z.z) * fill);
    ovAdd(acc, c, ln);
  }
  // Tuile survolée
  if (uHover.x >= 0.0) {
    vec2 q = floor(p);
    if (q == uHover) {
      vec2 e = min(fract(p), 1.0 - fract(p));
      float ln = ovLine(min(e.x, e.y), pw, 1.8);
      ovAdd(acc, vec3(1.0), 0.10 + ln * 0.7);
    }
  }
  // Aperçu
  if (uPrev.w > 0.5) {
    vec2 c = uPrev.xy;
    float R = max(uPrev.z, 0.6);
    float d = length(p - c);
    bool ok = uPrevOk > 0.5;
    float pulse = 0.5 + 0.5 * sin(uTime * 4.0);
    if (uPrev.w < 1.5) {
      vec3 col = ok ? vec3(0.45, 1.0, 0.55) : vec3(1.0, 0.34, 0.34);
      float rim = smoothstep(R * 0.55, R, d);
      ovAdd(acc, col, step(d, R) * (0.08 + 0.10 * rim));
      float ln = ovLine(abs(d - R), pw, 2.2) * ovDash(p, c, R, pw, 16.0, 0.6);
      ovAdd(acc, col, ln * 0.95);
      float core = ovLine(abs(d - 0.55), pw, 1.8);
      ovAdd(acc, col, step(d, 0.55) * 0.35 + core * 0.9);
    } else {
      vec3 col = ok ? vec3(1.0, 0.45, 0.16) : vec3(0.75, 0.75, 0.75);
      vec3 rc = ok ? vec3(1.0, 0.62, 0.30) : vec3(1.0, 0.35, 0.35);
      if (ok && uPrev.w > 2.5) {
        col = vec3(0.74, 0.26, 1.0);
        rc = vec3(0.95, 0.63, 1.0);
      }
      float fill = mix(0.34, 0.10, smoothstep(0.0, R, d));
      ovAdd(acc, col, step(d, R) * fill * (0.8 + 0.2 * pulse));
      ovAdd(acc, rc, ovLine(abs(d - R), pw, 2.6) * 0.95);
      ovAdd(acc, rc, ovLine(abs(d - R * 0.5), pw, 1.5) * ovDash(p, c, R * 0.5, pw, 14.0, 0.5) * 0.8);
      float cx = min(abs(p.x - c.x), abs(p.y - c.y));
      float arm = max(abs(p.x - c.x), abs(p.y - c.y));
      float cross = ovLine(cx, pw, 2.0) * step(arm, pw * 12.0) * step(pw * 3.0, arm);
      ovAdd(acc, vec3(1.0), cross * 0.9);
    }
  }
  return acc;
}
`;

// ───────────────────────── terrain ─────────────────────────

export const TERRAIN_VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vWorld = position;
  vNormal = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const TERRAIN_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D uBase;
uniform sampler2D uInfo;
uniform sampler2D uTerr;
uniform sampler2D uPal;
uniform vec2 uSize;
uniform vec3 uSun;
uniform float uTime;
uniform float uZoom;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uFogColor;
varying vec3 vWorld;
varying vec3 vNormal;
${GLSL_COMMON}
${GLSL_OVERLAY}

void main() {
  vec3 P = vWorld;
  vec2 uv = P.xz / uSize;
  vec2 fw = fwidth(P.xz);
  float pw = clamp(max(fw.x, fw.y), 0.01, 8.0);
  ivec2 ti = clamp(ivec2(floor(P.xz)), ivec2(0), ivec2(uSize) - 1);
  vec3 n = normalize(vNormal);
  float y = P.y;
  float dist = length(cameraPosition - P);
  float far = smoothstep(150.0, 600.0, dist);

  vec3 alb = texture2D(uBase, uv).rgb;
  vec4 inf = texelFetch(uInfo, ti, 0);
  float shadow = texture2D(uInfo, uv).r;
  int biome = int(inf.b * 255.0 / 42.0 + 0.5);
  int res = int(inf.g * 3.0 + 0.5);

  // Détail : bruit à trois échelles.
  float n1 = vnoise(P.xz * 1.9);
  float n2 = vnoise(P.xz * 5.3 + 7.0);
  float n3 = vnoise(P.xz * 13.1 + 3.0);
  float det = (n1 - 0.5) * 0.18 + (n2 - 0.5) * 0.13 + (n3 - 0.5) * 0.09 * (1.0 - far);
  alb *= 1.0 + det * (1.0 - 0.5 * far);

  bool land = y > 0.0;
  float slope = 1.0 - n.y;
  if (land) {
    float strata = 0.8 + 0.4 * vnoise(vec2(P.x * 0.7 + P.z * 0.5, y * 3.2));
    float rock = smoothstep(0.10, 0.34, slope) * smoothstep(0.6, 2.2, y);
    alb = mix(alb, vec3(0.34, 0.30, 0.27) * (0.62 + 0.8 * n2) * strata, rock * 0.92);
    float sn = smoothstep(9.4, 11.4, y + (n1 - 0.5) * 2.0) * (1.0 - smoothstep(0.20, 0.46, slope + (n2 - 0.5) * 0.12));
    alb = mix(alb, vec3(0.93, 0.95, 0.98), sn);
    if (biome != 5) {
      float beach = (1.0 - smoothstep(0.10, 0.46, y)) * 0.78;
      alb = mix(alb, vec3(0.86, 0.79, 0.57) * (0.92 + 0.2 * n2), beach);
    }
    alb *= 1.0 - 0.16 * (1.0 - smoothstep(0.04, 0.22, y));
  }

  float scar = 1.0 - texture2D(uInfo, uv).a;
  vec3 ash = mix(vec3(0.24, 0.19, 0.17), vec3(0.095, 0.083, 0.092), scar) * (0.62 + n2);
  alb = mix(alb, ash, smoothstep(0.04, 0.47, scar));
  // Territoire
  vec4 tr = texelFetch(uTerr, ti, 0);
  int owner = int(tr.r * 255.0 + 0.5);
  int bits = int(tr.g * 255.0 + 0.5);
  float rad = tr.b;
  vec3 pc = vec3(0.0);
  bool owned = owner > 0 && biome >= 2;
  if (owned) {
    pc = texelFetch(uPal, ivec2(owner, 0), 0).rgb;
    float lum = dot(alb, vec3(0.3, 0.55, 0.15));
    vec3 tint = pc * (0.30 + 1.0 * lum);
    alb = mix(alb, tint, 0.40);
    if ((bits & 64) != 0) {
      float stripe = smoothstep(0.65, 0.82, sin((P.x + P.z) * 2.1));
      alb = mix(alb, vec3(1., 0.55, 0.12), 0.08 + 0.32 * stripe);
    }
  }

  // Gisements : taches discrètes au centre de la tuile.
  float resGlow = 0.0;
  if (res > 0 && land) {
    vec2 fp = fract(P.xz) - 0.5;
    float d = length(fp) + (vnoise(P.xz * 6.0 + float(res) * 9.0) - 0.5) * 0.38;
    float a = (1.0 - smoothstep(0.16, 0.38, d)) * 0.8 * (1.0 - 0.45 * far);
    vec3 rc;
    if (res == 1) {
      rc = vec3(0.38, 0.42, 0.50); a *= 0.7;
    } else if (res == 2) {
      rc = vec3(0.45, 0.95, 0.25);
      resGlow = a * (0.55 + 0.25 * sin(uTime * 2.0 + float(ti.x + ti.y)));
    } else {
      rc = vec3(0.07, 0.06, 0.09) + vec3(0.05, 0.07, 0.14) * vnoise(P.xz * 14.0);
    }
    alb = mix(alb, rc, a);
  }

  // Éclairage : soleil + ambiance hémisphérique, ombres du relief cuites.
  float diff = max(dot(n, uSun), 0.0);
  float sunk = diff * mix(0.22, 1.0, shadow);
  vec3 amb = mix(vec3(0.28, 0.25, 0.24), vec3(0.42, 0.50, 0.62), n.y * 0.5 + 0.5);
  vec3 col = alb * (amb + vec3(1.0, 0.93, 0.80) * sunk * 1.25);
  float cloud = smoothstep(0.45, 0.9, vnoise(P.xz * 0.035 + uTime * vec2(0.018, 0.012)));
  col *= mix(vec3(1.0), vec3(0.78, 0.86, 0.96), cloud);
  col += vec3(0.4, 1.0, 0.25) * resGlow * 0.6;

  // Radiations : braises qui pulse.
  if (rad > 0.004 && land) {
    float pulse = 0.78 + 0.22 * sin(uTime * 2.6 + hash21(vec2(ti)) * 6.28);
    float a = min(0.45, rad * 0.6 + 0.06) * pulse * (0.75 + 0.5 * n2);
    col = mix(col, vec3(0.94, 0.43, 0.12), a);
    col += vec3(0.53, 0.16, 0.02) * a * 0.55;
  }

  // Frontières : trait net à l'intérieur de la tuile frontalière.
  if (owned && bits != 0) {
    vec2 f = fract(P.xz);
    float bw = clamp(pw * 1.7, 0.06, 0.5);
    float line = 0.0;
    float glow = 0.0;
    if ((bits & 1) != 0) { line = max(line, 1.0 - smoothstep(bw * 0.6, bw, f.y)); glow = max(glow, 1.0 - smoothstep(0.0, bw * 3.5, f.y)); }
    if ((bits & 2) != 0) { line = max(line, 1.0 - smoothstep(bw * 0.6, bw, 1.0 - f.y)); glow = max(glow, 1.0 - smoothstep(0.0, bw * 3.5, 1.0 - f.y)); }
    if ((bits & 4) != 0) { line = max(line, 1.0 - smoothstep(bw * 0.6, bw, f.x)); glow = max(glow, 1.0 - smoothstep(0.0, bw * 3.5, f.x)); }
    if ((bits & 8) != 0) { line = max(line, 1.0 - smoothstep(bw * 0.6, bw, 1.0 - f.x)); glow = max(glow, 1.0 - smoothstep(0.0, bw * 3.5, 1.0 - f.x)); }
    vec3 bc;
    if ((bits & 32) != 0) bc = mix(pc, vec3(1.0), 0.45);
    else if ((bits & 16) != 0) bc = mix(vec3(0.82, 1.0, 0.88), pc, 0.25);
    else bc = pc * 0.62;
    float dash = 1.0;
    if ((bits & 16) != 0 && (bits & 32) == 0) dash = step(0.5, fract((P.x + P.z) * 0.5));
    col = mix(col, pc * (0.5 + 0.7 * dot(col, vec3(0.33))) * 1.15, glow * 0.38);
    col = mix(col, bc, line * 0.93 * dash);
  }

  if (owned && tr.a > 0.0) {
    float wave = smoothstep(0.0, 1.0, tr.a);
    col = mix(col, pc, wave * 0.64);
    col += vec3(0.17, 0.18, 0.16) * smoothstep(0.68, 1.0, tr.a);
  }

  // Survol, aperçus : au-dessus de l'eau seulement (l'eau dessine les siens).
  if (y >= 0.0) {
    vec4 ov = overlay(P.xz, pw);
    col = mix(col, ov.rgb, ov.a);
  }

  col = applyFog(impactLight(col, P.xz), dist);
  gl_FragColor = vec4(col, 1.0);
}
`;

// ───────────────────────── eau ─────────────────────────

export const WATER_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WATER_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D uHeight;
uniform vec2 uSize;
uniform vec3 uSun;
uniform float uTime;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uFogColor;
varying vec3 vWorld;
${GLSL_COMMON}
${GLSL_OVERLAY}

// Gradient de la hauteur de houle (somme de sinus orientés).
vec2 waveGrad(vec2 p, float t, float amp, float pw) {
  vec2 g = vec2(0.0);
  vec2 d1 = normalize(vec2(1.0, 0.45));
  vec2 d2 = normalize(vec2(-0.6, 1.0));
  vec2 d3 = normalize(vec2(0.35, -1.0));
  vec2 d4 = normalize(vec2(-1.0, -0.3));
  // Chaque onde s'efface quand sa période approche la taille du pixel (k·pw ≳ 1) : plus de moiré en vue large.
  g += d1 * (0.050 * 0.55 * cos(dot(d1, p) * 0.55 + t * 0.9)) * (1.0 - smoothstep(0.10, 0.45, 0.55 * pw));
  g += d2 * (0.040 * 0.80 * cos(dot(d2, p) * 0.80 + t * 1.1)) * (1.0 - smoothstep(0.10, 0.45, 0.80 * pw));
  g += d3 * (0.030 * 1.70 * cos(dot(d3, p) * 1.70 - t * 1.5)) * (1.0 - smoothstep(0.10, 0.45, 1.70 * pw));
  g += d4 * (0.020 * 3.10 * cos(dot(d4, p) * 3.10 + t * 1.9)) * amp * (1.0 - smoothstep(0.10, 0.45, 3.10 * pw));
  float a = vnoise(p * 1.3 + vec2(t * 0.25, -t * 0.18));
  float b = vnoise(p * 1.3 + vec2(-t * 0.2, t * 0.3) + 17.0);
  g += (vec2(a, b) - 0.5) * 0.10 * amp * (1.0 - smoothstep(0.10, 0.45, 1.3 * pw));
  return g;
}

void main() {
  vec3 P = vWorld;
  vec2 p = P.xz;
  vec3 V3 = cameraPosition - P;
  float dist = length(V3);
  vec3 V = V3 / dist;
  vec2 fw = fwidth(p);
  float pw = clamp(max(fw.x, fw.y), 0.01, 8.0);

  bool inside = p.x >= 0.0 && p.y >= 0.0 && p.x <= uSize.x && p.y <= uSize.y;
  float h = texture2D(uHeight, p / uSize).r;
  float d = max(0.0, -h);
  // Même fond marin des deux côtés du bord de carte : la profondeur de couleur dc tend vers 3 sur les dernières
  // tuiles (≈ 8 % de la carte), puis reste à 3 au large. d (vraie profondeur) ne sert qu'à l'écume.
  vec2 ed = min(p, uSize - p);
  float dc = mix(3.0, d, smoothstep(0.0, max(24.0, 0.09 * min(uSize.x, uSize.y)), min(ed.x, ed.y)));
  if (!inside) d = 3.0;

  // Houle : l'amplitude fine s'efface avec la distance.
  float near = (1.0 - smoothstep(0.12, 0.5, pw)) * (1.0 - smoothstep(60.0, 450.0, dist));
  vec2 g = waveGrad(p, uTime, near, pw) * (0.35 + 0.65 * near);
  // En vue large la houle se réduit à un frémissement : le reflet reste large et sans stries.
  g *= mix(1.0, 0.12, smoothstep(0.05, 0.25, pw));
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

  // Couleur selon la profondeur.
  float t = 1.0 - exp(-dc * 1.55);
  vec3 shallow = vec3(0.12, 0.66, 0.72);
  vec3 deep = vec3(0.026, 0.128, 0.214);
  vec3 base = mix(shallow, deep, t);
  float sunk = clamp(dot(n, uSun), 0.0, 1.0);
  base *= (0.62 + 0.5 * sunk) * (0.92 + 0.16 * vnoise(p * 0.036 + uTime * 0.018));
  float caustic = abs(sin(p.x * 2.4 + uTime) + cos(p.y * 1.6 + uTime * 0.65 + 4.0 * g.y));
  base += vec3(0.08, 0.22, 0.21) * (1.0 - smoothstep(0.0, 0.16, caustic)) * near * exp(-dc * 2.0);

  float alpha = 0.52 + 0.48 * smoothstep(0.0, 0.66, dc);
  if (!inside) alpha = 1.0;

  // Reflet du ciel (Fresnel) et du soleil.
  vec3 R = reflect(-V, n);
  R.y = abs(R.y);
  float fres = 0.03 + 0.97 * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 5.0);
  vec3 sky = skyColor(R);
  vec3 col = mix(base, sky, clamp(fres * 0.9, 0.0, 0.85));
  float sr = max(dot(R, uSun), 0.0);
  // Reflet large et doux : l'exposant baisse et l'intensité est bornée quand la houle fine n'est plus résolue.
  float soft = 1.0 - near;
  float spec = pow(sr, mix(180.0, 40.0, soft)) * mix(1.6, 0.6, soft) + pow(sr, 14.0) * 0.12;
  spec = min(spec, 0.9);
  col += vec3(1.0, 0.92, 0.78) * spec;
  alpha = max(alpha, clamp(spec * 0.6 + fres * 0.5, 0.0, 1.0));

  // Écume à la côte : bande qui respire et lignes qui avancent vers la plage.
  float nz = vnoise(p * 2.4 + uTime * 0.12);
  float band = smoothstep(0.30, 0.02, d + (nz - 0.5) * 0.14);
  float ph = sin(d * 30.0 - uTime * 1.7 + vnoise(p * 1.2) * 6.0) * 0.5 + 0.5;
  float lines = smoothstep(0.62, 1.0, ph) * smoothstep(0.55, 0.12, d) * 0.55;
  float foam = clamp(band * 0.8 + lines, 0.0, 1.0) * (1.0 - 0.5 * smoothstep(80.0, 400.0, dist));
  // Le liseré des îles reste lisible sur la vue d’ensemble.
  float edge = 1.0 - smoothstep(0.01, 0.13 + min(0.20, pw * 0.24), d);
  foam = max(foam, edge * 0.68);
  col = mix(col, vec3(0.96, 0.98, 1.0) * (0.75 + 0.25 * sunk), foam);
  alpha = max(alpha, foam * 0.95);

  // Survol et aperçus sur l'eau.
  vec4 ov = overlay(p, pw);
  col = mix(col, ov.rgb, ov.a);
  alpha = max(alpha, ov.a);

  col = applyFog(impactLight(col, P.xz), dist);
  gl_FragColor = vec4(col, alpha);
}
`;

// ───────────────────────── ciel ─────────────────────────

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w * 0.99999;
}
`;

export const SKY_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform vec3 uSun;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vDir;
${GLSL_COMMON}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = skyColor(d);
  float s = max(dot(d, uSun), 0.0);
  col += vec3(1.0, 0.85, 0.6) * (pow(s, 600.0) * 2.0 + pow(s, 12.0) * 0.12);
  if (d.y < 0.0) col = uFogColor;
  gl_FragColor = vec4(col, 1.0);
}
`;
