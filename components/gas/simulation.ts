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
import { FRAGMENT, VERTEX } from "./shaders";
import {
  clearCanvas,
  compileShader,
  createByteTarget,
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

/** A spot to read, plus how far around it (in fractions of the canvas width) the reading reaches. */
export type Watch = Point & { span: number };

export type Simulation = {
  /** The width of the canvas divided by its height. */
  readonly aspect: number;
  /** Draws the stretch of a stroke that runs from one point to the next. */
  stroke(from: Point, to: Point): void;
  /** The spot, in canvas fractions, that `touching` reads. Null stops the reading. */
  watch(spot: Watch | null): void;
  /** How much dye is on the watched spot, from 0 to 1. */
  touching(): number;
  /**
   * The smoke on the watched spot. `amount` is how thick it is. `x` and `y` are the way it is
   * moving (positive x flows right, positive y flows up), and `rush` is how hard it is moving.
   */
  flow(): { amount: number; x: number; y: number; rush: number };
  /** Stops the simulation and frees everything it holds. */
  destroy(): void;
};

type Color = [number, number, number];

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
    motion: program(FRAGMENT.motion),
  };

  const motionSize = 12;
  const motionTarget = createByteTarget(gl, motionSize, motionSize);
  const motionBytes = new Uint8Array(motionSize * motionSize * 4);

  // The fields. They are reallocated whenever the canvas changes size.

  let velocity!: DoubleTarget;
  let dye!: DoubleTarget;
  let pressure!: DoubleTarget;
  let divergence!: Target;
  let curl!: Target;
  let allocated = false;

  function release() {
    if (!allocated) return;
    for (const field of [velocity, dye, pressure]) deleteDoubleTarget(gl, field);
    for (const field of [divergence, curl]) deleteTarget(gl, field);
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
    const fine = gridSize(Math.min(DYE_RESOLUTION, width, height));
    velocity = createDoubleTarget(gl, format, ...coarse);
    pressure = createDoubleTarget(gl, format, ...coarse);
    divergence = createTarget(gl, format, ...coarse);
    curl = createTarget(gl, format, ...coarse);
    dye = createDoubleTarget(gl, format, ...fine);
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

    render(gl, programs.splat, velocity.write, {
      ...puff,
      uTarget: velocity.read,
      color: [force[0], force[1], 0],
    });
    swap(velocity);

    render(gl, programs.splat, dye.write, {
      ...puff,
      uTarget: dye.read,
      color: color.map((channel) => channel * amount),
    });
    swap(dye);
  }

  /** Moves the fluid on by `dt` seconds. */
  function step(dt: number) {
    const texelSize = [1 / velocity.read.width, 1 / velocity.read.height];
    const pass = (program: Program, target: Target, uniforms: Uniforms) =>
      render(gl, program, target, { texelSize, ...uniforms });

    pass(programs.curl, curl, { uVelocity: velocity.read });

    pass(programs.vorticity, velocity.write, {
      uVelocity: velocity.read,
      uCurl: curl,
      swirl: gas.swirl,
      dt,
    });
    swap(velocity);

    pass(programs.divergence, divergence, { uVelocity: velocity.read });

    pass(programs.decay, pressure.write, { uTexture: pressure.read, value: PRESSURE_DECAY });
    swap(pressure);

    for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
      pass(programs.pressure, pressure.write, {
        uPressure: pressure.read,
        uDivergence: divergence,
      });
      swap(pressure);
    }

    pass(programs.gradientSubtract, velocity.write, {
      uPressure: pressure.read,
      uVelocity: velocity.read,
    });
    swap(velocity);

    pass(programs.advection, velocity.write, {
      uVelocity: velocity.read,
      uSource: velocity.read,
      dt,
      dissipation: gas.motionFade,
    });
    swap(velocity);

    pass(programs.advection, dye.write, {
      uVelocity: velocity.read,
      uSource: dye.read,
      dt,
      dissipation: gas.colorFade,
    });
    swap(dye);
  }

  /** Shows the dye on the canvas. */
  function display() {
    render(gl, programs.display, null, {
      uTexture: dye.read,
      texelSize: [1 / dye.read.width, 1 / dye.read.height],
    });
    sense();
  }

  // One small patch of the canvas, read after it is drawn, so a character can tell when smoke
  // reaches it. The buffer is only valid until the browser presents the frame.
  const maxSample = 160;
  const sample = new Uint8Array(maxSample * maxSample * 4);
  let watched: Watch | null = null;
  let touched = 0;
  let moveX = 0;
  let moveY = 0;
  let rush = 0;

  function sense() {
    if (!watched) {
      touched = 0;
      moveX = 0;
      moveY = 0;
      rush = 0;
      return;
    }
    sampleMotion();
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const size = Math.max(16, Math.min(maxSample, Math.floor(watched.span * 2 * width)));
    const x = Math.max(0, Math.min(width - size, Math.floor(watched.x * width - size / 2)));
    const y = Math.max(0, Math.min(height - size, Math.floor(watched.y * height - size / 2)));
    gl.readPixels(x, y, size, size, gl.RGBA, gl.UNSIGNED_BYTE, sample);
    let sum = 0;
    for (let i = 0; i < size * size; i++) {
      const pixel = i * 4;
      const dye = Math.max(sample[pixel], sample[pixel + 1], sample[pixel + 2]) / 255;
      if (dye > 0.05) sum += dye;
    }
    const amount = Math.min(1, (sum / (size * size)) * 5);
    touched += (amount - touched) * 0.5;
  }

  /** Reads the gas velocity across the watched spot. Still smoke leaves him alone. */
  function sampleMotion() {
    if (!watched || !allocated) return;
    render(gl, programs.motion, motionTarget, {
      uVelocity: velocity.read,
      point: [watched.x, watched.y],
      span: watched.span,
      aspect: canvas.width / Math.max(canvas.height, 1),
    });
    gl.readPixels(0, 0, motionSize, motionSize, gl.RGBA, gl.UNSIGNED_BYTE, motionBytes);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let sx = 0;
    let sy = 0;
    let speed = 0;
    const cells = motionSize * motionSize;
    for (let i = 0; i < motionBytes.length; i += 4) {
      const vx = (motionBytes[i] / 255) * 2 - 1;
      const vy = (motionBytes[i + 1] / 255) * 2 - 1;
      sx += vx;
      sy += vy;
      speed += Math.hypot(vx, vy);
    }
    const mean = speed / cells;
    const live = mean / (mean + 0.08);
    rush += (live - rush) * 0.28;
    moveX += (sx / cells - moveX) * 0.28;
    moveY += (sy / cells - moveY) * 0.28;
  }

  // The loop. It runs while dye is still fading and sleeps otherwise.

  let frame = 0;
  let lastFrame = 0;
  let lastSplat = -Infinity;
  // Set for good once the context is lost or the simulation is destroyed.
  let stopped = false;

  const fading = (now: number) => now - lastSplat <= IDLE_MS;

  function tick(now: number) {
    frame = 0;
    if (!fading(now)) {
      clearCanvas(gl);
      touched = 0;
      moveX = 0;
      moveY = 0;
      rush = 0;
      return;
    }
    resize();
    const dt = Math.min(Math.max((now - lastFrame) / 1000, 0), MAX_STEP_SECONDS);
    lastFrame = now;
    step(dt);
    display();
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
    else if (fading(performance.now())) run();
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
    deleteTarget(gl, motionTarget);
    for (const { handle } of Object.values(programs)) gl.deleteProgram(handle);
    gl.deleteShader(vertex);
    gl.deleteBuffer(quad);
  }

  resize();
  document.addEventListener("visibilitychange", onVisibilityChange);
  canvas.addEventListener("webglcontextlost", onContextLost);

  return {
    get aspect() {
      return canvas.width / canvas.height;
    },
    stroke,
    watch(point) {
      watched = point;
    },
    touching: () => touched,
    flow: () => ({ amount: touched, x: moveX, y: moveY, rush }),
    destroy,
  };
}
