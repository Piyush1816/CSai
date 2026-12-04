import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface HolographicShieldSceneProps {
  className?: string;
  /** Subtle visual accent shift when switching between Sign In and Create Account */
  mode?: 'login' | 'register';
}

function detectWebGLSupport(): { supported: boolean; isSoftwareGl: boolean } {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return { supported: false, isSoftwareGl: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

/** Creates a contoured cyber-heraldic shield 2D profile centered around (0, 0). */
function createShieldShape(scale = 1): THREE.Shape {
  const s = scale;
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.48 * s);
  shape.lineTo(0.96 * s, 1.18 * s);
  shape.quadraticCurveTo(1.16 * s, 1.1 * s, 1.14 * s, 0.84 * s);
  shape.bezierCurveTo(1.12 * s, 0.08 * s, 0.82 * s, -0.82 * s, 0.08 * s, -1.44 * s);
  shape.quadraticCurveTo(0, -1.52 * s, -0.08 * s, -1.44 * s);
  shape.bezierCurveTo(-0.82 * s, -0.82 * s, -1.12 * s, 0.08 * s, -1.14 * s, 0.84 * s);
  shape.quadraticCurveTo(-1.16 * s, 1.1 * s, -0.96 * s, 1.18 * s);
  shape.closePath();
  return shape;
}

/** Generates a soft radial holographic glow texture on an offscreen 2D canvas. */
function createRadialGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.04,
      size / 2,
      size / 2,
      size * 0.5
    );
    grad.addColorStop(0, 'rgba(34, 211, 238, 0.55)');
    grad.addColorStop(0.32, 'rgba(59, 130, 246, 0.28)');
    grad.addColorStop(0.65, 'rgba(139, 92, 246, 0.12)');
    grad.addColorStop(1, 'rgba(5, 8, 20, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3(1, 1, 1);
const _dummyMatrix = new THREE.Matrix4();

export const HolographicShieldScene: React.FC<HolographicShieldSceneProps> = ({
  className = 'h-[320px] sm:h-[360px] lg:h-[400px]',
  mode = 'login',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<'login' | 'register'>(mode);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  modeRef.current = mode;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const { supported, isSoftwareGl } = detectWebGLSupport();
    if (!supported) {
      setWebglUnavailable(true);
      return;
    }

    const width = Math.max(container.clientWidth, 260);
    const height = Math.max(container.clientHeight, 240);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
    camera.position.set(0, 0.12, 6.8);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setClearColor(0x000000, 0);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // 3-Point studio & holographic rim lighting
    const hemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x070d20, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.65);
    keyLight.position.set(4.5, 6.5, 6);
    scene.add(keyLight);

    const blueFill = new THREE.DirectionalLight(0x3b82f6, 1.1);
    blueFill.position.set(-5.5, 1.5, 3.5);
    scene.add(blueFill);

    const violetRim = new THREE.DirectionalLight(0xa78bfa, 1.25);
    violetRim.position.set(2.5, -3.5, -5.5);
    scene.add(violetRim);

    const coreLight = new THREE.PointLight(0x22d3ee, 2.2, 8);
    coreLight.position.set(0, 0, 1.6);
    scene.add(coreLight);

    // Master rig that responds smoothly to pointer movement & floating animation
    const rigGroup = new THREE.Group();
    scene.add(rigGroup);

    // 1. Soft holographic aura glow plane behind shield
    const glowTexture = createRadialGlowTexture();
    const glowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 5.6),
      new THREE.MeshBasicMaterial({
        map: glowTexture,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    glowPlane.position.z = -0.85;
    rigGroup.add(glowPlane);

    // 2. Composite Multi-Part 3D Shield Assembly
    const shieldGroup = new THREE.Group();
    rigGroup.add(shieldGroup);

    // Outer beveled obsidian chassis
    const outerShape = createShieldShape(1.0);
    const outerGeo = new THREE.ExtrudeGeometry(outerShape, {
      depth: 0.2,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.055,
      bevelSegments: 3,
      curveSegments: 24,
    });
    outerGeo.center();

    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0x091229,
      metalness: 0.86,
      roughness: 0.22,
      emissive: 0x06203a,
      emissiveIntensity: 0.4,
    });
    const outerMesh = new THREE.Mesh(outerGeo, chassisMat);
    shieldGroup.add(outerMesh);

    // Glowing cyan wireframe edges on outer chassis
    const outerEdgesGeo = new THREE.EdgesGeometry(outerGeo, 20);
    const outerEdgeMat = new THREE.LineBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.92,
    });
    const outerEdges = new THREE.LineSegments(outerEdgesGeo, outerEdgeMat);
    outerEdges.scale.setScalar(1.005);
    shieldGroup.add(outerEdges);

    // Floating holographic outer contour halo
    const contourPoints = outerShape.getPoints(48).map((pt) => new THREE.Vector3(pt.x, pt.y, 0));
    contourPoints.push(contourPoints[0].clone());
    const contourGeo = new THREE.BufferGeometry().setFromPoints(contourPoints);
    const contourMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
    });
    const frontContour = new THREE.Line(contourGeo, contourMat);
    frontContour.scale.setScalar(1.08);
    frontContour.position.z = 0.06;
    shieldGroup.add(frontContour);

    const rearContour = new THREE.Line(contourGeo, contourMat);
    rearContour.scale.setScalar(1.13);
    rearContour.position.z = -0.14;
    shieldGroup.add(rearContour);

    // Recessed stepped inner metallic armor plate
    const midShape = createShieldShape(0.82);
    const midGeo = new THREE.ExtrudeGeometry(midShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.03,
      bevelSegments: 2,
      curveSegments: 20,
    });
    midGeo.center();

    const midPlateMat = new THREE.MeshStandardMaterial({
      color: 0x0f1f45,
      metalness: 0.78,
      roughness: 0.26,
      emissive: 0x0c3460,
      emissiveIntensity: 0.45,
    });
    const midMesh = new THREE.Mesh(midGeo, midPlateMat);
    midMesh.position.z = 0.09;
    shieldGroup.add(midMesh);

    // Translucent holographic glass core shield
    const innerShape = createShieldShape(0.62);
    const innerGeo = new THREE.ExtrudeGeometry(innerShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 2,
      curveSegments: 18,
    });
    innerGeo.center();

    const holoCoreMat = new THREE.MeshPhysicalMaterial({
      color: 0x22d3ee,
      emissive: 0x0891b2,
      emissiveIntensity: 0.85,
      metalness: 0.12,
      roughness: 0.12,
      transparent: true,
      opacity: isSoftwareGl ? 0.4 : 0.52,
      clearcoat: 1.0,
      depthWrite: false,
    });
    const innerCoreMesh = new THREE.Mesh(innerGeo, holoCoreMat);
    innerCoreMesh.position.z = 0.17;
    innerCoreMesh.renderOrder = 2;
    shieldGroup.add(innerCoreMesh);

    const innerEdgesGeo = new THREE.EdgesGeometry(innerGeo, 22);
    const innerEdgeMat = new THREE.LineBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.85,
    });
    const innerEdges = new THREE.LineSegments(innerEdgesGeo, innerEdgeMat);
    innerEdges.position.z = 0.17;
    shieldGroup.add(innerEdges);

    // Central floating hexagonal security vault & crystal
    const vaultGroup = new THREE.Group();
    vaultGroup.position.set(0, 0.06, 0.27);

    const vaultRingMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.35,
      metalness: 0.45,
      roughness: 0.18,
    });
    const hexCollar = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.028, 10, 6), vaultRingMat);
    hexCollar.rotation.z = Math.PI / 6;
    vaultGroup.add(hexCollar);

    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.6,
      metalness: 0.25,
      roughness: 0.15,
    });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), crystalMat);
    vaultGroup.add(crystal);

    // Precision architectural spine ribs on shield face
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.9,
      metalness: 0.7,
      roughness: 0.2,
    });
    const topRib = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.42, 0.025), ribMat);
    topRib.position.set(0, 0.72, 0.22);
    shieldGroup.add(topRib);

    const bottomRib = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.56, 0.025), ribMat);
    bottomRib.position.set(0, -0.68, 0.22);
    shieldGroup.add(bottomRib);

    shieldGroup.add(vaultGroup);

    // 3. Rotating Orbital Telemetry Rings
    const ringsGroup = new THREE.Group();
    rigGroup.add(ringsGroup);

    const cyanRingMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.2,
      metalness: 0.35,
      roughness: 0.2,
      transparent: true,
      opacity: 0.82,
    });
    const blueRingMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x2563eb,
      emissiveIntensity: 1.0,
      metalness: 0.45,
      roughness: 0.24,
      transparent: true,
      opacity: 0.7,
    });
    const violetRingMat = new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x7c3aed,
      emissiveIntensity: 1.15,
      metalness: 0.35,
      roughness: 0.25,
      transparent: true,
      opacity: 0.65,
    });

    const ringOuterPivot = new THREE.Group();
    ringOuterPivot.rotation.set(Math.PI / 2.65, 0.28, 0);
    const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(2.26, 0.018, 12, 96), cyanRingMat);
    ringOuterPivot.add(ringOuter);

    // Tiny orbital beacon nodules attached to outer ring
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const node = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), crystalMat);
      node.position.set(Math.cos(a) * 2.26, Math.sin(a) * 2.26, 0);
      ringOuter.add(node);
    }
    ringsGroup.add(ringOuterPivot);

    const ringMidPivot = new THREE.Group();
    ringMidPivot.rotation.set(-Math.PI / 3.1, -0.45, 0.22);
    const ringMid = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.015, 10, 84), blueRingMat);
    ringMidPivot.add(ringMid);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const node = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.065), blueRingMat);
      node.position.set(Math.cos(a) * 1.9, Math.sin(a) * 1.9, 0);
      ringMid.add(node);
    }
    ringsGroup.add(ringMidPivot);

    const ringInnerPivot = new THREE.Group();
    ringInnerPivot.rotation.set(Math.PI / 5.2, 0.72, -0.35);
    const ringInner = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.013, 10, 72), violetRingMat);
    ringInnerPivot.add(ringInner);
    ringsGroup.add(ringInnerPivot);

    // 4. Subtle 3D Security Network Constellation & Instanced Floating Particles
    const netGroup = new THREE.Group();
    rigGroup.add(netGroup);

    const latticeNodes: THREE.Vector3[] = [];
    const nodeCount = 26;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < nodeCount; i++) {
      const y = 1 - (i / (nodeCount - 1)) * 2;
      const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      const r = 2.55 + (i % 3) * 0.24;
      latticeNodes.push(
        new THREE.Vector3(Math.cos(theta) * radiusAtY * r, y * r * 0.85, Math.sin(theta) * radiusAtY * r)
      );
    }

    const linePositions: number[] = [];
    for (let i = 0; i < latticeNodes.length; i++) {
      for (let j = i + 1; j < latticeNodes.length; j++) {
        if (latticeNodes[i].distanceTo(latticeNodes[j]) < 1.95) {
          linePositions.push(
            latticeNodes[i].x,
            latticeNodes[i].y,
            latticeNodes[i].z,
            latticeNodes[j].x,
            latticeNodes[j].y,
            latticeNodes[j].z
          );
        }
      }
    }
    const netLineGeo = new THREE.BufferGeometry();
    netLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    const netLineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.16,
    });
    const netLines = new THREE.LineSegments(netLineGeo, netLineMat);
    netGroup.add(netLines);

    const particleCount = 44;
    const particleGeo = new THREE.OctahedronGeometry(0.032, 0);
    const particleMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.72,
    });
    const particlesMesh = new THREE.InstancedMesh(particleGeo, particleMat, particleCount);
    particlesMesh.frustumCulled = false;

    const particleSpecs = Array.from({ length: particleCount }, (_, i) => ({
      angle: (i / particleCount) * Math.PI * 2,
      radius: 1.95 + (i % 7) * 0.28,
      yOffset: ((i * 13) % 19 - 9) * 0.21,
      speed: 0.08 + (i % 5) * 0.035,
      scale: 0.7 + (i % 4) * 0.28,
    }));
    rigGroup.add(particlesMesh);

    // Subtle mouse tracking across the window
    const pointerTarget = { x: 0, y: 0 };
    const pointerSmooth = { x: 0, y: 0 };

    const handlePointerMove = (e: PointerEvent) => {
      if (prefersReducedMotion) return;
      const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      pointerTarget.x = THREE.MathUtils.clamp(nx, -1, 1);
      pointerTarget.y = THREE.MathUtils.clamp(ny, -1, 1);
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    const onContextRestored = () => {
      setWebglUnavailable(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 260);
      const h = Math.max(container.clientHeight, 240);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 75);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 85);
      }
    }

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      const motionFactor = prefersReducedMotion ? 0 : 1;

      // Smooth pointer parallax damping
      pointerSmooth.x = THREE.MathUtils.damp(pointerSmooth.x, pointerTarget.x, 4.0, delta);
      pointerSmooth.y = THREE.MathUtils.damp(pointerSmooth.y, pointerTarget.y, 4.0, delta);

      const modeYawBias = modeRef.current === 'register' ? 0.16 : -0.06;

      // Floating vertical drift + gentle mouse-reactive tilt
      shieldGroup.position.y = Math.sin(elapsed * 1.15) * 0.12 * motionFactor;
      shieldGroup.rotation.y =
        THREE.MathUtils.damp(
          shieldGroup.rotation.y,
          modeYawBias + pointerSmooth.x * 0.34 + Math.sin(elapsed * 0.55) * 0.14 * motionFactor,
          3.8,
          delta
        );
      shieldGroup.rotation.x = THREE.MathUtils.damp(
        shieldGroup.rotation.x,
        pointerSmooth.y * 0.2 + Math.cos(elapsed * 0.45) * 0.04 * motionFactor,
        3.8,
        delta
      );

      // Subtle holographic core pulse & crystal spin
      const pulse = 1 + Math.sin(elapsed * 2.1) * 0.08 * motionFactor;
      coreLight.intensity = 2.1 * pulse;
      crystal.rotation.y = elapsed * 0.9 * motionFactor;
      crystal.rotation.x = Math.sin(elapsed * 0.7) * 0.25 * motionFactor;
      hexCollar.rotation.z = Math.PI / 6 - elapsed * 0.32 * motionFactor;

      // Orbital ring rotations
      ringOuter.rotation.z = elapsed * 0.34 * motionFactor;
      ringMid.rotation.z = -elapsed * 0.46 * motionFactor;
      ringInner.rotation.z = elapsed * 0.58 * motionFactor;
      ringsGroup.rotation.y = pointerSmooth.x * 0.18;
      ringsGroup.rotation.x = pointerSmooth.y * 0.14;

      // Background security constellation rotation
      netGroup.rotation.y = elapsed * 0.08 * motionFactor + pointerSmooth.x * 0.12;
      netGroup.rotation.x = Math.sin(elapsed * 0.15) * 0.1 * motionFactor + pointerSmooth.y * 0.08;

      // Floating instanced particles
      for (let i = 0; i < particleCount; i++) {
        const spec = particleSpecs[i];
        const a = spec.angle + elapsed * spec.speed * motionFactor;
        _dummyPos.set(
          Math.cos(a) * spec.radius,
          spec.yOffset + Math.sin(elapsed * 0.9 + i) * 0.14 * motionFactor,
          Math.sin(a) * spec.radius * 0.72
        );
        _dummyScale.setScalar(spec.scale);
        _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
        particlesMesh.setMatrixAt(i, _dummyMatrix);
      }
      particlesMesh.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      if (prefersReducedMotion) {
        return; // Render a single crisp static frame when reduced motion is preferred
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      envTexture.dispose();
      glowTexture.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Line).isLine) {
          const renderable = obj as THREE.Mesh;
          renderable.geometry?.dispose();
          if (Array.isArray(renderable.material)) {
            renderable.material.forEach((m) => m.dispose());
          } else {
            renderable.material?.dispose();
          }
        }
      });
      renderer.dispose();
    };
  }, []);

  if (webglUnavailable) {
    return (
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden ${className}`}
        aria-hidden="true"
      >
        <div className="relative flex h-64 w-64 items-center justify-center">
          <div className="absolute inset-0 rounded-full bg-cyan-500/15 blur-3xl" />
          <div className="absolute inset-3 rounded-full border border-cyan-400/30 animate-[spin_22s_linear_infinite]" />
          <div className="absolute inset-8 rounded-full border border-dashed border-blue-400/35 animate-[spin_16s_linear_infinite_reverse]" />
          <div className="absolute inset-12 rounded-full border border-violet-400/30 animate-[spin_12s_linear_infinite]" />
          <svg
            viewBox="0 0 120 140"
            className="relative z-10 h-36 w-36 drop-shadow-[0_0_24px_rgba(34,211,238,0.45)]"
            fill="none"
          >
            <path
              d="M60 8L108 24V66C108 98 86 122 60 132C34 122 12 98 12 66V24L60 8Z"
              fill="rgba(9, 18, 41, 0.9)"
              stroke="#22d3ee"
              strokeWidth="2.2"
            />
            <path
              d="M60 22L94 34V65C94 89 78 107 60 116C42 107 26 89 26 65V34L60 22Z"
              fill="rgba(6, 182, 212, 0.16)"
              stroke="#67e8f9"
              strokeWidth="1.4"
            />
            <polygon
              points="60,48 74,56 74,72 60,80 46,72 46,56"
              fill="rgba(34, 211, 238, 0.25)"
              stroke="#67e8f9"
              strokeWidth="1.6"
            />
          </svg>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full overflow-hidden ${className}`}
      aria-label="Interactive 3D holographic CloudShield security emblem"
    >
      <div ref={mountRef} className="h-full w-full" />
    </div>
  );
};
