import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Maximize2, Minimize2, RotateCcw, Box, Grid3x3 } from 'lucide-react';
import { DstvFile } from '../dstv/types';
import { buildDstv3DModel } from '../dstv/build3D';

interface Viewport3DProps {
  file: DstvFile;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  showGrid: boolean;
  showScribing: boolean;
  showAnnotations: boolean;
}

type ShadingMode = 'shaded' | 'wireframe' | 'xray';
type CameraPreset = 'iso' | 'front' | 'top' | 'bottom' | 'end';

export const Viewport3D: React.FC<Viewport3DProps> = ({
  file,
  isMaximized,
  onToggleMaximize,
  showGrid,
  showScribing,
  showAnnotations,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shading, setShading] = useState<ShadingMode>('shaded');

  // Refs to control camera from toolbar buttons
  const sceneRef = useRef<{
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    center: THREE.Vector3;
    radius: number;
    material: THREE.MeshStandardMaterial;
    edgeMaterial: THREE.LineBasicMaterial;
    gridHelper: THREE.GridHelper | null;
    scribingGroup: THREE.Group;
    hardstampGroup: THREE.Group;
  } | null>(null);

  const applyCameraPreset = (preset: CameraPreset) => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    const { camera, controls, center, radius } = ctx;
    const dist = Math.max(radius * 2.25, 120);

    controls.target.copy(center);
    switch (preset) {
      case 'iso':
        camera.position.set(
          center.x + dist * 0.62,
          center.y + dist * 0.48,
          center.z + dist * 0.72
        );
        camera.up.set(0, 1, 0);
        break;
      case 'front':
        camera.position.set(center.x, center.y, center.z + dist);
        camera.up.set(0, 1, 0);
        break;
      case 'top':
        camera.position.set(center.x, center.y + dist, center.z + 0.01);
        camera.up.set(0, 0, -1);
        break;
      case 'bottom':
        camera.position.set(center.x, center.y - dist, center.z + 0.01);
        camera.up.set(0, 0, 1);
        break;
      case 'end':
        camera.position.set(center.x + dist, center.y + dist * 0.15, center.z);
        camera.up.set(0, 1, 0);
        break;
    }
    camera.lookAt(center);
    controls.update();
  };

  // Update shading mode dynamically
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    const { material, edgeMaterial } = ctx;
    if (shading === 'shaded') {
      material.wireframe = false;
      material.transparent = false;
      material.opacity = 1.0;
      material.depthWrite = true;
      edgeMaterial.opacity = 0.72;
    } else if (shading === 'wireframe') {
      material.wireframe = true;
      material.transparent = true;
      material.opacity = 0.25;
      material.depthWrite = false;
      edgeMaterial.opacity = 0.95;
    } else {
      // xray
      material.wireframe = false;
      material.transparent = true;
      material.opacity = 0.32;
      material.depthWrite = false;
      edgeMaterial.opacity = 0.9;
    }
    material.needsUpdate = true;
    edgeMaterial.needsUpdate = true;
  }, [shading]);

  // Toggle grid, scribing, and hardstamp visibility
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    if (ctx.gridHelper) ctx.gridHelper.visible = showGrid;
    ctx.scribingGroup.visible = showScribing;
    ctx.hardstampGroup.visible = showAnnotations;
  }, [showGrid, showScribing, showAnnotations]);

  // Build Three.js scene
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f4f6fa');

    const width = container.clientWidth || 400;
    const height = container.clientHeight || 300;

    const camera = new THREE.PerspectiveCamera(40, width / height, 1, 500000);
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;

    // Lighting — bright Tekla Structures studio lighting
    const hemi = new THREE.HemisphereLight('#ffffff', '#cbd5e1', 1.15);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.2);
    keyLight.position.set(1, 1.8, 1.4);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#e2e8f0', 0.65);
    fillLight.position.set(-1.5, -0.8, -1.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#bae6fd', 0.35);
    rimLight.position.set(0, 1, -2);
    scene.add(rimLight);

    // Tekla Class-3 structural steel olive-green material with crisp dark edges
    const material = new THREE.MeshStandardMaterial({
      color: '#6b8c4e',
      metalness: 0.18,
      roughness: 0.48,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });

    const edgeMaterial = new THREE.LineBasicMaterial({
      color: '#1e293b',
      transparent: true,
      opacity: 0.78,
    });

    const { group, scribingGroup, hardstampGroup, size, center } = buildDstv3DModel(
      file,
      material,
      edgeMaterial
    );
    scribingGroup.visible = showScribing;
    hardstampGroup.visible = showAnnotations;
    scene.add(group);

    const maxDim = Math.max(size.x, size.y, size.z, 100);
    const radius = Math.hypot(size.x, size.y, size.z) / 2;

    // Subtle Tekla-style floor grid
    const gridSize = Math.ceil((maxDim * 1.8) / 100) * 100;
    const gridDivisions = 24;
    const gridHelper = new THREE.GridHelper(gridSize, gridDivisions, '#94a3b8', '#dce1e8');
    gridHelper.position.set(center.x, -0.5, center.z);
    gridHelper.visible = showGrid;
    scene.add(gridHelper);

    // Coordinate axes at origin (Np = 0,0,0)
    const axesLen = Math.max(maxDim * 0.14, 40);
    const axesHelper = new THREE.AxesHelper(axesLen);
    scene.add(axesHelper);

    sceneRef.current = {
      camera,
      controls,
      center,
      radius,
      material,
      edgeMaterial,
      gridHelper,
      scribingGroup,
      hardstampGroup,
    };

    // Initial isometric fit
    const dist = Math.max(radius * 2.25, 120);
    controls.target.copy(center);
    camera.position.set(
      center.x + dist * 0.62,
      center.y + dist * 0.48,
      center.z + dist * 0.72
    );
    camera.near = Math.max(0.5, maxDim / 2000);
    camera.far = Math.max(50000, maxDim * 40);
    camera.updateProjectionMatrix();
    controls.update();

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      controls.dispose();
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | undefined;
        if (mat && mat !== material && mat !== edgeMaterial) {
          const basic = mat as THREE.MeshBasicMaterial;
          if (basic.map) basic.map.dispose();
          mat.dispose();
        }
      });
      material.dispose();
      edgeMaterial.dispose();
      renderer.dispose();
      sceneRef.current = null;
    };
  }, [file]);

  return (
    <div className="viewport-card">
      <div className="viewport-header">
        <div className="viewport-title-group">
          <span className="viewport-badge badge-3d">3D</span>
          <span className="viewport-title">3D Isometric View</span>
          <span className="viewport-subtitle">
            {file.header.profile} ({file.header.codeProfile})
          </span>
        </div>
        <div className="viewport-controls">
          <div className="btn-group">
            {(['iso', 'front', 'top', 'bottom', 'end'] as CameraPreset[]).map((p) => (
              <button
                key={p}
                className="vp-btn"
                onClick={() => applyCameraPreset(p)}
                title={`Camera: ${p.toUpperCase()}`}
              >
                {p.charAt(0).toUpperCase() + p.slice(1)}
              </button>
            ))}
          </div>
          <div className="btn-group">
            <button
              className={`vp-btn ${shading === 'shaded' ? 'active' : ''}`}
              onClick={() => setShading('shaded')}
              title="Shaded with edges"
            >
              <Box size={13} />
            </button>
            <button
              className={`vp-btn ${shading === 'xray' ? 'active' : ''}`}
              onClick={() => setShading('xray')}
              title="X-Ray translucent"
            >
              X-Ray
            </button>
            <button
              className={`vp-btn ${shading === 'wireframe' ? 'active' : ''}`}
              onClick={() => setShading('wireframe')}
              title="Wireframe"
            >
              <Grid3x3 size={13} />
            </button>
          </div>
          <button
            className="vp-btn"
            onClick={() => applyCameraPreset('iso')}
            title="Reset 3D View"
          >
            <RotateCcw size={13} />
          </button>
          <button
            className="vp-btn"
            onClick={onToggleMaximize}
            title={isMaximized ? 'Restore Quad View' : 'Maximize 3D View'}
          >
            {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>

      <div className="viewport-canvas-wrap" ref={containerRef} />

      <div className="viewport-overlay-bottom-left">
        <span className="axis-pill axis-x">X: Length ({file.header.length.toFixed(1)} mm)</span>
        <span className="axis-pill axis-y">Y: Height ({file.header.profileHeight.toFixed(1)} mm)</span>
        <span className="axis-pill axis-z">
          Z: {file.header.codeProfile === 'B' ? 'Thick' : 'Width'} (
          {(file.header.codeProfile === 'B'
            ? file.header.webThickness || file.header.flangeThickness
            : file.header.flangeWidth
          ).toFixed(1)}{' '}
          mm)
        </span>
      </div>
      <div className="viewport-overlay-bottom-right">
        LMB: Orbit · RMB: Pan · Wheel: Zoom
      </div>
    </div>
  );
};
