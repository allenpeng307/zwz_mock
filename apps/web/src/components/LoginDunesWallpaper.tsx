import { useEffect, useRef } from 'react';

const VERT = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const DUNES = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uDark;
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = m * p;
    a *= 0.5;
  }
  return v;
}

void finish(vec3 color) {
  color += (hash(gl_FragCoord.xy) - 0.5) / 128.0;
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float x = uv.x * uRes.x / uRes.y;
  float t = uTime * 0.1;
  vec3 skyLight = mix(vec3(0.99, 0.93, 0.86), vec3(0.62, 0.78, 0.98), uv.y);
  vec3 skyDark = mix(vec3(0.22, 0.13, 0.38), vec3(0.03, 0.04, 0.12), uv.y);
  vec3 color = mix(skyLight, skyDark, uDark);
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float k = fi / 5.0;
    float h = 0.8 - fi * 0.13 + 0.07 * sin(x * (1.1 + fi * 0.35) + t * (1.0 + fi * 0.3) + fi * 1.9) + 0.035 * sin(x * (2.3 + fi * 0.5) - t * 1.3 + fi) + 0.05 * (fbm(vec2(x * 1.2 + fi * 4.0, t * 0.4)) - 0.5);
    float d = uv.y - h;
    float aa = fwidth(d) * 1.2;
    float inside = smoothstep(aa, -aa, d);
    color *= 1.0 - 0.22 * exp(-max(d, 0.0) * 28.0) * step(0.0, d);
    float depth = clamp(-d * 2.6, 0.0, 1.0);
    vec3 topLight = mix(vec3(0.84, 0.90, 0.99), vec3(0.10, 0.36, 0.92), k);
    vec3 deepLight = mix(vec3(0.62, 0.74, 0.96), vec3(0.02, 0.12, 0.55), k);
    vec3 topDark = mix(vec3(0.40, 0.30, 0.70), vec3(0.08, 0.10, 0.42), k);
    vec3 deepDark = mix(vec3(0.16, 0.12, 0.38), vec3(0.01, 0.02, 0.12), k);
    vec3 layer = mix(mix(topLight, deepLight, depth), mix(topDark, deepDark, depth), uDark);
    float crest = exp(-pow(d * 70.0, 2.0));
    layer += crest * mix(vec3(0.5), vec3(0.35, 0.3, 0.6), uDark);
    color = mix(color, layer, inside);
  }
  finish(color);
}
`;

export function LoginDunesWallpaper() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) return;

    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('无法创建 WebGL 着色器');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader) ?? '着色器编译失败');
      }
      return shader;
    };

    const vertex = compile(gl.VERTEX_SHADER, VERT);
    const fragment = compile(gl.FRAGMENT_SHADER, DUNES);
    const program = gl.createProgram();
    if (!program) throw new Error('无法创建 WebGL 程序');
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? '着色器链接失败');
    }
    gl.useProgram(program);

    const uRes = gl.getUniformLocation(program, 'uRes');
    const uTime = gl.getUniformLocation(program, 'uTime');
    const uDark = gl.getUniformLocation(program, 'uDark');

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    let elapsed = 8;
    let last = 0;
    let frame = 0;

    const resizeCanvas = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 1);
      const width = Math.max(1, Math.round(canvas.clientWidth * scale));
      const height = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
    };

    const draw = () => {
      resizeCanvas();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uDark, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const loop = (now: number) => {
      frame = 0;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      elapsed += dt;
      draw();
      if (!document.hidden && !reducedMotion.matches) {
        frame = window.requestAnimationFrame(loop);
      }
    };

    const kick = () => {
      if (frame) return;
      last = 0;
      if (reducedMotion.matches) {
        draw();
        return;
      }
      frame = window.requestAnimationFrame(loop);
    };

    const observer = new ResizeObserver(() => {
      resizeCanvas();
      draw();
    });
    observer.observe(canvas);
    document.addEventListener('visibilitychange', kick);
    reducedMotion.addEventListener('change', kick);
    kick();

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', kick);
      reducedMotion.removeEventListener('change', kick);
      if (frame) window.cancelAnimationFrame(frame);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
    };
  }, []);

  return <canvas ref={canvasRef} className="login-wallpaper__canvas" aria-hidden="true" />;
}
