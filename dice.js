import * as THREE from './vendor/three.module.js';

export const DICE_TYPES = [4, 6, 8, 10, 12, 20, 100];
export const MAX_DICE = 12;
export const SETTLED_ALIGNMENT = 0.98;
export const COLORS = { 4: '#e6b77c', 6: '#87baa7', 8: '#88b9da', 10: '#c59fe8', 12: '#dc92a7', 20: '#af97ed', 100: '#e0c781' };

export function physicalCount(selection) {
  return DICE_TYPES.reduce((sum, type) => sum + (selection[type] || 0) * (type === 100 ? 2 : 1), 0);
}

export function percentile(tens, units) {
  return tens * 10 + units || 100;
}

export function createModel(type) {
  if (type === 100) type = 10;
  const vertices = [];
  const faces = [];
  if (type === 10) {
    const pole = 1.15;
    const h = pole * (1 - Math.cos(Math.PI / 5)) / (1 + Math.cos(Math.PI / 5));
    vertices.push(new THREE.Vector3(0, pole, 0), new THREE.Vector3(0, -pole, 0));
    for (let i = 0; i < 10; i++) {
      const angle = i * Math.PI / 5;
      vertices.push(new THREE.Vector3(Math.cos(angle), i % 2 ? -h : h, Math.sin(angle)));
    }
    for (let i = 0; i < 5; i++) {
      const ring = n => 2 + (n % 10);
      faces.push({ indices: [0, ring(2 * i), ring(2 * i + 1), ring(2 * i + 2)] });
      faces.push({ indices: [1, ring(2 * i + 1), ring(2 * i + 2), ring(2 * i + 3)] });
    }
  } else {
    const geometry = {
      4: () => new THREE.TetrahedronGeometry(1.15),
      6: () => new THREE.BoxGeometry(1.4, 1.4, 1.4).toNonIndexed(),
      8: () => new THREE.OctahedronGeometry(1.15),
      12: () => new THREE.DodecahedronGeometry(1.05),
      20: () => new THREE.IcosahedronGeometry(1.1),
    }[type]?.();
    if (!geometry) throw new Error('Unsupported die');
    const positions = geometry.getAttribute('position');
    const unique = new Map();
    for (let i = 0; i < positions.count; i += 3) {
      const triangle = [];
      for (let j = 0; j < 3; j++) {
        const v = new THREE.Vector3().fromBufferAttribute(positions, i + j);
        const key = v.toArray().map(n => n.toFixed(5)).join(',');
        if (!unique.has(key)) { unique.set(key, vertices.length); vertices.push(v); }
        triangle.push(unique.get(key));
      }
      const [a, b, c] = triangle.map(index => vertices[index]);
      const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const face = faces.find(f => f.normal.dot(normal) > 0.9999);
      if (face) face.indices = [...new Set([...face.indices, ...triangle])];
      else faces.push({ indices: triangle, normal });
    }
    geometry.dispose();
  }
  for (const face of faces) {
    face.center = face.indices.reduce((sum, i) => sum.add(vertices[i]), new THREE.Vector3()).divideScalar(face.indices.length);
    const [a, b, c] = face.indices.map(i => vertices[i]);
    face.normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (face.normal.dot(face.center) < 0) face.normal.negate();
    const u = vertices[face.indices[0]].clone().sub(face.center).normalize();
    const v = face.normal.clone().cross(u);
    face.indices.sort((a, b) => {
      const pa = vertices[a].clone().sub(face.center);
      const pb = vertices[b].clone().sub(face.center);
      return Math.atan2(pa.dot(v), pa.dot(u)) - Math.atan2(pb.dot(v), pb.dot(u));
    });
  }
  let value = 1;
  for (const face of faces) {
    if (face.value) continue;
    face.value = value;
    const opposite = faces.find(f => f.normal.dot(face.normal) < -0.9999);
    if (opposite) opposite.value = type + 1 - value;
    value++;
  }
  return { type, vertices, faces };
}

export function readDie(model, quaternion, mode = 'standard') {
  const q = new THREE.Quaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  if (model.type === 4) {
    const candidates = model.vertices.map((v, i) => ({ value: i + 1, up: v.clone().normalize().applyQuaternion(q).y }));
    return candidates.reduce((best, face) => face.up > best.up ? face : best);
  }
  const candidates = model.faces.map(face => ({
    value: mode === 'standard' ? face.value : face.value - 1,
    up: face.normal.clone().applyQuaternion(q).y,
  }));
  return candidates.reduce((best, face) => face.up > best.up ? face : best);
}

export function createMesh(model, color, mode = 'standard') {
  const group = new THREE.Group();
  for (const face of model.faces) {
    const u = model.vertices[face.indices[0]].clone().sub(face.center).normalize();
    const v = face.normal.clone().cross(u);
    const points = face.indices.map(i => model.vertices[i].clone().sub(face.center));
    const extent = Math.max(...points.flatMap(p => [Math.abs(p.dot(u)), Math.abs(p.dot(v))])) * 1.12;
    const uv = points.map(p => [(p.dot(u) / extent + 1) / 2, (p.dot(v) / extent + 1) / 2]);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#ffffff45';
    ctx.lineWidth = 3;
    ctx.beginPath();
    uv.forEach(([x, y], i) => { if (!i) ctx.moveTo(x * 256, (1 - y) * 256); else ctx.lineTo(x * 256, (1 - y) * 256); });
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#201c30';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 100px Georgia';
    if (model.type === 4) {
      ctx.font = 'bold 54px Georgia';
      uv.forEach(([x, y], i) => {
        ctx.fillText(String(face.indices[i] + 1), (0.5 + (x - 0.5) * 0.6) * 256, (0.5 - (y - 0.5) * 0.6) * 256);
      });
    } else {
      const value = mode === 'standard' ? face.value : face.value - 1;
      const label = mode === 'tens' ? String(value * 10).padStart(2, '0') : String(value);
      ctx.fillText(label, 128, 134);
      if (value === 6 || value === 9) ctx.fillRect(108, 181, 40, 4);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const positions = [];
    const coords = [];
    for (let i = 1; i < face.indices.length - 1; i++) {
      for (const j of [0, i, i + 1]) {
        positions.push(...model.vertices[face.indices[j]].toArray());
        coords.push(...uv[j]);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coords, 2));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: texture, roughness: 0.38, metalness: 0.12 }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
