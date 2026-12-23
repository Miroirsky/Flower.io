import { clamp } from '../utils/math';

const MAX_TIMELINE_SAMPLES = 6;
const MAX_EXTRAPOLATE_SEC = 0.11;

function normalizeAngleDelta(delta: number): number {
  let d = (delta + Math.PI) % (Math.PI * 2);
  if (d < 0) {
    d += Math.PI * 2;
  }
  return d - Math.PI;
}

/**
 * Adaptive network clock synchronizer & RFC 3550 jitter estimator.
 * Converts incoming Host timestamps into a smooth monotonic local render timeline
 * with minimal interpolation delay tuned automatically to live network jitter.
 */
export class NetworkClockSync {
  private initialized = false;
  private offsetMs = 0;
  private rttMs: number | null = null;
  private jitterMs = 8;
  private avgIntervalMs = 34;
  private lastArrivalLocalMs = 0;
  private lastServerTimeMs = 0;

  public reset(): void {
    this.initialized = false;
    this.offsetMs = 0;
    this.rttMs = null;
    this.jitterMs = 8;
    this.avgIntervalMs = 34;
    this.lastArrivalLocalMs = 0;
    this.lastServerTimeMs = 0;
  }

  public getRttMs(): number | null {
    return this.rttMs;
  }

  public getJitterMs(): number | null {
    return this.initialized ? Math.round(this.jitterMs) : null;
  }

  public getInterpDelayMs(): number {
    // Minimal adaptive buffer: just above 1 snapshot interval + 2.1x jitter
    return clamp(this.avgIntervalMs * 1.12 + this.jitterMs * 2.1, 26, 155);
  }

  /**
   * Unwraps a 32-bit server millisecond timestamp into continuous monotonic ms
   * and updates the smoothed clock offset + arrival jitter estimate.
   */
  public recordSnapshotArrival(
    rawServerTimeMs: number,
    localNowMs: number,
  ): number {
    const serverMs = this.unwrapServerTime(rawServerTimeMs);
    const sampleOffset = serverMs - localNowMs;

    if (!this.initialized) {
      this.initialized = true;
      this.offsetMs = sampleOffset;
      this.lastArrivalLocalMs = localNowMs;
      this.lastServerTimeMs = serverMs;
      return serverMs;
    }

    const arrivalDelta = localNowMs - this.lastArrivalLocalMs;
    const serverDelta = serverMs - this.lastServerTimeMs;

    if (serverDelta > 2 && serverDelta < 500 && arrivalDelta > 0 && arrivalDelta < 1000) {
      this.avgIntervalMs = this.avgIntervalMs * 0.85 + serverDelta * 0.15;
      const transitDiff = Math.abs(arrivalDelta - serverDelta);
      // RFC 3550 smoothed jitter estimator
      this.jitterMs += (transitDiff - this.jitterMs) * 0.125;
    }

    // Gentle PLL offset correction (snaps only on huge >400ms clock jumps)
    const offsetErr = sampleOffset - this.offsetMs;
    if (Math.abs(offsetErr) > 400) {
      this.offsetMs = sampleOffset;
    } else {
      this.offsetMs += offsetErr * 0.06;
    }

    this.lastArrivalLocalMs = localNowMs;
    this.lastServerTimeMs = serverMs;
    return serverMs;
  }

  /** Updates RTT and sharpens clock offset from a binary PING/PONG round-trip. */
  public recordPong(
    clientSentMs: number,
    rawServerTimeMs: number,
    localNowMs: number,
  ): number {
    const now32 = Math.round(localNowMs) >>> 0;
    const rtt = Math.max(0, Math.min(2000, (now32 - (clientSentMs >>> 0)) >>> 0));
    this.rttMs =
      this.rttMs === null ? rtt : Math.round(this.rttMs * 0.65 + rtt * 0.35);

    if (this.initialized) {
      const serverMs = this.unwrapServerTime(rawServerTimeMs);
      const estimatedServerNow = serverMs + rtt * 0.5;
      const targetOffset = estimatedServerNow - localNowMs;
      const err = targetOffset - this.offsetMs;
      if (Math.abs(err) < 400) {
        this.offsetMs += err * 0.15;
      }
    }
    return this.rttMs;
  }

  /** Returns the current Host-space render timestamp for entity interpolation. */
  public getRenderTimeMs(localNowMs: number): number {
    if (!this.initialized) {
      return localNowMs;
    }
    return localNowMs + this.offsetMs - this.getInterpDelayMs();
  }

  private unwrapServerTime(raw32: number): number {
    const u32 = raw32 >>> 0;
    if (!this.initialized) {
      return u32;
    }
    // Handle uint32 wrap-around (~49.7 days) cleanly
    const prevLow = this.lastServerTimeMs >>> 0;
    const signedDiff = (u32 - prevLow) | 0;
    return this.lastServerTimeMs + signedDiff;
  }
}

interface TimelineSample {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
}

export interface SampledPose {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

/**
 * Zero-GC Hermite/linear snapshot interpolation timeline with bounded velocity dead-reckoning.
 * Produces silky 60-144 FPS motion from 16-30 Hz network snapshots even under packet jitter.
 */
export class TimedEntityInterpolator {
  private readonly samples: TimelineSample[] = [];
  private readonly out: { x: number; y: number; angle: number } = {
    x: 0,
    y: 0,
    angle: 0,
  };

  public reset(
    t: number,
    x: number,
    y: number,
    vx = 0,
    vy = 0,
    angle = 0,
  ): void {
    this.samples.length = 0;
    this.samples.push({ t, x, y, vx, vy, angle });
    this.out.x = x;
    this.out.y = y;
    this.out.angle = angle;
  }

  public push(
    t: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    angle: number,
  ): void {
    const len = this.samples.length;
    if (len > 0) {
      const last = this.samples[len - 1];
      if (t < last.t) {
        return; // Drop out-of-order stale sample
      }
      if (t === last.t) {
        last.x = x;
        last.y = y;
        last.vx = vx;
        last.vy = vy;
        last.angle = angle;
        return;
      }
      // If velocity wasn't explicitly supplied, estimate from finite difference
      const dtSec = (t - last.t) * 0.001;
      if (vx === 0 && vy === 0 && dtSec > 0.005 && dtSec < 0.35) {
        const dx = x - last.x;
        const dy = y - last.y;
        if (dx * dx + dy * dy < 25) {
          vx = dx / dtSec;
          vy = dy / dtSec;
        }
      }
      // Teleport / respawn guard: clear history so we don't smear across the map
      const jumpSq = (x - last.x) ** 2 + (y - last.y) ** 2;
      if (jumpSq > 36) {
        this.reset(t, x, y, vx, vy, angle);
        return;
      }
    }

    if (this.samples.length >= MAX_TIMELINE_SAMPLES) {
      // Reuse oldest slot object to avoid GC allocations
      const reused = this.samples.shift()!;
      reused.t = t;
      reused.x = x;
      reused.y = y;
      reused.vx = vx;
      reused.vy = vy;
      reused.angle = angle;
      this.samples.push(reused);
    } else {
      this.samples.push({ t, x, y, vx, vy, angle });
    }
  }

  public sample(renderTimeMs: number): Readonly<SampledPose> | null {
    const len = this.samples.length;
    if (len === 0) {
      return null;
    }
    if (len === 1) {
      const s = this.samples[0];
      const extrap = clamp((renderTimeMs - s.t) * 0.001, 0, MAX_EXTRAPOLATE_SEC);
      const damp = 1 - 0.35 * (extrap / MAX_EXTRAPOLATE_SEC);
      this.out.x = s.x + s.vx * extrap * damp;
      this.out.y = s.y + s.vy * extrap * damp;
      this.out.angle = s.angle;
      return this.out;
    }

    // Clamp to oldest sample if renderTime precedes buffer
    const first = this.samples[0];
    if (renderTimeMs <= first.t) {
      this.out.x = first.x;
      this.out.y = first.y;
      this.out.angle = first.angle;
      return this.out;
    }

    // Extrapolate smoothly with bounded dead reckoning if renderTime is ahead of newest sample
    const newest = this.samples[len - 1];
    if (renderTimeMs >= newest.t) {
      const extrap = clamp(
        (renderTimeMs - newest.t) * 0.001,
        0,
        MAX_EXTRAPOLATE_SEC,
      );
      const damp = 1 - 0.35 * (extrap / MAX_EXTRAPOLATE_SEC);
      this.out.x = newest.x + newest.vx * extrap * damp;
      this.out.y = newest.y + newest.vy * extrap * damp;
      this.out.angle = newest.angle;
      return this.out;
    }

    // Find bracketing samples [a, b] where a.t <= renderTimeMs <= b.t
    let a = first;
    let b = newest;
    for (let i = len - 2; i >= 0; i--) {
      if (this.samples[i].t <= renderTimeMs) {
        a = this.samples[i];
        b = this.samples[i + 1];
        break;
      }
    }

    const spanMs = b.t - a.t;
    const u = spanMs > 0.001 ? clamp((renderTimeMs - a.t) / spanMs, 0, 1) : 1;
    const dtSec = spanMs * 0.001;

    // Use Cubic Hermite spline when span is normal (<250ms) and velocity is bounded,
    // giving curved smooth turns instead of polygonal corners!
    if (dtSec > 0.005 && dtSec < 0.25) {
      const u2 = u * u;
      const u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1;
      const h10 = u3 - 2 * u2 + u;
      const h01 = -2 * u3 + 3 * u2;
      const h11 = u3 - u2;

      const hx = h00 * a.x + h10 * (a.vx * dtSec) + h01 * b.x + h11 * (b.vx * dtSec);
      const hy = h00 * a.y + h10 * (a.vy * dtSec) + h01 * b.y + h11 * (b.vy * dtSec);

      // Blend 70% Hermite + 30% Linear so sudden stops never ring/overshoot
      const lx = a.x + (b.x - a.x) * u;
      const ly = a.y + (b.y - a.y) * u;
      this.out.x = lx + (hx - lx) * 0.7;
      this.out.y = ly + (hy - ly) * 0.7;
    } else {
      this.out.x = a.x + (b.x - a.x) * u;
      this.out.y = a.y + (b.y - a.y) * u;
    }

    this.out.angle = a.angle + normalizeAngleDelta(b.angle - a.angle) * u;
    return this.out;
  }
}
