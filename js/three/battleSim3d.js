// 著名戰役 3D 動態模擬推演引擎 — 純 JavaScript Three.js ES Module
// 支援：諾曼第奧馬哈登陸與岸防反制、庫斯克裝甲大會戰、史達林格勒喀秋莎與巷戰、中途島海空航母決戰

import * as THREE from '../../vendor/three/three.module.js';
import { OrbitControls } from '../../vendor/three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from '../../vendor/three/addons/environments/RoomEnvironment.js';

function detectSoftwareWebGL(renderer) {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const str = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
      if (str.includes('swiftshader') || str.includes('llvmpipe') || str.includes('software')) {
        return true;
      }
    }
  } catch {
    // 忽略擴充查詢失敗
  }
  return false;
}

export class BattleSim3DViewer {
  constructor(mountEl, onPhaseAutoUpdate = null) {
    this.mountEl = mountEl;
    this.onPhaseAutoUpdate = onPhaseAutoUpdate;
    this.disposed = false;
    this.playing = true;
    this.speed = 1;
    this.simTime = 0; // 0 .. 24 秒完整四階段循環
    this.duration = 24;
    this.currentBattleId = 'normandy-1944';
    this.lastReportedPhase = -1;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1017);
    this.scene.fog = new THREE.FogExp2(0x0b1017, 0.013);

    const w = Math.max(320, mountEl.clientWidth || 880);
    const h = Math.max(300, mountEl.clientHeight || 480);

    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.2, 160);
    this.camera.position.set(16, 13, 18);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.isSoftwareGl = detectSoftwareWebGL(this.renderer);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));

    mountEl.innerHTML = '';
    mountEl.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
    pmrem.dispose();

    this.setupLights();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 42;
    this.controls.target.set(0, 0.8, 0);

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.actors = [];

    this._onResize = () => this.handleResize();
    window.addEventListener('resize', this._onResize);

    this.lastFrameTime = performance.now();
    this.rafId = null;
    this.pacingTimer = null;

    this.loadBattle('normandy-1944');
    this.startLoop();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0xd9e4f5, 0x2a241d, 0.72);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
    sun.position.set(14, 22, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 65;
    sun.shadow.camera.left = -18;
    sun.shadow.camera.right = 18;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -18;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x6da4d6, 0.65);
    rim.position.set(-14, 10, -14);
    this.scene.add(rim);
  }

  handleResize() {
    if (this.disposed || !this.mountEl) return;
    const w = Math.max(320, this.mountEl.clientWidth || 880);
    const h = Math.max(300, this.mountEl.clientHeight || 480);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  clearWorld() {
    this.actors = [];
    while (this.worldGroup.children.length > 0) {
      const child = this.worldGroup.children[0];
      this.worldGroup.remove(child);
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  setPlaying(next) {
    this.playing = Boolean(next);
  }

  setSpeed(nextSpeed) {
    this.speed = Number(nextSpeed) || 1;
  }

  jumpToPhase(phaseIdx) {
    const clamped = Math.max(0, Math.min(3, phaseIdx));
    this.simTime = clamped * 6 + 0.15;
    this.lastReportedPhase = clamped;
    this.updateActors(this.simTime);
  }

  resetSimulation() {
    this.simTime = 0;
    this.lastReportedPhase = -1;
    this.playing = true;
    this.updateActors(0);
  }

  setCameraView(preset) {
    if (preset === 'overview') {
      this.camera.position.set(16, 13, 18);
      this.controls.target.set(0, 0.8, 0);
    } else if (preset === 'low') {
      this.camera.position.set(-11, 4.2, 13);
      this.controls.target.set(1, 1.2, 0);
    } else if (preset === 'top') {
      this.camera.position.set(0.1, 25, 4);
      this.controls.target.set(0, 0, 0);
    }
    this.controls.update();
  }

  // 共用迷你 3D 軍武拼裝積木
  createMiniTank(hullColor, barrelLen = 1.45, hasSkirt = false) {
    const g = new THREE.Group();
    const matHull = new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.62, metalness: 0.35 });
    const matTrack = new THREE.MeshStandardMaterial({ color: 0x202328, roughness: 0.85, metalness: 0.25 });

    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 1.75), matHull);
    hull.position.y = 0.34;
    hull.castShadow = true;
    hull.receiveShadow = true;
    g.add(hull);

    [-0.58, 0.58].forEach((sx) => {
      const tr = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.36, 1.85), matTrack);
      tr.position.set(sx, 0.2, 0);
      tr.castShadow = true;
      g.add(tr);
    });

    if (hasSkirt) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.28, 1.78), matHull);
      skirt.position.y = 0.34;
      g.add(skirt);
    }

    const turret = new THREE.Group();
    turret.position.y = 0.65;
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.36, 8), matHull);
    head.castShadow = true;
    turret.add(head);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, barrelLen, 8), matHull);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = barrelLen * 0.5 + 0.2;
    barrel.castShadow = true;
    turret.add(barrel);

    g.add(turret);
    g.userData.turret = turret;
    return g;
  }

  createMiniWarship(scale = 1, hullColor = 0x526170, isCarrier = false) {
    const g = new THREE.Group();
    const matHull = new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.55, metalness: 0.45 });
    const matDeck = new THREE.MeshStandardMaterial({ color: isCarrier ? 0x6f614d : 0x8d795b, roughness: 0.8 });

    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.35 * scale, 0.58 * scale, 6.4 * scale), matHull);
    hull.position.y = 0.25 * scale;
    hull.castShadow = true;
    hull.receiveShadow = true;
    g.add(hull);

    if (isCarrier) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(1.7 * scale, 0.14 * scale, 6.7 * scale), matDeck);
      deck.position.y = 0.6 * scale;
      deck.castShadow = true;
      deck.receiveShadow = true;
      g.add(deck);

      const island = new THREE.Mesh(new THREE.BoxGeometry(0.38 * scale, 0.62 * scale, 1.15 * scale), matHull);
      island.position.set(0.62 * scale, 0.96 * scale, 0.4 * scale);
      island.castShadow = true;
      g.add(island);
    } else {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.75 * scale, 0.85 * scale, 1.45 * scale), matHull);
      tower.position.set(0, 0.85 * scale, 0);
      tower.castShadow = true;
      g.add(tower);

      [-1.7 * scale, 1.7 * scale].forEach((tz) => {
        const tMesh = new THREE.Mesh(new THREE.BoxGeometry(0.6 * scale, 0.3 * scale, 0.72 * scale), matHull);
        tMesh.position.set(0, 0.65 * scale, tz);
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * scale, 0.06 * scale, 1.2 * scale, 6), matHull);
        bar.rotation.x = Math.PI / 2;
        bar.position.z = tz > 0 ? 0.65 * scale : -0.65 * scale;
        tMesh.add(bar);
        g.add(tMesh);
      });
    }
    return g;
  }

  createMiniPlane(bodyColor, wingSpan = 1.45) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.45, metalness: 0.5 });
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 1.25, 8), mat);
    fuse.rotation.x = Math.PI / 2;
    fuse.castShadow = true;
    g.add(fuse);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(wingSpan, 0.04, 0.34), mat);
    wing.position.set(0, -0.02, 0.08);
    wing.castShadow = true;
    g.add(wing);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.2), mat);
    tail.position.set(0, 0.06, -0.52);
    g.add(tail);
    return g;
  }

  createTracerProjectile(color = 0xffa63d, radius = 0.12) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 8, 8),
      new THREE.MeshBasicMaterial({ color })
    );
    this.worldGroup.add(mesh);
    return mesh;
  }

  createExplosionBlob(color = 0xff6a24) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 10, 10),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 })
    );
    mesh.visible = false;
    this.worldGroup.add(mesh);
    return mesh;
  }

  loadBattle(battleId) {
    this.currentBattleId = battleId;
    this.clearWorld();
    this.simTime = 0;
    this.lastReportedPhase = -1;

    if (battleId === 'normandy-1944') this.buildNormandyScene();
    else if (battleId === 'kursk-1943') this.buildKurskScene();
    else if (battleId === 'stalingrad-1942') this.buildStalingradScene();
    else if (battleId === 'midway-1942') this.buildMidwayScene();

    this.setCameraView('overview');
    this.updateActors(0);
  }

  // -------------------- 1. 諾曼第奧馬哈登陸與岸防反制 --------------------
  buildNormandyScene() {
    this.scene.background.set(0x101824);
    this.scene.fog.color.set(0x101824);

    // 海洋與濕沙灘與高崖地形
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 18),
      new THREE.MeshStandardMaterial({ color: 0x163854, roughness: 0.28, metalness: 0.4 })
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, 0, 7.5);
    sea.receiveShadow = true;
    this.worldGroup.add(sea);

    const beach = new THREE.Mesh(
      new THREE.BoxGeometry(34, 0.5, 10),
      new THREE.MeshStandardMaterial({ color: 0x8b7c63, roughness: 0.92 })
    );
    beach.position.set(0, -0.1, -1.5);
    beach.receiveShadow = true;
    this.worldGroup.add(beach);

    const cliff = new THREE.Mesh(
      new THREE.BoxGeometry(34, 3.6, 8.5),
      new THREE.MeshStandardMaterial({ color: 0x454a3a, roughness: 0.9 })
    );
    cliff.position.set(0, 1.5, -8.5);
    cliff.castShadow = true;
    cliff.receiveShadow = true;
    this.worldGroup.add(cliff);

    // 大西洋壁壘 2 座混凝土碉堡 + 岸防戰壕
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x676d74, roughness: 0.85 });
    const bunkerPositions = [-5.5, 5.2];
    const bunkers = [];
    bunkerPositions.forEach((bx) => {
      const bGroup = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.55, 2.5), concreteMat);
      base.position.y = 0.78;
      base.castShadow = true;
      base.receiveShadow = true;
      bGroup.add(base);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.42, 3.0), concreteMat);
      roof.position.y = 1.65;
      roof.castShadow = true;
      bGroup.add(roof);

      const gun = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.14, 2.0, 8),
        new THREE.MeshStandardMaterial({ color: 0x2b3036, metalness: 0.6, roughness: 0.4 })
      );
      gun.rotation.x = Math.PI / 2;
      gun.position.set(0, 0.95, 1.4);
      bGroup.add(gun);

      bGroup.position.set(bx, 3.25, -5.8);
      this.worldGroup.add(bGroup);
      bunkers.push(bGroup);
    });

    // 灘頭捷克刺蝟障礙
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, metalness: 0.65, roughness: 0.5 });
    [-8, -5, -2, 1.5, 4.5, 7.8].forEach((hx, i) => {
      const hog = new THREE.Group();
      for (let k = 0; k < 3; k += 1) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.15, 0.12), steelMat);
        bar.rotation.set(k === 0 ? 0.6 : -0.5, k * 1.0, k === 1 ? 0.65 : -0.45);
        hog.add(bar);
      }
      hog.position.set(hx, 0.45, i % 2 === 0 ? 1.6 : 0.3);
      this.worldGroup.add(hog);
    });

    // 盟軍近海砲擊驅逐艦與搶灘雪曼
    const ship = this.createMiniWarship(1.15, 0x526478, false);
    ship.rotation.y = Math.PI * 0.42;
    ship.position.set(-7.5, 0.05, 9.2);
    this.worldGroup.add(ship);

    const sherman1 = this.createMiniTank(0x556b49, 1.25);
    const sherman2 = this.createMiniTank(0x556b49, 1.25);
    sherman1.rotation.y = Math.PI;
    sherman2.rotation.y = Math.PI;
    this.worldGroup.add(sherman1, sherman2);

    const bunkerShell1 = this.createTracerProjectile(0xffa938, 0.14);
    const bunkerShell2 = this.createTracerProjectile(0xffa938, 0.14);
    const shipShell = this.createTracerProjectile(0x73c2ff, 0.18);
    const blastCliff = this.createExplosionBlob(0xff6b2b);
    const blastBeach = this.createExplosionBlob(0xff8c38);

    this.actors.push((t) => {
      const p = t / this.duration;
      // 船艦往近岸逼近
      const shipApproach = Math.min(1, p * 1.45);
      ship.position.set(-8.5 + shipApproach * 5.2, 0.04 + Math.sin(t * 2) * 0.05, 10.4 - shipApproach * 3.2);

      // 雪曼從海邊衝越障礙到崖下
      const tankAdv = Math.max(0, (p - 0.1) / 0.85);
      sherman1.position.set(-3.4, 0.15, 4.4 - tankAdv * 7.6);
      sherman2.position.set(3.1, 0.15, 4.9 - tankAdv * 7.4);

      // 岸防碉堡側射海面
      const bArc1 = (t * 0.65) % 1;
      bunkerShell1.position.set(
        -5.5 + bArc1 * 2.5,
        4.15 - bArc1 * 3.8 + Math.sin(bArc1 * Math.PI) * 0.6,
        -4.4 + bArc1 * 9.5
      );
      bunkerShell2.position.set(
        5.2 - bArc1 * 2.0,
        4.15 - bArc1 * 3.8 + Math.sin(bArc1 * Math.PI) * 0.5,
        -4.4 + bArc1 * 9.2
      );

      // 艦砲抵近反制高拋彈道（第 2–4 階段活躍）
      if (p > 0.35) {
        const sArc = ((t * 0.52) % 1);
        const startPos = ship.position;
        shipShell.visible = true;
        shipShell.position.set(
          startPos.x + (-5.5 - startPos.x) * sArc,
          0.9 + (4.2 - 0.9) * sArc + Math.sin(sArc * Math.PI) * 3.6,
          startPos.z + (-5.6 - startPos.z) * sArc
        );
        if (sArc > 0.86) {
          blastCliff.visible = true;
          blastCliff.position.set(-5.5, 4.1, -5.0);
          blastCliff.scale.setScalar(0.6 + (sArc - 0.86) * 10);
          blastCliff.material.opacity = 1 - (sArc - 0.86) * 6;
        } else {
          blastCliff.visible = false;
        }
      } else {
        shipShell.visible = false;
        blastCliff.visible = false;
      }

      // 海灘迫擊砲爆炸波
      const beachHit = (t * 0.7) % 1;
      if (beachHit > 0.78) {
        blastBeach.visible = true;
        blastBeach.position.set(1.5, 0.4, 1.2);
        blastBeach.scale.setScalar(0.5 + (beachHit - 0.78) * 6);
        blastBeach.material.opacity = 0.85 - (beachHit - 0.78) * 3.2;
      } else {
        blastBeach.visible = false;
      }
    });
  }

  // -------------------- 2. 庫斯克南北裝甲會戰 --------------------
  buildKurskScene() {
    this.scene.background.set(0x131618);
    this.scene.fog.color.set(0x131618);

    const steppe = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 28),
      new THREE.MeshStandardMaterial({ color: 0x3b422d, roughness: 0.95 })
    );
    steppe.rotation.x = -Math.PI / 2;
    steppe.receiveShadow = true;
    this.worldGroup.add(steppe);

    // 蘇軍鋸齒戰壕橫跨戰場中央
    const trenchMat = new THREE.MeshStandardMaterial({ color: 0x201c17, roughness: 0.95 });
    const parapetMat = new THREE.MeshStandardMaterial({ color: 0x564835, roughness: 0.9 });
    const zigPts = [
      [-11, 0.5],
      [-5.5, 0.5],
      [-5.5, -1.6],
      [0, -1.6],
      [0, 0.6],
      [5.5, 0.6],
      [5.5, -1.5],
      [11, -1.5],
    ];
    for (let i = 0; i < zigPts.length - 1; i += 1) {
      const [x1, z1] = zigPts[i];
      const [x2, z2] = zigPts[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      const seg = new THREE.Mesh(new THREE.BoxGeometry(len + 0.5, 0.14, 0.75), trenchMat);
      seg.position.set((x1 + x2) / 2, 0.07, (z1 + z2) / 2);
      seg.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
      this.worldGroup.add(seg);

      const bank = new THREE.Mesh(new THREE.BoxGeometry(len + 0.6, 0.24, 0.35), parapetMat);
      bank.position.set((x1 + x2) / 2, 0.12, (z1 + z2) / 2 - 0.52);
      bank.rotation.y = seg.rotation.y;
      this.worldGroup.add(bank);
    }

    // 隱藏在兩側反斜面後的 Pakfront 反戰車砲
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x4b5d3f, roughness: 0.7 });
    [
      [-7.5, 1.4, -0.45],
      [7.5, 1.4, 0.45],
    ].forEach(([gx, gz, rot]) => {
      const gunG = new THREE.Group();
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.65, 0.12), gunMat);
      shield.position.y = 0.45;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.5, 8), gunMat);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(0, 0.45, -0.65);
      gunG.add(shield, bar);
      gunG.position.set(gx, 0, gz);
      gunG.rotation.y = rot;
      this.worldGroup.add(gunG);
    });

    // 德軍虎式楔陣 (北方壓進) vs 蘇聯 T-34/85 反擊 (南方迎擊)
    const tigers = [
      this.createMiniTank(0xa38e5f, 1.65),
      this.createMiniTank(0xa38e5f, 1.65),
      this.createMiniTank(0xa38e5f, 1.65),
    ];
    const t34s = [
      this.createMiniTank(0x4c6844, 1.4),
      this.createMiniTank(0x4c6844, 1.4),
      this.createMiniTank(0x4c6844, 1.4),
    ];
    tigers.forEach((tk) => this.worldGroup.add(tk));
    t34s.forEach((tk) => {
      tk.rotation.y = Math.PI;
      this.worldGroup.add(tk);
    });

    const il2 = this.createMiniPlane(0x4f6847, 1.75);
    this.worldGroup.add(il2);

    const pakShot1 = this.createTracerProjectile(0x88ff70, 0.12);
    const tigerShot = this.createTracerProjectile(0xffae42, 0.13);
    const blast = this.createExplosionBlob(0xff5e28);

    this.actors.push((t) => {
      const p = t / this.duration;
      // 虎式楔形推進
      const advance = Math.min(1, p * 1.15);
      tigers[0].position.set(0, 0, -9.2 + advance * 7.6);
      tigers[1].position.set(-3.2, 0, -11.0 + advance * 7.2);
      tigers[2].position.set(3.2, 0, -11.0 + advance * 7.2);

      // T-34/85 從第 2 階段起高速切入側翼包抄
      const rush = Math.max(0, (p - 0.2) / 0.8);
      t34s[0].position.set(-1.8 + rush * 0.6, 0, 9.8 - rush * 9.5);
      t34s[1].position.set(2.4 - rush * 0.5, 0, 10.4 - rush * 9.6);
      t34s[2].position.set(5.4 - rush * 2.5, 0, 9.2 - rush * 9.8);

      // Pakfront 反戰車砲射擊虎式側翼
      const k1 = (t * 0.9) % 1;
      pakShot1.position.set(
        -7.5 + (tigers[1].position.x + 7.5) * k1,
        0.55,
        1.4 + (tigers[1].position.z - 1.4) * k1
      );

      // 虎式開火回應
      const k2 = ((t + 0.35) * 0.75) % 1;
      tigerShot.position.set(
        tigers[0].position.x + (t34s[0].position.x - tigers[0].position.x) * k2,
        0.72,
        tigers[0].position.z + (t34s[0].position.z - tigers[0].position.z) * k2
      );

      // IL-2 強擊機掠地對地攻擊循環
      const airP = (t * 0.28) % 1;
      il2.position.set(-13 + airP * 26, 4.8 - Math.sin(airP * Math.PI) * 2.2, -3.5 + airP * 2);
      il2.rotation.y = Math.PI * 0.46;
      il2.rotation.x = Math.cos(airP * Math.PI) * 0.25;

      // 裝甲命中煙爆
      if (k1 > 0.86) {
        blast.visible = true;
        blast.position.copy(tigers[1].position).setY(0.8);
        blast.scale.setScalar(0.55 + (k1 - 0.86) * 8);
        blast.material.opacity = 1 - (k1 - 0.86) * 6.5;
      } else {
        blast.visible = false;
      }
    });
  }

  // -------------------- 3. 史達林格勒廢墟與喀秋莎火箭砲反擊 --------------------
  buildStalingradScene() {
    this.scene.background.set(0x161314);
    this.scene.fog.color.set(0x161314);

    // 城市廢墟地面 + 東側伏爾加河
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 28),
      new THREE.MeshStandardMaterial({ color: 0x353232, roughness: 0.95 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.worldGroup.add(ground);

    const river = new THREE.Mesh(
      new THREE.PlaneGeometry(8.5, 28),
      new THREE.MeshStandardMaterial({ color: 0x1a3548, roughness: 0.3, metalness: 0.4 })
    );
    river.rotation.x = -Math.PI / 2;
    river.position.set(10.5, 0.03, 0);
    this.worldGroup.add(river);

    // 毀損廠房與街壘掩體
    const ruinMat = new THREE.MeshStandardMaterial({ color: 0x575250, roughness: 0.9 });
    [
      [-5.5, 2.1, -5.2, 3.8, 4.2, 2.8],
      [-5.8, 1.4, 3.2, 3.4, 2.8, 3.2],
      [0.8, 1.6, -4.8, 2.8, 3.2, 2.5],
      [1.2, 1.1, 4.0, 2.6, 2.2, 2.4],
    ].forEach(([x, y, z, w, h, d]) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), ruinMat);
      b.position.set(x, y, z);
      b.castShadow = true;
      b.receiveShadow = true;
      this.worldGroup.add(b);
    });

    // 東岸兩台喀秋莎多管火箭車
    const truckMat = new THREE.MeshStandardMaterial({ color: 0x485e3e, roughness: 0.7 });
    [13.4, 13.8].forEach((tx, idx) => {
      const kGroup = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.65, 2.1), truckMat);
      body.position.y = 0.45;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 1.9), new THREE.MeshStandardMaterial({ color: 0x26292e }));
      rail.position.set(0, 1.05, 0);
      rail.rotation.x = -0.58;
      kGroup.add(body, rail);
      kGroup.position.set(tx, 0, idx === 0 ? -3.0 : 2.6);
      kGroup.rotation.y = -Math.PI / 2;
      this.worldGroup.add(kGroup);
    });

    // 廢墟街道突進戰車（加裝鐵絲網床墊對抗單兵鐵拳）
    const intruder = this.createMiniTank(0x6b675c, 1.4, true);
    intruder.rotation.y = Math.PI * 0.5;
    this.worldGroup.add(intruder);

    const panzerShot = this.createTracerProjectile(0xff4a38, 0.13);
    const rockets = [];
    for (let i = 0; i < 6; i += 1) {
      rockets.push(this.createTracerProjectile(0xffbe4a, 0.14));
    }
    const blast = this.createExplosionBlob(0xff6b24);

    this.actors.push((t) => {
      const p = t / this.duration;
      // 戰車沿街區慢速移動並遭樓上伏擊
      intruder.position.set(-8.5 + Math.min(1, p * 1.1) * 7.8, 0, -0.4);

      const ambushT = (t * 0.75) % 1;
      if (p > 0.18 && p < 0.6) {
        panzerShot.visible = true;
        panzerShot.position.set(
          -5.0 + (intruder.position.x + 5.0) * ambushT,
          2.9 + (0.65 - 2.9) * ambushT,
          -4.0 + (-0.4 + 4.0) * ambushT
        );
      } else {
        panzerShot.visible = false;
      }

      // 喀秋莎多管火箭齊射弧線跨河覆蓋西岸
      rockets.forEach((rk, i) => {
        const rp = (t * 0.55 + i * 0.12) % 1;
        const startZ = i % 2 === 0 ? -3.0 : 2.6;
        const targetX = -3.8 + (i % 3) * 1.4;
        const targetZ = -2.0 + (i - 2.5) * 1.1;
        rk.position.set(
          13.2 + (targetX - 13.2) * rp,
          1.1 + Math.sin(rp * Math.PI) * 5.8,
          startZ + (targetZ - startZ) * rp
        );
      });

      const blastPulse = (t * 1.1) % 1;
      blast.visible = p > 0.45 && blastPulse > 0.6;
      if (blast.visible) {
        blast.position.set(-3.2, 0.7, -0.6);
        blast.scale.setScalar(0.8 + (blastPulse - 0.6) * 6);
        blast.material.opacity = 1 - (blastPulse - 0.6) * 2.2;
      }
    });
  }

  // -------------------- 4. 中途島海空航母決戰 --------------------
  buildMidwayScene() {
    this.scene.background.set(0x0b1929);
    this.scene.fog.color.set(0x0b1929);

    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 42),
      new THREE.MeshStandardMaterial({ color: 0x0e314d, roughness: 0.25, metalness: 0.45 })
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.receiveShadow = true;
    this.worldGroup.add(ocean);

    // 兩艘航母與一艘護航巡洋艦
    const carrier1 = this.createMiniWarship(1.35, 0x4d5661, true);
    const carrier2 = this.createMiniWarship(1.25, 0x4d5661, true);
    const escort = this.createMiniWarship(0.85, 0x5c6670, false);
    this.worldGroup.add(carrier1, carrier2, escort);

    // 低空攔截零式 & 高空俯衝 SBD 轟炸機
    const zeros = [this.createMiniPlane(0x9ca5a0, 1.35), this.createMiniPlane(0x9ca5a0, 1.35)];
    const bombers = [this.createMiniPlane(0x4c6e91, 1.45), this.createMiniPlane(0x4c6e91, 1.45)];
    zeros.forEach((z) => this.worldGroup.add(z));
    bombers.forEach((b) => this.worldGroup.add(b));

    const deckFire1 = this.createExplosionBlob(0xff5b1f);
    const deckFire2 = this.createExplosionBlob(0xff922e);

    this.actors.push((t) => {
      const p = t / this.duration;
      // 航母編隊 S 型閃避機動
      carrier1.position.set(-2.5 + Math.sin(t * 0.35) * 1.4, 0, -4.5 + p * 8.0);
      carrier1.rotation.y = Math.cos(t * 0.35) * 0.22;

      carrier2.position.set(4.5 - Math.sin(t * 0.3) * 1.1, 0, -7.0 + p * 7.5);
      carrier2.rotation.y = -Math.cos(t * 0.3) * 0.18;

      escort.position.set(-7.5, 0, -2.0 + p * 7.0);

      // 零式低空盤旋纏鬥
      zeros.forEach((z, idx) => {
        const ang = t * 1.3 + idx * Math.PI;
        z.position.set(Math.cos(ang) * 7.5, 1.8 + Math.sin(t * 2 + idx) * 0.4, Math.sin(ang) * 6.5);
        z.rotation.y = -ang;
        z.rotation.z = 0.35;
      });

      // 俯衝轟炸機大仰角俯衝投彈再拉起
      bombers.forEach((b, idx) => {
        const target = idx === 0 ? carrier1 : carrier2;
        const diveCycle = ((t * 0.38 + idx * 0.45) % 1);
        const startY = 9.5;
        const lowY = 1.65;
        const y =
          diveCycle < 0.65
            ? startY - Math.pow(diveCycle / 0.65, 1.5) * (startY - lowY)
            : lowY + ((diveCycle - 0.65) / 0.35) * (startY - lowY);
        const zOff = (diveCycle - 0.65) * 16;
        b.position.set(target.position.x, y, target.position.z + zOff);
        b.rotation.x = diveCycle < 0.65 ? 0.95 : -0.55;
      });

      // 命中飛行甲板起火殉爆
      const hitOn = p > 0.38;
      deckFire1.visible = hitOn;
      deckFire2.visible = p > 0.55;
      if (hitOn) {
        deckFire1.position.set(carrier1.position.x, 1.25 + Math.sin(t * 7) * 0.15, carrier1.position.z);
        deckFire1.scale.setScalar(1.0 + Math.sin(t * 6) * 0.28);
      }
      if (p > 0.55) {
        deckFire2.position.set(carrier2.position.x, 1.2 + Math.cos(t * 6) * 0.15, carrier2.position.z);
        deckFire2.scale.setScalar(0.95 + Math.cos(t * 5) * 0.25);
      }
    });
  }

  updateActors(t) {
    for (const fn of this.actors) {
      fn(t);
    }
    const phaseIdx = Math.min(3, Math.floor((t / this.duration) * 4));
    if (phaseIdx !== this.lastReportedPhase) {
      this.lastReportedPhase = phaseIdx;
      if (this.onPhaseAutoUpdate) this.onPhaseAutoUpdate(phaseIdx);
    }
  }

  startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;

      if (this.playing) {
        this.simTime = (this.simTime + dt * this.speed) % this.duration;
        this.updateActors(this.simTime);
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.pacingTimer = window.setTimeout(() => {
          this.rafId = requestAnimationFrame(tick);
        }, 40);
      } else {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  dispose() {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.pacingTimer) clearTimeout(this.pacingTimer);
    window.removeEventListener('resize', this._onResize);
    this.clearWorld();
    this.controls.dispose();
    if (this.envTarget) this.envTarget.dispose();
    this.renderer.dispose();
    if (this.mountEl) this.mountEl.innerHTML = '';
  }
}
