import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from './vendor/three.module.js';
import * as CANNON from './vendor/cannon-es.js';
import { createModel, readDie, percentile, physicalCount, MAX_DICE, SETTLED_ALIGNMENT } from './dice.js';

for (const type of [4, 6, 8, 10, 12, 20]) {
  test(`d${type} has closed, convex, outward-facing collision geometry`, () => {
    const model = createModel(type);
    assert.equal(model.faces.length, type);
    assert.deepEqual(model.faces.map(f => f.value).sort((a, b) => a - b), Array.from({ length: type }, (_, i) => i + 1));
    const edges = new Map();
    for (const face of model.faces) {
      const points = face.indices.map(i => model.vertices[i]);
      const normal = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
      assert.ok(normal.dot(face.normal) > 0.999);
      for (const vertex of model.vertices) assert.ok(face.normal.dot(vertex.clone().sub(points[0])) < 1e-5);
      for (const point of points) assert.ok(Math.abs(face.normal.dot(point.clone().sub(points[0]))) < 1e-5);
      face.indices.forEach((a, i) => {
        const b = face.indices[(i + 1) % face.indices.length];
        const key = [a, b].sort((x, y) => x - y).join(',');
        edges.set(key, (edges.get(key) || 0) + 1);
      });
    }
    assert.ok([...edges.values()].every(count => count === 2));
    assert.equal(model.vertices.length - edges.size + model.faces.length, 2);
    const shape = new CANNON.ConvexPolyhedron({ vertices: model.vertices.map(v => new CANNON.Vec3(v.x, v.y, v.z)), faces: model.faces.map(f => f.indices) });
    shape.faceNormals.forEach((normal, i) => assert.ok(model.faces[i].normal.dot(normal) > 0.999));
  });

  test(`d${type} reads every possible settled orientation`, () => {
    const model = createModel(type);
    const candidates = type === 4 ? model.vertices.map((normal, i) => ({ normal: normal.clone().normalize(), value: i + 1 })) : model.faces;
    for (const candidate of candidates) {
      const q = new THREE.Quaternion().setFromUnitVectors(candidate.normal, new THREE.Vector3(0, 1, 0));
      const result = readDie(model, q);
      assert.equal(result.value, candidate.value);
      assert.ok(result.up > 0.999);
    }
  });

  test(`d${type} physically settles on a readable face`, () => {
    const model = createModel(type);
    for (const angle of [0.3, 1.2, 2.7]) {
      const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -22, 0), allowSleep: true });
      world.solver.iterations = 16;
      const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
      floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
      world.addBody(floor);
      const body = new CANNON.Body({
        mass: 1,
        shape: new CANNON.ConvexPolyhedron({ vertices: model.vertices.map(v => new CANNON.Vec3(v.x, v.y, v.z)), faces: model.faces.map(f => f.indices) }),
        position: new CANNON.Vec3(0, 4, 0),
        linearDamping: 0.2, angularDamping: 0.25, sleepSpeedLimit: 0.18, sleepTimeLimit: 0.65,
      });
      body.quaternion.setFromEuler(angle, angle * 2, angle * 0.7);
      body.angularVelocity.set(4, 3, 2);
      world.addBody(body);
      for (let step = 0; step < 960 && body.sleepState !== CANNON.Body.SLEEPING; step++) world.step(1 / 60);
      assert.equal(body.sleepState, CANNON.Body.SLEEPING);
      assert.ok(readDie(model, body.quaternion).up >= SETTLED_ALIGNMENT);
      assert.ok(body.position.y > 0);
    }
  });
}

test('percentile dice cover 1–100 exactly once, including 00 + 0 = 100', () => {
  const results = [];
  for (let tens = 0; tens < 10; tens++) {
    for (let units = 0; units < 10; units++) results.push(percentile(tens, units));
  }
  assert.deepEqual(results.sort((a, b) => a - b), Array.from({ length: 100 }, (_, i) => i + 1));
  assert.equal(percentile(0, 0), 100);
  assert.equal(percentile(9, 9), 99);
  assert.equal(percentile(0, 7), 7);
});

test('percentile faces read zero-based values', () => {
  const model = createModel(100);
  for (const face of model.faces) {
    const q = new THREE.Quaternion().setFromUnitVectors(face.normal, new THREE.Vector3(0, 1, 0));
    assert.equal(readDie(model, q, 'tens').value, face.value - 1);
    assert.equal(readDie(model, q, 'units').value, face.value - 1);
  }
});

test('selection counts percentile pairs toward the mobile dice limit', () => {
  assert.equal(physicalCount({}), 0);
  assert.equal(physicalCount({ 4: 1, 6: 2, 100: 3 }), 9);
  assert.equal(physicalCount({ 100: 6 }), MAX_DICE);
  assert.throws(() => createModel(7), /Unsupported die/);
});

test('an edge-balanced d20 is not accepted as a settled result', () => {
  const model = createModel(20);
  const first = model.faces[0];
  const adjacent = model.faces.find(face => face !== first && face.indices.filter(i => first.indices.includes(i)).length === 2);
  const edgeUp = first.normal.clone().add(adjacent.normal).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(edgeUp, new THREE.Vector3(0, 1, 0));
  const result = readDie(model, q);
  assert.ok(result.up > 0.92);
  assert.ok(result.up < SETTLED_ALIGNMENT);
});
