(() => {
  'use strict';

  const LEVELS = [
    { radius: 18, branches: 4, color: '#91e6ff', light: '#e5fbff', name: 'Льдинка' },
    { radius: 26, branches: 6, color: '#75baff', light: '#d9efff', name: 'Иней' },
    { radius: 36, branches: 8, color: '#b5a0ff', light: '#eee6ff', name: 'Снежный цветок' },
    { radius: 49, branches: 10, color: '#ff9fd7', light: '#ffe1f1', name: 'Зимняя звезда' },
    { radius: 66, branches: 12, color: '#ffd078', light: '#fff2c7', name: 'Снежный король' }
  ];
  const POINTS = [0, 10, 30, 90, 270];
  const FLOOR = 12;
  const CEILING = 58;
  const CEILING_HOLD = .35;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const radiusFor = (level, width) => LEVELS[level - 1].radius * (width < 420 ? .84 : 1);

  // The simulation uses CSS pixels and fixed-size time steps. Rendering is independent.
  class SnowWorld {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.reset();
    }

    reset() {
      this.bodies = [];
      this.activeId = null;
      this.nextId = 1;
      this.score = 0;
      this.merges = 0;
      this.highest = 1;
      this.ceilingTime = 0;
      this.state = 'playing';
      this.events = [];
      for (const fraction of [.24, .52, .78]) {
        const body = this.makeBody(1, this.width * fraction, 0);
        body.y = this.height - FLOOR - body.r;
        this.bodies.push(body);
      }
    }

    makeBody(level, x, y) {
      const r = radiusFor(level, this.width);
      return { id: this.nextId++, level, r, x: clamp(x, r, this.width - r), y,
        vx: 0, vy: 0, angle: 0, landed: false };
    }

    drop(level, x) {
      if (this.state !== 'playing' || this.activeId !== null || !Number.isInteger(level) || level < 1 || level > 4) return false;
      const r = radiusFor(level, this.width);
      const body = this.makeBody(level, x, CEILING + r + 8);
      this.bodies.push(body);
      this.activeId = body.id;
      return true;
    }

    land(body) {
      body.landed = true;
      if (this.activeId === body.id) this.activeId = null;
    }

    resize(width, height) {
      const oldWidth = this.width;
      const oldHeight = this.height;
      this.width = width;
      this.height = height;
      for (const b of this.bodies) {
        b.r = radiusFor(b.level, width);
        b.x = clamp(b.x / oldWidth * width, b.r, width - b.r);
        b.y = clamp(height - (oldHeight - b.y), b.r, height - FLOOR - b.r);
      }
    }

    merge(a, b) {
      const level = a.level + 1;
      const merged = this.makeBody(level, (a.x + b.x) / 2, (a.y + b.y) / 2);
      merged.y = clamp(merged.y, merged.r, this.height - FLOOR - merged.r);
      merged.vx = (a.vx + b.vx) * .32;
      merged.vy = Math.min(0, (a.vy + b.vy) * .18);
      merged.landed = true;
      if (this.activeId === a.id || this.activeId === b.id) this.activeId = null;
      this.bodies = this.bodies.filter(body => body.id !== a.id && body.id !== b.id);
      this.bodies.push(merged);
      this.score += POINTS[level - 1];
      this.merges++;
      this.highest = Math.max(this.highest, level);
      this.events.push({ type: 'merge', level, x: merged.x, y: merged.y });
    }

    step(dt) {
      if (this.state !== 'playing' || dt <= 0) return;
      const steps = Math.ceil(Math.min(dt, .05) / (1 / 120));
      const h = Math.min(dt, .05) / steps;
      for (let n = 0; n < steps && this.state === 'playing'; n++) this.integrate(h);
    }

    integrate(h) {
      for (const b of this.bodies) {
        b.vy = Math.min(760, b.vy + 760 * h);
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.vx *= Math.pow(.96, h * 60);
        b.angle += b.vx / b.r * h;
        this.bound(b, h);
      }
      // Resolve one merge at a time so new bodies can participate in a chain.
      for (let pass = 0; pass < 3; pass++) {
        let merged = false;
        pairLoop: for (let i = 0; i < this.bodies.length; i++) {
          for (let j = i + 1; j < this.bodies.length; j++) {
            const a = this.bodies[i];
            const b = this.bodies[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let distance = Math.hypot(dx, dy);
            const reach = a.r + b.r;
            if (distance > reach + .25) continue;
            if (a.level === b.level && a.level < 5) {
              this.merge(a, b);
              merged = true;
              break pairLoop;
            }
            this.land(a);
            this.land(b);
            if (distance < .001) { dx = .1; dy = 1; distance = Math.hypot(dx, dy); }
            const nx = dx / distance;
            const ny = dy / distance;
            const invA = 1 / (a.r * a.r);
            const invB = 1 / (b.r * b.r);
            const sum = invA + invB;
            const overlap = Math.max(0, reach - distance);
            const correction = overlap * .85 / sum;
            a.x -= nx * correction * invA;
            a.y -= ny * correction * invA;
            b.x += nx * correction * invB;
            b.y += ny * correction * invB;
            const speed = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (speed < 0) {
              const impulse = -1.12 * speed / sum;
              a.vx -= impulse * nx * invA;
              a.vy -= impulse * ny * invA;
              b.vx += impulse * nx * invB;
              b.vy += impulse * ny * invB;
            }
            // A perfectly vertical balance tips to one side under gravity.
            if (Math.abs(nx) < .12 && Math.abs(ny) > .9) {
              const upper = a.y < b.y ? a : b;
              upper.vx += (upper.id % 2 ? 1 : -1) * 55 * h * 60;
            }
          }
        }
        if (!merged) break;
      }
      for (const b of this.bodies) {
        this.bound(b, h);
      }
      this.checkCeiling(h);
    }

    checkCeiling(h) {
      const touches = this.bodies.some(b => b.landed && b.y - b.r <= CEILING && Math.abs(b.vy) < 70);
      this.ceilingTime = touches ? this.ceilingTime + h : 0;
      if (this.ceilingTime >= CEILING_HOLD) {
        this.state = 'won';
        this.activeId = null;
        this.events.push({ type: 'ceiling' });
      }
    }

    bound(b, h) {
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * .3; }
      if (b.x > this.width - b.r) { b.x = this.width - b.r; b.vx = -Math.abs(b.vx) * .3; }
      const floor = this.height - FLOOR;
      if (b.y + b.r >= floor) {
        b.y = floor - b.r;
        if (b.vy > 0) b.vy = b.vy > 95 ? -b.vy * .12 : 0;
        b.vx *= Math.pow(.90, h * 60);
        this.land(b);
      }
      if (b.y < b.r) { b.y = b.r; b.vy = Math.max(0, b.vy); }
    }
  }

  // Both the interface and the canvas use the same branch counts and colors.
  function flakePaths(branches) {
    const arms = [];
    for (let i = 0; i < branches; i++) {
      const angle = i * Math.PI * 2 / branches;
      const c = Math.cos(angle), s = Math.sin(angle);
      const p = (x, y) => [x * c - y * s, x * s + y * c];
      const lines = [
        [p(0, 0), p(0, -1)],
        [p(-.24, -.64), p(0, -.43), p(.24, -.64)],
        [p(-.15, -.88), p(0, -.73), p(.15, -.88)]
      ];
      arms.push(...lines);
    }
    return arms;
  }

  const PATHS = LEVELS.map(level => flakePaths(level.branches));
  const SPECTRUM = ['#f3a5bb', '#ffc58f', '#f4e3a2', '#a8e1b4', '#98dfeb', '#a9baff', '#d2adf2'];
  let svgId = 0;

  function metalStops(level) {
    const config = LEVELS[level - 1];
    const colors = SPECTRUM.map((_, i) => SPECTRUM[(i + (level - 1) * 2) % SPECTRUM.length]);
    return [
      [0, '#f4f4ff'], [.12, config.color], [.23, colors[0]], [.33, colors[1]],
      [.43, colors[2]], [.49, '#f9f4ed'], [.55, colors[3]], [.65, colors[4]],
      [.75, colors[5]], [.84, colors[6]], [.91, config.light], [1, config.color]
    ];
  }

  function flakeSvg(level) {
    const config = LEVELS[level - 1];
    const id = `flake-metal-${++svgId}`;
    const d = PATHS[level - 1].map(line => line.map(([x, y], i) =>
      `${i ? 'L' : 'M'}${(20 + x * 17).toFixed(2)} ${(20 + y * 17).toFixed(2)}`).join('')).join('');
    const stops = metalStops(level).map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join('');
    return `<svg viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="${id}" x1="3" y1="4" x2="37" y2="36" gradientUnits="userSpaceOnUse">${stops}</linearGradient></defs><path d="${d}" fill="none" stroke="url(#${id})" stroke-width="${level > 3 ? 1.5 : 2}" stroke-linecap="round" stroke-linejoin="round"/><circle cx="20" cy="20" r="2.5" fill="${config.light}"/></svg>`;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SnowWorld, LEVELS, radiusFor, CEILING, CEILING_HOLD };
  }
  if (typeof document === 'undefined') return;

  const byId = id => document.getElementById(id);
  const canvas = byId('gameCanvas');
  const ctx = canvas.getContext('2d');
  const overlay = byId('readyOverlay');
  const help = byId('helpDialog');
  const finale = byId('finale');
  const levelList = byId('levels');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let world;
  let width = 0, height = 0, pointerX = 0;
  let phase = 'ready';
  let current = 1, next = 1;
  let lastTime = 0, convergeAge = 0, finaleAge = 0;
  let convergeFrom = [], weather = null;
  let touchStart = null;
  let sparks = [];
  let lastUiKey = '';

  byId('introFlake').innerHTML = flakeSvg(4);
  byId('startArt').innerHTML = flakeSvg(3);
  byId('flyingFlake').innerHTML = flakeSvg(5);
  levelList.innerHTML = LEVELS.map((level, index) => `<li class="level" id="level${index + 1}"><span class="level-icon">${flakeSvg(index + 1)}</span><span class="level-copy"><strong>${index + 1}. ${level.name}</strong><small>${level.branches} ${level.branches === 4 ? 'веточки' : 'веточек'}</small></span><span class="level-state" aria-hidden="true">○</span></li>`).join('');

  function rollLevel() {
    const roll = Math.random();
    return roll < .62 ? 1 : roll < .89 ? 2 : roll < .975 ? 3 : 4;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const oldWidth = width;
    width = rect.width;
    height = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (world) world.resize(width, height);
    else world = new SnowWorld(width, height);
    pointerX = oldWidth ? pointerX / oldWidth * width : width / 2;
    pointerX = clamp(pointerX, radiusFor(current, width), width - radiusFor(current, width));
  }

  function updateUi() {
    const key = `${phase}:${world.score}:${world.merges}:${world.highest}:${next}`;
    if (key === lastUiKey) return;
    lastUiKey = key;
    byId('score').textContent = world.score;
    byId('merges').textContent = world.merges;
    byId('nextIcon').innerHTML = flakeSvg(next);
    byId('nextLabel').textContent = `Уровень ${next}`;
    byId('progressLabel').textContent = `${world.highest} из 5`;
    for (let level = 1; level <= 5; level++) {
      const row = byId(`level${level}`);
      const unlocked = level <= world.highest;
      row.classList.toggle('unlocked', unlocked);
      row.querySelector('.level-state').textContent = unlocked ? '✓' : '○';
    }
    const status = { ready: 'Готово к игре', playing: 'Снегопад идёт', converging: 'Общее слияние', won: 'Победа!' }[phase];
    byId('statusText').textContent = status;
    byId('statusDot').classList.toggle('playing', phase === 'playing');
    byId('restartButton').disabled = phase !== 'playing';
  }

  function start() {
    finale.hidden = true;
    finale.classList.remove('finished');
    document.querySelector('main').inert = false;
    document.querySelector('header').inert = false;
    byId('helpButton').disabled = false;
    world.reset();
    current = 1;
    next = rollLevel();
    pointerX = width / 2;
    sparks = [];
    weather = null;
    convergeFrom = [];
    phase = 'playing';
    overlay.hidden = true;
    lastTime = 0;
    updateUi();
    canvas.focus({ preventScroll: true });
  }

  function drop() {
    if (phase !== 'playing' || help.open) return;
    if (world.drop(current, pointerX)) {
      current = next;
      next = rollLevel();
      updateUi();
    }
  }

  function positionAt(clientX) {
    const rect = canvas.getBoundingClientRect();
    const r = radiusFor(current, width);
    pointerX = clamp(clientX - rect.left, r, width - r);
  }

  function handleEvents() {
    const events = world.events.splice(0);
    for (const event of events) {
      if (event.type === 'merge' && !reducedMotion.matches) {
        sparks.push({ x: event.x, y: event.y, level: event.level, age: 0, seed: Math.random() * 1000 });
        if (sparks.length > 24) sparks.shift();
      }
      if (event.type === 'ceiling') {
        phase = 'converging';
        convergeAge = 0;
        convergeFrom = world.bodies.map(body => ({ ...body }));
        byId('helpButton').disabled = true;
        if (reducedMotion.matches) startFinale();
      }
    }
    if (events.length) updateUi();
  }

  function finishFinale() {
    finale.classList.add('finished');
    byId('playAgain').focus({ preventScroll: true });
  }

  function startFinale() {
    phase = 'won';
    finaleAge = 0;
    finale.hidden = false;
    document.querySelector('main').inert = true;
    document.querySelector('header').inert = true;
    if (reducedMotion.matches) finishFinale();
    else weather = new WinterWeather(byId('weatherCanvas'));
    updateUi();
  }

  // Multiscale relief and fine ice grains are generated locally once per viewport.
  function makeSnowTexture(width, height) {
    const scale = Math.min(1, Math.sqrt(1400000 / (width * height)));
    const surface = document.createElement('canvas');
    surface.width = Math.max(1, Math.round(width * scale));
    surface.height = Math.max(1, Math.round(height * scale));
    const pen = surface.getContext('2d');
    const w = surface.width, h = surface.height;
    let seed = 87219;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    function layer(cell) {
      const cols = Math.ceil(w / cell) + 3;
      const rows = Math.ceil(h / cell) + 3;
      const grid = Float32Array.from({ length: cols * rows }, () => random() * 2 - 1);
      return (x, y) => {
        const gx = x / cell, gy = y / cell;
        const ix = Math.floor(gx), iy = Math.floor(gy);
        let fx = gx - ix, fy = gy - iy;
        fx = fx * fx * (3 - 2 * fx);
        fy = fy * fy * (3 - 2 * fy);
        const i = iy * cols + ix;
        const top = grid[i] * (1 - fx) + grid[i + 1] * fx;
        const bottom = grid[i + cols] * (1 - fx) + grid[i + cols + 1] * fx;
        return top * (1 - fy) + bottom * fy;
      };
    }
    const drift = layer(88), clump = layer(25), grain = layer(6);
    const image = pen.createImageData(w, h);
    const data = image.data;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i += 4) {
        const a = drift(x, y), b = clump(x, y), c = grain(x, y);
        const relief = (clump(x + 2, y + 2) - b) * 32 + (grain(x + 1, y + 1) - c) * 20;
        const sparkle = random();
        const light = clamp(235 + a * 12 + b * 9 + c * 6 + relief + (sparkle - .5) * 22, 198, 255);
        data[i] = light - 8;
        data[i + 1] = light - 3;
        data[i + 2] = Math.min(255, light + 3);
        data[i + 3] = 255;
      }
    }
    pen.putImageData(image, 0, 0);
    for (let i = 0; i < w * h / 32; i++) {
      const x = random() * w, y = random() * h;
      const size = .5 + random() * 1.8;
      pen.fillStyle = random() > .36 ? '#ffffffb0' : '#829eb645';
      pen.fillRect(x, y, size, size * (.35 + random() * .6));
    }
    // Small faceted clumps catch light on one edge and cast a soft blue shadow.
    for (let i = 0; i < w * h / 650; i++) {
      const x = random() * w, y = random() * h;
      const radius = 1.5 + random() * 4.5;
      const shadow = pen.createRadialGradient(x, y + radius * .4, 0, x, y + radius * .4, radius * 1.3);
      shadow.addColorStop(0, '#7896b04a');
      shadow.addColorStop(1, '#7896b000');
      pen.fillStyle = shadow;
      pen.fillRect(x - radius * 1.3, y - radius, radius * 2.6, radius * 2.6);
      pen.fillStyle = '#ffffffa0';
      for (let j = 0; j < 3; j++) {
        const px = x + (random() - .5) * radius;
        const py = y + (random() - .6) * radius;
        pen.beginPath();
        pen.moveTo(px, py - radius * .35);
        pen.lineTo(px + radius * .5, py);
        pen.lineTo(px, py + radius * .2);
        pen.lineTo(px - radius * .4, py);
        pen.closePath();
        pen.fill();
      }
    }
    return surface;
  }

  class WinterWeather {
    constructor(canvas) {
      this.canvas = canvas;
      this.pen = canvas.getContext('2d');
      this.width = 0;
      this.height = 0;
      this.resize();
    }

    resize() {
      const w = window.innerWidth, h = window.innerHeight;
      if (w === this.width && h === this.height) return;
      this.width = w;
      this.height = h;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      this.canvas.width = Math.round(w * ratio);
      this.canvas.height = Math.round(h * ratio);
      this.pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      this.texture = makeSnowTexture(w, h);
    }

    draw(age) {
      this.resize();
      const p = this.pen, w = this.width, h = this.height;
      p.clearRect(0, 0, w, h);
      if (age < .55 || age >= 7.6) return;
      if (age < 2.15) {
        const t = clamp((age - .55) / 1.6, 0, 1);
        const radius = Math.hypot(w, h) * .63 * (1 - Math.pow(1 - t, 2));
        p.save();
        p.beginPath();
        for (let i = 0; i <= 480; i++) {
          const angle = i * Math.PI * 2 / 480;
          const rough = 1 + .035 * Math.sin(angle * 19) + .025 * Math.sin(angle * 37 + 2);
          const x = w / 2 + Math.cos(angle) * radius * rough;
          const y = h / 2 + Math.sin(angle) * radius * rough;
          if (i === 0) p.moveTo(x, y); else p.lineTo(x, y);
        }
        p.closePath();
        p.clip();
        p.drawImage(this.texture, 0, 0, w, h);
        p.restore();
        return;
      }
      if (age < 3.2) {
        p.drawImage(this.texture, 0, 0, w, h);
        return;
      }
      const melt = clamp((age - 3.2) / 4.4, 0, 1);
      const front = -85 + melt * (h + 180);
      const edge = x => front + (Math.sin(x / 47 + melt * 4) * 17 + Math.sin(x / 19 - melt * 3) * 7);
      p.save();
      p.beginPath();
      p.moveTo(0, edge(0));
      for (let x = 8; x < w; x += 8) p.lineTo(x, edge(x));
      p.lineTo(w, edge(w));
      p.lineTo(w, h + 1);
      p.lineTo(0, h + 1);
      p.closePath();
      p.clip();
      p.drawImage(this.texture, 0, 0, w, h);
      p.restore();
      // Uneven transparent rivulets lead the melting edge down the glass.
      const count = Math.max(5, Math.round(w / 75));
      const fade = Math.min(1, melt * 12, (1 - melt) * 9);
      for (let i = 0; i < count; i++) {
        const center = (i + .45 + .22 * Math.sin(i * 8.3)) * w / count;
        const start = edge(center) - 25 - (i % 3) * 13;
        const length = 145 + (i * 73 % 210);
        const size = 4 + (i * 7 % 11);
        const left = [], right = [];
        for (let j = 0; j <= 24; j++) {
          const t = j / 24;
          const y = start + t * length;
          const x = center + Math.sin(t * 5 + i * 2 + melt * 5) * size * .5;
          const half = size * (.35 + .65 * Math.sin(t * Math.PI)) * (1 - .85 * Math.pow(t, 7));
          left.push([x - half, y]);
          right.push([x + half, y]);
        }
        const path = new Path2D();
        path.moveTo(...left[0]);
        for (const point of left.slice(1)) path.lineTo(...point);
        for (const point of right.reverse()) path.lineTo(...point);
        path.closePath();
        p.save();
        p.globalAlpha = fade;
        const shine = p.createLinearGradient(center - size, 0, center + size, 0);
        shine.addColorStop(0, '#769caf75');
        shine.addColorStop(.18, '#eaffffcf');
        shine.addColorStop(.35, '#a3d8e74d');
        shine.addColorStop(.7, '#c6ecf735');
        shine.addColorStop(.91, '#f4ffffa8');
        shine.addColorStop(1, '#82a8bc70');
        p.fillStyle = shine;
        p.fill(path);
        p.save();
        p.clip(path);
        p.globalAlpha = fade * .13;
        p.drawImage(this.texture, center - size - 3, start - 9, size * 3, length + 12);
        p.restore();
        // Moving glints and small lenses make the meltwater run down the glass.
        p.strokeStyle = '#f2ffff95';
        p.lineWidth = Math.max(.8, size * .12);
        p.beginPath();
        for (let j = 3; j < left.length - 4; j++) {
          const [x, y] = left[j];
          if (j === 3) p.moveTo(x + 1, y); else p.lineTo(x + 1, y);
        }
        p.stroke();
        for (let j = 0; j < 3; j++) {
          const t = ((age * ( .62 + (i % 3) * .09) + j / 3 + i * .17) % 1);
          const x = center + Math.sin(t * 5 + i * 2 + melt * 5) * size * .5;
          const y = start + t * length;
          const r = 1.1 + ((i + j * 3) % 4) * .45;
          p.fillStyle = '#88b4ca80';
          p.beginPath(); p.ellipse(x + .7, y + 1, r, r * 2.1, 0, 0, Math.PI * 2); p.fill();
          p.fillStyle = '#f2ffffd0';
          p.beginPath(); p.ellipse(x - .4, y - .5, r * .65, r * 1.5, 0, 0, Math.PI * 2); p.fill();
        }
        const tip = left[left.length - 1];
        p.fillStyle = '#d6f5ffb0';
        p.beginPath();
        p.ellipse(tip[0] + size * .2, tip[1] + 8, size * .35, size * .65, 0, 0, Math.PI * 2);
        p.fill();
        p.restore();
      }
    }
  }

  function drawFlake(x, y, r, level, angle = 0, alpha = 1) {
    const config = LEVELS[level - 1];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha;
    const glow = ctx.createRadialGradient(0, 0, r * .05, 0, 0, r * 1.45);
    glow.addColorStop(0, `${config.color}66`);
    glow.addColorStop(.65, `${config.color}20`);
    glow.addColorStop(1, `${config.color}00`);
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.45, 0, Math.PI * 2); ctx.fill();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const metal = ctx.createLinearGradient(-r, -r, r, r);
    for (const [offset, color] of metalStops(level)) metal.addColorStop(offset, color);
    ctx.strokeStyle = metal;
    ctx.lineWidth = Math.max(1.3, r * .075);
    ctx.shadowColor = config.color;
    ctx.shadowBlur = r * .22;
    ctx.beginPath();
    for (const line of PATHS[level - 1]) {
      line.forEach(([px, py], i) => i ? ctx.lineTo(px * r, py * r) : ctx.moveTo(px * r, py * r));
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = alpha * .65;
    ctx.strokeStyle = config.light;
    ctx.lineWidth = Math.max(.7, r * .026);
    ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = config.light;
    ctx.beginPath(); ctx.arc(0, 0, r * .13, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawElectric(x, y, radius, strength, seed, age) {
    if (strength <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp(strength, 0, 1);
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(x, y, 0, x, y, radius * 2.2);
    glow.addColorStop(0, '#ffffffcc');
    glow.addColorStop(.24, '#c5f6ff70');
    glow.addColorStop(1, '#66cfff00');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2); ctx.fill();
    const jitter = Math.floor(age * 20);
    for (let arm = 0; arm < 7; arm++) {
      const angle = arm * Math.PI * 2 / 7 + seed;
      const length = radius * (1.05 + .3 * Math.sin(seed + arm * 12));
      const points = [];
      for (let j = 0; j <= 6; j++) {
        const t = j / 6;
        const offset = Math.sin(seed * 3 + arm * 19 + j * 7 + jitter * 2) * radius * .15 * Math.sin(t * Math.PI);
        points.push([x + Math.cos(angle) * length * t - Math.sin(angle) * offset,
          y + Math.sin(angle) * length * t + Math.cos(angle) * offset]);
      }
      ctx.beginPath();
      ctx.moveTo(...points[0]);
      for (const point of points.slice(1)) ctx.lineTo(...point);
      ctx.strokeStyle = '#b7edff';
      ctx.lineWidth = 3.5;
      ctx.shadowColor = '#8ee8ff';
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.15;
      ctx.stroke();
      if (arm % 2 === 0) {
        const [bx, by] = points[3];
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(angle + .7) * radius * .22, by + Math.sin(angle + .7) * radius * .22);
        ctx.lineTo(bx + Math.cos(angle + .9) * radius * .4, by + Math.sin(angle + .9) * radius * .4);
        ctx.lineWidth = .9;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawCeiling() {
    ctx.save();
    ctx.strokeStyle = '#e0edff9c';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.moveTo(0, CEILING + .5); ctx.lineTo(width, CEILING + .5); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '600 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#d7eaff';
    ctx.fillText('Потолок', width - 10, CEILING - 6);
    ctx.restore();
  }

  function drawConvergence() {
    const t = clamp(convergeAge / 2.15, 0, 1);
    const cx = width / 2, cy = height / 2;
    for (let i = 0; i < convergeFrom.length; i++) {
      const b = convergeFrom[i];
      const local = clamp((t - (i % 5) * .025) / .86, 0, 1);
      const ease = local * local * (3 - 2 * local);
      const x = b.x + (cx - b.x) * ease + Math.sin(local * Math.PI) * Math.sin(i * 2.4) * 24;
      const y = b.y + (cy - b.y) * ease;
      const alpha = 1 - clamp((local - .66) / .34, 0, 1);
      if (alpha > 0) drawFlake(x, y, b.r * (1 - ease * .38), b.level, b.angle + ease * 2, alpha);
      if (i < 16 && local > .15 && local < .9) {
        ctx.save();
        ctx.globalAlpha = Math.sin(local * Math.PI) * .55;
        ctx.strokeStyle = '#e0f9ff';
        ctx.shadowColor = '#a4edff';
        ctx.shadowBlur = 7;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let j = 1; j <= 6; j++) {
          const u = j / 6;
          const jitter = Math.sin(i * 7 + j * 13 + Math.floor(convergeAge * 12)) * 8 * Math.sin(u * Math.PI);
          ctx.lineTo(x + (cx - x) * u + jitter, y + (cy - y) * u - jitter);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
    if (t > .48) {
      const grow = clamp((t - .48) / .52, 0, 1);
      const r = Math.min(width, height) * (.04 + .34 * grow);
      drawFlake(cx, cy, r, 5, grow * .35, Math.min(1, grow * 4));
      drawElectric(cx, cy, r * .8, Math.sin(grow * Math.PI) * .85, 2, convergeAge);
    }
  }

  function render(dt) {
    if (!world) return;
    ctx.clearRect(0, 0, width, height);
    drawCeiling();
    ctx.save();
    ctx.strokeStyle = '#9ddbf466';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, height - FLOOR + .5); ctx.lineTo(width, height - FLOOR + .5); ctx.stroke();
    ctx.restore();
    if (phase === 'playing' && world.activeId === null && !help.open) {
      const r = radiusFor(current, width);
      const y = CEILING + r + 8;
      ctx.save();
      ctx.strokeStyle = '#c4efff45';
      ctx.setLineDash([4, 7]);
      ctx.beginPath(); ctx.moveTo(pointerX, y + r + 8); ctx.lineTo(pointerX, height - FLOOR); ctx.stroke();
      ctx.restore();
      drawFlake(pointerX, y, r, current, 0, .88);
    }
    if (phase === 'converging') drawConvergence();
    else for (const b of world.bodies) drawFlake(b.x, b.y, b.r, b.level, b.angle);
    sparks = sparks.filter(spark => {
      spark.age += dt;
      const t = spark.age / .72;
      if (t >= 1) return false;
      const strength = Math.pow(1 - t, 1.4);
      drawElectric(spark.x, spark.y, LEVELS[spark.level - 1].radius * (1 + t * .7), strength, spark.seed, spark.age);
      ctx.save();
      ctx.globalAlpha = strength * .7;
      ctx.strokeStyle = '#eaffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(spark.x, spark.y, 12 + t * 47, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      return true;
    });
  }

  function frame(time) {
    const dt = lastTime ? Math.min((time - lastTime) / 1000, .05) : 0;
    lastTime = time;
    if (phase === 'playing' && !help.open && !document.hidden) {
      world.step(dt);
      handleEvents();
    }
    if (phase === 'converging' && !document.hidden) {
      convergeAge += dt;
      if (convergeAge >= 2.4) startFinale();
    }
    if (phase === 'won' && weather && !document.hidden && !finale.classList.contains('finished')) {
      finaleAge += dt;
      weather.draw(finaleAge);
      if (finaleAge >= 7.6) finishFinale();
    }
    render(dt);
    window.requestAnimationFrame(frame);
  }

  canvas.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch' || touchStart) positionAt(event.clientX);
  });
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || phase !== 'playing') return;
    positionAt(event.clientX);
    if (event.pointerType === 'touch') touchStart = { x: event.clientX, y: event.clientY };
    else drop();
  });
  canvas.addEventListener('pointerup', event => {
    if (event.pointerType === 'touch' && touchStart) {
      if (Math.hypot(event.clientX - touchStart.x, event.clientY - touchStart.y) < 18) {
        positionAt(event.clientX);
        drop();
      }
      touchStart = null;
    }
  });
  canvas.addEventListener('pointercancel', () => { touchStart = null; });
  canvas.addEventListener('keydown', event => {
    if (phase !== 'playing' || help.open) return;
    const r = radiusFor(current, width);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      pointerX = clamp(pointerX + (event.key === 'ArrowLeft' ? -18 : 18), r, width - r);
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) drop();
    }
  });
  byId('startButton').addEventListener('click', start);
  byId('restartButton').addEventListener('click', start);
  byId('playAgain').addEventListener('click', start);
  byId('helpButton').addEventListener('click', () => help.showModal());
  byId('closeHelp').addEventListener('click', () => help.close());
  byId('helpDone').addEventListener('click', () => help.close());
  document.addEventListener('visibilitychange', () => { lastTime = 0; });

  resize();
  new ResizeObserver(resize).observe(byId('arena'));
  updateUi();
  window.requestAnimationFrame(frame);
})();
