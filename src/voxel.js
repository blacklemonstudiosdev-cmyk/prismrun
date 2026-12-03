// Instanced voxels: the whole blocky world in one draw call.
//
// Every object in this game is a box, so a few hundred of them are drawn as a
// single InstancedMesh: each instance's matrix says where its box sits and how
// big it is, and each instance's colour tints it. One draw call, whatever the
// row count.
//
// There are no lights on purpose. The shading is baked into the geometry as a
// vertex colour per face, so a cube reads as a cube on every device and the
// picture can never come out black because a light went missing.

import * as THREE from 'three';

// BoxGeometry lays its 24 vertices out face by face in this order. These are
// linear-space multipliers: the top catches the most light, the face pointing
// at the camera a little less, the sides and back fall away.
const FACE_SHADE = [
  0.58, // +x  right
  0.58, // -x  left
  1.0, // +y  top
  0.3, // -y  bottom
  0.68, // +z  front, towards the camera
  0.46 // -z  back
];

function shadedBox() {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const vertices = geometry.attributes.position.count;
  const colors = new Float32Array(vertices * 3);

  for (let i = 0; i < vertices; i++) {
    const shade = FACE_SHADE[Math.floor(i / 4)] ?? 1;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export class VoxelBatch {
  /// `capacity` is how many boxes one frame may draw. A box past it is dropped
  /// rather than throwing, so a runaway count costs a missing cube and not the
  /// whole frame.
  constructor(capacity, options = {}) {
    this.capacity = capacity;
    this.count = 0;

    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      fog: true,
      transparent: options.transparent === true,
      opacity: options.opacity ?? 1,
      depthWrite: options.transparent !== true,
      color: options.tint ?? 0xffffff
    });

    this.mesh = new THREE.InstancedMesh(shadedBox(), this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // The batch is rewritten every frame, so the bounding sphere three would
    // have cached from the first frame means nothing.
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    if (options.renderOrder !== undefined) this.mesh.renderOrder = options.renderOrder;

    // instanceColor is created lazily by the first setColorAt, so touch every
    // slot once up front and mark the buffer dynamic.
    const white = new THREE.Color(0xffffff);
    for (let i = 0; i < capacity; i++) this.mesh.setColorAt(i, white);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);

    this._matrix = new THREE.Matrix4();
    this._quaternion = new THREE.Quaternion();
    this._position = new THREE.Vector3();
    this._scale = new THREE.Vector3();
  }

  /// Start a frame. Nothing from the last one survives.
  begin() {
    this.count = 0;
  }

  /// A box centred on (x, y, z). `color` is a THREE.Color, reused rather than
  /// built per box — a new Color per instance is garbage the collector has to
  /// clear sixty times a second.
  add(x, y, z, sx, sy, sz, color) {
    if (this.count >= this.capacity) return;

    const index = this.count++;
    this._position.set(x, y, z);
    this._scale.set(sx, sy, sz);
    this._matrix.compose(this._position, this._quaternion, this._scale);
    this.mesh.setMatrixAt(index, this._matrix);
    this.mesh.setColorAt(index, color);
  }

  /// A box standing on `yBase`, growing upwards — how everything in this game
  /// is placed, since it all sits on the ground.
  addStanding(x, yBase, z, sx, sy, sz, color) {
    this.add(x, yBase + sy / 2, z, sx, sy, sz, color);
  }

  end() {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
