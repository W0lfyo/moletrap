// Fur over the whole window, drawn by the graphics card (WebGL2).
import { FUR, STROKES, VERTEX } from './shaders.ts';

/** One movement of a hand, or of a mole: from and to, then direction, radius and strength. */
export type Stroke = { segment: [number, number, number, number]; push: [number, number, number, number] };
export type Fur = NonNullable<ReturnType<typeof createFur>>;

/** The strokes are kept in a picture 5 times smaller than the window. */
const COARSE = 5;
const HAIR_TILE = 768;
const HAIR_SPACE = 6;

/** Always the same numbers, so that the coat never changes between two visits. */
function repeatable(seed: number) {
  return () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
}

/** 16,384 hairs seen from above. Each one is a small cone, with its own height (red) and shade (green). */
function hairPicture(random: () => number) {
  const size = HAIR_TILE;
  const tops = new Float32Array(size * size);
  const pixels = new Uint8Array(size * size * 2);
  const radius = 5;
  for (let row = 0; row < size / HAIR_SPACE; row++) {
    for (let column = 0; column < size / HAIR_SPACE; column++) {
      const x = (column + 0.12 + random() * 0.76) * HAIR_SPACE;
      const y = (row + 0.12 + random() * 0.76) * HAIR_SPACE;
      const tall = 0.58 + 0.42 * random();
      const shade = Math.round(random() * 255);
      for (let j = Math.floor(y - radius); j <= y + radius; j++) {
        for (let i = Math.floor(x - radius); i <= x + radius; i++) {
          const away = Math.hypot(i + 0.5 - x, j + 0.5 - y) / radius;
          if (away >= 1) continue;
          const height = tall * (1 - away ** 1.25);
          const at = ((j + size) % size) * size + ((i + size) % size);
          if (height <= tops[at]) continue;
          tops[at] = height;
          pixels[at * 2 + 1] = shade;
        }
      }
    }
  }
  tops.forEach((height, at) => (pixels[at * 2] = Math.round(height * 255)));
  return { size, pixels };
}

/** Two soft noises that repeat without a seam. */
function noisePicture(random: () => number) {
  const size = 128;
  const pixels = new Uint8Array(size * size * 2);
  const smooth = (x: number) => x * x * (3 - 2 * x);
  for (const channel of [0, 1]) {
    const grids = [4, 8, 16].map((cells) => ({ cells, values: Float32Array.from({ length: cells * cells }, random) }));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let [sum, weight, strength] = [0, 0, 1];
        for (const { cells, values } of grids) {
          const [u, v] = [(x / size) * cells, (y / size) * cells];
          const [i, j] = [Math.floor(u), Math.floor(v)];
          const [a, b] = [smooth(u - i), smooth(v - j)];
          const at = (column: number, row: number) => values[(row % cells) * cells + (column % cells)];
          sum += strength * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
          weight += strength;
          strength *= 0.45;
        }
        pixels[(y * size + x) * 2 + channel] = Math.round((sum / weight) * 255);
      }
    }
  }
  return { size, pixels };
}

/** Undefined when this browser has no graphics card to draw with: the page then stays without fur. */
export function createFur(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    failIfMajorPerformanceCaveat: true,
    powerPreference: 'high-performance',
  });
  if (!gl?.getExtension('EXT_color_buffer_float')) return undefined;

  const program = (fragment: string) => {
    const made = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(made, shader);
    }
    gl.bindAttribLocation(made, 0, 'corner');
    gl.linkProgram(made);
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(made)!.map((shader) => gl.getShaderInfoLog(shader));
      throw new Error([gl.getProgramInfoLog(made), ...logs].join('\n'));
    }
    const uniforms = new Map<string, { at: WebGLUniformLocation; type: number }>();
    for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i++) {
      const { name, type } = gl.getActiveUniform(made, i)!;
      uniforms.set(name.replace('[0]', ''), { at: gl.getUniformLocation(made, name)!, type });
    }
    const set = (values: Record<string, number | readonly number[]>) => {
      for (const [name, value] of Object.entries(values)) {
        const uniform = uniforms.get(name);
        if (uniform === undefined) continue;
        const list = typeof value === 'number' ? [value] : value;
        if (uniform.type === gl.FLOAT_VEC4) gl.uniform4fv(uniform.at, list);
        else if (uniform.type === gl.FLOAT_VEC3) gl.uniform3fv(uniform.at, list);
        else if (uniform.type === gl.FLOAT_VEC2) gl.uniform2fv(uniform.at, list);
        else gl.uniform1f(uniform.at, list[0]);
      }
    };
    const bind = (textures: Record<string, WebGLTexture>) =>
      Object.entries(textures).forEach(([name, texture], unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(uniforms.get(name)?.at ?? null, unit);
      });
    return { use: () => gl.useProgram(made), set, bind };
  };

  const texture = (wrap: number = gl.CLAMP_TO_EDGE) => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return made;
  };
  const filled = ({ size, pixels }: { size: number; pixels: Uint8Array }, wrap?: number) => {
    const made = texture(wrap);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, size, size, 0, gl.RG, gl.UNSIGNED_BYTE, pixels);
    return made;
  };

  const strokes = program(STROKES);
  const fur = program(FUR);
  // One triangle that covers the window.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const random = repeatable(7);
  const hairs = filled(hairPicture(random), gl.REPEAT);
  const slow = filled(noisePicture(random), gl.REPEAT);
  const nothing = { size: 1, pixels: new Uint8Array(2) };
  let [words, oldWords] = [filled(nothing), filled(nothing)];
  let [combed, combedNext] = [0, 1].map(() => ({ texture: texture(), frame: gl.createFramebuffer() }));
  let [width, height, ratio] = [1, 1, 1];

  return {
    /** `sharpness` is the number of drawn pixels for one CSS pixel. */
    resize(newWidth: number, newHeight: number, sharpness: number) {
      const sameWindow = newWidth === width && newHeight === height;
      [width, height, ratio] = [newWidth, newHeight, sharpness];
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      if (sameWindow) return;
      for (const { texture, frame } of [combed, combedNext]) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, Math.ceil(width / COARSE), Math.ceil(height / COARSE), 0, gl.RGBA, gl.HALF_FLOAT, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      }
    },
    /** Gives new words to the coat. The `swap` value then goes from 0 to 1 to show them. */
    write(paper: HTMLCanvasElement) {
      [words, oldWords] = [oldWords, words];
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, words);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
    },
    draw(values: Record<string, number | readonly number[]>, moves: Stroke[], seconds: number) {
      const few = moves.slice(0, 4);
      const four = (part: 'segment' | 'push') => Array.from({ length: 16 }, (_, i) => few[i >> 2]?.[part][i & 3] ?? 0);
      const [w, h] = [Math.ceil(width / COARSE), Math.ceil(height / COARSE)];
      strokes.use();
      gl.bindFramebuffer(gl.FRAMEBUFFER, combedNext.frame);
      gl.viewport(0, 0, w, h);
      strokes.bind({ before: combed.texture });
      strokes.set({ pixel: [1 / w, 1 / h], R: [width, height], keep: Math.exp(-seconds * 0.62), segment: four('segment'), push: four('push') });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      [combed, combedNext] = [combedNext, combed];

      fur.use();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      fur.bind({ hairs, slow, words, oldWords, combed: combed.texture });
      fur.set({ ...values, R: [width, height], ratio });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
