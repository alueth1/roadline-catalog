const palettes = [
  ['#372023', '#e0784d', '#ffcc84', '#512d31', '#1b1f23', '#382b2c'],
  ['#162221', '#619787', '#d9d39d', '#304b45', '#142728', '#304441'],
  ['#262238', '#8e6498', '#ffbc87', '#493650', '#1e2036', '#363247'],
  ['#18232e', '#6086ad', '#e3c499', '#3e4c63', '#162432', '#2c3848'],
];

export function mockArtwork(id) {
  const index = Number(id.split('-').at(-1)) % palettes.length;
  const [night, sky, sun, ridge, ground, road] = palettes[index] ?? palettes[0];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 400;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 261);
  gradient.addColorStop(0, night);
  gradient.addColorStop(.68, sky);
  gradient.addColorStop(1, sun);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 400, 400);

  const sunX = 266 - index * 14;
  const sunY = 148 + index * 6;
  const glow = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 126);
  glow.addColorStop(0, sun + 'b0');
  glow.addColorStop(1, sun + '00');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 400, 272);
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 44, 0, Math.PI * 2);
  ctx.fill();

  let seed = 173 + index * 43;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }

  for (let layer = 0; layer < 4; layer++) {
    const baseline = 215 + layer * 17;
    ctx.fillStyle = layer < 2 ? ridge : ground;
    ctx.globalAlpha = .42 + layer * .19;
    ctx.beginPath();
    ctx.moveTo(-5, baseline);
    for (let x = 0; x <= 406; x += 4) {
      const hills = Math.sin(x / (40 - layer * 5) + layer * 2) * (13 + layer * 4);
      const edges = Math.sin(x / 12 + layer * 7) * 7 + random() * (4 + layer);
      ctx.lineTo(x, baseline + hills + edges);
    }
    ctx.lineTo(406, 400);
    ctx.lineTo(-5, 400);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const roadGradient = ctx.createLinearGradient(0, 218, 0, 400);
  roadGradient.addColorStop(0, ridge);
  roadGradient.addColorStop(1, road);
  ctx.fillStyle = roadGradient;
  ctx.beginPath();
  ctx.moveTo(193, 246);
  ctx.bezierCurveTo(280, 274, 112, 277, 154, 313);
  ctx.bezierCurveTo(184, 343, 345, 366, 374, 400);
  ctx.lineTo(214, 400);
  ctx.bezierCurveTo(161, 365, 95, 344, 108, 312);
  ctx.bezierCurveTo(122, 280, 252, 270, 193, 246);
  ctx.fill();

  ctx.strokeStyle = sun + 'a8';
  ctx.lineWidth = 2;
  ctx.setLineDash([13, 9, 9, 7, 5, 5, 4, 4]);
  ctx.beginPath();
  ctx.moveTo(288, 411);
  ctx.bezierCurveTo(237, 368, 124, 346, 131, 314);
  ctx.bezierCurveTo(137, 283, 265, 268, 193, 246);
  ctx.stroke();
  ctx.setLineDash([]);

  for (let i = 0; i < 16_000; i++) {
    ctx.fillStyle = random() > .52 ? '#fff1d414' : '#12151c17';
    ctx.fillRect(random() * 400, random() * 400, random() * 2.4 + .3, .65);
  }
  return canvas.toDataURL('image/webp', .83);
}
