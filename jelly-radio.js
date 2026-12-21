/* =========================================================================
   Jelly category chips: a plain JavaScript port of React Bits "JellyRadio"
   (https://reactbits.dev/micro/jelly-radio) for the menu category tabs.

   app.js renders the chips and calls:
     BFS_jelly.mount(groupEl)          after building the tabs
     BFS_jelly.select(groupEl, index)  when a category is picked
   The chosen chip swells (wide first, then tall), its neighbours are pushed
   aside with a small delay that grows with distance, the rest shrink a bit.
   Same spring maths as the original (stiffness, mass, bounce), stepped here
   with requestAnimationFrame instead of the motion library.
   ========================================================================= */
(function () {
  'use strict';

  var CFG = { swell: 0.2, barge: 6, shrink: 0.05, jelly: 1, bounce: 0.25, stagger: 22, stiffness: 580 };
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // spring(k, m, bounce) from the original: damping = 2 * sqrt(k * m) * (1 - bounce)
  function spring(k, m, bounce) { return { k: k, m: m, c: 2 * Math.sqrt(k * m) * (1 - bounce) }; }

  function Channel(v) { this.v = v; this.vel = 0; this.to = v; this.sp = spring(580, 0.9, 0.25); this.wait = 0; }
  Channel.prototype.set = function (to, sp, delay) { this.to = to; this.sp = sp; this.wait = delay; };
  Channel.prototype.jump = function (to) { this.v = this.to = to; this.vel = 0; this.wait = 0; };
  Channel.prototype.moving = function () { return this.wait > 0 || Math.abs(this.v - this.to) > 0.0005 || Math.abs(this.vel) > 0.0005; };
  Channel.prototype.step = function (dt) {
    if (this.wait > 0) { this.wait -= dt; return; }
    var s = this.sp, a = (-s.k * (this.v - this.to) - s.c * this.vel) / s.m;
    this.vel += a * dt; this.v += this.vel * dt;
  };

  var groups = new Set(), raf = 0;

  function chipsOf(group) { return Array.prototype.slice.call(group.querySelectorAll('.jelly-radio__chip')); }

  function stateFor(chip) {
    if (!chip._jr) chip._jr = { x: new Channel(0), sx: new Channel(1), sy: new Channel(1) };
    return chip._jr;
  }

  function paint(chip) {
    var s = chip._jr;
    // 'important' beats the older "transform: none !important" on .cat-tab in luxe.css
    chip.style.setProperty('transform', 'translateX(' + s.x.v.toFixed(2) + 'px) scale(' + s.sx.v.toFixed(4) + ', ' + s.sy.v.toFixed(4) + ')', 'important');
  }

  function tick(now) {
    var last = tick.last || now; tick.last = now;
    var dt = Math.min(0.05, (now - last) / 1000), busy = false;
    groups.forEach(function (group) {
      chipsOf(group).forEach(function (chip) {
        var s = stateFor(chip), steps = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / steps;
        for (var i = 0; i < steps; i++) { s.x.step(h); s.sx.step(h); s.sy.step(h); }
        if (s.x.moving() || s.sx.moving() || s.sy.moving()) busy = true;
        else { s.x.jump(s.x.to); s.sx.jump(s.sx.to); s.sy.jump(s.sy.to); }
        paint(chip);
      });
    });
    raf = busy ? requestAnimationFrame(tick) : 0;
    if (!busy) tick.last = 0;
  }
  function run() { if (!raf) raf = requestAnimationFrame(tick); }

  function apply(group, sel, instant) {
    var chips = chipsOf(group), C = CFG;
    var push = ((chips[sel] ? chips[sel].offsetWidth : 0) * C.swell) / 2 + C.barge;
    chips.forEach(function (chip, i) {
      var s = stateFor(chip), on = i === sel, far = Math.abs(i - sel);
      var x = Math.sign(i - sel) * push * (far < 2 ? 1 : 0.72);
      var sc = on ? 1 + C.swell : 1 - C.shrink / far;
      if (instant || reduce) { s.x.jump(x); s.sx.jump(sc); s.sy.jump(sc); paint(chip); return; }
      var k = C.stiffness * (1 - 0.12 * Math.min(far, 3));
      var inFlight = s.x.moving() || s.sx.moving() || s.sy.moving();
      var delay = inFlight ? 0 : (far * C.stagger) / 1000, j = C.jelly;
      s.x.set(x, spring(k, 0.9, C.bounce), delay);
      s.sx.set(sc, spring(k * (1 + 0.24 * j), 0.9 - 0.1 * j, Math.min(0.85, C.bounce + 0.3 * j)), delay);
      s.sy.set(sc, spring(k * (1 - 0.14 * j), 0.9 + 0.05 * j, C.bounce), delay + 0.032 * j);
    });
    run();
  }

  // Room around the row so the swollen chip is never clipped
  function measure(group) {
    var chips = chipsOf(group);
    if (!chips.length) return;
    var maxW = Math.max.apply(null, chips.map(function (c) { return c.offsetWidth; }));
    group.style.setProperty('--jr-pad-x', Math.ceil((maxW * CFG.swell * 1.3) / 2 + CFG.barge) + 2 + 'px');
    group.style.setProperty('--jr-pad-y', Math.ceil((chips[0].offsetHeight * CFG.swell) / 2) + 2 + 'px');
  }

  function activeIndex(group) {
    return Math.max(0, chipsOf(group).findIndex(function (c) { return c.getAttribute('aria-checked') === 'true'; }));
  }

  function mark(group, sel) {
    chipsOf(group).forEach(function (c, i) {
      c.setAttribute('aria-checked', i === sel ? 'true' : 'false');
      c.setAttribute('data-on', i === sel ? 'true' : 'false');
      c.tabIndex = i === sel ? 0 : -1;
    });
  }

  function mount(group) {
    if (!group) return;
    groups.add(group);
    group.classList.add('jelly-radio');
    group.setAttribute('role', 'radiogroup');
    var settle = function () { measure(group); apply(group, activeIndex(group), true); };
    settle();
    if (!group._jrObserved) {
      group._jrObserved = true;
      if (window.ResizeObserver) new ResizeObserver(settle).observe(group);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(settle);
      // Mouse wheel scrolls the category row sideways when it is wider than its box
      group.addEventListener('wheel', function (e) {
        if (group.scrollWidth <= group.clientWidth + 1) return;
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        group.scrollLeft += e.deltaY;
        e.preventDefault();
      }, { passive: false });
      // Click and drag with the mouse to scroll; touch screens already swipe natively
      var drag = null, justDragged = false;
      group.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        drag = { x: e.clientX, left: group.scrollLeft, moved: false };
      });
      window.addEventListener('pointermove', function (e) {
        if (!drag) return;
        var dx = e.clientX - drag.x;
        if (!drag.moved && Math.abs(dx) < 6) return;
        drag.moved = true;
        group.classList.add('is-dragging');
        group.scrollLeft = drag.left - dx;
      });
      window.addEventListener('pointerup', function () {
        if (!drag) return;
        justDragged = drag.moved;
        drag = null;
        group.classList.remove('is-dragging');
        setTimeout(function () { justDragged = false; }, 0);
      });
      // A drag must not also pick the category under the pointer
      group.addEventListener('click', function (e) {
        if (justDragged) { e.stopPropagation(); e.preventDefault(); }
      }, true);
      // Arrow keys, Home and End move the choice like a radio group
      group.addEventListener('keydown', function (e) {
        var chips = chipsOf(group), i = chips.indexOf(document.activeElement);
        if (i < 0) return;
        var next = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % chips.length;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + chips.length) % chips.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = chips.length - 1;
        if (next === null) return;
        e.preventDefault();
        chips[next].focus();
        chips[next].click();
      });
    }
  }

  function select(group, sel) {
    if (!group) return;
    mark(group, sel);
    apply(group, sel, false);
    var chip = chipsOf(group)[sel];
    if (chip && chip.scrollIntoView) chip.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }

  window.BFS_jelly = { mount: mount, select: select, config: CFG };
})();
