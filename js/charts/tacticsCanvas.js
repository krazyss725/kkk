// 二戰戰術工事圖鑑 — 原生 HTML5 Canvas 動態戰術剖面／俯視推演圖

export class TacticsCanvasManager {
  constructor() {
    this.items = [];
    this.rafId = null;
    this.disposed = false;
    this.startTime = performance.now();
    this.reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  register(canvas, diagramType) {
    if (!canvas) return;
    this.items.push({ canvas, diagramType });
    if (!this.rafId) {
      if (this.reducedMotion) {
        this.renderFrame(1.4);
      } else {
        const loop = (now) => {
          if (this.disposed) return;
          const t = (now - this.startTime) * 0.001;
          this.renderFrame(t);
          this.rafId = requestAnimationFrame(loop);
        };
        this.rafId = requestAnimationFrame(loop);
      }
    }
  }

  renderFrame(t) {
    for (const item of this.items) {
      const { canvas, diagramType } = item;
      const w = Math.max(280, canvas.parentElement ? canvas.parentElement.clientWidth : 400);
      const h = 195;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawDiagram(ctx, w, h, diagramType, t);
    }
  }

  drawDiagram(ctx, w, h, type, t) {
    // 統一深色戰術藍圖底板
    ctx.fillStyle = '#0d121a';
    ctx.fillRect(0, 0, w, h);

    // 細格線
    ctx.strokeStyle = 'rgba(77, 136, 181, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 24; x < w; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 24; y < h; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    if (type === 'coastal_bunker') this.drawCoastalBunker(ctx, w, h, t);
    else if (type === 'zigzag_trench') this.drawZigzagTrench(ctx, w, h, t);
    else if (type === 'pakfront') this.drawPakfront(ctx, w, h, t);
    else if (type === 'hedgehog') this.drawHedgehog(ctx, w, h, t);
    else if (type === 'panzerfaust_ambush') this.drawPanzerfaustAmbush(ctx, w, h, t);
    else if (type === 'thach_weave') this.drawThachWeave(ctx, w, h, t);
  }

  drawCoastalBunker(ctx, w, h, t) {
    // 左側大海與搶灘登陸船隻、右側懸崖鋼筋混凝土碉堡
    const seaGrad = ctx.createLinearGradient(0, 0, w * 0.56, 0);
    seaGrad.addColorStop(0, '#0c2338');
    seaGrad.addColorStop(1, '#183b56');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, h * 0.54, w * 0.56, h * 0.46);

    // 沙灘與懸崖剖面
    ctx.fillStyle = '#3b3328';
    ctx.beginPath();
    ctx.moveTo(w * 0.45, h);
    ctx.lineTo(w * 0.56, h * 0.56);
    ctx.lineTo(w * 0.68, h * 0.34);
    ctx.lineTo(w, h * 0.34);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // 鋼筋混凝土碉堡（含防彈簷）
    const bx = w * 0.69;
    const by = h * 0.18;
    ctx.fillStyle = '#555b66';
    ctx.strokeStyle = '#9aa3b2';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, by + 32);
    ctx.lineTo(bx + 10, by);
    ctx.lineTo(bx + 76, by);
    ctx.lineTo(bx + 86, by + 32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 射孔與 150mm 砲管
    ctx.fillStyle = '#0d121a';
    ctx.fillRect(bx - 2, by + 13, 18, 10);
    ctx.strokeStyle = '#e09f3e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx + 6, by + 18);
    ctx.lineTo(bx - 26, by + 25);
    ctx.stroke();

    // 軍艦輪廓（左方海面）
    const sx = w * 0.14;
    const sy = h * 0.53 + Math.sin(t * 2) * 1.5;
    ctx.fillStyle = '#4d88b5';
    ctx.beginPath();
    ctx.moveTo(sx - 34, sy);
    ctx.lineTo(sx + 38, sy);
    ctx.lineTo(sx + 28, sy + 11);
    ctx.lineTo(sx - 28, sy + 11);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(sx - 12, sy - 11, 22, 11);

    // 雙向砲彈彈道（岸砲反艦平射 vs 艦砲拋物壓制）
    const p1 = (t * 0.55) % 1;
    const shellX = bx - 26 + (sx + 10 - (bx - 26)) * p1;
    const shellY = by + 25 + (sy - (by + 25)) * p1 - Math.sin(p1 * Math.PI) * 14;
    ctx.strokeStyle = 'rgba(224, 159, 62, 0.35)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx - 26, by + 25);
    ctx.quadraticCurveTo(w * 0.4, h * 0.25, sx + 10, sy);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#e09f3e';
    ctx.beginPath();
    ctx.arc(shellX, shellY, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // 艦砲還擊高拋彈道
    const p2 = ((t + 0.5) * 0.45) % 1;
    const arcX = sx + 15 + (bx - (sx + 15)) * p2;
    const arcY = sy - 6 + (by + 16 - (sy - 6)) * p2 - Math.sin(p2 * Math.PI) * 68;
    ctx.strokeStyle = 'rgba(77, 136, 181, 0.42)';
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(sx + 15, sy - 6);
    ctx.quadraticCurveTo(w * 0.42, 6, bx, by + 16);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#79b8e8';
    ctx.beginPath();
    ctx.arc(arcX, arcY, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#b9c0ca';
    ctx.font = '600 11px "Noto Sans TC", sans-serif';
    ctx.fillText('海上戰艦抵近艦砲壓制', 12, 20);
    ctx.fillStyle = '#e09f3e';
    ctx.fillText('2.5m 厚混凝土掩體側射反艦', w * 0.56, 20);
  }

  drawZigzagTrench(ctx, w, h, t) {
    // 俯視鋸齒狀戰壕線
    const pts = [
      [26, h * 0.58],
      [w * 0.2, h * 0.58],
      [w * 0.2, h * 0.34],
      [w * 0.42, h * 0.34],
      [w * 0.42, h * 0.64],
      [w * 0.66, h * 0.64],
      [w * 0.66, h * 0.38],
      [w - 26, h * 0.38],
    ];

    // 外緣土堤
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ctx.strokeStyle = '#3b3328';
    ctx.lineWidth = 24;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();

    // 戰壕溝道
    ctx.strokeStyle = '#141920';
    ctx.lineWidth = 14;
    ctx.stroke();

    // 機槍碉堡節點
    ctx.fillStyle = '#555b66';
    ctx.fillRect(w * 0.42 - 14, h * 0.34 - 14, 28, 22);

    // 砲彈爆炸與衝擊波受折角封鎖動畫
    const pulse = (t * 0.8) % 1;
    const ex = w * 0.54;
    const ey = h * 0.64;
    const r = 6 + pulse * 26;
    ctx.strokeStyle = `rgba(200, 75, 49, ${1 - pulse})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ex, ey, r, 0, Math.PI * 2);
    ctx.stroke();

    // 被遮蔽的相鄰壕段人員（安全綠點）
    ctx.fillStyle = '#6c8f5e';
    [
      [w * 0.31, h * 0.34],
      [w * 0.78, h * 0.38],
    ].forEach(([px, py]) => {
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.fillStyle = '#e09f3e';
    ctx.font = '600 11px "Noto Sans TC", sans-serif';
    ctx.fillText('90° 折角將爆風破片限縮於單一區段，避免全線貫穿', 14, 22);
    ctx.fillStyle = '#6c8f5e';
    ctx.fillText('● 相鄰折段守軍免受破片波及', 14, h - 14);
  }

  drawPakfront(ctx, w, h, t) {
    // 蘇聯 Pakfront 多門反戰車砲交叉火網 vs 德軍楔陣
    const guns = [
      [w * 0.78, h * 0.22],
      [w * 0.85, h * 0.5],
      [w * 0.78, h * 0.78],
    ];
    const targetX = w * 0.25 + Math.sin(t * 0.9) * 28;
    const targetY = h * 0.5;

    // 反戰車火網射界錐
    guns.forEach(([gx, gy], idx) => {
      ctx.fillStyle = 'rgba(224, 159, 62, 0.08)';
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(targetX - 18, targetY - 26 + idx * 10);
      ctx.lineTo(targetX - 18, targetY + 18 + idx * 10);
      ctx.closePath();
      ctx.fill();

      // 曳光彈線
      const p = ((t * 1.1 + idx * 0.33) % 1);
      const bx = gx + (targetX - gx) * p;
      const by = gy + (targetY - gy) * p;
      ctx.strokeStyle = 'rgba(224, 159, 62, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(targetX, targetY);
      ctx.stroke();

      ctx.fillStyle = '#e09f3e';
      ctx.beginPath();
      ctx.arc(bx, by, 3, 0, Math.PI * 2);
      ctx.fill();

      // 反斜面火砲圖標
      ctx.fillStyle = '#6c8f5e';
      ctx.fillRect(gx - 7, gy - 5, 14, 10);
    });

    // 突擊戰車楔陣
    [
      [targetX, targetY],
      [targetX - 42, targetY - 34],
      [targetX - 42, targetY + 34],
    ].forEach(([tx, ty], i) => {
      ctx.fillStyle = i === 0 ? '#c84b31' : '#828c99';
      ctx.fillRect(tx - 13, ty - 8, 26, 16);
      ctx.fillStyle = '#f1ede4';
      ctx.fillRect(tx + 6, ty - 2, 12, 4);
    });

    ctx.fillStyle = '#e09f3e';
    ctx.font = '600 11px "Noto Sans TC", sans-serif';
    ctx.fillText('多門反戰車砲由單一指揮官同步集火側翼薄弱裝甲', 14, 22);
  }

  drawHedgehog(ctx, w, h, t) {
    // 側面剖視：雪曼戰車推進遇見捷克刺蝟障礙，前段被抬起
    const groundY = h * 0.72;
    ctx.fillStyle = '#2d2923';
    ctx.fillRect(0, groundY, w, h - groundY);

    // 捷克刺蝟三軸鋼梁
    const hx = w * 0.58;
    const hy = groundY - 22;
    ctx.strokeStyle = '#9aa3b2';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(hx - 20, groundY);
    ctx.lineTo(hx + 20, groundY - 40);
    ctx.moveTo(hx + 20, groundY);
    ctx.lineTo(hx - 20, groundY - 40);
    ctx.moveTo(hx, groundY - 44);
    ctx.lineTo(hx, groundY + 2);
    ctx.stroke();

    // 動態戰車接近並抬頭
    const cycle = (t * 0.45) % 1;
    const tankX = w * 0.16 + Math.min(1, cycle * 1.3) * (w * 0.34);
    const tilt = cycle > 0.55 ? -0.22 * Math.sin(((cycle - 0.55) / 0.45) * Math.PI) : 0;

    ctx.save();
    ctx.translate(tankX, groundY - 12);
    ctx.rotate(tilt);
    ctx.fillStyle = '#6c8f5e';
    ctx.fillRect(-34, -14, 68, 22);
    ctx.fillStyle = '#4d6643';
    ctx.fillRect(-16, -28, 34, 14);
    ctx.fillRect(18, -23, 28, 4);
    ctx.restore();

    if (tilt < -0.05) {
      ctx.fillStyle = '#c84b31';
      ctx.font = '700 11px "Noto Sans TC", sans-serif';
      ctx.fillText('▲ 脆弱車底裝甲暴露!', tankX - 24, groundY - 56);
    }

    ctx.fillStyle = '#b9c0ca';
    ctx.font = '600 11px "Noto Sans TC", sans-serif';
    ctx.fillText('鋼軌捷克刺蝟頂起戰車履帶使之懸空擱淺', 14, 22);
  }

  drawPanzerfaustAmbush(ctx, w, h, t) {
    // 城市廢墟側面：樓上射手向下伏擊 + 床墊附加裝甲對策
    const roadY = h * 0.78;
    ctx.fillStyle = '#252a33';
    ctx.fillRect(0, roadY, w, h - roadY);

    // 廢墟大樓左
    ctx.fillStyle = '#333b48';
    ctx.fillRect(24, 34, 72, roadY - 34);
    ctx.fillStyle = '#0d121a';
    ctx.fillRect(46, 58, 28, 24); // 二樓窗口

    // 坦克於道路中央
    const tx = w * 0.56;
    ctx.fillStyle = '#6c8f5e';
    ctx.fillRect(tx - 44, roadY - 26, 88, 26);
    ctx.fillRect(tx - 20, roadY - 44, 42, 18);
    ctx.fillRect(tx + 22, roadY - 37, 34, 4);

    // 焊裝床墊防禦柵欄
    ctx.strokeStyle = '#e09f3e';
    ctx.lineWidth = 2;
    ctx.strokeRect(tx - 52, roadY - 30, 8, 26);

    // 鐵拳聚能彈飛向頂部 / 側柵欄
    const p = (t * 0.85) % 1;
    const fx = 76 + (tx - 52 - 76) * p;
    const fy = 70 + (roadY - 22 - 70) * p;
    ctx.strokeStyle = 'rgba(200, 75, 49, 0.45)';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(76, 70);
    ctx.lineTo(tx - 52, roadY - 22);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#c84b31';
    ctx.beginPath();
    ctx.arc(fx, fy, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e09f3e';
    ctx.font = '600 11px "Noto Sans TC", sans-serif';
    ctx.fillText('二樓窗口俯射破甲 vs. 焊裝鐵絲網提前引爆射流', 14, 22);
  }

  drawThachWeave(ctx, w, h, t) {
    // 薩奇剪雙機編隊交叉迴旋（兩條正弦交叉曲線）
    const steps = 60;
    ctx.strokeStyle = 'rgba(77, 136, 181, 0.38)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const x = 30 + u * (w - 60);
      const y = h * 0.52 + Math.sin(u * Math.PI * 2) * 44;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(224, 159, 62, 0.38)';
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const x = 30 + u * (w - 60);
      const y = h * 0.52 - Math.sin(u * Math.PI * 2) * 44;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    const p = (t * 0.35) % 1;
    const x = 30 + p * (w - 60);
    const y1 = h * 0.52 + Math.sin(p * Math.PI * 2) * 44;
    const y2 = h * 0.52 - Math.sin(p * Math.PI * 2) * 44;

    // 雙友機
    ctx.fillStyle = '#79b8e8';
    ctx.beginPath();
    ctx.arc(x, y1, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e09f3e';
    ctx.beginPath();
    ctx.arc(x, y2, 5.5, 0, Math.PI * 2);
    ctx.fill();

    // 追擊尾敵機
    const ex = Math.max(20, x - 34);
    const ey = h * 0.52 + Math.sin(Math.max(0, p - 0.06) * Math.PI * 2) * 44;
    ctx.fillStyle = '#c84b31';
    ctx.beginPath();
    ctx.arc(ex, ey, 5, 0, Math.PI * 2);
    ctx.fill();

    // 當雙機交叉時友機迎頭開火
    if (Math.abs(y1 - y2) < 28) {
      ctx.strokeStyle = '#e09f3e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y2);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }

    ctx.fillStyle = '#79b8e8';
    ctx.font = '600 11px "Noto Sans TC", sans-serif';
    ctx.fillText('薩奇剪交叉飛行：友機互相掩護掃射咬尾敵機', 14, 22);
  }

  dispose() {
    this.disposed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.items = [];
  }
}
