/*
 * Speaker Room Calibration Helper
 * --------------------------------------------------------------------------
 * Plays pink noise or a logarithmic sine sweep (20 Hz -> 20 kHz) via Web Audio
 * API, captures the room response with the selected microphone, and computes a
 * smoothed 8-band corrective PEQ curve.
 */
(function (global) {
  'use strict';

  class CalibrationEngine {
    constructor() {
      this.ctx = null;
      this.source = null;
      this.micStream = null;
    }

    ensureCtx() {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }

    stopAudio() {
      if (this.source) {
        try { this.source.stop(); } catch (_) {}
        try { this.source.disconnect(); } catch (_) {}
        this.source = null;
      }
      if (this._extraNodes) {
        this._extraNodes.forEach((n) => { try { n.disconnect(); } catch (_) {} });
        this._extraNodes = null;
      }
    }

    _connectOut(node, channel = 'both', volume = 0.2) {
      const ctx = this.ensureCtx();
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1, volume));
      const pan = ctx.createStereoPanner();
      pan.pan.value = channel === 'L' ? -1 : channel === 'R' ? 1 : 0;
      node.connect(gain);
      gain.connect(pan);
      pan.connect(ctx.destination);
      this._extraNodes = [gain, pan];
    }

    playTone(freq = 1000, channel = 'both', volume = 0.15) {
      this.stopAudio();
      const ctx = this.ensureCtx();
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = Math.max(20, Math.min(20000, freq));
      this._connectOut(osc, channel, volume);
      osc.start();
      this.source = osc;
    }

    playWhiteNoise(channel = 'both', volume = 0.12) {
      this.stopAudio();
      const ctx = this.ensureCtx();
      const len = ctx.sampleRate * 4;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const out = buf.getChannelData(0);
      for (let i = 0; i < len; i++) out[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      this._connectOut(src, channel, volume);
      src.start();
      this.source = src;
    }

    playPinkNoise(durationSec = 10, channel = 'both', volume = 0.18) {
      this.stopAudio();
      const ctx = this.ensureCtx();
      const len = ctx.sampleRate * durationSec;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const out = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.05;
        b6 = white * 0.115926;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      this._connectOut(src, channel, volume);
      src.start();
      this.source = src;
    }

    playSweep(durationSec = 4) {
      this.stopAudio();
      const ctx = this.ensureCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const now = ctx.currentTime;
      osc.frequency.setValueAtTime(20, now);
      osc.frequency.exponentialRampToValueAtTime(20000, now + durationSec);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.setValueAtTime(0.18, now + durationSec - 0.05);
      gain.gain.linearRampToValueAtTime(0, now + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec);
      this.source = osc;
    }

    async listMics() {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((t) => t.stop());
      } catch (_) {}
      const devs = await navigator.mediaDevices.enumerateDevices();
      return devs.filter((d) => d.kind === 'audioinput');
    }

    async measureRoom(deviceId, onLevel) {
      const ctx = this.ensureCtx();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      this.micStream = stream;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0.65;
      src.connect(analyser);

      this.playPinkNoise(4);
      const bins = new Float32Array(analyser.frequencyBinCount);
      const accum = new Float64Array(analyser.frequencyBinCount);
      let frames = 0;

      await new Promise((resolve) => {
        const start = performance.now();
        const tick = () => {
          analyser.getFloatFrequencyData(bins);
          let peak = -100;
          for (let i = 0; i < bins.length; i++) {
            const v = isFinite(bins[i]) ? bins[i] : -100;
            accum[i] += v;
            if (v > peak) peak = v;
          }
          frames++;
          if (onLevel) onLevel(Math.max(0, Math.min(100, (peak + 80) * 1.4)));
          if (performance.now() - start >= 3000) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      this.stopAudio();
      stream.getTracks().forEach((t) => t.stop());
      this.micStream = null;

      // Average across 8 target bands & compute corrective inverse EQ
      const centers = [60, 125, 250, 500, 1000, 2500, 6000, 12000];
      const hzPerBin = ctx.sampleRate / analyser.fftSize;
      const measured = centers.map((fc) => {
        const lo = Math.max(1, Math.floor((fc * 0.75) / hzPerBin));
        const hi = Math.min(accum.length - 1, Math.ceil((fc * 1.33) / hzPerBin));
        let sum = 0, cnt = 0;
        for (let i = lo; i <= hi; i++) { sum += accum[i] / Math.max(1, frames); cnt++; }
        return sum / Math.max(1, cnt);
      });

      // Reference to midband average (500Hz + 1kHz + 2.5kHz)
      const ref = (measured[3] + measured[4] + measured[5]) / 3;
      const curvePts = [];
      for (let i = 2; i < accum.length; i += 4) {
        const f = i * hzPerBin;
        if (f >= 20 && f <= 20000) curvePts.push([f, (accum[i] / Math.max(1, frames)) - ref]);
      }

      const bands = centers.map((fc, idx) => {
        const diff = measured[idx] - ref;
        const corr = Math.max(-9, Math.min(6, Math.round(-diff * 0.65 * 10) / 10));
        return { enabled: Math.abs(corr) >= 0.4, type: idx === 0 ? 'LOW_SHELF' : idx === 7 ? 'HIGH_SHELF' : 'PEAKING', frequency: fc, gain: corr, q: idx === 0 || idx === 7 ? 0.7 : 1.4 };
      });

      return { curvePts, bands };
    }
  }

  global.CalibrationEngine = CalibrationEngine;
})(window);
