// 命中粒子:轻量对象池,Canvas 上绘制星星 / 爱心 / 音符 / 圆点飞散。

const CONFETTI = ['#ff5fa8', '#ffb020', '#22c98b', '#6a7bff', '#ffe14d', '#35c6f4'];
const SHAPES = ['star', 'heart', 'dot', 'note'];

function path(ctx, shape, r) {
  ctx.beginPath();
  if (shape === 'star') {
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const d = i % 2 ? r * 0.48 : r;
      ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    ctx.closePath();
  } else if (shape === 'heart') {
    ctx.moveTo(0, r);
    ctx.bezierCurveTo(-r * 1.8, -r * 0.3, -r * 0.8, -r * 1.3, 0, -r * 0.4);
    ctx.bezierCurveTo(r * 0.8, -r * 1.3, r * 1.8, -r * 0.3, 0, r);
  } else if (shape === 'note') {
    ctx.ellipse(-r * 0.3, r * 0.6, r * 0.55, r * 0.4, 0, 0, Math.PI * 2);
    ctx.rect(r * 0.05, -r, r * 0.25, r * 1.6);
    ctx.rect(r * 0.05, -r, r * 0.8, r * 0.35);
  } else {
    ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
  }
}

export class ParticleSystem {
  constructor() { this.list = []; }

  spawn(x, y, color, n = 12) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 380;
      this.list.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 160,
        size: 6 + Math.random() * 7,
        shape: SHAPES[Math.floor(Math.random() * SHAPES.length)],
        life: 1,
        decay: 1.8 + Math.random() * 1.4,
        color: Math.random() < 0.4 ? color : CONFETTI[Math.floor(Math.random() * CONFETTI.length)],
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 10,
      });
    }
    if (this.list.length > 400) this.list.splice(0, this.list.length - 400);
  }

  update(dt) {
    const g = 900;
    for (const p of this.list) {
      p.life -= p.decay * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += g * dt;
      p.rot += p.vr * dt;
    }
    this.list = this.list.filter((p) => p.life > 0);
  }

  draw(ctx) {
    for (const p of this.list) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      path(ctx, p.shape, p.size);
      ctx.fill();
      ctx.restore();
    }
  }
}
