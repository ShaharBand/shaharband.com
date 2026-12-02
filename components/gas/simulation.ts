import {
  DYE_PER_TRAVEL,
  DYE_RESOLUTION,
  IDLE_MS,
  MAX_DYE,
  MAX_PIXEL_RATIO,
  MAX_SPLAT_GAP,
  MAX_STEP_SECONDS,
  MAX_TRAVEL,
  MIN_HUE_STEP,
  PRESSURE_DECAY,
  PRESSURE_ITERATIONS,
  SIM_RESOLUTION,
  gas,
} from "./settings";
import { createVoxelScene } from "./voxel-scene";
import { FRAGMENT, VERTEX } from "./shaders";
import {
  clearCanvas,
  compileShader,
  createContext,
  createDoubleTarget,
  createProgram,
  createQuad,
  createTarget,
  deleteDoubleTarget,
  deleteTarget,
  render,
  swap,
  type DoubleTarget,
  type Program,
  type Target,
  type Uniforms,
} from "./webgl";

/** A position on the canvas in fractions of its size, with the origin at the bottom left. */
export type Point = { x: number; y: number };

export type Simulation = {
  /** The width of the canvas divided by its height. */
  readonly aspect: number;
  /** Draws the stretch of a stroke that runs from one point to the next. */
  stroke(from: Point, to: Point): void;
  /** Stops the simulation and frees everything it holds. */
  destroy(): void;
};

type Color = [number, number, number];

type FluidLayer = {
  velocity: DoubleTarget;
  dye: DoubleTarget;
  pressure: DoubleTarget;
  divergence: Target;
  curl: Target;
  obstacle: Target;
  depthCenter: number;
  depthHalf: number;
  opacity: number;
  amount: number;
};

const DEPTH_LAYERS = [
  { depthCenter: -2.4, depthHalf: 2.05, opacity: 0.65, amount: 0.72 },
  { depthCenter: 0, depthHalf: 1.9, opacity: 0.72, amount: 0.55 },
  { depthCenter: 2.4, depthHalf: 2.05, opacity: 0.5, amount: 0.4 },
];

/** A fully saturated colour at `hue` (0 to 1 around the wheel). */
function neon(hue: number): Color {
  const channel = (offset: number) => {
    const k = (offset + hue * 6) % 6;
    return 1 - Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [channel(5), channel(3), channel(1)];
}

/** Hands out the colour to draw with at a given time: a run of hues, each held for a moment. */
function createPalette(): (now: number) => Color {
  let hue = Math.random();
  let color = neon(hue);
  let changedAt = 0;
  return (now) => {
    if (now - changedAt > 1000 / gas.colorShift) {
      hue = (hue + MIN_HUE_STEP + Math.random() * (1 - 2 * MIN_HUE_STEP)) % 1;
      color = neon(hue);
      changedAt = now;
    }
    return color;
  };
}

/** Starts the fluid on `canvas`, or returns null where the device cannot run it. */
export function createSimulation(canvas: HTMLCanvasElement): Simulation | null {
  const context = createContext(canvas);
  if (!context) return null;
  const { gl, format } = context;

  const quad = createQuad(gl);
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX);
  const program = (fragment: string): Program => createProgram(gl, vertex, fragment);
  const voxelScene = createVoxelScene(gl, quad);
  const programs = {
    splat: program(FRAGMENT.splat),
    advection: program(FRAGMENT.advection),
    curl: program(FRAGMENT.curl),
    vorticity: program(FRAGMENT.vorticity),
    divergence: program(FRAGMENT.divergence),
    decay: program(FRAGMENT.decay),
    pressure: program(FRAGMENT.pressure),
    gradientSubtract: program(FRAGMENT.gradientSubtract),
    display: program(FRAGMENT.display),
  };

  // The fields. They are reallocated whenever the canvas changes size.

  let layers: FluidLayer[] = [];
  let allocated = false;

  function release() {
    if (!allocated) return;
    for (const layer of layers) {
      for (const field of [layer.velocity, layer.dye, layer.pressure]) {
        deleteDoubleTarget(gl, field);
      }
      for (const field of [layer.divergence, layer.curl, layer.obstacle]) {
        deleteTarget(gl, field);
      }
    }
    layers = [];
    allocated = false;
  }

  /** `base` texels on the short side, scaled up along the long side. */
  function gridSize(base: number): [number, number] {
    const aspect = canvas.width / canvas.height;
    const long = Math.round(base * (aspect < 1 ? 1 / aspect : aspect));
    return aspect < 1 ? [base, long] : [long, base];
  }

  /** Matches the canvas and the fields to the size the canvas is shown at. */
  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (allocated && canvas.width === width && canvas.height === height) return;

    canvas.width = width;
    canvas.height = height;
    release();
    const coarse = gridSize(SIM_RESOLUTION);
    const obstacleGrid = gridSize(Math.min(SIM_RESOLUTION * 2, width, height));
    const fine = gridSize(Math.min(DYE_RESOLUTION, width, height));
    layers = DEPTH_LAYERS.map((depth) => ({
      velocity: createDoubleTarget(gl, format, ...coarse),
      pressure: createDoubleTarget(gl, format, ...coarse),
      divergence: createTarget(gl, format, ...coarse),
      curl: createTarget(gl, format, ...coarse),
      obstacle: createTarget(gl, format, ...obstacleGrid),
      dye: createDoubleTarget(gl, format, ...fine),
      ...depth,
    }));
    allocated = true;
  }

  // The passes.

  /** Pushes the fluid at `point` and adds `amount` of `color` dye there. */
  function splat(point: Point, force: [number, number], color: Color, amount: number) {
    const aspect = canvas.width / canvas.height;
    const puff = {
      aspectRatio: aspect,
      point: [point.x, point.y],
      // Distances are measured in canvas heights, so the puff is widened on landscape screens
      // and narrowed on portrait ones to stay in proportion with the short side.
      radius: gas.size * aspect,
    };

    for (const layer of layers) {
      render(gl, programs.splat, layer.velocity.write, {
        ...puff,
        uTarget: layer.velocity.read,
        color: [force[0], force[1], 0],
      });
      swap(layer.velocity);

      render(gl, programs.splat, layer.dye.write, {
        ...puff,
        uTarget: layer.dye.read,
        color: color.map((channel) => channel * amount * layer.amount),
      });
      swap(layer.dye);
    }
  }

  /** Moves the fluid on by `dt` seconds. */
  function step(dt: number) {
    for (const layer of layers) {
      const texelSize = [1 / layer.velocity.read.width, 1 / layer.velocity.read.height];
      const pass = (program: Program, target: Target, uniforms: Uniforms) =>
        render(gl, program, target, { texelSize, ...uniforms });

      pass(programs.curl, layer.curl, { uVelocity: layer.velocity.read });

      pass(programs.vorticity, layer.velocity.write, {
        uVelocity: layer.velocity.read,
        uCurl: layer.curl,
        swirl: gas.swirl,
        dt,
      });
      swap(layer.velocity);

      pass(programs.divergence, layer.divergence, { uVelocity: layer.velocity.read });

      pass(programs.decay, layer.pressure.write, {
        uTexture: layer.pressure.read,
        value: PRESSURE_DECAY,
      });
      swap(layer.pressure);

      for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
        pass(programs.pressure, layer.pressure.write, {
          uPressure: layer.pressure.read,
          uDivergence: layer.divergence,
        });
        swap(layer.pressure);
      }

      pass(programs.gradientSubtract, layer.velocity.write, {
        uPressure: layer.pressure.read,
        uVelocity: layer.velocity.read,
      });
      swap(layer.velocity);

      pass(programs.advection, layer.velocity.write, {
        uVelocity: layer.velocity.read,
        uSource: layer.velocity.read,
        uObstacle: layer.obstacle,
        obstacleTexel: [1 / layer.obstacle.width, 1 / layer.obstacle.height],
        dt,
        dissipation: gas.motionFade,
      });
      swap(layer.velocity);

      pass(programs.advection, layer.dye.write, {
        uVelocity: layer.velocity.read,
        uSource: layer.dye.read,
        uObstacle: layer.obstacle,
        obstacleTexel: [1 / layer.obstacle.width, 1 / layer.obstacle.height],
        dt,
        dissipation: gas.colorFade,
      });
      swap(layer.dye);
    }
  }

  /** Shows the dye on the canvas, over whatever was drawn there first. */
  function display(layer: FluidLayer) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    render(gl, programs.display, null, {
      uTexture: layer.dye.read,
      texelSize: [1 / layer.dye.read.width, 1 / layer.dye.read.height],
      uOpacity: layer.opacity,
    });
    gl.disable(gl.BLEND);
  }

  /** Composites rear and center fluid behind the object, with the near slice in front. */
  function present(now: number) {
    clearCanvas(gl);
    if (fading(now)) {
      display(layers[0]);
      display(layers[1]);
    }
    voxelScene.render(now / 1000, canvas.width / canvas.height);
    if (fading(now)) display(layers[2]);
  }

  // The loop stays up while the page is visible: the cube is always drawn, and the fluid is only
  // stepped while dye remains.

  let frame = 0;
  let lastFrame = 0;
  let lastSplat = -Infinity;
  // Set for good once the context is lost or the simulation is destroyed.
  let stopped = false;

  const fading = (now: number) => now - lastSplat <= IDLE_MS;

  function tick(now: number) {
    frame = 0;
    if (stopped) return;
    resize();
    for (const layer of layers) {
      voxelScene.renderObstacle(
        now / 1000,
        canvas.width / canvas.height,
        layer.obstacle,
        layer.depthCenter,
        layer.depthHalf,
      );
    }
    const dt = Math.min(Math.max((now - lastFrame) / 1000, 0), MAX_STEP_SECONDS);
    lastFrame = now;
    // The dye carries itself once a stroke is done, so the fluid only needs stepping while it
    // remains. The cube is drawn either way.
    if (fading(now)) step(dt);
    present(now);
    frame = requestAnimationFrame(tick);
  }

  function run() {
    if (frame || stopped || document.hidden) return;
    lastFrame = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function onVisibilityChange() {
    if (document.hidden) pause();
    else run();
  }

  function onContextLost() {
    stopped = true;
    pause();
  }

  // Strokes.

  const palette = createPalette();

  function stroke(from: Point, to: Point) {
    if (stopped) return;
    resize();
    let dx = to.x - from.x;
    let dy = to.y - from.y;
    const aspect = canvas.width / canvas.height;
    if (aspect < 1) dx *= aspect;
    else dy /= aspect;
    const travel = Math.hypot(dx, dy);
    if (travel === 0 || travel > MAX_TRAVEL) return;

    const now = performance.now();
    const elapsed = Math.min((now - lastSplat) / 1000, MAX_SPLAT_GAP);
    const amount = Math.min(elapsed * gas.brightness + travel * DYE_PER_TRAVEL, MAX_DYE);
    splat(to, [dx * gas.throw, dy * gas.throw], palette(now), amount);
    lastSplat = now;
    run();
  }

  function destroy() {
    stopped = true;
    pause();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    release();
    voxelScene.destroy();
    for (const { handle } of Object.values(programs)) gl.deleteProgram(handle);
    gl.deleteShader(vertex);
    gl.deleteBuffer(quad);
  }

  resize();
  run();
  document.addEventListener("visibilitychange", onVisibilityChange);
  canvas.addEventListener("webglcontextlost", onContextLost);

  return {
    get aspect() {
      return canvas.width / canvas.height;
    },
    stroke,
    destroy,
  };
}
