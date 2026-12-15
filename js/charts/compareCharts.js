// 戰力對比實驗室 — 原生 HTML5 Canvas 五維雷達圖與分組長條圖控制器

const AXES = [
  { key: 'firepower', label: '火力毀傷', short: '火力' },
  { key: 'protection', label: '防護／生存', short: '防護' },
  { key: 'mobility', label: '戰場機動', short: '機動' },
  { key: 'range', label: '航程續航', short: '航程' },
  { key: 'impact', label: '戰史影響', short: '影響力' },
];

const LEFT_COLOR = '#e09f3e';
const RIGHT_COLOR = '#4d88b5';

function readThemePalette() {
  const styles = window.getComputedStyle(document.documentElement);
  const isLight = document.documentElement.classList.contains('light');
  return {
    bgElevated: styles.getPropertyValue('--bg-elevated').trim() || (isLight ? '#fbf9f4' : '#181f2a'),
    textPrimary: styles.getPropertyValue('--text-primary').trim() || (isLight ? '#1a1917' : '#f1ede4'),
    textSecondary: styles.getPropertyValue('--text-secondary').trim() || (isLight ? '#4c4842' : '#b9c0ca'),
    textMuted: styles.getPropertyValue('--text-muted').trim() || (isLight ? '#736d64' : '#828c99'),
    gridStroke: styles.getPropertyValue('--border-strong').trim() || (isLight ? '#b4aa98' : '#374558'),
    hairline: styles.getPropertyValue('--border-hairline').trim() || (isLight ? '#d4cdc0' : '#232c3a'),
    isLight,
  };
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

export class ComparisonChartsController {
  constructor(radarCanvas, barCanvas, leftWeapon, rightWeapon, onHoverUpdate = null) {
    this.radarCanvas = radarCanvas;
    this.barCanvas = barCanvas;
    this.left = leftWeapon;
    this.right = rightWeapon;
    this.onHoverUpdate = onHoverUpdate;

    this.hoverAxisIndex = -1;
    this.animProgress = 0;
    this.animRaf = null;
    this.disposed = false;
    this.radarVertices = [];
    this.barRowBoxes = [];

    this._onResize = () => this.drawAll();
    this._onThemeObserver = new MutationObserver(() => this.drawAll());
    this._onThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', this._onResize);

    this.bindPointerEvents();
    this.startIntroAnimation();
  }

  setWeapons(leftWeapon, rightWeapon) {
    this.left = leftWeapon;
    this.right = rightWeapon;
    this.hoverAxisIndex = -1;
    this.startIntroAnimation();
  }

  startIntroAnimation() {
    if (this.animRaf) {
      cancelAnimationFrame(this.animRaf);
      this.animRaf = null;
    }
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      this.animProgress = 1;
      this.drawAll();
      return;
    }

    const start = performance.now();
    const duration = 560;
    const step = (now) => {
      if (this.disposed) return;
      const t = Math.min(1, (now - start) / duration);
      this.animProgress = easeOutCubic(t);
      this.drawAll();
      if (t < 1) {
        this.animRaf = requestAnimationFrame(step);
      } else {
        this.animRaf = null;
      }
    };
    this.animRaf = requestAnimationFrame(step);
  }

  bindPointerEvents() {
    if (this.radarCanvas) {
      this._onRadarMove = (e) => {
        const rect = this.radarCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const cx = rect.width / 2;
        const cy = rect.height / 2 + 4;
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);

        if (dist < 16 || dist > Math.min(rect.width, rect.height) * 0.48) {
          this.setHoverAxis(-1);
          return;
        }
        let angle = Math.atan2(dy, dx) + Math.PI / 2;
        if (angle < 0) angle += Math.PI * 2;
        const sector = (Math.PI * 2) / AXES.length;
        const idx = Math.round(angle / sector) % AXES.length;
        this.setHoverAxis(idx);
      };
      this._onRadarLeave = () => this.setHoverAxis(-1);
      this.radarCanvas.addEventListener('mousemove', this._onRadarMove);
      this.radarCanvas.addEventListener('mouseleave', this._onRadarLeave);
    }

    if (this.barCanvas) {
      this._onBarMove = (e) => {
        const rect = this.barCanvas.getBoundingClientRect();
        const y = e.clientY - rect.top;
        let found = -1;
        for (let i = 0; i < this.barRowBoxes.length; i += 1) {
          const box = this.barRowBoxes[i];
          if (y >= box.top && y <= box.bottom) {
            found = i;
            break;
          }
        }
        this.setHoverAxis(found);
      };
      this._onBarLeave = () => this.setHoverAxis(-1);
      this.barCanvas.addEventListener('mousemove', this._onBarMove);
      this.barCanvas.addEventListener('mouseleave', this._onBarLeave);
    }
  }

  setHoverAxis(idx) {
    if (this.hoverAxisIndex === idx) return;
    this.hoverAxisIndex = idx;
    this.drawAll();
    if (this.onHoverUpdate) {
      if (idx >= 0) {
        const ax = AXES[idx];
        const lVal = this.left.ratings[ax.key];
        const rVal = this.right.ratings[ax.key];
        this.onHoverUpdate({ axis: ax, leftVal: lVal, rightVal: rVal });
      } else {
        this.onHoverUpdate(null);
      }
    }
  }

  prepareCanvas(canvas, desiredHeight) {
    if (!canvas) return null;
    const parentWidth = Math.max(260, Math.floor(canvas.parentElement ? canvas.parentElement.clientWidth - 2 : 380));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = `${parentWidth}px`;
    canvas.style.height = `${desiredHeight}px`;
    canvas.width = Math.floor(parentWidth * dpr);
    canvas.height = Math.floor(desiredHeight * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width: parentWidth, height: desiredHeight };
  }

  drawAll() {
    if (this.disposed) return;
    const palette = readThemePalette();
    this.drawRadarChart(palette);
    this.drawBarChart(palette);
  }

  drawRadarChart(palette) {
    const setup = this.prepareCanvas(this.radarCanvas, 330);
    if (!setup) return;
    const { ctx, width, height } = setup;

    ctx.clearRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2 + 8;
    const maxR = Math.min(width, height) * 0.34;
    const p = this.animProgress;

    const pointAt = (idx, ratio) => {
      const angle = -Math.PI / 2 + (idx * Math.PI * 2) / AXES.length;
      return {
        x: cx + Math.cos(angle) * maxR * ratio,
        y: cy + Math.sin(angle) * maxR * ratio,
      };
    };

    // 背景同心五邊形網格
    const rings = [0.25, 0.5, 0.75, 1.0];
    rings.forEach((r, ringIdx) => {
      ctx.beginPath();
      AXES.forEach((_, idx) => {
        const pt = pointAt(idx, r);
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle = ringIdx % 2 === 0 ? 'rgba(128, 145, 170, 0.035)' : 'rgba(128, 145, 170, 0.015)';
      ctx.fill();
      ctx.strokeStyle = palette.gridStroke;
      ctx.globalAlpha = ringIdx === rings.length - 1 ? 0.75 : 0.42;
      ctx.lineWidth = ringIdx === rings.length - 1 ? 1.4 : 1;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // 頂軸刻度標記
      const tickPt = pointAt(0, r);
      ctx.fillStyle = palette.textMuted;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.round(r * 100)), tickPt.x + 5, tickPt.y);
    });

    // 放射軸線與標籤
    AXES.forEach((ax, idx) => {
      const outer = pointAt(idx, 1);
      const isHover = idx === this.hoverAxisIndex;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(outer.x, outer.y);
      ctx.strokeStyle = isHover ? LEFT_COLOR : palette.gridStroke;
      ctx.globalAlpha = isHover ? 0.95 : 0.45;
      ctx.lineWidth = isHover ? 2 : 1;
      ctx.stroke();
      ctx.globalAlpha = 1;

      const labelPos = pointAt(idx, 1.24);
      ctx.fillStyle = isHover ? palette.textPrimary : palette.textSecondary;
      ctx.font = isHover ? '700 13px "Noto Sans TC", sans-serif' : '500 12px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ax.short, labelPos.x, labelPos.y);
    });

    // 繪製兩款武器多邊形
    const drawPolygon = (weapon, color, fillAlpha) => {
      const pts = AXES.map((ax, idx) => {
        const val = (weapon.ratings[ax.key] / 100) * p;
        return pointAt(idx, val);
      });

      ctx.beginPath();
      pts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.globalAlpha = fillAlpha;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      pts.forEach((pt, idx) => {
        const isHover = idx === this.hoverAxisIndex;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isHover ? 5.5 : 3.4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = palette.bgElevated;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
    };

    drawPolygon(this.right, RIGHT_COLOR, 0.22);
    drawPolygon(this.left, LEFT_COLOR, 0.24);

    // 懸停數值浮層卡片
    if (this.hoverAxisIndex >= 0) {
      const ax = AXES[this.hoverAxisIndex];
      const lVal = this.left.ratings[ax.key];
      const rVal = this.right.ratings[ax.key];
      const boxW = 198;
      const boxH = 62;
      const bx = width - boxW - 10;
      const by = 8;

      ctx.fillStyle = palette.isLight ? 'rgba(251, 249, 244, 0.96)' : 'rgba(11, 14, 19, 0.94)';
      ctx.strokeStyle = palette.gridStroke;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = palette.textPrimary;
      ctx.font = '700 12px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(ax.label, bx + 10, by + 8);

      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillStyle = LEFT_COLOR;
      ctx.fillText(`甲：${lVal}`, bx + 10, by + 30);

      ctx.fillStyle = RIGHT_COLOR;
      ctx.fillText(`乙：${rVal}`, bx + 78, by + 30);

      const diff = lVal - rVal;
      ctx.fillStyle = diff === 0 ? palette.textMuted : diff > 0 ? LEFT_COLOR : RIGHT_COLOR;
      ctx.fillText(diff === 0 ? '平手' : diff > 0 ? `甲 +${diff}` : `乙 +${Math.abs(diff)}`, bx + 142, by + 30);
    }
  }

  drawBarChart(palette) {
    const setup = this.prepareCanvas(this.barCanvas, 330);
    if (!setup) return;
    const { ctx, width, height } = setup;

    ctx.clearRect(0, 0, width, height);
    const padLeft = 88;
    const padRight = 54;
    const padTop = 26;
    const padBottom = 28;
    const plotW = Math.max(80, width - padLeft - padRight);
    const plotH = height - padTop - padBottom;
    const rowH = plotH / AXES.length;
    const p = this.animProgress;

    this.barRowBoxes = [];

    // 垂直網格線與 0/25/50/75/100 刻度
    [0, 25, 50, 75, 100].forEach((tick) => {
      const gx = padLeft + (tick / 100) * plotW;
      ctx.beginPath();
      ctx.moveTo(gx, padTop - 4);
      ctx.lineTo(gx, height - padBottom);
      ctx.strokeStyle = palette.hairline;
      ctx.lineWidth = tick === 0 || tick === 100 ? 1.2 : 1;
      ctx.stroke();

      ctx.fillStyle = palette.textMuted;
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(String(tick), gx, height - padBottom + 6);
    });

    AXES.forEach((ax, idx) => {
      const top = padTop + idx * rowH;
      const bottom = top + rowH;
      this.barRowBoxes.push({ top, bottom });

      const isHover = idx === this.hoverAxisIndex;
      if (isHover) {
        ctx.fillStyle = 'rgba(224, 159, 62, 0.08)';
        ctx.fillRect(0, top + 2, width, rowH - 4);
      }

      // 分隔線
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(0, top);
        ctx.lineTo(width, top);
        ctx.strokeStyle = palette.hairline;
        ctx.globalAlpha = 0.65;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // 維度名稱
      ctx.fillStyle = isHover ? palette.textPrimary : palette.textSecondary;
      ctx.font = isHover ? '700 12px "Noto Sans TC", sans-serif' : '600 12px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(ax.label, 4, top + rowH / 2);

      const barH = Math.min(14, Math.max(9, (rowH - 22) / 2));
      const gap = 4;
      const centerY = top + rowH / 2;
      const yLeft = centerY - barH - gap / 2;
      const yRight = centerY + gap / 2;

      const lVal = this.left.ratings[ax.key];
      const rVal = this.right.ratings[ax.key];
      const wLeft = (lVal / 100) * plotW * p;
      const wRight = (rVal / 100) * plotW * p;

      // 背景軌道
      ctx.fillStyle = palette.hairline;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(padLeft, yLeft, plotW, barH);
      ctx.fillRect(padLeft, yRight, plotW, barH);
      ctx.globalAlpha = 1;

      // 兵器甲長條
      ctx.fillStyle = LEFT_COLOR;
      ctx.beginPath();
      ctx.roundRect(padLeft, yLeft, Math.max(2, wLeft), barH, [0, 3, 3, 0]);
      ctx.fill();

      // 兵器乙長條
      ctx.fillStyle = RIGHT_COLOR;
      ctx.beginPath();
      ctx.roundRect(padLeft, yRight, Math.max(2, wRight), barH, [0, 3, 3, 0]);
      ctx.fill();

      // 數值標籤
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = lVal >= rVal ? LEFT_COLOR : palette.textSecondary;
      ctx.fillText(String(lVal), padLeft + wLeft + 6, yLeft + barH / 2);

      ctx.fillStyle = rVal >= lVal ? RIGHT_COLOR : palette.textSecondary;
      ctx.fillText(String(rVal), padLeft + wRight + 6, yRight + barH / 2);
    });
  }

  dispose() {
    this.disposed = true;
    if (this.animRaf) cancelAnimationFrame(this.animRaf);
    window.removeEventListener('resize', this._onResize);
    this._onThemeObserver.disconnect();
    if (this.radarCanvas) {
      this.radarCanvas.removeEventListener('mousemove', this._onRadarMove);
      this.radarCanvas.removeEventListener('mouseleave', this._onRadarLeave);
    }
    if (this.barCanvas) {
      this.barCanvas.removeEventListener('mousemove', this._onBarMove);
      this.barCanvas.removeEventListener('mouseleave', this._onBarLeave);
    }
  }
}
