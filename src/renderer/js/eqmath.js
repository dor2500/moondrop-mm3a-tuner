/* Biquad math (RBJ Audio-EQ-Cookbook) for drawing the frequency response. */
(function (global) {
  'use strict';
  const FS = 48000;

  function coeffs(band, fs = FS) {
    const { type } = band;
    const f0 = Math.min(Math.max(band.frequency, 10), fs / 2 - 1);
    const Q = Math.max(band.q || 0.707, 0.05);
    const gain = band.gain || 0;
    const A = Math.pow(10, gain / 40);
    const w0 = (2 * Math.PI * f0) / fs;
    const cos = Math.cos(w0), sin = Math.sin(w0);
    const alpha = sin / (2 * Q);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case 'LOW_SHELF': {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) - (A - 1) * cos + s);
        b1 = 2 * A * ((A - 1) - (A + 1) * cos);
        b2 = A * ((A + 1) - (A - 1) * cos - s);
        a0 = (A + 1) + (A - 1) * cos + s;
        a1 = -2 * ((A - 1) + (A + 1) * cos);
        a2 = (A + 1) + (A - 1) * cos - s;
        break;
      }
      case 'HIGH_SHELF': {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) + (A - 1) * cos + s);
        b1 = -2 * A * ((A - 1) + (A + 1) * cos);
        b2 = A * ((A + 1) + (A - 1) * cos - s);
        a0 = (A + 1) - (A - 1) * cos + s;
        a1 = 2 * ((A - 1) - (A + 1) * cos);
        a2 = (A + 1) - (A - 1) * cos - s;
        break;
      }
      case 'LOW_PASS':
        b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
        a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        break;
      case 'HIGH_PASS':
        b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
        a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        break;
      case 'PEAKING':
        b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A;
        a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
        break;
      default:
        return null;
    }
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
  }

  function magnitudeDb(c, f, fs = FS) {
    if (!c) return 0;
    const w = (2 * Math.PI * f) / fs;
    const cw = Math.cos(w), sw = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const nr = c.b0 + c.b1 * cw + c.b2 * c2, ni = -(c.b1 * sw + c.b2 * s2);
    const dr = 1 + c.a1 * cw + c.a2 * c2, di = -(c.a1 * sw + c.a2 * s2);
    const mag2 = (nr * nr + ni * ni) / (dr * dr + di * di);
    return 10 * Math.log10(Math.max(mag2, 1e-20));
  }

  function logFreqs(n = 256, fMin = 20, fMax = 20000) {
    const out = new Float64Array(n);
    const lmin = Math.log10(fMin), lmax = Math.log10(fMax);
    for (let i = 0; i < n; i++) out[i] = Math.pow(10, lmin + ((lmax - lmin) * i) / (n - 1));
    return out;
  }

  function isActive(b) { return b && b.enabled !== false && b.type && b.type !== 'DISABLED'; }

  function bandResponse(band, freqs) {
    const c = isActive(band) ? coeffs(band) : null;
    return Array.from(freqs, (f) => magnitudeDb(c, f));
  }

  function totalResponse(bands, freqs, preGain = 0) {
    const cs = bands.filter(isActive).map((b) => coeffs(b));
    return Array.from(freqs, (f) => cs.reduce((a, c) => a + magnitudeDb(c, f), preGain));
  }

  /** Pre-gain needed so the summed curve never exceeds 0 dB (anti-clipping). */
  function autoPreGain(bands) {
    const freqs = logFreqs(512);
    const peak = Math.max(0, ...totalResponse(bands, freqs, 0));
    return -Math.ceil(peak * 10) / 10;
  }

  function peakDb(bands, preGain = 0) {
    const freqs = logFreqs(256);
    return Math.max(...totalResponse(bands, freqs, preGain));
  }

  const TARGET_CURVES = {
    none: null,
    flat: [[20, 0], [20000, 0]],
    harman: [[20, 4.5], [50, 4.2], [100, 3.0], [200, 1.2], [500, 0], [1000, 0], [3000, 0.5], [8000, -1.0], [16000, -2.5], [20000, -3.5]],
    warm: [[20, 5.0], [80, 4.0], [200, 2.0], [600, 0.5], [2000, -0.5], [8000, -2.0], [20000, -3.0]],
    vshape: [[20, 5.5], [90, 4.0], [300, 0], [1000, -1.5], [4000, 1.5], [10000, 4.0], [20000, 3.5]],
  };

  global.EQMath = { coeffs, magnitudeDb, logFreqs, bandResponse, totalResponse, autoPreGain, peakDb, TARGET_CURVES, isActive, FS };
})(window);
