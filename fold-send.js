/* =========================================================================
   Fold buttons: a plain JavaScript port of React Bits "FoldSend"
   (https://reactbits.dev/micro/fold-send) for the print and save buttons.

   Mark a button with  data-fold-icon="printer|receipt|kitchen|save"
   and optionally      data-fold-done="Printed"
   The button keeps its own onclick. This file only adds the motion:

     ready  -> fold  : label slides away, the surface shrinks to a round tile,
                       the symbol folds in 3D
     fold   -> wait  : still working (printer busy), the symbol bobs
     wait   -> fly   : the app showed a success toast, the symbol takes off
     fly    -> done  : check mark and "Printed" / "Saved", then back to ready
     any    -> error : the app showed an error or warning toast, retry arrow

   The app's handlers do not return a result, so success or failure is read
   from the toast they already show (showSuccessToast / showErrorToast /
   showWarningToast). If nothing happens (for example a confirm() was
   cancelled) the button quietly goes back to ready.
   ========================================================================= */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var FOLD = reduce ? 0 : 480, FLIGHT = reduce ? 0 : 570, RESET = 1700;
  var EASE = 'cubic-bezier(.22, 1, .36, 1)';

  // One symbol per job, drawn on a 24px grid with round strokes
  var ICONS = {
    printer: '<path d="M7 9V3.5h10V9"/><path d="M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-5A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17"/><path class="fs-sheet" d="M7 14h10v7H7z"/><path d="M17.5 12h.01"/>',
    receipt: '<path d="M6 2.5h12v19l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z"/><path d="M9 7.5h6M9 11h6M9 14.5h4"/>',
    kitchen: '<path d="M7 14.5A4 4 0 0 1 6.2 6.6a5.5 5.5 0 0 1 11.6 0 4 4 0 0 1-.8 7.9"/><path d="M7 14.5V20h10v-5.5"/><path d="M7 17h10"/>',
    save: '<path d="M12 3.5v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M4 15.5v3A2 2 0 0 0 6 20.5h12a2 2 0 0 0 2-2v-3"/>',
    check: '<path class="fs-draw" d="M4.5 12.5 9.5 17.5 19.5 6.5"/>',
    retry: '<path d="M4 9a8.5 8.5 0 1 1-.5 6.5"/><path d="M4 3.5V9h5.5"/>'
  };
  var svg = function (name, cls) {
    return '<svg class="' + (cls || 'fs-glyph') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
  };

  /* ---- Listen to the app's toasts ------------------------------------ */
  var listeners = [];
  ['showSuccessToast', 'showErrorToast', 'showWarningToast'].forEach(function (name) {
    var orig = window[name];
    if (typeof orig !== 'function') return;
    var kind = name === 'showSuccessToast' ? 'ok' : 'fail';
    window[name] = function () {
      listeners.slice().forEach(function (fn) { fn(kind); });
      return orig.apply(this, arguments);
    };
  });

  function busyPrinting() {
    var el = document.getElementById('printLoading');
    return !!(el && el.classList.contains('show'));
  }

  /* ---- Build one button ---------------------------------------------- */
  function enhance(btn) {
    if (btn.classList.contains('fs-btn')) return;
    var icon = btn.getAttribute('data-fold-icon');
    if (!ICONS[icon]) return;
    var doneText = btn.getAttribute('data-fold-done') || 'Done';

    // Old inline icons are replaced by the fold symbol
    Array.prototype.slice.call(btn.children).forEach(function (c) { if (c.tagName && c.tagName.toLowerCase() === 'svg') c.remove(); });
    var label = document.createElement('span');
    label.className = 'fs-label';
    // Keep an existing label span (printBtnLabel is updated by app.js)
    var existing = btn.querySelector('span[id]');
    if (existing) { existing.classList.add('fs-text'); label.appendChild(existing); }
    else {
      var t = document.createElement('span');
      t.className = 'fs-text';
      t.textContent = btn.textContent.trim();
      label.appendChild(t);
    }
    btn.textContent = '';
    btn.insertAdjacentHTML('beforeend',
      '<span class="fs-surface" aria-hidden="true"></span>' +
      '<span class="fs-row">' +
        '<span class="fs-tile" aria-hidden="true">' +
          '<svg class="fs-trail" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-linecap="round"><path d="M-6 17 Q55 14 148 -114" stroke-width="2"/><path d="M2 23 Q45 22 103 -42" stroke-width="1.5"/></svg>' +
          '<span class="fs-plane">' + svg(icon) + '</span>' +
          '<span class="fs-status-icon"></span>' +
        '</span>' +
      '</span>' +
      '<span class="fs-sr" role="status"></span>');
    var row = btn.querySelector('.fs-row');
    row.appendChild(label);
    row.insertAdjacentHTML('beforeend', '<span class="fs-status" aria-hidden="true"></span>');
    btn.classList.add('fs-btn');
    btn.setAttribute('data-fs', 'ready');

    var plane = btn.querySelector('.fs-plane');
    var glyph = plane.querySelector('svg');
    var statusIcon = btn.querySelector('.fs-status-icon');
    var statusText = btn.querySelector('.fs-status');
    var sr = btn.querySelector('.fs-sr');
    var trail = btn.querySelectorAll('.fs-trail path');
    var timers = [], unlisten = null, bob = null, run = 0;

    function later(ms, fn) { timers.push(setTimeout(fn, ms)); }
    function clearAll() {
      timers.forEach(clearTimeout); timers = [];
      if (unlisten) { unlisten(); unlisten = null; }
      if (bob) { bob.cancel(); bob = null; }
    }
    function set(state) { btn.setAttribute('data-fs', state); }
    // Done / retry pill hugs its icon and text
    function fitSurface() {
      btn.style.setProperty('--fs-done-w', Math.min(btn.offsetWidth, row.offsetWidth + btn.offsetHeight * 0.75) + 'px');
    }
    function sizeVars() { btn.style.setProperty('--fs-h', btn.offsetHeight + 'px'); }

    function ready() {
      clearAll(); set('ready'); sr.textContent = '';
      statusIcon.innerHTML = ''; statusText.textContent = '';
      plane.getAnimations().forEach(function (a) { a.cancel(); });
      glyph.getAnimations().forEach(function (a) { a.cancel(); });
    }

    function done() {
      set('done'); sr.textContent = doneText;
      statusIcon.innerHTML = svg('check', 'fs-glyph fs-ok');
      statusText.textContent = doneText;
      fitSurface();
      later(RESET, ready);
    }

    function fail() {
      clearAll(); set('error'); sr.textContent = 'Did not finish. Try again';
      statusIcon.innerHTML = svg('retry', 'fs-glyph fs-bad');
      statusText.textContent = 'Try again';
      fitSurface();
      later(RESET + 1200, ready);
    }

    function fly() {
      if (bob) { bob.cancel(); bob = null; }
      if (!FLIGHT) { done(); return; }
      set('fly');
      var h = btn.offsetHeight, travel = Math.min(btn.offsetWidth * 0.78, h * 2.35);
      plane.animate([
        { transform: 'translate(0,0) rotate(0) rotateX(0) scale(1)', opacity: 1, offset: 0 },
        { transform: 'translate(-6px,2px) rotate(6deg) rotateX(23deg) scale(.94)', opacity: 1, offset: .18 },
        { transform: 'translate(' + travel * .15 + 'px,' + -h * .1 + 'px) rotate(-6deg) rotateX(4deg) scale(1.1)', opacity: 1, offset: .46 },
        { transform: 'translate(' + travel * .57 + 'px,' + -h * .76 + 'px) rotate(-23deg) rotateX(-24deg) scale(.94)', opacity: .92, offset: .74 },
        { transform: 'translate(' + travel + 'px,' + -h * 2.2 + 'px) rotate(-43deg) rotateX(-55deg) scale(.55)', opacity: 0, offset: 1 }
      ], { duration: FLIGHT, easing: 'ease-in', fill: 'forwards' });
      Array.prototype.forEach.call(trail, function (p, i) {
        var len = p.getTotalLength();
        p.style.strokeDasharray = len;
        p.animate([
          { strokeDashoffset: len, opacity: 0 },
          { strokeDashoffset: len * .84, opacity: .5, offset: .4 },
          { strokeDashoffset: len * .5, opacity: .36, offset: .7 },
          { strokeDashoffset: 0, opacity: 0 }
        ], { duration: FLIGHT * (i ? .9 : 1), easing: 'ease-in', fill: 'forwards' });
      });
      later(FLIGHT, done);
    }

    // Capture listener on the button runs before its inline onclick
    btn.addEventListener('click', function (e) {
      var state = btn.getAttribute('data-fs');
      if (state !== 'ready' && state !== 'error') {
        e.stopImmediatePropagation(); e.preventDefault(); return;
      }
      ready(); sizeVars();
      var token = ++run, folded = false, result = null, idleCheck = null;
      set('fold'); sr.textContent = 'Working';

      var onToast = function (kind) { if (result == null) { result = kind; settle(); } };
      listeners.push(onToast);
      unlisten = function () { var i = listeners.indexOf(onToast); if (i >= 0) listeners.splice(i, 1); };

      if (FOLD) {
        glyph.animate([
          { transform: 'scale(1) rotate(0) rotateX(0) rotateY(0)' },
          { transform: 'scale(.86) rotate(-16deg) rotateX(58deg) rotateY(20deg)', offset: .45 },
          { transform: 'scale(.95) rotate(-6deg) rotateX(-10deg) rotateY(6deg)', offset: .8 },
          { transform: 'scale(1) rotate(0) rotateX(0) rotateY(0)' }
        ], { duration: FOLD, easing: 'ease-in-out' });
      }
      later(FOLD, function () { folded = true; settle(); });

      // Nothing happened (confirm cancelled, popup closed): go back quietly
      function watchIdle(wait) {
        idleCheck = setTimeout(function () {
          if (token !== run || result != null) return;
          if (busyPrinting()) { watchIdle(400); return; }
          ready();
        }, wait);
        timers.push(idleCheck);
      }
      watchIdle(FOLD + 1500);
      later(20000, function () { if (token === run && result == null) ready(); });

      function settle() {
        if (token !== run || !folded) return;
        if (result == null) {
          set('wait');
          if (!reduce && !bob) bob = plane.animate([
            { transform: 'translateY(0) rotate(0)' }, { transform: 'translateY(-2px) rotate(-4deg)' }, { transform: 'translateY(0) rotate(0)' }
          ], { duration: 1150, easing: 'ease-in-out', iterations: Infinity });
          return;
        }
        if (unlisten) { unlisten(); unlisten = null; }
        if (result === 'fail') fail(); else fly();
      }
    }, true);
  }

  function init() {
    document.querySelectorAll('[data-fold-icon]').forEach(enhance);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  window.BFS_foldButtons = { enhance: enhance, init: init };
})();
