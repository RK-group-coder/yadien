'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export default function HomeMascot() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const waveRef = useRef<(() => void) | null>(null);
  const [ready, setReady] = useState(false);
  const [greeting, setGreeting] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let frame = 0;
    let renderer: THREE.WebGLRenderer;
    let model: THREE.Group | null = null;
    const scene = new THREE.Scene();
    // v3 faces +Z. Keep the full animated silhouette visible, including the lifted foot.
    const camera = new THREE.OrthographicCamera(-1.7, 1.7, 2.05, -2.05, 0.1, 100);
    camera.position.set(0.2, 1.8, 7);
    camera.lookAt(0, 1.7, 0);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x9c7a4a, 2.3));
    const light = new THREE.DirectionalLight(0xffffff, 3);
    light.position.set(-3, 6, 5);
    scene.add(light);
    const clock = new THREE.Clock();
    let mixer: THREE.AnimationMixer | null = null;

    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    const resize = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const aspect = width / height;
      const viewHeight = Math.max(4.1, 3.2 / aspect);
      camera.left = -viewHeight * aspect / 2;
      camera.right = viewHeight * aspect / 2;
      camera.top = viewHeight / 2;
      camera.bottom = -viewHeight / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const disposeModel = (group: THREE.Group) => group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      }
    });
    new GLTFLoader().load('/mascot/athena-dew-v3.glb', (gltf) => {
      if (disposed) { disposeModel(gltf.scene); return; }
      model = gltf.scene;
      scene.add(model);
      mixer = new THREE.AnimationMixer(model);
      const idle = gltf.animations.find((clip) => clip.name === 'Idle');
      const wave = gltf.animations.find((clip) => clip.name === 'Wave');
      const idleAction = idle ? mixer.clipAction(idle) : null;
      const waveAction = wave ? mixer.clipAction(wave) : null;
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reducedMotion) {
        if (idleAction) {
          idleAction.play();
          mixer.setTime(0);
          idleAction.paused = true;
        }
      } else {
        idleAction?.play();
        if (waveAction && idleAction) {
          waveAction.setLoop(THREE.LoopOnce, 1);
          waveAction.clampWhenFinished = true;
          mixer.addEventListener('finished', (event) => {
            if (event.action === waveAction) {
              idleAction.reset().crossFadeFrom(waveAction, 0.2, false).play();
            }
          });
          waveRef.current = () => waveAction.reset().crossFadeFrom(idleAction, 0.2, false).play();
        }
      }
      setReady(true);
      const animate = () => {
        if (disposed) return;
        frame = requestAnimationFrame(animate);
        mixer?.update(Math.min(clock.getDelta(), 0.05));
        renderer.render(scene, camera);
      };
      animate();
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      waveRef.current = null;
      if (model) scene.remove(model);
      mixer?.stopAllAction();
      if (model) { mixer?.uncacheRoot(model); disposeModel(model); }
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    if (!greeting) return;
    const timeout = window.setTimeout(() => setGreeting(false), 3000);
    return () => window.clearTimeout(timeout);
  }, [greeting]);

  return (
    <div className="home-mascot">
      {greeting && <span className="home-mascot-greeting" role="status">嗨！一起動起來 ✨</span>}
      <button className="press home-mascot-button" type="button" aria-label="和吉祥物雅典晨露打招呼" onClick={() => { waveRef.current?.(); setGreeting(true); }}>
        <canvas ref={canvasRef} aria-hidden="true" className={ready ? 'ready' : ''} />
      </button>
    </div>
  );
}
