// Page background: a denoising process drawn on one fixed canvas behind the
// content, with a noise-level readout in the bottom left corner.
(function () {
  var ABOUT = 'The background is a diffusion process: x = \u221a(1 \u2212 \u03c3\u00b2)\u00b7x\u2080 + \u03c3\u00b7\u03b5. Scrolling lowers the noise level \u03c3, revealing the curves.';
  var PURPLE = '79,21,73', BURGUNDY = '138,21,56';

  var canvas = document.createElement('canvas');
  canvas.id = 'bg';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.insertBefore(canvas, document.body.firstChild);
  var ctx = canvas.getContext('2d');
  var W = 0, H = 0, DPR = 1, cache = {}, raf = 0, spin = 0, drift = 0, pace = 0.3;
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function scrollTop() { return window.pageYOffset || 0; }
  function progress() {
    var max = document.documentElement.scrollHeight - H;
    return max > 0 ? Math.min(1, scrollTop() / max) : 0;
  }
  // Denoising. Each sample is a point x0 on a curve (the data) mixed with
  // Gaussian noise e, as in a variance-preserving diffusion:
  //     x = sqrt(1 - s^2) * x0 + s * e
  // The noise level s falls from 1 at the top of the page to near 0 as you
  // scroll, and the pointer adds noise locally. Clean samples keep moving along
  // their curve, which leaves the distribution unchanged.
  var pointer = null;
  window.addEventListener('pointermove', function (ev) { pointer = [ev.clientX, ev.clientY]; }, { passive: true });
  document.addEventListener('pointerleave', function () { pointer = null; });
  function drawSamples() {
    var m = Math.min(W, H), pts = cache.samples, k;
    // each curve: centre x, centre y, radius x, radius y, tilt, share of samples, turning speed
    var curves = [
      [W * 0.88, H * 0.42, m * 0.34, m * 0.34, 0, 0.36, 0.035],
      [W * 0.88, H * 0.42, m * 0.21, m * 0.21, 0, 0.2, -0.05],
      [W * 0.06, H * 0.78, m * 0.22, m * 0.22, 0, 0.24, 0.045],
      [W * 0.12, H * 0.2, m * 0.2, m * 0.065, -0.45, 0.2, -0.06]
    ];
    if (!pts) {
      pts = cache.samples = [];
      var r = rng(7);
      var gauss = function () { return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); };
      for (var i = 0; i < 620; i++) {
        var pick = r(), which = curves.length - 1, acc = 0;
        for (k = 0; k < curves.length; k++) { acc += curves[k][5]; if (pick < acc) { which = k; break; } }
        pts.push({
          curve: which, u: r() * 2 * Math.PI, off: (r() + r() + r() - 1.5) * 9,
          e: [gauss(), gauss(), gauss(), gauss()], rate: 0.05 + r() * 0.1,
          size: 1 + r() * r() * 2.4, red: r() < 0.14, alpha: 0.16 + r() * 0.26
        });
      }
    }
    var sigma = Math.max(0.02, Math.pow(1 - Math.min(1, progress() / 0.6), 2.2));
    pace = 1 - 0.7 * sigma;   // the noise drifts more slowly where there is most of it
    noteValue.textContent = 'noise level \u03c3 = ' + sigma.toFixed(2);
    var cx = W / 2, cy = H / 2, sx = W * 0.42, sy = H * 0.42;
    var box = document.querySelector('main'), rect = box ? box.getBoundingClientRect() : null;
    var col = rect ? [rect.left, rect.right] : [0, W];
    for (var pass = 0; pass < 2; pass++) {
      for (k = 0; k < pts.length; k++) {
        var p = pts[k];
        if (p.red !== (pass === 1)) continue;
        var c = curves[p.curve], a = p.u + spin * c[6];
        var ux = (c[2] + p.off) * Math.cos(a), uy = (c[3] + p.off) * Math.sin(a);
        var x0 = c[0] + ux * Math.cos(c[4]) - uy * Math.sin(c[4]);
        var y0 = c[1] + ux * Math.sin(c[4]) + uy * Math.cos(c[4]);
        var s = sigma;
        if (pointer) {
          var dx = x0 - pointer[0], dy = y0 - pointer[1], d = Math.sqrt(dx * dx + dy * dy);
          if (d < 150) s = Math.min(1, s + Math.pow(1 - d / 150, 2) * 0.2);
        }
        // the noise turns slowly between two independent draws, so it stays Gaussian
        var th = drift * p.rate, ex = p.e[0] * Math.cos(th) + p.e[2] * Math.sin(th);
        var ey = p.e[1] * Math.cos(th) + p.e[3] * Math.sin(th);
        var keep = Math.sqrt(1 - s * s);
        var px = cx + keep * (x0 - cx) + s * ex * sx, py = cy + keep * (y0 - cy) + s * ey * sy;
        // samples behind the text column are drawn fainter, so they never compete with the words
        var edge = Math.min(px - col[0], col[1] - px);
        var fade = edge <= 0 ? 1 : Math.max(0.3, 1 - edge / 70);
        ctx.fillStyle = 'rgba(' + (p.red ? BURGUNDY : PURPLE) + ',' + (p.alpha * fade).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(px, py, p.size * (fade < 1 ? 0.85 : 1), 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }

  function draw() {
    raf = 0;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawSamples();
    if (!still) { spin += 1 / 60; drift += pace / 60; schedule(); }
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(draw); }
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * DPR; canvas.height = H * DPR;
    cache = {};
    schedule();
  }

  // readout, with the description of the background shown on hover or focus
  var note = document.createElement('div');
  note.className = 'bgnote';
  note.tabIndex = 0;
  var noteValue = document.createElement('span');
  var tip = document.createElement('span');
  tip.className = 'bgnote-tip';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = ABOUT;
  note.appendChild(noteValue);
  note.appendChild(tip);
  document.body.appendChild(note);

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', resize);
  resize();
})();
