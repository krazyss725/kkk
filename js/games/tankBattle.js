// 《裝甲突擊：二戰坦克對戰》純 JavaScript HTML5 Canvas 2D 戰車競技引擎

const BEST_SCORE_KEY = 'ww2_tank_battle_best_v1';

const TANK_PRESETS = {
  tiger: {
    id: 'tiger',
    name: '虎式一型重戰車',
    nation: '德國',
    maxHp: 150,
    speed: 122,
    reloadMs: 1150,
    damage: 48,
    shellSpeed: 470,
    hullColor: '#c9a66b',
    accentColor: '#5c4b32',
    barrelLen: 30,
  },
  t34: {
    id: 't34',
    name: 'T-34/85 中戰車',
    nation: '蘇聯',
    maxHp: 115,
    speed: 162,
    reloadMs: 850,
    damage: 36,
    shellSpeed: 440,
    hullColor: '#6b8c58',
    accentColor: '#3d5232',
    barrelLen: 26,
  },
  sherman: {
    id: 'sherman',
    name: 'M4A3E8 雪曼戰車',
    nation: '美國',
    maxHp: 105,
    speed: 175,
    reloadMs: 680,
    damage: 30,
    shellSpeed: 430,
    hullColor: '#7a8458',
    accentColor: '#484f34',
    barrelLen: 24,
  },
};

export class TankBattleGame {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this.state = 'TITLE_MENU'; // TITLE_MENU | PLAYING | PAUSED | ROUND_SUMMARY | GAME_OVER
    this.selectedPreset = 't34';
    this.muted = false;
    this.wave = 1;
    this.score = 0;
    this.kills = 0;
    this.bestScore = this.loadBestScore();
    this.rafId = 0;
    this.lastTs = 0;
    this.keys = new Set();
    this.mouse = { x: 440, y: 260, down: false };
    this.disposed = false;

    this.width = 880;
    this.height = 500;
    this.player = null;
    this.enemies = [];
    this.bullets = [];
    this.obstacles = [];
    this.particles = [];
    this.treads = [];
    this.pickups = [];
    this.apcrTimer = 0;
    this.turboTimer = 0;

    this.renderShell();
    this.bindEvents();
    this.drawFrame();
  }

  loadBestScore() {
    try {
      return Number(window.localStorage.getItem(BEST_SCORE_KEY) || 0);
    } catch {
      return 0;
    }
  }

  saveBestScore(val) {
    if (val > this.bestScore) {
      this.bestScore = val;
      try {
        window.localStorage.setItem(BEST_SCORE_KEY, String(val));
      } catch {
        // ignore
      }
    }
  }

  playSfx(type) {
    if (this.muted) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      if (type === 'shoot') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.21);
      } else if (type === 'hit') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(120, now + 0.1);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.12);
      } else if (type === 'boom') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(95, now);
        osc.frequency.exponentialRampToValueAtTime(22, now + 0.42);
        gain.gain.setValueAtTime(0.28, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.46);
      } else if (type === 'pickup') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.setValueAtTime(780, now + 0.08);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.24);
      }
    } catch {
      // ignore audio context errors
    }
  }

  renderShell() {
    this.containerEl.innerHTML = `
      <div class="game-arena-shell">
        <div class="game-hud-bar">
          <div class="game-hud-stats">
            <div class="hud-stat-chip">
              <span class="hud-stat-label">當前波次</span>
              <strong class="tabular-nums" id="tb-wave">Wave 1</strong>
            </div>
            <div class="hud-stat-chip">
              <span class="hud-stat-label">戰車裝甲</span>
              <strong class="tabular-nums" id="tb-hp">HP 115 / 115</strong>
            </div>
            <div class="hud-stat-chip">
              <span class="hud-stat-label">戰果得分</span>
              <strong class="tabular-nums" id="tb-score">0</strong>
            </div>
            <div class="hud-stat-chip">
              <span class="hud-stat-label">擊毀敵車</span>
              <strong class="tabular-nums" id="tb-kills">0</strong>
            </div>
            <div class="hud-stat-chip">
              <span class="hud-stat-label">最高紀錄</span>
              <strong class="tabular-nums" id="tb-best">${this.bestScore}</strong>
            </div>
          </div>

          <div class="game-hud-controls">
            <span class="hud-status-badge" id="tb-buff">標準彈藥</span>
            <button type="button" class="btn-ghost-sm" id="tb-pause-btn">暫停</button>
            <button type="button" class="btn-ghost-sm" id="tb-mute-btn">音效：開</button>
          </div>
        </div>

        <div class="game-canvas-stage">
          <canvas id="tank-battle-canvas" width="${this.width}" height="${this.height}"></canvas>

          <div class="game-overlay-card" id="tb-overlay">
            <p class="eyebrow-text">1943–1944 裝甲遭遇戰</p>
            <h2 class="game-overlay-title">裝甲突擊：二戰坦克對戰</h2>
            <p class="game-overlay-desc">
              選擇你的二戰座駕，運用掩體迴避敵軍砲火並殲滅來襲裝甲波次。移動採 <strong>W A S D / 方向鍵</strong>，滑鼠瞄準砲塔、<strong>左鍵或空白鍵</strong> 開火，場內將隨機空投裝甲維修包與穿甲彈強化。
            </p>

            <div class="tank-preset-grid" id="tb-presets">
              ${Object.values(TANK_PRESETS)
                .map(
                  (p) => `
                  <button type="button" class="tank-preset-btn ${p.id === this.selectedPreset ? 'is-active' : ''}" data-preset="${p.id}">
                    <strong>${p.name}</strong>
                    <span>${p.nation} · HP ${p.maxHp} · 傷害 ${p.damage}</span>
                  </button>`
                )
                .join('')}
            </div>

            <div class="game-overlay-actions">
              <button type="button" class="btn-solid" id="tb-start-btn">出擊開始作戰</button>
            </div>
          </div>
        </div>

        <div class="game-touch-pad" aria-label="觸控與輔助操作列">
          <div class="touch-dpad">
            <button type="button" class="touch-btn" data-tkey="KeyW">↑ 前進</button>
            <button type="button" class="touch-btn" data-tkey="KeyA">← 左轉</button>
            <button type="button" class="touch-btn" data-tkey="KeyS">↓ 後退</button>
            <button type="button" class="touch-btn" data-tkey="KeyD">→ 右轉</button>
          </div>
          <button type="button" class="btn-primary-action" id="tb-touch-fire">發射主砲（空白鍵 / 左鍵）</button>
        </div>
      </div>
    `;

    this.canvas = this.containerEl.querySelector('#tank-battle-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.overlay = this.containerEl.querySelector('#tb-overlay');
  }

  bindEvents() {
    this.containerEl.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedPreset = btn.getAttribute('data-preset');
        this.containerEl.querySelectorAll('[data-preset]').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
      });
    });

    this.containerEl.querySelector('#tb-start-btn')?.addEventListener('click', () => this.startGame());
    this.containerEl.querySelector('#tb-pause-btn')?.addEventListener('click', () => this.togglePause());

    const muteBtn = this.containerEl.querySelector('#tb-mute-btn');
    muteBtn?.addEventListener('click', () => {
      this.muted = !this.muted;
      muteBtn.textContent = this.muted ? '音效：關' : '音效：開';
    });

    this._onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && this.state === 'PLAYING') {
        e.preventDefault();
      }
      this.keys.add(e.code);
      if (e.code === 'Space' && this.state === 'PLAYING') {
        this.firePlayerShell();
      }
      if (e.code === 'KeyP' && (this.state === 'PLAYING' || this.state === 'PAUSED')) {
        this.togglePause();
      }
    };
    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);

    this._onMouseMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - rect.left) / rect.width) * this.width;
      this.mouse.y = ((e.clientY - rect.top) / rect.height) * this.height;
    };
    this._onMouseDown = (e) => {
      if (e.button !== 0) return;
      this.mouse.down = true;
      if (this.state === 'PLAYING') this.firePlayerShell();
    };
    this._onMouseUp = () => {
      this.mouse.down = false;
    };

    this.canvas.addEventListener('mousemove', this._onMouseMove);
    this.canvas.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);

    // 觸控輔助鍵
    this.containerEl.querySelectorAll('[data-tkey]').forEach((btn) => {
      const code = btn.getAttribute('data-tkey');
      const down = () => this.keys.add(code);
      const up = () => this.keys.delete(code);
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointerleave', up);
    });
    this.containerEl.querySelector('#tb-touch-fire')?.addEventListener('click', () => {
      if (this.state === 'PLAYING') this.firePlayerShell();
    });
  }

  startGame() {
    this.wave = 1;
    this.score = 0;
    this.kills = 0;
    this.apcrTimer = 0;
    this.turboTimer = 0;
    this.treads = [];
    this.particles = [];
    this.pickups = [];

    const preset = TANK_PRESETS[this.selectedPreset] || TANK_PRESETS.t34;
    this.player = {
      x: 110,
      y: this.height / 2,
      hullAngle: 0,
      turretAngle: 0,
      radius: 20,
      hp: preset.maxHp,
      maxHp: preset.maxHp,
      speed: preset.speed,
      reloadMs: preset.reloadMs,
      lastShot: 0,
      damage: preset.damage,
      shellSpeed: preset.shellSpeed,
      hullColor: preset.hullColor,
      accentColor: preset.accentColor,
      barrelLen: preset.barrelLen,
      recoil: 0,
    };

    this.setupWave(1);
    this.state = 'PLAYING';
    this.overlay.hidden = true;
    this.updateHud();
    this.startLoop();
  }

  setupWave(waveNum) {
    this.bullets = [];
    this.enemies = [];
    this.obstacles = this.generateMapObstacles();

    const enemyCount = 2 + Math.min(waveNum, 5);
    for (let i = 0; i < enemyCount; i++) {
      const isHeavy = waveNum >= 3 && i === 0;
      const ex = this.width - 110 - (i % 2) * 95;
      const ey = 95 + ((i + 0.5) / enemyCount) * (this.height - 190);
      this.enemies.push({
        x: ex,
        y: ey,
        hullAngle: Math.PI,
        turretAngle: Math.PI,
        radius: 20,
        hp: isHeavy ? 110 + waveNum * 12 : 65 + waveNum * 10,
        maxHp: isHeavy ? 110 + waveNum * 12 : 65 + waveNum * 10,
        speed: isHeavy ? 72 : 98 + waveNum * 4,
        reloadMs: isHeavy ? 1750 : Math.max(1100, 1750 - waveNum * 85),
        lastShot: performance.now() + 800 + i * 450,
        damage: isHeavy ? 28 : 18 + waveNum * 2,
        shellSpeed: 340,
        hullColor: isHeavy ? '#8a4337' : '#6e7680',
        accentColor: '#363a40',
        barrelLen: isHeavy ? 29 : 24,
        strafeDir: i % 2 === 0 ? 1 : -1,
        aiTimer: Math.random() * 2,
        recoil: 0,
      });
    }
  }

  generateMapObstacles() {
    return [
      { x: 260, y: 110, w: 46, h: 96, destructible: true, hp: 70 },
      { x: 260, y: 310, w: 46, h: 96, destructible: true, hp: 70 },
      { x: 420, y: 205, w: 54, h: 90, destructible: false, hp: 999 },
      { x: 585, y: 95, w: 48, h: 92, destructible: true, hp: 70 },
      { x: 585, y: 315, w: 48, h: 92, destructible: true, hp: 70 },
    ];
  }

  togglePause() {
    if (this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.showModalOverlay('戰術暫停', '前線作戰已暫停，可隨時返回戰鬥或重新部署。', [
        { label: '繼續作戰', primary: true, onClick: () => { this.state = 'PLAYING'; this.overlay.hidden = true; this.lastTs = performance.now(); this.startLoop(); } },
        { label: '返回選單', primary: false, onClick: () => { this.state = 'TITLE_MENU'; this.renderShell(); this.bindEvents(); this.drawFrame(); } },
      ]);
    } else if (this.state === 'PAUSED') {
      this.state = 'PLAYING';
      this.overlay.hidden = true;
      this.lastTs = performance.now();
      this.startLoop();
    }
  }

  showModalOverlay(title, desc, buttons) {
    this.overlay.hidden = false;
    this.overlay.innerHTML = `
      <p class="eyebrow-text">戰場狀態簡報</p>
      <h2 class="game-overlay-title">${title}</h2>
      <p class="game-overlay-desc">${desc}</p>
      <div class="game-overlay-actions" id="tb-modal-actions"></div>
    `;
    const wrap = this.overlay.querySelector('#tb-modal-actions');
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = b.primary ? 'btn-solid' : 'btn-outline';
      el.textContent = b.label;
      el.addEventListener('click', b.onClick);
      wrap.appendChild(el);
    });
  }

  startLoop() {
    window.cancelAnimationFrame(this.rafId);
    this.lastTs = performance.now();
    const tick = (now) => {
      if (this.disposed || this.state !== 'PLAYING') return;
      const dt = Math.min((now - this.lastTs) / 1000, 0.05);
      this.lastTs = now;
      this.update(dt, now);
      this.drawFrame();
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  firePlayerShell() {
    const now = performance.now();
    const p = this.player;
    if (!p || now - p.lastShot < p.reloadMs) return;
    p.lastShot = now;
    p.recoil = 7;
    const dmg = this.apcrTimer > 0 ? p.damage * 1.85 : p.damage;
    this.bullets.push({
      x: p.x + Math.cos(p.turretAngle) * (p.barrelLen + 6),
      y: p.y + Math.sin(p.turretAngle) * (p.barrelLen + 6),
      vx: Math.cos(p.turretAngle) * p.shellSpeed,
      vy: Math.sin(p.turretAngle) * p.shellSpeed,
      fromPlayer: true,
      damage: dmg,
      color: this.apcrTimer > 0 ? '#68d8ff' : '#ffd166',
    });
    this.spawnParticles(p.x + Math.cos(p.turretAngle) * p.barrelLen, p.y + Math.sin(p.turretAngle) * p.barrelLen, '#ffae42', 7);
    this.playSfx('shoot');
  }

  spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 140;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.25 + Math.random() * 0.35,
        maxLife: 0.6,
        size: 2 + Math.random() * 4,
        color,
      });
    }
  }

  rectCircleHit(rx, ry, rw, rh, cx, cy, cr) {
    const nx = Math.max(rx, Math.min(cx, rx + rw));
    const ny = Math.max(ry, Math.min(cy, ry + rh));
    const dx = cx - nx;
    const dy = cy - ny;
    return dx * dx + dy * dy < cr * cr;
  }

  moveTankWithCollision(tank, dx, dy) {
    const nextX = Math.max(24, Math.min(this.width - 24, tank.x + dx));
    let hitX = false;
    for (const ob of this.obstacles) {
      if (this.rectCircleHit(ob.x, ob.y, ob.w, ob.h, nextX, tank.y, tank.radius)) {
        hitX = true;
        break;
      }
    }
    if (!hitX) tank.x = nextX;

    const nextY = Math.max(24, Math.min(this.height - 24, tank.y + dy));
    let hitY = false;
    for (const ob of this.obstacles) {
      if (this.rectCircleHit(ob.x, ob.y, ob.w, ob.h, tank.x, nextY, tank.radius)) {
        hitY = true;
        break;
      }
    }
    if (!hitY) tank.y = nextY;
  }

  update(dt, now) {
    const p = this.player;
    if (this.apcrTimer > 0) this.apcrTimer = Math.max(0, this.apcrTimer - dt);
    if (this.turboTimer > 0) this.turboTimer = Math.max(0, this.turboTimer - dt);

    // 玩家移動
    let mx = 0;
    let my = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;

    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      mx /= len;
      my /= len;
      const spd = this.turboTimer > 0 ? p.speed * 1.4 : p.speed;
      this.moveTankWithCollision(p, mx * spd * dt, my * spd * dt);
      p.hullAngle = Math.atan2(my, mx);
      if (Math.random() < 0.45) {
        this.treads.push({ x: p.x, y: p.y, angle: p.hullAngle, alpha: 0.3 });
        if (this.treads.length > 140) this.treads.shift();
      }
    }

    p.turretAngle = Math.atan2(this.mouse.y - p.y, this.mouse.x - p.x);
    p.recoil = Math.max(0, p.recoil - dt * 24);
    if (this.mouse.down) this.firePlayerShell();

    // 敵方戰車 AI
    for (const en of this.enemies) {
      en.recoil = Math.max(0, en.recoil - dt * 20);
      const toPlayerAngle = Math.atan2(p.y - en.y, p.x - en.x);
      en.turretAngle = toPlayerAngle;

      en.aiTimer -= dt;
      if (en.aiTimer <= 0) {
        en.aiTimer = 1.2 + Math.random() * 1.5;
        en.strafeDir = Math.random() < 0.5 ? 1 : -1;
      }

      const dist = Math.hypot(p.x - en.x, p.y - en.y);
      const approach = dist > 230 ? 0.65 : dist < 140 ? -0.5 : 0.1;
      const moveAng = toPlayerAngle + en.strafeDir * 1.15;
      const vx = (Math.cos(toPlayerAngle) * approach + Math.cos(moveAng) * 0.65) * en.speed * dt;
      const vy = (Math.sin(toPlayerAngle) * approach + Math.sin(moveAng) * 0.65) * en.speed * dt;
      this.moveTankWithCollision(en, vx, vy);
      en.hullAngle = Math.atan2(vy, vx);

      if (now - en.lastShot >= en.reloadMs) {
        en.lastShot = now;
        en.recoil = 6;
        const spread = (Math.random() - 0.5) * 0.14;
        const ang = toPlayerAngle + spread;
        this.bullets.push({
          x: en.x + Math.cos(ang) * (en.barrelLen + 6),
          y: en.y + Math.sin(ang) * (en.barrelLen + 6),
          vx: Math.cos(ang) * en.shellSpeed,
          vy: Math.sin(ang) * en.shellSpeed,
          fromPlayer: false,
          damage: en.damage,
          color: '#ff6b57',
        });
        this.playSfx('shoot');
      }
    }

    // 砲彈物理與命中
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (b.x < 0 || b.x > this.width || b.y < 0 || b.y > this.height) {
        this.bullets.splice(i, 1);
        continue;
      }

      let hitSomething = false;
      for (let oi = this.obstacles.length - 1; oi >= 0; oi--) {
        const ob = this.obstacles[oi];
        if (b.x >= ob.x && b.x <= ob.x + ob.w && b.y >= ob.y && b.y <= ob.y + ob.h) {
          this.spawnParticles(b.x, b.y, ob.destructible ? '#d49a6a' : '#8ea2b8', 6);
          if (ob.destructible) {
            ob.hp -= b.damage;
            if (ob.hp <= 0) {
              this.spawnParticles(ob.x + ob.w / 2, ob.y + ob.h / 2, '#c86a3b', 14);
              this.obstacles.splice(oi, 1);
            }
          }
          this.playSfx('hit');
          hitSomething = true;
          break;
        }
      }
      if (hitSomething) {
        this.bullets.splice(i, 1);
        continue;
      }

      if (b.fromPlayer) {
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const en = this.enemies[ei];
          if (Math.hypot(b.x - en.x, b.y - en.y) <= en.radius + 4) {
            en.hp -= b.damage;
            this.spawnParticles(b.x, b.y, '#ffbe55', 10);
            this.playSfx('hit');
            this.bullets.splice(i, 1);
            if (en.hp <= 0) {
              this.spawnParticles(en.x, en.y, '#ff5938', 24);
              this.playSfx('boom');
              this.score += 150 * this.wave;
              this.kills += 1;
              this.saveBestScore(this.score);
              if (Math.random() < 0.6) {
                const kinds = ['repair', 'apcr', 'turbo'];
                const kind = kinds[Math.floor(Math.random() * kinds.length)];
                this.pickups.push({ x: en.x, y: en.y, kind, life: 12 });
              }
              this.enemies.splice(ei, 1);
            }
            break;
          }
        }
      } else if (Math.hypot(b.x - p.x, b.y - p.y) <= p.radius + 4) {
        p.hp = Math.max(0, p.hp - b.damage);
        this.spawnParticles(b.x, b.y, '#ff6847', 10);
        this.playSfx('hit');
        this.bullets.splice(i, 1);
        if (p.hp <= 0) {
          this.spawnParticles(p.x, p.y, '#ff4d2e', 30);
          this.playSfx('boom');
          this.state = 'GAME_OVER';
          this.saveBestScore(this.score);
          this.updateHud();
          this.showModalOverlay(
            '戰車全毀・作戰結束',
            `本次共撐過 ${this.wave} 波攻勢，擊毀 ${this.kills} 輛敵軍戰車，獲得總分 ${this.score} 分。`,
            [{ label: '再戰一場', primary: true, onClick: () => this.startGame() }]
          );
          return;
        }
      }
    }

    // 場地空投補給
    for (let pi = this.pickups.length - 1; pi >= 0; pi--) {
      const pk = this.pickups[pi];
      pk.life -= dt;
      if (pk.life <= 0) {
        this.pickups.splice(pi, 1);
        continue;
      }
      if (Math.hypot(pk.x - p.x, pk.y - p.y) < 30) {
        if (pk.kind === 'repair') p.hp = Math.min(p.maxHp, p.hp + 40);
        if (pk.kind === 'apcr') this.apcrTimer = 10;
        if (pk.kind === 'turbo') this.turboTimer = 10;
        this.playSfx('pickup');
        this.pickups.splice(pi, 1);
      }
    }

    // 粒子更新
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    // 波次清空
    if (this.enemies.length === 0) {
      this.wave += 1;
      this.score += 250;
      this.saveBestScore(this.score);
      p.hp = Math.min(p.maxHp, p.hp + 25);
      this.setupWave(this.wave);
    }

    this.updateHud();
  }

  updateHud() {
    const waveEl = this.containerEl.querySelector('#tb-wave');
    const hpEl = this.containerEl.querySelector('#tb-hp');
    const scoreEl = this.containerEl.querySelector('#tb-score');
    const killsEl = this.containerEl.querySelector('#tb-kills');
    const bestEl = this.containerEl.querySelector('#tb-best');
    const buffEl = this.containerEl.querySelector('#tb-buff');

    if (waveEl) waveEl.textContent = `Wave ${this.wave}`;
    if (hpEl && this.player) hpEl.textContent = `HP ${Math.ceil(this.player.hp)} / ${this.player.maxHp}`;
    if (scoreEl) scoreEl.textContent = String(this.score);
    if (killsEl) killsEl.textContent = String(this.kills);
    if (bestEl) bestEl.textContent = String(this.bestScore);
    if (buffEl) {
      const buffs = [];
      if (this.apcrTimer > 0) buffs.push(`APCR 穿甲 ${Math.ceil(this.apcrTimer)}s`);
      if (this.turboTimer > 0) buffs.push(`增壓加速 ${Math.ceil(this.turboTimer)}s`);
      buffEl.textContent = buffs.length > 0 ? buffs.join(' · ') : '標準彈藥';
    }
  }

  drawTank(t, isPlayer) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(t.x, t.y);

    // 車體與履帶
    ctx.save();
    ctx.rotate(t.hullAngle);
    ctx.fillStyle = '#1c1e21';
    ctx.fillRect(-19, -17, 38, 7);
    ctx.fillRect(-19, 10, 38, 7);
    ctx.fillStyle = t.hullColor;
    ctx.fillRect(-16, -12, 32, 24);
    ctx.strokeStyle = t.accentColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(-16, -12, 32, 24);
    ctx.restore();

    // 砲塔與砲管
    ctx.save();
    ctx.rotate(t.turretAngle);
    ctx.fillStyle = '#2b3036';
    ctx.fillRect(4 - t.recoil, -3, t.barrelLen, 6);
    ctx.fillStyle = t.accentColor;
    ctx.beginPath();
    ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isPlayer ? '#e09f3e' : '#ff6b57';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    // 血條
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(-18, -28, 36, 5);
    ctx.fillStyle = isPlayer ? '#38b000' : '#e63946';
    ctx.fillRect(-18, -28, 36 * Math.max(0, t.hp / t.maxHp), 5);
    ctx.restore();
  }

  drawFrame() {
    const ctx = this.ctx;
    if (!ctx) return;

    // 戰術格線戰場底色
    ctx.fillStyle = '#14191f';
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.strokeStyle = 'rgba(130, 150, 175, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= this.width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.height);
      ctx.stroke();
    }
    for (let y = 0; y <= this.height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
      ctx.stroke();
    }

    // 履帶痕跡
    for (const tr of this.treads) {
      ctx.save();
      ctx.translate(tr.x, tr.y);
      ctx.rotate(tr.angle);
      ctx.fillStyle = `rgba(10, 12, 14, ${tr.alpha})`;
      ctx.fillRect(-6, -15, 10, 4);
      ctx.fillRect(-6, 11, 10, 4);
      ctx.restore();
    }

    // 掩體
    for (const ob of this.obstacles) {
      ctx.fillStyle = ob.destructible ? '#5c4033' : '#2f3742';
      ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
      ctx.strokeStyle = ob.destructible ? '#8c614d' : '#58677a';
      ctx.lineWidth = 2;
      ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);
    }

    // 補給箱
    for (const pk of this.pickups) {
      ctx.save();
      ctx.translate(pk.x, pk.y);
      ctx.fillStyle = pk.kind === 'repair' ? '#2e8b57' : pk.kind === 'apcr' ? '#2e7bb8' : '#d4942a';
      ctx.fillRect(-11, -11, 22, 22);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-11, -11, 22, 22);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pk.kind === 'repair' ? '+' : pk.kind === 'apcr' ? 'AP' : '⚡', 0, 1);
      ctx.restore();
    }

    if (this.player) this.drawTank(this.player, true);
    for (const en of this.enemies) this.drawTank(en, false);

    // 砲彈
    for (const b of this.bullets) {
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 火花粒子
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 瞄準準星
    if (this.state === 'PLAYING') {
      ctx.strokeStyle = 'rgba(224, 159, 62, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(this.mouse.x, this.mouse.y, 12, 0, Math.PI * 2);
      ctx.moveTo(this.mouse.x - 18, this.mouse.y);
      ctx.lineTo(this.mouse.x + 18, this.mouse.y);
      ctx.moveTo(this.mouse.x, this.mouse.y - 18);
      ctx.lineTo(this.mouse.x, this.mouse.y + 18);
      ctx.stroke();
    }
  }

  dispose() {
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mouseup', this._onMouseUp);
    if (this.canvas) {
      this.canvas.removeEventListener('mousemove', this._onMouseMove);
      this.canvas.removeEventListener('mousedown', this._onMouseDown);
    }
  }
}
