import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createBackground, MOON_DIR } from './background.js';
import { createTree } from './tree.js';
import { createSnow } from './snow.js';
import { createFireworks } from './fireworks.js';
import { GestureController, GESTURES } from './gesture.js';
import { THEMES } from './themes.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

/* ---------------- 渲染器与后期 ---------------- */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const QUALITY = params.get('quality') || 'light';
const IS_MOBILE = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 720;
const MAX_PIXEL_RATIO = Math.min(window.devicePixelRatio || 1, QUALITY === 'high' ? 2 : IS_MOBILE ? 1 : 1.25);
let pixelRatio = MAX_PIXEL_RATIO;
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 3000);

const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: QUALITY === 'high' ? 4 : 0 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(pixelRatio);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.55, 0.5, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// 粒子大小换算：世界尺寸 → 屏幕像素，所有粒子材质共用这个 uniform
const pxScale = { value: 1 };

/* ---------------- 环境反射：夜色 + 几处暖光，给金属挂饰做高光 ---------------- */
function buildEnvironment() {
  const env = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(10, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y;
        vec3 c = mix(vec3(0.10,0.12,0.16), vec3(0.03,0.05,0.12), smoothstep(-0.2, 0.8, h));
        c = mix(vec3(0.30,0.32,0.38), c, smoothstep(-0.6, -0.05, h));
        gl_FragColor = vec4(c, 1.0); }`,
    }),
  );
  env.add(sky);
  const lamp = (color, intensity, x, y, z, s) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(s, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) }));
    m.position.set(x, y, z);
    env.add(m);
  };
  lamp('#ffd9a0', 9, 5, 4, 5, 1.1);
  lamp('#ffb060', 5, -6, 1, 3, 0.8);
  lamp('#a8c4ff', 4, -4, 5, -6, 1.3);
  lamp('#ffffff', 6, 2, 8, -2, 0.6);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.02).texture;
  pmrem.dispose();
  return tex;
}
scene.environment = buildEnvironment();
scene.environmentIntensity = 0.7;

/* ---------------- 灯光 ---------------- */
const moonLight = new THREE.DirectionalLight('#9fb6ff', 0.35);
moonLight.position.copy(MOON_DIR).multiplyScalar(60);
const keyLight = new THREE.DirectionalLight('#ffd8a8', 1.5);
keyLight.position.set(18, 16, 24);
const hemi = new THREE.HemisphereLight('#3b5585', '#c8d4ec', 0.22);
const innerGlow = new THREE.PointLight('#ffb35c', 0, 16, 1.4);
innerGlow.position.set(0, 4.5, 0);
scene.add(moonLight, keyLight, hemi);

/* ---------------- 场景内容 ---------------- */
const background = createBackground(scene, { pixelRatio });
const tree = createTree({ pxScale, density: QUALITY === 'high' ? 1 : QUALITY === 'medium' ? 0.55 : IS_MOBILE ? 0.22 : 0.33 });
tree.group.add(innerGlow);
scene.add(tree.group);
const snow = createSnow({ pxScale });
scene.add(snow.points);
const fireworks = createFireworks({ pxScale });
scene.add(fireworks.points);

let themeIndex = 0;
const show = { on: false, next: 0 };
tree.setTheme(THEMES[0], true);

/* ---------------- 布局 ---------------- */
const baseCam = new THREE.Vector3();
const lookTarget = new THREE.Vector3(0, 6.9, 0);
let treeDist = 27, textDist = 27, camDist = 27;
function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  const aspect = w / h;
  camera.aspect = aspect;
  // 竖屏时把镜头拉远，保证整棵树都在画面里；成字时再拉远到 KAKA COW 整行不被裁
  treeDist = aspect >= 1 ? 27 : 27 + (1 / aspect - 1) * 20;
  textDist = Math.min(62, Math.max(treeDist, 26.5 / Math.max(aspect, 0.42)));
  baseCam.set(0, 6.3, camDist);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  if (QUALITY !== 'high') bloom.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
  bloom.resolution.set(w, h);
  pxScale.value = (h * pixelRatio * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
}
layout();
window.addEventListener('resize', layout);

/* ---------------- 界面 ---------------- */
const hud = $('hud');
const titleEl = document.querySelector('.title');
const toastEl = $('toast');
const camStatus = $('cam-status');
const themeChip = $('theme-chip');
const indicator = $('gesture-indicator');
const guideRows = [...document.querySelectorAll('.guide-row')];
let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
}
function setStatus(kind, text) {
  camStatus.className = `chip ${kind}`;
  camStatus.querySelector('b').textContent = text;
}
function highlight(label) {
  for (const r of guideRows) r.classList.toggle('active', r.dataset.g === label || (label === 'GRAB' && r.dataset.g === 'GRAB'));
}

/* ---------------- 交互动作 ---------------- */
const kakaSeq = { active: false, t: 0, reformed: false };
const smooth01 = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const actions = {
  kaka() {
    if (kakaSeq.active) return;
    kakaSeq.active = true; kakaSeq.t = 0; kakaSeq.reformed = false;
    tree.setFormTarget(0);
    toast('KAKA COW');
  },
  form() { if (!kakaSeq.active) tree.setFormTarget(1); },
  scatter() { actions.kaka(); },
  toggleForm() { if (kakaSeq.active) return; if (tree.form > 0.5) actions.kaka(); else tree.setFormTarget(1); },
  nextTheme() {
    themeIndex = (themeIndex + 1) % THEMES.length;
    tree.setTheme(THEMES[themeIndex]);
    themeChip.querySelector('b').textContent = THEMES[themeIndex].name;
    toast(`配色：${THEMES[themeIndex].name}`);
  },
  toggleSnow() { toast(snow.toggle() ? '下雪啦' : '雪停了'); },
  fireworks() {
    show.on = !show.on;
    if (show.on) { fireworks.launch(3); show.next = 2.5 + Math.random() * 1.5; toast('烟花表演开始'); }
    else toast('烟花表演结束');
  },
};

// 手势：只有握拳和张开会改变树的状态，数手指的手势只触发对应效果
function onGesture(label) {
  highlight(label);
  switch (label) {
    case 'FIST': actions.form(); break;
    case 'OPEN': actions.scatter(); break;
    case 'ONE': actions.nextTheme(); break;
    case 'TWO': actions.toggleSnow(); break;
    case 'THREE': actions.fireworks(); break;
    default: break;
  }
}

function onCandidate(label) {
  const g = GESTURES[label];
  indicator.classList.toggle('show', label !== 'NONE');
  indicator.querySelector('.g-ico').textContent = g.icon;
  indicator.querySelector('.g-name').textContent = g.name;
}

// 旋转：手在画面哪一侧，树就往哪一侧转；转速固定。
// 手在中间一小段区域、或者手不在画面里时，保持当前方向继续转
const SPIN = 0.2;       // 角速度（弧度/秒），约 31 秒转一圈
const DEAD = 0.05;      // 中线两侧各 5% 视为中间
const spin = { angle: 0, vel: SPIN, dir: 1, target: SPIN };
const handPos = { x: 0.5, y: 0.5, present: false };
function onHand(h) {
  handPos.present = h.present;
  if (h.present) { handPos.x = h.x; handPos.y = h.y; }
  const off = h.present ? h.x - 0.5 : 0;
  const side = Math.abs(off) > DEAD;
  if (side) spin.dir = Math.sign(off);
  spin.target = spin.dir * SPIN;
  highlight(side ? 'GRAB' : h.stable);
}

/* ---------------- 键盘与鼠标（没有摄像头时也能玩） ---------------- */
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); actions.toggleForm(); }
  else if (e.key === '1') actions.nextTheme();
  else if (e.key === '2') actions.toggleSnow();
  else if (e.key === '3') actions.fireworks();
  else if (e.key === 'h' || e.key === 'H') hud.classList.toggle('hidden');
});
let drag = null, lastTapAt = 0;
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, sx: e.clientX, sy: e.clientY, t: performance.now(), t0: performance.now() }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const now = performance.now();
  const dx = (e.clientX - drag.x) / window.innerWidth;
  spin.angle += dx * 4;
  spin.vel = (dx * 4) / Math.max(0.001, (now - drag.t) / 1000);
  drag.x = e.clientX; drag.t = now;
});
canvas.addEventListener('pointerup', (e) => {
  const wasTap = drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 10 && performance.now() - drag.t0 < 450;
  drag = null;
  if (wasTap) {
    const now = performance.now();
    if (now - lastTapAt < 380) { fireworks.launch(2); toast('✦'); lastTapAt = 0; }
    else { actions.kaka(); lastTapAt = now; }
  }
  if (Math.abs(spin.vel) > 0.01) spin.dir = Math.sign(spin.vel);
  spin.target = spin.dir * SPIN;
});
canvas.addEventListener('pointercancel', () => { drag = null; });

document.getElementById('kaka-btn')?.addEventListener('click', () => actions.kaka());
const guideEl = $('guide');
if (IS_MOBILE) guideEl?.classList.add('collapsed');
$('guide-toggle')?.addEventListener('click', () => guideEl?.classList.toggle('collapsed'));
setTimeout(() => $('loader')?.classList.add('done'), 900);

/* ---------------- 启动 ---------------- */
if (params.has('formed')) tree.setFormImmediate(1);
if (params.has('snow')) snow.toggle();
if (params.has('theme')) { for (let i = 0; i < Number(params.get('theme')); i++) actions.nextTheme(); }
if (!params.has('nocam')) {
  const gc = new GestureController({ video: $('video'), onStatus: setStatus, onGesture, onCandidate, onHand, minIntervalMs: IS_MOBILE ? 66 : 33 });
  gc.start();
  camStatus.addEventListener('click', () => { if (camStatus.classList.contains('error')) gc.start(); });
} else {
  setStatus('error', '未开启摄像头（键盘/鼠标模式）');
}

/* ---------------- 主循环 ---------------- */
const clock = new THREE.Clock();
let time = Number(params.get('t') || 0);
const invQ = new THREE.Quaternion();
const glowCol = new THREE.Color();
const tmpTheme = new THREE.Color();

let fpsEma = 60, fpsCheckAt = 0;
function frame() {
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  time += dt;
  // 动态分辨率：持续掉帧就降像素比保流畅，恢复了再升回去（粒子数不变）
  if (rawDt > 0 && rawDt < 0.5) fpsEma = fpsEma * 0.95 + (1 / rawDt) * 0.05;
  if (time > fpsCheckAt + 2.5) {
    fpsCheckAt = time;
    let next = pixelRatio;
    if (fpsEma < 42 && pixelRatio > 0.7) next = Math.max(0.7, pixelRatio - 0.15);
    else if (fpsEma > 57 && pixelRatio < MAX_PIXEL_RATIO) next = Math.min(MAX_PIXEL_RATIO, pixelRatio + 0.15);
    if (next !== pixelRatio) {
      pixelRatio = next;
      renderer.setPixelRatio(pixelRatio);
      composer.setPixelRatio(pixelRatio);
      layout();
    }
  }

  // 旋转：手在画面一侧时按那一侧的方向转；手在中间或不在画面里时，慢慢回到自动旋转
  // 树（以及散开的星云）绕竖直轴整体旋转；镜头固定不动，背景不会跟着转
  if (!handPos.present) spin.target = spin.dir * SPIN;
  if (kakaSeq.active) {
    kakaSeq.t += dt;
    const t = kakaSeq.t;
    // 散开 1.1s → 成字 1.4s → 停留到 5.3s → 散字回树
    let mix = 0;
    if (t > 1.1 && t <= 2.5) mix = smooth01((t - 1.1) / 1.4);
    else if (t > 2.5 && t <= 5.3) mix = 1;
    else if (t > 5.3 && t <= 6.5) mix = 1 - smooth01((t - 5.3) / 1.2);
    tree.setTextMix(mix);
    if (t > 5.3 && !kakaSeq.reformed) { kakaSeq.reformed = true; tree.setFormTarget(1); }
    if (t >= 6.9) { kakaSeq.active = false; tree.setTextMix(0); }
    // 成字期间转正对镜头，保证字形可读
    const targetAngle = Math.round(spin.angle / (Math.PI * 2)) * Math.PI * 2;
    spin.angle += (targetAngle - spin.angle) * (1 - Math.exp(-dt * 3.2));
    spin.vel = 0;
  } else if (!drag) {
    spin.vel += (spin.target - spin.vel) * (1 - Math.exp(-dt * 2.5));
    spin.angle += spin.vel * dt;
  }
  tree.group.rotation.y = spin.angle;
  const wantDist = kakaSeq.active ? textDist : treeDist;
  camDist += (wantDist - camDist) * (1 - Math.exp(-dt * 2.2));
  baseCam.set(0, 6.3, camDist);
  camera.position.copy(baseCam);
  bloom.strength += ((kakaSeq.active ? 0.72 : 0.55) - bloom.strength) * (1 - Math.exp(-dt * 3));
  camera.lookAt(lookTarget);

  tree.update(dt, time);
  snow.update(dt, time);
  if (show.on && (show.next -= dt) <= 0) {
    fireworks.launch(Math.random() < 0.35 ? 2 : 1);
    show.next = 1.6 + Math.random() * 3.2;
  }
  fireworks.update(dt);
  background.update(time, camera);

  // 树顶星芒始终面向镜头
  // 星芒和星星本体都正对镜头，不随树一起转到侧面
  tree.group.getWorldQuaternion(invQ).invert();
  tree.starGroup.quaternion.copy(invQ).multiply(camera.quaternion);

  // 树成型后照亮周围的雪地
  const lit = THREE.MathUtils.smoothstep(tree.form, 0.5, 1);
  background.uniforms.uTreeGlow.value = lit;
  background.uniforms.uTreeShadow.value = lit * 0.4;
  background.uniforms.uFlash.value.copy(fireworks.flash);
  glowCol.set('#ff9440').lerp(tmpTheme.set(THEMES[themeIndex].lights[1]), 0.5);
  background.uniforms.uGlowColor.value.lerp(glowCol, 1 - Math.exp(-dt * 3));
  innerGlow.intensity = lit * 20;
  innerGlow.color.copy(background.uniforms.uGlowColor.value);

  titleEl.classList.toggle('show', tree.form > 0.92);
  composer.render(dt);
}
renderer.setAnimationLoop(frame);

// 方便调试
window.__tree = { tree, actions, snow, fireworks, renderer, kakaSeq };
