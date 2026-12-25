// Confetti drawn on a see-through layer that never blocks taps. No outside library.
const COLOURS = ['#e39a00', '#d96a00', '#4b45b8', '#b3392f', '#1d7a3e', '#0b5bb5', '#e86a92'];
// No pill shapes on purpose: they could look like pills she still has to take.
const SHAPES = ['strip', 'strip', 'dot', 'petal'];
const pick = a => a[Math.floor(Math.random() * a.length)];
const between = (a, b) => a + Math.random() * (b - a);

let canvas, ctx, bits = [], frame = 0, last = 0;

function piece(x, y, vx, vy, delay = 0) {
  bits.push({ x, y, vx, vy, delay, age: 0, size: between(9, 17), colour: pick(COLOURS), shape: pick(SHAPES),
    angle: between(0, 6.3), spin: between(-4, 4), flip: between(0, 6.3), sway: between(0, 6.3) });
}

function draw(b) {
  const s = b.size;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);
  ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(b.flip))); // tumbling
  ctx.fillStyle = b.colour;
  ctx.beginPath();
  if (b.shape === 'strip') ctx.rect(-s / 2, -s / 4, s, s / 2);
  else if (b.shape === 'dot') ctx.arc(0, 0, s / 2.6, 0, 7);
  else ctx.ellipse(0, 0, s / 1.6, s / 3.4, 0, 0, 7);
  ctx.fill();
  ctx.restore();
}

function tick(t) {
  const dt = Math.min((t - last) / 1000, 0.04); last = t;
  const w = innerWidth, h = innerHeight;
  ctx.clearRect(0, 0, w, h);
  bits = bits.filter(b => b.y < h + 30 && b.age < 9);
  for (const b of bits) {
    if ((b.delay -= dt) > 0) continue;
    b.age += dt;
    const drag = Math.exp(-1.7 * dt);
    b.vx *= drag; b.vy = b.vy * drag + 420 * dt; // settles into a slow, easy-to-see fall
    b.x += (b.vx + Math.sin(b.sway + b.age * 2.5) * 32) * dt;
    b.y += b.vy * dt;
    b.angle += b.spin * dt; b.flip += 5 * dt;
    draw(b);
  }
  if (bits.length) frame = requestAnimationFrame(tick);
  else { frame = 0; canvas.remove(); }
}

function start() {
  canvas ??= Object.assign(document.createElement('canvas'), { id: 'confetti' });
  canvas.setAttribute('aria-hidden', 'true');
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = innerWidth * scale; canvas.height = innerHeight * scale;
  ctx = canvas.getContext('2d'); ctx.setTransform(scale, 0, 0, scale, 0, 0);
  document.body.append(canvas);
  if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
}

// People who turned on Reduce Motion in iPhone settings get no confetti.
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A small burst from one spot: one set of pills checked off. */
export function burst(x, y) {
  if (calm()) return;
  for (let i = 0; i < 28; i++) piece(x, y, between(-420, 160), between(-620, -180));
  start();
}

/** Everything is done: two side cannons, then a gentle shower. */
export function celebrate() {
  if (calm()) return;
  const w = innerWidth, h = innerHeight, reach = Math.min(w, 700);
  for (const wave of [0, 0.7]) for (let i = 0; i < 45; i++) {
    piece(-10, h * 0.7, between(0.3, 2) * reach, between(-2, -0.7) * h, wave);
    piece(w + 10, h * 0.7, -between(0.3, 2) * reach, between(-2, -0.7) * h, wave);
  }
  for (let i = 0; i < 70; i++) piece(between(0, w), -20, 0, between(20, 120), between(0.8, 3.5));
  start();
}
