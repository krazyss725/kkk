// 二戰全球軍武典藏館 — 純 JavaScript SPA 核心主程式

import { WEAPONS_DATA, BRANCH_LABELS, NATION_LABELS } from './data/weapons.js';
import { TIMELINE_EVENTS } from './data/timeline.js';
import { TACTICS_DATA, BATTLE_SIMULATIONS } from './data/tactics.js';
import { QUIZ_QUESTIONS } from './data/quiz.js';
import { Weapon3DViewer, playWeaponAudio } from './three/viewer3d.js';
import { BattleSim3DViewer } from './three/battleSim3d.js';
import { ComparisonChartsController } from './charts/compareCharts.js';
import { TacticsCanvasManager } from './charts/tacticsCanvas.js';
import { TankBattleGame } from './games/tankBattle.js';
import { NavalDuelGame } from './games/navalDuel.js';

const STORAGE_SAVED_KEY = 'ww2_archive_saved_v1';
const STORAGE_NOTES_KEY = 'ww2_archive_notes_v1';
const STORAGE_THEME_KEY = 'ww2_archive_theme_v2';

const state = {
  branchFilter: 'all',
  nationFilter: 'all',
  searchQuery: '',
  sortBy: 'year_asc',
  studioWeaponId: 'tiger-i',
  compareLeftId: 'tiger-i',
  compareRightId: 't34-85',
  tacticsTab: 'battlesim', // battlesim | tactics | timeline
  battleSimId: 'normandy-1944',
  timelineBranch: 'all',
  arenaMode: 'tank', // tank | naval | quiz
  quizIndex: 0,
  quizScore: 0,
  quizAnswered: false,
  quizSelectedOption: -1,
  quizFinished: false,
  savedIds: loadJsonStorage(STORAGE_SAVED_KEY, ['tiger-i', 'yamato', 'p51-mustang']),
  notesMap: loadJsonStorage(STORAGE_NOTES_KEY, {}),
};

let activeViewer = null;
let activeGame = null;
let activeCharts = null;
let activeBattleSim = null;
let activeTacticsCanvas = null;

function loadJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJsonStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略隱私模式儲存限制
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getWeaponById(id) {
  return WEAPONS_DATA.find((w) => w.id === id) || WEAPONS_DATA[0];
}

function isSaved(id) {
  return state.savedIds.includes(id);
}

function toggleSaved(id) {
  if (isSaved(id)) {
    state.savedIds = state.savedIds.filter((x) => x !== id);
  } else {
    state.savedIds = [...state.savedIds, id];
  }
  saveJsonStorage(STORAGE_SAVED_KEY, state.savedIds);
  updateSavedCounter();
}

function updateSavedCounter() {
  const el = document.getElementById('header-saved-count');
  if (el) el.textContent = String(state.savedIds.length);
}

function disposeActiveViewer() {
  if (activeViewer) {
    activeViewer.dispose();
    activeViewer = null;
  }
}

function disposeActiveGame() {
  if (activeGame) {
    activeGame.dispose();
    activeGame = null;
  }
}

function disposeActiveCharts() {
  if (activeCharts) {
    activeCharts.dispose();
    activeCharts = null;
  }
}

function disposeActiveBattleSim() {
  if (activeBattleSim) {
    activeBattleSim.dispose();
    activeBattleSim = null;
  }
}

function disposeActiveTacticsCanvas() {
  if (activeTacticsCanvas) {
    activeTacticsCanvas.dispose();
    activeTacticsCanvas = null;
  }
}

// ==================== 路由解析 ====================
function parseRoute() {
  const raw = window.location.hash.replace(/^#/, '') || '/catalog';
  const parts = raw.split('/').filter(Boolean);
  if (parts[0] === 'weapon' && parts[1]) {
    return { page: 'detail', weaponId: parts[1] };
  }
  if (parts[0] === 'quiz') {
    state.arenaMode = 'quiz';
    return { page: 'arena' };
  }
  if (parts[0] === 'tactics') {
    state.tacticsTab = 'tactics';
    return { page: 'timeline' };
  }
  if (['catalog', 'studio', 'compare', 'timeline', 'arena'].includes(parts[0])) {
    return { page: parts[0] };
  }
  return { page: 'catalog' };
}

function navigate(hashPath) {
  window.location.hash = hashPath;
}

function syncActiveNav(page) {
  const activeKey = page === 'detail' ? 'catalog' : page;
  document.querySelectorAll('[data-nav]').forEach((link) => {
    const match = link.getAttribute('data-nav') === activeKey;
    link.classList.toggle('is-active', match);
  });
}

// ==================== 3D 展示區塊共用渲染與綁定 ====================
function build3DViewportHtml(weapon, isTallStudio = false) {
  const finishesHtml = weapon.model3d.finishes
    .map(
      (f, idx) => `
      <button
        type="button"
        class="dock-swatch ${idx === 0 ? 'is-active' : ''}"
        data-finish-index="${idx}"
        title="${escapeHtml(f.name)}"
        aria-label="塗裝：${escapeHtml(f.name)}"
        style="background-color: #${f.hullColor.toString(16).padStart(6, '0')};"
      ></button>`
    )
    .join('');

  const partsTabsHtml = weapon.model3d.parts
    .map(
      (p) => `
      <button type="button" class="part-tab-btn" data-part-id="${escapeHtml(p.id)}">
        ${escapeHtml(p.name)}
      </button>`
    )
    .join('');

  return `
    <div class="viewport-3d-shell ${isTallStudio ? 'is-studio-tall' : ''}" id="viewer-shell">
      <div class="viewport-canvas-mount" id="three-canvas-mount"></div>

      <div class="hud-top-badge">
        <h3>${escapeHtml(weapon.name)}</h3>
        <p>${escapeHtml(NATION_LABELS[weapon.nation])} · ${escapeHtml(BRANCH_LABELS[weapon.branch])} · 拖曳旋轉 / 滾輪縮放 / 點擊部件檢視</p>
      </div>

      <div class="hud-part-callout" id="hud-part-callout" hidden>
        <strong id="callout-title"></strong>
        <span id="callout-desc"></span>
      </div>

      <div class="dock-wrapper" id="dock-wrapper">
        <button type="button" class="dock-toggle-btn" id="btn-toggle-dock">▾ 隱藏控制列</button>
        <div class="dock-panel">
          <div class="dock-group">
            <label class="dock-label" for="explode-range">結構拆解</label>
            <input id="explode-range" class="dock-range" type="range" min="0" max="100" value="0" />
          </div>

          <div class="dock-group">
            <span class="dock-label">歷史塗裝</span>
            ${finishesHtml}
          </div>

          <div class="dock-group">
            <button type="button" class="dock-btn is-active" data-cam="iso">等角</button>
            <button type="button" class="dock-btn" data-cam="side">側面</button>
            <button type="button" class="dock-btn" data-cam="front">正面</button>
            <button type="button" class="dock-btn" data-cam="top">俯視</button>
          </div>

          <div class="dock-group">
            <button type="button" class="dock-btn" id="btn-auto-rotate">自動旋轉</button>
            <button type="button" class="dock-btn" id="btn-play-audio">試聽聲效</button>
          </div>
        </div>
      </div>
    </div>

    <div class="parts-inspector-strip" id="parts-inspector-strip">
      ${partsTabsHtml}
    </div>
  `;
}

function mount3DViewer(weapon) {
  const mount = document.getElementById('three-canvas-mount');
  if (!mount) return;

  const callout = document.getElementById('hud-part-callout');
  const calloutTitle = document.getElementById('callout-title');
  const calloutDesc = document.getElementById('callout-desc');

  function showPartInfo(partId) {
    const part = weapon.model3d.parts.find((p) => p.id === partId);
    document.querySelectorAll('#parts-inspector-strip .part-tab-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-part-id') === partId);
    });
    if (part && callout && calloutTitle && calloutDesc) {
      calloutTitle.textContent = part.name;
      calloutDesc.textContent = part.desc;
      callout.hidden = false;
    }
  }

  activeViewer = new Weapon3DViewer(mount, (partId) => {
    showPartInfo(partId);
  });
  activeViewer.loadWeapon(weapon, 0);

  const explodeInput = document.getElementById('explode-range');
  if (explodeInput) {
    explodeInput.addEventListener('input', (e) => {
      const val = Number(e.target.value) / 100;
      activeViewer.setExplode(val);
    });
  }

  document.querySelectorAll('.dock-swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-finish-index'));
      document.querySelectorAll('.dock-swatch').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      activeViewer.setFinish(weapon.model3d.finishes[idx]);
    });
  });

  document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cam = btn.getAttribute('data-cam');
      document.querySelectorAll('[data-cam]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      activeViewer.setCameraPreset(cam);
    });
  });

  const autoBtn = document.getElementById('btn-auto-rotate');
  if (autoBtn) {
    autoBtn.addEventListener('click', () => {
      const next = !autoBtn.classList.contains('is-active');
      autoBtn.classList.toggle('is-active', next);
      activeViewer.setAutoRotate(next);
    });
  }

  const audioBtn = document.getElementById('btn-play-audio');
  if (audioBtn) {
    audioBtn.addEventListener('click', () => playWeaponAudio(weapon));
  }

  const dockWrapper = document.getElementById('dock-wrapper');
  const toggleDockBtn = document.getElementById('btn-toggle-dock');
  if (dockWrapper && toggleDockBtn) {
    toggleDockBtn.addEventListener('click', () => {
      const collapsed = dockWrapper.classList.toggle('is-collapsed');
      toggleDockBtn.textContent = collapsed ? '▴ 顯示控制列' : '▾ 隱藏控制列';
    });
  }

  document.querySelectorAll('#parts-inspector-strip .part-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.getAttribute('data-part-id');
      activeViewer.highlightPart(pid);
      showPartInfo(pid);
    });
  });
}

// ==================== 頁面一：總覽典藏圖鑑 ====================
function renderCatalogPage(root) {
  const filtered = getFilteredWeapons();

  root.innerHTML = `
    <div class="page-container">
      <section class="exhibition-hero">
        <div class="hero-copy-col">
          <div>
            <p class="eyebrow-text">1939–1945 歷史檔案 · 數位兵器特展</p>
            <h1 class="hero-title">第二次世界大戰<br />海陸空兵器全史與 3D 結構典藏</h1>
            <p class="hero-subtitle">
              從庫斯克鋼鐵洪流、諾曼第岸防要塞與中途島海空對決，到反戰車砲火網與長程制空權爭奪。本館典藏五大參戰強權共十九型代表性兵器與野戰工事，結合真實歷史檔案影像、深度戰史事蹟、3D 拆解檢視與戰役動態推演，完整重現工業與戰術交會的時代全貌。
            </p>
            <div class="hero-actions">
              <a href="#/arena" class="btn-solid">玩二戰坦克對戰</a>
              <a href="#/timeline" class="btn-outline">戰役 3D 模擬與工事</a>
              <a href="#/studio" class="btn-outline">進入 3D 兵器工房</a>
              <a href="#/compare" class="btn-outline">雙機戰力雷達圖</a>
              <button type="button" class="btn-outline" id="btn-random-weapon">隨機兵器探索</button>
            </div>
          </div>
        </div>

        <div class="hero-media-col">
          <img src="./images/hero/archive_banner.jpg" alt="1944 年諾曼第登陸行動歷史檔案照片" referrerpolicy="no-referrer" />
          <div class="hero-media-caption">
            <p>檔案原片：1944 年 6 月盟軍搶灘登陸奧馬哈海灘——近代史上最大規模海、陸、空三軍立體兵器協同作戰。</p>
          </div>
        </div>
      </section>

      <section class="archive-kpi-strip" aria-label="典藏館統計摘要">
        <div class="kpi-cell">
          <span class="kpi-label">收錄經典兵器</span>
          <span class="kpi-value tabular-nums">19 型主力裝備</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-label">涵蓋作戰領域</span>
          <span class="kpi-value">陸戰 · 反甲 · 岸防 · 海空</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-label">主要參戰強權</span>
          <span class="kpi-value">德 · 蘇 · 美 · 英 · 日</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-label">互動研究工具</span>
          <span class="kpi-value">3D 拆解 · 雷達長條圖 · 戰役模擬</span>
        </div>
      </section>

      <section class="filter-toolbar" aria-label="典藏兵器篩選列">
        <div class="filter-top-row">
          <div class="segmented-group" role="group" aria-label="作戰軍種篩選">
            ${renderFilterButtons(
              [
                { id: 'all', label: '全部軍種' },
                { id: 'land', label: '陸戰與岸防 (9)' },
                { id: 'sea', label: '海戰艦艇 (5)' },
                { id: 'air', label: '空戰機體 (5)' },
              ],
              state.branchFilter,
              'branch'
            )}
          </div>

          <div class="segmented-group" role="group" aria-label="所屬國家篩選">
            ${renderFilterButtons(
              [
                { id: 'all', label: '全部國家' },
                { id: 'germany', label: '德國' },
                { id: 'ussr', label: '蘇聯' },
                { id: 'usa', label: '美國' },
                { id: 'uk', label: '英國' },
                { id: 'japan', label: '日本' },
              ],
              state.nationFilter,
              'nation'
            )}
          </div>
        </div>

        <div class="search-sort-row">
          <div class="search-input-wrap">
            <input
              type="search"
              id="catalog-search"
              class="search-input"
              placeholder="搜尋兵器名稱、型號、主砲或戰役關鍵字..."
              value="${escapeHtml(state.searchQuery)}"
              aria-label="搜尋兵器"
            />
          </div>

          <select id="catalog-sort" class="select-control" aria-label="排序方式">
            <option value="year_asc" ${state.sortBy === 'year_asc' ? 'selected' : ''}>依服役年份：早至晚</option>
            <option value="year_desc" ${state.sortBy === 'year_desc' ? 'selected' : ''}>依服役年份：晚至早</option>
            <option value="firepower_desc" ${state.sortBy === 'firepower_desc' ? 'selected' : ''}>依火力評級：高至低</option>
            <option value="impact_desc" ${state.sortBy === 'impact_desc' ? 'selected' : ''}>依戰史影響力：高至低</option>
          </select>

          <span class="result-summary tabular-nums" id="catalog-count">共顯示 ${filtered.length} / ${WEAPONS_DATA.length} 件典藏兵器</span>
        </div>
      </section>

      <section class="weapons-grid" id="weapons-grid" aria-live="polite">
        ${renderWeaponCardsHtml(filtered)}
      </section>
    </div>
  `;

  bindCatalogEvents();
}

function renderFilterButtons(items, activeId, kind) {
  return items
    .map(
      (item) => `
      <button
        type="button"
        class="seg-btn ${activeId === item.id ? 'is-active' : ''}"
        data-filter-kind="${kind}"
        data-filter-val="${item.id}"
      >
        ${escapeHtml(item.label)}
      </button>`
    )
    .join('');
}

function getFilteredWeapons() {
  const q = state.searchQuery.trim().toLowerCase();
  const list = WEAPONS_DATA.filter((w) => {
    if (state.branchFilter !== 'all' && w.branch !== state.branchFilter) return false;
    if (state.nationFilter !== 'all' && w.nation !== state.nationFilter) return false;
    if (!q) return true;
    const haystack = [w.name, w.designation, w.category, w.summary, NATION_LABELS[w.nation], BRANCH_LABELS[w.branch], ...w.combatHistory].join(' ').toLowerCase();
    return haystack.includes(q);
  });

  return list.sort((a, b) => {
    if (state.sortBy === 'year_desc') return b.firstYear - a.firstYear;
    if (state.sortBy === 'firepower_desc') return b.ratings.firepower - a.ratings.firepower;
    if (state.sortBy === 'impact_desc') return b.ratings.impact - a.ratings.impact;
    return a.firstYear - b.firstYear;
  });
}

function renderWeaponCardsHtml(list) {
  if (list.length === 0) {
    return `
      <div style="grid-column: 1 / -1; padding: 3rem 1.5rem; text-align: center; border: 1px solid var(--border-hairline); background: var(--bg-elevated);">
        <p style="margin: 0 0 0.75rem; font-family: var(--font-serif); font-size: 1.2rem;">查無符合條件的典藏兵器</p>
        <button type="button" class="btn-outline" id="btn-reset-filters">重設所有篩選條件</button>
      </div>
    `;
  }

  return list
    .map((w) => {
      const saved = isSaved(w.id);
      return `
        <article class="weapon-card">
          <a href="#/weapon/${w.id}" class="weapon-thumb-wrap" aria-label="檢視 ${escapeHtml(w.name)}">
            <img
              src="${escapeHtml(w.image)}"
              alt="${escapeHtml(w.name)} 歷史檔案照片"
              loading="lazy"
              referrerpolicy="no-referrer"
              onerror="this.parentElement.classList.add('is-broken')"
            />
            <div class="weapon-fallback">
              <span>歷史檔案影像</span>
              <strong>${escapeHtml(w.name)}</strong>
            </div>
          </a>

          <div class="weapon-card-body">
            <div class="weapon-meta-line">
              <span>${escapeHtml(NATION_LABELS[w.nation])}</span>
              <span aria-hidden="true">·</span>
              <span>${escapeHtml(BRANCH_LABELS[w.branch])}</span>
              <span aria-hidden="true">·</span>
              <span class="tabular-nums">${escapeHtml(w.years)}</span>
            </div>

            <h2 class="weapon-card-title">
              <a href="#/weapon/${w.id}">${escapeHtml(w.name)}</a>
            </h2>
            <p class="weapon-card-designation">${escapeHtml(w.designation)}</p>
            <p class="weapon-card-summary">${escapeHtml(w.summary)}</p>

            <div class="weapon-spec-strip">
              ${w.keyMetrics
                .slice(0, 2)
                .map(
                  (m) => `
                  <div>
                    <span class="spec-mini-label">${escapeHtml(m.label)}</span>
                    <span class="spec-mini-val tabular-nums">${escapeHtml(m.value)}</span>
                  </div>`
                )
                .join('')}
            </div>
          </div>

          <div class="weapon-card-actions">
            <a href="#/weapon/${w.id}" class="btn-card-primary">詳閱史料與 3D</a>
            <button
              type="button"
              class="btn-card-secondary ${saved ? 'is-saved' : ''}"
              data-save-id="${w.id}"
            >
              ${saved ? '已收藏' : '收藏'}
            </button>
          </div>
        </article>
      `;
    })
    .join('');
}

function bindCatalogEvents() {
  document.querySelectorAll('[data-filter-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.getAttribute('data-filter-kind');
      const val = btn.getAttribute('data-filter-val');
      if (kind === 'branch') state.branchFilter = val;
      if (kind === 'nation') state.nationFilter = val;
      renderCatalogPage(document.getElementById('app-root'));
    });
  });

  const searchInput = document.getElementById('catalog-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      const filtered = getFilteredWeapons();
      const grid = document.getElementById('weapons-grid');
      const count = document.getElementById('catalog-count');
      if (grid) grid.innerHTML = renderWeaponCardsHtml(filtered);
      if (count) count.textContent = `共顯示 ${filtered.length} / ${WEAPONS_DATA.length} 件典藏兵器`;
      bindCardSaveButtons();
      bindResetFiltersBtn();
    });
  }

  const sortSelect = document.getElementById('catalog-sort');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderCatalogPage(document.getElementById('app-root'));
    });
  }

  bindCardSaveButtons();
  bindResetFiltersBtn();

  document.getElementById('btn-random-weapon')?.addEventListener('click', () => {
    const pick = WEAPONS_DATA[Math.floor(Math.random() * WEAPONS_DATA.length)];
    navigate(`#/weapon/${pick.id}`);
  });
}

function bindResetFiltersBtn() {
  const resetBtn = document.getElementById('btn-reset-filters');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      state.branchFilter = 'all';
      state.nationFilter = 'all';
      state.searchQuery = '';
      renderCatalogPage(document.getElementById('app-root'));
    });
  }
}

function bindCardSaveButtons() {
  document.querySelectorAll('[data-save-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-save-id');
      toggleSaved(id);
      const saved = isSaved(id);
      btn.classList.toggle('is-saved', saved);
      btn.textContent = saved ? '已收藏' : '收藏';
    });
  });
}

// ==================== 頁面二：武器詳細館藏檔案 ====================
function renderDetailPage(root, weaponId) {
  const weapon = getWeaponById(weaponId);
  const saved = isSaved(weapon.id);

  const specsHtml = Object.entries(weapon.specs)
    .map(
      ([k, v]) => `
      <div class="accession-row">
        <dt>${escapeHtml(k)}</dt>
        <dd class="tabular-nums">${escapeHtml(v)}</dd>
      </div>`
    )
    .join('');

  const battlesHtml = weapon.battles
    .map(
      (b) => `
      <li class="event-item">
        <span class="event-year">${escapeHtml(b.year)}</span>
        <strong class="event-title">${escapeHtml(b.title)}</strong>
        <p class="event-desc">${escapeHtml(b.desc)}</p>
      </li>`
    )
    .join('');

  const ratingLabels = [
    { key: 'firepower', label: '火力毀傷' },
    { key: 'protection', label: '防護／生存力' },
    { key: 'mobility', label: '戰場機動性' },
    { key: 'range', label: '航程與續航' },
    { key: 'impact', label: '戰史影響力' },
  ];

  const ratingsHtml = ratingLabels
    .map(
      (r) => `
      <div class="rating-row">
        <div class="rating-head">
          <span>${r.label}</span>
          <strong class="tabular-nums">${weapon.ratings[r.key]} / 100</strong>
        </div>
        <div class="rating-track">
          <div class="rating-fill" style="width: ${weapon.ratings[r.key]}%;"></div>
        </div>
      </div>`
    )
    .join('');

  const peers = WEAPONS_DATA.filter((x) => x.branch === weapon.branch && x.id !== weapon.id).slice(0, 3);

  root.innerHTML = `
    <div class="page-container">
      <div class="detail-breadcrumb">
        <a href="#/catalog" class="back-link">← 返回典藏總覽</a>
        <div style="display: flex; gap: 0.6rem; flex-wrap: wrap;">
          <button type="button" class="btn-outline" id="btn-detail-compare">與同級兵器對比</button>
          <button type="button" class="btn-solid" id="btn-detail-save">${saved ? '已收入個人筆記' : '加入收藏筆記'}</button>
        </div>
      </div>

      <header class="detail-header-block">
        <p class="eyebrow-text">
          ${escapeHtml(NATION_LABELS[weapon.nation])} · ${escapeHtml(BRANCH_LABELS[weapon.branch])} · ${escapeHtml(weapon.category)} · 服役年期 ${escapeHtml(weapon.years)} · 總產量 ${escapeHtml(weapon.productionCount)}
        </p>
        <h1 class="detail-title">${escapeHtml(weapon.name)}</h1>
        <p class="detail-subtitle">${escapeHtml(weapon.designation)}</p>
      </header>

      <section class="detail-hero-grid">
        <div class="archival-photo-panel">
          <div class="archival-photo-frame" id="detail-photo-trigger" role="button" tabindex="0" aria-label="放大檢視歷史照片">
            <img src="${escapeHtml(weapon.image)}" alt="${escapeHtml(weapon.name)} 歷史照片" referrerpolicy="no-referrer" />
            <span class="photo-zoom-hint">點擊放大原片</span>
          </div>
          <div class="figure-caption">${escapeHtml(weapon.imageCaption)}</div>
        </div>

        <div>
          <p class="eyebrow-text">館藏技術諸元表</p>
          <dl class="accession-dl">
            ${specsHtml}
          </dl>
        </div>
      </section>

      <section class="detail-3d-section" aria-label="互動式 3D 結構模型">
        <div class="stage-header-bar">
          <div>
            <p class="eyebrow-text">互動式 3D 復原模型與結構剖析</p>
            <h2 class="section-heading">立體構型檢視與組件拆解展示台</h2>
          </div>
        </div>
        ${build3DViewportHtml(weapon, false)}
      </section>

      <section class="editorial-split">
        <article class="editorial-article">
          <div class="editorial-chapter">
            <h3>01. 研發背景與工程哲學</h3>
            <div class="editorial-prose">
              ${weapon.development.map((p, i) => `<p class="${i === 0 ? 'has-dropcap' : ''}">${escapeHtml(p)}</p>`).join('')}
            </div>
          </div>

          <blockquote class="pull-quote">
            ${escapeHtml(weapon.quote.text)}
            <cite>—— ${escapeHtml(weapon.quote.author)}</cite>
          </blockquote>

          <div class="editorial-chapter">
            <h3>02. 戰史事蹟與經典戰役實錄</h3>
            <div class="editorial-prose">
              ${weapon.combatHistory.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
            </div>
          </div>

          <div class="editorial-chapter">
            <h3>03. 歷史評價與現存館藏遺產</h3>
            <div class="editorial-prose">
              <p>${escapeHtml(weapon.legacy)}</p>
            </div>
          </div>
        </article>

        <aside class="margin-sidebar">
          <div class="sidebar-box">
            <h4>綜合戰力指標</h4>
            <div class="rating-bars">${ratingsHtml}</div>
          </div>

          <div class="sidebar-box">
            <h4>關鍵戰役與服役里程碑</h4>
            <ul class="event-list">${battlesHtml}</ul>
          </div>

          <div class="sidebar-box">
            <h4>同領域關聯兵器</h4>
            <ul class="event-list">
              ${peers
                .map(
                  (p) => `
                  <li class="event-item">
                    <span class="event-year">${escapeHtml(NATION_LABELS[p.nation])} · ${escapeHtml(p.years)}</span>
                    <a href="#/weapon/${p.id}" class="event-title" style="color: var(--accent-bronze);">${escapeHtml(p.name)} →</a>
                    <p class="event-desc">${escapeHtml(p.category)}</p>
                  </li>`
                )
                .join('')}
            </ul>
          </div>
        </aside>
      </section>
    </div>
  `;

  mount3DViewer(weapon);

  const photoTrigger = document.getElementById('detail-photo-trigger');
  if (photoTrigger) {
    const open = () => openLightbox(weapon.image, weapon.name, weapon.imageCaption);
    photoTrigger.addEventListener('click', open);
    photoTrigger.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  }

  const saveBtn = document.getElementById('btn-detail-save');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      toggleSaved(weapon.id);
      saveBtn.textContent = isSaved(weapon.id) ? '已收入個人筆記' : '加入收藏筆記';
    });
  }

  const compareBtn = document.getElementById('btn-detail-compare');
  if (compareBtn) {
    compareBtn.addEventListener('click', () => {
      state.compareLeftId = weapon.id;
      const peer = WEAPONS_DATA.find((x) => x.branch === weapon.branch && x.id !== weapon.id) || WEAPONS_DATA[1];
      state.compareRightId = peer.id;
      navigate('#/compare');
    });
  }
}

// ==================== 頁面三：3D 兵器工房（全頁體驗） ====================
function renderStudioPage(root) {
  const weapon = getWeaponById(state.studioWeaponId);

  const optionsHtml = ['land', 'sea', 'air']
    .map((br) => {
      const items = WEAPONS_DATA.filter((w) => w.branch === br)
        .map(
          (w) => `<option value="${w.id}" ${w.id === weapon.id ? 'selected' : ''}>${escapeHtml(NATION_LABELS[w.nation])}｜${escapeHtml(w.name)}</option>`
        )
        .join('');
      return `<optgroup label="${escapeHtml(BRANCH_LABELS[br])}">${items}</optgroup>`;
    })
    .join('');

  root.innerHTML = `
    <div class="page-container">
      <div class="studio-selector-bar">
        <div>
          <p class="eyebrow-text">全館十九型兵器與工事即時切換</p>
          <h1 class="section-heading">3D 兵器結構檢視工房</h1>
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center;">
          <select id="studio-weapon-select" class="select-control" aria-label="選擇要檢視的 3D 兵器">
            ${optionsHtml}
          </select>
          <a href="#/weapon/${weapon.id}" class="btn-outline">查閱完整史料檔案 →</a>
        </div>
      </div>

      ${build3DViewportHtml(weapon, true)}
    </div>
  `;

  mount3DViewer(weapon);

  const select = document.getElementById('studio-weapon-select');
  if (select) {
    select.addEventListener('change', (e) => {
      state.studioWeaponId = e.target.value;
      disposeActiveViewer();
      renderStudioPage(root);
    });
  }
}

// ==================== 頁面四：戰力對比實驗室（Canvas 雷達圖 + 長條圖） ====================
const COMPARE_PRESETS = [
  { label: '虎式重戰車 vs T-34/85', left: 'tiger-i', right: 't34-85' },
  { label: '鐵拳 60 反戰車 vs M4 雪曼', left: 'panzerfaust-60', right: 'm4-sherman' },
  { label: '大西洋壁壘岸防砲 vs 厭戰號戰艦', left: 'atlantic-wall-battery', right: 'warspite' },
  { label: 'Pak 40 反戰車砲 vs T-34/85', left: 'pak-40', right: 't34-85' },
  { label: 'P-51D 野馬 vs 零式二一型', left: 'p51-mustang', right: 'a6m-zero' },
];

function renderComparePage(root) {
  disposeActiveCharts();
  const left = getWeaponById(state.compareLeftId);
  const right = getWeaponById(state.compareRightId);

  const makeOptions = (selectedId) =>
    WEAPONS_DATA.map(
      (w) => `<option value="${w.id}" ${w.id === selectedId ? 'selected' : ''}>${escapeHtml(BRANCH_LABELS[w.branch])} · ${escapeHtml(NATION_LABELS[w.nation])} — ${escapeHtml(w.name)}</option>`
    ).join('');

  const metricsRows = [
    { label: '所屬國家與軍種', a: `${NATION_LABELS[left.nation]} · ${BRANCH_LABELS[left.branch]}`, b: `${NATION_LABELS[right.nation]} · ${BRANCH_LABELS[right.branch]}` },
    { label: '兵器類別', a: left.category, b: right.category },
    { label: '服役年代', a: left.years, b: right.years },
    { label: '歷史總產量', a: left.productionCount, b: right.productionCount },
    ...left.keyMetrics.map((m, idx) => ({
      label: `核心參數 ${idx + 1}`,
      a: `${m.label}：${m.value}`,
      b: right.keyMetrics[idx] ? `${right.keyMetrics[idx].label}：${right.keyMetrics[idx].value}` : '—',
    })),
    { label: '簡要歷史定位', a: left.summary, b: right.summary },
  ];

  const presetsHtml = COMPARE_PRESETS.map(
    (p) => `
      <button type="button" class="btn-ghost-sm compare-preset-btn" data-left="${p.left}" data-right="${p.right}">
        ${escapeHtml(p.label)}
      </button>`
  ).join('');

  root.innerHTML = `
    <div class="page-container">
      <p class="eyebrow-text">HTML5 Canvas 互動數據圖表 · 多維度技術諸元比較</p>
      <h1 class="section-heading">海陸空兵器戰力對比實驗室</h1>
      <p class="section-lead">挑選任意兩款兵器或點選經典反制對決組合，透過動態 Canvas 五維戰力雷達圖與分組數值長條圖，直覺對比火力、裝甲防護、機動性與戰略影響。</p>

      <div class="compare-presets-row">
        <span class="compare-preset-label">經典反制組合：</span>
        ${presetsHtml}
      </div>

      <div class="compare-controls">
        <div class="compare-selector-card">
          <label class="eyebrow-text" for="compare-left-select">對比兵器甲（戰術黃銅線 #E09F3E）</label>
          <select id="compare-left-select" class="select-control">${makeOptions(left.id)}</select>
          <a href="#/weapon/${left.id}" style="font-size: 0.85rem; color: var(--accent-bronze);">閱讀 ${escapeHtml(left.name)} 完整檔案 →</a>
        </div>

        <div class="compare-selector-card">
          <label class="eyebrow-text" for="compare-right-select">對比兵器乙（海軍鋼藍線 #4D88B5）</label>
          <select id="compare-right-select" class="select-control">${makeOptions(right.id)}</select>
          <a href="#/weapon/${right.id}" style="font-size: 0.85rem; color: var(--accent-navy);">閱讀 ${escapeHtml(right.name)} 完整檔案 →</a>
        </div>
      </div>

      <div class="compare-charts-grid">
        <div class="chart-card">
          <div class="chart-card-head">
            <h2>五維戰力 Canvas 雷達圖</h2>
            <span class="chart-card-sub">游標移至軸線可檢視各項數值差距</span>
          </div>
          <div class="compare-canvas-box">
            <canvas id="compare-radar-canvas" aria-label="五維戰力 Canvas 雷達圖"></canvas>
          </div>
          <div class="radar-legend" style="margin-top: 0;">
            <span><i class="legend-swatch" style="background: #e09f3e;"></i>${escapeHtml(left.name)}</span>
            <span><i class="legend-swatch" style="background: #4d88b5;"></i>${escapeHtml(right.name)}</span>
          </div>
        </div>

        <div class="chart-card">
          <div class="chart-card-head">
            <h2>五項戰力指標 Canvas 長條圖</h2>
            <span class="chart-card-sub">並列比較各項滿分 100 分評級</span>
          </div>
          <div class="compare-canvas-box">
            <canvas id="compare-bar-canvas" aria-label="戰力指標分組長條圖"></canvas>
          </div>
          <div class="radar-legend" style="margin-top: 0;">
            <span><i class="legend-swatch" style="background: #e09f3e;"></i>甲：${escapeHtml(left.name)}</span>
            <span><i class="legend-swatch" style="background: #4d88b5;"></i>乙：${escapeHtml(right.name)}</span>
          </div>
        </div>
      </div>

      <div class="compare-hover-banner" id="compare-hover-banner">
        <span>提示：將滑鼠移動至雷達圖軸線或長條圖列，可即時高亮檢視兩款兵器的精確分數差。</span>
        <span class="tabular-nums" style="color: var(--accent-bronze);">綜合總分：${left.name} ${Object.values(left.ratings).reduce((a, b) => a + b, 0)} vs ${right.name} ${Object.values(right.ratings).reduce((a, b) => a + b, 0)}</span>
      </div>

      <div class="compare-table-wrap" style="margin-top: 1.5rem;">
        <table class="compare-table">
          <thead>
            <tr>
              <th style="width: 160px;">比較項目</th>
              <th>${escapeHtml(left.name)}</th>
              <th>${escapeHtml(right.name)}</th>
            </tr>
          </thead>
          <tbody>
            ${metricsRows
              .map(
                (r) => `
                <tr>
                  <td><strong>${escapeHtml(r.label)}</strong></td>
                  <td class="tabular-nums">${escapeHtml(r.a)}</td>
                  <td class="tabular-nums">${escapeHtml(r.b)}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const radarCanvas = document.getElementById('compare-radar-canvas');
  const barCanvas = document.getElementById('compare-bar-canvas');
  const banner = document.getElementById('compare-hover-banner');

  activeCharts = new ComparisonChartsController(radarCanvas, barCanvas, left, right, (info) => {
    if (!banner) return;
    if (!info) {
      const lSum = Object.values(left.ratings).reduce((a, b) => a + b, 0);
      const rSum = Object.values(right.ratings).reduce((a, b) => a + b, 0);
      banner.innerHTML = `
        <span>提示：將滑鼠移動至雷達圖軸線或長條圖列，可即時高亮檢視兩款兵器的精確分數差。</span>
        <span class="tabular-nums" style="color: var(--accent-bronze);">綜合總分：${escapeHtml(left.name)} ${lSum} vs ${escapeHtml(right.name)} ${rSum}</span>
      `;
    } else {
      const delta = info.leftVal - info.rightVal;
      const winnerText =
        delta === 0
          ? '雙方同分'
          : delta > 0
            ? `${left.name} 領先 +${delta} 分`
            : `${right.name} 領先 +${Math.abs(delta)} 分`;
      banner.innerHTML = `
        <strong>指標焦點：${escapeHtml(info.axis.label)}</strong>
        <span class="tabular-nums">
          <span style="color: #e09f3e;">${escapeHtml(left.name)}：${info.leftVal}</span>
          &nbsp;｜&nbsp;
          <span style="color: #4d88b5;">${escapeHtml(right.name)}：${info.rightVal}</span>
          &nbsp;｜&nbsp;
          <strong>${escapeHtml(winnerText)}</strong>
        </span>
      `;
    }
  });

  document.getElementById('compare-left-select')?.addEventListener('change', (e) => {
    state.compareLeftId = e.target.value;
    renderComparePage(root);
  });
  document.getElementById('compare-right-select')?.addEventListener('change', (e) => {
    state.compareRightId = e.target.value;
    renderComparePage(root);
  });
  document.querySelectorAll('.compare-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.compareLeftId = btn.getAttribute('data-left');
      state.compareRightId = btn.getAttribute('data-right');
      renderComparePage(root);
    });
  });
}

// ==================== 頁面五：戰術工事、著名戰役 3D 模擬與戰史編年 ====================
function renderTimelinePage(root) {
  disposeActiveBattleSim();
  disposeActiveTacticsCanvas();

  root.innerHTML = `
    <div class="page-container">
      <p class="eyebrow-text">立體戰役沙盤推演 · 碉堡戰壕工事 · 1938–1945 歷史演進</p>
      <h1 class="section-heading">戰術工事・著名戰役 3D 模擬與戰史編年</h1>
      <p class="section-lead">透過即時 3D 立體戰役動態模擬、戰術工事 Canvas 剖析圖與大事記年表，全面理解二戰期間坦克與反戰車、岸防要塞反制戰艦、戰壕與海空協同的實戰博弈。</p>

      <div class="tactics-subnav">
        <div class="segmented-group" role="group" aria-label="切換戰術與戰役分頁">
          ${renderFilterButtons(
            [
              { id: 'battlesim', label: '著名戰役 3D 動態模擬' },
              { id: 'tactics', label: '戰術・碉堡・戰壕圖鑑' },
              { id: 'timeline', label: '1938–1945 戰史編年' },
            ],
            state.tacticsTab,
            'tactics-tab'
          )}
        </div>
      </div>

      <div id="tactics-stage-mount"></div>
    </div>
  `;

  document.querySelectorAll('[data-filter-kind="tactics-tab"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tacticsTab = btn.getAttribute('data-filter-val');
      renderTimelinePage(root);
    });
  });

  const stage = document.getElementById('tactics-stage-mount');
  if (!stage) return;

  if (state.tacticsTab === 'battlesim') {
    renderBattleSimulationTab(stage);
  } else if (state.tacticsTab === 'tactics') {
    renderTacticsDiagramsTab(stage);
  } else {
    renderChronologyTab(stage);
  }
}

function renderBattleSimulationTab(stage) {
  const battle = BATTLE_SIMULATIONS.find((b) => b.id === state.battleSimId) || BATTLE_SIMULATIONS[0];

  const selectorsHtml = BATTLE_SIMULATIONS.map(
    (b) => `
      <button type="button" class="battle-pick-btn ${b.id === battle.id ? 'is-active' : ''}" data-battle-id="${b.id}">
        <span class="battle-pick-meta">${escapeHtml(b.dateTheater.split('·')[0].trim())}</span>
        <span class="battle-pick-title">${escapeHtml(b.title)}</span>
      </button>`
  ).join('');

  const phasesHtml = battle.phases
    .map(
      (ph, idx) => `
      <button type="button" class="sim-phase-card ${idx === 0 ? 'is-active' : ''}" data-phase-idx="${idx}">
        <strong>${escapeHtml(ph.label)}</strong>
        <span>${escapeHtml(ph.desc)}</span>
      </button>`
    )
    .join('');

  const weaponLinksHtml = battle.weaponIds
    .map((wid) => {
      const w = getWeaponById(wid);
      return `<a href="#/weapon/${w.id}" class="btn-outline" style="min-height: 36px; padding: 0.3rem 0.85rem; font-size: 0.82rem;">${escapeHtml(w.name)} →</a>`;
    })
    .join('');

  stage.innerHTML = `
    <div class="battle-sim-shell">
      <div class="battle-selector-strip">${selectorsHtml}</div>

      <div class="sim-viewport-shell">
        <div class="viewport-canvas-mount" id="battle-sim-mount"></div>
        <div class="hud-top-badge">
          <h3>${escapeHtml(battle.title)}</h3>
          <p>${escapeHtml(battle.dateTheater)} · 拖曳旋轉 / 滾輪縮放</p>
        </div>
      </div>

      <div class="sim-controls-bar">
        <div class="sim-btn-group">
          <button type="button" class="btn-solid" id="btn-sim-play" style="min-height: 38px; padding: 0.35rem 1rem;">暫停模擬</button>
          <button type="button" class="btn-outline" id="btn-sim-reset" style="min-height: 38px; padding: 0.35rem 0.9rem;">重頭推演</button>
          <button type="button" class="seg-btn sim-speed-btn" data-speed="0.5">0.5x 慢速</button>
          <button type="button" class="seg-btn sim-speed-btn is-active" data-speed="1">1x 標準</button>
          <button type="button" class="seg-btn sim-speed-btn" data-speed="2">2x 快速</button>
        </div>

        <div class="sim-btn-group">
          <button type="button" class="seg-btn sim-cam-btn is-active" data-simcam="overview">戰場全覽</button>
          <button type="button" class="seg-btn sim-cam-btn" data-simcam="low">低空平視</button>
          <button type="button" class="seg-btn sim-cam-btn" data-simcam="top">俯視戰術圖</button>
        </div>
      </div>

      <div class="sim-phase-grid" id="sim-phase-grid">${phasesHtml}</div>

      <div class="naval-log-box">
        <p><strong>戰役背景與對抗重點：</strong>${escapeHtml(battle.summary)}</p>
        <div class="timeline-links" style="margin-top: 0.5rem;">${weaponLinksHtml}</div>
      </div>
    </div>
  `;

  const mount = document.getElementById('battle-sim-mount');
  if (mount) {
    const syncPhaseCards = (activeIdx) => {
      document.querySelectorAll('#sim-phase-grid .sim-phase-card').forEach((card) => {
        card.classList.toggle('is-active', Number(card.getAttribute('data-phase-idx')) === activeIdx);
      });
    };

    activeBattleSim = new BattleSim3DViewer(mount, syncPhaseCards);
    activeBattleSim.loadBattle(battle.id);

    const playBtn = document.getElementById('btn-sim-play');
    playBtn?.addEventListener('click', () => {
      const next = !activeBattleSim.playing;
      activeBattleSim.setPlaying(next);
      playBtn.textContent = next ? '暫停模擬' : '繼續模擬';
    });

    document.getElementById('btn-sim-reset')?.addEventListener('click', () => {
      activeBattleSim.resetSimulation();
      if (playBtn) playBtn.textContent = '暫停模擬';
    });

    document.querySelectorAll('.sim-speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.sim-speed-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        activeBattleSim.setSpeed(Number(btn.getAttribute('data-speed')));
      });
    });

    document.querySelectorAll('.sim-cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.sim-cam-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        activeBattleSim.setCameraView(btn.getAttribute('data-simcam'));
      });
    });

    document.querySelectorAll('.sim-phase-card').forEach((card) => {
      card.addEventListener('click', () => {
        const idx = Number(card.getAttribute('data-phase-idx'));
        activeBattleSim.jumpToPhase(idx);
        syncPhaseCards(idx);
      });
    });
  }

  document.querySelectorAll('[data-battle-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.battleSimId = btn.getAttribute('data-battle-id');
      disposeActiveBattleSim();
      renderBattleSimulationTab(stage);
    });
  });
}

function renderTacticsDiagramsTab(stage) {
  activeTacticsCanvas = new TacticsCanvasManager();

  const cardsHtml = TACTICS_DATA.map((t) => {
    const links = t.weaponIds
      .map((wid) => {
        const w = getWeaponById(wid);
        return `<a href="#/weapon/${w.id}" class="btn-outline" style="min-height: 34px; padding: 0.25rem 0.75rem; font-size: 0.8rem;">${escapeHtml(w.name)} →</a>`;
      })
      .join('');

    return `
      <article class="tactic-card">
        <div class="tactic-canvas-wrap">
          <canvas data-tactic-canvas="${escapeHtml(t.diagramType)}" aria-label="${escapeHtml(t.title)} 動態示意圖"></canvas>
        </div>
        <div class="tactic-card-body">
          <div>
            <p class="eyebrow-text">${escapeHtml(t.category)} · ${escapeHtml(t.subtitle)}</p>
            <h2 class="tactic-card-title">${escapeHtml(t.title)}</h2>
          </div>
          <p style="margin: 0; font-size: 0.92rem; color: var(--text-secondary); line-height: 1.68;">${escapeHtml(t.summary)}</p>
          <div class="tactic-counter-box">
            <strong style="color: var(--accent-bronze);">反制博弈：</strong>${escapeHtml(t.counterMeasure)}
          </div>
          <ul class="tactic-facts-list">
            ${t.keyFacts.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
          </ul>
          <div class="timeline-links" style="margin-top: auto; padding-top: 0.4rem;">${links}</div>
        </div>
      </article>
    `;
  }).join('');

  stage.innerHTML = `<div class="tactics-cards-grid">${cardsHtml}</div>`;

  stage.querySelectorAll('[data-tactic-canvas]').forEach((canvas) => {
    activeTacticsCanvas.register(canvas, canvas.getAttribute('data-tactic-canvas'));
  });
}

function renderChronologyTab(stage) {
  const list =
    state.timelineBranch === 'all'
      ? TIMELINE_EVENTS
      : TIMELINE_EVENTS.filter((e) => e.branch === state.timelineBranch);

  stage.innerHTML = `
    <div class="timeline-filter-bar" style="margin-top: 0;">
      <div class="segmented-group">
        ${renderFilterButtons(
          [
            { id: 'all', label: '全戰場軸線' },
            { id: 'land', label: '陸戰演進' },
            { id: 'sea', label: '海戰演進' },
            { id: 'air', label: '空戰演進' },
          ],
          state.timelineBranch,
          'timeline'
        )}
      </div>
    </div>

    <div class="timeline-stream">
      ${list
        .map((ev) => {
          const links = ev.weaponIds
            .map((wid) => {
              const w = getWeaponById(wid);
              return `<a href="#/weapon/${w.id}" class="btn-outline" style="min-height: 36px; padding: 0.3rem 0.85rem; font-size: 0.82rem;">${escapeHtml(w.name)} →</a>`;
            })
            .join('');
          return `
            <article class="timeline-entry">
              <span class="timeline-marker" aria-hidden="true"></span>
              <span class="timeline-date">${escapeHtml(ev.year)} · ${escapeHtml(ev.theater)}</span>
              <h3>${escapeHtml(ev.title)}</h3>
              <p>${escapeHtml(ev.summary)}</p>
              <div class="timeline-links">${links}</div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  stage.querySelectorAll('[data-filter-kind="timeline"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.timelineBranch = btn.getAttribute('data-filter-val');
      renderChronologyTab(stage);
    });
  });
}

// ==================== 頁面六：軍武遊戲與實戰演訓大廳 ====================
function renderArenaPage(root) {
  disposeActiveGame();

  root.innerHTML = `
    <div class="page-container">
      <p class="eyebrow-text">互動實戰演訓 · 二戰軍武迷你遊戲中心</p>
      <h1 class="section-heading">裝甲對決・雷達海戰・兵器鑑定</h1>

      <div class="arena-mode-bar">
        <div class="segmented-group" role="group" aria-label="選擇遊戲模式">
          ${renderFilterButtons(
            [
              { id: 'tank', label: '裝甲突擊：坦克對戰' },
              { id: 'naval', label: '海軍雷達海戰棋' },
              { id: 'quiz', label: '二戰軍武鑑定測驗' },
            ],
            state.arenaMode,
            'arena'
          )}
        </div>
      </div>

      <div id="arena-stage-mount"></div>
    </div>
  `;

  document.querySelectorAll('[data-filter-kind="arena"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.arenaMode = btn.getAttribute('data-filter-val');
      renderArenaPage(root);
    });
  });

  const stage = document.getElementById('arena-stage-mount');
  if (!stage) return;

  if (state.arenaMode === 'tank') {
    activeGame = new TankBattleGame(stage);
  } else if (state.arenaMode === 'naval') {
    activeGame = new NavalDuelGame(stage);
  } else {
    renderQuizSection(stage);
  }
}

function renderQuizSection(container) {
  if (state.quizFinished) {
    const pct = Math.round((state.quizScore / QUIZ_QUESTIONS.length) * 100);
    const rank =
      pct >= 88
        ? '盟軍總司令部首席兵器顧問'
        : pct >= 62
          ? '資深戰史參謀軍官'
          : '見習軍武檔案研究員';

    container.innerHTML = `
      <div class="quiz-shell" style="text-align: center; margin-top: 0;">
        <p class="eyebrow-text">鑑定評估完成</p>
        <h2 class="section-heading">${rank}</h2>
        <p style="font-size: 2.25rem; font-family: var(--font-serif); font-weight: 900; margin: 1rem 0; color: var(--accent-bronze);" class="tabular-nums">
          ${state.quizScore} / ${QUIZ_QUESTIONS.length} 題（${pct}%）
        </p>
        <p class="section-lead" style="margin: 0 auto 1.75rem;">
          您已完成二戰海陸空軍武戰史知識鑑定。可重新挑戰測驗，或回到典藏館進一步檢視各項兵器的 3D 結構與戰役史料。
        </p>
        <div style="display: flex; justify-content: center; gap: 0.85rem; flex-wrap: wrap;">
          <button type="button" class="btn-solid" id="btn-quiz-restart">重新測驗</button>
          <a href="#/catalog" class="btn-outline">返回兵器總覽</a>
        </div>
      </div>
    `;

    container.querySelector('#btn-quiz-restart')?.addEventListener('click', () => {
      state.quizIndex = 0;
      state.quizScore = 0;
      state.quizAnswered = false;
      state.quizSelectedOption = -1;
      state.quizFinished = false;
      renderQuizSection(container);
    });
    return;
  }

  const q = QUIZ_QUESTIONS[state.quizIndex];
  const related = getWeaponById(q.relatedId);

  const optionsHtml = q.options
    .map((opt, idx) => {
      let cls = 'quiz-option-btn';
      if (state.quizAnswered) {
        if (idx === q.answerIndex) cls += ' is-correct';
        else if (idx === state.quizSelectedOption) cls += ' is-wrong';
      }
      return `
        <button type="button" class="${cls}" data-quiz-opt="${idx}" ${state.quizAnswered ? 'disabled' : ''}>
          ${escapeHtml(opt)}
        </button>`;
    })
    .join('');

  container.innerHTML = `
    <div class="quiz-shell" style="margin-top: 0;">
      <div class="quiz-progress">
        <span class="tabular-nums">第 ${state.quizIndex + 1} / ${QUIZ_QUESTIONS.length} 題</span>
        <span class="tabular-nums">目前得分：${state.quizScore}</span>
      </div>

      <h2 class="quiz-question">${escapeHtml(q.question)}</h2>

      <div class="quiz-options">${optionsHtml}</div>

      ${
        state.quizAnswered
          ? `
          <div class="quiz-explanation">
            <strong>史料解析：</strong>${escapeHtml(q.explanation)}
            <div style="margin-top: 0.85rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
              <a href="#/weapon/${related.id}" style="color: var(--accent-bronze); font-weight: 600;">查看關聯兵器：${escapeHtml(related.name)} →</a>
              <button type="button" class="btn-solid" id="btn-quiz-next">
                ${state.quizIndex + 1 < QUIZ_QUESTIONS.length ? '下一題 →' : '查看鑑定結果'}
              </button>
            </div>
          </div>`
          : ''
      }
    </div>
  `;

  container.querySelectorAll('[data-quiz-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.quizAnswered) return;
      const chosen = Number(btn.getAttribute('data-quiz-opt'));
      state.quizSelectedOption = chosen;
      state.quizAnswered = true;
      if (chosen === q.answerIndex) state.quizScore += 1;
      renderQuizSection(container);
    });
  });

  container.querySelector('#btn-quiz-next')?.addEventListener('click', () => {
    if (state.quizIndex + 1 < QUIZ_QUESTIONS.length) {
      state.quizIndex += 1;
      state.quizAnswered = false;
      state.quizSelectedOption = -1;
    } else {
      state.quizFinished = true;
    }
    renderQuizSection(container);
  });
}

// ==================== 個人筆記抽屜、影像燈箱 ====================
function openNotebookDrawer() {
  const drawer = document.getElementById('notebook-drawer');
  const body = document.getElementById('notebook-body');
  if (!drawer || !body) return;

  const savedWeapons = state.savedIds.map((id) => getWeaponById(id));
  const itemsHtml =
    savedWeapons.length === 0
      ? '<p style="color: var(--text-muted);">目前尚未收藏任何兵器，點擊兵器卡片上的「收藏」即可加入此研究清單。</p>'
      : savedWeapons
          .map(
            (w) => `
            <div class="saved-item-card">
              <div>
                <a href="#/weapon/${w.id}" class="notebook-jump" style="font-weight: 700; font-family: var(--font-serif);">${escapeHtml(w.name)}</a>
                <div style="font-size: 0.78rem; color: var(--text-muted);">${escapeHtml(NATION_LABELS[w.nation])} · ${escapeHtml(BRANCH_LABELS[w.branch])}</div>
              </div>
              <button type="button" class="btn-ghost-sm" data-remove-saved="${w.id}">移除</button>
            </div>`
          )
          .join('');

  body.innerHTML = `
    <div>
      <p class="eyebrow-text">已收藏兵器 (${savedWeapons.length})</p>
      <div style="display: grid; gap: 0.6rem;">${itemsHtml}</div>
    </div>

    <hr class="hairline-divider" style="margin: 0.75rem 0;" />

    <div>
      <label class="eyebrow-text" for="research-memo-box" style="display: block;">個人軍武研究筆記（自動儲存於瀏覽器本機）</label>
      <textarea
        id="research-memo-box"
        class="notebook-note-area"
        placeholder="記錄各國戰車裝甲傾角比較、海戰艦砲射程心得或待查閱的戰役年份..."
      >${escapeHtml(state.notesMap.general || '')}</textarea>
    </div>
  `;

  drawer.hidden = false;

  body.querySelectorAll('.notebook-jump').forEach((a) => {
    a.addEventListener('click', () => {
      drawer.hidden = true;
    });
  });

  body.querySelectorAll('[data-remove-saved]').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleSaved(btn.getAttribute('data-remove-saved'));
      openNotebookDrawer();
    });
  });

  const memoBox = document.getElementById('research-memo-box');
  if (memoBox) {
    memoBox.addEventListener('input', (e) => {
      state.notesMap.general = e.target.value;
      saveJsonStorage(STORAGE_NOTES_KEY, state.notesMap);
    });
  }
}

function openLightbox(src, title, caption) {
  const modal = document.getElementById('lightbox-modal');
  const img = document.getElementById('lightbox-img');
  const meta = document.getElementById('lightbox-meta');
  const cap = document.getElementById('lightbox-caption');
  if (!modal || !img || !meta || !cap) return;

  img.src = src;
  img.alt = title;
  meta.textContent = `${title} · 歷史檔案原片檢視`;
  cap.textContent = caption;
  modal.hidden = false;
}

function applyTheme(theme) {
  document.documentElement.classList.toggle('light', theme === 'light');
  saveJsonStorage(STORAGE_THEME_KEY, theme);
}

// ==================== 應用程式渲染迴圈與事件初始化 ====================
function renderApp() {
  const root = document.getElementById('app-root');
  if (!root) return;

  disposeActiveViewer();
  disposeActiveGame();
  disposeActiveCharts();
  disposeActiveBattleSim();
  disposeActiveTacticsCanvas();
  const route = parseRoute();
  syncActiveNav(route.page);

  const mobileDrawer = document.getElementById('mobile-nav-drawer');
  const mobileBtn = document.getElementById('btn-mobile-menu');
  if (mobileDrawer && mobileBtn) {
    mobileDrawer.hidden = true;
    mobileBtn.setAttribute('aria-expanded', 'false');
  }

  if (route.page === 'detail') {
    renderDetailPage(root, route.weaponId);
  } else if (route.page === 'studio') {
    renderStudioPage(root);
  } else if (route.page === 'compare') {
    renderComparePage(root);
  } else if (route.page === 'timeline') {
    renderTimelinePage(root);
  } else if (route.page === 'arena') {
    renderArenaPage(root);
  } else {
    renderCatalogPage(root);
  }

  window.scrollTo({ top: 0, behavior: 'auto' });
}

function initGlobalChrome() {
  const savedTheme = loadJsonStorage(STORAGE_THEME_KEY, 'dark');
  applyTheme(savedTheme);
  updateSavedCounter();

  document.getElementById('btn-toggle-theme')?.addEventListener('click', () => {
    const isLight = document.documentElement.classList.contains('light');
    applyTheme(isLight ? 'dark' : 'light');
  });

  document.getElementById('btn-open-notebook')?.addEventListener('click', openNotebookDrawer);
  document.getElementById('btn-close-notebook')?.addEventListener('click', () => {
    document.getElementById('notebook-drawer').hidden = true;
  });

  document.getElementById('btn-close-lightbox')?.addEventListener('click', () => {
    document.getElementById('lightbox-modal').hidden = true;
  });

  document.getElementById('btn-open-deploy-guide')?.addEventListener('click', () => {
    document.getElementById('deploy-modal').hidden = false;
  });
  document.getElementById('btn-close-deploy')?.addEventListener('click', () => {
    document.getElementById('deploy-modal').hidden = true;
  });

  ['notebook-drawer', 'lightbox-modal', 'deploy-modal'].forEach((id) => {
    const el = document.getElementById(id);
    el?.addEventListener('click', (e) => {
      if (e.target === el) el.hidden = true;
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.getElementById('notebook-drawer').hidden = true;
      document.getElementById('lightbox-modal').hidden = true;
      document.getElementById('deploy-modal').hidden = true;
    }
  });

  const mobileBtn = document.getElementById('btn-mobile-menu');
  const mobileDrawer = document.getElementById('mobile-nav-drawer');
  mobileBtn?.addEventListener('click', () => {
    const nextHidden = !mobileDrawer.hidden;
    mobileDrawer.hidden = nextHidden;
    mobileBtn.setAttribute('aria-expanded', String(!nextHidden));
  });

  window.addEventListener('hashchange', renderApp);
  renderApp();
}

document.addEventListener('DOMContentLoaded', initGlobalChrome);
