import * as THREE from "three";

// A round blob with the bottom sliced off. The rim is rounded so it sits in the pill.
export const RADIUS = 0.36;
export const LENGTH = 0.7;
export const BODY_HEIGHT = LENGTH + RADIUS;
export const FOOT = 0.11;
export const FOOT_RISE = 0.48;

export const INK = 0x2a2430;
export const CAP_COLOR = 0xff6fa8;

export const EYE_X = 0.1;
export const EYE_Y = 0.8;
export const MOUTH_Y = 0.62;

/** A sticker gradient: warm yellow into peach into pink, with a soft gloss near the top. */
export function gradientMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: {
      bottom: { value: new THREE.Color(0xff6fa8) },
      mid: { value: new THREE.Color(0xffa06a) },
      top: { value: new THREE.Color(0xffd86a) },
      gloss: { value: new THREE.Color(0xfff4d8) },
      tint: { value: new THREE.Color(0xffd86a) },
      tintAmt: { value: 0 },
      uRush: { value: 0 },
      uPhase: { value: 0 },
      uLean: { value: new THREE.Vector2() },
    },
    vertexShader: `
      varying vec3 vPos;
      uniform float uRush;
      uniform float uPhase;
      uniform vec2 uLean;

      vec3 ripple(vec3 p) {
        // Dies out below the mouth, so a crest can't cover the smile.
        float y01 = clamp(p.y / 0.70, 0.0, 1.0);
        float env = smoothstep(0.0, 0.18, y01) * (1.0 - smoothstep(0.42, 0.78, y01));
        // Two wide crests. The trough is flat, so the edge is round instead of a spike.
        float phase = y01 * 12.56637 - uPhase + uLean.x * 4.0;
        float crest = 0.5 + 0.5 * sin(phase);
        vec3 outp = p;
        float rad = max(length(p.xz), 0.001);
        float bulge = env * uRush * crest * 0.1;
        outp.x += p.x / rad * bulge;
        outp.z += p.z / rad * bulge;
        return outp;
      }

      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(ripple(position), 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      uniform vec3 bottom;
      uniform vec3 mid;
      uniform vec3 top;
      uniform vec3 gloss;
      uniform vec3 tint;
      uniform float tintAmt;
      void main() {
        float h = clamp(vPos.y / ${BODY_HEIGHT.toFixed(2)}, 0.0, 1.0);
        vec3 color = mix(bottom, mid, smoothstep(0.0, 0.55, h));
        color = mix(color, top, smoothstep(0.4, 1.0, h));
        vec3 dyed = mix(tint * 0.85, mix(tint, vec3(1.0), 0.22), h);
        color = mix(color, dyed, tintAmt);

        vec2 spot = (vPos.xy - vec2(-0.02, 0.9)) * vec2(1.35, 1.15);
        color = mix(color, gloss, smoothstep(0.42, 0.02, dot(spot, spot)) * 0.5);

        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

export function capsuleCut(radius: number, length: number): THREE.LatheGeometry {
  const points: THREE.Vector2[] = [];
  const filletSteps = 12;
  for (let i = 0; i <= filletSteps; i++) {
    const angle = (i / filletSteps) * Math.PI * 0.5;
    points.push(
      new THREE.Vector2(radius - FOOT + Math.sin(angle) * FOOT, FOOT_RISE * (1 - Math.cos(angle))),
    );
  }
  points.push(new THREE.Vector2(radius, length));
  const steps = 18;
  for (let i = 1; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 0.5;
    points.push(
      new THREE.Vector2(Math.max(Math.cos(angle) * radius, 0.0001), length + Math.sin(angle) * radius),
    );
  }
  return new THREE.LatheGeometry(points, 64);
}

/** Distance from the capsule's axis to its skin, at a point on the front. */
export function surfaceZ(x: number, y: number): number {
  const rise = y - LENGTH;
  const inside = RADIUS * RADIUS - x * x - Math.max(rise, 0) * Math.max(rise, 0);
  return Math.sqrt(Math.max(inside, 0.04));
}

export function damp(current: number, target: number, speed: number, dt: number): number {
  if (dt >= 1) return target;
  return current + (target - current) * (1 - Math.exp(-speed * dt));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
