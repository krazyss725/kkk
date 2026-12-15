// 二戰兵器 3D 博物館互動展示與結構拆解引擎（純 JavaScript + Three.js PBR）

import * as THREE from '../../vendor/three/three.module.js';
import { OrbitControls } from '../../vendor/three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from '../../vendor/three/addons/environments/RoomEnvironment.js';

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

function detectSoftwareWebGL() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

// 程序化生成轉盤刻度與徑向接觸陰影貼圖（零外部檔案依賴）
function createTurntableTextures(maxAnisotropy) {
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 512;
  shadowCanvas.height = 512;
  const sCtx = shadowCanvas.getContext('2d');
  const grad = sCtx.createRadialGradient(256, 256, 20, 256, 256, 240);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 512, 512);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);

  const dialCanvas = document.createElement('canvas');
  dialCanvas.width = 1024;
  dialCanvas.height = 1024;
  const dCtx = dialCanvas.getContext('2d');
  dCtx.fillStyle = '#181b1f';
  dCtx.fillRect(0, 0, 1024, 1024);

  const cx = 512;
  const cy = 512;
  dCtx.strokeStyle = 'rgba(212, 161, 87, 0.24)';
  dCtx.lineWidth = 2;
  for (const r of [160, 290, 420, 470]) {
    dCtx.beginPath();
    dCtx.arc(cx, cy, r, 0, Math.PI * 2);
    dCtx.stroke();
  }

  for (let i = 0; i < 72; i++) {
    const angle = (i / 72) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const r1 = isMajor ? 430 : 450;
    const r2 = 470;
    dCtx.strokeStyle = isMajor ? 'rgba(212, 161, 87, 0.55)' : 'rgba(212, 161, 87, 0.22)';
    dCtx.lineWidth = isMajor ? 2.5 : 1.2;
    dCtx.beginPath();
    dCtx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    dCtx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
    dCtx.stroke();
  }

  dCtx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  dCtx.lineWidth = 1;
  dCtx.beginPath();
  dCtx.moveTo(40, cy);
  dCtx.lineTo(984, cy);
  dCtx.moveTo(cx, 40);
  dCtx.lineTo(cx, 984);
  dCtx.stroke();

  const dialTex = new THREE.CanvasTexture(dialCanvas);
  dialTex.colorSpace = THREE.SRGBColorSpace;
  dialTex.anisotropy = maxAnisotropy;

  return { shadowTex, dialTex };
}

// 依據武器類型與塗裝建構多部件複合 3D 模型
function buildWeaponModel(weapon, finish) {
  const root = new THREE.Group();
  const type = weapon.model3d.type;

  const hullMat = new THREE.MeshStandardMaterial({
    color: finish.hullColor,
    metalness: finish.metalness,
    roughness: finish.roughness,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: finish.accentColor,
    metalness: Math.min(1, finish.metalness + 0.12),
    roughness: Math.max(0.18, finish.roughness - 0.08),
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x25282c,
    metalness: 0.82,
    roughness: 0.34,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xb9914c,
    metalness: 0.88,
    roughness: 0.24,
  });

  const woodDeckMat = new THREE.MeshStandardMaterial({
    color: finish.id === 'wood' || finish.id === 'teak' ? 0xa38054 : 0x7b6345,
    metalness: 0.06,
    roughness: 0.84,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x9ec4d8,
    metalness: 0.05,
    roughness: 0.08,
    transparent: true,
    opacity: 0.52,
    clearcoat: 1.0,
    depthWrite: false,
  });

  const trackMat = new THREE.MeshStandardMaterial({
    color: 0x222220,
    metalness: 0.55,
    roughness: 0.82,
  });

  const partsList = [];
  const propellers = [];

  function registerPart(group, partId, explodeVec) {
    group.userData.partId = partId;
    group.userData.basePos = group.position.clone();
    group.userData.explodeVec = explodeVec.clone();
    group.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.userData.partId = partId;
      }
    });
    root.add(group);
    partsList.push(group);
  }

  function addBox(parent, w, h, d, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  }

  function addCyl(parent, rt, rb, h, seg, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  }

  // ==================== 1. 戰車類模型 ====================
  if (type === 'tiger1' || type === 't34_85' || type === 'sherman') {
    const isTiger = type === 'tiger1';
    const isT34 = type === 't34_85';
    const hullLen = isTiger ? 3.5 : isT34 ? 3.3 : 3.1;
    const hullWid = isTiger ? 2.15 : isT34 ? 1.85 : 1.72;
    const hullH = isTiger ? 0.82 : isT34 ? 0.68 : 0.92;
    const wheelCount = isTiger ? 6 : 5;

    // 車體 (hull)
    const hullGroup = new THREE.Group();
    if (isT34) {
      const shape = new THREE.Shape();
      shape.moveTo(-hullLen / 2, 0.36);
      shape.lineTo(hullLen / 2 - 0.55, 0.36);
      shape.lineTo(hullLen / 2, 0.65);
      shape.lineTo(hullLen / 2 - 0.35, 1.02);
      shape.lineTo(-hullLen / 2 + 0.15, 1.02);
      shape.lineTo(-hullLen / 2, 0.72);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: hullWid, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
      geo.center();
      geo.rotateY(Math.PI / 2);
      const hullMesh = new THREE.Mesh(geo, hullMat);
      hullMesh.position.y = 0.74;
      hullGroup.add(hullMesh);
      // 車尾兩具外掛圓柱副油箱
      addCyl(hullGroup, 0.14, 0.14, 0.75, 16, accentMat, hullWid / 2 + 0.14, 0.88, -0.9, Math.PI / 2, 0, 0);
      addCyl(hullGroup, 0.14, 0.14, 0.75, 16, accentMat, -hullWid / 2 - 0.14, 0.88, -0.9, Math.PI / 2, 0, 0);
    } else {
      addBox(hullGroup, hullWid, hullH, hullLen, hullMat, 0, 0.42 + hullH / 2, 0);
      addBox(hullGroup, hullWid * 0.92, hullH * 0.52, 0.65, hullMat, 0, 0.65, hullLen / 2 + 0.18, isTiger ? -0.18 : -0.58, 0, 0);
      addBox(hullGroup, hullWid * 0.75, 0.12, 0.95, accentMat, 0, 0.45 + hullH, -hullLen * 0.28);
      if (isTiger) {
        addCyl(hullGroup, 0.11, 0.11, 0.75, 14, darkSteelMat, -0.45, 0.95, -hullLen / 2 - 0.08);
        addCyl(hullGroup, 0.11, 0.11, 0.75, 14, darkSteelMat, 0.45, 0.95, -hullLen / 2 - 0.08);
      }
    }
    addBox(hullGroup, hullWid + 0.28, 0.07, hullLen + 0.25, accentMat, 0, 0.98, 0);
    registerPart(hullGroup, 'hull', new THREE.Vector3(0, 0.18, 0));

    // 懸吊與履帶 (tracks)
    const tracksGroup = new THREE.Group();
    for (const side of [-1, 1]) {
      const tx = side * (hullWid / 2 + 0.16);
      addBox(tracksGroup, 0.38, 0.1, hullLen + 0.25, trackMat, tx, 0.08, 0);
      addBox(tracksGroup, 0.38, 0.1, hullLen + 0.1, trackMat, tx, 0.82, 0);
      addBox(tracksGroup, 0.38, 0.62, 0.12, trackMat, tx, 0.45, hullLen / 2 + 0.12, 0.36, 0, 0);
      addBox(tracksGroup, 0.38, 0.62, 0.12, trackMat, tx, 0.45, -hullLen / 2 - 0.1, -0.36, 0, 0);
      for (let i = 0; i < wheelCount; i++) {
        const wz = -hullLen * 0.38 + (i / (wheelCount - 1)) * (hullLen * 0.76);
        addCyl(tracksGroup, 0.28, 0.28, 0.22, 18, accentMat, tx, 0.32, wz, 0, 0, Math.PI / 2);
        if (isTiger && i < wheelCount - 1) {
          addCyl(tracksGroup, 0.26, 0.26, 0.16, 18, hullMat, tx + side * 0.09, 0.32, wz + 0.26, 0, 0, Math.PI / 2);
        }
      }
      addCyl(tracksGroup, 0.25, 0.25, 0.34, 16, darkSteelMat, tx, 0.56, hullLen / 2 + 0.05, 0, 0, Math.PI / 2);
      addCyl(tracksGroup, 0.23, 0.23, 0.34, 16, darkSteelMat, tx, 0.54, -hullLen / 2 - 0.04, 0, 0, Math.PI / 2);
    }
    registerPart(tracksGroup, 'tracks', new THREE.Vector3(0, -0.32, 0));

    // 砲塔 (turret)
    const turretY = 0.42 + hullH + 0.12;
    const turretGroup = new THREE.Group();
    turretGroup.position.set(0, turretY, isT34 ? 0.18 : 0.05);
    if (isTiger) {
      addCyl(turretGroup, 0.88, 0.92, 0.62, 16, hullMat, 0, 0.32, 0);
      addBox(turretGroup, 0.95, 0.48, 0.55, accentMat, 0, 0.34, -0.85);
      addCyl(turretGroup, 0.26, 0.26, 0.26, 16, accentMat, -0.36, 0.72, -0.22);
    } else if (isT34) {
      addCyl(turretGroup, 0.62, 0.82, 0.56, 20, hullMat, 0, 0.28, 0);
      addBox(turretGroup, 0.78, 0.42, 0.68, hullMat, 0, 0.28, -0.48);
      addCyl(turretGroup, 0.22, 0.22, 0.18, 16, accentMat, -0.24, 0.62, -0.18);
    } else {
      addCyl(turretGroup, 0.64, 0.74, 0.58, 20, hullMat, 0, 0.3, 0);
      addBox(turretGroup, 0.68, 0.46, 0.42, hullMat, 0, 0.3, -0.58);
      addCyl(turretGroup, 0.04, 0.04, 0.52, 10, darkSteelMat, 0.25, 0.78, -0.2, Math.PI / 2, 0, 0);
      addBox(turretGroup, 0.12, 0.14, 0.38, darkSteelMat, 0.25, 0.74, -0.45);
    }
    registerPart(turretGroup, 'turret', new THREE.Vector3(0, 1.05, 0));

    // 主砲 (gun)
    const gunGroup = new THREE.Group();
    gunGroup.position.set(0, turretY + 0.32, isT34 ? 0.75 : 0.72);
    addBox(gunGroup, isTiger ? 0.92 : 0.66, 0.36, 0.34, accentMat, 0, 0, 0.05);
    const barrelLen = isTiger ? 2.55 : isT34 ? 2.35 : 2.1;
    addCyl(gunGroup, 0.075, 0.095, barrelLen, 16, darkSteelMat, 0, 0, barrelLen / 2 + 0.12, Math.PI / 2, 0, 0);
    if (isTiger || type === 'sherman') {
      addCyl(gunGroup, 0.13, 0.12, 0.28, 16, darkSteelMat, 0, 0, barrelLen + 0.18, Math.PI / 2, 0, 0);
    }
    registerPart(gunGroup, 'gun', new THREE.Vector3(0, 0.75, 1.45));
  }

  // ==================== 2. 88 毫米高射砲 (flak88) ====================
  else if (type === 'flak88') {
    const outriggerGroup = new THREE.Group();
    addCyl(outriggerGroup, 0.55, 0.62, 0.24, 16, accentMat, 0, 0.22, 0);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
      addBox(arm, 0.24, 0.14, 2.3, hullMat, 0, 0.15, 1.35);
      addCyl(arm, 0.16, 0.18, 0.12, 12, darkSteelMat, 0, 0.06, 2.35);
      outriggerGroup.add(arm);
    }
    registerPart(outriggerGroup, 'outrigger', new THREE.Vector3(0, -0.38, 0));

    const cradleGroup = new THREE.Group();
    addCyl(cradleGroup, 0.32, 0.42, 0.85, 16, hullMat, 0, 0.75, 0);
    addBox(cradleGroup, 0.75, 0.6, 0.55, accentMat, 0, 1.3, 0);
    addCyl(cradleGroup, 0.11, 0.11, 0.8, 12, brassMat, -0.45, 1.25, 0.1, 0, 0, Math.PI / 2);
    registerPart(cradleGroup, 'cradle', new THREE.Vector3(0, 0.35, 0));

    const shieldGroup = new THREE.Group();
    addBox(shieldGroup, 1.75, 1.15, 0.08, hullMat, 0, 1.48, 0.42, -0.22, 0, 0);
    addBox(shieldGroup, 0.35, 0.95, 0.08, accentMat, -0.88, 1.42, 0.28, -0.2, 0.45, 0);
    addBox(shieldGroup, 0.35, 0.95, 0.08, accentMat, 0.88, 1.42, 0.28, -0.2, -0.45, 0);
    registerPart(shieldGroup, 'shield', new THREE.Vector3(0, 0.6, 0.95));

    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 1.55, 0);
    barrelGroup.rotation.x = -0.28;
    addBox(barrelGroup, 0.32, 0.28, 1.35, accentMat, 0, 0, 0);
    addCyl(barrelGroup, 0.09, 0.09, 1.35, 14, darkSteelMat, 0, -0.18, 0.45, Math.PI / 2, 0, 0);
    addCyl(barrelGroup, 0.08, 0.08, 1.35, 14, darkSteelMat, 0, 0.18, 0.45, Math.PI / 2, 0, 0);
    addCyl(barrelGroup, 0.072, 0.11, 3.35, 18, darkSteelMat, 0, 0, 1.65, Math.PI / 2, 0, 0);
    registerPart(barrelGroup, 'barrel', new THREE.Vector3(0, 1.1, 1.3));
  }

  // ==================== 3. M1 加蘭德步槍 (m1_garand) ====================
  else if (type === 'm1_garand') {
    const stockGroup = new THREE.Group();
    addBox(stockGroup, 0.22, 0.42, 1.25, hullMat, 0, 0.85, -1.35, 0.18, 0, 0);
    addBox(stockGroup, 0.21, 0.28, 2.35, hullMat, 0, 1.0, 0.35);
    addBox(stockGroup, 0.18, 0.14, 1.65, hullMat, 0, 1.15, 0.65);
    addBox(stockGroup, 0.23, 0.44, 0.06, darkSteelMat, 0, 0.74, -1.98, 0.18, 0, 0);
    registerPart(stockGroup, 'stock', new THREE.Vector3(0, -0.45, -0.45));

    const receiverGroup = new THREE.Group();
    addBox(receiverGroup, 0.23, 0.28, 0.88, accentMat, 0, 1.16, -0.22);
    addCyl(receiverGroup, 0.06, 0.06, 0.24, 12, brassMat, 0, 1.28, -0.16);
    addBox(receiverGroup, 0.06, 0.22, 0.28, darkSteelMat, 0, 0.92, -0.32);
    registerPart(receiverGroup, 'receiver', new THREE.Vector3(0, 0.65, 0));

    const barrelGroup = new THREE.Group();
    addCyl(barrelGroup, 0.055, 0.07, 2.45, 18, darkSteelMat, 0, 1.19, 1.15, Math.PI / 2, 0, 0);
    addCyl(barrelGroup, 0.042, 0.042, 1.45, 14, accentMat, 0, 1.07, 1.45, Math.PI / 2, 0, 0);
    addBox(barrelGroup, 0.11, 0.18, 0.22, darkSteelMat, 0, 1.14, 2.12);
    registerPart(barrelGroup, 'barrel', new THREE.Vector3(0, 0.35, 1.15));

    const sightsGroup = new THREE.Group();
    addBox(sightsGroup, 0.16, 0.12, 0.14, darkSteelMat, 0, 1.34, -0.54);
    addBox(sightsGroup, 0.09, 0.13, 0.12, darkSteelMat, 0, 1.3, 2.15);
    registerPart(sightsGroup, 'sights', new THREE.Vector3(0, 1.1, 0.2));
  }

  // ==================== 4. 喀秋莎火箭砲 (katyusha) ====================
  else if (type === 'katyusha') {
    const chassisGroup = new THREE.Group();
    addBox(chassisGroup, 1.45, 0.28, 4.1, accentMat, 0, 0.62, 0);
    addBox(chassisGroup, 1.68, 0.18, 1.85, hullMat, 0, 0.85, -0.85);
    for (const wz of [1.45, -0.65, -1.45]) {
      for (const side of [-1, 1]) {
        addCyl(chassisGroup, 0.38, 0.38, 0.28, 18, trackMat, side * 0.86, 0.38, wz, 0, 0, Math.PI / 2);
        addCyl(chassisGroup, 0.18, 0.18, 0.31, 12, hullMat, side * 0.86, 0.38, wz, 0, 0, Math.PI / 2);
      }
    }
    registerPart(chassisGroup, 'chassis', new THREE.Vector3(0, -0.35, 0));

    const cabGroup = new THREE.Group();
    addBox(cabGroup, 1.46, 0.92, 1.05, hullMat, 0, 1.24, 0.85);
    addBox(cabGroup, 1.18, 0.65, 1.05, hullMat, 0, 1.08, 1.65);
    addBox(cabGroup, 1.32, 0.32, 0.08, darkSteelMat, 0, 1.38, 1.39);
    registerPart(cabGroup, 'cab', new THREE.Vector3(0, 0.45, 0.95));

    const railsGroup = new THREE.Group();
    railsGroup.position.set(0, 1.35, -0.78);
    railsGroup.rotation.x = 0.42;
    addBox(railsGroup, 1.65, 0.14, 2.35, accentMat, 0, 0, 0);
    for (let i = 0; i < 8; i++) {
      const rx = -0.7 + i * 0.2;
      addBox(railsGroup, 0.05, 0.18, 2.65, darkSteelMat, rx, 0.16, 0.1);
    }
    registerPart(railsGroup, 'rails', new THREE.Vector3(0, 0.85, -0.5));

    const rocketsGroup = new THREE.Group();
    rocketsGroup.position.set(0, 1.35, -0.78);
    rocketsGroup.rotation.x = 0.42;
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 8; i++) {
        const rx = -0.7 + i * 0.2;
        const ry = row === 0 ? 0.06 : 0.28;
        addCyl(rocketsGroup, 0.055, 0.055, 1.65, 10, hullMat, rx, ry, 0.35, Math.PI / 2, 0, 0);
        addCyl(rocketsGroup, 0.005, 0.055, 0.26, 10, accentMat, rx, ry, 1.3, Math.PI / 2, 0, 0);
      }
    }
    registerPart(rocketsGroup, 'rockets', new THREE.Vector3(0, 1.45, 1.25));
  }

  // ==================== 4B. 鐵拳 60 反戰車火箭筒 (panzerfaust) ====================
  else if (type === 'panzerfaust') {
    const tubeGroup = new THREE.Group();
    addCyl(tubeGroup, 0.08, 0.08, 2.75, 18, hullMat, 0, 1.05, -0.35, Math.PI / 2, 0, 0);
    addCyl(tubeGroup, 0.1, 0.08, 0.16, 16, accentMat, 0, 1.05, -1.75, Math.PI / 2, 0, 0);
    addBox(tubeGroup, 0.06, 0.16, 0.34, darkSteelMat, 0, 1.15, 0.18);
    registerPart(tubeGroup, 'tube', new THREE.Vector3(0, -0.25, -0.55));

    const warheadGroup = new THREE.Group();
    addCyl(warheadGroup, 0.24, 0.09, 0.42, 22, hullMat, 0, 1.05, 1.22, Math.PI / 2, 0, 0);
    addCyl(warheadGroup, 0.04, 0.24, 0.45, 22, hullMat, 0, 1.05, 1.65, Math.PI / 2, 0, 0);
    addCyl(warheadGroup, 0.245, 0.245, 0.06, 22, accentMat, 0, 1.05, 1.43, Math.PI / 2, 0, 0);
    registerPart(warheadGroup, 'warhead', new THREE.Vector3(0, 0.25, 1.25));

    const sightGroup = new THREE.Group();
    addBox(sightGroup, 0.03, 0.34, 0.08, darkSteelMat, 0, 1.28, 0.38);
    addBox(sightGroup, 0.12, 0.04, 0.04, brassMat, 0, 1.42, 0.38);
    registerPart(sightGroup, 'sight', new THREE.Vector3(0, 0.85, 0));

    const finsGroup = new THREE.Group();
    addCyl(finsGroup, 0.075, 0.075, 0.55, 14, darkSteelMat, 0, 1.05, 0.72, Math.PI / 2, 0, 0);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      addBox(finsGroup, 0.02, 0.28, 0.22, accentMat, Math.cos(ang) * 0.11, 1.05 + Math.sin(ang) * 0.11, 0.58, 0, 0, ang);
    }
    registerPart(finsGroup, 'fins', new THREE.Vector3(0, -0.5, 0.55));
  }

  // ==================== 4C. 75 mm Pak 40 反戰車砲 (pak40) ====================
  else if (type === 'pak40') {
    const trailsGroup = new THREE.Group();
    addBox(trailsGroup, 0.82, 0.16, 0.48, hullMat, 0, 0.44, 0);
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.24, 0.34, -0.15);
      leg.rotation.y = side * 0.42;
      addCyl(leg, 0.055, 0.065, 2.3, 12, hullMat, 0, -0.12, -1.1, Math.PI / 2 - 0.12, 0, 0);
      addBox(leg, 0.22, 0.24, 0.14, accentMat, 0, -0.25, -2.18);
      trailsGroup.add(leg);
    }
    registerPart(trailsGroup, 'trails', new THREE.Vector3(0, -0.32, -0.65));

    const wheelsGroup = new THREE.Group();
    for (const side of [-1, 1]) {
      addCyl(wheelsGroup, 0.44, 0.44, 0.16, 22, trackMat, side * 0.84, 0.44, 0.08, 0, 0, Math.PI / 2);
      addCyl(wheelsGroup, 0.24, 0.24, 0.19, 14, hullMat, side * 0.84, 0.44, 0.08, 0, 0, Math.PI / 2);
    }
    addCyl(wheelsGroup, 0.06, 0.06, 1.75, 12, darkSteelMat, 0, 0.44, 0.08, 0, 0, Math.PI / 2);
    registerPart(wheelsGroup, 'wheels', new THREE.Vector3(0, -0.45, 0.25));

    const shieldGroup = new THREE.Group();
    addBox(shieldGroup, 1.55, 0.92, 0.06, hullMat, 0, 0.88, 0.32, -0.28, 0, 0);
    addBox(shieldGroup, 1.48, 0.86, 0.05, accentMat, 0, 0.88, 0.41, -0.28, 0, 0);
    registerPart(shieldGroup, 'shield', new THREE.Vector3(0, 0.72, 0.65));

    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.82, 0.15);
    addBox(barrelGroup, 0.26, 0.24, 1.15, accentMat, 0, -0.05, 0.2);
    addCyl(barrelGroup, 0.055, 0.082, 2.85, 16, darkSteelMat, 0, 0.04, 1.45, Math.PI / 2, 0, 0);
    addCyl(barrelGroup, 0.095, 0.09, 0.24, 14, darkSteelMat, 0, 0.04, 2.9, Math.PI / 2, 0, 0);
    registerPart(barrelGroup, 'barrel', new THREE.Vector3(0, 0.55, 1.35));
  }

  // ==================== 4D. 大西洋壁壘岸防砲台與碉堡 (bunker_battery) ====================
  else if (type === 'bunker_battery') {
    const roofGroup = new THREE.Group();
    addBox(roofGroup, 3.2, 0.52, 2.6, hullMat, 0, 1.32, -0.15);
    addBox(roofGroup, 0.78, 0.95, 2.35, hullMat, -1.2, 0.62, -0.1);
    addBox(roofGroup, 0.78, 0.95, 2.35, hullMat, 1.2, 0.62, -0.1);
    addBox(roofGroup, 3.1, 0.95, 0.65, hullMat, 0, 0.62, -1.1);
    addBox(roofGroup, 3.4, 0.14, 2.8, accentMat, 0, 1.6, -0.15);
    registerPart(roofGroup, 'roof', new THREE.Vector3(0, 1.05, 0));

    const cannonGroup = new THREE.Group();
    addCyl(cannonGroup, 0.42, 0.48, 0.5, 16, darkSteelMat, 0, 0.36, 0.15);
    addBox(cannonGroup, 0.68, 0.46, 0.72, accentMat, 0, 0.74, 0.15);
    addCyl(cannonGroup, 0.085, 0.115, 2.45, 18, darkSteelMat, 0, 0.78, 1.45, Math.PI / 2 - 0.06, 0, 0);
    registerPart(cannonGroup, 'cannon', new THREE.Vector3(0, 0.35, 1.25));

    const trenchGroup = new THREE.Group();
    addBox(trenchGroup, 4.4, 0.22, 0.85, woodDeckMat, 0, 0.11, -1.95);
    addBox(trenchGroup, 1.15, 0.45, 0.26, accentMat, -1.5, 0.32, -1.52);
    addBox(trenchGroup, 1.15, 0.45, 0.26, accentMat, 1.5, 0.32, -1.52);
    addCyl(trenchGroup, 0.26, 0.3, 0.36, 12, hullMat, 1.65, 1.68, -0.85);
    registerPart(trenchGroup, 'trench', new THREE.Vector3(0, -0.25, -0.95));

    const hedgehogGroup = new THREE.Group();
    for (const hx of [-1.4, 0, 1.4]) {
      const hh = new THREE.Group();
      hh.position.set(hx, 0.34, 2.45);
      addBox(hh, 0.07, 0.78, 0.07, darkSteelMat, 0, 0, 0, 0.6, 0, 0.6);
      addBox(hh, 0.07, 0.78, 0.07, darkSteelMat, 0, 0, 0, -0.6, 0, 0.6);
      addBox(hh, 0.07, 0.78, 0.07, darkSteelMat, 0, 0, 0, 0.6, 0, -0.6);
      hedgehogGroup.add(hh);
    }
    registerPart(hedgehogGroup, 'hedgehog', new THREE.Vector3(0, 0.15, 1.25));
  }

  // ==================== 5. 戰艦類模型 (yamato / bismarck / warspite) ====================
  else if (type === 'yamato' || type === 'bismarck' || type === 'warspite') {
    const isYamato = type === 'yamato';
    const isWarspite = type === 'warspite';
    const shipLen = isYamato ? 5.6 : isWarspite ? 4.8 : 5.3;
    const shipBeam = isYamato ? 1.05 : 0.92;

    const hullGroup = new THREE.Group();
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, shipLen / 2);
    hullShape.quadraticCurveTo(shipBeam * 0.56, shipLen * 0.25, shipBeam * 0.52, 0);
    hullShape.quadraticCurveTo(shipBeam * 0.48, -shipLen * 0.38, shipBeam * 0.24, -shipLen / 2);
    hullShape.lineTo(-shipBeam * 0.24, -shipLen / 2);
    hullShape.quadraticCurveTo(-shipBeam * 0.48, -shipLen * 0.38, -shipBeam * 0.52, 0);
    hullShape.quadraticCurveTo(-shipBeam * 0.56, shipLen * 0.25, 0, shipLen / 2);
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.48,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    hullGeo.rotateX(Math.PI / 2);
    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    hullMesh.position.y = 0.54;
    hullGroup.add(hullMesh);

    const deckMesh = new THREE.Mesh(hullGeo.clone(), woodDeckMat);
    deckMesh.scale.set(0.95, 0.14, 0.97);
    deckMesh.position.y = 0.61;
    hullGroup.add(deckMesh);

    // 艦底防污紅帶
    addBox(hullGroup, shipBeam * 0.72, 0.1, shipLen * 0.78, accentMat, 0, 0.12, 0);
    registerPart(hullGroup, 'hull', new THREE.Vector3(0, -0.25, 0));

    // 主砲塔群 (turrets)
    const turretsGroup = new THREE.Group();
    const barrelPerTurret = isYamato ? 3 : 2;
    const turretPositions = isYamato
      ? [
          { z: 1.45, y: 0.68, rot: 0 },
          { z: 0.85, y: 0.82, rot: 0 },
          { z: -1.35, y: 0.68, rot: Math.PI },
        ]
      : [
          { z: 1.55, y: 0.68, rot: 0 },
          { z: 0.98, y: 0.82, rot: 0 },
          { z: -1.05, y: 0.8, rot: Math.PI },
          { z: -1.62, y: 0.66, rot: Math.PI },
        ];

    for (const tp of turretPositions) {
      const tg = new THREE.Group();
      tg.position.set(0, tp.y, tp.z);
      tg.rotation.y = tp.rot;
      addBox(tg, 0.38, 0.18, 0.44, hullMat, 0, 0.09, 0);
      for (let b = 0; b < barrelPerTurret; b++) {
        const bx = (b - (barrelPerTurret - 1) / 2) * 0.09;
        addCyl(tg, 0.022, 0.028, 0.62, 10, darkSteelMat, bx, 0.11, 0.42, Math.PI / 2 - 0.08, 0, 0);
      }
      turretsGroup.add(tg);
    }
    registerPart(turretsGroup, 'turrets', new THREE.Vector3(0, 1.05, 0));

    // 艦橋上層建築 (bridge / citadel)
    const bridgeGroup = new THREE.Group();
    addBox(bridgeGroup, 0.48, 0.35, 1.15, hullMat, 0, 0.78, 0);
    addBox(bridgeGroup, 0.34, isWarspite ? 0.56 : 0.72, 0.38, hullMat, 0, 1.12, 0.25);
    addBox(bridgeGroup, 0.44, 0.14, 0.14, accentMat, 0, 1.48, 0.25);
    addCyl(bridgeGroup, 0.025, 0.035, 0.7, 10, darkSteelMat, 0, 1.5, -0.35);
    registerPart(bridgeGroup, isWarspite ? 'citadel' : 'bridge', new THREE.Vector3(0, 0.85, 0.35));

    // 煙囪與艦艉水上機甲板 (funnel / hangar)
    const funnelGroup = new THREE.Group();
    if (isYamato) {
      addCyl(funnelGroup, 0.14, 0.18, 0.58, 14, darkSteelMat, 0, 1.04, -0.22, -0.32, 0, 0);
      addBox(funnelGroup, 0.36, 0.08, 0.55, accentMat, 0, 0.66, -2.05);
    } else {
      addCyl(funnelGroup, 0.15, 0.17, 0.55, 14, darkSteelMat, 0, 1.06, -0.2, -0.1, 0, 0);
      addBox(funnelGroup, 0.42, 0.16, 0.4, accentMat, 0, 0.72, -0.58);
    }
    registerPart(funnelGroup, isWarspite ? 'hangar' : 'funnel', new THREE.Vector3(0, 0.75, -0.75));
  }

  // ==================== 6. 企業號航空母艦 (enterprise) ====================
  else if (type === 'enterprise') {
    const hullGroup = new THREE.Group();
    addBox(hullGroup, 0.72, 0.44, 5.1, hullMat, 0, 0.32, 0);
    addBox(hullGroup, 0.52, 0.38, 0.72, hullMat, 0, 0.3, 2.68, 0, Math.PI / 4, 0);
    addBox(hullGroup, 0.68, 0.1, 4.9, accentMat, 0, 0.08, 0);
    registerPart(hullGroup, 'hull', new THREE.Vector3(0, -0.32, 0));

    const deckGroup = new THREE.Group();
    addBox(deckGroup, 0.96, 0.08, 5.5, woodDeckMat, 0, 0.62, 0.05);
    addBox(deckGroup, 0.04, 0.02, 5.1, accentMat, 0, 0.67, 0.05);
    for (const side of [-1, 1]) {
      for (let z = -2.1; z <= 2.1; z += 1.05) {
        addCyl(deckGroup, 0.06, 0.06, 0.08, 8, darkSteelMat, side * 0.5, 0.58, z);
      }
    }
    registerPart(deckGroup, 'deck', new THREE.Vector3(0, 0.52, 0));

    const islandGroup = new THREE.Group();
    addBox(islandGroup, 0.22, 0.44, 0.85, hullMat, 0.38, 0.88, 0.15);
    addCyl(islandGroup, 0.09, 0.11, 0.46, 12, darkSteelMat, 0.38, 0.95, -0.1);
    addBox(islandGroup, 0.16, 0.22, 0.26, accentMat, 0.38, 1.24, 0.28);
    registerPart(islandGroup, 'island', new THREE.Vector3(0.75, 0.9, 0));

    const planesGroup = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const p = new THREE.Group();
      p.position.set(-0.15 + (i % 2) * 0.18, 0.7, -1.8 + i * 0.55);
      addBox(p, 0.08, 0.06, 0.28, accentMat, 0, 0, 0);
      addBox(p, 0.34, 0.02, 0.09, accentMat, 0, 0, 0.03);
      planesGroup.add(p);
    }
    registerPart(planesGroup, 'planes', new THREE.Vector3(-0.6, 1.2, 0.3));
  }

  // ==================== 7. VII-C 型潛艇 (uboat_viic) ====================
  else if (type === 'uboat_viic') {
    const hullGroup = new THREE.Group();
    addCyl(hullGroup, 0.32, 0.32, 4.4, 22, hullMat, 0, 0.42, 0, Math.PI / 2, 0, 0);
    addCyl(hullGroup, 0.06, 0.32, 0.95, 22, hullMat, 0, 0.42, 2.65, Math.PI / 2, 0, 0);
    addCyl(hullGroup, 0.32, 0.08, 0.95, 22, hullMat, 0, 0.42, -2.65, Math.PI / 2, 0, 0);
    addBox(hullGroup, 0.44, 0.1, 4.8, accentMat, 0, 0.71, 0);
    addBox(hullGroup, 0.82, 0.26, 2.8, hullMat, 0, 0.38, 0);
    registerPart(hullGroup, 'hull', new THREE.Vector3(0, -0.25, 0));

    const towerGroup = new THREE.Group();
    addBox(towerGroup, 0.32, 0.52, 0.95, hullMat, 0, 0.96, 0.1);
    addBox(towerGroup, 0.36, 0.16, 0.45, accentMat, 0, 0.94, -0.45);
    addCyl(towerGroup, 0.025, 0.025, 0.52, 10, brassMat, 0, 1.38, 0.22);
    registerPart(towerGroup, 'tower', new THREE.Vector3(0, 1.05, 0));

    const deckGunGroup = new THREE.Group();
    addCyl(deckGunGroup, 0.07, 0.09, 0.18, 12, darkSteelMat, 0, 0.8, 1.15);
    addCyl(deckGunGroup, 0.03, 0.04, 0.56, 12, darkSteelMat, 0, 0.9, 1.4, Math.PI / 2 - 0.1, 0, 0);
    registerPart(deckGunGroup, 'deckgun', new THREE.Vector3(0, 0.85, 0.65));

    const bowGroup = new THREE.Group();
    addBox(bowGroup, 0.04, 0.25, 0.32, darkSteelMat, 0, 0.65, 2.75);
    addBox(bowGroup, 0.92, 0.04, 0.22, accentMat, 0, 0.44, 2.35);
    addCyl(bowGroup, 0.08, 0.08, 0.16, 12, brassMat, -0.14, 0.36, -3.08, Math.PI / 2, 0, 0);
    addCyl(bowGroup, 0.08, 0.08, 0.16, 12, brassMat, 0.14, 0.36, -3.08, Math.PI / 2, 0, 0);
    registerPart(bowGroup, 'bow', new THREE.Vector3(0, 0.25, 1.25));
  }

  // ==================== 8. 戰鬥機 / 攻擊機群 (p51 / spitfire / zero / bf109 / il2) ====================
  else {
    const isSpit = type === 'spitfire';
    const isZero = type === 'zero';
    const isBf109 = type === 'bf109';
    const isIl2 = type === 'il2';

    const span = isIl2 ? 4.9 : isZero ? 4.35 : 4.1;
    const fuseLen = isIl2 ? 3.85 : 3.45;

    // 機身主結構 (fuse / bathtub / cowling)
    const bodyGroup = new THREE.Group();
    if (isZero) {
      addCyl(bodyGroup, 0.28, 0.16, fuseLen, 20, hullMat, 0, 0.95, -0.15, Math.PI / 2, 0, 0);
      addCyl(bodyGroup, 0.32, 0.3, 0.58, 22, darkSteelMat, 0, 0.95, fuseLen / 2 - 0.05, Math.PI / 2, 0, 0);
    } else {
      addCyl(bodyGroup, 0.27, 0.14, fuseLen, 18, hullMat, 0, 0.95, -0.1, Math.PI / 2, 0, 0);
      addBox(bodyGroup, 0.42, 0.44, 1.25, isIl2 ? accentMat : hullMat, 0, 0.96, 0.85);
    }
    if (type === 'p51') {
      addBox(bodyGroup, 0.32, 0.24, 0.78, accentMat, 0, 0.64, -0.25);
    }
    registerPart(bodyGroup, isIl2 ? 'bathtub' : isZero ? 'cowling' : isSpit ? 'nose' : 'cannon', new THREE.Vector3(0, 0.15, 0.55));

    // 主翼 (wing)
    const wingGroup = new THREE.Group();
    if (isSpit) {
      const wingShape = new THREE.Shape();
      wingShape.moveTo(-span / 2, 0);
      wingShape.quadraticCurveTo(-span * 0.28, 0.46, 0, 0.48);
      wingShape.quadraticCurveTo(span * 0.28, 0.46, span / 2, 0);
      wingShape.quadraticCurveTo(span * 0.28, -0.46, 0, -0.48);
      wingShape.quadraticCurveTo(-span * 0.28, -0.46, -span / 2, 0);
      const wg = new THREE.ExtrudeGeometry(wingShape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
      wg.rotateX(Math.PI / 2);
      const wm = new THREE.Mesh(wg, hullMat);
      wm.position.set(0, 0.86, 0.32);
      wingGroup.add(wm);
    } else {
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(span / 2, 0.075, isIl2 ? 0.96 : 0.82), hullMat);
        wing.position.set(side * (span / 4 + 0.08), 0.87, 0.26);
        wing.rotation.z = side * 0.07;
        wing.rotation.y = side * (isBf109 ? -0.05 : -0.09);
        wingGroup.add(wing);
        if (isIl2 || isSpit || isZero) {
          addCyl(wingGroup, 0.025, 0.025, 0.55, 8, darkSteelMat, side * 0.95, 0.86, 0.75, Math.PI / 2, 0, 0);
        }
      }
    }
    registerPart(wingGroup, 'wing', new THREE.Vector3(0, -0.38, 0));

    // 座艙罩與尾翼 (canopy / gunner / tail)
    const canopyGroup = new THREE.Group();
    const canopyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), glassMat);
    canopyMesh.scale.set(0.88, 0.95, isIl2 ? 2.4 : 1.75);
    canopyMesh.position.set(0, 1.18, isIl2 ? 0.05 : -0.08);
    canopyGroup.add(canopyMesh);

    // 水平尾翼與垂直尾翼
    addBox(canopyGroup, span * 0.36, 0.05, 0.45, accentMat, 0, 0.96, -fuseLen / 2 - 0.05);
    addBox(canopyGroup, 0.06, 0.65, 0.58, accentMat, 0, 1.25, -fuseLen / 2 + 0.02, -0.18, 0, 0);
    if (isIl2) {
      addCyl(canopyGroup, 0.02, 0.02, 0.42, 8, darkSteelMat, 0, 1.24, -0.58, -1.25, 0, 0);
    }
    registerPart(canopyGroup, isIl2 ? 'gunner' : isSpit ? 'tail' : 'canopy', new THREE.Vector3(0, 0.95, -0.45));

    // 螺旋槳 / 起落架 / 散熱器 / 副油箱 (prop / gear / tank / radiator / chin)
    const propGroup = new THREE.Group();
    propGroup.position.set(0, 0.95, fuseLen / 2 + 0.16);
    const spinner = new THREE.Group();
    addCyl(spinner, 0.03, 0.18, 0.32, 16, accentMat, 0, 0, 0.14, Math.PI / 2, 0, 0);
    const blades = isSpit || type === 'p51' ? 4 : 3;
    for (let i = 0; i < blades; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.72, 0.02), darkSteelMat);
      const ang = (i / blades) * Math.PI * 2;
      b.position.set(Math.cos(ang) * 0.35, Math.sin(ang) * 0.35, 0.02);
      b.rotation.z = ang + Math.PI / 2;
      b.rotation.y = 0.32;
      spinner.add(b);
    }
    propGroup.add(spinner);
    propellers.push(spinner);

    // 起落架或機腹副油箱
    if (isZero) {
      addCyl(propGroup, 0.12, 0.12, 0.95, 14, hullMat, 0, -0.35, -1.65, Math.PI / 2, 0, 0);
    }
    for (const side of [-1, 1]) {
      addCyl(propGroup, 0.03, 0.03, 0.56, 8, darkSteelMat, side * 0.65, -0.34, -1.25, 0, 0, side * 0.15);
      addCyl(propGroup, 0.16, 0.16, 0.09, 14, trackMat, side * 0.72, -0.62, -1.25, 0, 0, Math.PI / 2);
    }
    const fourthPartId = type === 'p51' ? 'prop' : isZero ? 'tank' : isBf109 ? 'gear' : isIl2 ? 'gear' : 'radiator';
    registerPart(propGroup, fourthPartId, new THREE.Vector3(0, 0.25, 1.15));
  }

  return {
    root,
    partsList,
    propellers,
    materials: { hullMat, accentMat },
  };
}

// 程序化合成歷史武器聲效（無任何外部音效檔）
export function playWeaponAudio(weapon) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  const now = ctx.currentTime;

  if (weapon.branch === 'land') {
    // 低沉重砲或步槍擊發衝擊波
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = weapon.id === 'm1-garand' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(weapon.id === 'm1-garand' ? 520 : 120, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.35);
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.46);

    if (weapon.id === 'm1-garand') {
      // M1 漏夾清脆退夾聲 Ping!
      const ping = ctx.createOscillator();
      const pGain = ctx.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(2480, now + 0.25);
      pGain.gain.setValueAtTime(0.18, now + 0.25);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      ping.connect(pGain).connect(ctx.destination);
      ping.start(now + 0.25);
      ping.stop(now + 0.92);
    }
  } else if (weapon.branch === 'sea') {
    // 海軍低頻艦笛鳴響
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(98, now);
    osc2.frequency.setValueAtTime(147, now);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(ctx.destination);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.2);
    osc2.stop(now + 1.2);
  } else {
    // 航空螺旋槳低頻引擎轟鳴掃頻
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(75, now);
    osc.frequency.linearRampToValueAtTime(145, now + 0.45);
    osc.frequency.linearRampToValueAtTime(95, now + 0.95);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 1.05);
  }
}

export class Weapon3DViewer {
  constructor(mountEl, onPartSelect) {
    this.mountEl = mountEl;
    this.onPartSelect = onPartSelect;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.disposed = false;
    this.frameId = 0;
    this.renderBusy = false;
    this.renderDirty = false;
    this.explodeTarget = 0;
    this.explodeCurrent = 0;
    this.autoRotateEnabled = false;
    this.selectedPartId = null;
    this.camPresetGoal = null;
    this.currentModel = null;
    this.currentWeapon = null;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16191d);
    this.scene.fog = new THREE.Fog(0x16191d, 10, 26);

    const w = Math.max(mountEl.clientWidth || 800, 320);
    const h = Math.max(mountEl.clientHeight || 520, 320);

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 60);
    this.camera.position.set(4.8, 3.0, 5.2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    mountEl.innerHTML = '';
    mountEl.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;
    pmrem.dispose();

    // 三點工作室照明
    const hemi = new THREE.HemisphereLight(0xcdd8e6, 0x3b352d, 0.55);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.9);
    keyLight.position.set(6, 9, 6);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -6;
    keyLight.shadow.camera.right = 6;
    keyLight.shadow.camera.top = 6;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9ec0e6, 0.85);
    rimLight.position.set(-6, 4, -7);
    this.scene.add(rimLight);

    // 展台圓盤與接影平面
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const { shadowTex, dialTex } = createTurntableTextures(maxAniso);
    this.turntableTex = dialTex;
    this.shadowTex = shadowTex;

    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 3.95, 0.14, 64),
      new THREE.MeshStandardMaterial({ map: dialTex, roughness: 0.52, metalness: 0.28 })
    );
    plinth.position.y = -0.07;
    plinth.receiveShadow = true;
    this.scene.add(plinth);

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 6.8),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.015;
    this.scene.add(shadowPlane);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.85, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 12.5;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.clock = new THREE.Clock();
    this.lastTime = performance.now();

    this.bindEvents();
  }

  bindEvents() {
    this._onControlsChange = () => this.requestRender();
    this._onControlsStart = () => {
      this.camPresetGoal = null;
    };
    this.controls.addEventListener('change', this._onControlsChange);
    this.controls.addEventListener('start', this._onControlsStart);

    this._onPointerDown = (e) => {
      this._downPos = { x: e.clientX, y: e.clientY };
    };
    this._onPointerUp = (e) => {
      if (!this._downPos || !this.currentModel) return;
      const dist = Math.hypot(e.clientX - this._downPos.x, e.clientY - this._downPos.y);
      if (dist > 6) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.currentModel.root.children, true);
      if (hits.length > 0 && hits[0].object.userData.partId) {
        this.highlightPart(hits[0].object.userData.partId);
        if (this.onPartSelect) this.onPartSelect(hits[0].object.userData.partId);
      }
    };
    this.renderer.domElement.addEventListener('pointerdown', this._onPointerDown);
    this.renderer.domElement.addEventListener('pointerup', this._onPointerUp);

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.mountEl);
    }
  }

  resize() {
    if (this.disposed) return;
    const w = Math.max(this.mountEl.clientWidth || 800, 300);
    const h = Math.max(this.mountEl.clientHeight || 480, 300);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.requestRender();
  }

  loadWeapon(weapon, finishIndex = 0) {
    if (this.disposed) return;
    this.disposeCurrentModel();
    this.currentWeapon = weapon;
    const finish = weapon.model3d.finishes[finishIndex] || weapon.model3d.finishes[0];
    this.currentModel = buildWeaponModel(weapon, finish);
    this.scene.add(this.currentModel.root);
    this.explodeCurrent = this.explodeTarget;
    this.applyExplodePositions();
    this.selectedPartId = null;

    if (weapon.branch === 'sea') {
      this.setCameraPreset('iso');
    } else {
      this.setCameraPreset('iso');
    }
    this.requestRender();
  }

  disposeCurrentModel() {
    if (!this.currentModel) return;
    this.scene.remove(this.currentModel.root);
    this.currentModel.root.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else if (obj.material) obj.material.dispose();
      }
    });
    this.currentModel = null;
  }

  setFinish(finish) {
    if (!this.currentModel || !finish) return;
    const { hullMat, accentMat } = this.currentModel.materials;
    hullMat.color.setHex(finish.hullColor);
    hullMat.metalness = finish.metalness;
    hullMat.roughness = finish.roughness;
    accentMat.color.setHex(finish.accentColor);
    accentMat.metalness = Math.min(1, finish.metalness + 0.12);
    accentMat.roughness = Math.max(0.18, finish.roughness - 0.08);
    this.requestRender();
  }

  setExplode(value) {
    this.explodeTarget = THREE.MathUtils.clamp(value, 0, 1);
    this.requestRender();
  }

  setAutoRotate(enabled) {
    this.autoRotateEnabled = !this.isSoftwareGl && Boolean(enabled);
    this.controls.autoRotate = this.autoRotateEnabled;
    this.controls.autoRotateSpeed = 1.4;
    this.requestRender();
  }

  highlightPart(partId) {
    this.selectedPartId = partId;
    if (!this.currentModel) return;
    for (const grp of this.currentModel.partsList) {
      const isMatch = grp.userData.partId === partId;
      grp.scale.setScalar(isMatch ? 1.03 : 1.0);
    }
    this.requestRender();
  }

  setCameraPreset(preset) {
    const isSea = this.currentWeapon?.branch === 'sea';
    const scale = isSea ? 1.28 : 1.0;
    const map = {
      iso: new THREE.Vector3(4.6 * scale, 2.7 * scale, 4.9 * scale),
      side: new THREE.Vector3(5.6 * scale, 1.35 * scale, 0.01),
      front: new THREE.Vector3(0.01, 1.55 * scale, 5.4 * scale),
      top: new THREE.Vector3(0.01, 6.2 * scale, 1.3 * scale),
    };
    this.camPresetGoal = map[preset] || map.iso;
    this.requestRender();
  }

  applyExplodePositions() {
    if (!this.currentModel) return;
    for (const grp of this.currentModel.partsList) {
      _vec3A.copy(grp.userData.basePos);
      _vec3B.copy(grp.userData.explodeVec).multiplyScalar(this.explodeCurrent);
      grp.position.copy(_vec3A).add(_vec3B);
    }
  }

  afterDraw(cb) {
    try {
      const gl = this.renderer.getContext();
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (this.disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            this.frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            this.frameId = window.setTimeout(cb, 80);
          }
        };
        this.frameId = window.setTimeout(poll, 5);
        return;
      }
    } catch {
      // Fallback
    }
    this.frameId = window.setTimeout(cb, 80);
  }

  requestRender() {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = window.requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;
      const now = performance.now();
      const delta = Math.min((now - this.lastTime) / 1000, 0.1);
      this.lastTime = now;

      let needsNext = false;

      if (Math.abs(this.explodeCurrent - this.explodeTarget) > 0.002) {
        this.explodeCurrent = THREE.MathUtils.damp(this.explodeCurrent, this.explodeTarget, 9, delta);
        this.applyExplodePositions();
        needsNext = true;
      } else if (this.explodeCurrent !== this.explodeTarget) {
        this.explodeCurrent = this.explodeTarget;
        this.applyExplodePositions();
      }

      if (this.camPresetGoal) {
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.camPresetGoal.x, 7, delta);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.camPresetGoal.y, 7, delta);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.camPresetGoal.z, 7, delta);
        if (this.camera.position.distanceTo(this.camPresetGoal) < 0.04) {
          this.camera.position.copy(this.camPresetGoal);
          this.camPresetGoal = null;
        } else {
          needsNext = true;
        }
      }

      if (this.currentModel && this.currentModel.propellers.length > 0 && !this.isSoftwareGl) {
        for (const p of this.currentModel.propellers) {
          p.rotation.z += delta * 14.0;
        }
        needsNext = true;
      }

      if (this.autoRotateEnabled && !this.isSoftwareGl) {
        needsNext = true;
      }

      const dampingChanged = this.controls.update();
      if (dampingChanged && !this.isSoftwareGl) needsNext = true;

      this.renderer.render(this.scene, this.camera);

      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty || needsNext) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  dispose() {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this._onResize);
    if (this._ro) this._ro.disconnect();
    this.controls.removeEventListener('change', this._onControlsChange);
    this.controls.removeEventListener('start', this._onControlsStart);
    this.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this._onPointerUp);
    this.disposeCurrentModel();
    if (this.turntableTex) this.turntableTex.dispose();
    if (this.shadowTex) this.shadowTex.dispose();
    if (this.envTex) this.envTex.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.mountEl.innerHTML = '';
  }
}
