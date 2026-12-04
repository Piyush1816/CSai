import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Compass, Crosshair, Eye, Layers, RotateCcw } from 'lucide-react';
import type { ProjectSummary } from '../../types/cloudshield';

export interface CloudCommandSceneProps {
  projects: ProjectSummary[];
  selectedProjectId: number | null;
  onSelectProject?: (project: ProjectSummary) => void;
  interactive?: boolean;
  heightClassName?: string;
}

const STATUS_HEX: Record<string, number> = {
  healthy: 0x3b82f6,
  active: 0x06b6d4,
  warning: 0xf59e0b,
  critical: 0xef4444,
  protected: 0x8b5cf6,
};

const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _packetPos = new THREE.Vector3();
const _packetMatrix = new THREE.Matrix4();
const _packetQuat = new THREE.Quaternion();
const _packetScale = new THREE.Vector3(1, 1, 1);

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

export const CloudCommandScene: React.FC<CloudCommandSceneProps> = ({
  projects,
  selectedProjectId,
  onSelectProject,
  interactive = true,
  heightClassName = 'h-[520px]',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [hoveredProject, setHoveredProject] = useState<ProjectSummary | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<'overview' | 'focus' | 'top'>('overview');

  const projectsRef = useRef<ProjectSummary[]>(projects);
  const selectedIdRef = useRef<number | null>(selectedProjectId);
  const onSelectRef = useRef(onSelectProject);
  const presetRef = useRef<'overview' | 'focus' | 'top'>('overview');
  const triggerCameraLerpRef = useRef<((preset: 'overview' | 'focus' | 'top') => void) | null>(
    null
  );

  projectsRef.current = projects;
  selectedIdRef.current = selectedProjectId;
  onSelectRef.current = onSelectProject;
  presetRef.current = cameraPreset;

  const projectFingerprint = useMemo(
    () =>
      projects
        .map((p) => `${p.id}:${p.status}:${p.resourceCount}:${p.percentageConsumed ?? 0}`)
        .join('|'),
    [projects]
  );

  useEffect(() => {
    if (selectedProjectId !== null && triggerCameraLerpRef.current) {
      setCameraPreset('focus');
      triggerCameraLerpRef.current('focus');
    }
  }, [selectedProjectId]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const { supported, isSoftwareGl } = detectWebGLSupport();
    if (!supported) {
      setWebglUnavailable(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 300);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050814);
    scene.fog = new THREE.FogExp2(0x050814, 0.032);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 140);
    camera.position.set(0, 8.2, 16.5);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    const hemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 1.55);
    keyLight.position.set(12, 18, 10);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -14;
    keyLight.shadow.camera.right = 14;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.9);
    rimLight.position.set(-14, 9, -12);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = interactive;
    controls.enableZoom = interactive;
    controls.enableRotate = interactive;
    controls.minDistance = 6.5;
    controls.maxDistance = 28;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.target.set(0, 0.8, 0);

    let cameraAnimating = false;
    const onControlStart = () => {
      cameraAnimating = false;
    };
    controls.addEventListener('start', onControlStart);

    const floorGroup = new THREE.Group();
    const grid = new THREE.GridHelper(38, 38, 0x1e3a5f, 0x0f1c36);
    grid.position.y = -1.6;
    floorGroup.add(grid);

    const floorRingGeo = new THREE.RingGeometry(5.6, 5.72, 64);
    const floorRingMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const floorRing = new THREE.Mesh(floorRingGeo, floorRingMat);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = -1.56;
    floorGroup.add(floorRing);
    scene.add(floorGroup);

    const coreGroup = new THREE.Group();
    coreGroup.position.set(0, 1.35, 0);

    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0x111a33,
      metalness: 0.82,
      roughness: 0.24,
    });
    const alloyRimMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.9,
      roughness: 0.16,
    });
    const cyanEmissiveMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.35,
      metalness: 0.2,
      roughness: 0.25,
    });
    const coreGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      metalness: 0.08,
      roughness: 0.12,
      transparent: true,
      opacity: isSoftwareGl ? 0.38 : 0.55,
      clearcoat: 1.0,
      depthWrite: false,
    });

    const coreDeck = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.05, 0.42, 8), chassisMat);
    coreDeck.position.y = -0.55;
    coreGroup.add(coreDeck);

    const coreTrim = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.07, 12, 48), alloyRimMat);
    coreTrim.rotation.x = Math.PI / 2;
    coreTrim.position.y = -0.36;
    coreGroup.add(coreTrim);

    const innerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.92, 1), cyanEmissiveMat);
    innerCore.position.y = 0.52;
    coreGroup.add(innerCore);

    const glassShell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.38, 1), coreGlassMat);
    glassShell.position.y = 0.52;
    glassShell.renderOrder = 3;
    coreGroup.add(glassShell);

    const gyroOuter = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.045, 10, 64), cyanEmissiveMat);
    gyroOuter.position.y = 0.52;
    gyroOuter.rotation.x = Math.PI / 3;
    coreGroup.add(gyroOuter);

    const gyroInner = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.035, 10, 64), alloyRimMat);
    gyroInner.position.y = 0.52;
    gyroInner.rotation.y = Math.PI / 4;
    gyroInner.rotation.x = -Math.PI / 3;
    coreGroup.add(gyroInner);

    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.45,
      roughness: 0.48,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.35,
    });
    const canopyOffsets: Array<[number, number, number, number]> = [
      [-1.1, 1.85, 0.35, 0.72],
      [0, 2.15, 0, 0.96],
      [1.15, 1.82, -0.25, 0.74],
      [0.35, 1.72, 0.92, 0.58],
      [-0.45, 1.7, -0.88, 0.56],
    ];
    for (const [cx, cy, cz, r] of canopyOffsets) {
      const lobe = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), canopyMat);
      lobe.position.set(cx, cy, cz);
      lobe.scale.set(1.25, 0.68, 1.15);
      coreGroup.add(lobe);
    }

    scene.add(coreGroup);

    const nodesGroup = new THREE.Group();
    const clickProxies: THREE.Mesh[] = [];
    const nodeEntries: Array<{
      project: ProjectSummary;
      group: THREE.Group;
      beacon: THREE.Mesh;
      ring: THREE.Mesh;
      satellites: THREE.Group;
      basePos: THREE.Vector3;
      curve: THREE.QuadraticBezierCurve3;
      coreMat: THREE.MeshStandardMaterial;
    }> = [];

    const displayList: ProjectSummary[] =
      projectsRef.current.length > 0
        ? projectsRef.current
        : [
            {
              id: 1,
              name: 'EcoTrack',
              description: '',
              monthlyBudget: 50,
              actualSpend: 32,
              percentageConsumed: 64,
              environment: 'production',
              criticality: 'high',
              protectionMode: 'ASSISTED',
              status: 'healthy',
              isDemo: true,
              resourceCount: 3,
              activeResourceCount: 3,
              stoppedResourceCount: 0,
              estimatedSavings: 16.34,
            },
            {
              id: 2,
              name: 'Project Alpha',
              description: '',
              monthlyBudget: 30,
              actualSpend: 39,
              percentageConsumed: 130,
              environment: 'staging',
              criticality: 'medium',
              protectionMode: 'ASSISTED',
              status: 'protected',
              isDemo: true,
              resourceCount: 3,
              activeResourceCount: 1,
              stoppedResourceCount: 2,
              estimatedSavings: 13.5,
            },
            {
              id: 3,
              name: 'Project Beta',
              description: '',
              monthlyBudget: 100,
              actualSpend: 41,
              percentageConsumed: 41,
              environment: 'production',
              criticality: 'production-critical',
              protectionMode: 'MONITOR',
              status: 'healthy',
              isDemo: true,
              resourceCount: 4,
              activeResourceCount: 4,
              stoppedResourceCount: 0,
              estimatedSavings: 16.5,
            },
            {
              id: 4,
              name: 'Project Gamma',
              description: '',
              monthlyBudget: 25,
              actualSpend: 8,
              percentageConsumed: 32,
              environment: 'development',
              criticality: 'low',
              protectionMode: 'AUTONOMOUS',
              status: 'healthy',
              isDemo: true,
              resourceCount: 2,
              activeResourceCount: 2,
              stoppedResourceCount: 0,
              estimatedSavings: 0,
            },
          ];

    const orbitRadius = displayList.length <= 4 ? 6.2 : 7.4;

    displayList.forEach((proj, idx) => {
      const angle = (idx / displayList.length) * Math.PI * 2 + Math.PI / 4;
      const x = Math.cos(angle) * orbitRadius;
      const z = Math.sin(angle) * orbitRadius;
      const y = idx % 2 === 0 ? 0.25 : -0.15;

      const isSelected = selectedIdRef.current === proj.id;
      const statusColorHex = isSelected
        ? STATUS_HEX.active
        : STATUS_HEX[proj.status] ?? STATUS_HEX.healthy;

      const nodeGroup = new THREE.Group();
      nodeGroup.position.set(x, y, z);

      const platBase = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.28, 6), chassisMat);
      nodeGroup.add(platBase);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.055, 10, 6), alloyRimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.14;
      nodeGroup.add(rim);

      const coreMat = new THREE.MeshStandardMaterial({
        color: statusColorHex,
        emissive: statusColorHex,
        emissiveIntensity: isSelected ? 1.8 : 1.15,
        metalness: 0.25,
        roughness: 0.2,
      });
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.56, 0), coreMat);
      crystal.position.y = 0.92;
      nodeGroup.add(crystal);

      const statusRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.88, 0.032, 8, 36),
        coreMat
      );
      statusRing.position.y = 0.92;
      statusRing.rotation.x = Math.PI / 2.4;
      nodeGroup.add(statusRing);

      const satellites = new THREE.Group();
      satellites.position.y = 0.95;
      const satCount = Math.max(1, Math.min(5, proj.resourceCount || 2));
      for (let s = 0; s < satCount; s++) {
        const satAngle = (s / satCount) * Math.PI * 2;
        const satMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.18, 0.18),
          s < (proj.stoppedResourceCount || 0) ? alloyRimMat : coreMat
        );
        satMesh.position.set(
          Math.cos(satAngle) * 1.12,
          Math.sin(satAngle * 2) * 0.14,
          Math.sin(satAngle) * 1.12
        );
        satellites.add(satMesh);
      }
      nodeGroup.add(satellites);

      const proxy = new THREE.Mesh(
        new THREE.CylinderGeometry(1.45, 1.45, 2.2, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      proxy.position.y = 0.85;
      proxy.layers.set(1);
      proxy.userData.projectId = proj.id;
      nodeGroup.add(proxy);
      clickProxies.push(proxy);

      const startPt = new THREE.Vector3(x, y + 0.18, z);
      const midPt = new THREE.Vector3(x * 0.5, 2.15, z * 0.5);
      const endPt = new THREE.Vector3(0, 1.15, 0);
      const curve = new THREE.QuadraticBezierCurve3(startPt, midPt, endPt);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.035, 6, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: statusColorHex,
        transparent: true,
        opacity: 0.42,
      });
      const conduitMesh = new THREE.Mesh(tubeGeo, tubeMat);
      nodesGroup.add(conduitMesh);

      nodesGroup.add(nodeGroup);
      nodeEntries.push({
        project: proj,
        group: nodeGroup,
        beacon: crystal,
        ring: statusRing,
        satellites,
        basePos: new THREE.Vector3(x, y, z),
        curve,
        coreMat,
      });
    });

    scene.add(nodesGroup);

    const packetsPerConduit = 3;
    const totalPackets = nodeEntries.length * packetsPerConduit;
    const packetGeo = new THREE.SphereGeometry(0.085, 8, 8);
    const packetMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });
    const packetInstanced = new THREE.InstancedMesh(packetGeo, packetMat, Math.max(1, totalPackets));
    packetInstanced.frustumCulled = false;
    scene.add(packetInstanced);

    const dustCount = 90;
    const dustGeo = new THREE.OctahedronGeometry(0.04, 0);
    const dustMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
    });
    const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
    const dustBase: Array<{ angle: number; radius: number; y: number; speed: number }> = [];
    for (let i = 0; i < dustCount; i++) {
      dustBase.push({
        angle: (i / dustCount) * Math.PI * 2,
        radius: 3.5 + (i % 11) * 1.1,
        y: -0.5 + ((i * 7) % 10) * 0.55,
        speed: 0.05 + (i % 5) * 0.018,
      });
    }
    dustMesh.frustumCulled = false;
    scene.add(dustMesh);

    const setCameraTargetForPreset = (preset: 'overview' | 'focus' | 'top') => {
      if (preset === 'top') {
        _targetCamPos.set(0, 17.5, 2.2);
        _targetLookAt.set(0, 0.5, 0);
        cameraAnimating = true;
        return;
      }
      if (preset === 'focus' && selectedIdRef.current !== null) {
        const entry = nodeEntries.find((e) => e.project.id === selectedIdRef.current);
        if (entry) {
          const dir = entry.basePos.clone().normalize();
          _targetCamPos.set(
            entry.basePos.x + dir.x * 5.2,
            entry.basePos.y + 3.4,
            entry.basePos.z + dir.z * 5.2
          );
          _targetLookAt.set(entry.basePos.x, entry.basePos.y + 0.8, entry.basePos.z);
          cameraAnimating = true;
          return;
        }
      }
      _targetCamPos.set(0, 8.2, 16.5);
      _targetLookAt.set(0, 0.8, 0);
      cameraAnimating = true;
    };

    triggerCameraLerpRef.current = setCameraTargetForPreset;

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let lastHoverTime = 0;

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const handlePointerMove = (ev: PointerEvent) => {
      if (!interactive) return;
      const now = performance.now();
      if (now - lastHoverTime < 45) return;
      lastHoverTime = now;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickProxies, false);
      if (hits.length > 0) {
        const pid = hits[0].object.userData.projectId as number;
        const found = displayList.find((p) => p.id === pid) || null;
        renderer.domElement.style.cursor = 'pointer';
        setHoveredProject(found);
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredProject(null);
      }
    };

    let downX = 0;
    let downY = 0;
    const handlePointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const handlePointerUp = (ev: PointerEvent) => {
      if (!interactive) return;
      const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (dist > 6) return;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickProxies, false);
      if (hits.length > 0) {
        const pid = hits[0].object.userData.projectId as number;
        const found = displayList.find((p) => p.id === pid);
        if (found && onSelectRef.current) {
          onSelectRef.current(found);
        }
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 300);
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
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 90);
      }
    }

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      innerCore.rotation.y = elapsed * 0.45;
      innerCore.rotation.x = Math.sin(elapsed * 0.35) * 0.22;
      glassShell.rotation.y = -elapsed * 0.22;
      gyroOuter.rotation.z = elapsed * 0.35;
      gyroInner.rotation.z = -elapsed * 0.48;
      coreGroup.position.y = 1.35 + Math.sin(elapsed * 1.1) * 0.12;

      let packetIdx = 0;
      for (let i = 0; i < nodeEntries.length; i++) {
        const entry = nodeEntries[i];
        const isSel = selectedIdRef.current === entry.project.id;
        const targetColor = isSel
          ? STATUS_HEX.active
          : STATUS_HEX[entry.project.status] ?? STATUS_HEX.healthy;
        entry.coreMat.color.setHex(targetColor);
        entry.coreMat.emissive.setHex(targetColor);
        entry.coreMat.emissiveIntensity = isSel ? 1.85 : 1.1;

        entry.group.position.y = entry.basePos.y + Math.sin(elapsed * 1.3 + i * 1.2) * 0.14;
        entry.beacon.rotation.y = elapsed * 0.8 + i;
        entry.ring.rotation.z = -elapsed * 0.65;
        entry.satellites.rotation.y = elapsed * (entry.project.status === 'protected' ? 0.18 : 0.72);

        for (let p = 0; p < packetsPerConduit; p++) {
          const t = (elapsed * 0.28 + p / packetsPerConduit + i * 0.13) % 1;
          entry.curve.getPoint(t, _packetPos);
          _packetMatrix.compose(_packetPos, _packetQuat, _packetScale);
          packetInstanced.setMatrixAt(packetIdx++, _packetMatrix);
        }
      }
      packetInstanced.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < dustCount; i++) {
        const d = dustBase[i];
        const a = d.angle + elapsed * d.speed;
        _packetPos.set(Math.cos(a) * d.radius, d.y + Math.sin(elapsed + i) * 0.15, Math.sin(a) * d.radius);
        _packetMatrix.compose(_packetPos, _packetQuat, _packetScale);
        dustMesh.setMatrixAt(i, _packetMatrix);
      }
      dustMesh.instanceMatrix.needsUpdate = true;

      if (cameraAnimating) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 4.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 4.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 4.5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 4.5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 4.5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 4.5, delta);
        if (
          camera.position.distanceTo(_targetCamPos) < 0.08 &&
          controls.target.distanceTo(_targetLookAt) < 0.08
        ) {
          cameraAnimating = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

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
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      envTexture.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        }
      });
      renderer.dispose();
    };
  }, [projectFingerprint, interactive]);

  const handlePresetClick = (preset: 'overview' | 'focus' | 'top') => {
    setCameraPreset(preset);
    triggerCameraLerpRef.current?.(preset);
  };

  if (webglUnavailable) {
    return (
      <div
        className={`relative w-full ${heightClassName} overflow-hidden rounded-2xl border border-white/10 bg-[#070c1e] p-6 flex flex-col justify-between`}
      >
        <div
          className="absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, rgba(6,182,212,0.22), transparent 55%), radial-gradient(circle at 80% 70%, rgba(139,92,246,0.18), transparent 45%)',
          }}
        />
        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400">
          <span>2D Spatial Fallback Topology</span>
          <span>Click a project node to inspect</span>
        </div>
        <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-4 my-auto">
          {projects.map((p) => (
            <button
              key={p.id}
              onClick={() => onSelectProject?.(p)}
              className={`text-left p-4 rounded-xl border transition-colors ${
                selectedProjectId === p.id
                  ? 'border-cyan-400 bg-cyan-950/50'
                  : 'border-white/10 bg-[#0d142b] hover:border-cyan-500/40'
              }`}
            >
              <div className="text-sm font-semibold text-white">{p.name}</div>
              <div className="mt-1 text-xs font-mono tabular-nums text-slate-300">
                ${(p.actualSpend ?? p.metrics?.actualSpend ?? 0).toFixed(2)} / ${p.monthlyBudget}
              </div>
              <div className="mt-1 text-xs text-slate-400 capitalize">{p.status}</div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full ${heightClassName} overflow-hidden rounded-2xl border border-white/10 bg-[#050814]`}
    >
      <div ref={mountRef} className="w-full h-full" />

      <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-white/10 bg-[#070c1f]/90 px-3.5 py-2 text-xs text-slate-300">
        <span className="font-medium text-white">3D Cloud Topology</span>
        <span className="text-slate-500">·</span>
        <span className="text-blue-400">Blue: Healthy</span>
        <span className="text-cyan-400">Cyan: Selected</span>
        <span className="text-amber-400">Amber: Warning</span>
        <span className="text-red-400">Red: Critical</span>
        <span className="text-violet-400">Violet: Protected</span>
      </div>

      {hoveredProject && (
        <div className="pointer-events-none absolute top-4 right-4 z-10 rounded-xl border border-cyan-500/35 bg-[#090f26]/95 px-4 py-3 text-xs text-slate-200 shadow-lg max-w-[240px]">
          <div className="font-display text-sm font-semibold text-white">{hoveredProject.name}</div>
          <div className="mt-1 flex items-center justify-between gap-4 font-mono tabular-nums">
            <span className="text-slate-400">Spend</span>
            <span className="text-cyan-300">
              ${(hoveredProject.actualSpend ?? hoveredProject.metrics?.actualSpend ?? 0).toFixed(2)} / $
              {hoveredProject.monthlyBudget}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-4">
            <span className="text-slate-400">State</span>
            <span className="capitalize font-medium text-slate-100">{hoveredProject.status}</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400">Click node to focus camera</div>
        </div>
      )}

      {interactive && (
        <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 flex flex-col items-center max-w-[94%]">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="mb-1.5 inline-flex items-center gap-1.5 rounded-t-lg border border-white/10 bg-[#090f24]/95 px-3 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap"
          >
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {dockCollapsed ? 'Show Camera Controls' : 'Hide Controls'}
          </button>

          {!dockCollapsed && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#090f24]/95 p-1.5 shadow-xl">
              <button
                type="button"
                onClick={() => handlePresetClick('overview')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  cameraPreset === 'overview'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                Orbital Overview
              </button>
              <button
                type="button"
                onClick={() => handlePresetClick('focus')}
                disabled={selectedProjectId === null}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                  cameraPreset === 'focus'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                Focus Selected
              </button>
              <button
                type="button"
                onClick={() => handlePresetClick('top')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  cameraPreset === 'top'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Tactical Top-Down
              </button>
              <button
                type="button"
                onClick={() => handlePresetClick('overview')}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset View
              </button>
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 text-[11px] text-slate-400 whitespace-nowrap">
                <Eye className="w-3.5 h-3.5 text-cyan-400" />
                Drag to orbit · Scroll to zoom · Click nodes
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
