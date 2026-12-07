/*
 * Interactive Parametric EQ frequency-response canvas
 * --------------------------------------------------------------------------
 * - Logarithmic 20 Hz – 20 kHz X-axis, -24 dB to +18 dB Y-axis
 * - Renders individual active band curves (tinted), optional REW measurement
 *   overlay (dashed), and the combined sum curve with soft gradient fill
 * - Drag nodes to adjust frequency (X) and gain (Y), scroll wheel or
 *   Shift+drag to adjust Q, double-click node to toggle bypass
 */
(function (global) {
  'use strict';

  const BAND_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#ec4899', '#eab308'];
  const F_MIN = 20, F_MAX = 20000;
  const DB_MIN = -24, DB_MAX = 18;
  const PAD = { l: 44, r: 16, t: 18, b: 28 };
  const FREQ_TICKS = [20, 30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000, 20000];
  const DB_TICKS = [18, 12, 6, 0, -6, -12, -18, -24];

  class EQGraph {
    constructor(canvas, readoutEl, callbacks = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.readoutEl = readoutEl;
      this.cb = callbacks;
      this.bands = [];
      this.preGain = 0;
      this.selected = 0;
      this.hovered = -1;
      this.dragging = -1;
      this.measurement = null; // [[freq, db], ...]
      this.targetCurve = null; // [[freq, db], ...]
      this.freqs = global.EQMath.logFreqs(320, F_MIN, F_MAX);
      this._bind();
      this.resize();
    }

    setState({ bands, preGain, selected, measurement, targetCurve }) {
      if (bands !== undefined) this.bands = bands;
      if (preGain !== undefined) this.preGain = preGain;
      if (selected !== undefined) this.selected = selected;
      if (measurement !== undefined) this.measurement = measurement;
      if (targetCurve !== undefined) this.targetCurve = targetCurve;
      this.draw();
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      this.w = Math.max(320, rect.width);
      this.h = Math.max(200, rect.height);
      this.canvas.width = Math.round(this.w * dpr);
      this.canvas.height = Math.round(this.h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    }

    xOf(f) {
      const plotW = this.w - PAD.l - PAD.r;
      const t = (Math.log10(Math.max(F_MIN, Math.min(F_MAX, f))) - Math.log10(F_MIN)) / (Math.log10(F_MAX) - Math.log10(F_MIN));
      return PAD.l + t * plotW;
    }

    fOf(x) {
      const plotW = this.w - PAD.l - PAD.r;
      const t = Math.max(0, Math.min(1, (x - PAD.l) / plotW));
      return Math.pow(10, Math.log10(F_MIN) + t * (Math.log10(F_MAX) - Math.log10(F_MIN)));
    }

    yOf(db) {
      const plotH = this.h - PAD.t - PAD.b;
      const t = (DB_MAX - Math.max(DB_MIN, Math.min(DB_MAX, db))) / (DB_MAX - DB_MIN);
      return PAD.t + t * plotH;
    }

    dbOf(y) {
      const plotH = this.h - PAD.t - PAD.b;
      const t = Math.max(0, Math.min(1, (y - PAD.t) / plotH));
      return DB_MAX - t * (DB_MAX - DB_MIN);
    }

    hitTest(mx, my) {
      let best = -1, bestDist = 16;
      this.bands.forEach((b, i) => {
        const x = this.xOf(b.frequency);
        const y = this.yOf(b.type === 'LOW_PASS' || b.type === 'HIGH_PASS' ? 0 : b.gain);
        const d = Math.hypot(mx - x, my - y);
        if (d < bestDist) { bestDist = d; best = i; }
      });
      return best;
    }

    _pos(e) {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    _bind() {
      window.addEventListener('resize', () => this.resize());

      this.canvas.addEventListener('pointerdown', (e) => {
        const { x, y } = this._pos(e);
        const hit = this.hitTest(x, y);
        if (hit >= 0) {
          this.dragging = hit;
          this.selected = hit;
          this.canvas.setPointerCapture(e.pointerId);
          if (this.cb.onSelect) this.cb.onSelect(hit);
          this.draw();
        }
      });

      this.canvas.addEventListener('pointermove', (e) => {
        const { x, y } = this._pos(e);
        if (this.readoutEl) {
          const f = Math.round(this.fOf(x));
          const db = this.dbOf(y).toFixed(1);
          this.readoutEl.textContent = `${f >= 1000 ? (f / 1000).toFixed(2) + ' kHz' : f + ' Hz'} · ${db} dB`;
        }
        if (this.dragging >= 0) {
          const b = this.bands[this.dragging];
          if (!b) return;
          const freq = Math.round(Math.max(20, Math.min(20000, this.fOf(x))));
          const gain = Math.round(Math.max(-18, Math.min(12, this.dbOf(y))) * 10) / 10;
          if (this.cb.onChange) this.cb.onChange(this.dragging, { frequency: freq, gain });
          return;
        }
        const hit = this.hitTest(x, y);
        if (hit !== this.hovered) {
          this.hovered = hit;
          this.canvas.style.cursor = hit >= 0 ? 'grab' : 'crosshair';
          this.draw();
        }
      });

      const endDrag = () => {
        if (this.dragging >= 0) {
          const idx = this.dragging;
          this.dragging = -1;
          this.canvas.style.cursor = this.hovered >= 0 ? 'grab' : 'crosshair';
          if (this.cb.onCommit) this.cb.onCommit(idx);
          this.draw();
        }
      };
      this.canvas.addEventListener('pointerup', endDrag);
      this.canvas.addEventListener('pointercancel', endDrag);

      this.canvas.addEventListener('wheel', (e) => {
        const { x, y } = this._pos(e);
        const hit = this.hitTest(x, y);
        const idx = hit >= 0 ? hit : this.selected;
        const b = this.bands[idx];
        if (!b) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        const q = Math.round(Math.max(0.1, Math.min(10, b.q + delta)) * 100) / 100;
        if (this.cb.onChange) this.cb.onChange(idx, { q }, true);
      }, { passive: false });

      this.canvas.addEventListener('dblclick', (e) => {
        const { x, y } = this._pos(e);
        const hit = this.hitTest(x, y);
        if (hit >= 0 && this.cb.onToggle) this.cb.onToggle(hit);
      });
    }

    draw() {
      const ctx = this.ctx;
      const cs = getComputedStyle(document.documentElement);
      const gridColor = cs.getPropertyValue('--grid').trim() || 'rgba(255,255,255,0.06)';
      const gridStrong = cs.getPropertyValue('--grid-strong').trim() || 'rgba(255,255,255,0.16)';
      const mutedFg = cs.getPropertyValue('--muted-fg').trim() || '#888';
      const primary = getComputedStyle(document.body).getPropertyValue('--primary').trim() || '#0a6cff';

      ctx.clearRect(0, 0, this.w, this.h);
      const plotW = this.w - PAD.l - PAD.r;
      const plotH = this.h - PAD.t - PAD.b;

      // Grid & Labels
      ctx.font = '11px "Cascadia Code", Consolas, monospace';
      ctx.textBaseline = 'middle';

      DB_TICKS.forEach((db) => {
        const y = Math.round(this.yOf(db)) + 0.5;
        ctx.strokeStyle = db === 0 ? gridStrong : gridColor;
        ctx.lineWidth = db === 0 ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(PAD.l, y);
        ctx.lineTo(PAD.l + plotW, y);
        ctx.stroke();
        ctx.fillStyle = mutedFg;
        ctx.textAlign = 'right';
        ctx.fillText(`${db > 0 ? '+' : ''}${db}`, PAD.l - 8, y);
      });

      ctx.textBaseline = 'top';
      ctx.textAlign = 'center';
      FREQ_TICKS.forEach((f) => {
        const x = Math.round(this.xOf(f)) + 0.5;
        ctx.strokeStyle = (f === 100 || f === 1000 || f === 10000) ? gridStrong : gridColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, PAD.t);
        ctx.lineTo(x, PAD.t + plotH);
        ctx.stroke();
        ctx.fillStyle = mutedFg;
        const label = f >= 1000 ? `${f / 1000}k` : String(f);
        ctx.fillText(label, x, PAD.t + plotH + 8);
      });

      // Clip to plot box for curves
      ctx.save();
      ctx.beginPath();
      ctx.rect(PAD.l, PAD.t, plotW, plotH);
      ctx.clip();

      // Optional REW measurement overlay
      if (this.measurement && this.measurement.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        this.measurement.forEach(([f, db], i) => {
          const x = this.xOf(f), y = this.yOf(db);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }

      // Optional target curve overlay
      if (this.targetCurve && this.targetCurve.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        this.targetCurve.forEach(([f, db], i) => {
          const x = this.xOf(f), y = this.yOf(db);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }

      // Individual band curves
      this.bands.forEach((b, i) => {
        if (!global.EQMath.isActive(b)) return;
        const resp = global.EQMath.bandResponse(b, this.freqs);
        const col = BAND_COLORS[i % BAND_COLORS.length];
        ctx.save();
        ctx.strokeStyle = col;
        ctx.globalAlpha = i === this.selected ? 0.65 : 0.25;
        ctx.lineWidth = i === this.selected ? 1.8 : 1.1;
        ctx.beginPath();
        for (let k = 0; k < this.freqs.length; k++) {
          const x = this.xOf(this.freqs[k]);
          const y = this.yOf(resp[k]);
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      });

      // Total response curve + gradient fill
      const total = global.EQMath.totalResponse(this.bands, this.freqs, this.preGain);
      const yZero = this.yOf(0);
      ctx.beginPath();
      for (let k = 0; k < this.freqs.length; k++) {
        const x = this.xOf(this.freqs[k]);
        const y = this.yOf(total[k]);
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = primary;
      ctx.stroke();

      ctx.lineTo(this.xOf(F_MAX), yZero);
      ctx.lineTo(this.xOf(F_MIN), yZero);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, PAD.t, 0, PAD.t + plotH);
      grad.addColorStop(0, primary + '44');
      grad.addColorStop(0.6, primary + '11');
      grad.addColorStop(1, primary + '00');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();

      // Band control nodes (outside clip so edges remain crisp)
      this.bands.forEach((b, i) => {
        const active = global.EQMath.isActive(b);
        const col = BAND_COLORS[i % BAND_COLORS.length];
        const x = this.xOf(b.frequency);
        const y = this.yOf(b.type === 'LOW_PASS' || b.type === 'HIGH_PASS' ? 0 : b.gain);
        const sel = i === this.selected || i === this.hovered;
        const r = sel ? 11 : 9;

        ctx.save();
        ctx.globalAlpha = active ? 1 : 0.35;
        if (sel) {
          ctx.beginPath();
          ctx.arc(x, y, r + 4, 0, Math.PI * 2);
          ctx.fillStyle = col + '33';
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 10.5px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), x, y + 0.5);
        ctx.restore();
      });
    }
  }

  global.EQGraph = EQGraph;
  global.BAND_COLORS = BAND_COLORS;
})(window);
