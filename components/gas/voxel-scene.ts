import { voxelScene } from "./settings";
import {
  VOXEL_FRAGMENT,
  VOXEL_MASK_FRAGMENT,
  VOXEL_VERTEX,
} from "./shaders";
import {
  compileShader,
  type GL,
  type Program,
  type Target,
  type Uniforms,
} from "./webgl";

const CAMERA_DISTANCE = 28;
const SHAPE_COUNT = 5;
const FLOAT_BYTES = Float32Array.BYTES_PER_ELEMENT;
const VERTEX_COMPONENTS = 7;

type Vec3 = [number, number, number];

type Face = {
  normal: Vec3;
  u: Vec3;
  v: Vec3;
};

type VoxelMesh = {
  data: Float32Array;
  vertexCount: number;
};

export type VoxelScene = {
  /** Writes one depth slice of the current formation to a fluid obstacle target. */
  renderObstacle(
    time: number,
    aspect: number,
    target: Target,
    depthCenter: number,
    depthHalf: number,
  ): void;
  /** Draws the current formation to the canvas. */
  render(time: number, aspect: number): void;
  destroy(): void;
};

/** Face axes are arranged so `u × v` points away from the voxel center. */
const FACES: Face[] = [
  { normal: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  { normal: [-1, 0, 0], u: [0, 1, 0], v: [0, 0, -1] },
  { normal: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
  { normal: [0, -1, 0], u: [0, 0, 1], v: [-1, 0, 0] },
  { normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { normal: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/** Builds one rounded voxel per source-grid cell. Formations reposition them in the shader. */
function createRoundedVoxelMesh(
  cells: number,
  fill: number,
  roundness: number,
): VoxelMesh {
  const values: number[] = [];
  const gridHalf = (cells - 1) / 2;
  const extent = fill / 2;
  const bevel = extent * roundness;
  const inner = extent - bevel;
  const stops = [-extent, -inner, inner, extent];

  function pushVertex(
    center: Vec3,
    face: Face,
    u: number,
    v: number,
    voxelIndex: number,
  ) {
    const raw = face.normal.map(
      (normal, axis) =>
        normal * extent + face.u[axis] * u + face.v[axis] * v,
    );
    const core = raw.map((value) =>
      Math.max(-inner, Math.min(inner, value)),
    );
    const edge = raw.map((value, axis) => value - core[axis]);
    const edgeLength = Math.hypot(...edge);
    const normal = edge.map((value) => value / edgeLength);
    const position = core.map(
      (value, axis) => center[axis] + value + normal[axis] * bevel,
    );
    values.push(...position, ...normal, voxelIndex);
  }

  let voxelIndex = 0;
  for (let z = 0; z < cells; z++) {
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const center: Vec3 = [
          x - gridHalf,
          y - gridHalf,
          z - gridHalf,
        ];
        for (const face of FACES) {
          for (let row = 0; row < stops.length - 1; row++) {
            for (let column = 0; column < stops.length - 1; column++) {
              const u0 = stops[column];
              const u1 = stops[column + 1];
              const v0 = stops[row];
              const v1 = stops[row + 1];
              const corners: [number, number][] = [
                [u0, v0],
                [u1, v0],
                [u1, v1],
                [u0, v0],
                [u1, v1],
                [u0, v1],
              ];
              for (const [u, v] of corners) {
                pushVertex(center, face, u, v, voxelIndex);
              }
            }
          }
        }
        voxelIndex++;
      }
    }
  }

  return {
    data: new Float32Array(values),
    vertexCount: values.length / VERTEX_COMPONENTS,
  };
}

function createVoxelProgram(
  gl: GL,
  vertexShader: WebGLShader,
  fragmentSource: string,
): Program {
  const fragmentShader = compileShader(
    gl,
    gl.FRAGMENT_SHADER,
    fragmentSource,
  );
  const handle = gl.createProgram();
  if (!handle) {
    gl.deleteShader(fragmentShader);
    throw new Error("Unable to create voxel WebGL program");
  }

  gl.attachShader(handle, vertexShader);
  gl.attachShader(handle, fragmentShader);
  ["aPosition", "aNormal", "aIndex"].forEach((name, index) => {
    gl.bindAttribLocation(handle, index, name);
  });
  gl.linkProgram(handle);
  gl.deleteShader(fragmentShader);

  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
    const message =
      gl.getProgramInfoLog(handle) ?? "Unknown voxel program link error";
    gl.deleteProgram(handle);
    throw new Error(message);
  }

  const locations = new Map<string, WebGLUniformLocation | null>();
  return {
    handle,
    uniform(name) {
      if (!locations.has(name)) {
        locations.set(name, gl.getUniformLocation(handle, name));
      }
      return locations.get(name) ?? null;
    },
  };
}

function applyUniforms(gl: GL, program: Program, uniforms: Uniforms) {
  gl.useProgram(program.handle);
  let textureUnit = 0;

  for (const [name, value] of Object.entries(uniforms)) {
    const location = program.uniform(name);
    if (typeof value === "number") {
      gl.uniform1f(location, value);
    } else if ("texture" in value) {
      gl.activeTexture(gl.TEXTURE0 + textureUnit);
      gl.bindTexture(gl.TEXTURE_2D, value.texture);
      gl.uniform1i(location, textureUnit++);
    } else if (value.length === 2) {
      gl.uniform2f(location, value[0], value[1]);
    } else {
      gl.uniform3f(location, value[0], value[1], value[2]);
    }
  }
}

/** Creates the animated voxel formations and their depth-aware collision renderer. */
export function createVoxelScene(gl: GL, fluidQuad: WebGLBuffer): VoxelScene {
  const { cells, fill } = voxelScene;
  const mesh = createRoundedVoxelMesh(cells, fill, voxelScene.bevel);
  const gridHalfExtent = (cells - 1) / 2 + fill / 2;
  const projectionScale =
    (voxelScene.radius * CAMERA_DISTANCE) / gridHalfExtent;

  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VOXEL_VERTEX);
  const renderProgram = createVoxelProgram(gl, vertexShader, VOXEL_FRAGMENT);
  const obstacleProgram = createVoxelProgram(
    gl,
    vertexShader,
    VOXEL_MASK_FRAGMENT,
  );
  gl.deleteShader(vertexShader);

  const voxelBuffer = gl.createBuffer();
  if (!voxelBuffer) {
    gl.deleteProgram(renderProgram.handle);
    gl.deleteProgram(obstacleProgram.handle);
    throw new Error("Unable to create voxel geometry buffer");
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, voxelBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);

  let startedAt: number | null = null;

  function frameUniforms(time: number, aspect: number): Uniforms {
    startedAt ??= time;
    const elapsed = time - startedAt;
    const intro = clamp01(elapsed / voxelScene.introSeconds);
    const cycleSeconds =
      voxelScene.shapeHoldSeconds + voxelScene.shapeMorphSeconds;
    const shapeTime = Math.max(elapsed - voxelScene.introSeconds, 0);
    const shapeStep = Math.floor(shapeTime / cycleSeconds);
    const shape = shapeStep % SHAPE_COUNT;
    const withinShape = shapeTime - shapeStep * cycleSeconds;
    const morph = clamp01(
      (withinShape - voxelScene.shapeHoldSeconds) /
        voxelScene.shapeMorphSeconds,
    );

    return {
      uTime: time,
      uAspect: aspect,
      uCenter: voxelScene.center,
      uRadius: projectionScale,
      uWobble: voxelScene.wobble,
      uBlockScale: 1,
      uSpin: voxelScene.spin,
      uCells: cells,
      uIntro: intro,
      uShape: shape,
      uNextShape: (shape + 1) % SHAPE_COUNT,
      uMorph: morph,
      uColor: voxelScene.color,
      uTop: voxelScene.top,
      uDepthCenter: 0,
      uDepthHalf: 100,
    };
  }

  function drawVoxels() {
    gl.bindBuffer(gl.ARRAY_BUFFER, voxelBuffer);
    gl.enableVertexAttribArray(1);
    gl.enableVertexAttribArray(2);
    const stride = VERTEX_COMPONENTS * FLOAT_BYTES;
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * FLOAT_BYTES);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 6 * FLOAT_BYTES);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
    gl.disableVertexAttribArray(1);
    gl.disableVertexAttribArray(2);
  }

  function restoreFluidQuad() {
    gl.bindBuffer(gl.ARRAY_BUFFER, fluidQuad);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  function renderObstacle(
    time: number,
    aspect: number,
    target: Target,
    depthCenter: number,
    depthHalf: number,
  ) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);

    const uniforms = frameUniforms(time, aspect);
    uniforms.uBlockScale = voxelScene.collisionScale;
    uniforms.uDepthCenter = depthCenter;
    uniforms.uDepthHalf = depthHalf;
    applyUniforms(gl, obstacleProgram, uniforms);
    drawVoxels();

    gl.disable(gl.CULL_FACE);
    restoreFluidQuad();
  }

  function render(time: number, aspect: number) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    applyUniforms(gl, renderProgram, frameUniforms(time, aspect));
    drawVoxels();

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    restoreFluidQuad();
  }

  function destroy() {
    gl.deleteProgram(renderProgram.handle);
    gl.deleteProgram(obstacleProgram.handle);
    gl.deleteBuffer(voxelBuffer);
  }

  restoreFluidQuad();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return { renderObstacle, render, destroy };
}
