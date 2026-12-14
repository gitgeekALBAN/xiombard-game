import * as THREE from 'three';
import { MORGUE } from '../shared/layout.js';

// Rain: a few thousand thin streaks in a box that travels with the camera, falling and slanting a little in the wind,
// all moved by the vertex shader (one draw call, nothing on the CPU). A streak inside the morgue (under its roof) or
// under the ground is folded away, so it never rains indoors. uAmt fades the whole shower in and out.
const N = 5000, BOX = [24, 12, 24], FALL = 13, WIND = [1.6, 0.7];

export function createRain(scene) {
  const pos = new Float32Array(N * 4 * 3), seed = new Float32Array(N * 4 * 3), idx = new Uint32Array(N * 6);
  for (let i = 0; i < N; i++) {
    const s = [Math.random(), Math.random(), Math.random()];
    [[-1, 0], [1, 0], [1, 1], [-1, 1]].forEach(([x, y], k) => {
      pos.set([x, y, 0], (i * 4 + k) * 3);
      seed.set(s, (i * 4 + k) * 3);
    });
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const M = MORGUE;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uT: { value: 0 }, uAmt: { value: 0 }, uPx: { value: 0.0015 }, uCam: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color('#b9c4dc') },
      uHall: { value: new THREE.Vector4(M.x0 - 0.3, M.x1 + 0.3, M.z0 - 0.3, M.z1 + 0.3) },
      ...THREE.UniformsLib.fog,
    },
    vertexShader: /* glsl */ `
      uniform float uT, uAmt, uPx; uniform vec3 uCam; uniform vec4 uHall;
      attribute vec3 aSeed;
      varying float vA, vY, vF;
      #include <fog_pars_vertex>
      void main() {
        vec3 box = vec3(${BOX.map((v) => v.toFixed(1)).join(', ')});
        float speed = ${FALL.toFixed(1)} * (0.85 + 0.3 * aSeed.z);
        vec3 vel = vec3(${WIND[0].toFixed(2)}, -speed, ${WIND[1].toFixed(2)});
        vec3 drift = vel * uT;
        vec3 p = uCam + (fract(aSeed + (drift - uCam) / box + 0.5) - 0.5) * box;
        vec3 dir = normalize(vel);
        vec3 side = normalize(cross(dir, normalize(p - cameraPosition)));
        float len = 0.45 + 0.35 * aSeed.x, dist = distance(p, cameraPosition);
        // a hairline: about one and a half pixels wide at any distance (uPx: the size of a pixel one meter away)
        vec3 w = p + dir * len * position.y + side * 0.75 * uPx * dist * position.x;
        // fade out right at the eye (no slabs across the screen) and toward the box's edges (no drops popping in)
        vec3 q = abs(p - uCam) / (box * 0.5);
        vF = smoothstep(0.6, 2.0, dist) * (1.0 - smoothstep(0.7, 1.0, max(q.x, max(q.y, q.z))));
        bool hidden = w.y < 0.0 || (w.x > uHall.x && w.x < uHall.y && w.z > uHall.z && w.z < uHall.w && w.y < ${(M.h + 1.4).toFixed(1)});
        hidden = hidden || fract(aSeed.x * 7.31 + aSeed.z * 3.17) > uAmt; // a light shower shows only part of the drops
        vA = hidden ? 0.0 : 1.0; vY = position.y;
        vec4 mvPosition = viewMatrix * vec4(w, 1.0);
        gl_Position = hidden ? vec4(0.0, 0.0, -2.0, 1.0) : projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol;
      varying float vA, vY, vF;
      #include <fog_pars_fragment>
      void main() {
        if (vA < 0.5) discard;
        gl_FragColor = vec4(uCol, 0.42 * vF * sin(3.14159 * clamp(vY, 0.0, 1.0))); // thin at both ends
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.name = 'rain';
  mesh.visible = false;
  scene.add(mesh);
  let amt = 0;
  return {
    mesh,
    // on: it rains; dark: 0 night .. 1 day (the streaks catch less light at night)
    update(dt, time, camPos, on, dayK = 1, camera = null) {
      amt += ((on ? 1 : 0) - amt) * Math.min(1, dt * 0.5);
      mesh.visible = amt > 0.01;
      if (!mesh.visible) return;
      mat.uniforms.uAmt.value = amt;
      mat.uniforms.uT.value = time % 1000;
      mat.uniforms.uCam.value.copy(camPos);
      if (camera) mat.uniforms.uPx.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(200, innerHeight * Math.min(devicePixelRatio || 1, 2)) * 1.6;
      mat.uniforms.uCol.value.setRGB(0.32 + 0.4 * dayK, 0.36 + 0.42 * dayK, 0.48 + 0.4 * dayK);
    },
    get amount() { return amt; },
    set amount(v) { amt = v; }, // tests: start the shower at full strength
  };
}
