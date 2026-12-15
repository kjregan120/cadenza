// 核心玩法。坐标约定:
//   拍→像素:事件在拍 τ 时,其屏幕 y = H - (τ - cb) * ppb(cb=当前拍,ppb=每拍像素)。
//   方块底边 = 音符起拍位置,方块高度 = 时值 × ppb(长音=长块,快串=短块)。
//   cb 越过方块起拍即方块底边滑出屏幕;超过宽限拍数仍未点中 → 漏块失败。
// 音乐由点击驱动:点中方块才发声(《钢琴块2》的核心手感)。

import { CONFIG } from '../config.js';
import { compileChart, assignLanes } from '../chart/chart.js';
import { playNote, playChord, startSustain, playWrong } from '../audio/piano.js';
import { audio } from '../audio/engine.js';
import { ParticleSystem } from './particles.js';
import { store } from '../storage.js';
import { t, i18n } from '../i18n.js';

const GRADE_COLOR = { perfect: '#f43f93', great: '#0c8fd6', good: '#0f9f6e' };
const INK = '#4a2c6d';
const FONT = 'Fredoka, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

export class Game {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{onFinish: (result)=>void}} hooks 结算回调(主流程切到结算屏)
   */
  constructor(canvas, hooks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hooks = hooks;
    this.particles = new ParticleSystem();
    this.status = 'idle';
    this.raf = 0;

    // HUD / 覆盖层 DOM
    this.$ = (id) => document.getElementById(id);
    this.elScore = this.$('hud-score');
    this.elCrowns = this.$('hud-crowns');

    this._onPointerDown = (e) => { audio.ensure(); this.tapAt(e.clientX, `p${e.pointerId}`); };
    this._onPointerUp = (e) => this.release(`p${e.pointerId}`);
    this._onKeyDown = (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape') { this.togglePause(); return; }
      const lane = CONFIG.KEYS[e.code];
      if (lane !== undefined) { audio.ensure(); this.tap(lane, `k${e.code}`); }
    };
    this._onKeyUp = (e) => {
      const lane = CONFIG.KEYS[e.code];
      if (lane !== undefined) this.release(`k${e.code}`);
    };
    this._onResize = () => this.resize();
    this._onVis = () => { if (document.hidden && this.status === 'playing') this.pause(); };

    // 覆盖层按钮
    this.$('btn-pause').addEventListener('click', () => this.pause());
    this.$('btn-resume').addEventListener('click', () => this.beginCountdown());
    this.$('btn-restart').addEventListener('click', () => this.start(this.songRef, this.theme));
    this.$('btn-quit').addEventListener('click', () => this.finishRun());
    this.$('btn-revive').addEventListener('click', () => this.revive());
    this.$('btn-retry').addEventListener('click', () => this.start(this.songRef, this.theme));
    this.$('btn-exit').addEventListener('click', () => this.finishRun());
  }

  // ══════════ 生命周期 ══════════

  start(song, theme) {
    this.stopLoop();
    this.songRef = song;
    this.theme = theme || { bg: ['#bfe9ff', '#ffe3f1'], accent: '#7c5cff', deco: ['🎵', '⭐', '🌈'] };
    this.compiled = compileChart(song);
    this.lap = 1;
    this.speedMult = 1;
    this.crowns = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.counts = { perfect: 0, great: 0, good: 0 };
    this.taps = 0;
    this.reviveUsed = false;
    this.relaxed = !!store.setting('relaxed'); // 轻松模式:不会失败,音乐停下来等玩家
    this.playMs = 0;
    this.banner = null;          // {text, sub, t}
    this.floaters = [];          // {text, color, x, y, t}
    this.wrongFlash = null;      // {lane, y, t}
    this.activeHolds = new Map(); // srcId → {idx, accrued, handles:[{release}]}
    this.resetLap();
    this.cb = this.compiled.ticks[0].startBeat - 0.25 * this.compiled.vb;
    this.status = 'ready';

    this.hideOverlays();
    this.resize();
    this.updateHud();
    this.bind();
    this.lastT = performance.now();
    this.loop();
  }

  /** 重置本圈的方块命中状态并重新分配轨道 */
  resetLap() {
    const n = this.compiled.ticks.length;
    this.lanes = assignLanes(this.compiled, this.lap);
    this.hitMask = new Array(n).fill(0);   // 双押用位掩码:1=第一条轨已点 2=第二条
    this.hitInfo = new Array(n).fill(null); // {t, grade, lanes:[..]} 用于淡出动画
    this.expected = 0;
    this.drawFrom = 0;
  }

  bind() {
    if (this.bound) return;
    this.bound = true;
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVis);
  }

  destroy() {
    this.stopLoop();
    this.status = 'idle';
    if (!this.bound) return;
    this.bound = false;
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVis);
  }

  stopLoop() { if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; } }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.W = r.width; this.H = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.laneW = this.W / CONFIG.LANES;
    this.ppb = this.H / this.compiled.vb;
  }

  hideOverlays() {
    for (const id of ['overlay-countdown', 'overlay-pause', 'overlay-fail']) {
      this.$(id).classList.add('hidden');
    }
  }

  // ══════════ 输入 ══════════

  /** 轻松模式下点错:只给一个小提示,不中断演奏 */
  oops(lane) {
    this.combo = 0;
    this.floaters.push({
      text: t('game.oops'), color: INK,
      x: (lane + 0.5) * this.laneW, y: this.H * 0.8, t: performance.now(),
    });
  }

  tapAt(clientX, srcId) {
    const lane = Math.min(CONFIG.LANES - 1, Math.max(0, Math.floor((clientX / this.W) * CONFIG.LANES)));
    this.tap(lane, srcId);
  }

  tap(lane, srcId) {
    if (this.status === 'ready') {
      const first = this.lanes[0];
      if (first.includes(lane)) {
        this.status = 'playing';
        this.hit(lane, srcId);
      }
      return; // 开始前点其它轨道不惩罚
    }
    if (this.status !== 'playing') return;

    const i = this.expected;
    const tk = this.compiled.ticks[i];
    if (!tk) { if (!this.relaxed) this.fail('wrong', lane); return; } // 圈间空档点击

    const laneList = this.lanes[i];
    const side = laneList.indexOf(lane);
    const already = this.hitMask[i] & (1 << side);
    if (side === -1 || already) {
      if (!this.relaxed) this.fail('wrong', lane);
      else if (!already) this.oops(lane);
      return;
    }

    // 方块还远在屏幕上方 → 视为点空
    const yBot = this.tickYBot(i);
    if (yBot < CONFIG.MIN_TAP_ZONE * this.H) { if (!this.relaxed) this.fail('wrong', lane); return; }

    this.hit(lane, srcId, side);
  }

  hit(lane, srcId, side = 0) {
    const i = this.expected;
    const tk = this.compiled.ticks[i];
    const yBot = this.tickYBot(i);
    const frac = yBot / this.H;
    const grade = frac >= CONFIG.PERFECT_ZONE ? 'perfect' : frac >= CONFIG.GREAT_ZONE ? 'great' : 'good';

    // 计分
    const pts = CONFIG.SCORE[grade.toUpperCase()] * this.lap;
    this.score += pts;
    this.counts[grade]++;
    this.taps++;
    if (grade === 'perfect') { this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo); }
    else this.combo = 0;

    // 发声:双押每侧奏各自的音;附点/长音余韵按当前速度换算
    const effSec = 60 / (this.compiled.song.bpm * this.speedMult);
    const vel = grade === 'perfect' ? 1 : grade === 'great' ? 0.9 : 0.8;
    const notes = tk.type === 'double' && side === 1 ? tk.notes2 : tk.notes;

    if (tk.type === 'hold') {
      const handles = notes.map((n, idx) => startSustain(n, { vel: vel * (idx === 0 ? 1 : 0.6) }));
      this.activeHolds.set(srcId, { idx: i, accrued: 0, bonus: 0, handles });
    } else if (notes.length > 1) {
      playChord(notes, { vel, dur: tk.beats * effSec * 2.2 });
    } else {
      playNote(notes[0], { vel, dur: tk.beats * effSec * 2.2 });
    }

    // 命中记录 + 推进
    this.hitMask[i] |= (1 << side);
    const complete = tk.type === 'double' ? this.hitMask[i] === 3 : true;
    if (!this.hitInfo[i]) this.hitInfo[i] = { t: performance.now(), grade, lanes: [] };
    this.hitInfo[i].lanes.push(lane);
    if (complete) this.expected++;

    // 特效
    const x = (lane + 0.5) * this.laneW;
    const y = Math.min(yBot, this.H - 30) - 14;
    if (store.setting('particles')) this.particles.spawn(x, y, CONFIG.LANE_COLORS[lane][1], grade === 'perfect' ? 16 : 9);
    this.floaters.push({ text: t(`judge.${grade}`), color: GRADE_COLOR[grade], x, y: y - 24, t: performance.now() });

    this.updateHud();
  }

  release(srcId) {
    const h = this.activeHolds.get(srcId);
    if (!h) return;
    for (const hd of h.handles) hd.release();
    this.activeHolds.delete(srcId);
  }

  releaseAllHolds() {
    for (const [, h] of this.activeHolds) for (const hd of h.handles) hd.release();
    this.activeHolds.clear();
  }

  // ══════════ 失败 / 复活 / 暂停 ══════════

  fail(kind, lane) {
    if (this.status !== 'playing') return;
    this.status = 'failed';
    this.releaseAllHolds();
    playWrong();
    this.combo = 0;
    this.wrongFlash = { lane: lane ?? (this.lanes[this.expected] || [1])[0], t: performance.now(), kind };

    const canRevive = !this.reviveUsed && store.setting('revive');
    setTimeout(() => {
      if (this.status !== 'failed') return;
      this.$('fail-reason').textContent = t(kind === 'wrong' ? 'fail.wrong' : 'fail.miss');
      const rb = this.$('btn-revive');
      rb.textContent = t('fail.revive');
      rb.classList.toggle('hidden', !canRevive);
      this.$('overlay-fail').classList.remove('hidden');
    }, 550);
  }

  revive() {
    if (this.reviveUsed) return;
    this.reviveUsed = true;
    // 失败 tick 保持未命中;若双押点了一半则清掉半个
    this.hitMask[this.expected] = 0;
    if (this.hitInfo[this.expected]) this.hitInfo[this.expected] = null;
    this.cb = this.compiled.ticks[this.expected].startBeat - CONFIG.REVIVE_REWIND_VB * this.compiled.vb;
    this.wrongFlash = null;
    this.beginCountdown();
  }

  pause() {
    if (this.status !== 'playing' && this.status !== 'ready') return;
    this.releaseAllHolds();
    this.prevStatus = this.status;
    this.status = 'paused';
    this.$('overlay-pause').classList.remove('hidden');
  }

  togglePause() {
    if (this.status === 'paused') this.beginCountdown();
    else this.pause();
  }

  /** 从暂停/复活回到游戏:3-2-1 倒计时 */
  beginCountdown() {
    this.hideOverlays();
    if (this.prevStatus === 'ready' && this.status === 'paused') {
      this.status = 'ready'; // 还没开始就暂停 → 直接回到待开始
      this.prevStatus = null;
      return;
    }
    this.prevStatus = null;
    this.status = 'countdown';
    this.countdownLeft = 3;
    this.$('overlay-countdown').classList.remove('hidden');
    this.$('countdown-num').textContent = '3';
    this.countdownTimer = setInterval(() => {
      this.countdownLeft--;
      if (this.countdownLeft <= 0) {
        clearInterval(this.countdownTimer);
        this.$('overlay-countdown').classList.add('hidden');
        if (this.status === 'countdown') this.status = 'playing';
      } else {
        this.$('countdown-num').textContent = String(this.countdownLeft);
      }
    }, 800);
  }

  /** 结束本局(失败退出 / 暂停退出),记账并交给结算屏 */
  finishRun() {
    this.releaseAllHolds();
    this.stopLoop();
    this.hideOverlays();
    const c = this.compiled;
    const score = Math.floor(this.score);
    let stars = 0;
    for (const th of c.stars) if (score >= th) stars++;
    const { newBest } = store.recordResult(c.song.id, { score, stars, crowns: this.crowns });
    store.addExp(score);
    store.bumpStats({
      plays: 1, taps: this.taps,
      perfects: this.counts.perfect,
      maxCombo: this.maxCombo, maxLap: this.lap,
      playMs: this.playMs,
    });
    this.status = 'idle';
    this.destroy();
    this.hooks.onFinish({
      song: c.song, score, stars, crowns: this.crowns, lap: this.lap,
      maxCombo: this.maxCombo, counts: this.counts, newBest,
    });
  }

  // ══════════ 主循环 ══════════

  tickYBot(i) {
    return this.H + (this.cb - this.compiled.ticks[i].startBeat) * this.ppb;
  }

  loop() {
    this.raf = requestAnimationFrame(() => this.loop());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastT) / 1000);
    this.lastT = now;

    const c = this.compiled;
    if (this.status === 'playing') {
      this.playMs += dt * 1000;
      this.cb += dt * (c.song.bpm / 60) * this.speedMult;
      // 轻松模式:方块到底部就停住,等玩家点中再继续
      if (this.relaxed && this.expected < c.ticks.length) {
        this.cb = Math.min(this.cb, c.ticks[this.expected].startBeat);
      }

      // 长按积分累积
      for (const [src, h] of this.activeHolds) {
        const tk = c.ticks[h.idx];
        const acc = Math.min(Math.max(this.cb - tk.startBeat, 0), tk.holdBeats);
        if (acc > h.accrued) {
          const gain = (acc - h.accrued) * CONFIG.SCORE.HOLD_PER_BEAT * this.lap;
          this.score += gain;
          h.bonus += gain;
          h.accrued = acc;
          this.updateHud();
        }
        if (h.accrued >= tk.holdBeats - 1e-6) { // 按满,自动收音
          const lane = this.lanes[h.idx][0];
          this.floaters.push({
            text: `+${Math.round(h.bonus)}`, color: '#f57c00',
            x: (lane + 0.5) * this.laneW, y: this.H * 0.55, t: now,
          });
          this.release(src);
        }
      }

      // 漏块判定
      if (this.expected < c.ticks.length) {
        const tk = c.ticks[this.expected];
        if (this.cb > tk.startBeat + CONFIG.MISS_GRACE_BEATS) this.fail('miss');
      } else {
        // 一圈打完:等新一圈首块该从顶部进入时无缝接上
        const wrapAt = c.totalBeats + CONFIG.LAP_GAP_BEATS + c.ticks[0].startBeat - c.vb;
        if (this.cb >= wrapAt) this.completeLap();
      }
    }

    this.render(now);
  }

  completeLap() {
    const finished = this.lap;
    if (finished <= CONFIG.MAX_CROWNS) this.crowns = finished;
    if (this.relaxed && finished >= CONFIG.MAX_CROWNS) { this.win(); return; }
    this.lap++;
    this.speedMult *= this.relaxed ? CONFIG.RELAXED_SPEED_STEP : CONFIG.SPEED_STEP;
    this.cb -= this.compiled.totalBeats + CONFIG.LAP_GAP_BEATS;
    this.resetLap();
    this.banner = {
      text: t('game.lap', { n: this.lap }),
      sub: t('game.speed', { n: this.speedMult.toFixed(2) }) + (finished <= CONFIG.MAX_CROWNS ? '  ♛' : ''),
      t: performance.now(),
    };
    this.updateHud();
  }

  /** 轻松模式集满皇冠:撒花庆祝后进入结算 */
  win() {
    this.status = 'won';
    this.releaseAllHolds();
    this.banner = { text: t('game.won'), sub: '♛♛♛', t: performance.now() };
    if (store.setting('particles')) {
      for (let k = 1; k <= 5; k++) this.particles.spawn((this.W * k) / 6, this.H * 0.45, this.theme.accent, 24);
    }
    this.updateHud();
    setTimeout(() => { if (this.status === 'won') this.finishRun(); }, 1700);
  }

  updateHud() {
    this.elScore.textContent = String(Math.floor(this.score));
    this.elCrowns.textContent = this.crowns > 0 ? '♛'.repeat(this.crowns) : '';
  }

  // ══════════ 渲染 ══════════

  render(now) {
    const { ctx, W, H } = this;
    const c = this.compiled;

    // 背景
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, this.theme.bg[0]);
    bg.addColorStop(1, this.theme.bg[1]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 轨道:交替的半透明白条
    for (let l = 0; l < CONFIG.LANES; l++) {
      ctx.fillStyle = l % 2 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.42)';
      ctx.fillRect(l * this.laneW, 0, this.laneW, H);
    }

    // 专辑主题的小图案缓缓向上飘
    const deco = this.theme.deco || [];
    if (deco.length) {
      const sec = now / 1000;
      ctx.textAlign = 'center';
      ctx.globalAlpha = 0.3;
      for (let k = 0; k < 9; k++) {
        const size = 26 + (k % 3) * 10;
        const span = H + 100;
        const y = H + 50 - ((sec * (12 + (k % 4) * 5) + (k * span) / 9) % span);
        const x = W * (((k * 0.37) % 1) * 0.9 + 0.05) + Math.sin(sec * 0.6 + k) * 14;
        ctx.font = `${size}px ${FONT}`;
        ctx.fillStyle = INK;
        ctx.fillText(deco[k % deco.length], x, y);
      }
      ctx.globalAlpha = 1;
    }

    // 点空的红闪
    if (this.wrongFlash && now - this.wrongFlash.t < 700) {
      const a = 0.55 * (1 - (now - this.wrongFlash.t) / 700) * (Math.sin(now / 55) * 0.3 + 0.7);
      ctx.fillStyle = `rgba(255,110,130,${a.toFixed(3)})`;
      ctx.fillRect(this.wrongFlash.lane * this.laneW, 0, this.laneW, H);
    }

    // 方块
    while (this.drawFrom < c.ticks.length && this.tickYBot(this.drawFrom) > H + 3 * this.ppb) this.drawFrom++;
    for (let i = this.drawFrom; i < c.ticks.length; i++) {
      const tk = c.ticks[i];
      const yBot = this.tickYBot(i);
      const hTile = tk.beats * this.ppb - CONFIG.TILE_GAP;
      if (yBot - hTile > H + 40) { /* 已过屏(淡出中) */ }
      if (yBot < -this.ppb * 0.5) break; // 后面的更高,不必再画
      this.drawTile(i, tk, yBot, hTile, now);
    }

    this.particles.update(Math.min(0.05, (now - (this._pT || now)) / 1000) || 0.016);
    this._pT = now;
    this.particles.draw(ctx);

    // 判定文字浮层
    this.floaters = this.floaters.filter((f) => now - f.t < 650);
    for (const f of this.floaters) {
      const p = (now - f.t) / 650;
      ctx.globalAlpha = 1 - p;
      this.label(f.text, f.x, f.y - p * 46, 22, f.color);
      ctx.globalAlpha = 1;
    }

    // 连击
    if (this.combo >= 3) {
      this.label(String(this.combo), W / 2, H * 0.2, 48, this.theme.accent);
      this.label(t('combo.text'), W / 2, H * 0.2 + 24, 16, INK);
    }

    // 圈数横幅
    if (this.banner && now - this.banner.t < 1600) {
      const p = (now - this.banner.t) / 1600;
      ctx.globalAlpha = p < 0.15 ? p / 0.15 : p > 0.75 ? (1 - p) / 0.25 : 1;
      this.label(this.banner.text, W / 2, H * 0.4, 46, '#f43f93');
      this.label(this.banner.sub, W / 2, H * 0.4 + 36, 24, '#f57c00');
      ctx.globalAlpha = 1;
    }
  }

  /** 带白色描边的圆润文字;自动收在屏幕内 */
  label(text, x, y, size, color) {
    const { ctx } = this;
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    const half = ctx.measureText(text).width / 2 + 8;
    const cx = half * 2 > this.W ? this.W / 2 : Math.min(this.W - half, Math.max(half, x));
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(5, size * 0.2);
    ctx.strokeStyle = '#fff';
    ctx.strokeText(text, cx, y);
    ctx.fillStyle = color;
    ctx.fillText(text, cx, y);
  }

  /** 方块上的小脸。mood: smile | happy | sad */
  face(cx, cy, s, mood, blink) {
    const { ctx } = this;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(2, s * 0.09);
    ctx.lineCap = 'round';
    for (const d of [-1, 1]) {
      const ex = cx + d * s * 0.3;
      const ey = cy - s * 0.12;
      ctx.beginPath();
      if (mood === 'happy') {           // ^ ^
        ctx.arc(ex, ey + s * 0.06, s * 0.12, Math.PI, 0);
        ctx.stroke();
      } else {
        ctx.ellipse(ex, ey, s * 0.09, blink ? s * 0.02 : s * 0.12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.save();
      ctx.globalAlpha *= 0.35;          // 腮红
      ctx.beginPath();
      ctx.arc(cx + d * s * 0.5, cy + s * 0.12, s * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    if (mood === 'sad') ctx.arc(cx, cy + s * 0.34, s * 0.16, Math.PI * 1.15, Math.PI * 1.85);
    else ctx.arc(cx, cy + s * 0.06, s * 0.18, Math.PI * 0.12, Math.PI * 0.88);
    if (mood === 'happy') ctx.fill(); else ctx.stroke();
  }

  drawTile(i, tk, yBot, hTile, now) {
    const { ctx } = this;
    const info = this.hitInfo[i];
    const lanesHere = this.lanes[i];
    const isFailTile = this.status === 'failed' && this.wrongFlash?.kind === 'miss' && i === this.expected;

    for (let s = 0; s < lanesHere.length; s++) {
      const lane = lanesHere[s];
      const hitThis = (this.hitMask[i] & (1 << s)) !== 0;
      let alpha = 1;
      if (hitThis && info) {
        let holding = false;
        for (const [, hh] of this.activeHolds) if (hh.idx === i) holding = true;
        const p = (now - info.t) / 260;
        if (p >= 1 && !holding) continue;
        alpha = holding ? 0.85 : 0.7 * (1 - p);
      }
      const x = lane * this.laneW + 3;
      const w = this.laneW - 6;
      const yTop = yBot - hTile;

      const [light, deep] = CONFIG.LANE_COLORS[lane];
      const isNext = i === this.expected && !hitThis;

      ctx.globalAlpha = alpha;
      // 主体:糖果色圆角块
      const grad = ctx.createLinearGradient(0, yTop, 0, yBot);
      if (isFailTile) {
        grad.addColorStop(0, '#b9a9cc');
        grad.addColorStop(1, '#8f7ba8');
      } else {
        grad.addColorStop(0, light);
        grad.addColorStop(1, deep);
      }
      ctx.fillStyle = grad;
      this.rr(x, yTop, w, hTile, 18);
      ctx.fill();
      // 下一块:脉动的亮边,提示该点哪里
      const pulse = isNext ? Math.sin(now / 160) * 0.5 + 0.5 : 0;
      ctx.strokeStyle = isNext ? '#fff' : 'rgba(255,255,255,0.75)';
      ctx.lineWidth = isNext ? 4 + pulse * 3 : 2.5;
      ctx.stroke();
      // 顶部高光
      if (hTile > 30) {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        this.rr(x + 10, yTop + 7, w - 20, 7, 4);
        ctx.fill();
      }
      const faceSize = Math.min(w * 0.62, hTile * 0.72, 64);
      const starting = i === 0 && this.status === 'ready' && !hitThis;

      // 长按块:中央轨道 + 进度
      if (tk.type === 'hold' && !hitThis) {
        const cx = x + w / 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx, yTop + 14);
        ctx.lineTo(cx, yBot - 14);
        ctx.stroke();
      }
      if (tk.type === 'hold') {
        let held = null;
        for (const [, hh] of this.activeHolds) if (hh.idx === i) held = hh;
        if (held) {
          const frac = held.accrued / tk.holdBeats;
          const cx = x + w / 2;
          ctx.strokeStyle = '#fff27a';
          ctx.lineWidth = 10;
          ctx.lineCap = 'round';
          ctx.globalAlpha = 0.95;
          ctx.beginPath();
          ctx.moveTo(cx, yBot - 14);
          ctx.lineTo(cx, yBot - 14 - (hTile - 28) * frac);
          ctx.stroke();
        }
      }

      // 小脸:长按块画在底部(起拍处),普通块居中
      ctx.globalAlpha = alpha;
      const long = tk.type === 'hold' && hTile > faceSize * 2;
      const fy = long ? yBot - faceSize * 0.75 : yBot - hTile / 2 + 3;
      if (long) {
        ctx.fillStyle = deep;
        ctx.beginPath();
        ctx.arc(x + w / 2, fy, faceSize * 0.62, 0, Math.PI * 2);
        ctx.fill();
      }
      if (faceSize > 14) {
        const blink = (now + i * 700) % 3200 < 130;
        this.face(x + w / 2, fy, faceSize, hitThis ? 'happy' : isFailTile ? 'sad' : 'smile', blink);
      }

      // 起始块文字
      if (starting) this.label(t('game.start'), x + w / 2, yTop - 12, 24, deep);
      ctx.globalAlpha = 1;
    }
  }

  /** 圆角矩形路径 */
  rr(x, y, w, h, r) {
    const ctx = this.ctx;
    const rr = Math.max(0, Math.min(r, h / 2, w / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}
