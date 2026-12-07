/*
 * Virtual MM3A – speaks the exact same byte protocol as the real speaker.
 * Used for "Demo mode", automated screenshots and development without hardware.
 */
(function (global) {
  'use strict';
  const { OP, CMD } = global.MM3AProtocol;
  const STORE_KEY = 'mm3a.simulator.state.v1';

  const defaultBands = () => [
    { frequency: 45, q: 0.9, gain: 2.5, type: 'LOW_SHELF' },
    { frequency: 120, q: 1.2, gain: -1.5, type: 'PEAKING' },
    { frequency: 350, q: 1.0, gain: -1.0, type: 'PEAKING' },
    { frequency: 1200, q: 1.4, gain: 0.5, type: 'PEAKING' },
    { frequency: 3000, q: 2.0, gain: -1.2, type: 'PEAKING' },
    { frequency: 6000, q: 3.0, gain: 1.0, type: 'PEAKING' },
    { frequency: 9000, q: 1.5, gain: -0.8, type: 'PEAKING' },
    { frequency: 12000, q: 0.7, gain: 1.5, type: 'HIGH_SHELF' },
  ];
  const TYPES = ['DISABLED', 'LOW_SHELF', 'PEAKING', 'HIGH_SHELF', 'LOW_PASS', 'HIGH_PASS'];

  class SimulatedTransport {
    constructor(logger) {
      this.log = logger || (() => {});
      this.label = 'MOONDROP MM3A (virtual)';
      const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY)); } catch (_) { return null; } })();
      this.state = saved || {
        firmware: '1.2.8',
        eqIndex: 1,
        preGain: -3.0,
        globalGain: 0,
        digitalGain: 0,
        digitalGainOn: false,
        dacFilter: 0,
        dacMode: 0,
        gainLevel: 1,
        led: true,
        deviceVolume: 48,
        bands: defaultBands(),
        lrReverse: false,
        autoSleep: true,
        prompt: { enabled: true, volume: 60, conf: 0 },
      };
    }
    persist() { try { localStorage.setItem(STORE_KEY, JSON.stringify(this.state)); } catch (_) {} }
    async open() {}
    async close() {}

    reply(cmd, len, fill) {
      const buf = new ArrayBuffer(64);
      const dv = new DataView(buf);
      dv.setUint8(0, OP.READ);
      dv.setUint8(1, cmd);
      dv.setUint8(2, len);
      if (fill) fill(dv, 3);
      return dv;
    }

    async send(bytes, expectResponse = true) {
      this.log('tx', bytes);
      await new Promise((r) => setTimeout(r, 6 + Math.random() * 10));
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const op = dv.getUint8(0), cmd = dv.getUint8(1);
      const s = this.state;
      let res = null;
      if (op === OP.WRITE) {
        switch (cmd) {
          case CMD.EQ_ACTIVE: s.eqIndex = dv.getUint8(3); break;
          case CMD.EQ_UPDATE: {
            const i = dv.getUint8(4);
            if (s.bands[i]) s.bands[i] = { frequency: dv.getUint16(7, true), q: dv.getInt16(9, true) / 256, gain: dv.getInt16(11, true) / 256, type: TYPES[dv.getUint8(13)] || 'PEAKING' };
            break;
          }
          case CMD.PRE_GAIN: s.preGain = dv.getInt16(3, true) / 256; break;
          case CMD.DAC_OFFSET: s.globalGain = dv.getInt16(3, true) / 256; break;
          case CMD.DIGITAL_GAIN: s.digitalGain = dv.getUint8(3) / 10; break;
          case CMD.DIGITAL_GAIN_SWITCH: s.digitalGainOn = dv.getUint8(3) === 1; break;
          case CMD.DAC_FILTER: s.dacFilter = dv.getUint8(3); break;
          case CMD.DAC_MODE: s.dacMode = dv.getUint8(3); break;
          case CMD.GAIN_LEVEL: s.gainLevel = dv.getUint8(3); break;
          case CMD.LED: s.led = dv.getUint8(3) === 1; break;
          case CMD.DEVICE_VOLUME: s.deviceVolume = dv.getUint8(3); break;
          case CMD.LR_CHANNEL_REVERSE: s.lrReverse = dv.getUint8(3) === 1; break;
          case CMD.AUTO_SLEEP: s.autoSleep = dv.getUint8(3) === 1; break;
          case CMD.PROMPT_TONE: s.prompt = { enabled: dv.getUint8(3) === 1, volume: dv.getUint8(4), conf: dv.getUint8(5) }; break;
          case CMD.FLASH_CLEAR: Object.assign(s, { eqIndex: 0, preGain: 0, bands: defaultBands().map((b) => ({ ...b, gain: 0 })), lrReverse: false, autoSleep: true, prompt: { enabled: true, volume: 50, conf: 0 } }); break;
          default: break;
        }
        this.persist();
      } else if (op === OP.READ) {
        switch (cmd) {
          case CMD.FIRMWARE_VERSION: {
            const t = new TextEncoder().encode(s.firmware);
            res = this.reply(cmd, t.length, (d, o) => t.forEach((b, k) => d.setUint8(o + k, b)));
            break;
          }
          case CMD.SKU_SN: {
            const sn = '30123451126120700042';
            res = this.reply(cmd, 22, (d, o) => { d.setUint8(o, 1); d.setUint8(o + 1, 1); for (let k = 0; k < 20; k++) d.setUint8(o + 2 + k, Number(sn[k])); });
            break;
          }
          case CMD.EQ_ACTIVE: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, s.eqIndex)); break;
          case CMD.EQ_UPDATE: {
            const i = dv.getUint8(4), b = s.bands[i];
            res = this.reply(cmd, 11, (d) => {
              d.setUint8(4, i);
              d.setUint16(7, b.frequency, true);
              d.setInt16(9, Math.round(b.q * 256), true);
              d.setInt16(11, Math.round(b.gain * 256), true);
              d.setUint8(13, Math.max(0, TYPES.indexOf(b.type)));
            });
            break;
          }
          case CMD.PRE_GAIN: res = this.reply(cmd, 2, (d, o) => d.setInt16(o, Math.round(s.preGain * 256), true)); break;
          case CMD.DAC_OFFSET: res = this.reply(cmd, 2, (d, o) => d.setInt16(o, Math.round((s.globalGain || 0) * 256), true)); break;
          case CMD.DIGITAL_GAIN: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, Math.round((s.digitalGain || 0) * 10))); break;
          case CMD.DIGITAL_GAIN_SWITCH: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, s.digitalGainOn ? 1 : 0)); break;
          case CMD.DAC_FILTER: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, s.dacFilter || 0)); break;
          case CMD.DAC_MODE: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, s.dacMode || 0)); break;
          case CMD.GAIN_LEVEL: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, s.gainLevel ?? 1)); break;
          case CMD.LED: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, s.led !== false ? 1 : 0)); break;
          case CMD.DEVICE_VOLUME: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, s.deviceVolume ?? 48)); break;
          case CMD.LR_CHANNEL_REVERSE: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, s.lrReverse ? 1 : 0)); break;
          case CMD.AUTO_SLEEP: res = this.reply(cmd, 1, (d, o) => d.setUint8(o, s.autoSleep ? 1 : 0)); break;
          case CMD.PROMPT_TONE: res = this.reply(cmd, 3, (d, o) => { d.setUint8(o, s.prompt.enabled ? 1 : 0); d.setUint8(o + 1, s.prompt.volume); d.setUint8(o + 2, s.prompt.conf); }); break;
          default: res = this.reply(cmd, 0); break;
        }
      }
      if (!expectResponse) return null;
      if (res) this.log('rx', new Uint8Array(res.buffer, 0, 16), 8);
      return res;
    }
  }

  global.MM3ASimulator = { SimulatedTransport };
})(window);
