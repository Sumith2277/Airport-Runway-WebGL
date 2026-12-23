"use strict";
const $ = id => document.getElementById(id);
const canvas = $("c");
const gl = canvas.getContext("webgl", { antialias: true });

// ---------- Shaders ----------
const VS = `
attribute vec3 aPos, aNor;
uniform mat4 uVP, uM;
uniform vec3 uS;
varying vec3 vN;
void main() {
  vN = mat3(uM) * (aNor / (uS * uS));   // corrects non-uniform scale
  gl_Position = uVP * uM * vec4(aPos, 1.0);
}`;
const FS = `
precision mediump float;
uniform vec3 uColor;
uniform float uDay, uGlow;
varying vec3 vN;
void main() {
  float d = max(dot(normalize(vN), normalize(vec3(0.4, 0.8, 0.5))), 0.0);
  float light = mix(0.16 + 0.18 * d, 0.45 + 0.6 * d, uDay);
  gl_FragColor = vec4(uColor * mix(light, 1.0, uGlow), 1.0);
}`;
function shader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(s);
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(prog);
gl.useProgram(prog);
const U = {};
for (const n of ["uVP", "uM", "uS", "uColor", "uDay", "uGlow"])
  U[n] = gl.getUniformLocation(prog, n);
const aPos = gl.getAttribLocation(prog, "aPos");
const aNor = gl.getAttribLocation(prog, "aNor");
gl.enableVertexAttribArray(aPos);
gl.enableVertexAttribArray(aNor);

// ---------- Custom meshes ----------
function mesh(data) {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  return { buf, count: data.length / 6 };
}
// Extrude a polygon in the XZ plane to unit height (boxes and wings)
function prism(pts) {
  const d = [], n = pts.length;
  const put = (p, y, nr) => d.push(p[0], y, p[1], ...nr);
  for (let i = 1; i < n - 1; i++)
    for (const [y, ny] of [[0.5, 1], [-0.5, -1]])
      for (const p of [pts[0], pts[i], pts[i + 1]]) put(p, y, [0, ny, 0]);
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % n];
    let nr = [b[1] - a[1], 0, a[0] - b[0]];
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (nr[0] * mx + nr[2] * mz < 0) nr = nr.map(v => -v);
    for (const [p, y] of [[a, -.5], [b, -.5], [b, .5], [a, -.5], [b, .5], [a, .5]])
      put(p, y, nr);
  });
  return mesh(d);
}
// Surface of revolution along X: cylinder (r1 = r0) or cone (r1 = 0)
function frustum(r0, r1, seg = 20) {
  const d = [];
  for (let i = 0; i < seg; i++) {
    const a = i / seg * 2 * Math.PI, b = (i + 1) / seg * 2 * Math.PI;
    const v = (x, r, t) => d.push(x, r * Math.cos(t), r * Math.sin(t),
      r0 - r1, Math.cos(t), Math.sin(t));
    v(-.5, r0, a); v(.5, r1, a); v(.5, r1, b);
    v(-.5, r0, a); v(.5, r1, b); v(-.5, r0, b);
    for (const [x, r, nx] of [[-.5, r0, -1], [.5, r1, 1]])
      for (const [rr, t] of [[0, a], [r, a], [r, b]])
        d.push(x, rr * Math.cos(t), rr * Math.sin(t), nx, 0, 0);
  }
  return mesh(d);
}
const CUBE = prism([[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]);
const CYL = frustum(.5, .5), CONE = frustum(.5, .05);
const WING = prism([[1, 0], [-.6, 1], [-1.1, 1], [-.8, 0]]);
const TAILWING = prism([[.6, 0], [-.6, 1], [-1, 1], [-.8, 0]]);

// ---------- Matrices (column-major) ----------
function mul(a, b) {
  const r = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let w = 0; w < 4; w++)
      for (let k = 0; k < 4; k++) r[c * 4 + w] += a[k * 4 + w] * b[c * 4 + k];
  return r;
}
const translate = (x, y, z) => [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1];
const scale = (x, y, z) => [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1];
const rotX = a => [1,0,0,0, 0,Math.cos(a),Math.sin(a),0, 0,-Math.sin(a),Math.cos(a),0, 0,0,0,1];
const rotY = a => [Math.cos(a),0,-Math.sin(a),0, 0,1,0,0, Math.sin(a),0,Math.cos(a),0, 0,0,0,1];
const rotZ = a => [Math.cos(a),Math.sin(a),0,0, -Math.sin(a),Math.cos(a),0,0, 0,0,1,0, 0,0,0,1];
function perspective(fov, asp, near, far) {
  const f = 1 / Math.tan(fov / 2);
  return [f / asp,0,0,0, 0,f,0,0, 0,0,(far + near) / (near - far),-1,
          0,0,2 * far * near / (near - far),0];
}
const I = translate(0, 0, 0);
function draw(m, pos, size, color, glow = 0, parent = I, rot = I) {
  const model = mul(parent, mul(translate(...pos), mul(rot, scale(...size))));
  gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
  gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 24, 12);
  gl.uniformMatrix4fv(U.uM, false, model);
  gl.uniform3fv(U.uS, size);
  gl.uniform3fv(U.uColor, color);
  gl.uniform1f(U.uGlow, glow);
  gl.drawArrays(gl.TRIANGLES, 0, m.count);
}
const box = (p, s, c, glow, par, rot) => draw(CUBE, p, s, c, glow, par, rot);

// ---------- Flight paths: [time, x, y, z] ----------
const CYCLE = 70;
const PATHS = [
  [[0,-12,0,26],[4,-12,0,26],[7,-12,0,14],[17,-50,0,14],[19,-50,0,8],[22,-50,0,8],
   [24,-50,0,0],[26,-46,0,0],[28,-40,0,0],[30,-25,0,0],[32,-3,0,0],[34,25,3,0],
   [38,80,17,0],[46,200,50,0],[70,200,50,0]],
  [[0,-220,45,0],[34,-170,32,0],[44,-36,0,0],[47,-6,0,0],[50,20,0,0],[53,38,0,0],
   [54,40,0,2],[56,40,0,14],[62,12,0,14],[66,12,0,26],[70,12,0,26]]
];
function position(path, t) {
  t = Math.max(0, Math.min(t, CYCLE));
  let i = 1;
  while (i < path.length - 1 && path[i][0] < t) i++;
  const a = path[i - 1], b = path[i], u = (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map(k => a[k] + (b[k] - a[k]) * u);
}
function heading(path, t) {
  for (let s = 0; s < 40; s += .5)
    for (const c of [t + s, t - s]) {
      const a = position(path, c - .6), b = position(path, c + .6);
      const dx = b[0] - a[0], dz = b[2] - a[2], h = Math.hypot(dx, dz);
      if (h > .1) return { yaw: Math.atan2(-dz, dx), pitch: Math.atan2(b[1] - a[1], h) };
    }
  return { yaw: 0, pitch: 0 };
}

// ---------- Scene objects ----------
function aircraft(p, yaw, pitch, color) {
  const M = mul(translate(...p), mul(rotY(yaw), rotZ(pitch)));
  const white = [.92, .93, .95], dark = [.12, .13, .15];
  draw(CYL, [0, 1.6, 0], [6, 1.2, 1.2], white, 0, M);
  draw(CONE, [3.8, 1.6, 0], [1.6, 1.2, 1.2], color, 0, M);
  draw(CONE, [-4, 1.75, 0], [2, 1.2, 1.2], white, 0, M, rotY(Math.PI));
  box([2.7, 2.05, 0], [.5, .35, 1], dark, 0, M);              // cockpit
  box([0, 1.75, 0], [4.4, .12, 1.22], color, 0, M);           // stripe
  for (const s of [-1, 1]) {
    draw(WING, [.3, 1.4, s * .4], [1.2, .14, s * 4.2], white, 0, M);
    draw(TAILWING, [-3.5, 1.8, s * .2], [1, .1, s * 1.8], color, 0, M);
    draw(CYL, [.5, .9, s * 1.9], [1.5, .65, .65], color, 0, M);  // engine
    draw(CYL, [1.27, .9, s * 1.9], [.08, .5, .5], dark, 0, M);   // intake
    box([-.2, 1.4, s * 4.55], [.25, .18, .18], s < 0 ? [1,0,0] : [0,1,0], 1, M);
  }
  box([-3.7, 3, 0], [1.1, 2, .14], color, 0, M, rotZ(.45));    // fin
  if (p[1] < 6)                                               // landing gear
    for (const [x, z] of [[2.4, 0], [-.4, -.8], [-.4, .8]]) {
      box([x, .7, z], [.14, .9, .14], dark, 0, M);
      box([x, .25, z], [.5, .5, .25], dark, 0, M);
    }
}
function airport(t, day) {
  const grey = [.2, .21, .23], white = [.95, .95, .95], yellow = [1, .8, .1];
  const flat = (x, z, w, d, c, y = -.05) => box([x, y, z], [w, .1, d], c);
  flat(0, 0, 900, 500, [.25, .45, .22], -.2);                 // grass
  flat(0, 0, 130, 11, grey);                                  // runway
  flat(-5, 14, 100, 4, [.3, .3, .32]);                        // taxiway
  for (const x of [-50, 40]) flat(x, 7, 4, 14, [.3, .3, .32]);
  flat(0, 25, 46, 18, [.45, .45, .47], -.06);                 // apron
  for (let x = -48; x <= 48; x += 8) flat(x, 0, 4, .3, white, -.02);
  for (let z = -4; z <= 4; z += 1.3)
    for (const x of [-59, 59]) flat(x, z, 6, .6, white, -.02);
  for (const x of [-38, 38])
    for (const z of [-2.2, 2.2]) flat(x, z, 6, 1, white, -.02);
  for (let x = -52; x <= 42; x += 3) flat(x, 14, 1.6, .15, yellow, .01);
  for (let x = -64; x <= 64; x += 4)                          // edge lights
    for (const z of [-5.8, 5.8]) box([x, .2, z], [.3, .4, .3], [1, .95, .6], 1);
  for (let z = -4; z <= 4; z += 2) {                          // threshold lights
    box([-65.5, .2, z], [.3, .4, .3], [0, 1, .3], 1);
    box([65.5, .2, z], [.3, .4, .3], [1, .1, .1], 1);
  }
  for (let i = 0; i < 8; i++) {                               // approach flashers
    const on = Math.floor(t * 10) % 8 === i;
    box([-96 + i * 4, .4, 0], [.5, .5, 2], on ? [1,1,1] : [.5,.4,.2], 1);
  }
  const busy = runwayStatus(t) !== "CLEAR";                   // hold-short signals
  for (const x of [-46.8, 43.2]) {
    box([x, .9, 8], [.2, 1.8, .2], grey);
    box([x, 2, 8], [.7, .7, .7], busy ? [1,.05,.05] : [.1,1,.2], 1);
  }
  // Terminal building, windows and boarding gates
  box([0, 3, 38], [36, 6, 7], [.75, .77, .8]);
  box([0, 6.3, 38], [38, .6, 8], [.2, .35, .55]);
  for (let x = -16; x <= 16; x += 3.2)
    box([x, 3.2, 34.45], [2, 2.4, .1], day ? [.25,.45,.65] : [1,.85,.45], day ? 0 : 1);
  for (const x of [-12, 12]) box([x, 2, 32.5], [1.6, 1.4, 4], [.55, .57, .6]);
  // Control tower with rotating beacon
  box([28, 7, 30], [3, 14, 3], [.8, .8, .82]);
  box([28, 15.2, 30], [6, 2.6, 6], [.3, .75, .9], day ? 0 : .7);
  box([28, 16.8, 30], [7, .6, 7], [.75, .2, .15]);
  box([28, 17.6, 30], [2.4, .4, .4], Math.sin(t * 5) > 0 ? [0,1,.3] : [1,1,1],
      1, I, rotY(t * 3));
  for (const x of [-30, -42]) {                               // hangars
    box([x, 2.5, 33], [9, 5, 9], [.55, .6, .65]);
    box([x, 1.8, 28.45], [6, 3.6, .1], [.2, .22, .26]);
  }
}

// ---------- Air traffic status ----------
function phase(t, table) {
  return table.find(row => t < row[0])[1];
}
const departure = t => phase(t, [[4,"Parked at gate"],[19,"Taxiing to runway"],
  [22,"Holding short"],[26,"Lining up"],[33,"Takeoff roll"],[46,"Climbing"],[99,"Departed"]]);
const arrival = t => phase(t, [[34,"Inbound"],[44,"On final approach"],
  [53,"Landing roll"],[56,"Vacating runway"],[66,"Taxiing to gate"],[99,"Parked at gate"]]);
const runwayStatus = t => phase(t, [[22,"CLEAR"],[34,"OCCUPIED (departure)"],
  [38,"CLEAR"],[44,"RESERVED (landing)"],[55,"OCCUPIED (arrival)"],[99,"CLEAR"]]);

// ---------- Camera, controls and main loop ----------
const sim = { t: 0, clock: 0, running: false, day: 1,
              yaw: .5, pitch: .55, dist: 95 };
$("start").onclick = () => sim.running = true;
$("pause").onclick = () => sim.running = false;
$("reset").onclick = () => Object.assign(sim, { t: 0, clock: 0, running: false,
  yaw: .5, pitch: .55, dist: 95 });
$("mode").onclick = () => {
  sim.day = 1 - sim.day;
  $("mode").textContent = sim.day ? "Night" : "Day";
};
let drag = false;
canvas.onmousedown = () => drag = true;
window.onmouseup = () => drag = false;
window.onmousemove = e => {
  if (!drag) return;
  sim.yaw += e.movementX * .006;
  sim.pitch = Math.max(.08, Math.min(1.45, sim.pitch + e.movementY * .006));
};
canvas.addEventListener("wheel", e => {
  e.preventDefault();
  sim.dist = Math.max(15, Math.min(180, sim.dist + e.deltaY * .06));
}, { passive: false });

function render() {
  if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
  }
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(...(sim.day ? [.55, .76, .95, 1] : [.02, .03, .09, 1]));
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const t = sim.t, view = $("view").value;
  const target = view === "free" ? [0, 0, 10] : position(PATHS[view], t);
  const V = mul(translate(0, 0, -sim.dist), mul(rotX(sim.pitch),
    mul(rotY(sim.yaw), translate(...target.map(v => -v)))));
  const P = perspective(Math.PI / 4, canvas.width / canvas.height, 1, 900);
  gl.uniformMatrix4fv(U.uVP, false, mul(P, V));
  gl.uniform1f(U.uDay, sim.day);
  airport(sim.clock, sim.day);
  [[.1, .3, .75], [.8, .15, .12]].forEach((color, i) => {
    const h = heading(PATHS[i], t);
    aircraft(position(PATHS[i], t), h.yaw, h.pitch, color);
  });
  const a = sim.clock * .15;                     // third aircraft: holding pattern
  aircraft([70 * Math.cos(a), 32, -35 - 25 * Math.sin(a)],
    Math.atan2(25 * Math.cos(a), -70 * Math.sin(a)), 0, [.1, .6, .35]);
  $("info").innerHTML = `Mission time: ${t.toFixed(1)} s (${sim.running ? "running" : "paused"})<br>
    AI-101 (blue): ${departure(t)}<br>AI-202 (red): ${arrival(t)}<br>
    AI-303 (green): Holding pattern<br>Runway: <b>${runwayStatus(t)}</b>`;
}
let last = 0;
function loop(now) {
  const dt = Math.min((now - last) / 1000, .05);
  last = now;
  if (sim.running) {
    sim.t = (sim.t + dt) % CYCLE;
    sim.clock += dt;
  }
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
