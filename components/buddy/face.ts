import * as THREE from "three";

/** A small open smile for the hover: a rounded gap and a little tongue. */
export function openMouthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 160;
  const context = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if (!context) return texture;
  context.clearRect(0, 0, 320, 160);
  context.fillStyle = "#2a2430";
  context.beginPath();
  context.moveTo(48, 46);
  context.quadraticCurveTo(160, 28, 272, 46);
  context.quadraticCurveTo(248, 132, 160, 136);
  context.quadraticCurveTo(72, 132, 48, 46);
  context.fill();
  context.fillStyle = "#ff7d96";
  context.beginPath();
  context.moveTo(112, 96);
  context.quadraticCurveTo(160, 142, 208, 96);
  context.quadraticCurveTo(160, 112, 112, 96);
  context.fill();
  context.fillStyle = "#ffd0da";
  context.beginPath();
  context.ellipse(146, 104, 14, 6, -0.5, 0, Math.PI * 2);
  context.fill();
  return texture;
}

/** Three hard slanted strokes, tinted red by the material. No blur. */
export function blushTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if (!context) return texture;
  context.strokeStyle = "#ffffff";
  context.lineWidth = 9;
  context.lineCap = "butt";
  for (let i = 0; i < 3; i++) {
    const x = 22 + i * 34;
    context.beginPath();
    context.moveTo(x, 54);
    context.lineTo(x + 22, 10);
    context.stroke();
  }
  return texture;
}

/** A closed smile: one even stroke with round ends, the same curve as a vector path. */
export function closedSmile(
  ink: THREE.Material,
  track: <T extends THREE.BufferGeometry>(geometry: T) => T,
): THREE.Mesh {
  const width = 0.09;
  const drop = 0.032;
  const radius = 0.011;
  const curve = new THREE.QuadraticBezierCurve(
    new THREE.Vector2(-width, 0.01),
    new THREE.Vector2(0, -drop),
    new THREE.Vector2(width, 0.01),
  );
  const points = curve.getPoints(28);
  const left: THREE.Vector2[] = [];
  const right: THREE.Vector2[] = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(i - 1, 0)];
    const next = points[Math.min(i + 1, points.length - 1)];
    const len = Math.hypot(next.x - prev.x, next.y - prev.y) || 1;
    const nx = -(next.y - prev.y) / len;
    const ny = (next.x - prev.x) / len;
    left.push(new THREE.Vector2(points[i].x + nx * radius, points[i].y + ny * radius));
    right.push(new THREE.Vector2(points[i].x - nx * radius, points[i].y - ny * radius));
  }
  const shape = new THREE.Shape();
  shape.moveTo(left[0].x, left[0].y);
  for (const point of left) shape.lineTo(point.x, point.y);
  const end = points[points.length - 1];
  const endTangent = curve.getTangent(1);
  for (let i = 1; i <= 8; i++) {
    const angle = (i / 8) * Math.PI;
    shape.lineTo(
      end.x + (-endTangent.y * Math.cos(angle) + endTangent.x * Math.sin(angle)) * radius,
      end.y + (endTangent.x * Math.cos(angle) + endTangent.y * Math.sin(angle)) * radius,
    );
  }
  for (let i = right.length - 1; i >= 0; i--) shape.lineTo(right[i].x, right[i].y);
  const start = points[0];
  const startTangent = curve.getTangent(0);
  for (let i = 1; i <= 8; i++) {
    const angle = (i / 8) * Math.PI;
    shape.lineTo(
      start.x + (-startTangent.y * Math.cos(angle) - startTangent.x * Math.sin(angle)) * radius,
      start.y + (startTangent.x * Math.cos(angle) - startTangent.y * Math.sin(angle)) * radius,
    );
  }
  const geometry = track(new THREE.ShapeGeometry(shape, 4));
  geometry.translate(0, 0, 0.02);
  const mesh = new THREE.Mesh(geometry, ink);
  mesh.renderOrder = 3;
  return mesh;
}
