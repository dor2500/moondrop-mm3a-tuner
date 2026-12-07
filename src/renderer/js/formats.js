/* Import / export of EQ profiles in common formats. */
(function (global) {
  'use strict';

  const TYPE_FROM_APO = { PK: 'PEAKING', PEQ: 'PEAKING', LS: 'LOW_SHELF', LSC: 'LOW_SHELF', LSQ: 'LOW_SHELF', HS: 'HIGH_SHELF', HSC: 'HIGH_SHELF', HSQ: 'HIGH_SHELF', LP: 'LOW_PASS', LPQ: 'LOW_PASS', HP: 'HIGH_PASS', HPQ: 'HIGH_PASS' };
  const TYPE_TO_APO = { PEAKING: 'PK', LOW_SHELF: 'LSC', HIGH_SHELF: 'HSC', LOW_PASS: 'LPQ', HIGH_PASS: 'HPQ' };

  const flatBand = (i) => ({ enabled: true, type: 'PEAKING', frequency: [32, 64, 125, 250, 1000, 2000, 4000, 8000][i] || 1000, gain: 0, q: 1 });
  const normalize = (bands, count = 8) => {
    const out = [];
    for (let i = 0; i < count; i++) {
      const b = bands[i];
      out.push(b ? { enabled: b.enabled !== false && b.type !== 'DISABLED', type: b.type === 'DISABLED' ? 'PEAKING' : (b.type || 'PEAKING'), frequency: +b.frequency || 1000, gain: +b.gain || 0, q: +b.q || 1 } : { ...flatBand(i), enabled: false });
    }
    return out;
  };

  /** Equalizer APO / AutoEQ "ParametricEQ.txt" / Wavelet / REW filter export. */
  function parseAPO(text) {
    let preGain = 0;
    const bands = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      const pre = line.match(/^Preamp:\s*(-?[\d.]+)\s*dB/i);
      if (pre) { preGain = parseFloat(pre[1]); continue; }
      const m = line.match(/^Filter\s*\d*\s*:\s*(ON|OFF)\s+([A-Z]+)\s+Fc\s+([\d.]+)\s*Hz(?:\s+Gain\s+(-?[\d.]+)\s*dB)?(?:\s+Q\s+([\d.]+))?/i);
      if (m) {
        const type = TYPE_FROM_APO[m[2].toUpperCase()];
        if (!type) continue;
        bands.push({ enabled: m[1].toUpperCase() === 'ON', type, frequency: parseFloat(m[3]), gain: m[4] ? parseFloat(m[4]) : 0, q: m[5] ? parseFloat(m[5]) : 0.707 });
      }
    }
    if (!bands.length) throw new Error('No filters found');
    return { preGain, bands };
  }

  function toAPO(profile) {
    const lines = [`Preamp: ${profile.preGain.toFixed(1)} dB`];
    profile.bands.forEach((b, i) => {
      const t = TYPE_TO_APO[b.type] || 'PK';
      const on = b.enabled !== false ? 'ON' : 'OFF';
      const gain = (t === 'LPQ' || t === 'HPQ') ? '' : ` Gain ${b.gain.toFixed(1)} dB`;
      lines.push(`Filter ${i + 1}: ${on} ${t} Fc ${Math.round(b.frequency)} Hz${gain} Q ${b.q.toFixed(2)}`);
    });
    return lines.join('\r\n') + '\r\n';
  }

  function toJSON(profile) {
    return JSON.stringify({ format: 'mm3a-tuner', version: 1, device: 'MOONDROP MM3A', name: profile.name || 'Custom', preGain: profile.preGain, bands: profile.bands }, null, 2);
  }

  function parseJSON(text) {
    const o = JSON.parse(text);
    // Our format, or generic {preGain|preamp, bands|filters:[{type,freq|frequency,gain,q}]}
    const list = o.bands || o.filters || o.peq || [];
    const bands = list.map((b) => ({
      enabled: b.enabled !== false && b.disabled !== true,
      type: (TYPE_FROM_APO[String(b.type).toUpperCase()] || String(b.type || 'PEAKING').toUpperCase().replace(/[^A-Z_]/g, '_')),
      frequency: +(b.frequency ?? b.freq ?? b.fc ?? 1000),
      gain: +(b.gain ?? 0),
      q: +(b.q ?? b.Q ?? 1),
    }));
    return { name: o.name, preGain: +(o.preGain ?? o.preamp ?? 0), bands };
  }

  function parseAny(text) {
    const t = text.trim();
    if (t.startsWith('{') || t.startsWith('[')) return parseJSON(t);
    if (/^mm3a:/i.test(t)) return decodeShareCode(t);
    return parseAPO(t);
  }

  /** Compact share-code: "mm3a:<base64url(json)>" */
  function encodeShareCode(profile) {
    const compact = { n: profile.name, p: +profile.preGain.toFixed(1), b: profile.bands.map((b) => [b.enabled !== false ? 1 : 0, b.type[0] + (b.type.includes('_') ? b.type.split('_')[1][0] : ''), Math.round(b.frequency), +b.gain.toFixed(1), +b.q.toFixed(2)]) };
    const json = JSON.stringify(compact);
    const b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'mm3a:' + b64;
  }
  const SHORT = { P: 'PEAKING', LS: 'LOW_SHELF', HS: 'HIGH_SHELF', LP: 'LOW_PASS', HP: 'HIGH_PASS' };
  function decodeShareCode(code) {
    const b64 = code.replace(/^mm3a:/i, '').replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(escape(atob(b64 + '==='.slice((b64.length + 3) % 4))));
    const o = JSON.parse(json);
    return { name: o.n, preGain: o.p, bands: o.b.map(([e, t, f, g, q]) => ({ enabled: !!e, type: SHORT[t] || 'PEAKING', frequency: f, gain: g, q })) };
  }

  /** Equalizer APO GraphicEQ line (127 points), handy for Wavelet / Peace. */
  function toGraphicEQ(profile) {
    const freqs = global.EQMath.logFreqs(127, 20, 20000);
    const resp = global.EQMath.totalResponse(profile.bands, freqs, profile.preGain);
    return 'GraphicEQ: ' + Array.from(freqs).map((f, i) => `${Math.round(f)} ${resp[i].toFixed(1)}`).join('; ') + '\r\n';
  }

  /** REW / CSV frequency response (for measurements overlay). */
  function parseMeasurement(text) {
    const pts = [];
    for (const line of text.split(/\r?\n/)) {
      if (/^\s*[*#;a-zA-Z]/.test(line)) continue;
      const parts = line.trim().split(/[\s,;\t]+/).map(Number);
      if (parts.length >= 2 && isFinite(parts[0]) && isFinite(parts[1]) && parts[0] > 0) pts.push([parts[0], parts[1]]);
    }
    if (pts.length < 5) throw new Error('Not enough data points');
    pts.sort((a, b) => a[0] - b[0]);
    return pts;
  }

  global.EQFormats = { parseAPO, toAPO, toJSON, parseJSON, parseAny, encodeShareCode, decodeShareCode, toGraphicEQ, parseMeasurement, normalize, flatBand };
})(window);
