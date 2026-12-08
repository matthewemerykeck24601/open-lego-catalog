/** Small WebGL brick viewer. Each part is a box, slightly apart so the seams show. */

const VERT = `
attribute vec3 aPos;
attribute vec3 aNrm;
attribute vec3 aCol;
uniform mat4 uView;
uniform mat4 uProj;
varying vec3 vN;
varying vec3 vC;
void main() {
  vN = aNrm;
  vC = aCol;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}
`;

const FRAG = `
precision mediump float;
varying vec3 vN;
varying vec3 vC;
void main() {
  vec3 n = normalize(vN);
  float light = 0.38 + 0.62 * max(dot(n, normalize(vec3(0.35, 0.85, 0.45))), 0.0);
  gl_FragColor = vec4(vC * light, 1.0);
}
`;

function compile(gl, type, src) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "shader");
  }
  return shader;
}

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

function lookAt(eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len;
  xy /= len;
  xz /= len;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx;
  m[1] = yx;
  m[2] = zx;
  m[4] = xy;
  m[5] = yy;
  m[6] = zy;
  m[8] = xz;
  m[9] = yz;
  m[10] = zz;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}

function pushBox(buf, cx, cy, cz, sx, sy, sz, rgb) {
  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;
  const faces = [
    { n: [0, 1, 0], y: hy, axis: "y" },
    { n: [0, -1, 0], y: -hy, axis: "y" },
    { n: [1, 0, 0], x: hx, axis: "x" },
    { n: [-1, 0, 0], x: -hx, axis: "x" },
    { n: [0, 0, 1], z: hz, axis: "z" },
    { n: [0, 0, -1], z: -hz, axis: "z" },
  ];
  for (const face of faces) {
    let quad;
    if (face.axis === "y") {
      const y = cy + face.y;
      quad = [
        [cx - hx, y, cz - hz],
        [cx + hx, y, cz - hz],
        [cx + hx, y, cz + hz],
        [cx - hx, y, cz + hz],
      ];
    } else if (face.axis === "x") {
      const x = cx + face.x;
      quad = [
        [x, cy - hy, cz - hz],
        [x, cy + hy, cz - hz],
        [x, cy + hy, cz + hz],
        [x, cy - hy, cz + hz],
      ];
    } else {
      const z = cz + face.z;
      quad = [
        [cx - hx, cy - hy, z],
        [cx + hx, cy - hy, z],
        [cx + hx, cy + hy, z],
        [cx - hx, cy + hy, z],
      ];
    }
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = quad[i];
      buf.push(p[0], p[1], p[2], face.n[0], face.n[1], face.n[2], rgb[0], rgb[1], rgb[2]);
    }
  }
}

export function createViewer(canvas) {
  const gl = canvas.getContext("webgl", { antialias: true, alpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "link");
  }
  const buffer = gl.createBuffer();
  let theta = 2.5;
  let phi = 0.9;
  let radius = 28;
  let target = [8, 4, 6];
  let spinning = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let frame = 0;
  let parts = [];
  let colors = new Map();
  let maxLayer = Infinity;
  let vertexCount = 0;

  function hex(rgb) {
    const n = parseInt(rgb, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function rebuild() {
    const buf = [];
    const gap = 0.08;
    for (const p of parts) {
      if (p.y0 > maxLayer) continue;
      const rgb = hex(colors.get(p.colorId) || "C0C0C0");
      const sx = Math.max(0.2, p.w - gap);
      const sy = Math.max(0.12, p.h * 0.4 - gap * 0.45);
      const sz = Math.max(0.2, p.d - gap);
      const cx = p.x0 + p.w / 2;
      const cy = (p.y0 + p.h / 2) * 0.4;
      const cz = p.z0 + p.d / 2;
      pushBox(buf, cx, cy, cz, sx, sy, sz, rgb);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(buf), gl.STATIC_DRAW);
    vertexCount = buf.length / 9;
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, canvas.clientWidth);
    const h = Math.max(2, canvas.clientHeight);
    const pw = Math.floor(w * dpr);
    const ph = Math.floor(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function draw() {
    resize();
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0.98, 0.95, 0.9, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!vertexCount) return;
    if (spinning) theta += 0.008;
    const eye = [
      target[0] + radius * Math.sin(phi) * Math.sin(theta),
      target[1] + radius * Math.cos(phi),
      target[2] + radius * Math.sin(phi) * Math.cos(theta),
    ];
    gl.useProgram(program);
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "uView"), false, lookAt(eye, target, [0, 1, 0]));
    gl.uniformMatrix4fv(
      gl.getUniformLocation(program, "uProj"),
      false,
      perspective(0.7, canvas.width / canvas.height, 0.1, 400)
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const stride = 36;
    const bind = (name, size, offset) => {
      const loc = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    };
    bind("aPos", 3, 0);
    bind("aNrm", 3, 12);
    bind("aCol", 3, 24);
    gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
  }

  function loop() {
    draw();
    frame = requestAnimationFrame(loop);
  }
  loop();

  let drag = null;
  canvas.addEventListener("pointerdown", (event) => {
    spinning = false;
    drag = { x: event.clientX, y: event.clientY, theta, phi };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag) return;
    theta = drag.theta + (event.clientX - drag.x) * 0.01;
    phi = Math.min(1.45, Math.max(0.25, drag.phi + (event.clientY - drag.y) * 0.008));
  });
  canvas.addEventListener("pointerup", () => {
    drag = null;
  });
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      radius = Math.min(80, Math.max(8, radius + event.deltaY * 0.02));
    },
    { passive: false }
  );
  canvas.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") {
      spinning = false;
      theta -= 0.25;
    }
    if (event.key === "ArrowRight") {
      spinning = false;
      theta += 0.25;
    }
  });

  return {
    setModel(nextParts, catalog) {
      parts = nextParts;
      colors = new Map(catalog.colors.map((c) => [c.id, c.rgb]));
      let maxX = 1;
      let maxY = 1;
      let maxZ = 1;
      for (const p of parts) {
        maxX = Math.max(maxX, p.x0 + p.w);
        maxY = Math.max(maxY, (p.y0 + p.h) * 0.4);
        maxZ = Math.max(maxZ, p.z0 + p.d);
      }
      target = [maxX / 2, maxY / 2, maxZ / 2];
      radius = Math.max(maxX, maxY, maxZ) * 1.7 + 6;
      maxLayer = Infinity;
      rebuild();
    },
    setLayer(y0) {
      maxLayer = y0;
      rebuild();
    },
    spin(dir) {
      spinning = false;
      theta += dir * 0.4;
    },
    stop() {
      cancelAnimationFrame(frame);
    },
  };
}
