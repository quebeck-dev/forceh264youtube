// ==UserScript==
// @name         YouTube Force Hardware Codec (Disable AV1)
// @namespace    https://github.com/quebeck-dev/forceh264youtube
// @version      1.0.0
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
    block60fps: false,
    showIndicator: true
  };

  function loadConfig() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return Object.assign({}, DEFAULT_CONFIG, parsed);
      }
    } catch (e) {
      console.warn('[YT-HW-Codec] Error reading config from localStorage:', e);
    }
    return Object.assign({}, DEFAULT_CONFIG);
  }

  function saveConfig(cfg) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch (e) {
      console.warn('[YT-HW-Codec] Error saving config to localStorage:', e);
    }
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
  let onCodecChangeCallbacks = [];

  // --- Codec Checking Logic ---
  // Precise regexes to prevent accidental matches (e.g. av1 vs avc1)
  const REGEX_AV1 = /av0?1(?:\.|\b|["';,])/i;
  const REGEX_VP9 = /vp0?9(?:\.|\b|["';,])/i;
  const REGEX_VP8 = /vp0?8(?:\.|\b|["';,])/i;
  const REGEX_H264 = /(?:avc1|h264|mp4v)/i;

  function isCodecBlocked(type) {
    if (!type || typeof type !== 'string') return false;
    const t = type.toLowerCase();

    // Check AV1
    if (currentConfig.blockAv1 && REGEX_AV1.test(t)) {
      return true;
    }

    // Check VP9
    if (currentConfig.blockVp9 && REGEX_VP9.test(t)) {
      return true;
    }

    // Check VP8
    if (currentConfig.blockVp8 && REGEX_VP8.test(t)) {
      return true;
    }

    // Check 60fps
    if (currentConfig.block60fps) {
      const match = /framerate=(\d+)/i.exec(t);
      if (match && parseInt(match[1], 10) > 30) {
        return true;
      }
    }

    return false;
  }

  function parseFriendlyCodec(type) {
    if (!type || typeof type !== 'string') return 'Unknown';
    if (REGEX_AV1.test(type)) return 'AV1 (Software Decoded - High CPU)';
    if (REGEX_VP9.test(type)) return 'VP9 (Hardware Decoded - UHD 620)';
    if (REGEX_H264.test(type)) return 'H.264 / AVC (Hardware Decoded)';
    if (REGEX_VP8.test(type)) return 'VP8 (Hardware Decoded)';
    return type;
  }

  function setActiveCodec(type) {
    if (typeof type === 'string' && type.startsWith('video/')) {
      activeVideoCodec = type;
      for (const cb of onCodecChangeCallbacks) {
        try { cb(type); } catch (e) {}
      }
    }
  }

  // --- Patching Browser APIs ---
  function patchTarget(win) {
    if (!win) return;

    // 1. MediaSource.isTypeSupported
    if (win.MediaSource && typeof win.MediaSource.isTypeSupported === 'function') {
      const origIsTypeSupported = win.MediaSource.isTypeSupported.bind(win.MediaSource);
      win.MediaSource.isTypeSupported = function (type) {
        if (isCodecBlocked(type)) {
          return false;
        }
        return origIsTypeSupported(type);
      };
    }

    // 2. ManagedMediaSource.isTypeSupported (if supported)
    if (win.ManagedMediaSource && typeof win.ManagedMediaSource.isTypeSupported === 'function') {
      const origManagedIsTypeSupported = win.ManagedMediaSource.isTypeSupported.bind(win.ManagedMediaSource);
      win.ManagedMediaSource.isTypeSupported = function (type) {
        if (isCodecBlocked(type)) {
          return false;
        }
        return origManagedIsTypeSupported(type);
      };
    }

    // 3. HTMLMediaElement.prototype.canPlayType
    if (win.HTMLMediaElement && win.HTMLMediaElement.prototype && typeof win.HTMLMediaElement.prototype.canPlayType === 'function') {
      const origCanPlayType = win.HTMLMediaElement.prototype.canPlayType;
      win.HTMLMediaElement.prototype.canPlayType = function (type) {
        if (isCodecBlocked(type)) {
          return '';
        }
        return origCanPlayType.call(this, type);
      };
    }

    // 4. navigator.mediaCapabilities.decodingInfo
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

    // 5. Track active codec via MediaSource.prototype.addSourceBuffer
    if (win.MediaSource && win.MediaSource.prototype && win.MediaSource.prototype.addSourceBuffer) {
      const origAddSourceBuffer = win.MediaSource.prototype.addSourceBuffer;
      win.MediaSource.prototype.addSourceBuffer = function (type) {
        setActiveCodec(type);
        return origAddSourceBuffer.call(this, type);
      };
    }

    // 6. Track active codec via SourceBuffer.prototype.changeType
    if (win.SourceBuffer && win.SourceBuffer.prototype && win.SourceBuffer.prototype.changeType) {
      const origChangeType = win.SourceBuffer.prototype.changeType;
      win.SourceBuffer.prototype.changeType = function (type) {
        setActiveCodec(type);
        return origChangeType.call(this, type);
      };
    }
  }

  // Apply hooks to current window and unsafeWindow (if available)
  patchTarget(window);
  if (typeof unsafeWindow !== 'undefined' && unsafeWindow && unsafeWindow !== window) {
    patchTarget(unsafeWindow);
  }

  console.info(
    '%c[YT-HW-Codec]%c Active Mode: ' + currentConfig.mode +
    ' | Blocking AV1: ' + currentConfig.blockAv1 +
    ' | Blocking VP9: ' + currentConfig.blockVp9 +
    ' | Laptop: Intel UHD 620 (Whiskey Lake)',
    'background: #0f8b8d; color: #fff; padding: 2px 6px; border-radius: 3px; font-weight: bold;',
    'color: #0f8b8d; font-weight: bold;'
  );

  // --- UI Components & Settings Dialog ---
  let modalContainer = null;
  let playerButton = null;

  function createModal() {
    if (modalContainer) return;

    modalContainer = document.createElement('div');
    modalContainer.id = 'yt-hw-codec-modal';
    modalContainer.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      background: rgba(0, 0, 0, 0.65);
      backdrop-filter: blur(4px);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 999999;
      font-family: Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
      color: #fff;
    `;

    const card = document.createElement('div');
    card.style.cssText = `
      background: #1f1f1f;
      border: 1px solid #383838;
      border-radius: 12px;
      padding: 24px;
      width: 480px;
      max-width: 90vw;
      box-shadow: 0 16px 36px rgba(0,0,0,0.6);
      box-sizing: border-box;
    `;

    function updateModalContent() {
      const activeText = activeVideoCodec ? parseFriendlyCodec(activeVideoCodec) : 'Detecting on playback...';
      const isHwAccelerated = activeVideoCodec && !REGEX_AV1.test(activeVideoCodec);

      card.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <svg style="width: 24px; height: 24px; fill: #3ea6ff;" viewBox="0 0 24 24">
              <path d="M4 6h16v12H4z" fill="none" stroke="currentColor" stroke-width="2"/>
              <circle cx="9" cy="12" r="2" fill="currentColor"/>
              <circle cx="15" cy="12" r="2" fill="currentColor"/>
              <path d="M10 2v4M14 2v4M10 18v4M14 18v4" stroke="currentColor" stroke-width="2"/>
            </svg>
            <h3 style="margin: 0; font-size: 18px; font-weight: 600; color: #f1f1f1;">Hardware Codec Control</h3>
          </div>
          <button id="yt-hw-modal-close" style="background: none; border: none; color: #aaa; font-size: 20px; cursor: pointer; padding: 4px;">✕</button>
        </div>

        <div style="background: #2a2a2a; border-radius: 8px; padding: 12px; margin-bottom: 16px; font-size: 13px;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
            <span style="color: #aaa;">Detected GPU:</span>
            <span style="font-weight: 500; color: #3ea6ff;">Intel UHD 620 (Whiskey Lake)</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
            <span style="color: #aaa;">Hardware Decoder:</span>
            <span style="color: #2ba640; font-weight: 500;">VP9 (4K) & H.264 (1080p)</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
            <span style="color: #aaa;">AV1 Decoder:</span>
            <span style="color: #ff4e45; font-weight: 500;">No HW Support (CPU Stutter)</span>
          </div>
          <div style="border-top: 1px solid #383838; margin: 8px 0; padding-top: 8px; display: flex; justify-content: space-between; align-items: center;">
            <span style="color: #aaa;">Active Video Stream:</span>
            <span id="yt-hw-active-badge" style="font-weight: 600; color: ${isHwAccelerated ? '#2ba640' : (activeVideoCodec ? '#ff4e45' : '#888')};">
              ${activeText}
            </span>
          </div>
        </div>

        <div style="margin-bottom: 18px;">
          <label style="font-size: 13px; font-weight: 600; color: #aaa; text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 10px;">Select Codec Mode</label>
          
          <label style="display: flex; align-items: flex-start; gap: 10px; margin-bottom: 12px; cursor: pointer;">
            <input type="radio" name="yt-hw-mode" value="${MODES.BEST_HW}" ${currentConfig.mode === MODES.BEST_HW ? 'checked' : ''} style="margin-top: 3px; accent-color: #3ea6ff;">
            <div>
              <div style="font-weight: 500; font-size: 14px; color: #f1f1f1;">Best Hardware Codec (VP9 & H.264) <span style="font-size: 11px; background: #2ba640; color: #fff; padding: 1px 6px; border-radius: 4px; margin-left: 6px;">Recommended</span></div>
              <div style="font-size: 12px; color: #aaa; margin-top: 2px;">Blocks AV1. Plays hardware-accelerated VP9 up to 4K 60fps & H.264 with minimal CPU load.</div>
            </div>
          </label>

          <label style="display: flex; align-items: flex-start; gap: 10px; margin-bottom: 12px; cursor: pointer;">
            <input type="radio" name="yt-hw-mode" value="${MODES.FORCE_H264}" ${currentConfig.mode === MODES.FORCE_H264 ? 'checked' : ''} style="margin-top: 3px; accent-color: #3ea6ff;">
            <div>
              <div style="font-weight: 500; font-size: 14px; color: #f1f1f1;">Force Pure H.264 (AVC)</div>
              <div style="font-size: 12px; color: #aaa; margin-top: 2px;">Blocks AV1 & VP9. Limits resolution to 1080p for ultra-low battery & power consumption.</div>
            </div>
          </label>

          <label style="display: flex; align-items: flex-start; gap: 10px; margin-bottom: 12px; cursor: pointer;">
            <input type="radio" name="yt-hw-mode" value="${MODES.H264_30FPS}" ${currentConfig.mode === MODES.H264_30FPS ? 'checked' : ''} style="margin-top: 3px; accent-color: #3ea6ff;">
            <div>
              <div style="font-weight: 500; font-size: 14px; color: #f1f1f1;">Force H.264 (30fps Battery Saver)</div>
              <div style="font-size: 12px; color: #aaa; margin-top: 2px;">Blocks 60fps video streams. Maximizes battery life on laptop power.</div>
            </div>
          </label>

          <label style="display: flex; align-items: flex-start; gap: 10px; margin-bottom: 8px; cursor: pointer;">
            <input type="radio" name="yt-hw-mode" value="${MODES.OFF}" ${currentConfig.mode === MODES.OFF ? 'checked' : ''} style="margin-top: 3px; accent-color: #3ea6ff;">
            <div>
              <div style="font-weight: 500; font-size: 14px; color: #f1f1f1;">YouTube Default (Allow AV1)</div>
              <div style="font-size: 12px; color: #aaa; margin-top: 2px;">No blocking. May result in high CPU usage and dropped frames when AV1 is selected.</div>
            </div>
          </label>
        </div>

          <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px;">
            <button id="yt-hw-save-btn" style="
              background: #3ea6ff;
              color: #0f0f0f;
              border: none;
              padding: 8px 18px;
              border-radius: 18px;
              font-weight: 600;
              font-size: 13px;
              cursor: pointer;
              transition: background 0.2s;
            ">Save & Reload Video</button>
          </div>
      `;

      // Bind events inside card
      card.querySelector('#yt-hw-modal-close').onclick = hideModal;
      const radios = card.querySelectorAll('input[name="yt-hw-mode"]');
      radios.forEach(radio => {
        radio.onchange = (e) => {
          applyMode(currentConfig, e.target.value);
          saveConfig(currentConfig);
        };
      });

      card.querySelector('#yt-hw-save-btn').onclick = () => {
        saveConfig(currentConfig);
        hideModal();
        location.reload();
      };
    }

    modalContainer.appendChild(card);
    modalContainer.onclick = (e) => {
      if (e.target === modalContainer) hideModal();
    };

    document.body.appendChild(modalContainer);

    onCodecChangeCallbacks.push(() => {
      if (modalContainer && modalContainer.style.display === 'flex') {
        const badge = modalContainer.querySelector('#yt-hw-active-badge');
        if (badge && activeVideoCodec) {
          badge.textContent = parseFriendlyCodec(activeVideoCodec);
          badge.style.color = !REGEX_AV1.test(activeVideoCodec) ? '#2ba640' : '#ff4e45';
        }
      }
    });

    updateModalContent();
    modalContainer._update = updateModalContent;
  }

  function showModal() {
    createModal();
    if (modalContainer) {
      if (modalContainer._update) modalContainer._update();
      modalContainer.style.display = 'flex';
    }
  }

  function hideModal() {
    if (modalContainer) {
      modalContainer.style.display = 'none';
    }
  }

  // --- UI Injection (Player Bar + Top Masthead) ---
  let rightControlsObserver = null;

  function injectPlayerButton() {
    const rightControls = document.querySelector('.ytp-right-controls');
    if (!rightControls) return false;
    if (rightControls.querySelector('.ytp-hw-codec-btn')) return true;

    playerButton = document.createElement('button');
    playerButton.className = 'ytp-button ytp-hw-codec-btn';
    playerButton.title = 'Hardware Codec Settings (Alt+H)';
    playerButton.setAttribute('aria-label', 'Hardware Codec Settings');
    playerButton.style.cssText = 'vertical-align: top; display: inline-block; width: 48px; height: 100%; cursor: pointer; text-align: center;';
    playerButton.innerHTML = `
      <svg height="100%" version="1.1" viewBox="0 0 36 36" width="100%">
        <rect x="8" y="8" width="20" height="20" rx="3" fill="#212121" stroke="#3ea6ff" stroke-width="1.8"/>
        <text x="18" y="21.5" font-size="8.5" font-weight="900" fill="#3ea6ff" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, Roboto, sans-serif">HW</text>
        <line x1="12" y1="5" x2="12" y2="8" stroke="#3ea6ff" stroke-width="1.5"/>
        <line x1="18" y1="5" x2="18" y2="8" stroke="#3ea6ff" stroke-width="1.5"/>
        <line x1="24" y1="5" x2="24" y2="8" stroke="#3ea6ff" stroke-width="1.5"/>
        <line x1="12" y1="28" x2="12" y2="31" stroke="#3ea6ff" stroke-width="1.5"/>
        <line x1="18" y1="28" x2="18" y2="31" stroke="#3ea6ff" stroke-width="1.5"/>
        <line x1="24" y1="28" x2="24" y2="31" stroke="#3ea6ff" stroke-width="1.5"/>
      </svg>
    `;

    playerButton.onclick = (e) => {
      e.stopPropagation();
      showModal();
    };

    const settingsBtn = rightControls.querySelector('.ytp-settings-button');
    if (settingsBtn) {
      rightControls.insertBefore(playerButton, settingsBtn);
    } else {
      rightControls.insertBefore(playerButton, rightControls.firstChild);
    }

    // Observe ONLY rightControls container. Fires 0 times during playback.
    if (!rightControlsObserver) {
      rightControlsObserver = new MutationObserver(() => {
        if (!rightControls.querySelector('.ytp-hw-codec-btn')) {
          injectPlayerButton();
        }
      });
      rightControlsObserver.observe(rightControls, { childList: true });
    }

    return true;
  }

  function injectMastheadButton() {
    const target = document.querySelector('#masthead #end #buttons') ||
                   document.querySelector('#masthead #end') ||
                   document.querySelector('ytd-masthead #end');
    if (!target) return false;
    if (document.getElementById('yt-masthead-hw-btn')) return true;

    const mastheadBtn = document.createElement('button');
    mastheadBtn.id = 'yt-masthead-hw-btn';
    mastheadBtn.title = 'Hardware Codec Settings (Alt+H)';
    mastheadBtn.style.cssText = `
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: rgba(62, 166, 255, 0.15);
      border: 1px solid rgba(62, 166, 255, 0.4);
      color: #3ea6ff;
      border-radius: 18px;
      padding: 0 12px;
      height: 32px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      margin-right: 10px;
      vertical-align: middle;
      font-family: inherit;
    `;
    mastheadBtn.innerHTML = `
      <svg viewBox="0 0 24 24" style="width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2;">
        <rect x="4" y="6" width="16" height="12" rx="2"/>
        <line x1="8" y1="2" x2="8" y2="6"/>
        <line x1="16" y1="2" x2="16" y2="6"/>
        <line x1="8" y1="18" x2="8" y2="22"/>
        <line x1="16" y1="18" x2="16" y2="22"/>
      </svg>
      <span>HW Codec</span>
    `;

    mastheadBtn.onmouseenter = () => { mastheadBtn.style.background = 'rgba(62, 166, 255, 0.28)'; };
    mastheadBtn.onmouseleave = () => { mastheadBtn.style.background = 'rgba(62, 166, 255, 0.15)'; };
    mastheadBtn.onclick = (e) => {
      e.stopPropagation();
      showModal();
    };

    target.insertBefore(mastheadBtn, target.firstChild);
    return true;
  }

  function tryInjectUI() {
    injectPlayerButton();
    injectMastheadButton();
  }

  // --- Keyboard Shortcut: Alt + H ---
  window.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'h' || e.key === 'H')) {
      e.preventDefault();
      if (modalContainer && modalContainer.style.display === 'flex') {
        hideModal();
      } else {
        showModal();
      }
    } else if (e.key === 'Escape' && modalContainer && modalContainer.style.display === 'flex') {
      hideModal();
    }
  });

  // Check periodically during the first few seconds of page load to handle YouTube's deferred Polymer rendering
  let checkAttempts = 0;
  const initInterval = setInterval(() => {
    tryInjectUI();
    checkAttempts++;
    // Once both buttons are injected or 6 seconds have elapsed, clear interval permanently
    if ((document.querySelector('.ytp-hw-codec-btn') && document.getElementById('yt-masthead-hw-btn')) || checkAttempts > 20) {
      clearInterval(initInterval);
    }
  }, 300);

  // Handle SPA navigation events on YouTube
  window.addEventListener('yt-navigate-finish', () => {
    tryInjectUI();
    setTimeout(tryInjectUI, 500);
    setTimeout(tryInjectUI, 1200);
  });
  window.addEventListener('DOMContentLoaded', tryInjectUI);
})();
