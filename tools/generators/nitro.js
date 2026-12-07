// Nitro kits (physics/nitro.js): nitrous bottles lying across the car on the floor just behind the front seats
// (socket_nitro), strapped to a base plate — a bottle with a domed end and a neck, its valve and a feed line, two steel
// straps round it. One bottle, or two side by side for the twin kit. The same on every car (the socket's where the
// car's own floor is). A boost on a button: what the bottle holds, how much it adds and how quickly it fills again
// are its effects.

import { bevelBox, cylinder, lathe, moved, torus } from './lib/geometry.js';
import { PartModel } from './lib/part.js';

// one bottle along x, its middle at [0, y, z]: r its radius, L its length end to end (the valve beyond)
function bottle(m, { r, L, colour }, z) {
  const half = L / 2, y = r + 0.012, n = 4, prof = [[0, -half]];
  // (the base: a shallow dome; the body; the shoulder rounding into the neck at the +x end)
  for (let i = 1; i <= n; i++) { const a = (i / n) * Math.PI / 2; prof.push([Math.sin(a) * r, -half + (1 - Math.cos(a)) * r * 0.35]); }
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; prof.push([Math.max(r * 0.22, Math.cos(a) * r), half - r * 0.9 + Math.sin(a) * r * 0.9]); }
  prof.push([0, half]);
  m.add(moved(lathe(prof, 14, 'x'), [0, y, z]), colour);
  // (the valve on the neck, its handwheel, and the feed line away towards the front)
  m.add(cylinder('x', r * 0.2, half - 0.005, half + 0.05, 8, { at: [0, y, z] }), 'silver');
  m.add(torus('x', r * 0.26, 0.007, 10, 4, [half + 0.055, y, z]), 'black');
  m.add(cylinder('z', 0.008, z, z + r + 0.08, 6, { at: [half + 0.03, y, 0] }), 'black');
  // (two steel straps round it, at a quarter in from each end)
  for (const x of [-half * 0.5, half * 0.35]) m.add(cylinder('x', r * 1.04, x - 0.018, x + 0.018, 14, { at: [0, y, z] }), 'dark');
  // (a white band with its label)
  m.add(cylinder('x', r * 1.01, -half * 0.12, half * 0.08, 14, { at: [0, y, z] }), 'white');
}

// settings: { r (a bottle's radius), L (its length), bottles (1 or 2), colour }
export function kit(id, s) {
  const m = new PartModel(id), gap = s.r * 2 + 0.04, zs = s.bottles === 2 ? [gap / 2, -gap / 2] : [0];
  for (const z of zs) bottle(m, s, z);
  // (the base plate the straps are bolted to, flat on the floor)
  const w = s.L / 2 + 0.03, d = zs.length * gap / 2 + 0.02;
  m.add(bevelBox([-w, 0, -d], [w, 0.012, d], 0.004), 'dark');
  return m;
}

const KITS = {
  nitro_5lb: { r: 0.056, L: 0.42, bottles: 1, colour: 'blue', design: 'a 5 lb blue nitrous bottle' },
  nitro_10lb: { r: 0.085, L: 0.5, bottles: 1, colour: 'blue', design: 'a 10 lb blue nitrous bottle' },
  nitro_twin_15lb: { r: 0.085, L: 0.62, bottles: 2, colour: 'purple', design: 'two 15 lb purple nitrous bottles side by side' },
};

export async function parts() {
  return Object.entries(KITS).map(([id, s]) => ({ id, type: 'nitro', design: s.design, settings: { r: s.r, L: s.L, bottles: s.bottles, colour: s.colour }, build: () => kit(id, s) }));
}
