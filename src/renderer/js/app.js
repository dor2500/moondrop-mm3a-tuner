(function () {
  'use strict';

  const { MM3A, HidTransport, MM3ADevice, selectBestCollection, hex, sleep } = window.MM3AProtocol;
  const { SimulatedTransport } = window.MM3ASimulator;

  const STORAGE = {
    prefs: 'mm3a.prefs.v1',
    customPresets: 'mm3a.customPresets.v1',
  };

  const SUPPORTED_PRODUCTS = [
    { brand: 'MOONDROP', name: 'MM3A', highlight: true, img: 'assets/mm3a.svg', tag: 'Target' },
    { brand: 'MOONDROP', name: 'Rays' },
    { brand: 'MOONDROP', name: 'AG Rays' },
    { brand: 'MOONDROP', name: 'FreeDSP Pro' },
    { brand: 'MOONDROP', name: 'FreeDSP Mini' },
    { brand: 'MOONDROP', name: 'DAWN PRO2' },
    { brand: 'MOONDROP', name: 'Marigold' },
    { brand: 'MOONDROP', name: 'Chu2 DSP' },
    { brand: 'MOONDROP', name: 'Old Fashioned' },
    { brand: 'MOONDROP', name: 'MOONRIVER 3' },
    { brand: 'MOONDROP', name: 'E.S. combo' },
    { brand: 'MOONDROP', name: 'DHA15' },
  ];

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const state = {
    prefs: loadJSON(STORAGE.prefs, { theme: 'dark', lang: 'en', accent: 'blue', autoApply: true }),
    customPresets: loadJSON(STORAGE.customPresets, []),
    device: null,
    isDemo: false,
    activeTab: 'official',
    eqIndex: 0,
    bands: defaultFlatBands(),
    preGain: 0,
    selectedBand: 0,
    measurement: null,
    history: [],
    future: [],
    abSlot: 'A',
    abBackup: null,
    liveTimer: null,
    calibBands: null,
  };

  let graph = null;
  const calibEngine = new window.CalibrationEngine();

  function loadJSON(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch (_) { return fallback; }
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  function defaultFlatBands() {
    return Array.from({ length: MM3A.peqCount }, (_, i) => window.EQFormats.flatBand(i));
  }

  const t = (path) => window.I18N.get(state.prefs.lang, path);

  /* ------------------------------------------------------------------ */
  /* Toast & Busy                                                       */
  /* ------------------------------------------------------------------ */
  function toast(msg, type = 'info') {
    const box = $('#toasts');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<svg class="i" viewBox="0 0 24 24">${
      type === 'success' ? '<polyline points="20 6 9 17 4 12"/>' :
      type === 'error' ? '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>' :
      '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>'
    }</svg><span></span>`;
    el.querySelector('span').textContent = msg;
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 220); }, 2800);
  }

  function setBusy(on, text = 'Syncing…', pct = null) {
    const el = $('#busy');
    el.hidden = !on;
    if (!on) return;
    $('#busy-text').textContent = text;
    const bar = $('#busy-bar');
    if (pct === null) { bar.hidden = true; }
    else { bar.hidden = false; bar.firstElementChild.style.width = `${Math.round(pct * 100)}%`; }
  }

  function flashSaved(id) {
    const el = $(`#${id}`);
    if (!el) return;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 1200);
  }

  /* ------------------------------------------------------------------ */
  /* HID Console Logging                                                */
  /* ------------------------------------------------------------------ */
  function logHid(kind, bytesOrMsg, ms) {
    const log = $('#console-log');
    if (!log) return;
    const row = document.createElement('div');
    row.className = kind.startsWith('rx') ? 'rx' : kind === 'tx' ? 'tx' : kind === 'err' ? 'err' : 'info';
    const ts = new Date().toLocaleTimeString('en-GB', { hour12: false });
    const body = typeof bytesOrMsg === 'string' ? bytesOrMsg : hex(bytesOrMsg);
    row.textContent = `[${ts}] ${kind.toUpperCase().padEnd(4)} ${body}${ms !== undefined ? ` (${ms}ms)` : ''}`;
    log.appendChild(row);
    if (log.children.length > 300) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
  }

  /* ------------------------------------------------------------------ */
  /* Preferences & i18n                                                 */
  /* ------------------------------------------------------------------ */
  function applyPrefs() {
    const { theme, lang, accent, autoApply } = state.prefs;
    document.documentElement.className = theme;
    const meta = window.I18N.langs.find((l) => l.code === lang) || window.I18N.langs[0];
    document.documentElement.lang = meta.code;
    document.documentElement.dir = meta.dir;
    document.body.className = `accent-${accent}` + (state.device ? ' app-connected' : '');
    $('#lang-label').textContent = meta.code.toUpperCase();
    $('#sw-auto-apply').checked = !!autoApply;

    $$('#seg-theme button').forEach((b) => b.classList.toggle('active', b.dataset.theme === theme));
    $$('#accent-swatches .swatch').forEach((s) => s.classList.toggle('active', s.dataset.accent === accent));
    $('#sel-lang').value = meta.code;

    $$('[data-i18n]').forEach((el) => {
      const val = t(el.dataset.i18n);
      if (typeof val === 'string') el.textContent = val;
    });
    $$('[data-i18n-ph]').forEach((el) => {
      const val = t(el.dataset.i18nPh);
      if (typeof val === 'string') el.placeholder = val;
    });

    renderProducts();
    renderOfficialPresets();
    renderCustomPresets();
    renderLibraryPresets();
    renderPeqTable();
    updateModeBadges();
    requestAnimationFrame(moveTabIndicator);
    if (graph) graph.draw();
  }

  /* ------------------------------------------------------------------ */
  /* Connection & Electron HID Picker                                   */
  /* ------------------------------------------------------------------ */
  function setStepper(stepIdx) {
    $$('#connect-stepper .step').forEach((el, i) => {
      el.classList.toggle('done', i < stepIdx);
      el.classList.toggle('active', i === stepIdx);
    });
  }

  function renderProducts() {
    const grid = $('#products-grid');
    if (!grid) return;
    grid.innerHTML = SUPPORTED_PRODUCTS.map((p) => `
      <div class="product ${p.highlight ? 'supported' : ''}">
        ${p.tag ? `<span class="badge primary tag">${p.tag}</span>` : ''}
        ${p.img ? `<img src="${p.img}" alt="${p.name}" />` : ''}
        <div class="muted">${p.brand}</div>
        <div>${p.name}</div>
      </div>
    `).join('');
  }

  if (window.electronAPI && window.electronAPI.onSelectHidDevice) {
    window.electronAPI.onSelectHidDevice((devices) => {
      const dlg = $('#dlg-hid-picker');
      const list = $('#hid-device-list');
      setStepper(1);
      if (!devices.length) {
        list.innerHTML = `<p class="muted">${t('connect.pickingEmpty')}</p>`;
      } else {
        // Prioritize MOONDROP (0x35d8) & MM3A (0x012e)
        const sorted = [...devices].sort((a, b) => {
          const score = (d) => (d.vendorId === MM3A.vendorId ? 10 : 0) + (d.productId === MM3A.productId ? 10 : 0);
          return score(b) - score(a);
        });
        list.innerHTML = sorted.map((d) => `
          <button data-id="${d.deviceId}">
            <img src="assets/mm3a.svg" alt="" style="width:42px;height:32px;object-fit:contain" />
            <div class="grow">
              <div style="font-weight:700">${d.productName}</div>
              <div class="muted mono" style="font-size:12px">VID:${d.vendorId.toString(16).padStart(4,'0').toUpperCase()} · PID:${d.productId.toString(16).padStart(4,'0').toUpperCase()}</div>
            </div>
            ${d.vendorId === MM3A.vendorId ? '<span class="badge primary">MOONDROP</span>' : ''}
          </button>
        `).join('');
        $$('button', list).forEach((btn) => {
          btn.onclick = () => {
            setStepper(2);
            dlg.close();
            window.electronAPI.sendSelectedHidDevice(btn.dataset.id);
          };
        });
      }
      dlg.showModal();
    });
  }

  async function connectRealDevice() {
    if (!navigator.hid) {
      toast('WebHID is unavailable in this environment', 'error');
      return;
    }
    try {
      setStepper(1);
      const picked = await navigator.hid.requestDevice({
        filters: [
          { vendorId: MM3A.vendorId, productId: MM3A.productId },
          { vendorId: MM3A.vendorId },
        ],
      });
      if (!picked || !picked.length) { setStepper(0); return; }

      setStepper(2);
      // Also inspect already-authorized collections for the exact 0x4B interface
      const all = await navigator.hid.getDevices();
      const matching = all.filter((d) => d.vendorId === picked[0].vendorId && d.productId === picked[0].productId);
      const best = selectBestCollection(matching.length ? matching : picked, MM3A.reportId);

      const transport = new HidTransport(best, MM3A.reportId, logHid);
      await transport.open();
      await sleep(MM3A.openSettleDelay);
      await attachTransport(transport, false);
    } catch (err) {
      setStepper(0);
      logHid('err', err.message || String(err));
      toast(err.message || 'Connection failed', 'error');
    }
  }

  async function connectDemoDevice() {
    const transport = new SimulatedTransport(logHid);
    await transport.open();
    await attachTransport(transport, true);
  }

  async function attachTransport(transport, isDemo) {
    setBusy(true, 'Reading MOONDROP MM3A…');
    try {
      const dev = new MM3ADevice(transport, MM3A);
      await dev.init();
      state.device = dev;
      state.isDemo = isDemo;
      setStepper(3);

      $('#view-connect').hidden = true;
      $('#view-workspace').hidden = false;
      $('#main-tabs').hidden = false;
      $('#btn-device-chip').hidden = false;
      $('#btn-toggle-panel').hidden = false;
      $('#btn-stash').hidden = false;
      document.body.classList.add('app-connected');

      $('#chip-name').textContent = isDemo ? 'MM3A (Demo)' : 'MM3A';
      $('#chip-sub').textContent = `FW ${dev.firmware || '?'}`;
      $('#chip-dot').className = `dot ${isDemo ? 'sim' : ''}`;
      $('#panel-dev-name').textContent = isDemo ? 'MOONDROP MM3A (Virtual)' : 'MOONDROP MM3A';
      $('#panel-conn-badge').textContent = isDemo ? 'Virtual Demo · Offline' : 'Connected · USB HID';
      $('#panel-conn-badge').className = `badge ${isDemo ? 'warning' : 'success'}`;
      $('#info-fw').textContent = dev.firmware || 'Unknown';

      const sku = await dev.readSkuSn().catch(() => null);
      $('#info-sn').textContent = sku ? sku.sn : '—';
      $('#info-date').textContent = sku?.fields?.productionDate || '—';

      await syncFromDevice();
      await loadHardwareControls();
      requestAnimationFrame(() => {
        if (!graph) initGraph();
        graph.resize();
        moveTabIndicator();
      });
      toast(isDemo ? 'Virtual MM3A connected' : 'MOONDROP MM3A connected', 'success');
    } catch (err) {
      logHid('err', err.message || String(err));
      toast(err.message || 'Failed to initialize device', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function disconnectDevice() {
    if (state.device) {
      await state.device.close().catch(() => {});
      state.device = null;
    }
    state.isDemo = false;
    setStepper(0);
    $('#view-connect').hidden = false;
    $('#view-workspace').hidden = true;
    $('#main-tabs').hidden = true;
    $('#btn-device-chip').hidden = true;
    $('#btn-toggle-panel').hidden = true;
    $('#btn-stash').hidden = true;
    document.body.classList.remove('app-connected');
  }

  /* ------------------------------------------------------------------ */
  /* Device Sync                                                        */
  /* ------------------------------------------------------------------ */
  async function syncFromDevice() {
    if (!state.device) return;
    setBusy(true, 'Reading EQ…', 0);
    try {
      const snap = await state.device.readSnapshot((i, n) => setBusy(true, `Reading Band ${i}/${n}`, i / n));
      state.eqIndex = snap.index ?? 0;
      state.preGain = snap.preGain ?? 0;
      state.bands = window.EQFormats.normalize(snap.bands || [], MM3A.peqCount);
      state.history = [];
      state.future = [];
      renderAllWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function loadHardwareControls() {
    if (!state.device) return;
    const d = state.device;
    const lr = await d.readLrChannelReverse().catch(() => false);
    $('#sw-lr').checked = !!lr;
    const sl = await d.readAutoSleep().catch(() => true);
    $('#sw-sleep').checked = !!sl;

    const ptBox = $('#prompt-tone-box');
    if (d.features.promptTone) {
      ptBox.hidden = false;
      const pt = await d.readPromptTone().catch(() => ({ enabled: true, volume: 60, conf: 0 }));
      $('#sw-prompt').checked = !!pt.enabled;
      $('#rng-prompt').value = pt.volume;
      $('#val-prompt').textContent = pt.volume;
    } else {
      ptBox.hidden = true;
    }

    // Extended FreeDSP / DAC controls (best-effort across all devices)
    const gg = await d.readGlobalGain().catch(() => 0);
    $('#rng-global-gain').value = gg;
    $('#val-global-gain').textContent = `${gg.toFixed(1)} dB`;
    const dg = await d.readDigitalGain().catch(() => 0);
    $('#rng-digital-gain').value = dg;
    $('#val-digital-gain').textContent = `${dg.toFixed(1)} dB`;
    $('#sw-digital-gain').checked = await d.readDigitalGainEnabled().catch(() => false);
    $('#sel-dac-filter').value = String(await d.readDacFilter().catch(() => 0));
    $('#sel-gain-level').value = String(await d.readGainLevel().catch(() => 1));
    $('#sw-led').checked = await d.readLedEnabled().catch(() => true);
  }

  function updateModeBadges() {
    const isPeq = state.eqIndex === MM3A.peqIndex;
    const preset = MM3A.presets.find((p) => p.index === state.eqIndex);
    const label = isPeq ? t('peq.peqActive') : `${t('peq.presetActive')}: ${preset ? t('presets.' + preset.key) : '#' + state.eqIndex}`;
    $('#mode-badge').textContent = label;
    $('#info-mode').textContent = isPeq ? 'Custom PEQ (63)' : `Preset #${state.eqIndex}`;
    $('#pregain-badge').textContent = `${t('peq.preGain')}: ${state.preGain.toFixed(1)} dB`;
    $('#pregain-slider').value = Math.max(-24, Math.min(12, state.preGain));
    $('#pregain-input').value = state.preGain.toFixed(1);

    // Peak & dB Boost sync
    const pk = window.EQMath.peakDb(state.bands, state.preGain);
    const pkBadge = $('#peak-badge');
    if (pkBadge) {
      pkBadge.textContent = pk > 0.2 ? `CLIP +${pk.toFixed(1)} dB` : `Peak: ${pk.toFixed(1)} dB`;
      pkBadge.className = `badge ${pk > 0.2 ? 'danger' : pk > -1.0 ? 'warning' : ''}`;
    }
    const bv = $('#boost-val'), bs = $('#boost-slider');
    if (bv && bs) {
      const clamped = Math.max(-12, Math.min(12, state.preGain));
      bs.value = clamped;
      bv.textContent = `${state.preGain >= 0 ? '+' : ''}${state.preGain.toFixed(1)} dB`;
    }
    const b0 = state.bands[0], b3 = state.bands[3], b7 = state.bands[7];
    if ($('#qt-bass') && b0) { $('#qt-bass').value = b0.gain; $('#qt-bass-val').textContent = `${b0.gain.toFixed(1)} dB`; }
    if ($('#qt-mids') && b3) { $('#qt-mids').value = b3.gain; $('#qt-mids-val').textContent = `${b3.gain.toFixed(1)} dB`; }
    if ($('#qt-treble') && b7) { $('#qt-treble').value = b7.gain; $('#qt-treble-val').textContent = `${b7.gain.toFixed(1)} dB`; }
  }

  function renderAllWorkspace() {
    updateModeBadges();
    renderOfficialPresets();
    renderPeqTable();
    if (graph) graph.setState({ bands: state.bands, preGain: state.preGain, selected: state.selectedBand, measurement: state.measurement });
  }

  /* ------------------------------------------------------------------ */
  /* Graph                                                              */
  /* ------------------------------------------------------------------ */
  function initGraph() {
    graph = new window.EQGraph($('#eq-canvas'), $('#graph-readout'), {
      onSelect: (idx) => { state.selectedBand = idx; renderPeqTable(); },
      onChange: (idx, patch, commitNow) => {
        if (!commitNow && !state._dragSnapshot) pushHistory();
        state._dragSnapshot = true;
        Object.assign(state.bands[idx], patch);
        state.eqIndex = MM3A.peqIndex;
        graph.setState({ bands: state.bands, preGain: state.preGain, selected: idx });
        renderPeqTable();
        updateModeBadges();
        if (commitNow) {
          state._dragSnapshot = false;
          scheduleLiveApply();
        }
      },
      onCommit: () => {
        state._dragSnapshot = false;
        scheduleLiveApply();
      },
      onToggle: (idx) => {
        pushHistory();
        state.bands[idx].enabled = !state.bands[idx].enabled;
        state.eqIndex = MM3A.peqIndex;
        renderAllWorkspace();
        scheduleLiveApply();
      },
    });
    graph.setState({ bands: state.bands, preGain: state.preGain, selected: state.selectedBand, measurement: state.measurement });
  }

  function scheduleLiveApply() {
    if (!state.prefs.autoApply || !state.device) return;
    clearTimeout(state.liveTimer);
    state.liveTimer = setTimeout(async () => {
      try {
        await state.device.setPEQMode(false);
        await state.device.writeBands(state.bands, false);
        await state.device.writePreGain(state.preGain, false);
      } catch (err) {
        logHid('err', err.message);
      }
    }, 180);
  }

  /* ------------------------------------------------------------------ */
  /* Undo / Redo & A/B                                                  */
  /* ------------------------------------------------------------------ */
  function snapshot() {
    return { preGain: state.preGain, bands: state.bands.map((b) => ({ ...b })) };
  }
  function pushHistory() {
    state.history.push(snapshot());
    if (state.history.length > 40) state.history.shift();
    state.future = [];
  }
  function undo() {
    if (!state.history.length) return;
    state.future.push(snapshot());
    const prev = state.history.pop();
    state.bands = prev.bands;
    state.preGain = prev.preGain;
    renderAllWorkspace();
    scheduleLiveApply();
  }
  function redo() {
    if (!state.future.length) return;
    state.history.push(snapshot());
    const next = state.future.pop();
    state.bands = next.bands;
    state.preGain = next.preGain;
    renderAllWorkspace();
    scheduleLiveApply();
  }

  /* ------------------------------------------------------------------ */
  /* SVG Thumbnail Helper for Presets                                   */
  /* ------------------------------------------------------------------ */
  function buildThumbSvg(bands, preGain = 0) {
    const freqs = window.EQMath.logFreqs(48, 20, 20000);
    const resp = window.EQMath.totalResponse(bands, freqs, preGain);
    const pts = resp.map((db, i) => {
      const x = (i / (resp.length - 1)) * 180;
      const y = 23 - Math.max(-18, Math.min(18, db)) * 1.1;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return `<svg class="thumb" viewBox="0 0 180 46" preserveAspectRatio="none">
      <line x1="0" y1="23" x2="180" y2="23" stroke="currentColor" stroke-opacity="0.15" stroke-dasharray="3 3"/>
      <polyline fill="none" stroke="var(--primary)" stroke-width="2" points="${pts}"/>
    </svg>`;
  }

  /* ------------------------------------------------------------------ */
  /* Presets Rendering                                                  */
  /* ------------------------------------------------------------------ */
  const PRESET_ICONS = {
    monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    movie: '<rect x="2" y="2" width="20" height="20" rx="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/>',
    game: '<line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><line x1="15" y1="13" x2="15.01" y2="13"/><line x1="18" y1="11" x2="18.01" y2="11"/><rect x="2" y="6" width="20" height="12" rx="4"/>',
  };

  function renderOfficialPresets() {
    const grid = $('#official-grid');
    if (!grid) return;
    grid.innerHTML = MM3A.presets.map((p) => {
      const active = state.eqIndex === p.index;
      return `
        <div class="preset-card ${active ? 'active' : ''}" data-index="${p.index}">
          <svg class="i check" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
          <div class="p-ico"><svg class="i" viewBox="0 0 24 24">${PRESET_ICONS[p.icon] || PRESET_ICONS.music}</svg></div>
          <h4>${t('presets.' + p.key)}</h4>
          <p>${t('presets.' + p.key + '-desc')}</p>
        </div>
      `;
    }).join('');
    $$('.preset-card', grid).forEach((card) => {
      card.onclick = async () => {
        if (!state.device) return;
        const idx = Number(card.dataset.index);
        setBusy(true, 'Switching preset…');
        try {
          await state.device.applyPreset(idx);
          state.eqIndex = idx;
          renderAllWorkspace();
          toast(`${t('presets.' + MM3A.presets[idx].key)} applied`, 'success');
        } catch (err) { toast(err.message, 'error'); }
        finally { setBusy(false); }
      };
    });
  }

  async function applyProfileToDevice(profile, persist = true) {
    pushHistory();
    state.bands = window.EQFormats.normalize(profile.bands, MM3A.peqCount);
    state.preGain = profile.preGain ?? window.EQMath.autoPreGain(state.bands);
    state.eqIndex = MM3A.peqIndex;
    renderAllWorkspace();
    if (!state.device) return;
    setBusy(true, persist ? 'Saving to MM3A Flash…' : 'Applying EQ…', 0);
    try {
      await state.device.applyCustomEQ({ bands: state.bands, preGain: state.preGain }, (i, n) => setBusy(true, `Writing Band ${i}/${n}`, i / n));
      toast(persist ? 'Applied & saved to MM3A Flash' : 'Applied to MM3A', 'success');
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  }

  function renderCustomPresets() {
    const grid = $('#custom-grid');
    if (!grid) return;
    if (!state.customPresets.length) {
      grid.innerHTML = `<div class="preset-card add" id="card-add-preset">
        <svg class="i" viewBox="0 0 24 24" style="width:28px;height:28px"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        <span>${t('presets.newPreset')}</span>
      </div>`;
      $('#card-add-preset').onclick = () => $('#dlg-save-preset').showModal();
      return;
    }
    grid.innerHTML = state.customPresets.map((p, idx) => `
      <div class="preset-card" data-cidx="${idx}">
        <h4>${escapeHtml(p.name)}</h4>
        <p>${escapeHtml(p.desc || '')}</p>
        ${buildThumbSvg(p.bands, p.preGain)}
        <div class="actions">
          <button class="btn primary sm" data-act="apply">${t('presets.apply')}</button>
          <button class="btn sm" data-act="export">${t('presets.export')}</button>
          <button class="btn danger sm" data-act="del">${t('presets.delete')}</button>
        </div>
      </div>
    `).join('');
    $$('.preset-card', grid).forEach((card) => {
      const idx = Number(card.dataset.cidx);
      const p = state.customPresets[idx];
      card.querySelector('[data-act="apply"]').onclick = (e) => { e.stopPropagation(); applyProfileToDevice(p, true); };
      card.querySelector('[data-act="export"]').onclick = (e) => { e.stopPropagation(); downloadText(`${p.name}.json`, window.EQFormats.toJSON(p)); };
      card.querySelector('[data-act="del"]').onclick = (e) => {
        e.stopPropagation();
        state.customPresets.splice(idx, 1);
        saveJSON(STORAGE.customPresets, state.customPresets);
        renderCustomPresets();
      };
    });
  }

  function renderLibraryPresets() {
    const grid = $('#library-grid');
    if (!grid) return;
    grid.innerHTML = window.EQPresets.LIBRARY.map((p) => {
      const bands = window.EQFormats.normalize(p.bands, MM3A.peqCount);
      const pg = window.EQMath.autoPreGain(bands);
      return `
        <div class="preset-card" data-lib="${p.id}">
          <h4>${t('libNames.' + p.id)}</h4>
          ${buildThumbSvg(bands, pg)}
          <div class="actions">
            <button class="btn sm" data-act="apply">${t('presets.apply')}</button>
          </div>
        </div>
      `;
    }).join('');
    $$('.preset-card', grid).forEach((card) => {
      const item = window.EQPresets.LIBRARY.find((x) => x.id === card.dataset.lib);
      card.onclick = () => {
        const bands = window.EQFormats.normalize(item.bands, MM3A.peqCount);
        applyProfileToDevice({ name: t('libNames.' + item.id), bands, preGain: window.EQMath.autoPreGain(bands) }, true);
      };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Parametric EQ Table                                                */
  /* ------------------------------------------------------------------ */
  function renderPeqTable() {
    const tbody = $('#peq-rows');
    if (!tbody) return;
    const filters = ['PEAKING', 'LOW_SHELF', 'HIGH_SHELF', 'LOW_PASS', 'HIGH_PASS', 'DISABLED'];
    tbody.innerHTML = state.bands.map((b, i) => {
      const col = window.BAND_COLORS[i % window.BAND_COLORS.length];
      const on = b.enabled !== false && b.type !== 'DISABLED';
      return `
        <tr data-band="${i}" class="${i === state.selectedBand ? 'selected' : ''} ${on ? '' : 'off'}">
          <td><div class="band-num" style="background:${col}">${i + 1}</div></td>
          <td><label class="switch"><input type="checkbox" data-f="enabled" ${on ? 'checked' : ''} /><span></span></label></td>
          <td>
            <select class="input" data-f="type">
              ${filters.map((ft) => `<option value="${ft}" ${b.type === ft ? 'selected' : ''}>${t('peq.filters.' + ft)}</option>`).join('')}
            </select>
          </td>
          <td>
            <div class="cell-slider">
              <input type="range" data-f="frequency" min="20" max="20000" step="1" value="${b.frequency}" />
              <input type="number" class="input" data-f="frequency" min="20" max="20000" step="1" value="${Math.round(b.frequency)}" />
            </div>
          </td>
          <td>
            <div class="cell-slider">
              <input type="range" data-f="gain" min="-18" max="12" step="0.1" value="${b.gain}" />
              <input type="number" class="input" data-f="gain" min="-18" max="12" step="0.1" value="${b.gain.toFixed(1)}" />
            </div>
          </td>
          <td>
            <div class="cell-slider">
              <input type="range" data-f="q" min="0.1" max="10" step="0.01" value="${b.q}" />
              <input type="number" class="input" data-f="q" min="0.1" max="10" step="0.01" value="${b.q.toFixed(2)}" />
            </div>
          </td>
        </tr>
      `;
    }).join('');

    $$('tr', tbody).forEach((tr) => {
      const idx = Number(tr.dataset.band);
      tr.addEventListener('click', () => {
        if (state.selectedBand !== idx) {
          state.selectedBand = idx;
          $$('tr', tbody).forEach((r, k) => r.classList.toggle('selected', k === idx));
          if (graph) graph.setState({ selected: idx });
        }
      });

      tr.addEventListener('input', (e) => {
        const f = e.target.dataset.f;
        if (!f) return;
        const b = state.bands[idx];
        if (f === 'enabled') {
          pushHistory();
          b.enabled = e.target.checked;
          if (b.enabled && b.type === 'DISABLED') b.type = 'PEAKING';
        } else if (f === 'type') {
          pushHistory();
          b.type = e.target.value;
          b.enabled = b.type !== 'DISABLED';
        } else {
          const val = parseFloat(e.target.value);
          if (!isFinite(val)) return;
          b[f] = val;
          // Sync sibling slider/number inside same cell
          const cell = e.target.closest('.cell-slider');
          if (cell) $$('input', cell).forEach((inp) => { if (inp !== e.target) inp.value = e.target.value; });
        }
        state.eqIndex = MM3A.peqIndex;
        updateModeBadges();
        if (graph) graph.setState({ bands: state.bands, preGain: state.preGain, selected: idx });
        scheduleLiveApply();
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Tabs                                                               */
  /* ------------------------------------------------------------------ */
  function switchTab(tab) {
    state.activeTab = tab;
    $$('#main-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    ['official', 'custom', 'advanced', 'configs', 'audiotest'].forEach((k) => {
      const el = $(`#tab-${k}`);
      if (el) el.hidden = k !== tab;
    });
    moveTabIndicator();
  }

  function moveTabIndicator() {
    const active = $('#main-tabs button.active');
    const ind = $('#tab-indicator');
    if (!active || !ind) return;
    ind.style.left = active.offsetLeft + 'px';
    ind.style.width = active.offsetWidth + 'px';
  }

  /* ------------------------------------------------------------------ */
  /* Helpers                                                            */
  /* ------------------------------------------------------------------ */
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function downloadText(filename, content) {
    if (window.electronAPI && window.electronAPI.saveFile) {
      const res = await window.electronAPI.saveFile({ defaultName: filename, content });
      if (!res.canceled) toast(`Saved ${filename}`, 'success');
      return;
    }
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /* ------------------------------------------------------------------ */
  /* Event Wiring                                                       */
  /* ------------------------------------------------------------------ */
  function wireEvents() {
    // Populate language select
    $('#sel-lang').innerHTML = window.I18N.langs.map((l) => `<option value="${l.code}">${l.name}</option>`).join('');

    $('#btn-connect').onclick = connectRealDevice;
    $('#btn-demo').onclick = connectDemoDevice;
    $('#btn-disconnect').onclick = disconnectDevice;
    $('#btn-device-chip').onclick = () => $('.control-panel').scrollIntoView({ behavior: 'smooth' });

    $('#btn-hid-cancel').onclick = $('#btn-hid-cancel-foot').onclick = () => {
      $('#dlg-hid-picker').close();
      setStepper(0);
      if (window.electronAPI) window.electronAPI.sendSelectedHidDevice('');
    };

    $('#btn-theme').onclick = () => {
      state.prefs.theme = state.prefs.theme === 'dark' ? 'light' : 'dark';
      saveJSON(STORAGE.prefs, state.prefs);
      applyPrefs();
    };
    $('#btn-lang').onclick = () => {
      const list = window.I18N.langs.map((l) => l.code);
      const next = list[(list.indexOf(state.prefs.lang) + 1) % list.length];
      state.prefs.lang = next;
      saveJSON(STORAGE.prefs, state.prefs);
      applyPrefs();
    };
    $('#btn-settings').onclick = () => $('#dlg-settings').showModal();
    $('#btn-toggle-panel').onclick = () => $('.workspace').classList.toggle('panel-collapsed');

    $$('#seg-theme button').forEach((b) => {
      b.onclick = () => { state.prefs.theme = b.dataset.theme; saveJSON(STORAGE.prefs, state.prefs); applyPrefs(); };
    });
    $('#sel-lang').onchange = (e) => { state.prefs.lang = e.target.value; saveJSON(STORAGE.prefs, state.prefs); applyPrefs(); };
    $$('#accent-swatches .swatch').forEach((s) => {
      s.onclick = () => { state.prefs.accent = s.dataset.accent; saveJSON(STORAGE.prefs, state.prefs); applyPrefs(); };
    });
    $('#sw-auto-apply').onchange = (e) => { state.prefs.autoApply = e.target.checked; saveJSON(STORAGE.prefs, state.prefs); };
    $('#btn-devtools').onclick = () => window.electronAPI && window.electronAPI.openDevTools();

    // Tabs
    $$('#main-tabs button').forEach((b) => { b.onclick = () => switchTab(b.dataset.tab); });

    // PEQ Toolbar
    $('#btn-undo').onclick = undo;
    $('#btn-redo').onclick = redo;
    $('#btn-read-device').onclick = syncFromDevice;
    $('#btn-reset-flat').onclick = () => {
      pushHistory();
      state.bands = defaultFlatBands();
      state.preGain = 0;
      state.eqIndex = MM3A.peqIndex;
      renderAllWorkspace();
      scheduleLiveApply();
    };
    $('#btn-apply-ram').onclick = async () => {
      if (!state.device) return;
      setBusy(true, 'Applying to MM3A…');
      try {
        await state.device.setPEQMode(false);
        await state.device.writePreGain(MM3A.preGainMin, false);
        await state.device.writeBands(state.bands, false);
        await state.device.writePreGain(state.preGain, false);
        toast('Applied to MM3A (RAM)', 'success');
      } catch (err) { toast(err.message, 'error'); }
      finally { setBusy(false); }
    };
    $('#btn-save-flash').onclick = () => applyProfileToDevice({ bands: state.bands, preGain: state.preGain }, true);

    $('#btn-ab').onclick = () => {
      const cur = snapshot();
      if (!state.abBackup) state.abBackup = { preGain: 0, bands: defaultFlatBands() };
      const next = state.abBackup;
      state.abBackup = cur;
      state.abSlot = state.abSlot === 'A' ? 'B' : 'A';
      $('#ab-label').textContent = state.abSlot;
      state.bands = next.bands;
      state.preGain = next.preGain;
      renderAllWorkspace();
      scheduleLiveApply();
    };

    // Pre-gain & Master dB Boost
    const onPreGain = (v) => {
      state.preGain = Math.max(-128, Math.min(12, parseFloat(v) || 0));
      updateModeBadges();
      if (graph) graph.setState({ preGain: state.preGain });
      scheduleLiveApply();
    };
    $('#pregain-slider').oninput = (e) => onPreGain(e.target.value);
    $('#pregain-input').onchange = (e) => onPreGain(e.target.value);
    $('#btn-auto-pregain').onclick = () => {
      pushHistory();
      onPreGain(window.EQMath.autoPreGain(state.bands));
    };

    $('#boost-slider').oninput = (e) => onPreGain(e.target.value);
    $$('[data-boost]').forEach((btn) => {
      btn.onclick = () => { pushHistory(); onPreGain(parseFloat(btn.dataset.boost)); };
    });

    // Quick Tone Sliders (Band 1 = Bass, Band 4 = Mids, Band 8 = Treble)
    const setQuickBand = (idx, type, freq, q, gain) => {
      const b = state.bands[idx];
      if (!b) return;
      b.enabled = true;
      b.type = type;
      b.frequency = freq;
      b.q = q;
      b.gain = parseFloat(gain) || 0;
      state.eqIndex = MM3A.peqIndex;
      renderAllWorkspace();
      scheduleLiveApply();
    };
    $('#qt-bass').oninput = (e) => setQuickBand(0, 'LOW_SHELF', 90, 0.7, e.target.value);
    $('#qt-mids').oninput = (e) => setQuickBand(3, 'PEAKING', 1500, 1.0, e.target.value);
    $('#qt-treble').oninput = (e) => setQuickBand(7, 'HIGH_SHELF', 8000, 0.7, e.target.value);

    // Target Curve overlay
    $('#sel-target').onchange = (e) => {
      const curve = window.EQMath.TARGET_CURVES[e.target.value] || null;
      if (graph) graph.setState({ targetCurve: curve });
    };

    // Audio Test & Tone Generator
    let testCh = 'both';
    $$('#seg-test-ch button').forEach((b) => {
      b.onclick = () => {
        testCh = b.dataset.ch;
        $$('#seg-test-ch button').forEach((x) => x.classList.toggle('active', x === b));
      };
    });
    const getTestVol = () => Number($('#test-vol').value) / 100;
    $('#test-freq').oninput = (e) => {
      const f = Number(e.target.value);
      $('#test-freq-val').textContent = f >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${f} Hz`;
    };
    $$('[data-tf]').forEach((b) => {
      b.onclick = () => {
        $('#test-freq').value = b.dataset.tf;
        $('#test-freq').dispatchEvent(new Event('input'));
        calibEngine.playTone(Number(b.dataset.tf), testCh, getTestVol());
      };
    });
    $('#test-vol').oninput = (e) => { $('#test-vol-val').textContent = `${e.target.value}%`; };
    $('#btn-test-sine').onclick = () => calibEngine.playTone(Number($('#test-freq').value), testCh, getTestVol());
    $('#btn-test-pink').onclick = () => calibEngine.playPinkNoise(30, testCh, getTestVol());
    $('#btn-test-white').onclick = () => calibEngine.playWhiteNoise(testCh, getTestVol());
    $('#btn-test-sweep').onclick = () => calibEngine.playSweep(4);
    $('#btn-test-stop').onclick = () => calibEngine.stopAudio();

    // Full Workspace Backup & Restore
    $('#btn-backup-export').onclick = () => {
      const payload = { format: 'mm3a-backup', version: 1, prefs: state.prefs, customPresets: state.customPresets };
      downloadText('MM3A-Tuner-Backup.json', JSON.stringify(payload, null, 2));
    };
    $('#btn-backup-import').onclick = () => $('#backup-file').click();
    $('#backup-file').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (Array.isArray(data.customPresets)) {
          state.customPresets = data.customPresets;
          saveJSON(STORAGE.customPresets, state.customPresets);
        }
        if (data.prefs) {
          state.prefs = { ...state.prefs, ...data.prefs };
          saveJSON(STORAGE.prefs, state.prefs);
        }
        applyPrefs();
        toast('Backup restored successfully', 'success');
      } catch (err) { toast('Invalid backup file', 'error'); }
    };

    // Save custom preset
    $('#btn-save-preset').onclick = () => {
      $('#preset-name-input').value = '';
      $('#preset-desc-input').value = '';
      $('#dlg-save-preset').showModal();
    };
    $('#btn-confirm-save-preset').onclick = () => {
      const name = $('#preset-name-input').value.trim() || `MM3A Preset ${state.customPresets.length + 1}`;
      const desc = $('#preset-desc-input').value.trim();
      state.customPresets.unshift({ name, desc, preGain: state.preGain, bands: state.bands.map((b) => ({ ...b })) });
      saveJSON(STORAGE.customPresets, state.customPresets);
      $('#dlg-save-preset').close();
      renderCustomPresets();
      toast(`Saved "${name}"`, 'success');
    };

    // Import / Export
    const drop = $('#import-drop');
    drop.onclick = () => $('#import-file').click();
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = async (e) => {
      e.preventDefault();
      drop.classList.remove('over');
      const f = e.dataTransfer.files[0];
      if (f) $('#import-text').value = await f.text();
    };
    $('#import-file').onchange = async (e) => {
      const f = e.target.files[0];
      if (f) $('#import-text').value = await f.text();
    };

    const doImport = (apply) => {
      try {
        const parsed = window.EQFormats.parseAny($('#import-text').value);
        if (apply) applyProfileToDevice(parsed, true);
        else {
          pushHistory();
          state.bands = window.EQFormats.normalize(parsed.bands, MM3A.peqCount);
          state.preGain = parsed.preGain ?? window.EQMath.autoPreGain(state.bands);
          state.eqIndex = MM3A.peqIndex;
          renderAllWorkspace();
          switchTab('advanced');
          toast('Profile loaded into editor', 'success');
        }
      } catch (err) { toast(err.message || 'Invalid EQ format', 'error'); }
    };
    $('#btn-import-preview').onclick = () => doImport(false);
    $('#btn-import-apply').onclick = () => doImport(true);

    $('#btn-export-apo').onclick = () => downloadText('MM3A-ParametricEQ.txt', window.EQFormats.toAPO({ preGain: state.preGain, bands: state.bands }));
    $('#btn-export-graphic').onclick = () => downloadText('MM3A-GraphicEQ.txt', window.EQFormats.toGraphicEQ({ preGain: state.preGain, bands: state.bands }));
    $('#btn-export-json').onclick = () => downloadText('MM3A-Profile.json', window.EQFormats.toJSON({ name: 'MM3A Custom', preGain: state.preGain, bands: state.bands }));
    $('#btn-copy-share').onclick = async () => {
      const code = window.EQFormats.encodeShareCode({ name: 'MM3A', preGain: state.preGain, bands: state.bands });
      await navigator.clipboard.writeText(code);
      toast('Share code copied to clipboard', 'success');
    };

    // Measurement overlay
    $('#btn-load-measure').onclick = () => $('#measure-file').click();
    $('#measure-file').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        state.measurement = window.EQFormats.parseMeasurement(await f.text());
        if (graph) graph.setState({ measurement: state.measurement });
        toast('Measurement overlay loaded', 'success');
      } catch (err) { toast(err.message, 'error'); }
    };
    $('#btn-clear-measure').onclick = () => {
      state.measurement = null;
      if (graph) graph.setState({ measurement: null });
    };

    // Hardware Controls in Side Panel
    $('#sw-lr').onchange = async (e) => {
      if (!state.device) return;
      await state.device.writeLrChannelReverse(e.target.checked);
      flashSaved('saved-lr');
    };
    $('#sw-sleep').onchange = async (e) => {
      if (!state.device) return;
      await state.device.writeAutoSleep(e.target.checked);
      flashSaved('saved-sleep');
    };
    const writePrompt = async () => {
      if (!state.device) return;
      await state.device.writePromptTone({ enabled: $('#sw-prompt').checked, volume: Number($('#rng-prompt').value), conf: 0 });
      flashSaved('saved-prompt');
    };
    $('#sw-prompt').onchange = writePrompt;
    $('#rng-prompt').oninput = (e) => { $('#val-prompt').textContent = e.target.value; };
    $('#rng-prompt').onchange = writePrompt;

    $('#btn-factory-reset').onclick = async () => {
      if (!state.device) return;
      if (!confirm('Erase all saved PEQ & offset data in MM3A flash memory?')) return;
      setBusy(true, 'Erasing flash…');
      try {
        await state.device.factoryReset();
        await syncFromDevice();
        await loadHardwareControls();
        toast('MM3A flash reset to factory defaults', 'success');
      } finally { setBusy(false); }
    };

    // Stash EQ
    const stashSlots = loadJSON('mm3a.stash.v1', []);
    const renderStash = () => {
      const list = $('#stash-list');
      if (!list) return;
      if (!stashSlots.length) { list.innerHTML = '<p class="muted">No stashed curves yet.</p>'; return; }
      list.innerHTML = stashSlots.map((s, i) => `
        <div class="setting">
          <div class="label"><span>${escapeHtml(s.name)}</span><small>${s.time} · Pre-Gain ${s.preGain.toFixed(1)} dB</small></div>
          <button class="btn sm primary" data-st-apply="${i}">Load</button>
          <button class="btn sm danger" data-st-del="${i}">✕</button>
        </div>
      `).join('');
      $$('[data-st-apply]', list).forEach((b) => b.onclick = () => {
        const s = stashSlots[Number(b.dataset.stApply)];
        applyProfileToDevice(s, false);
        $('#dlg-stash').close();
      });
      $$('[data-st-del]', list).forEach((b) => b.onclick = () => {
        stashSlots.splice(Number(b.dataset.stDel), 1);
        saveJSON('mm3a.stash.v1', stashSlots);
        renderStash();
      });
    };
    $('#btn-stash').onclick = () => { renderStash(); $('#dlg-stash').showModal(); };
    $('#btn-stash-add').onclick = () => {
      stashSlots.unshift({ name: `Stash #${stashSlots.length + 1}`, time: new Date().toLocaleTimeString(), preGain: state.preGain, bands: state.bands.map((b) => ({ ...b })) });
      if (stashSlots.length > 8) stashSlots.pop();
      saveJSON('mm3a.stash.v1', stashSlots);
      renderStash();
    };

    // Help & AutoEQ
    $('#btn-help').onclick = () => $('#dlg-help').showModal();
    $('#btn-open-autoeq').onclick = () => {
      $('#autoeq-status').textContent = state.measurement ? `Measurement ready (${state.measurement.length} pts).` : 'No REW measurement loaded — will fit directly to target curve from flat.';
      $('#dlg-autoeq').showModal();
    };
    $('#btn-run-autoeq').onclick = () => {
      const target = window.EQMath.TARGET_CURVES[$('#autoeq-target').value] || window.EQMath.TARGET_CURVES.harman;
      const meas = state.measurement || [[20, 0], [20000, 0]];
      const res = window.EQMath.solveAutoEQ(meas, target, MM3A.peqCount);
      $('#dlg-autoeq').close();
      applyProfileToDevice({ name: 'AutoEQ Match', bands: res.bands, preGain: res.preGain }, false);
      switchTab('advanced');
      toast('AutoEQ 8-band fit loaded into PEQ!', 'success');
    };

    // Extended Hardware Controls
    $('#rng-global-gain').oninput = (e) => { $('#val-global-gain').textContent = `${parseFloat(e.target.value).toFixed(1)} dB`; };
    $('#rng-global-gain').onchange = async (e) => { if (state.device) await state.device.writeGlobalGain(parseFloat(e.target.value), true).catch((err) => toast(err.message, 'error')); };
    $('#rng-digital-gain').oninput = (e) => { $('#val-digital-gain').textContent = `${parseFloat(e.target.value).toFixed(1)} dB`; };
    $('#rng-digital-gain').onchange = async (e) => { if (state.device) await state.device.writeDigitalGain(parseFloat(e.target.value)).catch((err) => toast(err.message, 'error')); };
    $('#sw-digital-gain').onchange = async (e) => { if (state.device) await state.device.writeDigitalGainEnabled(e.target.checked).catch((err) => toast(err.message, 'error')); };
    $('#sel-dac-filter').onchange = async (e) => { if (state.device) await state.device.writeDacFilter(Number(e.target.value)).catch((err) => toast(err.message, 'error')); };
    $('#sel-gain-level').onchange = async (e) => { if (state.device) await state.device.writeGainLevel(Number(e.target.value)).catch((err) => toast(err.message, 'error')); };
    $('#sw-led').onchange = async (e) => { if (state.device) await state.device.writeLedEnabled(e.target.checked).catch((err) => toast(err.message, 'error')); };

    // Protocol Test buttons in HID Console
    $('#btn-proto-fw').onclick = async () => { if (state.device) logHid('info', 'FW = ' + await state.device.readFirmwareVersion().catch((e) => e.message)); };
    $('#btn-proto-sn').onclick = async () => { if (state.device) logHid('info', 'SKU/SN = ' + JSON.stringify(await state.device.readSkuSn().catch((e) => e.message))); };
    $('#btn-proto-eq').onclick = async () => { if (state.device) logHid('info', 'Active EQ Slot = ' + await state.device.readEQIndex().catch((e) => e.message)); };
    $('#btn-proto-ping').onclick = async () => {
      if (!state.device) return;
      const t0 = performance.now();
      for (let i = 0; i < 10; i++) await state.device.readEQIndex();
      const dt = (performance.now() - t0).toFixed(1);
      logHid('info', `Stability Ping 10x OK in ${dt}ms (${(dt / 10).toFixed(1)}ms avg)`);
    };

    // HID Console
    $('#btn-open-console').onclick = () => $('#console-drawer').classList.add('open');
    $('#btn-console-close').onclick = () => $('#console-drawer').classList.remove('open');
    $('#btn-console-clear').onclick = () => { $('#console-log').innerHTML = ''; };
    $('#btn-console-send').onclick = async () => {
      if (!state.device) return;
      const bytes = $('#console-input').value.trim().split(/[\s,]+/).filter(Boolean).map((x) => parseInt(x, 16));
      if (!bytes.length || bytes.some(Number.isNaN)) { toast('Invalid hex bytes', 'error'); return; }
      try { await state.device.raw(bytes, bytes[0] === 0x80); } catch (err) { logHid('err', err.message); }
    };

    // Calibration Modal
    $('#btn-open-calib').onclick = async () => {
      $('#dlg-calib').showModal();
      const mics = await calibEngine.listMics();
      $('#calib-mic-select').innerHTML = mics.length
        ? mics.map((m) => `<option value="${m.deviceId}">${m.label || 'Microphone'}</option>`).join('')
        : '<option value="">Default Microphone</option>';
    };
    $('#btn-calib-noise').onclick = () => calibEngine.playPinkNoise(10);
    $('#btn-calib-sweep').onclick = () => calibEngine.playSweep(4);
    $('#btn-calib-stop').onclick = () => calibEngine.stopAudio();
    $('#btn-calib-measure').onclick = async () => {
      try {
        $('#calib-result').textContent = 'Measuring room response (3 seconds)…';
        const res = await calibEngine.measureRoom($('#calib-mic-select').value, (lvl) => {
          $('#calib-meter').style.width = `${lvl}%`;
        });
        state.measurement = res.curvePts;
        state.calibBands = res.bands;
        if (graph) graph.setState({ measurement: state.measurement });
        $('#btn-calib-apply').disabled = false;
        $('#calib-result').textContent = 'Measurement complete! Curve overlaid on graph. Click "Apply Correction to PEQ" to load corrective filters.';
      } catch (err) {
        $('#calib-result').textContent = 'Microphone error: ' + err.message;
      }
    };
    $('#btn-calib-apply').onclick = () => {
      if (!state.calibBands) return;
      $('#dlg-calib').close();
      applyProfileToDevice({ name: 'Room Calibration', bands: state.calibBands, preGain: window.EQMath.autoPreGain(state.calibBands) }, false);
      switchTab('advanced');
    };

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      if (e.ctrlKey && e.key.toLowerCase() === 's' && state.device) { e.preventDefault(); $('#btn-save-flash').click(); }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Bootstrap                                                          */
  /* ------------------------------------------------------------------ */
  window.addEventListener('DOMContentLoaded', async () => {
    wireEvents();
    applyPrefs();

    const params = new URLSearchParams(location.search);
    if (params.get('lang')) { state.prefs.lang = params.get('lang'); applyPrefs(); }
    if (params.get('theme')) { state.prefs.theme = params.get('theme'); applyPrefs(); }

    if (params.get('demo') === '1') {
      await connectDemoDevice();
      if (params.get('tab')) switchTab(params.get('tab'));
      $('#splash').remove();
    } else {
      setTimeout(() => {
        const sp = $('#splash');
        if (sp) { sp.classList.add('hide'); setTimeout(() => sp.remove(), 420); }
      }, 450);
    }
  });
})();
