/*
 * view3d.js — 3D 自由视角镭射卡视图。
 *
 * Three.js 只负责相机与 OrbitControls（拖拽旋转 / 滚轮缩放 / 右键平移）；
 * 卡片本身仍由 render.js 的 HoloRenderer 绘制（与 2D 预览同一套节点图着色器与合成器）。
 * 视点 = 相机位置：片元着色器按 Blender 的 Reflection 纹理坐标逐像素求反射向量，
 * 所以 3D 下拖拽视角会真实地扫过镭射环带、翻转 A/B 图、点亮高光闪点。
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { gifPose } from "./gif.js";

// 3D 初始视角：正视略俯（与 2D 默认视角一致，镭射环带在卡面中间）
const DEFAULT_DIR = new THREE.Vector3(0, 0.1, 1).normalize();
const SWAY_SECONDS = 4; // 3D「自动摆动」一个来回的时长
const MARGIN = 1.2;
const MAX_DPR = 2;
const MAX_SIDE = 2560;

/** 由 Three.js 相机生成 HoloRenderer.render 所需的 view（卡片空间 = 世界空间，卡片在 XY 平面、朝 +Z）。 */
export function viewFromCamera(cam, canvasHeight) {
  cam.updateMatrixWorld(true);
  const m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const eye = cam.position;
  const dist = eye.length();
  const pixel = (2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) / Math.max(1, canvasHeight);
  return { eye: [eye.x, eye.y, eye.z], viewProj: m.elements, pixel };
}

/**
 * 两个 .blend 的默认相机（PERSP、lens 50、sensor 36；位置与 XYZ 欧拉角抄自 dump_*.txt），
 * 从 Blender 世界（X 右、Y 背离观众、Z 上）换算到卡片空间 (x, y, z) = (X, Z, -Y)。
 */
export function blendCamera(aspect) {
  const cam = new THREE.PerspectiveCamera(1, aspect, 0.1, 100);
  const half = Math.atan(36 / (2 * 50)); // sensor fit AUTO：横向取景
  cam.fov = THREE.MathUtils.radToDeg(aspect >= 1 ? 2 * Math.atan(Math.tan(half) / aspect) : 2 * half);
  // Blender 的 XYZ 欧拉角是「先 X 后 Y 后 Z」（矩阵 Rz·Ry·Rx），对应 three.js 的 "ZYX" 顺序
  const qw = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.1093189716339111, 0.0, 0.8149281740188599, "ZYX"));
  const qt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  cam.quaternion.copy(qt).multiply(qw);
  cam.position.set(7.358891487121582, 4.958309173583984, 6.925790786743164);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  return cam;
}

const poseCam = new THREE.PerspectiveCamera(35, 1, 0.1, 500);

/** 按给定角度生成一帧的 view（卡居中、按 extent 与画布宽高比取景），供 GIF 导出 / 预览用。 */
export function poseView(yaw, pitch, width, height, extent, time = 0, fov = 35) {
  const tan = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  const aspect = width / height;
  const dist = Math.max((extent[1] * MARGIN) / tan, (extent[0] * MARGIN) / (tan * aspect));
  const cam = poseCam;
  cam.fov = fov;
  cam.aspect = aspect;
  cam.near = Math.max(0.05, dist / 200);
  cam.far = dist * 10 + 20;
  const cp = Math.cos(pitch);
  cam.position.set(dist * Math.sin(yaw) * cp, dist * Math.sin(pitch), dist * Math.cos(yaw) * cp);
  cam.lookAt(0, 0, 0);
  cam.updateProjectionMatrix();
  const v = viewFromCamera(cam, height);
  v.time = time;
  return v;
}

export class CardViewer {
  constructor(container) {
    this.container = container;
    this.canvas = document.createElement("canvas");
    container.appendChild(this.canvas);
    this.renderer = new window.HoloRender.HoloRenderer(this.canvas);
    this.active = false;
    this._raf = 0;
    this._t0 = performance.now();
    this._last = performance.now();

    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
    this.camera.position.copy(DEFAULT_DIR).multiplyScalar(8);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 80;
    this.sway = false; // 自动摆动（左右摆动，与导出 GIF 的 sway 同一个动作）；页面上没有自动旋转
    this._swayT0 = 0;
    this._swayPose = null;
    this.onSwayChange = null;
    // 用户一开始拖拽就停掉摆动，并从当前摆到的角度接过去（不跳）
    this.controls.addEventListener("start", () => {
      if (!this.sway) return;
      this._applySwayPose();
      this.sway = false;
      if (this.onSwayChange) this.onSwayChange(false);
    });

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
  }

  // ---------- 与 2D 渲染器共用的输入 ----------
  setEffect(key) {
    this.renderer.setEffect(key);
    this._frame(!this._hasFramed);
    this._hasFramed = true;
    if (this.active) this._renderOnce();
  }
  setImage(slot, source) { this.renderer.setImage(slot, source); if (this.active) this._renderOnce(); }
  clearImage(slot) { this.renderer.clearImage(slot); if (this.active) this._renderOnce(); }
  setParams(p) { this.renderer.setParams(p); if (this.active) this._renderOnce(); }
  /** 全息卡片（见 render.js 的 HoloRenderer.setModel / setModelParams）。 */
  setModel(model) {
    this.renderer.setModel(model);
    this._frame(!this._hasFramed);
    this._hasFramed = true;
    if (this.active) this._renderOnce();
  }
  setModelParams(p) { this.renderer.setModelParams(p); if (this.active) this._renderOnce(); }
  clearModel() { this.renderer.clearModel(); if (this.active) this._renderOnce(); }

  // ---------- 相机 ----------
  _frame(resetAngle) {
    const half = this.renderer.extent;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const dist = Math.max((half[1] * MARGIN) / tan, (half[0] * MARGIN) / (tan * this.camera.aspect));
    this.controls.target.set(0, 0, 0);
    let dir;
    if (resetAngle || this.camera.position.lengthSq() < 1e-6) dir = DEFAULT_DIR.clone();
    else dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.camera.position.copy(dir.multiplyScalar(dist));
    this.camera.near = Math.max(0.05, dist / 200);
    this.camera.far = dist * 10 + 20;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  resetView() { this._frame(true); if (this.active) this._renderOnce(); }

  /** 自动摆动：相机按「左右摆动」的轨迹走（与导出 GIF 的 sway 同一个动作）。 */
  setAutoSway(on) {
    on = !!on;
    if (this.sway && !on) this._applySwayPose();
    this.sway = on;
    this._swayT0 = performance.now();
    if (this.active) this._renderOnce();
  }

  /** 把轨道相机摆到最近一次摆动的角度（距离不变），用户接着拖拽时从这里开始。 */
  _applySwayPose() {
    const p = this._swayPose;
    if (!p) return;
    const d = this.camera.position.length();
    this.camera.position.set(d * Math.sin(p.yaw) * Math.cos(p.pitch), d * Math.sin(p.pitch), d * Math.cos(p.yaw) * Math.cos(p.pitch));
    this.camera.lookAt(0, 0, 0);
    this.controls.update();
  }

  // ---------- 生命周期 ----------
  setActive(on) {
    on = !!on;
    if (this.active === on) return; // 幂等：重复调用不会叠出第二条渲染循环
    this.active = on;
    if (on) { this._last = performance.now(); this.resize(); this._loop(); }
    else { cancelAnimationFrame(this._raf); this._raf = 0; }
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (w < 2 || h < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const k = Math.min(1, MAX_SIDE / Math.max(w * dpr, h * dpr));
    this.renderer.resize(w * dpr * k, h * dpr * k);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.active) this._renderOnce();
  }

  _renderOnce() {
    if (!this.renderer.hasContent()) return;
    const v = viewFromCamera(this.camera, this.canvas.height);
    v.time = (performance.now() - this._t0) / 1000; // 特效里的流动 / 闪烁用
    this.renderer.render(v);
  }

  /**
   * 导出用：按给定角度生成一帧的 view（卡居中、按 extent 与画布宽高比取景），交给 HoloRenderer.render()。
   * 不依赖 3D 视图，也不改动用户的轨道视角。
   */
  renderPose(yaw, pitch, time) {
    this.renderer.render(poseView(yaw, pitch, this.canvas.width, this.canvas.height, this.renderer.extent, time, this.camera.fov));
    return this.renderer.readPixels();
  }

  _loop() {
    if (!this.active) return;
    this._raf = requestAnimationFrame(() => this._loop());
    const now = performance.now();
    if (this.sway && this.renderer.hasContent()) { // 自动摆动：按真实时间取摆动轨迹上的角度
      const t = ((now - this._swayT0) / 1000 / SWAY_SECONDS) % 1;
      this._swayPose = gifPose("sway", t);
      this.renderer.render(poseView(this._swayPose.yaw, this._swayPose.pitch, this.canvas.width, this.canvas.height, this.renderer.extent, (now - this._t0) / 1000, this.camera.fov));
      this._last = now;
      return;
    }
    const dt = Math.min(0.1, (now - this._last) / 1000); // 封顶 0.1 秒，免得切回标签页时跳一大步
    this._last = now;
    this.controls.update(dt);
    this._renderOnce();
  }

  snapshotPNG() {
    this._renderOnce();
    return this.canvas.toDataURL("image/png");
  }

  dispose() {
    this.active = false;
    cancelAnimationFrame(this._raf);
    this._ro.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
  }
}
