import * as THREE from 'three';

/** Uniforms partagés par le terrain, l'eau et le ciel (mêmes objets : une mise à jour sert partout). */
export interface SharedUniforms {
  [k: string]: THREE.IUniform;
  uStorm: { value: THREE.Vector3 };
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
    uStorm: { value: new THREE.Vector3() },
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
uniform vec3 uStorm;
// Bande de pluie locale, à la même échelle que la simulation. Les contours de visée passent au-dessus.
vec3 weather(vec3 col, vec2 p, float pw) {
  if (uStorm.z <= 0.) return col;
  float d = length(p - uStorm.xy) - uStorm.z;
  if (d > 6. * pw) return col;
  float mask = 1. - smoothstep(-uStorm.z * .24, 0., d);
  float veil = vnoise(p * .052 + uTime * vec2(.052, .025));
  col = mix(col, col * vec3(.55,.69,.88) + vec3(.035,.07,.12), mask * (.55 + .44 * veil));
  vec2 q = vec2(p.x + p.y * .32, p.y) / max(pw, .11);
  vec2 cell = vec2(q.x / 16., (q.y - uTime * 88.) / 46.);
  float offset = hash21(floor(cell));
  vec2 drop = abs(fract(cell) - vec2(.12 + .76 * offset, .5));
  float rain = (1. - smoothstep(.01,.08,drop.x)) * (1. - smoothstep(.02,.18,drop.y));
  col += vec3(.13,.21,.27) * rain * mask;
  return mix(col, vec3(.59,.87,1.), .83 * (1. - smoothstep(.35,1.65,abs(d)/pw)));
}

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
  float overview = 1.0 - smoothstep(3.0, 13.0, uZoom);
  float detail = 1.0 - smoothstep(.04, .30, pw);

  vec3 alb = texture2D(uBase, uv).rgb;
  vec4 inf = texelFetch(uInfo, ti, 0);
  float shadow = texture2D(uInfo, uv).r;
  int biome = int(inf.b * 255.0 / 42.0 + 0.5);
  int res = int(inf.g * 3.0 + 0.5);

  // Limiter les détails plus petits qu'un pixel pour stabiliser la carte en mouvement.
  float n1 = vnoise(P.xz * .75);
  float n2 = detail > .01 ? mix(.5, vnoise(P.xz * 3.2 + 7.), detail) : .5;
  alb *= 1. + ((n1 - .5) * .11 + (n2 - .5) * .09) * (1. - .8 * overview);

  bool land = y > 0.0;
  float slope = 1.0 - n.y;
  if (land) {
    float strata = .92 + .16 * vnoise(vec2(P.x * .34 + P.z * .24, y * 1.4));
    float rock = smoothstep(.045,.31,slope) * smoothstep(.65, 2.4, y);
    vec3 stone = mix(vec3(.32,.33,.40), vec3(.55,.56,.58), smoothstep(1.,9.,y));
    alb = mix(alb, stone * strata, rock * .90);
    float sn = smoothstep(8.45,10.3,y + (n1 - .5) * 1.5) * (1. - smoothstep(.22,.55,slope));
    alb = mix(alb, vec3(.88,.94,1.), sn);
    if (biome != 5) {
      float beach = (1.0 - smoothstep(.07,.31,y)) * .78;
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
  if (owned) pc = texelFetch(uPal, ivec2(owner, 0), 0).rgb;

  // Gisements : taches discrètes au centre de la tuile.
  float resGlow = 0.0;
  if (res > 0 && land && uZoom > 3.) {
    vec2 fp = fract(P.xz) - 0.5;
    float d = length(fp) + (vnoise(P.xz * 6.0 + float(res) * 9.0) - 0.5) * 0.38;
    float a = (1.0 - smoothstep(0.16, 0.38, d)) * 0.8 * smoothstep(3., 7., uZoom);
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
  float diff = clamp(dot(n, uSun) * .83 + .17, 0., 1.);
  float lit = diff * mix(.43, 1., shadow);
  vec3 amb = mix(vec3(.42,.48,.60),vec3(.50,.57,.65), n.y);
  vec3 col = alb * (amb + vec3(.97,.88,.69) * lit);
  float cloud = smoothstep(.45, .90, vnoise(P.xz * .035 + uTime * vec2(.018,.012)));
  col *= mix(vec3(1.), vec3(.87,.91,.98), cloud);

  // La couleur de la nation reste stable sur les versants à l'ombre.
  if (owned && land) {
    float relief = clamp(.68 + lit * .42 + .17 * (n.y - .7), .58, 1.11);
    vec3 wash = mix(pc * relief, col, .08);
    float weight = mix(.56,.85,overview) * (1. - .62 * scar);
    weight *= 1. - .31 * smoothstep(8.,11.,y);
    col = mix(col, wash, weight);
    if ((bits & 64) != 0) {
      float stripe = smoothstep(.40,.65,sin((P.x + P.z) * 1.35));
      col = mix(col, vec3(1.,.62,.17), .12 + .38 * stripe);
    }
  }
  col += vec3(.4,1.,.25) * resGlow * .6;
  col = weather(col, P.xz, pw);

  // Radiations : braises qui pulse.
  if (rad > 0.004 && land) {
    float pulse = 0.78 + 0.22 * sin(uTime * 2.6 + hash21(vec2(ti)) * 6.28);
    float a = min(0.45, rad * 0.6 + 0.06) * pulse * (0.75 + 0.5 * n2);
    col = mix(col, vec3(0.94, 0.43, 0.12), a);
    col += vec3(0.53, 0.16, 0.02) * a * 0.55;
  }

  // Filet bicolore sur le bord intérieur de chaque camp, même sur des teintes proches.
  if (owned && (bits & 15) != 0) {
    vec2 f = fract(P.xz);
    float d = 2.;
    if ((bits & 1) != 0) d = min(d, f.y);
    if ((bits & 2) != 0) d = min(d, 1. - f.y);
    if ((bits & 4) != 0) d = min(d, f.x);
    if ((bits & 8) != 0) d = min(d, 1. - f.x);
    float scale = clamp(pw, .018, .28);
    float edge = 1. - smoothstep(1.15, 2.25, d / scale);
    float ink = 1. - smoothstep(.18, .90, d / scale);
    vec3 line = mix(pc,vec3(1.), (bits & 32) != 0 ? .85 : .39);
    if ((bits & 16) != 0) line = mix(line, vec3(.64,1.,.78), step(.5,fract((P.x+P.z)*.32)));
    col = mix(col, line, edge * .94);
    col = mix(col, vec3(.025,.069,.13), ink * .87);
  }

  if (owned && tr.a > 0.0) {
    float wave = smoothstep(0.0, 1.0, tr.a);
    col = mix(col, pc, wave * .42);
    col += vec3(.27,.29,.26) * smoothstep(.52, 1., tr.a);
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
  float t = smoothstep(.09, 1.85, dc);
  vec3 shelf = mix(vec3(.11,.64,.68), vec3(.045,.34,.51), smoothstep(.01,.74,dc));
  vec3 base = mix(shelf, vec3(.033,.128,.255), t);
  float sunk = clamp(dot(n, uSun), 0.0, 1.0);
  base *= (0.62 + 0.5 * sunk) * (0.92 + 0.16 * vnoise(p * 0.036 + uTime * 0.018));
  float caustic = abs(sin(p.x * 2.4 + uTime) + cos(p.y * 1.6 + uTime * 0.65 + 4.0 * g.y));
  base += vec3(0.08, 0.22, 0.21) * (1.0 - smoothstep(0.0, 0.16, caustic)) * near * exp(-dc * 2.0);

  float alpha = .77 + .23 * smoothstep(0., .45, dc);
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
  spec = min(spec, .32) * (.25 + .75 * near);
  col += vec3(1.0, 0.92, 0.78) * spec;
  alpha = max(alpha, clamp(spec * 0.6 + fres * 0.5, 0.0, 1.0));

  // Liseré clair et seconde vague discontinue près des plages.
  float nz = vnoise(p * 1.12 + uTime * .10);
  float surf = d + (nz - .5) * .075 * near;
  float edge = 1. - smoothstep(.025,.112 + min(.048, pw * .18),surf);
  float ph = .19 + .025 * sin(uTime * 1.3 + nz * 5.);
  float foam = edge * .85 + near * .33 * (1. - smoothstep(.005,.031,abs(surf - ph))) * nz;
  col = mix(col, vec3(.83,.99,1.), foam);
  col = weather(col, p, pw);
  alpha = max(alpha, foam);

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
