// Loads the Blender-built GLB and hands out its pieces by name.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export class Assets {
  constructor() { this.lib = {}; }

  async load(url) {
    const gltf = await new GLTFLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    for (const node of gltf.scene.children) {
      const parts = [];
      node.traverse((o) => {
        if (!o.isMesh) return;
        const g = o.geometry.clone();
        g.applyMatrix4(o.matrixWorld);
        const m = o.material;
        if (m.transparent || m.opacity < 1) { m.transparent = true; m.depthWrite = false; }
        parts.push({ geometry: g, material: m });
      });
      this.lib[node.name] = parts;
    }
    return this;
  }

  parts(name) {
    const p = this.lib[name];
    if (!p) throw new Error(`asset "${name}" missing from lab.glb`);
    return p;
  }

  material(name) {
    for (const parts of Object.values(this.lib)) {
      for (const p of parts) if (p.material.name === name) return p.material;
    }
    return null;
  }

  // One regular object (a Group with one Mesh per material).
  make(name, { shadow = true, receive = true, cloneMaterials = false } = {}) {
    const g = new THREE.Group();
    g.name = name;
    for (const p of this.parts(name)) {
      const m = new THREE.Mesh(p.geometry, cloneMaterials ? p.material.clone() : p.material);
      m.castShadow = shadow && !p.material.transparent;
      m.receiveShadow = receive;
      // Part transforms were baked into the geometry during load. Animate the group.
      m.matrixAutoUpdate = false;
      g.add(m);
    }
    return g;
  }

  // Many copies drawn in one call per material. `matrices` is Matrix4[].
  instanced(name, matrices, { shadow = true, receive = true, materialOverride = null } = {}) {
    const g = new THREE.Group();
    g.name = name + "[]";
    if (!matrices.length) return g;
    for (const p of this.parts(name)) {
      const mat = materialOverride ? materialOverride(p.material) : p.material;
      const im = new THREE.InstancedMesh(p.geometry, mat, matrices.length);
      for (let i = 0; i < matrices.length; i++) im.setMatrixAt(i, matrices[i]);
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = shadow && !mat.transparent;
      im.receiveShadow = receive;
      im.matrixAutoUpdate = false;
      im.computeBoundingSphere();
      im.frustumCulled = true;
      g.add(im);
    }
    return g;
  }
}
