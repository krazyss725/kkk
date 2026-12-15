// 《海軍雷達海戰棋》純 JavaScript 戰術網格對決小遊戲

const FLEET_TYPES = [
  { name: '大和級超弩級戰艦', size: 4 },
  { name: '航空母艦', size: 3 },
  { name: '重巡洋艦', size: 3 },
  { name: 'VII-C 型 U 艇', size: 2 },
];

export class NavalDuelGame {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this.gridSize = 8;
    this.timerId = 0;
    this.disposed = false;
    this.reset();
  }

  reset() {
    window.clearTimeout(this.timerId);
    this.phase = 'PLAYING'; // PLAYING | GAME_OVER
    this.turn = 'PLAYER'; // PLAYER | ENEMY
    this.shotsFired = 0;
    this.playerHits = 0;
    this.enemyHits = 0;
    this.totalShipCells = FLEET_TYPES.reduce((sum, s) => sum + s.size, 0);
    this.playerBoard = this.createEmptyBoard();
    this.enemyBoard = this.createEmptyBoard();
    this.placeRandomFleet(this.playerBoard);
    this.placeRandomFleet(this.enemyBoard);
    this.logLines = ['雷達已鎖定敵方艦隊海域。點擊右側「敵軍海域」格子發射主砲齊射！'];
    this.render();
  }

  createEmptyBoard() {
    return Array.from({ length: this.gridSize }, () =>
      Array.from({ length: this.gridSize }, () => ({ hasShip: false, hit: false, shipName: '' }))
    );
  }

  placeRandomFleet(board) {
    for (const ship of FLEET_TYPES) {
      let placed = false;
      let tries = 0;
      while (!placed && tries < 200) {
        tries++;
        const horiz = Math.random() < 0.5;
        const r = Math.floor(Math.random() * (horiz ? this.gridSize : this.gridSize - ship.size + 1));
        const c = Math.floor(Math.random() * (horiz ? this.gridSize - ship.size + 1 : this.gridSize));
        let ok = true;
        for (let k = 0; k < ship.size; k++) {
          const rr = horiz ? r : r + k;
          const cc = horiz ? c + k : c;
          if (board[rr][cc].hasShip) {
            ok = false;
            break;
          }
        }
        if (ok) {
          for (let k = 0; k < ship.size; k++) {
            const rr = horiz ? r : r + k;
            const cc = horiz ? c + k : c;
            board[rr][cc].hasShip = true;
            board[rr][cc].shipName = ship.name;
          }
          placed = true;
        }
      }
    }
  }

  playSonarBeep(isHit) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isHit ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(isHit ? 220 : 660, now);
      osc.frequency.exponentialRampToValueAtTime(isHit ? 55 : 440, now + 0.18);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.21);
    } catch {
      // ignore
    }
  }

  handlePlayerShot(r, c) {
    if (this.phase !== 'PLAYING' || this.turn !== 'PLAYER') return;
    const cell = this.enemyBoard[r][c];
    if (cell.hit) return;

    cell.hit = true;
    this.shotsFired += 1;
    const coord = `${String.fromCharCode(65 + r)}${c + 1}`;

    if (cell.hasShip) {
      this.playerHits += 1;
      this.playSonarBeep(true);
      this.logLines.unshift(`我方齊射 [${coord}] 命中敵方「${cell.shipName}」！`);
    } else {
      this.playSonarBeep(false);
      this.logLines.unshift(`我方齊射 [${coord}] 落海失的（水柱）。`);
    }
    this.logLines = this.logLines.slice(0, 6);

    if (this.playerHits >= this.totalShipCells) {
      this.phase = 'GAME_OVER';
      this.logLines.unshift(`捷報！全殲敵方艦隊（共發射 ${this.shotsFired} 輪齊射）。`);
      this.render();
      return;
    }

    this.turn = 'ENEMY';
    this.render();

    this.timerId = window.setTimeout(() => {
      if (this.disposed || this.phase !== 'PLAYING') return;
      this.executeEnemyTurn();
    }, 550);
  }

  executeEnemyTurn() {
    const candidates = [];
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        if (!this.playerBoard[r][c].hit) candidates.push({ r, c });
      }
    }
    if (candidates.length === 0) return;

    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    const cell = this.playerBoard[pick.r][pick.c];
    cell.hit = true;
    const coord = `${String.fromCharCode(65 + pick.r)}${pick.c + 1}`;

    if (cell.hasShip) {
      this.enemyHits += 1;
      this.logLines.unshift(`警告：敵艦砲擊 [${coord}] 命中我方「${cell.shipName}」！`);
    } else {
      this.logLines.unshift(`敵艦砲擊 [${coord}] 偏離航道。`);
    }
    this.logLines = this.logLines.slice(0, 6);

    if (this.enemyHits >= this.totalShipCells) {
      this.phase = 'GAME_OVER';
      this.logLines.unshift('我方艦隊全數喪失戰力，撤出海域。');
    } else {
      this.turn = 'PLAYER';
    }
    this.render();
  }

  render() {
    const winText =
      this.phase === 'GAME_OVER'
        ? this.playerHits >= this.totalShipCells
          ? '海戰大捷！敵方艦隊全滅'
          : '作戰失利！我方艦隊沉沒'
        : this.turn === 'PLAYER'
          ? '我方射擊回合'
          : '敵軍雷達反擊中...';

    const renderGrid = (board, isEnemy) =>
      board
        .map((row, r) =>
          row
            .map((cell, c) => {
              let cls = 'naval-cell';
              let label = '';
              if (cell.hit && cell.hasShip) {
                cls += ' is-hit';
                label = '✕';
              } else if (cell.hit) {
                cls += ' is-miss';
                label = '·';
              } else if (!isEnemy && cell.hasShip) {
                cls += ' is-ship';
              }
              if (isEnemy) {
                return `<button type="button" class="${cls}" data-er="${r}" data-ec="${c}" ${cell.hit || this.phase !== 'PLAYING' ? 'disabled' : ''} aria-label="敵軍海域 ${String.fromCharCode(65 + r)}${c + 1}">${label}</button>`;
              }
              return `<div class="${cls}">${label}</div>`;
            })
            .join('')
        )
        .join('');

    this.containerEl.innerHTML = `
      <div class="naval-duel-shell">
        <div class="game-hud-bar">
          <div class="game-hud-stats">
            <div class="hud-stat-chip">
              <span class="hud-stat-label">戰局狀態</span>
              <strong>${winText}</strong>
            </div>
            <div class="hud-stat-chip">
              <span class="hud-stat-label">我方命中</span>
              <strong class="tabular-nums">${this.playerHits} / ${this.totalShipCells}</strong>
            </div>
            <div class="hud-stat-chip">
              <span class="hud-stat-label">敵方命中</span>
              <strong class="tabular-nums">${this.enemyHits} / ${this.totalShipCells}</strong>
            </div>
          </div>
          <button type="button" class="btn-solid" id="nd-restart">重新部署艦隊</button>
        </div>

        <div class="naval-boards-grid">
          <div class="naval-board-card">
            <h3 class="naval-board-title">我方巡弋海域（自動佈陣）</h3>
            <div class="naval-grid">${renderGrid(this.playerBoard, false)}</div>
          </div>

          <div class="naval-board-card">
            <h3 class="naval-board-title">敵軍雷達目標海域（點擊開火）</h3>
            <div class="naval-grid">${renderGrid(this.enemyBoard, true)}</div>
          </div>
        </div>

        <div class="naval-log-box">
          ${this.logLines.map((l) => `<p>${l}</p>`).join('')}
        </div>
      </div>
    `;

    this.containerEl.querySelector('#nd-restart')?.addEventListener('click', () => this.reset());
    this.containerEl.querySelectorAll('[data-er]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.handlePlayerShot(Number(btn.getAttribute('data-er')), Number(btn.getAttribute('data-ec')));
      });
    });
  }

  dispose() {
    this.disposed = true;
    window.clearTimeout(this.timerId);
  }
}
