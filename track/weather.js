// The weather on a generated track, drawn (Phase 5 Step 4): rain falling round the camera (streaks, as
// many a second as the conditions say: data/tracks.json conditions.weather), and a wet road — darker, with a
// sheen. Visual only: the grip is the physics' (applied only when conditions.applyGrip says so, by the game:
// testtrack/test-scene.js).
//
//   const R = createRain(THREE, scene, { rate })   R.update(camera, dt)   R.dispose()   (R.setRate, R.setWind: the open world's)
//   const S = createSnow(THREE, scene)   (the open world's snow: play/weather.js)
//   wetRoad(material, wet)   the road's material darker and shinier (or as it was)

export function createRain(THREE, scene, { rate = 2400, box = 60, height = 30, speed = 22, max = null } = {}) {
  // (max: room for as many drops as that rate makes — the open world's rain, its strength changing: setRate)
  const count = r => Math.max(200, Math.min(12000, Math.round(r * height / speed)));
  const n = count(max ?? rate), pos = new Float32Array(n * 6), drift = new Float32Array(n);
  let seed = 12345, shown = count(rate);
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let k = 0; k < n; k++) { const x = (rnd() - 0.5) * box * 2, y = rnd() * height, z = (rnd() - 0.5) * box * 2; pos.set([x, y, z, x, y - 0.9, z], k * 6); drift[k] = 0.85 + rnd() * 0.3; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setDrawRange(0, shown * 2);
  const mat = new THREE.LineBasicMaterial({ color: 0xbfd3e6, transparent: true, opacity: 0.45, depthWrite: false });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false; lines.name = 'rain';
  scene.add(lines);
  const wind = [0, 0];
  return {
    object: lines,
    // (the open world's: how hard it's raining, drops a second near the camera — 0: none drawn; and the wind's slant, m/s)
    setRate(r) { shown = r > 0 ? Math.min(n, count(r)) : 0; geo.setDrawRange(0, shown * 2); lines.visible = shown > 0; },
    setWind(x, z) { wind[0] = x; wind[1] = z; },
    // the drops falling, the box of them kept round the camera (blown along by the wind, and slanting with it)
    update(camera, dt) {
      if (!shown) return;
      const c = camera.position, P = geo.attributes.position.array, sx = wind[0] / speed * 0.9, sz = wind[1] / speed * 0.9;
      for (let k = 0; k < shown; k++) {
        const o = k * 6;
        let y = P[o + 1] - speed * drift[k] * dt;
        let x = P[o] + wind[0] * dt, z = P[o + 2] + wind[1] * dt;
        if (y < c.y - height / 2) y += height;
        if (x - c.x > box) x -= 2 * box; else if (c.x - x > box) x += 2 * box;
        if (z - c.z > box) z -= 2 * box; else if (c.z - z > box) z += 2 * box;
        if (y > c.y + height / 2) y -= height;
        P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = x - sx; P[o + 4] = y - 0.9; P[o + 5] = z - sz;
      }
      geo.attributes.position.needsUpdate = true;
    },
    dispose() { lines.removeFromParent(); geo.dispose(); mat.dispose(); },
  };
}

// Snow falling round the camera (the open world's weather): soft flakes drifting down at about a metre a second,
// swaying, carried by the wind — as many as `rate` (0–1: none to a blizzard's)
//   const S = createSnow(THREE, scene)   S.setRate(0.6)   S.setWind(x, z)   S.update(camera, dt)   S.dispose()
export function createSnow(THREE, scene, { count = 9000, box = 45, height = 26 } = {}) {
  const pos = new Float32Array(count * 3), phase = new Float32Array(count), fall = new Float32Array(count);
  let seed = 777;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let k = 0; k < count; k++) { pos.set([(rnd() - 0.5) * box * 2, rnd() * height, (rnd() - 0.5) * box * 2], k * 3); phase[k] = rnd() * 6.28; fall[k] = 0.7 + rnd() * 0.8; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // (a round soft flake: a small canvas drawn once)
  const cv = globalThis.document?.createElement('canvas');
  let tex = null;
  if (cv) { cv.width = cv.height = 32; const g = cv.getContext('2d'), grad = g.createRadialGradient(16, 16, 0, 16, 16, 16); grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.5, 'rgba(255,255,255,0.7)'); grad.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = grad; g.fillRect(0, 0, 32, 32); tex = new THREE.CanvasTexture(cv); }
  const mat = new THREE.PointsMaterial({ color: 0xf4f7fb, size: 0.16, map: tex, transparent: true, opacity: 0.9, depthWrite: false, sizeAttenuation: true });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; points.name = 'snow';
  scene.add(points);
  let shown = 0, time = 0;
  const wind = [0, 0];
  geo.setDrawRange(0, 0); points.visible = false;
  return {
    object: points,
    setRate(r) { shown = Math.round(Math.max(0, Math.min(1, r)) * count); geo.setDrawRange(0, shown); points.visible = shown > 0; },
    setWind(x, z) { wind[0] = x; wind[1] = z; },
    update(camera, dt) {
      if (!shown) return;
      time += dt;
      const c = camera.position, P = geo.attributes.position.array;
      for (let k = 0; k < shown; k++) {
        const o = k * 3, sway = Math.sin(time * 1.3 + phase[k]) * 0.5;
        let x = P[o] + (wind[0] * 0.9 + sway) * dt, y = P[o + 1] - fall[k] * dt, z = P[o + 2] + (wind[1] * 0.9 + Math.cos(time * 1.1 + phase[k]) * 0.4) * dt;
        if (y < c.y - height / 2) y += height; else if (y > c.y + height / 2) y -= height;
        if (x - c.x > box) x -= 2 * box; else if (c.x - x > box) x += 2 * box;
        if (z - c.z > box) z -= 2 * box; else if (c.z - z > box) z += 2 * box;
        P[o] = x; P[o + 1] = y; P[o + 2] = z;
      }
      geo.attributes.position.needsUpdate = true;
    },
    dispose() { points.removeFromParent(); geo.dispose(); mat.dispose(); tex?.dispose(); },
  };
}

// a wet road: darker (the vertex colours scaled), its own sheen (an emissive cool tint) — or back
export function wetRoad(material, wet) {
  if (!material) return;
  material.userData.dry ??= { colour: material.color.getHex(), emissive: material.emissive?.getHex?.() ?? 0 };
  const D = material.userData.dry;
  if (wet) { material.color.setHex(D.colour).multiplyScalar(0.62); material.emissive?.setHex?.(0x0c1118); }
  else { material.color.setHex(D.colour); material.emissive?.setHex?.(D.emissive); }
  material.needsUpdate = true;
}
