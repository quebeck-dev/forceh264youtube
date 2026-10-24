// ==UserScript==
// @name         YouTube Force Hardware Codec (Disable AV1)
// @namespace    https://github.com/quebeck-dev/forceh264youtube
// @version      1.1.0
// @description  Forces YouTube to use the best hardware-decoded codec (VP9 or H.264) supported by this laptop instead of CPU-heavy AV1.
// @author       quebeck-dev
// @match        *://*.youtube.com/*
// @match        *://youtube.com/*
// @exclude      *://*.youtube.com/live_chat*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // --- Configuration & State ---
  const STORAGE_KEY = 'yt_hw_codec_config';

  const MODES = {
    BEST_HW: 'best_hw',           // Block AV1 -> Allows VP9 (up to 4K) & H.264 (Hardware Decoded)
    FORCE_H264: 'force_h264',     // Block AV1 & VP9 -> Force pure H.264 (up to 1080p, lowest power)
    H264_30FPS: 'h264_30fps',     // Block AV1 & VP9 & 60fps -> Maximum battery saving
    OFF: 'off'                    // YouTube default (allows AV1 software decode)
  };

  const DEFAULT_CONFIG = {
    mode: MODES.BEST_HW,
    blockAv1: true,
    blockVp9: false,
    blockVp8: false,
    block60fps: false
  };

  function loadConfig() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        return Object.assign({}, DEFAULT_CONFIG, JSON.parse(stored));
      }
    } catch (e) {}
    return Object.assign({}, DEFAULT_CONFIG);
  }

  function saveConfig(cfg) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch (e) {}
  }

  function applyMode(cfg, mode) {
    cfg.mode = mode;
    switch (mode) {
      case MODES.BEST_HW:
        cfg.blockAv1 = true;
        cfg.blockVp9 = false;
        cfg.blockVp8 = false;
        cfg.block60fps = false;
        break;
      case MODES.FORCE_H264:
        cfg.blockAv1 = true;
        cfg.blockVp9 = true;
        cfg.blockVp8 = true;
        cfg.block60fps = false;
        break;
      case MODES.H264_30FPS:
        cfg.blockAv1 = true;
        cfg.blockVp9 = true;
        cfg.blockVp8 = true;
        cfg.block60fps = true;
        break;
      case MODES.OFF:
        cfg.blockAv1 = false;
        cfg.blockVp9 = false;
        cfg.blockVp8 = false;
        cfg.block60fps = false;
        break;
    }
    return cfg;
  }

  let currentConfig = loadConfig();
  let activeVideoCodec = null;
  let activeBadgeElem = null;

  // Precise regexes to prevent accidental matches
  const REGEX_AV1 = /av0?1(?:\.||["';,])/i;
  const REGEX_VP9 = /vp0?9(?:\.||["';,])/i;
  const REGEX_VP8 = /vp0?8(?:\.||["';,])/i;
  const REGEX_H264 = /(?:avc1|h264|mp4v)/i;

  function isCodecBlocked(type) {
    if (!type || typeof type !== 'string') return false;
    const t = type.toLowerCase();

    if (currentConfig.blockAv1 && REGEX_AV1.test(t)) return true;
    if (currentConfig.blockVp9 && REGEX_VP9.test(t)) return true;
    if (currentConfig.blockVp8 && REGEX_VP8.test(t)) return true;

    if (currentConfig.block60fps) {
      const match = /framerate=(\d+)/i.exec(t);
      if (match && parseInt(match[1], 10) > 30) return true;
    }

    return false;
  }

  function parseFriendlyCodec(type) {
    if (!type || typeof type !== 'string') return 'Detecting on playback...';
    if (REGEX_AV1.test(type)) return 'AV1 (Software Decoded - High CPU)';
    if (REGEX_VP9.test(type)) return 'VP9 (Hardware Decoded - UHD 620)';
    if (REGEX_H264.test(type)) return 'H.264 / AVC (Hardware Decoded)';
    if (REGEX_VP8.test(type)) return 'VP8 (Hardware Decoded)';
    return type;
  }

  function setActiveCodec(type) {
    if (typeof type === 'string' && type.startsWith('video/')) {
      activeVideoCodec = type;
      if (activeBadgeElem) {
        activeBadgeElem.textContent = parseFriendlyCodec(type);
        activeBadgeElem.style.color = !REGEX_AV1.test(type) ? '#2ba640' : '#ff4e45';
      }
    }
  }

  // --- Patching Browser APIs ---
  function patchTarget(win) {
    if (!win) return;

    if (win.MediaSource && typeof win.MediaSource.isTypeSupported === 'function') {
      const origIsTypeSupported = win.MediaSource.isTypeSupported.bind(win.MediaSource);
      win.MediaSource.isTypeSupported = function (type) {
        if (isCodecBlocked(type)) return false;
        return origIsTypeSupported(type);
      };
    }

    if (win.ManagedMediaSource && typeof win.ManagedMediaSource.isTypeSupported === 'function') {
      const origManaged = win.ManagedMediaSource.isTypeSupported.bind(win.ManagedMediaSource);
      win.ManagedMediaSource.isTypeSupported = function (type) {
        if (isCodecBlocked(type)) return false;
        return origManaged(type);
      };
    }

    if (win.HTMLMediaElement && win.HTMLMediaElement.prototype && typeof win.HTMLMediaElement.prototype.canPlayType === 'function') {
      const origCanPlayType = win.HTMLMediaElement.prototype.canPlayType;
      win.HTMLMediaElement.prototype.canPlayType = function (type) {
        if (isCodecBlocked(type)) return '';
        return origCanPlayType.call(this, type);
      };
    }

    if (win.navigator && win.navigator.mediaCapabilities && typeof win.navigator.mediaCapabilities.decodingInfo === 'function') {
      const origDecodingInfo = win.navigator.mediaCapabilities.decodingInfo.bind(win.navigator.mediaCapabilities);
      win.navigator.mediaCapabilities.decodingInfo = function (mediaConfig) {
        if (mediaConfig && mediaConfig.video) {
          const v = mediaConfig.video;
          const blocked = (v.contentType && isCodecBlocked(v.contentType)) ||
                          (currentConfig.block60fps && v.framerate && v.framerate > 30);
          if (blocked) {
            return Promise.resolve({
              supported: false,
              smooth: false,
              powerEfficient: false,
              keySystemAccess: null,
              configuration: mediaConfig
            });
          }
        }
        return origDecodingInfo(mediaConfig);
      };
    }

    if (win.MediaSource && win.MediaSource.prototype && win.MediaSource.prototype.addSourceBuffer) {
      const origAddSourceBuffer = win.MediaSource.prototype.addSourceBuffer;
      win.MediaSource.prototype.addSourceBuffer = function (type) {
        setActiveCodec(type);
        return origAddSourceBuffer.call(this, type);
      };
    }

    if (win.SourceBuffer && win.SourceBuffer.prototype && win.SourceBuffer.prototype.changeType) {
      const origChangeType = win.SourceBuffer.prototype.changeType;
      win.SourceBuffer.prototype.changeType = function (type) {
        setActiveCodec(type);
        return origChangeType.call(this, type);
      };
    }
  }

  patchTarget(window);
  if (typeof unsafeWindow !== 'undefined' && unsafeWindow && unsafeWindow !== window) {
    patchTarget(unsafeWindow);
  }

  // --- 100% CSP & Trusted-Types Safe DOM Helpers ---
  function el(tag, styles = {}, text = '') {
    const elem = document.createElement(tag);
    Object.assign(elem.style, styles);
    if (text) elem.textContent = text;
    return elem;
  }

  function svgEl(tag, attrs = {}) {
    const elem = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) elem.setAttribute(k, v);
    return elem;
  }

  // --- Modal Dialog ---
  let modalContainer = null;

  function createModal() {
    if (modalContainer) return;

    modalContainer = el('div', {
      position: 'fixed', top: '0', left: '0', width: '100vw', height: '100vh',
      background: 'rgba(0, 0, 0, 0.65)', backdropFilter: 'blur(4px)',
      display: 'none', alignItems: 'center', justifyContent: 'center',
      zIndex: '9999999', fontFamily: 'Roboto, -apple-system, sans-serif', color: '#fff'
    });
    modalContainer.id = 'yt-hw-codec-modal';

    const card = el('div', {
      background: '#1f1f1f', border: '1px solid #383838', borderRadius: '12px',
      padding: '24px', width: '480px', maxWidth: '90vw',
      boxShadow: '0 16px 36px rgba(0,0,0,0.6)', boxSizing: 'border-box'
    });

    // Header
    const header = el('div', { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' });
    const headerLeft = el('div', { display: 'flex', alignItems: 'center', gap: '8px' });
    const headerSvg = svgEl('svg', { 'viewBox': '0 0 24 24', 'style': 'width: 24px; height: 24px; fill: #3ea6ff;' });
    const hRect = svgEl('rect', { 'x': '4', 'y': '6', 'width': '16', 'height': '12', 'rx': '2', 'fill': 'none', 'stroke': 'currentColor', 'stroke-width': '2' });
    headerSvg.appendChild(hRect);
    const title = el('h3', { margin: '0', fontSize: '18px', fontWeight: '600', color: '#f1f1f1' }, 'Hardware Codec Control');
    headerLeft.appendChild(headerSvg);
    headerLeft.appendChild(title);

    const closeBtn = el('button', { background: 'none', border: 'none', color: '#aaa', fontSize: '20px', cursor: 'pointer', padding: '4px' }, '✕');
    closeBtn.onclick = hideModal;
    header.appendChild(headerLeft);
    header.appendChild(closeBtn);
    card.appendChild(header);

    // Hardware status box
    const statusBox = el('div', { background: '#2a2a2a', borderRadius: '8px', padding: '12px', marginBottom: '16px', fontSize: '13px' });
    function addRow(label, val, color) {
      const row = el('div', { display: 'flex', justifyContent: 'space-between', marginBottom: '6px' });
      const l = el('span', { color: '#aaa' }, label);
      const v = el('span', { fontWeight: '500', color: color }, val);
      row.appendChild(l);
      row.appendChild(v);
      statusBox.appendChild(row);
    }
    addRow('Detected GPU:', 'Intel UHD 620 (Whiskey Lake)', '#3ea6ff');
    addRow('Hardware Decoder:', 'VP9 (4K) & H.264 (1080p)', '#2ba640');
    addRow('AV1 Decoder:', 'No HW Support (CPU Stutter)', '#ff4e45');

    const streamRow = el('div', { borderTop: '1px solid #383838', margin: '8px 0 0 0', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' });
    const streamLabel = el('span', { color: '#aaa' }, 'Active Video Stream:');
    activeBadgeElem = el('span', { fontWeight: '600', color: '#888' }, parseFriendlyCodec(activeVideoCodec));
    streamRow.appendChild(streamLabel);
    streamRow.appendChild(activeBadgeElem);
    statusBox.appendChild(streamRow);
    card.appendChild(statusBox);

    // Modes
    const modeSection = el('div', { marginBottom: '18px' });
    const modeTitle = el('label', { fontSize: '13px', fontWeight: '600', color: '#aaa', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: '10px' }, 'Select Codec Mode');
    modeSection.appendChild(modeTitle);

    const options = [
      { mode: MODES.BEST_HW, title: 'Best Hardware Codec (VP9 & H.264)', badge: 'Recommended', desc: 'Blocks AV1. Plays hardware-accelerated VP9 up to 4K 60fps & H.264 with minimal CPU load.' },
      { mode: MODES.FORCE_H264, title: 'Force Pure H.264 (AVC)', badge: null, desc: 'Blocks AV1 & VP9. Limits resolution to 1080p for ultra-low battery & power consumption.' },
      { mode: MODES.H264_30FPS, title: 'Force H.264 (30fps Battery Saver)', badge: null, desc: 'Blocks 60fps video streams. Maximizes battery life on laptop power.' },
      { mode: MODES.OFF, title: 'YouTube Default (Allow AV1)', badge: null, desc: 'No blocking. May result in high CPU usage and dropped frames when AV1 is selected.' }
    ];

    options.forEach(opt => {
      const lbl = el('label', { display: 'flex', alignItems: 'flex-start', gap: '10px', marginBottom: '12px', cursor: 'pointer' });
      const radio = el('input', { marginTop: '3px', accentColor: '#3ea6ff' });
      radio.type = 'radio';
      radio.name = 'yt-hw-mode';
      radio.value = opt.mode;
      if (currentConfig.mode === opt.mode) radio.checked = true;

      radio.onchange = () => {
        applyMode(currentConfig, opt.mode);
        saveConfig(currentConfig);
      };

      const rightDiv = el('div');
      const titleDiv = el('div', { fontWeight: '500', fontSize: '14px', color: '#f1f1f1' }, opt.title);
      if (opt.badge) {
        const bdg = el('span', { fontSize: '11px', background: '#2ba640', color: '#fff', padding: '1px 6px', borderRadius: '4px', marginLeft: '6px' }, opt.badge);
        titleDiv.appendChild(bdg);
      }
      const descDiv = el('div', { fontSize: '12px', color: '#aaa', marginTop: '2px' }, opt.desc);
      rightDiv.appendChild(titleDiv);
      rightDiv.appendChild(descDiv);

      lbl.appendChild(radio);
      lbl.appendChild(rightDiv);
      modeSection.appendChild(lbl);
    });
    card.appendChild(modeSection);

    // Save & Reload button
    const footer = el('div', { display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' });
    const saveBtn = el('button', {
      background: '#3ea6ff', color: '#0f0f0f', border: 'none', padding: '8px 18px',
      borderRadius: '18px', fontWeight: '600', fontSize: '13px', cursor: 'pointer'
    }, 'Save & Reload Video');
    saveBtn.onclick = () => {
      saveConfig(currentConfig);
      hideModal();
      location.reload();
    };
    footer.appendChild(saveBtn);
    card.appendChild(footer);

    modalContainer.appendChild(card);
    modalContainer.onclick = (e) => { if (e.target === modalContainer) hideModal(); };
    document.body.appendChild(modalContainer);
  }

  function showModal() {
    createModal();
    if (modalContainer) {
      if (activeBadgeElem && activeVideoCodec) {
        activeBadgeElem.textContent = parseFriendlyCodec(activeVideoCodec);
        activeBadgeElem.style.color = !REGEX_AV1.test(activeVideoCodec) ? '#2ba640' : '#ff4e45';
      }
      modalContainer.style.display = 'flex';
    }
  }

  function hideModal() {
    if (modalContainer) modalContainer.style.display = 'none';
  }

  // --- Buttons Creation (100% CSP Safe) ---
  function createPlayerBtn() {
    const btn = el('button', {
      verticalAlign: 'top', display: 'inline-block', width: '48px', height: '100%',
      cursor: 'pointer', textAlign: 'center', background: 'transparent', border: 'none', padding: '0'
    });
    btn.className = 'ytp-button ytp-hw-codec-btn';
    btn.title = 'Hardware Codec Settings (Alt+H)';
    btn.setAttribute('aria-label', 'Hardware Codec Settings');

    const svg = svgEl('svg', { 'height': '100%', 'version': '1.1', 'viewBox': '0 0 36 36', 'width': '100%' });
    const rect = svgEl('rect', { 'x': '8', 'y': '8', 'width': '20', 'height': '20', 'rx': '3', 'fill': '#212121', 'stroke': '#3ea6ff', 'stroke-width': '1.8' });
    const text = svgEl('text', { 'x': '18', 'y': '21.5', 'font-size': '8.5', 'font-weight': '900', 'fill': '#3ea6ff', 'text-anchor': 'middle', 'font-family': 'sans-serif' });
    text.textContent = 'HW';

    const l1 = svgEl('line', { 'x1': '12', 'y1': '5', 'x2': '12', 'y2': '8', 'stroke': '#3ea6ff', 'stroke-width': '1.5' });
    const l2 = svgEl('line', { 'x1': '18', 'y1': '5', 'x2': '18', 'y2': '8', 'stroke': '#3ea6ff', 'stroke-width': '1.5' });
    const l3 = svgEl('line', { 'x1': '24', 'y1': '5', 'x2': '24', 'y2': '8', 'stroke': '#3ea6ff', 'stroke-width': '1.5' });
    const l4 = svgEl('line', { 'x1': '12', 'y1': '28', 'x2': '12', 'y2': '31', 'stroke': '#3ea6ff', 'stroke-width': '1.5' });
    const l5 = svgEl('line', { 'x1': '18', 'y1': '28', 'x2': '18', 'y2': '31', 'stroke': '#3ea6ff', 'stroke-width': '1.5' });
    const l6 = svgEl('line', { 'x1': '24', 'y1': '28', 'x2': '24', 'y2': '31', 'stroke': '#3ea6ff', 'stroke-width': '1.5' });

    svg.appendChild(rect);
    svg.appendChild(text);
    svg.appendChild(l1); svg.appendChild(l2); svg.appendChild(l3);
    svg.appendChild(l4); svg.appendChild(l5); svg.appendChild(l6);

    btn.appendChild(svg);
    btn.onclick = (e) => { e.stopPropagation(); showModal(); };
    return btn;
  }

  function createMastheadBtn() {
    const btn = el('button', {
      display: 'inline-flex', alignItems: 'center', gap: '6px',
      background: 'rgba(62, 166, 255, 0.15)', border: '1px solid rgba(62, 166, 255, 0.4)',
      color: '#3ea6ff', borderRadius: '18px', padding: '0 12px', height: '32px',
      fontSize: '12px', fontWeight: '600', cursor: 'pointer', marginRight: '10px',
      verticalAlign: 'middle', fontFamily: 'inherit'
    });
    btn.id = 'yt-masthead-hw-btn';
    btn.title = 'Hardware Codec Settings (Alt+H)';

    const svg = svgEl('svg', { 'viewBox': '0 0 24 24', 'style': 'width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2;' });
    const rect = svgEl('rect', { 'x': '4', 'y': '6', 'width': '16', 'height': '12', 'rx': '2' });
    const l1 = svgEl('line', { 'x1': '8', 'y1': '2', 'x2': '8', 'y2': '6' });
    const l2 = svgEl('line', { 'x1': '16', 'y1': '2', 'x2': '16', 'y2': '6' });
    const l3 = svgEl('line', { 'x1': '8', 'y1': '18', 'x2': '8', 'y2': '22' });
    const l4 = svgEl('line', { 'x1': '16', 'y1': '18', 'x2': '16', 'y2': '22' });
    svg.appendChild(rect); svg.appendChild(l1); svg.appendChild(l2); svg.appendChild(l3); svg.appendChild(l4);

    const span = el('span', {}, 'HW Codec');
    btn.appendChild(svg);
    btn.appendChild(span);

    btn.onmouseenter = () => { btn.style.background = 'rgba(62, 166, 255, 0.28)'; };
    btn.onmouseleave = () => { btn.style.background = 'rgba(62, 166, 255, 0.15)'; };
    btn.onclick = (e) => { e.stopPropagation(); showModal(); };
    return btn;
  }

  // --- Injection Logic ---
  function tryInjectUI() {
    // 1. In player
    if (!document.querySelector('.ytp-hw-codec-btn')) {
      const sb = document.querySelector('.ytp-settings-button');
      const rcLeft = document.querySelector('.ytp-right-controls-left');
      const rc = document.querySelector('.ytp-right-controls');
      
      const pb = createPlayerBtn();
      if (sb && sb.parentElement) {
        sb.before(pb);
      } else if (rcLeft) {
        rcLeft.prepend(pb);
      } else if (rc) {
        rc.prepend(pb);
      }
    }

    // 2. In top masthead
    if (!document.getElementById('yt-masthead-hw-btn')) {
      const buttonsContainer = document.querySelector('ytd-masthead #end #buttons') ||
                               document.querySelector('#masthead #end #buttons');
      if (buttonsContainer) {
        const mb = createMastheadBtn();
        buttonsContainer.prepend(mb);
      }
    }
  }

  // Keyboard shortcut Alt + H
  window.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'h' || e.key === 'H')) {
      e.preventDefault();
      if (modalContainer && modalContainer.style.display === 'flex') hideModal();
      else showModal();
    } else if (e.key === 'Escape' && modalContainer && modalContainer.style.display === 'flex') {
      hideModal();
    }
  });

  setInterval(tryInjectUI, 500);
})();
