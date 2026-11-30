import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildGarudaModel, preloadGarudaModel } from '../world/garudaModel';
import { initModelLoading } from '../core/modelLoader';

/**
 * Mock (dev: /garuda-mock.html): the modelled Garuda in the prayer-flag ceremony's bearings, side by side: standing
 * (idle), hovering upright (wings beating in their own plane), leaning 30° as he comes down to you, and flat out in
 * flight (head raised). URL: ?view=front|back|side|below (where the camera stands) &beat=0..1 (where in the wingbeat)
 * &only=0..3 (just that one, close up) &d (how far: a fraction of the row's distance) &ty (the height looked at)
 * &still (render once and stop, for screenshots: sets window.mockDone).
 */
const q = new URLSearchParams(location.search), view = q.get('view') ?? 'front', beat = Number(q.get('beat') ?? 0.25);
const canvas = document.querySelector('canvas')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
initModelLoading(renderer);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc3dc);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
sun.position.set(6, 12, 8);
scene.add(sun, new THREE.HemisphereLight(0xdfeaf5, 0x6b5a44, 0.8));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 40), new THREE.MeshStandardMaterial({ color: 0x8a9a6a, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 200);
const SPACE = 5.2, poses: [string, 'idle' | 'flap', number, number, number][] = [ // name, mode, level, pitch forward, height
  ['standing', 'idle', 0, 0, 0], ['hovering', 'flap', 0, 0.22, 1.2], ['coming down', 'flap', 0.3, Math.PI / 6, 1.2], ['flying', 'flap', 1, Math.PI / 2, 2.2],
];
const only = q.has('only') ? Number(q.get('only')) : -1, close = Number(q.get('d') ?? (only >= 0 ? 0.45 : 1)); // (&d: how far, as a fraction of the row's distance)
const mid = only >= 0 ? only * SPACE : ((poses.length - 1) * SPACE) / 2;
const at: Record<string, [number, number, number]> = { front: [mid, 2.2, 15 * close], back: [mid, 2.6, -15 * close], side: [mid + 17 * close, 2.4, 3 * close], below: [mid, 0.3, 9 * close] };
camera.position.set(...(at[view] ?? at.front));
camera.lookAt(mid, Number(q.get('ty') ?? (view === 'below' ? 2.4 : 1.4)), 0); // (&ty: the height looked at)

preloadGarudaModel().then(() => {
  poses.forEach(([, mode, level, pitch, y], i) => {
    const g = only >= 0 && i !== only ? null : buildGarudaModel();
    if (!g) return;
    g.root.position.set(i * SPACE, y, 0);
    g.root.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
    g.update(beat * (mode === 'flap' ? 1.4 : 3), mode, level); // (to that point in the beat)
    scene.add(g.root);
  });
  const frame = () => {
    renderer.render(scene, camera);
    if (!q.has('still')) requestAnimationFrame(frame);
  };
  frame();
  (window as unknown as { mockDone: boolean }).mockDone = true;
});
