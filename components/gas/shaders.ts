/** Shared by every pass: a quad over the whole target, with the four neighbouring texels. */
export const VERTEX = `
precision highp float;
attribute vec2 aPosition;
varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;
uniform vec2 texelSize;
void main () {
  vUv = aPosition * 0.5 + 0.5;
  vL = vUv - vec2(texelSize.x, 0.0);
  vR = vUv + vec2(texelSize.x, 0.0);
  vT = vUv + vec2(0.0, texelSize.y);
  vB = vUv - vec2(0.0, texelSize.y);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const HEADER = `
precision highp float;
varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;`;

/** Adds a soft round puff of `color` to a field. */
const splat = `${HEADER}
uniform sampler2D uTarget;
uniform float aspectRatio;
uniform vec3 color;
uniform vec2 point;
uniform float radius;
void main () {
  vec2 p = vUv - point;
  p.x *= aspectRatio;
  vec3 base = texture2D(uTarget, vUv).xyz;
  gl_FragColor = vec4(base + exp(-dot(p, p) / radius) * color, 1.0);
}`;

/** Carries a field along the velocity field and fades it. */
const advection = `${HEADER}
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform sampler2D uObstacle;
uniform vec2 texelSize;
uniform vec2 obstacleTexel;
uniform float dt;
uniform float dissipation;
void main () {
  float solid = step(0.5, texture2D(uObstacle, vUv).a);
  vec2 flow = texture2D(uVelocity, vUv).xy;
  float L = texture2D(uObstacle, vUv - vec2(obstacleTexel.x, 0.0)).a;
  float R = texture2D(uObstacle, vUv + vec2(obstacleTexel.x, 0.0)).a;
  float B = texture2D(uObstacle, vUv - vec2(0.0, obstacleTexel.y)).a;
  float T = texture2D(uObstacle, vUv + vec2(0.0, obstacleTexel.y)).a;
  vec2 normal = vec2(R - L, T - B);
  float edge = length(normal);
  if (edge > 0.0) {
    normal /= edge;
    flow -= normal * max(dot(flow, normal), 0.0);
  }

  vec2 coord = vUv - dt * flow * texelSize;
  float sourceBlocked = step(0.5, texture2D(uObstacle, coord).a);
  coord = mix(coord, vUv, sourceBlocked);
  gl_FragColor = (1.0 - solid) * texture2D(uSource, coord) / (1.0 + dissipation * dt);
}`;

/** How strongly the velocity field spins at each texel. */
const curl = `${HEADER}
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uVelocity, vL).y;
  float R = texture2D(uVelocity, vR).y;
  float T = texture2D(uVelocity, vT).x;
  float B = texture2D(uVelocity, vB).x;
  gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}`;

/** Pushes the velocity towards where it already spins, which keeps small swirls alive. */
const vorticity = `${HEADER}
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform float swirl;
uniform float dt;
void main () {
  float L = texture2D(uCurl, vL).x;
  float R = texture2D(uCurl, vR).x;
  float T = texture2D(uCurl, vT).x;
  float B = texture2D(uCurl, vB).x;
  float C = texture2D(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= swirl * C;
  force.y *= -1.0;
  vec2 velocity = texture2D(uVelocity, vUv).xy + force * dt;
  gl_FragColor = vec4(clamp(velocity, -1000.0, 1000.0), 0.0, 1.0);
}`;

/** How much the velocity field piles up or thins out at each texel. */
const divergence = `${HEADER}
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uVelocity, vL).x;
  float R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y;
  float B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;
  if (vL.x < 0.0) { L = -C.x; }
  if (vR.x > 1.0) { R = -C.x; }
  if (vT.y > 1.0) { T = -C.y; }
  if (vB.y < 0.0) { B = -C.y; }
  gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}`;

/** Scales a field down by `value`. */
const decay = `${HEADER}
uniform sampler2D uTexture;
uniform float value;
void main () {
  gl_FragColor = value * texture2D(uTexture, vUv);
}`;

/** One relaxation step towards the pressure that cancels the divergence. */
const pressure = `${HEADER}
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
void main () {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;
  float divergence = texture2D(uDivergence, vUv).x;
  gl_FragColor = vec4((L + R + B + T - divergence) * 0.25, 0.0, 0.0, 1.0);
}`;

/** Removes the pressure gradient from the velocity, which leaves it free of divergence. */
const gradientSubtract = `${HEADER}
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;
  vec2 velocity = texture2D(uVelocity, vUv).xy - vec2(R - L, T - B);
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}`;

// The dye is light added over a transparent canvas: its brightest channel is its coverage, so
// thin smoke is a pale tint of the page ground and overlapping hues glow towards white.
const display = `${HEADER}
uniform sampler2D uTexture;
uniform float uOpacity;
void main () {
  vec3 color = max(texture2D(uTexture, vUv).rgb, 0.0);

  // Light the dye as a relief: flat areas stay bright, steep edges darken.
  float dx = length(texture2D(uTexture, vR).rgb) - length(texture2D(uTexture, vL).rgb);
  float dy = length(texture2D(uTexture, vT).rgb) - length(texture2D(uTexture, vB).rgb);
  vec3 normal = normalize(vec3(dx, dy, length(vR - vL)));
  color *= clamp(normal.z + 0.7, 0.7, 1.0);

  // Half a level of noise hides the 8-bit steps that show as contour lines while the dye fades.
  float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float alpha = max(color.r, max(color.g, color.b));
  gl_FragColor = max(vec4(color, alpha) * uOpacity + (noise - 0.5) / 255.0, 0.0);
}`;

/** Orientation and projection shared by voxel rendering and collision passes. */
const VOXEL_TRANSFORM = `
vec3 voxelTransform(vec3 p, float time) {
  float frontNow =
    (1.0 - step(0.5, abs(uShape - 1.0)))
    + (1.0 - step(0.5, abs(uShape - 4.0)));
  float frontNext =
    (1.0 - step(0.5, abs(uNextShape - 1.0)))
    + (1.0 - step(0.5, abs(uNextShape - 4.0)));
  float faceCamera = clamp(mix(frontNow, frontNext, uMorph), 0.0, 1.0);
  float turn = time * uSpin * (1.0 - faceCamera);
  float cy = cos(turn);
  float sy = sin(turn);
  p.xz = mat2(cy, sy, -sy, cy) * p.xz;
  float tilt = 0.5 * (1.0 - faceCamera);
  float cx = cos(tilt);
  float sx = sin(tilt);
  p.yz = mat2(cx, sx, -sx, cx) * p.yz;
  return p;
}
vec2 voxelUv(vec3 placed, float aspect) {
  float w = 28.0 - placed.z;
  return uCenter + vec2(placed.x / aspect, placed.y) * (uRadius / w);
}`;

/** One block of the cube. `aPosition` is a corner and `aIndex` identifies the voxel. */
export const VOXEL_VERTEX = `
precision highp float;
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute float aIndex;
uniform float uTime;
uniform float uAspect;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uWobble;
uniform float uBlockScale;
uniform float uSpin;
uniform float uCells;
uniform float uIntro;
uniform float uShape;
uniform float uNextShape;
uniform float uMorph;
uniform vec3 uColor;
uniform vec3 uTop;
varying vec3 vColor;
varying vec3 vNormal;
varying float vBevel;
varying float vPulse;
varying float vDepth;
${VOXEL_TRANSFORM}

vec3 formation(float shape, vec3 cube, float index, float random) {
  // Cube.
  if (shape < 0.5) return cube;

  // Smiley: a shallow round face, two raised eyes and a curved mouth.
  if (shape < 1.5) {
    if (index < 320.0) {
      float radius = sqrt((index + 0.5) / 320.0) * 3.65;
      float angle = index * 2.399963;
      return vec3(cos(angle) * radius, sin(angle) * radius, (random - 0.5) * 0.3);
    }
    if (index < 384.0) {
      float eye = index - 320.0;
      return vec3(-1.3 + (mod(eye, 8.0) - 3.5) * 0.11, 1.15 + (floor(eye / 8.0) - 3.5) * 0.11, 0.85);
    }
    if (index < 448.0) {
      float eye = index - 384.0;
      return vec3(1.3 + (mod(eye, 8.0) - 3.5) * 0.11, 1.15 + (floor(eye / 8.0) - 3.5) * 0.11, 0.85);
    }
    float mouth = index - 448.0;
    float t = mod(mouth, 32.0) / 31.0 * 2.0 - 1.0;
    float thickness = floor(mouth / 32.0) * 0.14;
    return vec3(t * 2.35, -0.65 - sqrt(max(1.0 - t * t, 0.0)) * 1.25 - thickness, 0.92);
  }

  // Pyramid.
  if (shape < 2.5) {
    float level = clamp(cube.y / 7.0 + 0.5, 0.0, 1.0);
    float taper = mix(1.0, 0.12, level);
    return vec3(cube.x * taper, cube.y, cube.z * taper);
  }

  // Torus.
  if (shape < 3.5) {
    float majorAngle = floor(index / 16.0) / 32.0 * 6.283185;
    float minorAngle = mod(index, 16.0) / 16.0 * 6.283185;
    float ring = 2.65 + cos(minorAngle) * 0.92;
    return vec3(cos(majorAngle) * ring, sin(minorAngle) * 0.92, sin(majorAngle) * ring);
  }

  // Ball: an even Fibonacci distribution over a sphere.
  float y = 1.0 - 2.0 * (index + 0.5) / 512.0;
  float radius = sqrt(max(1.0 - y * y, 0.0));
  float angle = index * 2.399963;
  return vec3(cos(angle) * radius, y, sin(angle) * radius) * 3.15;
}

float formationFeature(float shape, float index) {
  if (shape > 0.5 && shape < 1.5 && index >= 320.0) return 1.0;
  return 0.0;
}

void main () {
  float column = mod(aIndex, uCells);
  float row = mod(floor(aIndex / uCells), uCells);
  float layer = floor(aIndex / (uCells * uCells));
  vec3 center = vec3(column, row, layer) - (uCells - 1.0) * 0.5;
  float shell = max(abs(center.x), max(abs(center.y), abs(center.z))) / ((uCells - 1.0) * 0.5);

  // Surface blocks float independently. A few live just outside the cube, like the loose voxels
  // around the reference.
  float phase = aIndex * 1.618;
  float random = fract(sin(aIndex * 91.731) * 43758.5453);
  float loose = step(0.975, random) * smoothstep(0.82, 1.0, shell);
  float pulse = sin(uTime * 1.35 + phase);
  vec3 drift = shell * uWobble * (
    normalize(center + 0.001) * pulse * 0.7
    + vec3(sin(phase * 0.7), cos(phase * 1.1), sin(phase * 1.3)) * 0.22
  );
  drift += normalize(center + 0.001) * loose * (0.75 + 0.2 * pulse);

  // Intro: every voxel starts in a loose pile on the ground. A magnetic wave lifts the bottom
  // layers first, then the upper ones, following a rounded quadratic path into position.
  float sequence = (row + random * 0.28) / uCells;
  float delay = sequence * 0.62;
  float arrival = smoothstep(0.0, 1.0, clamp((uIntro - delay) / 0.38, 0.0, 1.0));
  vec3 ground = vec3(
    sin(phase * 2.17) * (3.4 + random * 1.8),
    -(uCells - 1.0) * 0.5 - 1.0 - random * 0.18,
    cos(phase * 1.73) * (2.5 + random * 1.4)
  );
  float morph = uMorph * uMorph * (3.0 - 2.0 * uMorph);
  vec3 currentFormation = formation(uShape, center, aIndex, random);
  vec3 nextFormation = formation(uNextShape, center, aIndex, random);
  vec3 shapeCenter = mix(currentFormation, nextFormation, morph);
  vec3 target = shapeCenter + drift;
  vec3 control = (ground + target) * 0.5 + vec3(
    sin(phase) * 0.65,
    1.5 + random * 0.8,
    cos(phase * 1.3) * 0.65
  );
  vec3 intoCurve = mix(ground, control, arrival);
  vec3 outOfCurve = mix(control, target, arrival);
  vec3 animatedCenter = mix(intoCurve, outOfCurve, arrival);

  vec3 local = aPosition - center;
  local *= uBlockScale;
  vec3 normal = aNormal;
  float idleTurn = uWobble * shell * sin(uTime * 1.05 + phase) * 0.34;
  float tumble = (1.0 - arrival) * sin(phase) * 0.75;
  float angleX = idleTurn + tumble;
  float angleY = idleTurn * 0.7 - tumble * 0.65;
  mat2 turnX = mat2(cos(angleX), sin(angleX), -sin(angleX), cos(angleX));
  mat2 turnY = mat2(cos(angleY), sin(angleY), -sin(angleY), cos(angleY));
  local.yz = turnX * local.yz;
  normal.yz = turnX * normal.yz;
  local.xz = turnY * local.xz;
  normal.xz = turnY * normal.xz;

  vec3 corner = animatedCenter + local;
  vec3 placed = voxelTransform(corner, uTime);
  vDepth = placed.z;
  float w = 28.0 - placed.z;
  vec2 uv = uCenter + vec2(placed.x / uAspect, placed.y) * (uRadius / w);

  gl_Position = vec4((uv * 2.0 - 1.0) * w, -placed.z, w);

  float height = clamp(shapeCenter.y / 4.0 * 0.5 + 0.5, 0.0, 1.0);
  float feature = mix(formationFeature(uShape, aIndex), formationFeature(uNextShape, aIndex), morph);
  vColor = mix(mix(uColor, uTop, height), vec3(0.08, 0.12, 0.16), feature);
  vBevel = 1.0 - max(abs(aNormal.x), max(abs(aNormal.y), abs(aNormal.z)));
  vPulse = 0.96 + 0.04 * sin(uTime * 1.4 + phase * 0.37);
  vNormal = mat3(
    voxelTransform(vec3(1.0, 0.0, 0.0), uTime),
    voxelTransform(vec3(0.0, 1.0, 0.0), uTime),
    voxelTransform(vec3(0.0, 0.0, 1.0), uTime)
  ) * normal;
}`;

/** Frosted ice-glass, matching the soft translucent navigation material. */
export const VOXEL_FRAGMENT = `
precision highp float;
varying vec3 vColor;
varying vec3 vNormal;
varying float vBevel;
varying float vPulse;
void main () {
  vec3 normal = normalize(vNormal);
  vec3 light = normalize(vec3(-0.4, 0.85, 0.45));
  float diffuse = clamp(dot(normal, light), 0.0, 1.0);
  float shine = pow(clamp(dot(normal, normalize(light + vec3(0.0, 0.0, 1.0))), 0.0, 1.0), 32.0);
  float rim = pow(1.0 - abs(normal.z), 2.4);
  float edge = smoothstep(0.025, 0.32, vBevel);

  vec3 frost = mix(vColor, vec3(0.94, 0.97, 1.0), 0.28);
  vec3 color = frost * (0.5 + diffuse * 0.48);
  color += vec3(0.66, 0.82, 0.94) * (edge * 0.38 + rim * 0.16) * vPulse;
  color += shine * vec3(0.9, 0.96, 1.0) * 0.55;

  float alpha = 0.58 + edge * 0.16 + rim * 0.08;
  gl_FragColor = vec4(color * alpha, alpha);
}`;

/** The cube's projected silhouette, used as a moving obstacle in the fluid solver. */
export const VOXEL_MASK_FRAGMENT = `
precision highp float;
varying float vDepth;
uniform float uDepthCenter;
uniform float uDepthHalf;
void main () {
  if (abs(vDepth - uDepthCenter) > uDepthHalf) discard;
  gl_FragColor = vec4(1.0);
}`;

/** The fragment shader of each pass. */
export const FRAGMENT = {
  splat,
  advection,
  curl,
  vorticity,
  divergence,
  decay,
  pressure,
  gradientSubtract,
  display,
};
