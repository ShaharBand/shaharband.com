import * as THREE from "three";
import { paintTexture, roundBox, sticker } from "./paint";
import type { Track } from "./track";

export type { Track };

export type Hand = { root: THREE.Group; side: number; skin: THREE.MeshBasicMaterial };

/** Painted lenses. `arms` is the everyday pair; without them they are the slim Matrix pair. */
export function sunglasses(track: Track, arms: boolean): THREE.Group {
  const width = arms ? 640 : 420;
  const height = arms ? 220 : 160;
  const map = paintTexture(width, height, (ctx) => drawGlasses(ctx, arms));
  track.keep(map);
  const spacing = arms ? 250 : 180;
  const planeW = ((arms ? 0.28 : 0.2) * width) / spacing;
  const planeH = (planeW * height) / width;
  const lensY = arms ? 110 : 80;
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(track.geo(new THREE.PlaneGeometry(planeW, planeH)), track.mat(sticker(map)));
  // The lens row sits on the eye line.
  mesh.position.y = -(0.5 - lensY / height) * planeH;
  mesh.renderOrder = 5;
  group.add(mesh);
  group.visible = false;
  return group;
}

/** Two palms. The left holds a red pill, the right a blue one, with fingers laid over them. */
export function createHands(track: Track): Hand[] {
  const map = paintTexture(128, 64, (ctx) => {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(1, 1, 126, 62, 31);
    ctx.fill();
  });
  track.keep(map);
  const blob = track.geo(new THREE.CircleGeometry(1, 20));
  return [-1, 1].map((side) => {
    const root = new THREE.Group();
    const skin = track.mat(new THREE.MeshBasicMaterial({ color: 0xff9a70 }));
    const palm = new THREE.Mesh(blob, skin);
    palm.scale.set(0.145, 0.07, 1);
    palm.position.y = -0.03;
    palm.renderOrder = 4;
    const wrist = new THREE.Mesh(blob, skin);
    wrist.scale.set(0.055, 0.04, 1);
    wrist.position.set(-side * 0.13, -0.045, 0);
    wrist.renderOrder = 4;
    const pill = new THREE.Mesh(
      track.geo(new THREE.PlaneGeometry(0.26, 0.12)),
      track.mat(
        new THREE.MeshBasicMaterial({
          map,
          color: side < 0 ? 0xff3348 : 0x3d74ff,
          transparent: true,
          alphaTest: 0.45,
          depthWrite: false,
        }),
      ),
    );
    pill.position.set(0, 0.004, 0.02);
    pill.renderOrder = 6;
    root.add(palm, wrist, pill);
    for (const [x, y, sx, sy] of grip(side)) {
      const finger = new THREE.Mesh(blob, skin);
      finger.scale.set(sx, sy, 1);
      finger.position.set(x, y, 0.045);
      finger.renderOrder = 7;
      root.add(finger);
    }
    root.visible = false;
    return { root, side, skin };
  });
}

/** Three fingertips rest on the pill. The thumb pinches the inner end. */
function grip(side: number): ReadonlyArray<readonly [number, number, number, number]> {
  return [
    [-0.072, 0.046, 0.02, 0.04],
    [0, 0.052, 0.02, 0.044],
    [0.072, 0.046, 0.02, 0.04],
    [-side * 0.112, -0.01, 0.04, 0.024],
  ];
}

function drawGlasses(ctx: CanvasRenderingContext2D, arms: boolean) {
  const ink = "#121212";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (!arms) {
    const cy = 80;
    const left = 120;
    const right = 300;
    const rx = 56;
    const ry = 38;
    for (const cx of [left, right]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#1a1a1a";
      ctx.fill();
      ctx.lineWidth = 16;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.strokeStyle = "#f4f4f4";
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(cx - 24, cy - 10);
      ctx.lineTo(cx - 4, cy - 22);
      ctx.stroke();
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(left + rx - 4, cy);
    ctx.quadraticCurveTo((left + right) / 2, cy + 16, right - rx + 4, cy);
    ctx.stroke();
    return;
  }

  const cy = 110;
  const left = 195;
  const right = 445;
  const lw = 168;
  const lh = 118;
  for (const cx of [left, right]) {
    roundBox(ctx, cx - lw / 2, cy - lh / 2, lw, lh, 22);
    ctx.fillStyle = "#1a1a1a";
    ctx.fill();
    ctx.lineWidth = 26;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.strokeStyle = "#f4f4f4";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(cx - 48, cy - 18);
    ctx.lineTo(cx - 12, cy - 42);
    ctx.stroke();
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(left + lw / 2 - 8, cy - 6);
  ctx.lineTo(right - lw / 2 + 8, cy - 6);
  ctx.stroke();
}

export function placeGlasses(group: THREE.Group, amount: number, y: number, z: number) {
  group.position.y = y;
  group.position.z = z;
  group.scale.setScalar(Math.max(amount, 0.001));
  group.visible = amount > 0.04;
}

export function placeHands(hands: Hand[], amount: number) {
  for (const hand of hands) {
    hand.root.position.set(hand.side * (0.4 + amount * 0.16), 0.52, 0.2);
    hand.root.scale.setScalar(Math.max(amount, 0.001));
    hand.root.visible = amount > 0.04;
  }
}
