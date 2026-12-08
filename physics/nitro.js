// Nitrous oxide (the nitro kits: data/parts/nitro): a bottle holding so many seconds of shot (spec.nitro.capacity, s)
// that adds spec.nitro.power (a share of the engine's torque: 0.4 = 40% more) while the nitro button's held — only
// with the throttle past half, in a forward gear, above NITRO.minRpm and not mid-shift, as a real kit's switches allow —
// and not while traction control is cutting the power (the driven wheels already spinning: a progressive controller
// holds it back rather than burn it on wheelspin; with traction control off, it spins them). Wheelspin cuts the boost at
// once, and it waits NITRO.slipHold s of grip before firing again: eased off and straight back on, it pulsed the rear
// tyres loose at speed and spun the car (the Kaze GT on the twin kit at 100 km/h in third, 2026-12-08). And it's
// progressive, as a real kit's controller is: only as much of the shot as the driven tyres have grip to spare for
// (their grip in use kept near NITRO.gripAim), up to the kit's whole power — so a bigger kit is never worse off.
// Let go, it fills again by itself: from empty to full in spec.nitro.refill s, starting NITRO.refillDelay s after the
// last use. A car without a kit (capacity 0) never boosts. Pure arithmetic on the step: deterministic.
//
//   const n = new Nitro(spec.nitro)    n.step(dt, { want, throttle, gear, rpm, shifting, slipping, grip }) → the torque factor (1: none)
//     (grip: the driven tyres' share of their grip in use, 0-1; slipping: spinning or sliding — off at once)
//   n.snapshot() → { fitted, level (0-1), active, ready (enough for a burst) }

export const NITRO = { minThrottle: 0.5, minRpm: 1500, refillDelay: 1.5, ready: 0.15, spool: 0.12, slipHold: 0.6, gripAim: 0.85 };

export class Nitro {
  constructor(spec = {}) {
    this.retune(spec);
    this.left = this.capacity;
    this.idle = NITRO.refillDelay;
    this.active = false;
    this.factor = 1;
    this.held = 0;          // (s still to wait, after wheelspin, before it fires again)
  }
  // a different kit fitted (the garage): the same share of a full bottle as before, at the new size
  retune(spec = {}) {
    const share = this.capacity > 0 ? this.left / this.capacity : 1;
    this.capacity = Math.max(0, spec.capacity ?? 0);
    this.power = Math.max(0, spec.power ?? 0);
    this.refill = Math.max(1, spec.refill ?? 60);
    this.left = this.capacity * share;
  }
  refillNow() { this.left = this.capacity; this.idle = NITRO.refillDelay; }

  step(dt, { want = false, throttle = 0, gear = 0, rpm = 0, shifting = false, slipping = false, grip = 0 } = {}) {
    // (run dry with the button still held: nothing more until it's let go or the bottle has enough for a burst — no
    // sputtering on what trickles back in)
    if (this.capacity > 0 && this.left <= 0) this.dry = true;
    if (!want || this.left >= this.capacity * NITRO.ready) this.dry = false;
    if (slipping) this.held = NITRO.slipHold; else this.held = Math.max(0, this.held - dt);
    const can = this.capacity > 0 && this.left > 0 && !this.dry && want && throttle >= NITRO.minThrottle && gear > 0 && rpm >= NITRO.minRpm && !shifting && !this.held;
    this.active = can;
    if (can) {
      this.left = Math.max(0, this.left - dt);
      this.idle = 0;
    } else {
      this.idle += dt;
      if (this.idle >= NITRO.refillDelay && this.left < this.capacity) this.left = Math.min(this.capacity, this.left + dt * this.capacity / this.refill);
    }
    // (it comes in and goes out over a moment, not as a step: the solenoid and the mixture)
    // (wheelspin: off at once)
    // (progressive: as much as keeps the tyres' grip in use near gripAim — what the shot now adds, scaled to the room left)
    const room = grip > 0.01 ? this.factor * NITRO.gripAim / grip : 1 + this.power;
    const target = can ? Math.min(1 + this.power, Math.max(1, room)) : 1, k = slipping ? 1 : Math.min(1, dt / NITRO.spool);
    this.factor += (target - this.factor) * k;
    if (Math.abs(this.factor - target) < 1e-4) this.factor = target;
    return this.factor;
  }

  snapshot() {
    const level = this.capacity > 0 ? this.left / this.capacity : 0;
    return { fitted: this.capacity > 0, level, active: this.active, ready: level >= NITRO.ready, boost: this.factor - 1 };
  }
}
