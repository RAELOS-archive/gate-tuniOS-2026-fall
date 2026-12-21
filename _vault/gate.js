// One course's gate, drawn as SVG. Shared by the archive shelf (it opens under the pointer) and by the
// organization's front page (static files that swing open once, because GitHub allows no scripts).
// Both leaves turn on their hinges in real perspective: every point is projected for the angle `theta`
// (degrees, 0 = shut). An open gate has sunshine behind it and little stars floating out; both fade with
// the light, so a shut gate stays plain.
(function (root) {
  'use strict';
  const W = 214, H = 318, DOOR_W = 124, DOOR_H = 214, FLOOR = 248, LEFT = (W - DOOR_W) / 2, R = DOOR_W / 2;
  const TOP = FLOOR - DOOR_H, SPRING = TOP + R, EYE = [W / 2, FLOOR - 96], DISTANCE = 330, ARC = 0.5523;
  const OPEN = 74, AJAR = 17;
  const THEMES = {
    light: { wall: '#e4e9ec', floor: '#d3dadf', frame: '#f9fbfc', sky: '#fffaf0', far: 1.72, near: 1.5, spill: 1.32, sun: '#ffd257', ray: '#ffecb8', star: '#ffbf2e', tint: 1.28, twinkle: '#ffffff', ink: '#1c2730', mute: '#5a6771' },
    dark: { wall: '#1b242c', floor: '#131a20', frame: '#3a4853', sky: '#fff3d6', far: 1.62, near: 1.38, spill: 1.2, sun: '#ffd257', ray: '#ffe39a', star: '#ffcf4d', tint: 1.42, twinkle: '#fff7df', ink: '#f1f5f7', mute: '#97a5b0' },
  };

  const n = (v) => String(Math.round(v * 100) / 100).replace(/(\.\d)\d$/, '$1');
  function shade(hex, k) {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return '#' + c.map((v) => Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1)).toString(16).padStart(2, '0')).join('');
  }
  function arch(x, y, w, h) {
    return `M${x} ${y + h}V${y + w / 2}A${w / 2} ${w / 2} 0 0 1 ${x + w} ${y + w / 2}V${y + h}Z`;
  }
  // A point of a leaf: u from the hinge, v on the page. The leaf swings away from the viewer.
  function at(side, theta, u, v) {
    const a = theta * Math.PI / 180;
    const x = side < 0 ? LEFT + u * Math.cos(a) : LEFT + DOOR_W - u * Math.cos(a);
    const k = DISTANCE / (DISTANCE + u * Math.sin(a));
    return n(EYE[0] + (x - EYE[0]) * k) + ' ' + n(EYE[1] + (v - EYE[1]) * k);
  }
  function parts(side, theta) {
    const p = (u, v) => at(side, theta, u, v);
    const a = 10, b = R - 6, r = b - a;
    return {
      leaf: `M${p(0, FLOOR)}L${p(0, SPRING)}C${p(0, SPRING - ARC * R)} ${p(R - ARC * R, TOP)} ${p(R, TOP)}L${p(R, FLOOR)}Z`,
      panel: `M${p(a, FLOOR - 98)}L${p(a, SPRING)}C${p(a, SPRING - ARC * (R - a))} ${p(b - 0.5 * r, TOP + 10.5)} ${p(b, TOP + 10.5)}L${p(b, FLOOR - 98)}Z`
        + `M${p(a, FLOOR - 76)}L${p(b, FLOOR - 76)}L${p(b, FLOOR - 12)}L${p(a, FLOOR - 12)}Z`,
      edge: `M${p(R, TOP)}L${p(R, FLOOR)}`,
      knob: `M${p(R - 9, FLOOR - 87)}L${p(R - 9, FLOOR - 86.9)}`,
    };
  }
  const light = (theta) => Math.sin(theta * Math.PI / 180);

  // One round of a gate that swings by itself: shut, open, stay open for most of the round, shut again.
  // Every value has its moment (keyTimes), so all animated parts of a gate share one clock.
  function round(turn, begin, length) {
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const angles = [0];
    const times = [0];
    const move = (from, to, start, seconds, steps) => {
      for (let i = 0; i <= steps; i++) {
        angles.push(from + (to - from) * ease(i / steps));
        times.push((start + seconds * i / steps) / length);
      }
    };
    move(0, turn, begin, 1.5, 18);
    move(turn, 0, length - 1.6, 1.2, 12);
    angles.push(0);
    times.push(1);
    return { angles, times: times.map((v) => String(Math.round(v * 1e4) / 1e4)).join(';'), length };
  }

  // Sunshine and stars. Shapes only move by CSS, which also runs inside an <img>.
  const STAR = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.52 : 1;
    return `${n(10 * r * Math.cos(a))},${n(10 * r * Math.sin(a))}`;
  }).join(' ');
  const TWINKLE = 'M0-10Q1.6-1.6 10 0Q1.6 1.6 0 10Q-1.6 1.6-10 0Q-1.6-1.6 0-10Z';
  const MOTION = '.lg-m{transform-box:fill-box;transform-origin:center}'
    + '@keyframes lg-turn{to{transform:rotate(360deg)}}'
    + '@keyframes lg-bob{0%,100%{transform:translateY(3.5px) rotate(-9deg)}50%{transform:translateY(-4.5px) rotate(11deg)}}'
    + '@keyframes lg-wink{0%,100%{transform:scale(.35);opacity:.25}50%{transform:scale(1);opacity:1}}'
    + '@keyframes lg-shine{0%,100%{stroke-dashoffset:7}50%{stroke-dashoffset:0}}'
    + '@keyframes lg-fly{0%{transform:translate(0,0) scale(.1) rotate(0);opacity:0}18%{opacity:1}70%{opacity:1}100%{transform:translate(var(--x),var(--y)) scale(1) rotate(200deg);opacity:0}}'
    + '@media (prefers-reduced-motion:reduce){.lg-m{animation:none!important}.lg-fly{display:none}}';
  const anim = (name, seconds, delay, ease) => `animation:lg-${name} ${seconds}s ${ease || 'ease-in-out'} ${-delay}s infinite`;

  function sunshine(t) {
    const cx = LEFT + R, cy = FLOOR - 128;
    let rays = '';
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5, w = 0.15;
      rays += `M${n(cx)} ${n(cy)}L${n(cx + 170 * Math.cos(a - w))} ${n(cy + 170 * Math.sin(a - w))}L${n(cx + 170 * Math.cos(a + w))} ${n(cy + 170 * Math.sin(a + w))}Z`;
    }
    return `<g style="transform-origin:${cx}px ${cy}px;${anim('turn', 26, 0, 'linear')}" class="lg-m" ><path d="${rays}" fill="${t.ray}"/></g>`
      + `<circle cx="${cx}" cy="${cy}" r="21" fill="${t.sun}"/>`;
  }
  function stars(c, t, phase) {
    const anim = (name, seconds, delay, ease) => `animation:lg-${name} ${seconds}s ${ease || 'ease-in-out'} ${n(-delay - phase)}s infinite`;
    const star = (x, y, size, seconds, delay, fill) => `<g transform="translate(${x} ${y}) scale(${size})"><polygon class="lg-m" points="${STAR}" fill="${fill}" stroke="${fill}" stroke-width="3.4" stroke-linejoin="round" style="${anim('bob', seconds, delay)}"/></g>`;
    const wink = (x, y, size, seconds, delay, fill) => `<g transform="translate(${x} ${y}) scale(${size})"><path class="lg-m" d="${TWINKLE}" fill="${fill}" style="${anim('wink', seconds, delay)}"/></g>`;
    const fly = (x, y, size, seconds, delay, fill) => `<g transform="translate(${LEFT + R} ${FLOOR - 74}) scale(${size})"><polygon class="lg-m lg-fly" points="${STAR}" fill="${fill}" stroke="${fill}" stroke-width="3.4" stroke-linejoin="round" style="--x:${x / size}px;--y:${y / size}px;${anim('fly', seconds, delay, 'ease-out')}"/></g>`;
    let shine = '';
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (1.14 + 0.12 * i), long = i % 2 ? 7 : 10;
      const from = R + 17;
      shine += `<path class="lg-m" d="M${n(LEFT + R + from * Math.cos(a))} ${n(SPRING + from * Math.sin(a))}L${n(LEFT + R + (from + long) * Math.cos(a))} ${n(SPRING + (from + long) * Math.sin(a))}" stroke="${t.star}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${long} 20" style="${anim('shine', 2.6, (i % 2) * 1.3)}"/>`;
    }
    const tint = shade(c, t.tint);
    return shine
      + fly(-66, -84, 0.62, 5.2, 0, t.star) + fly(70, -62, 0.55, 5.2, 1.8, tint) + fly(-58, -20, 0.5, 5.2, 3.4, t.star) + fly(62, -118, 0.5, 5.2, 4.3, t.star)
      + star(23, 134, 0.92, 3.8, 0, t.star) + star(192, 100, 0.72, 3.2, 1.2, t.star) + star(193, 196, 0.86, 4.4, 2.1, tint) + star(21, 58, 0.55, 3.4, 0.6, tint)
      + wink(24, 26, 0.75, 2.9, 0.3, t.twinkle) + wink(190, 40, 0.95, 3.5, 1.7, t.twinkle) + wink(22, 210, 0.7, 3.1, 2.2, t.twinkle) + wink(194, 150, 0.6, 2.7, 1.1, t.twinkle);
  }

  // A locked gate that somebody tries: the padlock and the strokes beside the door stay hidden until then.
  const LOCK_Y = FLOOR - 104;
  function lock(c, t) {
    const x = W / 2, gold = t.sun, line = shade(gold, 0.62);
    let strokes = '';
    for (const side of [-1, 1]) {
      for (const [dy, long] of [[-34, 9], [0, 13], [34, 9]]) {
        const from = x + side * (R + 17);
        strokes += `M${from} ${LOCK_Y + dy}L${from + side * long} ${n(LOCK_Y + dy * 1.12)}`;
      }
    }
    return `<path data-part="strokes" d="${strokes}" stroke="${shade(c, t.tint)}" stroke-width="4.5" stroke-linecap="round" opacity="0"/>`
      + `<g data-part="lock" opacity="0"><path d="M${x - 11} ${LOCK_Y + 20}V${LOCK_Y + 11}a11 11 0 0 1 22 0V${LOCK_Y + 20}" fill="none" stroke="${line}" stroke-width="6.5" stroke-linecap="round"/>`
      + `<rect x="${x - 20}" y="${LOCK_Y + 17}" width="40" height="33" rx="9" fill="${gold}" stroke="${line}" stroke-width="2.6"/>`
      + `<circle cx="${x}" cy="${LOCK_Y + 30}" r="4.6" fill="${line}"/><path d="M${x} ${LOCK_Y + 31}V${LOCK_Y + 40}" stroke="${line}" stroke-width="4.4" stroke-linecap="round"/></g>`;
  }

  // options: accent, theta, theme, id (unique in the page), tile (own wall and floor),
  //          label ({d, open}: an outlined name), swing ({to, begin, length}: open and shut by itself, in
//          rounds of `length` seconds), stars (false leaves out the stars and the sunshine),
//          phase (seconds, so that neighbouring gates do not move in step),
  //          locked (adds what `rattle` needs; at rest the gate looks the same)
  function svg(options) {
    const o = { theme: 'light', theta: 0, id: 'g', tile: true, stars: true, phase: 0, ...options };
    const t = THEMES[o.theme], c = o.accent, line = shade(c, 0.72);
    const tick = (attribute, swing, pick) => `<animate attributeName="${attribute}" dur="${swing.length}s" repeatCount="indefinite" keyTimes="${swing.times}" values="${swing.angles.map(pick).join(';')}"/>`;
    const glow = (swing) => (swing ? tick('opacity', swing, (a) => n(light(a))) : '');
    const leaves = (theta, swing) => [-1, 1].map((side) => {
      const now = parts(side, theta);
      const move = (attribute, pick) => (swing ? tick(attribute, swing, pick) : '');
      const path = (name, style) => `<path data-part="${name}" data-side="${side}" d="${now[name]}" ${style}>`
        + move('d', (angle) => parts(side, angle)[name]) + (name === 'leaf' ? move('fill', (angle) => shade(c, 1 - 0.2 * light(angle))) : '') + '</path>';
      return path('leaf', `fill="${shade(c, 1 - 0.2 * light(theta))}"`)
        + path('panel', `fill="none" stroke="${line}" stroke-width="2.6" stroke-linejoin="round"`)
        + path('edge', `stroke="${line}" stroke-width="2.6"`)
        + path('knob', `stroke="${shade(c, 1.75)}" stroke-width="8" stroke-linecap="round"`);
    }).join('');
    const spill = (theta, swing) => `<polygon data-part="spill" points="${LEFT + 14},${FLOOR} ${LEFT + DOOR_W - 14},${FLOOR} ${LEFT + DOOR_W + 24},${H - 4} ${LEFT - 24},${H - 4}" fill="url(#${o.id}s)" opacity="${n(light(theta))}">`
      + glow(swing) + '</polygon>';
    const scene = (theta, swing) => spill(theta, swing)
      + (o.locked ? '<g data-part="door">' : '')
      + `<path d="${arch(LEFT - 11, TOP - 11, DOOR_W + 22, DOOR_H + 11)}" fill="${t.frame}"/>`
      + `<g clip-path="url(#${o.id}c)"><rect x="${LEFT}" y="${TOP}" width="${DOOR_W}" height="${DOOR_H}" fill="${t.sky}"/>` + (o.stars ? sunshine(t) : '')
      + `<path d="M${LEFT} ${FLOOR - 88}Q${LEFT + R - 14} ${FLOOR - 132} ${LEFT + DOOR_W} ${FLOOR - 74}V${FLOOR}H${LEFT}Z" fill="${shade(c, t.far)}"/>`
      + `<path d="M${LEFT} ${FLOOR - 40}Q${LEFT + R + 18} ${FLOOR - 82} ${LEFT + DOOR_W} ${FLOOR - 52}V${FLOOR}H${LEFT}Z" fill="${shade(c, t.near)}"/>`
      + leaves(theta, swing) + '</g>' + (o.locked ? '</g>' + lock(c, t) : '')
      + (o.stars ? `<g data-part="stars" opacity="${n(light(theta))}">${glow(swing)}${stars(c, t, o.phase)}</g>` : '');
    let body = scene(o.theta, null);
    let style = o.stars ? `<style>${MOTION}</style>` : '';
    if (o.swing) {
      // Someone who asked their system for less motion gets the open gate at once.
      style += '<style>.still{display:none}@media (prefers-reduced-motion:reduce){.still{display:inline}.moving{display:none}}</style>';
      body = `<g class="moving">${scene(0, round(o.swing.to, o.swing.begin, o.swing.length))}</g><g class="still">${scene(o.swing.to, null)}</g>`;
    }
    const tile = o.tile ? `<rect x="4" y="4" width="${W - 8}" height="${H - 8}" rx="14" fill="${t.wall}"/>`
      + `<path d="M4 ${FLOOR}H${W - 4}V${H - 18}a14 14 0 0 1-14 14H18a14 14 0 0 1-14-14Z" fill="${t.floor}"/>` : '';
    const name = o.label ? `<path d="${o.label.d}" fill="${o.label.open ? t.ink : t.mute}"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"${o.title ? ' role="img"' : ' aria-hidden="true"'}>`
      + (o.title ? `<title>${o.title}</title>` : '') + style
      + `<defs><clipPath id="${o.id}c"><path d="${arch(LEFT, TOP, DOOR_W, DOOR_H)}"/></clipPath>`
      + `<linearGradient id="${o.id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(c, t.spill)}" stop-opacity=".85"/><stop offset="1" stop-color="${shade(c, t.spill)}" stop-opacity="0"/></linearGradient></defs>`
      + tile + body + name + '</svg>';
  }

  // Turn the leaves of an svg already in the page.
  function turn(element, accent, theta) {
    for (const node of element.querySelectorAll('[data-side]')) {
      node.setAttribute('d', parts(Number(node.dataset.side), theta)[node.dataset.part]);
      if (node.dataset.part === 'leaf') node.setAttribute('fill', shade(accent, 1 - 0.2 * light(theta)));
    }
    for (const node of element.querySelectorAll('[data-part=spill],[data-part=stars]')) node.setAttribute('opacity', n(light(theta)));
  }

  // Somebody pushes a locked gate: `s` seconds after the push. The leaves give a little, hit the lock and
  // bounce; a second push does no better, and the whole door trembles. `strength` 1 is a real push (with
  // the padlock), less is a nudge in passing. Returns false once the gate is quiet again.
  const PUSHES = [[0, 15], [0.52, 20]], QUIET = 1.95;
  function rattle(element, accent, s, strength, calm) {
    const part = (name) => element.querySelector(`[data-part=${name}]`);
    const real = strength === 1;
    const done = s >= (real ? QUIET : 0.6);
    let theta = 0, shift = 0, swing = 0, force = 0;
    if (!done && !calm) {
      for (const [start, degrees] of real ? PUSHES : PUSHES.slice(0, 1)) {
        const u = s - start;
        if (u < 0) continue;
        const fade = Math.exp(-u / 0.19);
        theta += strength * degrees * Math.abs(Math.sin(2 * Math.PI * 4.6 * u)) * fade;
        shift += strength * degrees * 0.24 * Math.sin(2 * Math.PI * 9.2 * u) * fade;
        swing += degrees * 1.45 * Math.sin(2 * Math.PI * 2.7 * u) * Math.exp(-u / 0.34);
        force = Math.max(force, Math.min(1, u / 0.05) * Math.exp(-u / 0.24));
      }
    }
    turn(element, accent, theta);
    part('door').setAttribute('transform', `translate(${n(shift)} 0)`);
    const shown = !real || done ? 0 : calm ? 1 : Math.min(1, s / 0.09, (QUIET - s) / 0.25);
    const pop = calm ? 1 : 0.4 + 0.6 * Math.min(1, s / 0.13) + 0.16 * Math.sin(Math.PI * Math.min(1, s / 0.26));
    part('strokes').setAttribute('opacity', n(real ? force : 0));
    part('lock').setAttribute('opacity', n(shown));
    part('lock').setAttribute('transform', `translate(${n(W / 2 + shift)} ${LOCK_Y}) rotate(${n(swing)}) scale(${pop.toFixed(3)}) translate(${-W / 2} ${-LOCK_Y})`);
    return !done;
  }

  root.LosGate = { svg, turn, rattle, OPEN, AJAR, WIDTH: W, HEIGHT: H, LABEL_Y: FLOOR + 45 };
})(globalThis);
