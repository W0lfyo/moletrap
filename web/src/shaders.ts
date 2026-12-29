// The three programs that the graphics card runs to draw the fur. Written for Moletrap: no library, no picture, no model.
// All positions are in CSS pixels, from the top left of the window.

export const VERTEX = `#version 300 es
in vec2 corner;
out vec2 v;
void main() { v = corner * .5 + .5; gl_Position = vec4(corner, 0., 1.); }`;

/** Which way the hairs have been stroked. Each stroke pushes them its way, then they slowly stand back. */
export const STROKES = `#version 300 es
precision highp float;
in vec2 v;
out vec4 o;
uniform sampler2D before;
uniform vec2 pixel, R;
uniform float keep;
uniform vec4 segment[4]; // from, to
uniform vec4 push[4];    // direction, radius, strength

void main() {
  vec2 p = v * R, lean = texture(before, v).xy;
  vec2 around = (texture(before, v + vec2(pixel.x, 0.)).xy + texture(before, v - vec2(pixel.x, 0.)).xy
               + texture(before, v + vec2(0., pixel.y)).xy + texture(before, v - vec2(0., pixel.y)).xy) * .25;
  lean = mix(lean, around, .10) * keep;
  for (int i = 0; i < 4; i++) {
    float radius = push[i].z;
    if (radius < 1.) continue;
    vec2 a = segment[i].xy, ab = segment[i].zw - a;
    vec2 away = p - a - ab * clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-3), 0., 1.);
    float q = length(away) / radius;
    lean = mix(lean, push[i].xy + away / radius * .42, clamp(exp(-q * q * q) * push[i].w, 0., 1.));
  }
  o = vec4(lean, 0., 1.);
}`;

/** The coat. Each pixel looks through 11 to 17 thin layers, from the tip of the hairs down to the skin. */
export const FUR = `#version 300 es
precision highp float;
out vec4 o;

uniform sampler2D hairs;    // r: height of the hair at this point, g: its own shade
uniform sampler2D slow;     // soft noise
uniform sampler2D words;    // r: cream letters, g: pink letters, b: how much they are raised
uniform sampler2D oldWords; // what was written before
uniform sampler2D combed;   // the strokes

uniform vec2 R, hero, light;
uniform float ratio, t, scroll, cell, len, bend, relief;
uniform vec3 root, tip, ink, hot, hotRoot, hotTip, skin;
uniform float swap;         // 0 to 1: the new words grow from swapFrom
uniform vec2 swapFrom;
uniform float chaos;        // tangled hairs, while the contract compares
uniform float dye;          // radius of the pink around dyeFrom
uniform vec2 dyeFrom;
uniform vec4 mole[4];       // place, size, how high it pushes: first the one that wanders, then three partners
uniform vec4 noses;         // 0: hidden, up to 1: eyes only, above: the snout too
uniform vec4 head;          // place and size of the one that came up
uniform vec4 eye;           // where it looks, open eyelids, visible face
uniform vec2 paws;
uniform float fright;       // the talking mole is afraid of the report button
uniform vec3 spot;          // place and size of that mole
uniform vec4 quiet;         // center and half size of the small text

// A head is an egg, flatter below.
const float CHIN = .60;
vec2 egg(vec2 e) {
  if (e.y > 0.) e.y *= CHIN;
  e.x *= 1. + .10 * smoothstep(0., 1., -e.y);
  return e;
}
float outside(vec2 e) { return step(1., length(egg(e))); }

float bump(vec2 d, float r, out vec2 slope) {
  float q = dot(d, d) / (r * r);
  if (q >= 1.) { slope = vec2(0.); return 0.; }
  float f = 1. - q;
  slope = -4. * f * d / (r * r);
  return f * f;
}

float heightAt(vec2 p) {
  float h = 0.;
  vec2 slope;
  for (int i = 0; i < 4; i++) if (mole[i].w > .004) h += mole[i].w * mole[i].z * bump(p - mole[i].xy, mole[i].z, slope);
  if (head.z > 1. && p.y < hero.y - scroll) {
    vec2 e = egg((p - head.xy) / head.z);
    h += head.z * .62 * pow(max(0., 1. - dot(e, e)), .75);
  }
  return h;
}

// What is written at this point. New words spread like a wave.
float wave(vec2 p) { return swap * 1.45 - length(p - swapFrom) / length(R); }
vec2 onPaper(vec2 p) { return (p + vec2(0., scroll)) / hero; }
bool offPaper(vec2 u) { return u.y > 1. || u.y < 0.; }
vec2 inkAt(vec2 p, float shade) {
  vec2 u = onPaper(p);
  if (offPaper(u)) return vec2(0.);
  if (swap >= 1.) return texture(words, u).rg;
  return mix(texture(oldWords, u).rg, texture(words, u).rg, smoothstep(0., .10, wave(p) - shade * .24));
}
float raisedAt(vec2 p) {
  vec2 u = onPaper(p);
  if (offPaper(u)) return 0.;
  if (swap >= 1.) return texture(words, u).b;
  return mix(texture(oldWords, u).b, texture(words, u).b, smoothstep(0., .25, wave(p) - .08));
}

// A shiny black eye with two reflections. k scales the details.
vec3 eyeball(vec3 c, vec2 e, float r, float lit, float hair) {
  float l = length(e) + hair;
  vec3 ball = vec3(.006, .004, .004) + vec3(.13, .075, .065) * pow(clamp(l / r, 0., 1.), 4.) * smoothstep(-.01, .075, e.y);
  ball = mix(ball, vec3(1.), lit * (1. - smoothstep(.016, .0225, length(e - vec2(-.022, -.027)))));
  ball = mix(ball, vec3(.8), lit * .6 * (1. - smoothstep(.006, .0115, length(e - vec2(.023, .025)))));
  return mix(c, ball, 1. - smoothstep(r * .93, r * 1.03, l));
}

// The pink end of the nose, wet, with two nostrils.
vec3 snout(vec3 c, vec2 n, float hair, float on) {
  vec2 z = n / vec2(.128, .104);
  z.x *= 1. + .26 * z.y;
  float l = length(z) + (hair - .5) * .05;
  c *= 1. - .55 * on * (1. - smoothstep(.9, 1.7, length((n - vec2(0., .040)) / vec2(.13, .108))));
  float seen = (1. - smoothstep(.93, 1.0, l)) * on;
  if (seen <= 0.) return c;
  vec3 normal = normalize(vec3(z * .95, sqrt(max(.02, 1. - l * l * .92))));
  float d = clamp(dot(normal, normalize(vec3(light, .7))) * .62 + .42, 0., 1.2);
  vec3 b = mix(skin * vec3(.62, .36, .34), skin * 1.08, d);
  b = mix(b, vec3(1.), (1. - smoothstep(.10, .34, length((z - vec2(-.30, -.46)) / vec2(1.5, .8)))) * .80);
  for (int i = 0; i < 2; i++) {
    vec2 hole = (n - vec2(i == 0 ? -.030 : .030, .050)) / vec2(.0135, .0115);
    b = mix(b, skin * vec3(.42, .17, .16), .9 * (1. - smoothstep(.6, 1.15, length(hole))));
  }
  return mix(c, b, seen);
}

// A hand: one palm and five fingers, melted together, with claws. side is -1 or 1.
const vec2 FINGERS[5] = vec2[5](vec2(-.185, -.10), vec2(-.095, -.185), vec2(.012, -.205), vec2(.115, -.165), vec2(.185, -.065));
const float SIZES[5] = float[5](.090, .094, .094, .090, .080);
float hand(vec2 p, float side) {
  vec2 q = p - vec2(side * paws.x, paws.y);
  q.x *= side;
  vec2 d = (q - vec2(0., .055)) / .235;
  float f = exp(-dot(d, d) * 4.6);
  for (int i = 0; i < 5; i++) {
    d = (q - FINGERS[i]) / SIZES[i];
    f += .80 * exp(-dot(d, d) * 4.6);
  }
  return pow(f, .25);
}
vec3 hands(vec3 c, vec2 face, float on) {
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? -1. : 1.;
    vec2 q = face - vec2(side * paws.x, paws.y);
    if (length(q) > .45) continue;
    q.x *= side;
    for (int j = 0; j < 5; j++) {
      vec2 along = normalize(FINGERS[j] - vec2(0., .10)), from = FINGERS[j] + along * .045;
      float u = clamp(dot(q - from, along) / .095, 0., 1.), width = .026 * (1. - u * u) + .003;
      vec2 z = q - from - along * u * .095;
      vec3 claw = mix(vec3(.60, .40, .31), vec3(1., .90, .80), clamp(.62 - z.x / width * .45 * side - u * .1, 0., 1.));
      c *= 1. - .25 * (1. - smoothstep(.9, 2.4, length(z - vec2(.008 * side, .012)) / width)) * on;
      c = mix(c, claw, (1. - smoothstep(.85, 1.05, length(z) / width)) * on);
    }
    float f = hand(face, side);
    c *= 1. - .42 * smoothstep(.30, .62, hand(face - vec2(.03, .05), side)) * on;
    float seen = smoothstep(.40, .425, f) * on;
    if (seen <= 0.) continue;
    vec2 e = vec2(.006, 0.);
    vec3 normal = normalize(vec3(-vec2(hand(face + e.xy, side) - f, hand(face + e.yx, side) - f) / e.x * .13, 1.));
    vec3 b = mix(skin * vec3(.60, .34, .32), skin * 1.10, smoothstep(.1, .95, clamp(dot(normal, normalize(vec3(light, .75))), 0., 1.)));
    b += .30 * pow(clamp(dot(normal, normalize(vec3(light, 1.9))), 0., 1.), 46.);
    c = mix(c, b * mix(.72, 1., smoothstep(.40, .60, f)), seen);
  }
  return c;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, R.y * ratio - gl_FragCoord.y) / ratio;
  vec2 toLight = normalize(light);
  vec3 L = normalize(vec3(light, .80));
  // The first screen ends with a fold: the head and its hands stay above it.
  float above = step(p.y, hero.y - scroll);

  // 1. The ground: bumps for the moles below, a head for the one that came up.
  vec2 slope = vec2(0.), g;
  float height = 0.;
  for (int i = 0; i < 4; i++) if (mole[i].w > .004) {
    float a = mole[i].w * mole[i].z;
    height += a * bump(p - mole[i].xy, mole[i].z, g);
    slope += a * g;
  }
  vec2 warp = slope * bend;
  vec2 face = vec2(9.);
  float rim = 0.;
  if (head.z > 1.) {
    face = (p - head.xy) / head.z;
    vec2 e = egg(face), down = vec2(e.x, e.y * (face.y > 0. ? CHIN : 1.));
    float q = above > 0. ? dot(e, e) : 9.;
    if (q < 1.) {
      rim = smoothstep(.55, 1., q);
      float f = max(1. - q, .14);
      height += head.z * .62 * pow(f, .75);
      slope -= down * .93 * pow(f, -.25);
      vec2 muzzle = face - vec2(0., .26);
      float z = dot(muzzle, muzzle) / .17;
      if (z < 1.) {
        slope -= 1.2 * (1. - z) * muzzle / .17;
        height += head.z * .30 * (1. - z) * (1. - z);
      }
    } else {
      // The coat of the page rises around the neck.
      float l = sqrt(q);
      rim = 1. - smoothstep(1., 1. + 36. / head.z, l);
      slope -= down / l * 1.52 * rim;
    }
  }
  float shadow = 0.;
  for (int i = 1; i < 5; i++) {
    float far = float(i) * 26.;
    float higher = smoothstep(0., 34., heightAt(p + toLight * far) - height - far * .55);
    shadow = max(shadow, higher * (1. - float(i) * .13) * (head.z > 1. ? above : 1.));
  }

  // 2. The letters are raised too.
  vec2 seen = p + warp, letters = inkAt(seen, .5);
  float letter = max(letters.r, letters.g), raised = raisedAt(seen);
  slope += relief / 6. * vec2(raisedAt(seen + vec2(3., 0.)) - raisedAt(seen - vec2(3., 0.)),
                              raisedAt(seen + vec2(0., 3.)) - raisedAt(seen - vec2(0., 3.)));
  shadow = max(shadow, smoothstep(.10, .75, raisedAt(seen + toLight * 11.) - raised) * .62);
  vec3 N = normalize(vec3(-slope, 1.));

  // 3. Which way the hairs lie: the coat, a little wind, the ground, then the hand of the visitor.
  float angle = (texture(slow, p / 1500. + vec2(.13, .4)).r - .5) * 2.1 + .22;
  vec2 nap = vec2(sin(angle), cos(angle)) * .66;
  nap += (texture(slow, p / 820. - vec2(t * .020, t * .011)).g - .5) * vec2(.75, .30);
  nap *= 1. - .80 * sin(clamp((wave(p) - .12) / .22, 0., 1.) * 3.14159);
  if (chaos > .004) {
    float b = 16. * (texture(slow, p / 620. + vec2(t * .05, -t * .03)).r + texture(slow, p / 270. - vec2(t * .06, t * .02)).g * .5);
    nap = mix(nap, vec2(cos(b), sin(b)) * .86, chaos * (1. - letter * .85));
  }
  nap -= slope * .42;
  float bristle = 0.;
  if (fright > .004) {
    vec2 d = (p - spot.xy) / spot.z;
    bristle = fright * (1. - smoothstep(.75, 1.25, length(d)));
    vec2 shiver = texture(slow, p / 74. + vec2(t * .9, -t * .7) * .02).rg - .5;
    nap = mix(nap, d * .55 + shiver * 3.2, bristle);
  }
  vec2 stroke = texture(combed, p / R).xy;
  float stroked = length(stroke);
  nap = mix(nap, stroke / max(stroked, .001) * min(stroked, 1.) * .95, min(1., stroked * 1.25));
  nap *= min(1., .98 / max(length(nap), .001));

  // Velvet: bright against the light, dark along it.
  float satin = mix(.48, 1.62, smoothstep(-.95, .95, -dot(nap, toLight))) * mix(1., 1.18, min(stroked, 1.));
  satin = mix(satin, 1., min(1., length(slope) * .8));

  // 4. Down through the hairs.
  float reach = len * (1. + .35 * raised + 1.3 * rim + 1.25 * bristle);
  vec3 H = normalize(L + vec3(0., 0., 1.)), light3 = vec3(0.);
  float cover = 0.;
  bool touched = false;
  float dyed = smoothstep(-26., 0., dye - length(p - dyeFrom) - 15.) * (1. - (1. - outside(face)) * above);
  vec3 low = mix(root, hotRoot, dyed), high = mix(tip, hotTip, dyed);
  // Letters and heads are looked at from close: they get more layers than the ground around them.
  float ownHead = (1. - smoothstep(.90, 1., length(egg(face)))) * above;
  float detail = clamp(max(max(raised * 1.6, letter), max(ownHead * .55, rim)), 0., 1.);
  float layers = floor(mix(11., 17., smoothstep(0., .25, detail)));
  vec2 lie = nap * reach;
  float bump = min(1., length(slope) * 1.1);
  for (float i = .5; i < layers; i++) {
    float h = 1. - i / layers;
    vec2 q = p - lie * h * (.30 + .70 * h);
    vec4 hair = texture(hairs, (q + vec2(0., scroll)) / (128. * cell));
    float k = smoothstep(h - .01, h + .15, hair.r);
    if (k < .01) continue;
    if (!touched) {
      // The first hair met gives the colors: they follow the hair, so every edge is furry.
      touched = true;
      vec2 e = (q - head.xy) / max(head.z, 1.), written = inkAt(q + warp, hair.g);
      float own = head.z > 1. ? (1. - smoothstep(.985, 1.0, length(egg(e)) + (hair.g - .5) * .012)) * step(q.y, hero.y - scroll) : 0.;
      dyed = smoothstep(-26., 0., dye - length(q - dyeFrom) - hair.g * 30.) * (1. - own);
      low = mix(root, hotRoot, dyed);
      high = mix(tip, hotTip, dyed);
      high = mix(high, mix(ink, root * .9, dyed), written.r);
      low = mix(low, mix(ink * vec3(.50, .40, .34), root * .6, dyed), written.r);
      high = mix(high, hot, written.g);
      low = mix(low, hot * vec3(.55, .34, .32), written.g);
      high *= .86 + .28 * hair.g;
      float muzzle = (1. - smoothstep(.17, .36, length(e - vec2(0., .30)))) * own * .85;
      high = mix(high, skin, muzzle);
      low = mix(low, skin * .55, muzzle);
    }
    vec3 T = normalize(vec3(nap * (.35 + 1.5 * h), 1.) + N * .55);
    float along = dot(T, L), half_ = dot(T, H);
    float diffuse = mix(sqrt(max(0., 1. - along * along)), 1., bump);
    float edge = max(0., 1. - half_ * half_), shine = edge * edge * edge * sqrt(edge), spark = shine * shine;
    vec3 color = mix(low, high, smoothstep(.12, .95, h)) * (.60 + .62 * diffuse) * mix(.55, 1., smoothstep(0., .90, h));
    color += high * shine * 1.15 * h * h + mix(high, vec3(1.), .35) * spark * spark * shine * .42 * h * h;
    k *= 1. - cover;
    light3 += color * k;
    cover += k;
    if (cover > .97) break;
  }
  light3 += (1. - cover) * low * .10;
  vec3 flat_ = mix(low, high, .50) * .80;
  if (!touched) light3 = flat_;

  // 5. The lamp.
  float facing = clamp(dot(N, L) / L.z, 0., 1.9);
  float lamp = mix(.27, 1., smoothstep(-.05, 1., facing)) * (1. + max(facing - 1., 0.) * 1.35) * (1. - shadow * .42);
  lamp *= mix(1.10, .80, smoothstep(.1, 1.1, length((p - vec2(R.x * .34, R.y * .22)) / R)));
  if (fright > .004) {
    // The room goes dark, and one beam is left, on the mole.
    float beam = 1. - smoothstep(1.05, 1.75, length((p - spot.xy) / spot.z));
    lamp *= mix(1., mix(mix(.20, .62, letter), 1.75, beam), fright);
  }
  vec3 c = mix(mix(light3, flat_, .46), light3, detail) * satin * lamp;

  // 6. Calmer behind the small text, so that it stays easy to read.
  vec2 d = abs(p - quiet.xy) - quiet.zw;
  float calm = 1. - smoothstep(-30., 130., length(max(d, 0.)) + min(max(d.x, d.y), 0.));
  calm = max(calm, (1. - smoothstep(26., 84., p.y + scroll)) * .92) * (1. - max(letter, min(1., raised * 1.5)));
  vec3 smooth_ = mix(mix(root, tip, .42) * .74, mix(hotRoot, hotTip, .62) * .92, dyed) * mix(satin, 1., .5) * lamp;
  c = mix(c, smooth_, calm * .78 * (1. - rim) * max(1. - above, outside(face)));

  // 7. Faces: whole for the one that came up, only a nose or eyes for those below.
  float hair = texture(hairs, (p + vec2(0., scroll)) / (128. * cell)).r - .5;
  if (eye.w > .01 && above > 0.) {
    if (eye.z > .002) for (int i = 0; i < 2; i++) {
      vec2 e = (face - vec2(i == 0 ? -.30 : .30, -.02) - eye.xy * .016) * 1.62;
      e.y /= max(eye.z, .05);
      c *= 1. - .5 * (1. - smoothstep(.07, .13, length(e)));
      c = eyeball(c, e * .95, .076, smoothstep(.25, .6, eye.z), hair * .007);
    }
    c = snout(c, (face - vec2(0., .30) - eye.xy * .045) * .96, hair + .5, eye.w);
    c = hands(c, face, eye.w);
  }
  for (int i = 0; i < 3; i++) {
    float on = noses[i];
    vec2 z = (p - mole[i + 1].xy) / mole[i + 1].z;
    if (on < .01 || mole[i + 1].w < .02 || length(z) > .7) continue;
    float open = min(on, 1.), talk = clamp((on - 1.) * 3., 0., 1.);
    for (int j = 0; j < 2; j++) {
      vec2 e = z - vec2(j == 0 ? -.235 : .235, -.10) - eye.xy * .035;
      e.y /= max(open, .04);
      e /= 1. + 1.05 * fright * step(1.05, on);
      c *= 1. - .6 * (1. - smoothstep(.06, .17, length(e))) * open;
      c = eyeball(c, e, .071, smoothstep(.25, .6, open), hair * .012);
    }
    if (talk > .02) c = mix(c, snout(c, (z - vec2(0., .17) - eye.xy * .06) / (.35 + .65 * talk), hair + .5, 1.), smoothstep(0., .5, talk));
  }
  o = vec4(pow(clamp(c, 0., 1.), vec3(.4545)), 1.);
}`;
