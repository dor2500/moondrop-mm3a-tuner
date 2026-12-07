/*
 * MM3A HID protocol driver
 * ------------------------------------------------------------
 * Wire format (HID output report 0x4B, response on input report 0x4B):
 *   byte 0 : OP      (0x01 = write, 0x80 = read)
 *   byte 1 : CMD     (see CMD table)
 *   byte 2 : LEN     (payload length)
 *   byte 3…: PAYLOAD (little-endian)
 * Gains / Q are signed 16-bit fixed point with 8 fractional bits (value * 256).
 * See docs/PROTOCOL.md for the full description.
 */
(function (global) {
  'use strict';

  const MM3A = {
    name: 'MM3A',
    brand: 'MOONDROP',
    vendorId: 0x35d8,
    productId: 0x012e,
    reportId: 0x4b,
    peqIndex: 63,
    peqCount: 8,
    frequencyMin: 20,
    frequencyMax: 20000,
    gainMin: -18,
    gainMax: 12,
    gainStep: 0.1,
    qMin: 0.1,
    qMax: 10,
    qStep: 0.01,
    preGainMin: -128,
    preGainMax: 12,
    preGainStep: 0.1,
    globalGainMin: -18,
    globalGainMax: 12,
    globalGainStep: 0.1,
    promptToneMinFirmware: '1.2.6',
    forceUpgradeMinVersion: '1.2.3',
    openSettleDelay: 1000,
    presets: [
      { index: 0, key: 'monitor', icon: 'monitor' },
      { index: 1, key: 'music', icon: 'music' },
      { index: 2, key: 'movie', icon: 'movie' },
      { index: 3, key: 'game', icon: 'game' },
    ],
  };

  const OP = { WRITE: 0x01, READ: 0x80 };
  const CMD = {
    EQ_SAVE_FLASH: 1,
    DAC_OFFSET: 3,
    OFFSET_SAVE_FLASH: 4,
    FLASH_CLEAR: 5,
    EQ_UPDATE: 9,
    FIRMWARE_VERSION: 12,
    EQ_ACTIVE: 15,
    DAC_FILTER: 17,
    DAC_MODE: 29,
    PRE_GAIN: 35,
    DEVICE_VOLUME: 36,
    ANC_OR_MIC_MUTE: 37,
    GAIN_LEVEL: 38,
    BATTERY_LEVEL: 39,
    LED: 40,
    WEAR_DETECT: 41,
    PROMPT_TONE: 43,
    SKU_SN: 44,
    LR_CHANNEL_REVERSE: 48,
    ANC_WIND_NOISE: 50,
    ANC_MODE_V3: 51,
    DUAL_MIC_ENC: 52,
    DIGITAL_GAIN: 55,
    DIGITAL_GAIN_SWITCH: 56,
    AUTO_SLEEP: 57,
  };
  const ERASE_ALL = 4;
  const PAYLOAD = 3;
  const PEQ_READ_PAYLOAD = 7;
  const TIMING = { peqWriteMs: 25, opMs: 50, flashMs: 200, writeEqMs: 150 };

  // Filter type <-> wire code
  const FILTER_TYPES = ['DISABLED', 'LOW_SHELF', 'PEAKING', 'HIGH_SHELF', 'LOW_PASS', 'HIGH_PASS'];
  const filterToCode = (t) => {
    const i = FILTER_TYPES.indexOf(t);
    return i < 0 ? 2 : i;
  };
  const codeToFilter = (c) => FILTER_TYPES[c] || 'PEAKING';

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const snap = (v, min, max, step) => Math.round(clamp(v, min, max) / step) * step;
  const toFixed8 = (v) => clamp(Math.round(v * 256), -32768, 32767);
  const fromFixed8 = (raw) => raw / 256;
  const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join(' ');

  function versionGte(a, b) {
    const pa = String(a).trim().split('.').map((x) => parseInt(x, 10) || 0);
    const pb = String(b).trim().split('.').map((x) => parseInt(x, 10) || 0);
    const n = Math.max(pa.length, pb.length);
    for (let i = 0; i < n; i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return true;
  }

  /* ---------------------------------------------------------------- */
  /* WebHID transport                                                  */
  /* ---------------------------------------------------------------- */
  class HidTransport {
    constructor(device, reportId, logger) {
      this.device = device;
      this.reportId = reportId;
      this.log = logger || (() => {});
      this.pending = null;
      this.queue = Promise.resolve();
      this.disposed = false;
      this._onInput = (e) => {
        const data = e.data; // DataView without report id
        if (this.pending && e.reportId === this.pending.reportId) {
          const p = this.pending;
          this.pending = null;
          this.log('rx', new Uint8Array(data.buffer, data.byteOffset, data.byteLength), Date.now() - p.startedAt);
          p.resolve(data);
        } else {
          this.log('rx-unsolicited', new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
        }
      };
    }

    get label() {
      return this.device.productName || 'HID device';
    }

    async open() {
      if (!this.device.opened) await this.device.open();
      this.device.addEventListener('inputreport', this._onInput);
    }

    async close() {
      this.disposed = true;
      try { this.device.removeEventListener('inputreport', this._onInput); } catch (_) {}
      if (this.pending) { this.pending.reject(new Error('Device disconnected')); this.pending = null; }
      try { if (this.device.opened) await this.device.close(); } catch (_) {}
    }

    reportLength() {
      for (const c of this.device.collections || []) {
        const r = (c.outputReports || []).find((x) => x.reportId === this.reportId);
        if (!r) continue;
        const bits = (r.items || []).reduce((a, it) => a + (it.reportSize || 0) * (it.reportCount || 0), 0);
        return Math.ceil(bits / 8);
      }
      return null;
    }

    pad(bytes) {
      const len = this.reportLength();
      if (!len || bytes.byteLength === len) return bytes;
      if (bytes.byteLength > len) throw new Error(`Report 0x${this.reportId.toString(16)} supports ${len} bytes`);
      const out = new Uint8Array(len);
      out.set(bytes);
      return out;
    }

    send(bytes, expectResponse = true, timeout = 2000) {
      const job = async () => {
        if (this.disposed) throw new Error('Device not connected');
        const payload = this.pad(bytes);
        this.log('tx', bytes);
        if (!expectResponse) {
          await this.device.sendReport(this.reportId, payload);
          return null;
        }
        const response = new Promise((resolve, reject) => {
          this.pending = { reportId: this.reportId, resolve, reject, startedAt: Date.now() };
        });
        await this.device.sendReport(this.reportId, payload);
        let timer;
        try {
          return await Promise.race([
            response,
            new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`Request timeout after ${timeout}ms`)), timeout); }),
          ]);
        } finally {
          clearTimeout(timer);
          this.pending = null;
        }
      };
      const run = this.queue.then(job, job);
      this.queue = run.catch(() => {});
      return run;
    }
  }

  /* Pick the HID collection that owns output report 0x4B (+ inputs). */
  function selectBestCollection(devices, reportId) {
    const hasOut = (d) => (d.collections || []).some((c) => (c.outputReports || []).some((r) => r.reportId === reportId));
    const hasIn = (d) => (d.collections || []).some((c) => (c.inputReports || []).length > 0);
    return devices.find((d) => hasOut(d) && hasIn(d)) || devices.find(hasOut) || devices.find((d) => (d.collections || []).some((c) => (c.outputReports || []).length)) || devices[0] || null;
  }

  /* ---------------------------------------------------------------- */
  /* MM3A device                                                       */
  /* ---------------------------------------------------------------- */
  class MM3ADevice {
    constructor(transport, config = MM3A) {
      this.t = transport;
      this.config = config;
      this.settleUntil = 0;
      this.firmware = null;
      this.features = { lrChannelReverse: true, autoSleep: true, promptTone: true };
    }

    schedule(ms) { this.settleUntil = Math.max(this.settleUntil, Date.now() + ms); }
    async settle() { const w = this.settleUntil - Date.now(); if (w > 0) await sleep(w); }

    build(op, cmd, len = 0, fill) {
      const buf = new ArrayBuffer(PAYLOAD + len);
      const dv = new DataView(buf);
      dv.setUint8(0, op);
      dv.setUint8(1, cmd);
      dv.setUint8(2, len);
      if (fill) fill(dv, PAYLOAD);
      return new Uint8Array(buf);
    }

    async send(op, cmd, len, fill) {
      await this.settle();
      await this.t.send(this.build(op, cmd, len, fill), false);
    }

    async query(op, cmd, len, fill) {
      await this.settle();
      const r = await this.t.send(this.build(op, cmd, len, fill), true);
      if (!r) throw new Error(`No data received for cmd 0x${cmd.toString(16)}`);
      return r;
    }

    /** Raw access for the developer console. */
    async raw(bytes, expectResponse = true) {
      await this.settle();
      return this.t.send(new Uint8Array(bytes), expectResponse);
    }

    u8(dv, o) { return o >= dv.byteLength ? 0 : dv.getUint8(o); }
    i16(dv, o) { return o + 2 > dv.byteLength ? 0 : dv.getInt16(o, true); }
    u16(dv, o) { return o + 2 > dv.byteLength ? 0 : dv.getUint16(o, true); }

    /* ---- Lifecycle ---- */
    async init() {
      this.firmware = await this.readFirmwareVersion().catch(() => null);
      if (this.firmware && /^\d+(\.\d+)*$/.test(this.firmware)) {
        this.features.promptTone = versionGte(this.firmware, this.config.promptToneMinFirmware);
      }
      return this;
    }

    needsFirmwareUpgrade() {
      return !!(this.firmware && /^\d+(\.\d+)*$/.test(this.firmware) && !versionGte(this.firmware, this.config.forceUpgradeMinVersion));
    }

    /* ---- Info ---- */
    async readFirmwareVersion() {
      const dv = await this.query(OP.READ, CMD.FIRMWARE_VERSION);
      const bytes = new Uint8Array(dv.buffer, dv.byteOffset + PAYLOAD, Math.max(0, dv.byteLength - PAYLOAD));
      return new TextDecoder().decode(bytes.filter((b) => b !== 0)).trim();
    }

    async readSkuSn() {
      const dv = await this.query(OP.READ, CMD.SKU_SN);
      const declared = this.u8(dv, 2);
      if (declared !== 22 || dv.byteLength < PAYLOAD + 22) throw new Error('Invalid SKU/SN payload');
      const color = dv.getUint8(PAYLOAD);
      const lang = dv.getUint8(PAYLOAD + 1);
      const raw = new Uint8Array(dv.buffer, dv.byteOffset + PAYLOAD + 2, 20);
      const sn = raw.every((b) => b <= 9) ? Array.from(raw).join('') : new TextDecoder().decode(raw).replace(/\0+$/, '');
      let fields = null;
      if (/^\d{20}$/.test(sn)) {
        fields = {
          productType: sn.slice(0, 1), projectNumber: sn.slice(1, 6), manufacturer: sn.slice(6, 7),
          marketLanguage: sn.slice(7, 8), colorVersion: sn.slice(8, 9),
          productionDate: `20${sn.slice(9, 11)}-${sn.slice(11, 13)}-${sn.slice(13, 15)}`, randomCode: sn.slice(15),
        };
      }
      return { color, lang, sn, fields };
    }

    /* ---- EQ slot (0..3 = factory presets, 63 = custom PEQ) ---- */
    async readEQIndex() {
      const dv = await this.query(OP.READ, CMD.EQ_ACTIVE);
      return this.u8(dv, PAYLOAD);
    }

    async writeEQIndex(index, save = true) {
      await this.send(OP.WRITE, CMD.EQ_ACTIVE, 1, (dv, o) => dv.setUint8(o, index));
      this.schedule(TIMING.writeEqMs);
      if (save) await this.saveEQToFlash();
    }

    async isInPEQMode() { return (await this.readEQIndex()) === this.config.peqIndex; }
    async setPEQMode(save = true) { await this.writeEQIndex(this.config.peqIndex, save); }

    /* ---- Parametric EQ ---- */
    async readBand(i) {
      const dv = await this.query(OP.READ, CMD.EQ_UPDATE, 2, (d, o) => { d.setUint8(o, 0); d.setUint8(o + 1, i); });
      const r = PEQ_READ_PAYLOAD;
      return {
        frequency: this.u16(dv, r),
        q: fromFixed8(this.i16(dv, r + 2)),
        gain: fromFixed8(this.i16(dv, r + 4)),
        type: codeToFilter(this.u8(dv, r + 6)),
      };
    }

    async readBands(onProgress) {
      const out = [];
      for (let i = 0; i < this.config.peqCount; i++) {
        out.push(await this.readBand(i));
        if (onProgress) onProgress(i + 1, this.config.peqCount);
        await sleep(TIMING.opMs);
      }
      return out;
    }

    async writeBand(i, band) {
      const c = this.config;
      const gain = snap(band.gain, c.gainMin, c.gainMax, c.gainStep);
      const q = snap(band.q, c.qMin, c.qMax, c.qStep);
      const freq = Math.round(clamp(band.frequency, c.frequencyMin, c.frequencyMax));
      const code = filterToCode(band.enabled === false ? 'DISABLED' : band.type);
      await this.send(OP.WRITE, CMD.EQ_UPDATE, 11, (dv, o) => {
        dv.setUint8(o, 0);
        dv.setUint8(o + 1, i);
        dv.setUint8(o + 2, 0);
        dv.setUint8(o + 3, 0);
        dv.setUint16(o + 4, freq, true);
        dv.setInt16(o + 6, toFixed8(q), true);
        dv.setInt16(o + 8, toFixed8(gain), true);
        dv.setUint8(o + 10, code);
      });
    }

    async writeBands(bands, save = true, onProgress) {
      const list = bands.slice(0, this.config.peqCount);
      for (let i = 0; i < list.length; i++) {
        await this.writeBand(i, list[i]);
        if (onProgress) onProgress(i + 1, list.length);
        await sleep(TIMING.peqWriteMs);
      }
      if (save) await this.saveEQToFlash();
    }

    /* ---- Pre-gain ---- */
    async readPreGain() {
      const dv = await this.query(OP.READ, CMD.PRE_GAIN);
      return fromFixed8(this.i16(dv, PAYLOAD));
    }

    async writePreGain(value, save = true) {
      const c = this.config;
      const v = snap(value, c.preGainMin, c.preGainMax, c.preGainStep);
      await this.send(OP.WRITE, CMD.PRE_GAIN, 2, (dv, o) => dv.setInt16(o, toFixed8(v), true));
      this.schedule(TIMING.opMs);
      if (save) await this.saveOffsetToFlash();
    }

    async readGlobalGain() {
      const dv = await this.query(OP.READ, CMD.DAC_OFFSET);
      return fromFixed8(this.i16(dv, PAYLOAD));
    }

    async writeGlobalGain(value, save = true) {
      const c = this.config;
      const v = snap(value, c.globalGainMin, c.globalGainMax, c.globalGainStep);
      await this.send(OP.WRITE, CMD.DAC_OFFSET, 2, (dv, o) => dv.setInt16(o, toFixed8(v), true));
      this.schedule(TIMING.opMs);
      if (save) await this.saveOffsetToFlash();
    }

    /* ---- Flash ---- */
    async saveEQToFlash() { await this.send(OP.WRITE, CMD.EQ_SAVE_FLASH); this.schedule(TIMING.flashMs); }
    async saveOffsetToFlash() { await this.send(OP.WRITE, CMD.OFFSET_SAVE_FLASH); this.schedule(TIMING.flashMs); }
    async saveToFlash() { await this.saveEQToFlash(); await this.saveOffsetToFlash(); }
    async factoryReset() {
      await this.send(OP.WRITE, CMD.FLASH_CLEAR, 1, (dv, o) => dv.setUint8(o, ERASE_ALL));
      this.schedule(TIMING.flashMs);
    }

    /* ---- Switch features ---- */
    async readSwitch(cmd) {
      const dv = await this.query(OP.READ, cmd);
      if (this.u8(dv, 0) !== OP.READ || this.u8(dv, 1) !== cmd || this.u8(dv, 2) !== 1) throw new Error(`Invalid switch response for command ${cmd}`);
      const v = dv.getUint8(PAYLOAD);
      if (v > 1) throw new Error(`Invalid switch value: ${v}`);
      return v === 1;
    }
    async writeSwitch(cmd, on) {
      await this.send(OP.WRITE, cmd, 1, (dv, o) => dv.setUint8(o, on ? 1 : 0));
      this.schedule(TIMING.opMs);
    }
    readLrChannelReverse() { return this.readSwitch(CMD.LR_CHANNEL_REVERSE); }
    writeLrChannelReverse(v) { return this.writeSwitch(CMD.LR_CHANNEL_REVERSE, v); }
    readAutoSleep() { return this.readSwitch(CMD.AUTO_SLEEP); }
    writeAutoSleep(v) { return this.writeSwitch(CMD.AUTO_SLEEP, v); }

    /* ---- Extended FreeDSP / MOONDROP device controls ---- */
    async readDacFilter() { const dv = await this.query(OP.READ, CMD.DAC_FILTER); return this.u8(dv, PAYLOAD); }
    async writeDacFilter(v) { await this.send(OP.WRITE, CMD.DAC_FILTER, 1, (d, o) => d.setUint8(o, v)); this.schedule(TIMING.opMs); }
    async readDacMode() { const dv = await this.query(OP.READ, CMD.DAC_MODE); return this.u8(dv, PAYLOAD); }
    async writeDacMode(v) { await this.send(OP.WRITE, CMD.DAC_MODE, 1, (d, o) => d.setUint8(o, v)); this.schedule(TIMING.opMs); }
    async readGainLevel() { const dv = await this.query(OP.READ, CMD.GAIN_LEVEL); return this.u8(dv, PAYLOAD); }
    async writeGainLevel(v) { await this.send(OP.WRITE, CMD.GAIN_LEVEL, 1, (d, o) => d.setUint8(o, v)); this.schedule(TIMING.opMs); }
    async readLedEnabled() { const dv = await this.query(OP.READ, CMD.LED); return this.u8(dv, PAYLOAD) !== 0; }
    async writeLedEnabled(v) { await this.send(OP.WRITE, CMD.LED, 1, (d, o) => d.setUint8(o, v ? 1 : 0)); this.schedule(TIMING.opMs); }
    async readDigitalGain() { const dv = await this.query(OP.READ, CMD.DIGITAL_GAIN); return this.u8(dv, PAYLOAD) / 10; }
    async writeDigitalGain(v) { await this.send(OP.WRITE, CMD.DIGITAL_GAIN, 1, (d, o) => d.setUint8(o, Math.round(clamp(v, 0, 15) * 10))); this.schedule(TIMING.opMs); }
    async readDigitalGainEnabled() { const dv = await this.query(OP.READ, CMD.DIGITAL_GAIN_SWITCH); return this.u8(dv, PAYLOAD) !== 0; }
    async writeDigitalGainEnabled(v) { await this.send(OP.WRITE, CMD.DIGITAL_GAIN_SWITCH, 1, (d, o) => d.setUint8(o, v ? 1 : 0)); this.schedule(TIMING.opMs); }
    async readDeviceVolume() { const dv = await this.query(OP.READ, CMD.DEVICE_VOLUME); return this.u8(dv, PAYLOAD); }
    async writeDeviceVolume(v) { await this.send(OP.WRITE, CMD.DEVICE_VOLUME, 1, (d, o) => d.setUint8(o, clamp(Math.round(v), 0, 60))); this.schedule(TIMING.opMs); }

    async readPromptTone() {
      const dv = await this.query(OP.READ, CMD.PROMPT_TONE);
      return { enabled: this.u8(dv, PAYLOAD) !== 0, volume: clamp(this.u8(dv, PAYLOAD + 1), 0, 100), conf: this.u8(dv, PAYLOAD + 2) };
    }
    async writePromptTone(p) {
      await this.send(OP.WRITE, CMD.PROMPT_TONE, 3, (dv, o) => {
        dv.setUint8(o, p.enabled ? 1 : 0);
        dv.setUint8(o + 1, clamp(Math.round(p.volume), 0, 100));
        dv.setUint8(o + 2, p.conf || 0);
      });
      this.schedule(TIMING.opMs);
    }

    /* ---- High level flows (mirrors the official tool) ---- */
    async applyCustomEQ({ bands, preGain }, onProgress) {
      await this.setPEQMode(false);
      // Duck pre-gain while bands are rewritten to avoid loud transients.
      await this.writePreGain(this.config.preGainMin, false);
      await this.writeBands(bands, false, onProgress);
      await this.writePreGain(preGain, false);
      await this.saveToFlash();
    }

    async applyPreset(index) {
      await this.writeEQIndex(index, false);
      await this.saveToFlash();
    }

    async readSnapshot(onProgress) {
      const bands = await this.readBands(onProgress);
      const preGain = await this.readPreGain();
      const index = await this.readEQIndex();
      return { bands, preGain, index };
    }

    async close() { await this.t.close(); }
  }

  global.MM3AProtocol = { MM3A, OP, CMD, FILTER_TYPES, TIMING, HidTransport, MM3ADevice, selectBestCollection, versionGte, hex, sleep, clamp, snap };
})(window);
