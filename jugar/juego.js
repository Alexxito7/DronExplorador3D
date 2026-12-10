/* =====================================================================
 * DRON EXPLORADOR 3D — VERSIÓN WEB
 *
 * Versión para el navegador del juego hecho en Processing. Usa WebGL
 * directamente (sin librerías), así que funciona en GitHub Pages y
 * también abriendo index.html desde la carpeta, sin internet.
 *
 * Es una adaptación del mismo código: la ciudad de 11 × 11 manzanas, el
 * dron con su jerarquía de transformaciones, la misma física de vuelo,
 * las 5 cámaras, la toma de entrada por fotogramas clave, los anillos y
 * la iluminación ambiental + difusa + especular + reflector.
 *
 * Para que los números coincidan con la versión de Processing, el mundo
 * usa las MISMAS coordenadas que Processing (el eje Y apunta hacia abajo).
 * Solo al final, en la matriz de vista, se invierte Y para WebGL.
 * ===================================================================== */
'use strict';

// =====================================================================
// CONFIGURACIÓN (equivale a la pestaña Configuracion de Processing)
// =====================================================================
const CONFIG = {
  GIRO_EJE: 'Y', GIRO_VELOCIDAD: 2.5,
  LUZ_AMBIENTE_DIA: [92, 98, 108], LUZ_SOL_DIA: [235, 226, 205], BRILLO_SOL_DIA: [220, 215, 200],
  DIR_SOL: [-0.4, 0.8, -0.35],
  LUZ_LUNA: [55, 65, 100], LUZ_SOL_TARDE: [255, 165, 105], LUZ_FOCO_DRON: [255, 245, 220],
  ANGULO_FOCO_DRON: Math.PI / 5,
  SENS_CAMARA_X: 0.045, SENS_CAMARA_Y: 0.030, FOV_CAMARA: Math.PI / 3.2, DIST_CAMARA: 80, VEL_ORBITA: 0.25,
  COLOR_ACENTO: '#78BEFF',
  ACELERACION_DRON: 0.17, EMPUJE_VERTICAL: 0.20, GRAVEDAD: 0.25, FRICCION_AIRE: 0.93, VEL_GIRO_DRON: 0.0055,
  FORMA_ARBOL: 'E', TAM_ARBOL: 1.0, COLOR_COPA_1: [62, 122, 53], COLOR_COPA_2: [111, 165, 68], COLOR_TRONCO: [107, 74, 47],
};

// ---------- utilidades ----------
const PI = Math.PI, TWO_PI = 2 * PI, HALF_PI = PI / 2;
const sin = Math.sin, cos = Math.cos, abs = Math.abs, sqrt = Math.sqrt, min = Math.min, max = Math.max, pow = Math.pow;
const constrain = (v, a, b) => v < a ? a : (v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
const map = (v, a, b, c, d) => c + (d - c) * (v - a) / (b - a);
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const c01 = c => [c[0] / 255, c[1] / 255, c[2] / 255];

// Azar con semilla (mulberry32): la ciudad sale igual en cada ejecución, como randomSeed(11)
let semilla = 11;
function azar(a, b) {
  if (b === undefined) { b = a; a = 0; }
  semilla |= 0; semilla = semilla + 0x6D2B79F5 | 0;
  let t = Math.imul(semilla ^ semilla >>> 15, 1 | semilla);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return a + (b - a) * (((t ^ t >>> 14) >>> 0) / 4294967296);
}
const lerpColor = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

// =====================================================================
// MATRICES 4 × 4 (columna mayor, como OpenGL) y una pila como la de Processing
// =====================================================================
const M4 = {
  ident: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b) {                       // a · b
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  },
  traslacion: (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]),
  escala: (x, y, z) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]),
  rotX(a) { const c = cos(a), s = sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); },
  rotY(a) { const c = cos(a), s = sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); },
  rotZ(a) { const c = cos(a), s = sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
  perspectiva(fov, asp, n, f) {
    const t = 1 / Math.tan(fov / 2), nf = 1 / (n - f);
    return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0]);
  },
  mirarA(o, m, u) {                 // lookAt (sistema de mano derecha, Y arriba)
    let zx = o[0] - m[0], zy = o[1] - m[1], zz = o[2] - m[2];
    let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx;
    l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * o[0] + xy * o[1] + xz * o[2]), -(yx * o[0] + yy * o[1] + yz * o[2]), -(zx * o[0] + zy * o[1] + zz * o[2]), 1]);
  },
  aplicar(m, p) {                   // m · (x, y, z, 1)
    const x = p[0], y = p[1], z = p[2];
    return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13],
            m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15]];
  },
};

// Pila de matrices con los mismos nombres que en Processing
let matriz = M4.ident();
const pila = [];
const pushMatrix = () => pila.push(matriz);
const popMatrix = () => { matriz = pila.pop(); };
const translate = (x, y, z) => { matriz = M4.mul(matriz, M4.traslacion(x, y, z || 0)); };
const rotateX = a => { matriz = M4.mul(matriz, M4.rotX(a)); };
const rotateY = a => { matriz = M4.mul(matriz, M4.rotY(a)); };
const rotateZ = a => { matriz = M4.mul(matriz, M4.rotZ(a)); };
const scale = (x, y, z) => { matriz = M4.mul(matriz, M4.escala(x, y === undefined ? x : y, z === undefined ? x : z)); };

// =====================================================================
// WEBGL: contexto, shaders y mallas
// =====================================================================
const lienzo = document.getElementById('gl');
const capa = document.getElementById('hud');
const g2 = capa.getContext('2d');
const gl = lienzo.getContext('webgl', { antialias: true, alpha: false }) || lienzo.getContext('experimental-webgl');
if (!gl) document.getElementById('sinwebgl').style.display = 'flex';

const VERT = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec2 aUV; attribute vec4 aCol;
uniform mat4 uVP; uniform mat4 uModel;
varying vec3 vW; varying vec3 vN; varying vec2 vUV; varying vec4 vC;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vW = w.xyz; vN = (uModel * vec4(aNor, 0.0)).xyz; vUV = aUV; vC = aCol;
  gl_Position = uVP * w;
}`;

// Modelo de iluminación de Phong por píxel (en coordenadas del mundo):
//   color = base · (ambiental + difusa del sol + relleno + reflector) + especular + emisión
const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vW; varying vec3 vN; varying vec2 vUV; varying vec4 vC;
uniform sampler2D uTex; uniform float uUsaTex;
uniform vec3 uAmb; uniform vec3 uSolCol; uniform vec3 uSolDir; uniform vec3 uRelCol; uniform vec3 uRelDir;
uniform vec3 uEsp; uniform float uBrillo; uniform float uShin; uniform vec3 uOjo;
uniform vec3 uFocoPos; uniform vec3 uFocoDir; uniform vec3 uFocoCol; uniform float uFocoCos;
uniform vec3 uTinte; uniform vec3 uEmis; uniform float uEmisTex; uniform float uSinLuz; uniform float uAlfa;
uniform vec3 uNiebla; uniform float uNieblaDens;
void main() {
  vec4 base = vC * vec4(uTinte, 1.0);
  if (uUsaTex > 0.5) base *= texture2D(uTex, vUV);
  vec3 col;
  if (uSinLuz > 0.5) {
    col = base.rgb + uEmis;
  } else {
    vec3 N = normalize(vN);
    vec3 V = normalize(uOjo - vW);
    if (dot(N, V) < 0.0) N = -N;                       // caras vistas por detrás
    vec3 L = normalize(-uSolDir);
    float d = max(dot(N, L), 0.0);                     // ley de Lambert (difusa)
    vec3 luz = uAmb + uSolCol * d + uRelCol * max(dot(N, normalize(-uRelDir)), 0.0);
    vec3 H = normalize(L + V);                         // Blinn-Phong (especular)
    vec3 esp = uEsp * pow(max(dot(N, H), 0.0), uShin) * uBrillo * step(0.001, d);
    vec3 Lf = uFocoPos - vW; float df = length(Lf); Lf /= df;   // reflector (cono)
    float cono = smoothstep(uFocoCos, uFocoCos + 0.06, dot(-Lf, uFocoDir));
    luz += uFocoCol * cono * max(dot(N, Lf), 0.0) * clamp(1.4 - df / 520.0, 0.0, 1.0);
    col = base.rgb * luz + esp + base.rgb * uEmisTex + uEmis;
  }
  float f = 1.0 - exp(-length(uOjo - vW) * uNieblaDens);   // neblina por distancia
  col = mix(col, uNiebla, clamp(f, 0.0, 1.0));
  gl_FragColor = vec4(col, base.a * uAlfa);
}`;

const CIELO_V = `attribute vec2 aP; varying float vY; void main(){ vY = aP.y * 0.5 + 0.5; gl_Position = vec4(aP, 0.9999, 1.0); }`;
const CIELO_F = `precision mediump float; varying float vY; uniform vec3 uArriba; uniform vec3 uAbajo;
void main(){ gl_FragColor = vec4(mix(uAbajo, uArriba, pow(vY, 0.8)), 1.0); }`;

function programa(vs, fs) {
  const p = gl.createProgram();
  for (const [tipo, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(tipo);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const nom = gl.getActiveUniform(p, i).name; u[nom] = gl.getUniformLocation(p, nom); }
  return { p, u };
}

// ---------- Malla: acumula triángulos y los sube a la tarjeta de video una vez ----------
class Malla {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.n = 0; }
  vertice(x, y, z, nx, ny, nz, u, v, c, a) {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(u, v);
    this.col.push(c[0] / 255, c[1] / 255, c[2] / 255, a === undefined ? 1 : a);
  }
  // cuadrilátero a-b-c-d (dos triángulos) con su normal y coordenadas de textura
  quad(a, b, c, d, n, c0, uv) {
    uv = uv || [0, 0, 1, 0, 1, 1, 0, 1];
    const P = [a, b, c, a, c, d], U = [0, 1, 2, 0, 2, 3];
    for (let i = 0; i < 6; i++) this.vertice(P[i][0], P[i][1], P[i][2], n[0], n[1], n[2], uv[U[i] * 2], uv[U[i] * 2 + 1], c0);
  }
  // caja centrada en (x, y, z)
  caja(x, y, z, w, h, d, c) {
    const X0 = x - w / 2, X1 = x + w / 2, Y0 = y - h / 2, Y1 = y + h / 2, Z0 = z - d / 2, Z1 = z + d / 2;
    this.quad([X0, Y0, Z1], [X1, Y0, Z1], [X1, Y1, Z1], [X0, Y1, Z1], [0, 0, 1], c);
    this.quad([X1, Y0, Z0], [X0, Y0, Z0], [X0, Y1, Z0], [X1, Y1, Z0], [0, 0, -1], c);
    this.quad([X1, Y0, Z1], [X1, Y0, Z0], [X1, Y1, Z0], [X1, Y1, Z1], [1, 0, 0], c);
    this.quad([X0, Y0, Z0], [X0, Y0, Z1], [X0, Y1, Z1], [X0, Y1, Z0], [-1, 0, 0], c);
    this.quad([X0, Y0, Z0], [X1, Y0, Z0], [X1, Y0, Z1], [X0, Y0, Z1], [0, -1, 0], c);   // arriba (y−)
    this.quad([X0, Y1, Z1], [X1, Y1, Z1], [X1, Y1, Z0], [X0, Y1, Z0], [0, 1, 0], c);
  }
  // rectángulo horizontal
  plano(x0, z0, x1, z1, y, c) { this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, -1, 0], c); }
  disco(cx, cz, r, y, c, lados) {
    lados = lados || 40;
    for (let i = 0; i < lados; i++) {
      const a0 = TWO_PI * i / lados, a1 = TWO_PI * (i + 1) / lados;
      this.vertice(cx, y, cz, 0, -1, 0, 0, 0, c);
      this.vertice(cx + cos(a0) * r, y, cz + sin(a0) * r, 0, -1, 0, 0, 0, c);
      this.vertice(cx + cos(a1) * r, y, cz + sin(a1) * r, 0, -1, 0, 0, 0, c);
    }
  }
  // cilindro vertical centrado en (x, y, z)
  cilindroY(x, y, z, r, h, c, lados) {
    lados = lados || 16;
    for (let i = 0; i < lados; i++) {
      const a0 = TWO_PI * i / lados, a1 = TWO_PI * (i + 1) / lados;
      const p0 = [x + cos(a0) * r, z + sin(a0) * r], p1 = [x + cos(a1) * r, z + sin(a1) * r];
      const n = [cos((a0 + a1) / 2), 0, sin((a0 + a1) / 2)];
      this.quad([p0[0], y - h / 2, p0[1]], [p1[0], y - h / 2, p1[1]], [p1[0], y + h / 2, p1[1]], [p0[0], y + h / 2, p0[1]], n, c);
    }
    this.disco(x, z, r, y - h / 2, c, lados);
    this.disco(x, z, r, y + h / 2, c, lados);
  }
  cono(x, yBase, z, r, alto, c) {
    const n = 14, k = r / alto;
    for (let i = 0; i < n; i++) {
      const a0 = TWO_PI * i / n, a1 = TWO_PI * (i + 1) / n, am = (a0 + a1) / 2;
      this.vertice(x, yBase - alto, z, cos(am), -k, sin(am), 0, 0, c);
      this.vertice(x + cos(a1) * r, yBase, z + sin(a1) * r, cos(a1), -k, sin(a1), 0, 0, c);
      this.vertice(x + cos(a0) * r, yBase, z + sin(a0) * r, cos(a0), -k, sin(a0), 0, 0, c);
    }
  }
  esfera(x, y, z, r, c, det) {
    det = det || 8;
    for (let i = 0; i < det; i++) for (let j = 0; j < det * 2; j++) {
      const t0 = PI * i / det, t1 = PI * (i + 1) / det, p0 = TWO_PI * j / (det * 2), p1 = TWO_PI * (j + 1) / (det * 2);
      const v = (t, p) => [sin(t) * cos(p), cos(t), sin(t) * sin(p)];
      const q = [v(t0, p0), v(t0, p1), v(t1, p1), v(t1, p0)];
      const P = [q[0], q[1], q[2], q[0], q[2], q[3]];
      for (const n of P) this.vertice(x + n[0] * r, y + n[1] * r, z + n[2] * r, n[0], n[1], n[2], 0, 0, c);
    }
  }
  toro(R, r, c) {                     // anillo en el plano XY
    const a = 48, b = 12;
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) {
      const v = (u, w) => { const cu = cos(u), su = sin(u), cw = cos(w), sw = sin(w);
        return [[(R + r * cw) * cu, (R + r * cw) * su, r * sw], [cw * cu, cw * su, sw]]; };
      const u0 = TWO_PI * i / a, u1 = TWO_PI * (i + 1) / a, w0 = TWO_PI * j / b, w1 = TWO_PI * (j + 1) / b;
      const q = [v(u0, w0), v(u1, w0), v(u1, w1), v(u0, w1)];
      for (const k of [0, 1, 2, 0, 2, 3]) this.vertice(q[k][0][0], q[k][0][1], q[k][0][2], q[k][1][0], q[k][1][1], q[k][1][2], 0, 0, c);
    }
  }
  subir() {                           // manda los datos a la tarjeta de video (una sola vez)
    const crear = d => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); return b; };
    this.b = { pos: crear(this.pos), nor: crear(this.nor), uv: crear(this.uv), col: crear(this.col) };
    this.n = this.pos.length / 3;
    this.pos = this.nor = this.uv = this.col = null;
    return this;
  }
}

let prog, progCielo, bufCielo, texBlanca;

function iniciarGL() {
  prog = programa(VERT, FRAG);
  progCielo = programa(CIELO_V, CIELO_F);
  bufCielo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bufCielo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  texBlanca = textura(1, 1, g => { g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1); });
  gl.enable(gl.DEPTH_TEST);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}

// Textura generada por código: se dibuja en un canvas 2D y se sube como imagen
function textura(w, h, dibujar) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  dibujar(c.getContext('2d'));
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  const pot = (w & (w - 1)) === 0 && (h & (h - 1)) === 0;
  if (pot) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
  else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, pot ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, pot ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  return t;
}

// Valores de dibujo de cada llamada (como fill / emissive / texture en Processing)
const estilo = { tinte: [1, 1, 1], emis: [0, 0, 0], emisTex: 0, sinLuz: 0, alfa: 1, brillo: 0.35, shin: 18, tex: null };
function reiniciarEstilo() {
  estilo.tinte = [1, 1, 1]; estilo.emis = [0, 0, 0]; estilo.emisTex = 0; estilo.sinLuz = 0;
  estilo.alfa = 1; estilo.brillo = 0.35; estilo.shin = 18; estilo.tex = null;
}

function dibujarMalla(m) {
  const u = prog.u;
  gl.uniformMatrix4fv(u.uModel, false, matriz);
  gl.uniform3fv(u.uTinte, estilo.tinte); gl.uniform3fv(u.uEmis, estilo.emis);
  gl.uniform1f(u.uEmisTex, estilo.emisTex); gl.uniform1f(u.uSinLuz, estilo.sinLuz);
  gl.uniform1f(u.uAlfa, estilo.alfa); gl.uniform1f(u.uBrillo, estilo.brillo); gl.uniform1f(u.uShin, estilo.shin);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, estilo.tex || texBlanca);
  gl.uniform1f(u.uUsaTex, estilo.tex ? 1 : 0);
  const atr = (nombre, buf, k) => { const l = gl.getAttribLocation(prog.p, nombre); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, 0, 0); };
  atr('aPos', m.b.pos, 3); atr('aNor', m.b.nor, 3); atr('aUV', m.b.uv, 2); atr('aCol', m.b.col, 4);
  gl.drawArrays(gl.TRIANGLES, 0, m.n);
}

// =====================================================================
// CIUDAD (mismas medidas que Ciudad.pde)
// =====================================================================
const N = 11, BLOCK = 260, ROAD = 90, STEP = BLOCK + ROAD, HALF = (N * BLOCK + (N + 1) * ROAD) / 2, CELL = 16;
const blockX0 = i => -HALF + ROAD + i * STEP;
const roadCenter = k => -HALF + ROAD / 2 + k * STEP;
const RADIO_HELIPUERTO = 46;

const ciudad = { edificios: [], murosDia: [], murosNoche: [], colores: null, tipo: [], fachadas: [], fachadasNoche: [] };
const COLOR_FACHADA = ['#D8CBB0', '#4F6475', '#9C5843', '#8E949B', '#E6E8EA', '#3C4A57'];

function crearFachadas() {
  const datos = [['#D8CBB0', '#2E3A48', '#5B7088', 0], ['#4F6475', '#6E9CC4', '#B3D0E8', 1], ['#9C5843', '#26303B', '#4A5868', 0],
                 ['#8E949B', '#34495E', '#6C8AA3', 2], ['#E6E8EA', '#3E566B', '#6F8BA3', 0], ['#3C4A57', '#88B3CF', '#CFE3F0', 1]];
  const noche = ['#2A2620', '#1C2530', '#2B1C18', '#23262B', '#2E3034', '#161D25'];
  datos.forEach(([muro, v1, v2, est], k) => {
    const ventana = (g, x, y) => { if (est === 0) g.fillRect(x + 4, y + 3, 8, 9); else if (est === 1) g.fillRect(x + 1, y + 1, 15, 13); else g.fillRect(x, y + 4, 16, 8); };
    ciudad.fachadas[k] = textura(512, 512, g => {
      g.fillStyle = muro; g.fillRect(0, 0, 512, 512);
      for (let r = 0; r < 32; r++) for (let c = 0; c < 32; c++) {
        const t = azar(1), a = hex(v1), b = hex(v2);
        g.fillStyle = `rgb(${lerp(a[0], b[0], t) | 0},${lerp(a[1], b[1], t) | 0},${lerp(a[2], b[2], t) | 0})`;
        ventana(g, c * 16, r * 16);
      }
    });
    ciudad.fachadasNoche[k] = textura(512, 512, g => {
      g.fillStyle = noche[k]; g.fillRect(0, 0, 512, 512);
      for (let r = 0; r < 32; r++) for (let c = 0; c < 32; c++) {
        const enc = azar(1) < 0.35, t = azar(1);
        const a = enc ? [255, 200, 107] : [13, 20, 32], b = enc ? [255, 243, 214] : [29, 40, 56];
        g.fillStyle = `rgb(${lerp(a[0], b[0], t) | 0},${lerp(a[1], b[1], t) | 0},${lerp(a[2], b[2], t) | 0})`;
        ventana(g, c * 16, r * 16);
      }
    });
  });
}

function construirCiudad() {
  semilla = 11;
  crearFachadas();
  const m = new Malla();
  const muros = COLOR_FACHADA.map(() => new Malla());
  m.plano(-7000, -7000, 7000, 7000, 0.5, [127, 163, 91]);         // pasto
  m.plano(-HALF, -HALF, HALF, HALF, 0, [68, 72, 78]);              // asfalto
  // líneas de carril (sin pintar en los cruces)
  for (let k = 0; k <= N; k++) for (let i = 0; i < N; i++) {
    const a = blockX0(i);
    for (let s = a + 10; s < a + BLOCK - 10; s += 30) {
      m.plano(roadCenter(k) - 1.2, s, roadCenter(k) + 1.2, s + 16, -0.3, [235, 225, 160]);
      m.plano(s, roadCenter(k) - 1.2, s + 16, roadCenter(k) + 1.2, -0.3, [235, 225, 160]);
    }
  }
  for (let i = 0; i < N; i++) {
    ciudad.tipo[i] = [];
    for (let j = 0; j < N; j++) {
      const bx0 = blockX0(i), bz0 = blockX0(j), cx = bx0 + BLOCK / 2, cz = bz0 + BLOCK / 2;
      const centro = i === (N >> 1) && j === (N >> 1);
      const parque = !centro && azar(1) < 0.14;
      ciudad.tipo[i][j] = centro ? 1 : (parque ? 2 : 0);
      m.caja(cx, -1, cz, BLOCK, 2, BLOCK, centro ? [178, 172, 162] : (parque ? [110, 158, 79] : [185, 188, 192]));
      if (centro) crearPlaza(m, cx, cz);
      else if (parque) for (let n = 0; n < 16; n++) agregarArbol(m, azar(bx0 + 22, bx0 + BLOCK - 22), azar(bz0 + 22, bz0 + BLOCK - 22));
      else crearEdificiosManzana(m, muros, bx0, bz0, cx, cz);
    }
  }
  ciudad.colores = m.subir();
  ciudad.muros = muros.map(x => x.subir());
}

const snap16 = v => max(32, Math.round(v / 16) * 16);

function crearEdificiosManzana(m, muros, bx0, bz0, cx, cz) {
  const mg = 16, inner = BLOCK - 2 * mg;
  const r = dist2(cx, cz, 0, 0);
  const boostH = 20 * Math.exp(-pow(r / 650, 2));                  // campana de Gauss: más alto al centro
  const patron = Math.floor(azar(3));
  if (patron === 0) {
    const w = snap16(azar(128, 224)), d = snap16(azar(128, 224));
    agregarEdificio(m, muros, cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, Math.floor(constrain(azar(4, 10) + boostH * azar(0.6, 1.3), 3, 31)));
  } else if (patron === 1) {
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      const lx = bx0 + mg + (a + 0.5) * inner / 2, lz = bz0 + mg + (b + 0.5) * inner / 2;
      const w = snap16(azar(64, 104)), d = snap16(azar(64, 104));
      agregarEdificio(m, muros, lx - w / 2, lz - d / 2, lx + w / 2, lz + d / 2, Math.floor(constrain(azar(3, 8) + boostH * azar(0.3, 0.9), 3, 31)));
    }
  } else {
    for (let a = 0; a < 2; a++) {
      const lx = bx0 + mg + (a + 0.5) * inner / 2;
      const w = snap16(azar(80, 104)), d = snap16(azar(160, 224));
      agregarEdificio(m, muros, lx - w / 2, cz - d / 2, lx + w / 2, cz + d / 2, Math.floor(constrain(azar(3, 9) + boostH * azar(0.4, 1.1), 3, 31)));
    }
  }
}

function agregarEdificio(m, muros, x0, z0, x1, z1, pisos) {
  const h = 2 + pisos * CELL;
  const idx = Math.floor(azar(COLOR_FACHADA.length));
  const s = muros[idx], blanco = [255, 255, 255];
  const muro = (ax, az, bx, bz, nx, nz) => {        // cada piso = 1/32 de la textura (una fila de ventanas)
    const ancho = Math.hypot(bx - ax, bz - az);
    const u1 = ancho / 512, vTop = 1 - (h - 2) / 512;
    s.quad([ax, -h, az], [bx, -h, bz], [bx, -2, bz], [ax, -2, az], [nx, 0, nz], blanco, [0, vTop, u1, vTop, u1, 1, 0, 1]);
  };
  muro(x0, z1, x1, z1, 0, 1); muro(x1, z0, x0, z0, 0, -1); muro(x1, z1, x1, z0, 1, 0); muro(x0, z0, x0, z1, -1, 0);
  const g = azar(85, 125);
  m.plano(x0, z0, x1, z1, -h, [g, g + 2, g + 6]);                    // azotea
  const unidades = Math.floor(azar(0, 3));
  for (let k = 0; k < unidades; k++) {
    const w = azar(10, 22), d = azar(10, 22), hh = azar(5, 10), c = azar(150, 185);
    m.caja(azar(x0 + w, x1 - w), -h - hh / 2, azar(z0 + d, z1 - d), w, hh, d, [c, c, c]);
  }
  if (pisos > 20) m.cilindroY((x0 + x1) / 2, -h - 30, (z0 + z1) / 2, 1.5, 60, [200, 200, 205], 6);
  ciudad.edificios.push({ x0, z0, x1, z1, h, c: hex(COLOR_FACHADA[idx]) });
}

// Árbol: tronco + copa con la forma de CONFIG.FORMA_ARBOL ('E', 'C', 'P' o 'B')
function agregarArbol(m, x, z) {
  const T = CONFIG.TAM_ARBOL, th = azar(10, 16) * T, r = azar(8, 13) * T;
  m.caja(x, -2 - th / 2, z, 3 * T, th, 3 * T, CONFIG.COLOR_TRONCO);
  const hoja = lerpColor(CONFIG.COLOR_COPA_1, CONFIG.COLOR_COPA_2, azar(1)), base = -2 - th;
  if (CONFIG.FORMA_ARBOL === 'C') m.cono(x, base + r * 0.4, z, r, r * 2.6, hoja);
  else if (CONFIG.FORMA_ARBOL === 'P') for (let i = 0; i < 3; i++) { const ri = r * (1 - i * 0.25); m.cono(x, base + r * 0.3 - i * r * 0.75, z, ri, ri * 1.7, hoja); }
  else if (CONFIG.FORMA_ARBOL === 'B') m.caja(x, base - r * 0.7, z, r * 1.8, r * 1.8, r * 1.8, hoja);
  else m.esfera(x, base - r * 0.6, z, r, hoja, 6);
}

function crearPlaza(m, cx, cz) {
  m.disco(cx, cz, RADIO_HELIPUERTO, -2.15, [59, 63, 69]);
  m.disco(cx, cz, 41, -2.25, [242, 194, 48]);
  m.disco(cx, cz, 38, -2.35, [59, 63, 69]);
  m.plano(cx - 14, cz - 16, cx - 8, cz + 16, -2.45, [244, 244, 244]);
  m.plano(cx + 8, cz - 16, cx + 14, cz + 16, -2.45, [244, 244, 244]);
  m.plano(cx - 8, cz - 3, cx + 8, cz + 3, -2.45, [244, 244, 244]);
  const o = BLOCK / 2 - 26;
  agregarArbol(m, cx - o, cz - o); agregarArbol(m, cx + o, cz - o); agregarArbol(m, cx - o, cz + o); agregarArbol(m, cx + o, cz + o);
}

function enManzana(v) {
  const u = v + HALF - ROAD;
  if (u < 0) return false;
  const i = Math.floor(u / STEP);
  return i < N && (u - i * STEP) < BLOCK;
}
const pisoManzana = (x, z) => (enManzana(x) && enManzana(z)) ? -2 : 0;
function superficie(x, z) {                // altura (y) de lo que hay debajo
  let y = pisoManzana(x, z);
  for (const b of ciudad.edificios) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) y = min(y, -b.h);
  return y;
}

// =====================================================================
// AUTOS (como Autos.pde)
// =====================================================================
const autos = [];
let mallaAuto;
function crearAutos() {
  const pinturas = ['#C0392B', '#2E86C1', '#F4F6F7', '#1C2833', '#F1C40F', '#7F8C8D', '#27AE60', '#E67E22'];
  for (let i = 0; i < 40; i++) autos.push({ eje: Math.floor(azar(2)), calle: Math.floor(azar(N + 1)), dir: azar(1) < 0.5 ? -1 : 1,
    s: azar(-HALF, HALF), vel: azar(0.9, 1.6), c: c01(hex(pinturas[Math.floor(azar(pinturas.length))])) });
  // Modelo: carrocería y cabina blancas (se tiñen) + llantas oscuras. Se modela la MITAD
  // derecha y la otra mitad se obtiene con un ESPEJO (x → −x), como en Processing.
  const m = new Malla();
  m.caja(0, -5, 0, 10, 5, 22, [255, 255, 255]);
  m.caja(0, -9.5, -1, 8.5, 4, 11, [215, 225, 235]);
  const mitad = s => {
    m.caja(5 * s, -2, 7, 2, 4, 4.5, [26, 26, 26]); m.caja(5 * s, -2, -7, 2, 4, 4.5, [26, 26, 26]);
    m.caja(3 * s, -5, 11.1, 2.5, 1.5, 0.4, [255, 246, 216]); m.caja(3.5 * s, -5, -11.1, 2, 1.2, 0.4, [192, 57, 43]);
  };
  mitad(1); mitad(-1);
  mallaAuto = m.subir();
}
function actualizarAutos(f) {
  for (const a of autos) { a.s += a.dir * a.vel * f; if (a.s > HALF) a.s = -HALF; if (a.s < -HALF) a.s = HALF; }
}
function dibujarAutos() {
  for (const a of autos) {
    const carril = roadCenter(a.calle) + a.dir * 14;
    pushMatrix();
    if (a.eje === 0) { translate(carril, 0, a.s); rotateY(a.dir > 0 ? 0 : PI); }
    else { translate(a.s, 0, carril); rotateY(a.dir > 0 ? HALF_PI : -HALF_PI); }
    estilo.tinte = a.c; estilo.brillo = 0.8; estilo.shin = 30;
    dibujarMalla(mallaAuto);
    popMatrix();
  }
  reiniciarEstilo();
}

// =====================================================================
// DRON (física de Dron.pde; modelo simplificado de ModeloDron.pde)
// =====================================================================
const DS = 0.1, GROUND_Y = 62, FOOT = GROUND_Y * DS, RADIUS = 15, MAX_SPEED = 0.95, TECHO = -900;
// Brazos: { x, y, z de la bisagra, ángulo (grados), largo, sentido de giro }
const ARMS = [[48, 4, 62, 28, 138, 1], [-48, 4, 62, 152, 138, -1], [46, 11, -58, -38, 132, -1], [-46, 11, -58, 218, 132, 1]];
let mallaDron, mallaHelice, mallaSombra, mallaAnillo, mallaCubo;

function crearModeloDron() {
  const m = new Malla(), BODY = [38, 40, 44], PANEL = [46, 48, 53], ARM = [35, 37, 41], MOTOR = [42, 44, 48];
  m.caja(0, 0, 0, 96, 36, 170, BODY);                 // cuerpo
  m.caja(0, -20, -6, 78, 6, 120, PANEL);              // panel superior
  m.caja(0, 8, 92, 34, 26, 18, [24, 25, 28]);         // gimbal de la cámara
  m.cilindroY(0, 8, 101, 8, 2, [8, 9, 10], 14);       // (se ve como lente al frente)
  for (const a of ARMS) {                             // brazos y motores (jerarquía local de cada brazo)
    const ang = -a[3] * PI / 180, c = cos(ang), s = sin(ang);
    const P = (lx, ly, lz) => [a[0] + lx * c + lz * s, a[1] + ly, a[2] - lx * s + lz * c];
    for (let k = 0; k < 6; k++) {                     // brazo como una serie de cajas cortas
      const p = P(a[4] * (k + 0.5) / 6, -4 - k * 3.5, 0);
      m.caja(p[0], p[1], p[2], 22, 10, 14, ARM);
    }
    const mp = P(a[4], -27, 0);
    m.cilindroY(mp[0], mp[1] + 4, mp[2], 17, 20, MOTOR, 16);
    m.cilindroY(mp[0], mp[1] - 9, mp[2], 5, 8, [201, 204, 209], 10);
  }
  for (const [x, z] of [[40, 50], [-40, 50], [40, -50], [-40, -50]]) m.caja(x, 31, z, 6, 62, 6, [20, 21, 23]);   // patas
  m.caja(-40, GROUND_Y, 0, 6, 4, 140, [20, 21, 23]); m.caja(40, GROUND_Y, 0, 6, 4, 140, [20, 21, 23]);           // esquís
  mallaDron = m.subir();
  const h = new Malla();
  h.caja(0, 0, 0, 125, 2, 11, [47, 50, 54]);
  mallaHelice = h.subir();
  const sm = new Malla(); sm.disco(0, 0, 1, 0, [0, 0, 0], 28); mallaSombra = sm.subir();
  const an = new Malla(); an.toro(26, 2.6, [255, 255, 255]); mallaAnillo = an.subir();
  const cu = new Malla(); cu.caja(0, 0, 0, 14, 14, 14, [255, 255, 255]); cu.caja(0, 0, 0, 16, 3, 3, [60, 60, 70]); mallaCubo = cu.subir();
}

const dron = {
  pos: [0, -2 - FOOT, 0], prev: [0, 0, 0], vel: [0, 0, 0], yaw: PI, yawVel: 0, tiltF: 0, tiltS: 0,
  motores: false, enSuelo: true, propSpeed: 0, propAngle: 0, vida: 100, alertaChoque: 0, choques: 0,
  reiniciar() {
    this.pos = [0, -2 - FOOT, 0]; this.prev = this.pos.slice(); this.vel = [0, 0, 0]; this.yaw = PI; this.yawVel = 0;
    this.tiltF = this.tiltS = 0; this.motores = false; this.enSuelo = true; this.propSpeed = 0; this.vida = 100; this.choques = 0;
  },
  fwd() { return [sin(this.yaw), 0, cos(this.yaw)]; },
  right() { return [-cos(this.yaw), 0, sin(this.yaw)]; },
  volando() { return this.motores && this.propSpeed > 0.8 * MAX_SPEED; },
  chocar(d) {
    if (juego.estado !== 'JUEGO') return;
    if (this.alertaChoque < 0.33) { this.choques++; this.vida = max(0, this.vida - d); }
    this.alertaChoque = 0.75;
  },
  actualizar(dt, e) {
    const f = dt * 60;
    this.alertaChoque = max(0, this.alertaChoque - dt);
    const boost = e.turbo ? 2.1 : 1;
    this.propSpeed = lerp(this.propSpeed, this.motores ? MAX_SPEED : 0, 1 - pow(0.96, f));
    this.propAngle += this.propSpeed * f;
    const v = this.vel;
    if (this.volando()) {
      const fw = this.fwd(), r = this.right(), a = CONFIG.ACELERACION_DRON * boost;
      v[0] += (fw[0] * e.avance + r[0] * e.lateral) * a * f;
      v[2] += (fw[2] * e.avance + r[2] * e.lateral) * a * f;
      v[1] -= e.vertical * CONFIG.EMPUJE_VERTICAL * boost * f;      // −y = hacia arriba
      this.yawVel -= e.giro * CONFIG.VEL_GIRO_DRON * f;
      v[0] *= pow(CONFIG.FRICCION_AIRE, f); v[2] *= pow(CONFIG.FRICCION_AIRE, f); v[1] *= pow(0.88, f);
    } else {
      v[1] += CONFIG.GRAVEDAD * f;
      const fr = this.enSuelo ? 0.7 : 0.99;
      v[0] *= pow(fr, f); v[2] *= pow(fr, f);
    }
    this.yawVel *= pow(0.82, f);
    this.yaw += this.yawVel * f;
    this.prev = this.pos.slice();
    const p = this.pos;
    p[0] += v[0] * f; p[1] += v[1] * f; p[2] += v[2] * f;
    this.enSuelo = false;
    this.colisionEdificios();
    const piso = pisoManzana(p[0], p[2]);
    if (p[1] > piso - FOOT) {
      if (v[1] > 5) this.chocar(map(min(v[1], 12), 5, 12, 15, 60));
      p[1] = piso - FOOT; v[1] = 0; this.enSuelo = true;
    }
    if (p[1] < TECHO) { p[1] = TECHO; v[1] = 0; }
    const lim = HALF + 400;
    p[0] = constrain(p[0], -lim, lim); p[2] = constrain(p[2], -lim, lim);
    const lf = v[0] * sin(this.yaw) + v[2] * cos(this.yaw), ls = v[0] * -cos(this.yaw) + v[2] * sin(this.yaw);
    const k = this.enSuelo ? 0 : 1, suave = 1 - pow(0.88, f);
    this.tiltF = lerp(this.tiltF, constrain(lf / 5, -1, 1) * 0.42 * k, suave);
    this.tiltS = lerp(this.tiltS, constrain(ls / 5, -1, 1) * 0.42 * k - this.yawVel * 3 * k, suave);
  },
  colisionEdificios() {
    const p = this.pos, v = this.vel, prevBottom = this.prev[1] + FOOT;
    for (const b of ciudad.edificios) {
      if (p[1] + FOOT <= -b.h) continue;
      const cx = constrain(p[0], b.x0, b.x1), cz = constrain(p[2], b.z0, b.z1);
      const dx = p[0] - cx, dz = p[2] - cz, d2 = dx * dx + dz * dz;
      if (d2 >= RADIUS * RADIUS) continue;
      if (prevBottom <= -b.h + 0.5) {                    // aterriza en la azotea
        if (v[1] > 5) this.chocar(map(min(v[1], 12), 5, 12, 15, 60));
        p[1] = -b.h - FOOT; if (v[1] > 0) v[1] = 0; this.enSuelo = true; continue;
      }
      let nx, nz, pen;
      if (d2 > 1e-6) { const d = sqrt(d2); nx = dx / d; nz = dz / d; pen = RADIUS - d; }
      else {
        const l = p[0] - b.x0, r = b.x1 - p[0], n = p[2] - b.z0, s = b.z1 - p[2], mm = min(l, r, n, s);
        if (mm === l) { nx = -1; nz = 0; pen = l + RADIUS; } else if (mm === r) { nx = 1; nz = 0; pen = r + RADIUS; }
        else if (mm === n) { nx = 0; nz = -1; pen = n + RADIUS; } else { nx = 0; nz = 1; pen = s + RADIUS; }
      }
      p[0] += nx * pen; p[2] += nz * pen;
      const vn = v[0] * nx + v[2] * nz;
      if (vn < 0) {
        if (-vn > 1.8) this.chocar(constrain(map(-vn, 1.8, 5, 6, 28), 6, 35));
        v[0] -= 1.5 * vn * nx; v[2] -= 1.5 * vn * nz;
      }
    }
  },
  // JERARQUÍA DE TRANSFORMACIONES: mundo → dron → brazo → hélice
  dibujar(t) {
    const flotando = !this.enSuelo && this.motores, bob = flotando ? sin(t * 2.2) * 0.8 : 0;
    pushMatrix();
    translate(this.pos[0], this.pos[1] + bob, this.pos[2]);
    rotateY(this.yaw);            // 1) rumbo
    rotateX(-this.tiltF);         // 2) cabeceo al avanzar
    rotateZ(-this.tiltS);         // 3) alabeo al moverse de lado
    scale(DS);                    // 4) el modelo mide ≈ 500 unidades
    estilo.brillo = 0.9; estilo.shin = 40;
    dibujarMalla(mallaDron);
    for (const a of ARMS) {       // cada hélice en su propio sistema de coordenadas
      pushMatrix();
      translate(a[0], a[1], a[2]);
      rotateY(-a[3] * PI / 180);
      translate(a[4], -38, 0);
      rotateY(this.propAngle * a[5]);
      dibujarMalla(mallaHelice);
      popMatrix();
    }
    // LED trasero (emisión propia)
    pushMatrix(); translate(0, -8, -86); scale(0.12, 0.08, 0.05);
    estilo.emis = c01(hex('#5082FF')); estilo.sinLuz = 1;
    dibujarMalla(mallaSombra);
    popMatrix();
    popMatrix();
    reiniciarEstilo();
  },
  dibujarSombra() {
    const s = superficie(this.pos[0], this.pos[2]), alt = s - this.pos[1];
    const r = constrain(22 - alt * 0.04, 9, 22), a = constrain(0.45 - alt * 0.0012, 0.08, 0.45);
    pushMatrix(); translate(this.pos[0], s - 0.6, this.pos[2]); scale(r, 1, r);
    estilo.sinLuz = 1; estilo.tinte = [0, 0, 0]; estilo.alfa = a;
    gl.enable(gl.BLEND); gl.depthMask(false);
    dibujarMalla(mallaSombra);
    gl.depthMask(true); gl.disable(gl.BLEND);
    popMatrix(); reiniciarEstilo();
  },
};

// =====================================================================
// ANILLOS Y MISIONES
// =====================================================================
const RING_R = 26;
let anillos = [];
const MISIONES = [
  { nombre: 'Entrenamiento', desc: 'Atraviesa los anillos EN ORDEN. El siguiente es el que brilla.', amb: 'dia', limite: 170, oro: 70, plata: 105, anillos: 8, yMin: 35, yMax: 200 },
  { nombre: 'Patrulla nocturna', desc: 'Los mismos anillos, pero de noche: usa el reflector del dron.', amb: 'noche', limite: 250, oro: 120, plata: 175, anillos: 8, yMin: 35, yMax: 150 },
  { nombre: 'Atardecer', desc: 'Anillos más altos con el sol bajo.', amb: 'tarde', limite: 280, oro: 135, plata: 195, anillos: 10, yMin: 40, yMax: 260 },
  { nombre: 'Vuelo libre', desc: 'Sin reloj. Cambia el ambiente con la tecla L.', amb: 'dia', limite: 0, anillos: 0 },
];

function crearAnillos(m) {
  semilla = 2024 + juego.indiceMision * 7;
  const sueltos = [];
  let intentos = 0;
  while (sueltos.length < m.anillos && intentos++ < 800) {
    const eje = Math.floor(azar(2)), k = Math.floor(azar(N + 1)), j = Math.floor(azar(N));
    const along = blockX0(j) + BLOCK / 2, y = -azar(m.yMin, m.yMax);
    const x = eje === 0 ? roadCenter(k) : along, z = eje === 0 ? along : roadCenter(k);
    let ok = dist2(x, z, 0, 0) >= 200;
    for (const r of sueltos) if (dist2(r.x, r.z, x, z) < 260) ok = false;
    if (ok) sueltos.push({ x, y, z, eje: eje === 0 ? 1 : 0, tomado: false, fade: 0, aparece: 0 });
  }
  anillos = [];
  let px = 0, pz = 0;
  while (sueltos.length) {                       // orden por vecino más cercano
    let mejor = 0;
    sueltos.forEach((a, i) => { if (dist2(px, pz, a.x, a.z) < dist2(px, pz, sueltos[mejor].x, sueltos[mejor].z)) mejor = i; });
    const a = sueltos.splice(mejor, 1)[0];
    anillos.push(a); px = a.x; pz = a.z;
  }
}
const siguienteAnillo = () => anillos.find(a => !a.tomado);

function actualizarAnillos(dt) {
  for (const r of anillos) if (r.tomado) r.fade = min(1, r.fade + dt * 2.4);
  const r = siguienteAnillo();
  if (!r) return;
  r.aparece = min(1, r.aparece + dt * 1.8);
  const A = dron.prev, B = dron.pos;
  const sP = r.eje === 0 ? A[0] - r.x : A[2] - r.z, sN = r.eje === 0 ? B[0] - r.x : B[2] - r.z;
  if (sP * sN > 0 || (sP === 0 && sN === 0)) return;            // no cruzó el plano
  const f = abs(sP) / max(1e-6, abs(sP) + abs(sN));             // punto del cruce (interpolación)
  const p = [lerp(A[0], B[0], f), lerp(A[1], B[1], f), lerp(A[2], B[2], f)];
  const radial = r.eje === 0 ? dist2(p[1], p[2], r.y, r.z) : dist2(p[0], p[1], r.x, r.y);
  if (radial < RING_R - 3) { r.tomado = true; aviso('+1 anillo'); }
}

function dibujarAnillos(t) {
  const sig = siguienteAnillo();
  gl.enable(gl.BLEND);
  for (const r of anillos) {
    if (r.tomado && r.fade >= 1) continue;
    if (!r.tomado && r !== sig) continue;
    pushMatrix();
    translate(r.x, r.y, r.z);
    if (r.eje === 0) rotateY(HALF_PI);
    const e = r.aparece;
    scale(r.tomado ? 1 + r.fade * 0.6 : max(0.01, e < 1 ? sin(e * HALF_PI * 1.2) / sin(HALF_PI * 1.2) : 1));
    const brillo = 0.6 + 0.4 * sin(t * 4 + r.x);
    estilo.tinte = [1, 0.82, 0.31]; estilo.emis = [0.55 * brillo, 0.4 * brillo, 0.05]; estilo.brillo = 1; estilo.shin = 50;
    estilo.alfa = r.tomado ? 1 - r.fade : 1;
    dibujarMalla(mallaAnillo);
    popMatrix();
  }
  gl.disable(gl.BLEND);
  reiniciarEstilo();
}

// Objeto que gira (rotación continua con eje y velocidad de CONFIG): un cubo de
// información sobre el helipuerto
function girarObjeto(t) {
  const a = t * CONFIG.GIRO_VELOCIDAD;
  if (CONFIG.GIRO_EJE === 'X') rotateX(a); else if (CONFIG.GIRO_EJE === 'Z') rotateZ(a); else rotateY(a);
}

// =====================================================================
// AMBIENTES E ILUMINACIÓN (como Ambiente.pde)
// =====================================================================
const AMBIENTES = {
  dia:   { nombre: 'Día', arriba: [111, 166, 220], abajo: [214, 230, 242], niebla: [205, 222, 236], dens: 0.00022,
           amb: () => CONFIG.LUZ_AMBIENTE_DIA, sol: () => CONFIG.LUZ_SOL_DIA, dir: () => CONFIG.DIR_SOL, rel: [70, 80, 100], relDir: [0.5, 0.3, 0.6], esp: () => CONFIG.BRILLO_SOL_DIA, noche: false },
  tarde: { nombre: 'Atardecer', arriba: [59, 76, 122], abajo: [242, 164, 107], niebla: [226, 160, 120], dens: 0.00030,
           amb: () => [72, 62, 74], sol: () => CONFIG.LUZ_SOL_TARDE, dir: () => [0.85, 0.32, -0.3], rel: [60, 55, 90], relDir: [-0.6, 0.4, 0.3], esp: () => [255, 190, 140], noche: false },
  noche: { nombre: 'Noche', arriba: [5, 7, 15], abajo: [27, 36, 64], niebla: [20, 27, 46], dens: 0.00045,
           amb: () => [28, 32, 46], sol: () => CONFIG.LUZ_LUNA, dir: () => [0.3, 0.8, 0.4], rel: [0, 0, 0], relDir: [0, 1, 0], esp: () => [90, 100, 140], noche: true },
};
const ORDEN_AMB = ['dia', 'tarde', 'noche'];

function luces(ojo) {
  const A = AMBIENTES[juego.ambiente], u = prog.u;
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
  gl.uniform3fv(u.uAmb, c01(A.amb())); gl.uniform3fv(u.uSolCol, c01(A.sol())); gl.uniform3fv(u.uSolDir, norm(A.dir()));
  gl.uniform3fv(u.uRelCol, c01(A.rel)); gl.uniform3fv(u.uRelDir, norm(A.relDir));
  gl.uniform3fv(u.uEsp, c01(A.esp())); gl.uniform3fv(u.uOjo, ojo);
  gl.uniform3fv(u.uNiebla, c01(A.niebla)); gl.uniform1f(u.uNieblaDens, A.dens);
  // Reflector del dron: solo de noche, hacia el frente y abajo
  const fw = dron.fwd(), d = norm([fw[0], 0.9, fw[2]]);
  gl.uniform3fv(u.uFocoPos, [dron.pos[0], dron.pos[1] + 3, dron.pos[2]]);
  gl.uniform3fv(u.uFocoDir, d);
  gl.uniform3fv(u.uFocoCol, A.noche && dron.motores ? c01(CONFIG.LUZ_FOCO_DRON).map(x => x * 0.9) : [0, 0, 0]);
  gl.uniform1f(u.uFocoCos, cos(CONFIG.ANGULO_FOCO_DRON));
}

// =====================================================================
// CÁMARAS (como Camara.pde) + TOMA DE ENTRADA POR FOTOGRAMAS CLAVE
// =====================================================================
const NOMBRE_CAMARA = ['Persecución', 'Cámara del dron', 'Aérea', 'Órbita', 'Fija'];
const camara = {
  modo: 0, distancia: CONFIG.DIST_CAMARA, mirarYaw: 0, mirarPitch: 0, quieta: 0, gimbal: 0.05,
  ojo: [0, -200, 300], mira: [0, 0, 0], orbAng: 0, orbElev: 0.45, poste: null, intro: null, fov: CONFIG.FOV_CAMARA, cerca: 2,
  reiniciar() {
    const fw = dron.fwd(), p = dron.pos;
    this.mirarYaw = this.mirarPitch = 0; this.poste = null; this.intro = null;
    this.ojo = [p[0] - fw[0] * 80, p[1] - 25, p[2] - fw[2] * 80]; this.mira = [p[0] + fw[0] * 150, p[1] - 5, p[2] + fw[2] * 150];
  },
  siguiente() { this.modo = (this.modo + 1) % 5; this.poste = null; aviso('Cámara: ' + NOMBRE_CAMARA[this.modo]); },
  arrastrar(dx, dy) {
    if (this.modo === 3) { this.orbAng -= dx * 0.01; this.orbElev = constrain(this.orbElev + dy * 0.008, -0.1, 1.4); }
    else if (this.modo === 0 || this.modo === 2) { this.quieta = 0; this.mirarYaw -= dx * 0.008; this.mirarPitch = constrain(this.mirarPitch + dy * 0.005, -0.55, 0.8); }
  },
  zoom(k) { if (this.modo === 1) this.gimbal = constrain(this.gimbal + Math.log(k) * 0.45, -0.35, 1.2); else this.distancia = constrain(this.distancia * k, 35, 400); },
  posteMasCercano(p) {
    let mejor = null;
    for (let i = 0; i <= N; i += 2) for (let j = 0; j <= N; j += 2) {
      const c = [roadCenter(i), -150, roadCenter(j)];
      if (!mejor || Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) < Math.hypot(mejor[0] - p[0], mejor[1] - p[1], mejor[2] - p[2])) mejor = c;
    }
    return mejor;
  },
  actualizar(dt, e) {
    const f = dt * 60, d = dron, fw = d.fwd(), p = d.pos;
    const acercar = (v, dest, k) => { for (let i = 0; i < 3; i++) v[i] = lerp(v[i], dest[i], k); };
    this.fov = CONFIG.FOV_CAMARA; this.cerca = 2;
    if (this.intro && this.intro.activa) {
      if (d.motores || e.avance || e.lateral || e.vertical || e.giro) this.intro.activa = false;
      else { this.intro.evaluar(dt, this.ojo, this.mira); return; }
    }
    if (this.modo === 1) {                                    // primera persona
      this.fov = PI / 2.6; this.cerca = 0.5;
      this.ojo = [p[0] + fw[0] * 11, p[1] + 2, p[2] + fw[2] * 11];
      this.gimbal = constrain(this.gimbal - e.camY * 0.02 * f, -0.35, 1.2);
      const pitch = d.tiltF * 0.6 + this.gimbal;
      this.mira = [this.ojo[0] + fw[0] * 100 * cos(pitch), this.ojo[1] + 100 * sin(pitch), this.ojo[2] + fw[2] * 100 * cos(pitch)];
    } else if (this.modo === 3) {                             // órbita
      this.orbAng += dt * CONFIG.VEL_ORBITA - e.camX * CONFIG.SENS_CAMARA_X * f;
      this.orbElev = constrain(this.orbElev - e.camY * CONFIG.SENS_CAMARA_Y * f, -0.1, 1.4);
      const r = this.distancia * 2.2;
      const des = [p[0] + r * cos(this.orbElev) * sin(this.orbAng), min(p[1] - r * sin(this.orbElev), -4), p[2] + r * cos(this.orbElev) * cos(this.orbAng)];
      acercar(this.ojo, des, 1 - pow(0.85, f)); acercar(this.mira, p, 1 - pow(0.7, f));
    } else if (this.modo === 4) {                             // fija (estática)
      const c = this.posteMasCercano(p);
      const dd = q => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      if (!this.poste || dd(c) < dd(this.poste) * 0.6) this.poste = c;
      this.ojo = this.poste.slice(); acercar(this.mira, p, 1 - pow(0.8, f)); this.fov = PI / 3.6;
    } else {                                                  // persecución y aérea
      if (abs(e.camX) > 0.05 || abs(e.camY) > 0.05) {
        this.quieta = 0;
        this.mirarYaw -= e.camX * CONFIG.SENS_CAMARA_X * f;
        this.mirarPitch = constrain(this.mirarPitch - e.camY * CONFIG.SENS_CAMARA_Y * f, -0.55, 0.8);
      } else if ((this.quieta += dt) > 1 && !raton.arrastrando) {
        this.mirarYaw = lerp(this.mirarYaw, 0, 1 - pow(0.92, f)); this.mirarPitch = lerp(this.mirarPitch, 0, 1 - pow(0.92, f));
      }
      const ang = d.yaw + this.mirarYaw + (e.atras ? PI : 0), dc = [sin(ang), 0, cos(ang)];
      const el = (this.modo === 0 ? 0.31 : 1.15) + this.mirarPitch, ds = this.modo === 0 ? this.distancia : this.distancia * 4;
      const des = [p[0] - dc[0] * ds * cos(el), min(p[1] - ds * sin(el), -4), p[2] - dc[2] * ds * cos(el)];
      const v = el * (this.modo === 0 ? 0.2 : 0.75);
      const mira = [des[0] + dc[0] * cos(v) * 200, des[1] + sin(v) * 200, des[2] + dc[2] * cos(v) * 200];
      acercar(this.ojo, des, 1 - pow(0.85, f)); acercar(this.mira, mira, 1 - pow(0.75, f));
    }
  },
};

// Fotogramas clave con interpolación Catmull-Rom y suavizado (Animacion.pde)
class AnimacionClave {
  constructor() { this.claves = []; this.t = 0; this.activa = false; }
  agregar(t, ojo, mira) { this.claves.push({ t, ojo, mira }); }
  duracion() { return this.claves.length ? this.claves[this.claves.length - 1].t : 0; }
  iniciar() { this.t = 0; this.activa = this.claves.length >= 2; return this; }
  evaluar(dt, ojo, mira) {
    this.t += dt;
    if (this.t >= this.duracion()) { this.activa = false; this.t = this.duracion(); }
    let i = 0;
    while (i < this.claves.length - 2 && this.t > this.claves[i + 1].t) i++;
    const a = this.claves[i], b = this.claves[i + 1];
    let u = constrain((this.t - a.t) / max(0.001, b.t - a.t), 0, 1);
    u = u * u * (3 - 2 * u);                                  // ease in-out
    const p0 = this.claves[max(0, i - 1)], p3 = this.claves[min(this.claves.length - 1, i + 2)];
    const cr = (P0, P1, P2, P3) => [0, 1, 2].map(k => 0.5 * (2 * P1[k] + (-P0[k] + P2[k]) * u + (2 * P0[k] - 5 * P1[k] + 4 * P2[k] - P3[k]) * u * u + (-P0[k] + 3 * P1[k] - 3 * P2[k] + P3[k]) * u * u * u));
    const o = cr(p0.ojo, a.ojo, b.ojo, p3.ojo), m = cr(p0.mira, a.mira, b.mira, p3.mira);
    for (let k = 0; k < 3; k++) { ojo[k] = o[k]; mira[k] = m[k]; }
  }
}
function tomaEntrada() {
  const p = dron.pos, f = dron.fwd(), an = new AnimacionClave();
  an.agregar(0.0, [p[0] + 600, p[1] - 700, p[2] + 600], [p[0], p[1] - 40, p[2]]);   // alto, sobre los edificios
  an.agregar(1.3, [p[0] - 150, p[1] - 380, p[2] + 150], [p[0], p[1] - 20, p[2]]);   // bajando dentro de la plaza
  an.agregar(2.4, [p[0] - 120, p[1] - 170, p[2] - 110], [p[0], p[1], p[2]]);
  an.agregar(3.2, [p[0] - f[0] * 80, p[1] - 25, p[2] - f[2] * 80], [p[0] + f[0] * 150, p[1] - 5, p[2] + f[2] * 150]);
  return an.iniciar();
}

// =====================================================================
// ENTRADA: teclado, ratón y mando (Gamepad API, mismo esquema que GTA V)
// =====================================================================
const teclas = {}, recien = {};
const raton = { arrastrando: false, x: 0, y: 0 };
let mandoAntes = [];
const entrada = { avance: 0, lateral: 0, vertical: 0, giro: 0, camX: 0, camY: 0, turbo: false, atras: false, mando: false };

addEventListener('keydown', ev => {
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (!teclas[k]) recien[k] = true;
  teclas[k] = true;
  if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(ev.key)) ev.preventDefault();
});
addEventListener('keyup', ev => { const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key; teclas[k] = false; });
addEventListener('blur', () => { for (const k in teclas) teclas[k] = false; });
capa.addEventListener('contextmenu', ev => ev.preventDefault());
capa.addEventListener('mousedown', ev => {
  raton.x = ev.clientX; raton.y = ev.clientY;
  if (ev.button === 2) raton.arrastrando = true;
  else if (ev.button === 0) clicMenu(ev.clientX, ev.clientY);
});
addEventListener('mouseup', () => { raton.arrastrando = false; });
addEventListener('mousemove', ev => {
  if (raton.arrastrando) camara.arrastrar(ev.clientX - raton.x, ev.clientY - raton.y);
  raton.x = ev.clientX; raton.y = ev.clientY;
});
capa.addEventListener('wheel', ev => { ev.preventDefault(); camara.zoom(ev.deltaY > 0 ? 1.08 : 1 / 1.08); }, { passive: false });

const tecla = k => !!teclas[k];
const pulsada = k => { const r = !!recien[k]; return r; };
const curva = v => { v = abs(v) < 0.15 ? 0 : v; return 0.6 * v + 0.4 * v * v * v; };

function leerEntrada() {
  const e = entrada;
  e.avance = (tecla('w') ? 1 : 0) - (tecla('s') ? 1 : 0);
  e.lateral = (tecla('d') ? 1 : 0) - (tecla('a') ? 1 : 0);
  e.vertical = (tecla('ArrowUp') ? 1 : 0) - (tecla('ArrowDown') ? 1 : 0);
  e.giro = (tecla('ArrowRight') || tecla('e') ? 1 : 0) - (tecla('ArrowLeft') || tecla('q') ? 1 : 0);
  e.turbo = tecla('Shift'); e.atras = tecla('v'); e.camX = 0; e.camY = 0;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const g = [...pads].find(p => p && p.connected);
  e.mando = !!g;
  if (g) {
    const b = i => g.buttons[i] ? g.buttons[i].value : 0, bp = i => g.buttons[i] && g.buttons[i].pressed;
    const nuevo = i => bp(i) && !mandoAntes[i];
    e.avance += curva(-g.axes[1] || 0); e.lateral += curva(g.axes[0] || 0);
    e.vertical += b(7) - b(6);                                  // RT sube, LT baja
    e.giro += (bp(5) ? 1 : 0) - (bp(4) ? 1 : 0);                // RB / LB giran
    e.camX = curva(g.axes[2] || 0); e.camY = curva(g.axes[3] || 0);
    if (bp(10)) e.turbo = true; if (bp(11)) e.atras = true;
    if (nuevo(3)) recien[' '] = true;                           // Y: motores
    if (nuevo(1)) recien['c'] = true;                           // B: cámara
    if (nuevo(9)) recien['Escape'] = true;                      // Start: pausa
    if (nuevo(0)) recien['Enter'] = true;                       // A: aceptar en menús
    if (nuevo(12) || (g.axes[1] < -0.6 && !mandoAntes.arriba)) recien['ArrowUp'] = true;
    if (nuevo(13) || (g.axes[1] > 0.6 && !mandoAntes.abajo)) recien['ArrowDown'] = true;
    if (nuevo(8)) recien['l'] = true;                           // View/Back: ambiente
    mandoAntes = g.buttons.map(x => x.pressed); mandoAntes.arriba = g.axes[1] < -0.6; mandoAntes.abajo = g.axes[1] > 0.6;
    if (b(7) > 0.5 && !dron.motores && juego.estado === 'JUEGO') dron.motores = true;   // RT enciende, como en GTA
  }
  e.avance = constrain(e.avance, -1, 1); e.lateral = constrain(e.lateral, -1, 1);
  e.vertical = constrain(e.vertical, -1, 1); e.giro = constrain(e.giro, -1, 1);
}

// =====================================================================
// ESTADO DEL JUEGO
// =====================================================================
const juego = { estado: 'MENU', sel: 0, indiceMision: 0, ambiente: 'dia', tiempo: 0, corriendo: false, pausa: false, ayuda: true,
                resultado: null, avisos: [], t: 0, mapa: true };
function aviso(txt) { juego.avisos.push({ txt, t: 2 }); }

function iniciarMision(i) {
  juego.indiceMision = i;
  const m = MISIONES[i];
  juego.ambiente = m.amb; juego.tiempo = 0; juego.corriendo = false; juego.pausa = false; juego.resultado = null;
  dron.reiniciar(); crearAnillos(m);
  camara.reiniciar(); camara.intro = tomaEntrada();
  juego.estado = 'JUEGO';
}

function medalla(m, t) { return t <= m.oro ? 'ORO' : t <= m.plata ? 'PLATA' : 'BRONCE'; }

function actualizarJuego(dt) {
  const m = MISIONES[juego.indiceMision];
  if (pulsada(' ')) { dron.motores = !dron.motores; }
  if (pulsada('c')) camara.siguiente();
  if (pulsada('h')) juego.ayuda = !juego.ayuda;
  if (pulsada('m')) juego.mapa = !juego.mapa;
  if (pulsada('r')) { iniciarMision(juego.indiceMision); return; }
  if (pulsada('l')) { juego.ambiente = ORDEN_AMB[(ORDEN_AMB.indexOf(juego.ambiente) + 1) % 3]; aviso('Ambiente: ' + AMBIENTES[juego.ambiente].nombre); }
  if (pulsada('z')) camara.zoom(1 / 1.15);
  if (pulsada('x')) camara.zoom(1.15);
  if (dron.motores && !juego.corriendo) juego.corriendo = true;
  if (juego.corriendo) juego.tiempo += dt;
  dron.actualizar(dt, entrada);
  actualizarAnillos(dt);
  if (m.anillos > 0 && !siguienteAnillo()) juego.resultado = { ok: true, tiempo: juego.tiempo, medalla: medalla(m, juego.tiempo) };
  else if (m.limite > 0 && juego.tiempo >= m.limite) juego.resultado = { ok: false, motivo: 'Se acabó el tiempo' };
  else if (dron.vida <= 0) juego.resultado = { ok: false, motivo: 'El dron quedó destruido' };
  if (juego.resultado) { juego.estado = 'RESULTADO'; juego.sel = 0; }
}

// =====================================================================
// DIBUJO DE LA ESCENA 3D
// =====================================================================
let VP = M4.ident();
const FLIP = M4.escala(1, -1, 1);     // Processing (Y hacia abajo) → WebGL (Y hacia arriba)

function dibujarEscena(t) {
  const W = lienzo.width, H = lienzo.height;
  gl.viewport(0, 0, W, H);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const A = AMBIENTES[juego.ambiente];
  // 1) cielo (degradado de pantalla completa)
  gl.useProgram(progCielo.p); gl.depthMask(false);
  gl.uniform3fv(progCielo.u.uArriba, c01(A.arriba)); gl.uniform3fv(progCielo.u.uAbajo, c01(A.abajo));
  const l = gl.getAttribLocation(progCielo.p, 'aP');
  gl.bindBuffer(gl.ARRAY_BUFFER, bufCielo); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disableVertexAttribArray(l); gl.depthMask(true);
  // 2) cámara: perspective() + camera()
  gl.useProgram(prog.p);
  for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
  let ojo = camara.ojo.slice();
  if (dron.alertaChoque > 0) { const a = dron.alertaChoque / 0.75 * 2.5; ojo[0] += (Math.random() * 2 - 1) * a; ojo[1] += (Math.random() * 2 - 1) * a; }
  const P = M4.perspectiva(camara.fov, W / H, camara.cerca, 15000);
  const V = M4.mirarA(M4.aplicar(FLIP, ojo), M4.aplicar(FLIP, camara.mira), [0, 1, 0]);
  VP = M4.mul(M4.mul(P, V), FLIP);
  gl.uniformMatrix4fv(prog.u.uVP, false, VP);
  // 3) luces
  luces(ojo);
  // 4) ciudad (geometría retenida) y muros con textura
  matriz = M4.ident(); reiniciarEstilo();
  estilo.brillo = 0.15; dibujarMalla(ciudad.colores);
  ciudad.muros.forEach((mm, i) => {
    estilo.tex = A.noche ? ciudad.fachadasNoche[i] : ciudad.fachadas[i];
    estilo.emisTex = A.noche ? 0.85 : 0; estilo.brillo = i === 1 || i === 5 ? 0.9 : 0.25; estilo.shin = 30;
    dibujarMalla(mm);
  });
  reiniciarEstilo();
  // 5) objetos
  dibujarAutos();
  pushMatrix(); translate(60, -40, 60); girarObjeto(t);                    // cubo que gira junto al helipuerto
  estilo.tinte = c01(hex(CONFIG.COLOR_ACENTO)); estilo.emis = [0.08, 0.12, 0.2]; estilo.brillo = 1; estilo.shin = 60;
  dibujarMalla(mallaCubo); popMatrix(); reiniciarEstilo();
  if (camara.modo !== 1 || (camara.intro && camara.intro.activa)) dron.dibujar(t);
  dron.dibujarSombra();
  // 6) transparentes al final
  dibujarAnillos(t);
}

// Proyección 3D → 2D (como screenX / screenY de Processing)
function pantalla(p) {
  const c = M4.aplicar(VP, p);
  if (c[3] <= 0) return null;
  return [(c[0] / c[3] * 0.5 + 0.5) * capa.width / devicePixelRatio, (1 - (c[1] / c[3] * 0.5 + 0.5)) * capa.height / devicePixelRatio];
}

// =====================================================================
// INTERFAZ 2D (HUD y menús) en un canvas encima del 3D
// =====================================================================
const OPCIONES_MENU = () => [...MISIONES.map(m => m.nombre), 'Controles', 'Volver a la página del proyecto'];
let botones = [];

function panel(x, y, w, h, a) { g2.fillStyle = `rgba(10,14,24,${a === undefined ? 0.72 : a})`; redondo(x, y, w, h, 12); g2.fill(); }
function redondo(x, y, w, h, r) { g2.beginPath(); g2.moveTo(x + r, y); g2.arcTo(x + w, y, x + w, y + h, r); g2.arcTo(x + w, y + h, x, y + h, r); g2.arcTo(x, y + h, x, y, r); g2.arcTo(x, y, x + w, y, r); g2.closePath(); }
function texto(s, x, y, tam, col, al, peso) { g2.font = `${peso || ''} ${tam}px system-ui, -apple-system, 'Segoe UI', sans-serif`; g2.fillStyle = col || '#fff'; g2.textAlign = al || 'left'; g2.fillText(s, x, y); }
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function dibujarMenu(W, H) {
  g2.fillStyle = 'rgba(5,8,16,0.35)'; g2.fillRect(0, 0, W, H);
  g2.save(); g2.translate(58, 92); g2.transform(1, 0, -0.18 + 0.03 * sin(juego.t * 1.5), 1, 0, 0);   // SESGADO del título
  texto('DRON EXPLORADOR 3D', 0, 0, 46, CONFIG.COLOR_ACENTO, 'left', '800'); g2.restore();
  texto('Versión web · Graficación · TecNM Campus Chilpancingo', 60, 124, 15, '#CFE3FF');
  const ops = OPCIONES_MENU(); botones = [];
  ops.forEach((o, i) => {
    const y = 170 + i * 52, s = juego.sel === i;
    panel(56, y, 420, 42, s ? 0.85 : 0.55);
    if (s) { g2.strokeStyle = CONFIG.COLOR_ACENTO; g2.lineWidth = 2; redondo(56, y, 420, 42, 12); g2.stroke(); }
    texto(o, 76, y + 27, 18, s ? CONFIG.COLOR_ACENTO : '#fff', 'left', s ? '700' : '');
    if (i < MISIONES.length) { const m = MISIONES[i]; texto(AMBIENTES[m.amb].nombre + (m.limite ? ' · ' + mmss(m.limite) : ''), 460, y + 27, 13, '#9FB3CC', 'right'); }
    botones.push({ x: 56, y, w: 420, h: 42, i });
  });
  const i = juego.sel;
  if (i < MISIONES.length) { panel(56, 170 + ops.length * 52 + 8, 420, 60, 0.55); texto(MISIONES[i].desc, 72, 170 + ops.length * 52 + 44, 13.5, '#DDE7F3'); }
  texto('↑ ↓ para elegir · ENTER para jugar · también con clic o con el mando (A)', 60, H - 28, 13, '#9FB3CC');
  if (juego.verControles) dibujarControles(W, H);
}

function dibujarControles(W, H) {
  const filas = [['Encender / apagar motores', 'ESPACIO', 'Y (o RT)'], ['Subir / bajar', '↑ / ↓', 'RT / LT'], ['Adelante / atrás', 'W / S', 'Palanca izq. ↕'],
    ['Izquierda / derecha', 'A / D', 'Palanca izq. ↔'], ['Girar', '← / →  o  Q / E', 'LB / RB'], ['Turbo', 'SHIFT', 'L3'],
    ['Mirar alrededor', 'Clic derecho + arrastrar', 'Palanca derecha'], ['Mirar atrás', 'V', 'R3'], ['Cambiar cámara (5)', 'C', 'B'],
    ['Acercar / alejar', 'Rueda o Z / X', '—'], ['Ambiente día / tarde / noche', 'L', 'View'], ['Minimapa / ayuda', 'M / H', '—'],
    ['Reiniciar', 'R', '—'], ['Pausa', 'ESC o P', 'Start']];
  const w = 760, h = 92 + filas.length * 30, x = (W - w) / 2, y = (H - h) / 2;
  panel(x, y, w, h, 0.94);
  texto('CONTROLES', x + 24, y + 40, 22, CONFIG.COLOR_ACENTO, 'left', '800');
  texto('Teclado y ratón', x + 330, y + 70, 13, '#9FB3CC'); texto('Mando', x + 580, y + 70, 13, '#9FB3CC');
  filas.forEach((f, i) => { texto(f[0], x + 24, y + 98 + i * 30, 14.5); texto(f[1], x + 330, y + 98 + i * 30, 14.5, '#FFE7A8'); texto(f[2], x + 580, y + 98 + i * 30, 14.5, '#BFE0FF'); });
  texto('ESC o clic para cerrar', x + w - 24, y + 40, 13, '#9FB3CC', 'right');
}

function dibujarHUD(W, H) {
  const m = MISIONES[juego.indiceMision];
  if (camara.intro && camara.intro.activa) {                       // franjas de cine durante la toma
    const k = min(1, camara.intro.t * 3) * min(1, (camara.intro.duracion() - camara.intro.t) * 3);
    g2.fillStyle = '#000'; g2.fillRect(0, 0, W, 70 * k); g2.fillRect(0, H - 70 * k, W, 70 * k);
    texto(m.nombre.toUpperCase(), W / 2, 44 * k, 26, CONFIG.COLOR_ACENTO, 'center', '800');
    texto('Enciende los motores (ESPACIO) o mueve el dron para saltar la toma', W / 2, H - 28 * k, 14, '#fff', 'center');
    return;
  }
  // panel superior
  panel(W / 2 - 250, 12, 500, 58);
  texto(m.nombre, W / 2 - 232, 36, 15, CONFIG.COLOR_ACENTO, 'left', '700');
  if (m.anillos) texto(`Anillos ${anillos.filter(a => a.tomado).length} / ${anillos.length}`, W / 2 - 232, 58, 14, '#fff');
  else texto('Vuelo libre · L cambia el ambiente', W / 2 - 232, 58, 13, '#CFE3FF');
  if (m.limite) {
    const resta = m.limite - juego.tiempo;
    texto(mmss(max(0, resta)), W / 2 + 232, 44, 26, resta < 20 ? '#FF7B6B' : '#fff', 'right', '800');
    const md = medalla(m, juego.tiempo), col = { ORO: '#F5C542', PLATA: '#D9DEE5', BRONCE: '#D08A4E' }[md];
    texto('Medalla: ' + md, W / 2 + 232, 62, 11.5, col, 'right');
  }
  // vida, altura, velocidad, cámara
  panel(16, H - 98, 250, 82);
  texto('Vida', 30, H - 72, 13, '#9FB3CC');
  g2.fillStyle = '#2A3242'; g2.fillRect(76, H - 83, 170, 12);
  g2.fillStyle = dron.vida > 35 ? '#5BD17A' : '#FF6B5B'; g2.fillRect(76, H - 83, 170 * dron.vida / 100, 12);
  const alt = max(0, (pisoManzana(dron.pos[0], dron.pos[2]) - FOOT - dron.pos[1]) * 0.2);
  const vel = Math.hypot(dron.vel[0], dron.vel[2]) * 60 * 0.2 * 3.6;
  texto(`Altura ${alt.toFixed(1)} m   ·   ${vel.toFixed(0)} km/h`, 30, H - 48, 13.5);
  texto(`Cámara: ${NOMBRE_CAMARA[camara.modo]}  (C)`, 30, H - 27, 13.5, '#CFE3FF');
  if (!dron.motores) texto('Motores apagados — ESPACIO para encender', W / 2, H - 40, 16, '#FFE7A8', 'center', '700');
  // marcador del siguiente anillo (proyección 3D → 2D)
  const sig = siguienteAnillo();
  if (sig) {
    const s = pantalla([sig.x, sig.y, sig.z]), d = Math.hypot(sig.x - dron.pos[0], sig.y - dron.pos[1], sig.z - dron.pos[2]) * 0.2;
    if (s && s[0] > 0 && s[0] < W && s[1] > 0 && s[1] < H) {
      g2.strokeStyle = '#FFD24F'; g2.lineWidth = 2; g2.beginPath(); g2.arc(s[0], s[1], 10, 0, TWO_PI); g2.stroke();
      texto(`${d.toFixed(0)} m`, s[0], s[1] - 16, 13, '#FFD24F', 'center', '700');
    } else {
      const ang = Math.atan2((sig.x - dron.pos[0]) * -cos(dron.yaw) + (sig.z - dron.pos[2]) * sin(dron.yaw), (sig.x - dron.pos[0]) * sin(dron.yaw) + (sig.z - dron.pos[2]) * cos(dron.yaw));
      g2.save(); g2.translate(W / 2, H / 2); g2.rotate(ang); g2.fillStyle = '#FFD24F';
      g2.beginPath(); g2.moveTo(0, -150); g2.lineTo(-12, -128); g2.lineTo(12, -128); g2.closePath(); g2.fill(); g2.restore();
    }
  }
  if (juego.mapa) dibujarMinimapa(W - 196, H - 196, 180);
  if (juego.ayuda) {
    const l = ['ESPACIO motores', '↑ ↓ subir / bajar', 'W A S D moverse', '← → o Q E girar', 'SHIFT turbo', 'C cámara · L ambiente',
               'Clic der. + arrastrar: mirar', 'M mapa · R reiniciar · H ocultar', 'ESC pausa'];
    panel(16, 84, 230, 24 + l.length * 20, 0.6);
    l.forEach((s, i) => texto(s, 30, 106 + i * 20, 13, '#E5ECF5'));
  }
  juego.avisos = juego.avisos.filter(a => a.t > 0);
  juego.avisos.forEach((a, i) => texto(a.txt, W / 2, 120 + i * 30, 22, `rgba(255,231,168,${min(1, a.t)})`, 'center', '800'));
  if (entrada.mando) texto('🎮 Mando conectado', W - 16, 28, 12.5, '#9FE3B0', 'right');
}

function dibujarMinimapa(x, y, s) {
  const k = s / (2 * HALF + 200);
  panel(x - 6, y - 6, s + 12, s + 12, 0.7);
  g2.save(); g2.beginPath(); g2.rect(x, y, s, s); g2.clip();
  const X = v => x + s / 2 + v * k, Z = v => y + s / 2 + v * k;
  g2.fillStyle = '#3B4048'; g2.fillRect(X(-HALF), Z(-HALF), 2 * HALF * k, 2 * HALF * k);
  for (const b of ciudad.edificios) { g2.fillStyle = `rgb(${b.c[0] * 0.8 | 0},${b.c[1] * 0.8 | 0},${b.c[2] * 0.8 | 0})`; g2.fillRect(X(b.x0), Z(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k); }
  const sig = siguienteAnillo();
  if (sig) { g2.fillStyle = '#FFD24F'; g2.beginPath(); g2.arc(X(sig.x), Z(sig.z), 4, 0, TWO_PI); g2.fill(); }
  g2.save(); g2.translate(X(dron.pos[0]), Z(dron.pos[2])); g2.rotate(-dron.yaw + PI);
  g2.fillStyle = CONFIG.COLOR_ACENTO; g2.beginPath(); g2.moveTo(0, -7); g2.lineTo(5, 6); g2.lineTo(-5, 6); g2.closePath(); g2.fill(); g2.restore();
  g2.restore();
}

function dibujarResultado(W, H) {
  g2.fillStyle = 'rgba(5,8,16,0.55)'; g2.fillRect(0, 0, W, H);
  const r = juego.resultado, w = 460, h = 250, x = (W - w) / 2, y = (H - h) / 2;
  panel(x, y, w, h, 0.92);
  texto(r.ok ? '¡MISIÓN CUMPLIDA!' : 'MISIÓN FALLIDA', W / 2, y + 52, 28, r.ok ? '#9FE3B0' : '#FF8A7A', 'center', '800');
  if (r.ok) {
    const col = { ORO: '#F5C542', PLATA: '#D9DEE5', BRONCE: '#D08A4E' }[r.medalla];
    g2.fillStyle = col; g2.beginPath(); g2.arc(W / 2, y + 108, 26, 0, TWO_PI); g2.fill();
    texto(`Medalla de ${r.medalla.toLowerCase()} · tiempo ${mmss(r.tiempo)}`, W / 2, y + 162, 17, '#fff', 'center');
  } else texto(r.motivo, W / 2, y + 120, 17, '#fff', 'center');
  const ops = ['Reintentar', 'Menú principal']; botones = [];
  ops.forEach((o, i) => {
    const bx = x + 40 + i * 200, by = y + 190, s = juego.sel === i;
    panel(bx, by, 180, 40, s ? 0.95 : 0.6);
    if (s) { g2.strokeStyle = CONFIG.COLOR_ACENTO; g2.lineWidth = 2; redondo(bx, by, 180, 40, 12); g2.stroke(); }
    texto(o, bx + 90, by + 26, 16, s ? CONFIG.COLOR_ACENTO : '#fff', 'center', '700');
    botones.push({ x: bx, y: by, w: 180, h: 40, i });
  });
}

function dibujarPausa(W, H) {
  g2.fillStyle = 'rgba(5,8,16,0.55)'; g2.fillRect(0, 0, W, H);
  const ops = ['Continuar', 'Reiniciar', 'Controles', 'Menú principal'], w = 320, x = (W - w) / 2, y = H / 2 - 140;
  panel(x, y, w, 70 + ops.length * 50, 0.92);
  texto('PAUSA', W / 2, y + 44, 26, CONFIG.COLOR_ACENTO, 'center', '800');
  botones = [];
  ops.forEach((o, i) => {
    const by = y + 66 + i * 50, s = juego.sel === i;
    panel(x + 24, by, w - 48, 40, s ? 0.95 : 0.55);
    if (s) { g2.strokeStyle = CONFIG.COLOR_ACENTO; g2.lineWidth = 2; redondo(x + 24, by, w - 48, 40, 12); g2.stroke(); }
    texto(o, W / 2, by + 26, 16, s ? CONFIG.COLOR_ACENTO : '#fff', 'center', '700');
    botones.push({ x: x + 24, y: by, w: w - 48, h: 40, i });
  });
  if (juego.verControles) dibujarControles(W, H);
}

// Acciones de los menús (teclado, ratón y mando usan la misma función)
function accionMenu(i) {
  if (juego.estado === 'MENU') {
    if (i < MISIONES.length) iniciarMision(i);
    else if (i === MISIONES.length) juego.verControles = true;
    else location.href = '../index.html';
  } else if (juego.estado === 'RESULTADO') {
    if (i === 0) iniciarMision(juego.indiceMision); else irAlMenu();
  } else if (juego.pausa) {
    if (i === 0) juego.pausa = false;
    else if (i === 1) iniciarMision(juego.indiceMision);
    else if (i === 2) juego.verControles = true;
    else irAlMenu();
  }
}
function irAlMenu() {
  juego.estado = 'MENU'; juego.sel = 0; juego.pausa = false; juego.ambiente = 'dia';
  dron.reiniciar(); anillos = []; camara.intro = null;
}
function clicMenu(x, y) {
  if (juego.verControles) { juego.verControles = false; return; }
  if (juego.estado === 'JUEGO' && !juego.pausa) return;
  for (const b of botones) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { juego.sel = b.i; accionMenu(b.i); return; }
}
function navegarMenu(n) {
  if (juego.verControles) { if (pulsada('Escape') || pulsada('Enter')) juego.verControles = false; return; }
  if (pulsada('ArrowUp') || pulsada('ArrowLeft')) juego.sel = (juego.sel + n - 1) % n;
  if (pulsada('ArrowDown') || pulsada('ArrowRight')) juego.sel = (juego.sel + 1) % n;
  if (pulsada('Enter') || pulsada(' ')) accionMenu(juego.sel);
}

// Cámara del menú: órbita lenta alrededor del helipuerto
function camaraMenu(t) {
  camara.fov = CONFIG.FOV_CAMARA; camara.cerca = 2;
  camara.ojo = [sin(t * 0.13) * 1500, -600 + sin(t * 0.13) * 80, cos(t * 0.13) * 1500];
  camara.mira = [0, -60, 0];
}

// =====================================================================
// CICLO PRINCIPAL (equivale a draw())
// =====================================================================
let antes = performance.now();
function ajustarTamano() {
  const r = devicePixelRatio || 1, W = innerWidth, H = innerHeight;
  for (const c of [lienzo, capa]) { c.width = W * r; c.height = H * r; c.style.width = W + 'px'; c.style.height = H + 'px'; }
  g2.setTransform(r, 0, 0, r, 0, 0);
}
addEventListener('resize', ajustarTamano);

function cuadro(ahora) {
  const dt = min((ahora - antes) / 1000, 0.05);      // tiempo real del cuadro (máx. 0.05 s)
  antes = ahora;
  juego.t += dt;
  leerEntrada();
  const W = innerWidth, H = innerHeight;
  if (juego.estado === 'JUEGO') {
    if (pulsada('Escape') || pulsada('p')) {
      if (juego.verControles) juego.verControles = false; else { juego.pausa = !juego.pausa; juego.sel = 0; }
    }
    if (!juego.pausa) { actualizarJuego(dt); camara.actualizar(dt, entrada); actualizarAutos(dt * 60); }
    else navegarMenu(4);
  } else if (juego.estado === 'MENU') {
    camaraMenu(juego.t); actualizarAutos(dt * 60); navegarMenu(OPCIONES_MENU().length);
    if (pulsada('Escape')) juego.verControles = false;
  } else if (juego.estado === 'RESULTADO') {
    actualizarAutos(dt * 60); navegarMenu(2);
  }
  for (const a of juego.avisos) a.t -= dt;
  dibujarEscena(juego.t);
  g2.clearRect(0, 0, W, H);
  if (juego.estado === 'MENU') dibujarMenu(W, H);
  else { dibujarHUD(W, H); if (juego.estado === 'RESULTADO') dibujarResultado(W, H); else if (juego.pausa) dibujarPausa(W, H); }
  for (const k in recien) delete recien[k];
  requestAnimationFrame(cuadro);
}

// ---------- inicio (equivale a setup()) ----------
if (gl) {
  ajustarTamano();
  iniciarGL();
  construirCiudad();
  semilla = 99; crearAutos();
  crearModeloDron();
  camara.reiniciar();
  document.getElementById('cargando').style.display = 'none';
  requestAnimationFrame(cuadro);
}
