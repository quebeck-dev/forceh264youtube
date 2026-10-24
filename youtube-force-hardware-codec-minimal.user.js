// ==UserScript==
// @name         YouTube Force Hardware Codec (Minimal / Zero Overhead)
// @namespace    https://github.com/quebeck-dev/forceh264youtube
// @version      1.0.0
// @description  Pure, zero-overhead script that blocks AV1 (av01) on YouTube, forcing the best hardware-decoded codec (VP9/H.264) without any DOM manipulation or background loops.
// @author       quebeck-dev
// @match        *://*.youtube.com/*
// @match        *://youtube.com/*
// @exclude      *://*.youtube.com/live_chat*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // AV1 detection regex: matches av01 or av1 followed by dot, end, quote, etc.
  const REGEX_AV1 = /av0?1(?:\.|\b|["';,])/i;

  function patch(win) {
    if (!win) return;

    // 1. MediaSource.isTypeSupported
    if (win.MediaSource && typeof win.MediaSource.isTypeSupported === 'function') {
      const orig = win.MediaSource.isTypeSupported.bind(win.MediaSource);
      win.MediaSource.isTypeSupported = function (type) {
        return (type && REGEX_AV1.test(type)) ? false : orig(type);
      };
    }

    // 2. ManagedMediaSource.isTypeSupported (if available)
    if (win.ManagedMediaSource && typeof win.ManagedMediaSource.isTypeSupported === 'function') {
      const orig = win.ManagedMediaSource.isTypeSupported.bind(win.ManagedMediaSource);
      win.ManagedMediaSource.isTypeSupported = function (type) {
        return (type && REGEX_AV1.test(type)) ? false : orig(type);
      };
    }

    // 3. HTMLMediaElement.prototype.canPlayType
    if (win.HTMLMediaElement && win.HTMLMediaElement.prototype && typeof win.HTMLMediaElement.prototype.canPlayType === 'function') {
      const orig = win.HTMLMediaElement.prototype.canPlayType;
      win.HTMLMediaElement.prototype.canPlayType = function (type) {
        return (type && REGEX_AV1.test(type)) ? '' : orig.call(this, type);
      };
    }

    // 4. navigator.mediaCapabilities.decodingInfo
    if (win.navigator && win.navigator.mediaCapabilities && typeof win.navigator.mediaCapabilities.decodingInfo === 'function') {
      const orig = win.navigator.mediaCapabilities.decodingInfo.bind(win.navigator.mediaCapabilities);
      win.navigator.mediaCapabilities.decodingInfo = function (cfg) {
        if (cfg && cfg.video && cfg.video.contentType && REGEX_AV1.test(cfg.video.contentType)) {
          return Promise.resolve({
            supported: false,
            smooth: false,
            powerEfficient: false,
            keySystemAccess: null,
            configuration: cfg
          });
        }
        return orig(cfg);
      };
    }
  }

  patch(window);
  if (typeof unsafeWindow !== 'undefined' && unsafeWindow && unsafeWindow !== window) {
    patch(unsafeWindow);
  }
})();
