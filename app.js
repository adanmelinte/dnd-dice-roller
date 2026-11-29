import * as THREE from './vendor/three.module.js';
import * as CANNON from './vendor/cannon-es.js';
import { DICE_TYPES, MAX_DICE, SETTLED_ALIGNMENT, COLORS, physicalCount, percentile, createModel, createMesh, readDie } from './dice.js';

const $ = id => document.getElementById(id);
const selection = Object.fromEntries(DICE_TYPES.map(type => [type, type === 20 ? 1 : 0]));
const models = new Map(DICE_TYPES.filter(type => type !== 100).map(type => [type, createModel(type)]));
const HISTORY_KEY = 'rune-roller-history-v1';
let history = [];
let rolling = false;
let renderer;
let scene;
let camera;
let world;
let dice = [];
let rollGroups = [];
let rollElapsed = 0;
let previousTime = 0;
let frameId = null;
let storageAvailable = true;

function notice(message) { $('notice').textContent = message; }

const outlines = {
  4: 'M16 2 30 29 2 29Z M16 2 16 21 2 29 M16 21 30 29',
  6: 'M4 8 16 2 28 8 28 24 16 30 4 24Z M4 8 16 14 28 8 M16 14 16 30',
  8: 'M16 2 30 16 16 30 2 16Z M2 16 16 11 30 16 M16 2 16 11 16 30',
  10: 'M16 2 29 13 24 27 16 30 8 27 3 13Z M16 2 8 19 16 30 24 19 16 2 M3 13 8 19 M29 13 24 19',
  12: 'M16 2 29 11 27 25 16 30 5 25 3 11Z M16 8 23 13 21 22 11 22 9 13Z M16 2 16 8 M29 11 23 13 M27 25 21 22 M5 25 11 22 M3 11 9 13',
  20: 'M16 2 29 10 29 24 16 31 3 24 3 10Z M16 2 9 13 23 13 16 2 M3 10 9 13 3 24 M29 10 23 13 29 24 M9 13 16 31 23 13',
  100: 'M11 3 21 10 21 22 11 29 1 22 1 10Z M11 3 6 13 16 13 11 29 M23 4 31 11 31 23 23 29',
};

for (const type of DICE_TYPES) {
  const option = document.createElement('div');
  option.className = 'dice-option';
  option.id = `option-${type}`;
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'die-add';
  add.setAttribute('aria-label', `Add d${type}`);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 32 34');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', outlines[type]);
  svg.append(path);
  const label = document.createElement('span');
  label.textContent = `d${type}`;
  add.append(svg, label);
  const quantity = document.createElement('span');
  quantity.className = 'quantity';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'die-remove';
  remove.textContent = '−';
  remove.setAttribute('aria-label', `Remove d${type}`);
  add.addEventListener('click', () => {
    if (rolling) return;
    if (physicalCount(selection) + (type === 100 ? 2 : 1) > MAX_DICE) {
      notice(`Up to ${MAX_DICE} physical dice per roll. A d100 uses two dice.`);
      return;
    }
    selection[type]++;
    notice('');
    updateSelection();
  });
  remove.addEventListener('click', () => {
    if (rolling) return;
    selection[type] = Math.max(0, selection[type] - 1);
    notice('');
    updateSelection();
  });
  option.append(add, quantity, remove);
  $('dice-picker').append(option);
}

function updateSelection() {
  for (const type of DICE_TYPES) {
    const option = $(`option-${type}`);
    option.classList.toggle('selected', selection[type] > 0);
    option.querySelector('.quantity').textContent = selection[type];
    option.querySelector('.quantity').hidden = !selection[type];
    option.querySelector('.die-add').disabled = rolling;
    option.querySelector('.die-remove').disabled = rolling || !selection[type];
  }
  const count = physicalCount(selection);
  $('selection-summary').textContent = DICE_TYPES.filter(type => selection[type]).map(type => `${selection[type]} × d${type}`).join(' + ') || 'Select a die to begin.';
  $('table-count').textContent = rolling ? 'DICE IN MOTION' : `${count} ${count === 1 ? 'DIE' : 'DICE'} READY`;
  $('roll-button').disabled = rolling || !count || !renderer;
  $('roll-button').textContent = rolling ? 'Rolling…' : '⟳  Roll dice';
  $('clear-selection').disabled = rolling || !count;
}

function describeRolls(rolls) {
  return rolls.map(roll => `d${roll.type}: ${roll.value}${roll.type === 100 ? ` (${String(roll.parts[0] * 10).padStart(2, '0')} + ${roll.parts[1]})` : ''}`).join(' · ');
}

function renderHistory() {
  $('history-list').replaceChildren();
  $('history-empty').hidden = history.length > 0;
  $('clear-history').disabled = history.length === 0;
  for (const entry of history) {
    const item = document.createElement('li');
    item.className = 'history-roll';
    const detail = document.createElement('div');
    const text = document.createElement('p');
    text.textContent = describeRolls(entry.rolls);
    const time = document.createElement('small');
    time.textContent = new Date(entry.time).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const total = document.createElement('strong');
    total.textContent = entry.total;
    total.setAttribute('aria-label', `Total ${entry.total}`);
    detail.append(text, time);
    item.append(detail, total);
    $('history-list').append(item);
  }
}

function saveHistory() {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); }
  catch { storageAvailable = false; notice('History is available for this session, but this browser could not save it.'); }
}

try {
  const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  if (Array.isArray(saved)) {
    history = saved.slice(0, 50).filter(entry =>
      entry && Number.isFinite(entry.time) && Math.abs(entry.time) <= 8.64e15 &&
      Array.isArray(entry.rolls) && entry.rolls.length > 0 && entry.rolls.length <= MAX_DICE &&
      entry.rolls.every(roll => roll && DICE_TYPES.includes(roll.type) && Number.isInteger(roll.value) && roll.value >= 1 && roll.value <= roll.type &&
        (roll.type !== 100 || (Array.isArray(roll.parts) && roll.parts.length === 2 && roll.parts.every(n => Number.isInteger(n) && n >= 0 && n <= 9) && percentile(...roll.parts) === roll.value))) &&
      entry.total === entry.rolls.reduce((sum, roll) => sum + roll.value, 0));
  }
} catch { storageAvailable = false; }
renderHistory();

$('clear-history').addEventListener('click', () => { history = []; saveHistory(); renderHistory(); });
$('clear-selection').addEventListener('click', () => {
  if (rolling) return;
  DICE_TYPES.forEach(type => { selection[type] = 0; });
  notice('');
  updateSelection();
});

function setupTable() {
  renderer = new THREE.WebGLRenderer({ canvas: $('dice-canvas'), antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 80);
  scene.add(new THREE.HemisphereLight(0xe8dcff, 0x51465e, 3));
  const light = new THREE.DirectionalLight(0xffecd4, 4);
  light.position.set(-5, 12, 7);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  Object.assign(light.shadow.camera, { left: -11, right: 11, top: 10, bottom: -10, near: 0.5, far: 35 });
  light.shadow.bias = -0.001;
  scene.add(light);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 12), new THREE.MeshStandardMaterial({ color: 0x292538, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const border = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(18, 0.12, 12)), new THREE.LineBasicMaterial({ color: 0x5a4b70 }));
  scene.add(border);
  world = new CANNON.World({ gravity: new CANNON.Vec3(0, -22, 0), allowSleep: true });
  world.solver.iterations = 16;
  const material = new CANNON.Material('dice-table');
  world.defaultMaterial = material;
  world.addContactMaterial(new CANNON.ContactMaterial(material, material, { friction: 0.38, restitution: 0.28 }));
  const plane = new CANNON.Body({ mass: 0, material, shape: new CANNON.Plane() });
  plane.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(plane);
  for (const [x, z, sx, sz] of [[-9.4, 0, 0.4, 6.4], [9.4, 0, 0.4, 6.4], [0, -6.4, 9.4, 0.4], [0, 6.4, 9.4, 0.4]]) {
    world.addBody(new CANNON.Body({ mass: 0, material, shape: new CANNON.Box(new CANNON.Vec3(sx, 5, sz)), position: new CANNON.Vec3(x, 5, z) }));
  }
  resizeTable();
  window.addEventListener('resize', resizeTable);
  $('dice-canvas').addEventListener('webglcontextlost', event => {
    event.preventDefault();
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    rolling = false;
    renderer = null;
    updateSelection();
    notice('The 3D graphics context was interrupted. Reload the app to roll again.');
  });
  const preview = makeDie(20, 'standard', 0, 1);
  preview.body.position.set(0, 1.15, 0);
  preview.body.quaternion.setFromEuler(0.3, 0.4, 0.2);
  preview.body.sleep();
  syncDice();
  renderer.render(scene, camera);
}

function resizeTable() {
  if (!renderer) return;
  const width = $('table').clientWidth;
  const height = $('table').clientHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  const distance = Math.max(19, 11 / Math.tan(THREE.MathUtils.degToRad(20)) / camera.aspect);
  camera.position.set(0, distance * 0.85, distance * 0.6);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}

function makeDie(type, mode, index, count) {
  const model = models.get(type);
  const mesh = createMesh(model, mode === 'units' ? '#e6e0ca' : COLORS[type], mode);
  const shape = new CANNON.ConvexPolyhedron({
    vertices: model.vertices.map(v => new CANNON.Vec3(v.x, v.y, v.z)),
    faces: model.faces.map(face => face.indices),
  });
  const body = new CANNON.Body({ mass: 1, shape, material: world.defaultMaterial, linearDamping: 0.2, angularDamping: 0.25, sleepSpeedLimit: 0.18, sleepTimeLimit: 0.65 });
  const columns = Math.min(count, 4);
  const rows = Math.ceil(count / columns);
  body.position.set((index % columns - (columns - 1) / 2) * 2.8, 3.5 + Math.random() * 2, (Math.floor(index / columns) - (rows - 1) / 2) * 2.8);
  body.quaternion.setFromEuler(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2);
  body.velocity.set((Math.random() - 0.5) * 6, -1, (Math.random() - 0.5) * 6);
  body.angularVelocity.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
  scene.add(mesh);
  world.addBody(body);
  const die = { model, mesh, body, mode, nudges: 0, lastNudgeAt: 0 };
  dice.push(die);
  return die;
}

function clearDice() {
  for (const die of dice) {
    world.removeBody(die.body);
    scene.remove(die.mesh);
    die.mesh.traverse(child => {
      if (child.isMesh) {
        child.geometry.dispose();
        child.material.map.dispose();
        child.material.dispose();
      }
    });
  }
  dice = [];
}

function syncDice() {
  for (const die of dice) {
    die.mesh.position.copy(die.body.position);
    die.mesh.quaternion.copy(die.body.quaternion);
  }
}

function finishRoll(success) {
  rolling = false;
  updateSelection();
  if (!success) {
    $('result-total').textContent = '—';
    $('result-detail').textContent = 'Dice did not settle. Please roll again.';
    notice('A die landed cocked or kept moving. This roll was not added to history.');
    return;
  }
  const rolls = rollGroups.map(group => {
    const values = group.dice.map(die => readDie(die.model, die.body.quaternion, die.mode).value);
    return group.type === 100 ? { type: 100, value: percentile(...values), parts: values } : { type: group.type, value: values[0] };
  });
  const total = rolls.reduce((sum, roll) => sum + roll.value, 0);
  $('result-total').textContent = total;
  $('result-detail').textContent = describeRolls(rolls);
  history.unshift({ rolls, total, time: Date.now() });
  history = history.slice(0, 50);
  saveHistory();
  renderHistory();
  if (!storageAvailable) notice('History could not be saved to this device; your rolls remain visible this session.');
}

function animate(time) {
  frameId = null;
  if (!rolling || !renderer || document.hidden) return;
  const delta = Math.min((time - previousTime) / 1000, 0.05);
  previousTime = time;
  rollElapsed += delta;
  world.step(1 / 60, delta, 5);
  syncDice();
  renderer.render(scene, camera);
  const sleeping = dice.every(die => die.body.sleepState === CANNON.Body.SLEEPING);
  if (sleeping) {
    const cocked = dice.filter(die => readDie(die.model, die.body.quaternion, die.mode).up < SETTLED_ALIGNMENT);
    if (!cocked.length) { finishRoll(true); return; }
    for (const die of cocked) {
      if (die.nudges >= 2) { finishRoll(false); return; }
      nudge(die);
    }
  }
  if (rollElapsed > 8) {
    for (const die of dice) {
      if (die.body.sleepState !== CANNON.Body.SLEEPING && die.nudges < 2 && rollElapsed - die.lastNudgeAt >= 4) nudge(die);
    }
  }
  if (rollElapsed > 16) { finishRoll(false); return; }
  frameId = requestAnimationFrame(animate);
}

function nudge(die) {
  die.nudges++;
  die.lastNudgeAt = rollElapsed;
  die.body.wakeUp();
  die.body.velocity.set((Math.random() - 0.5) * 2, 4, (Math.random() - 0.5) * 2);
  die.body.angularVelocity.set(3 + Math.random() * 3, 2, 3);
}

$('roll-button').addEventListener('click', () => {
  if (rolling || !renderer || !physicalCount(selection)) return;
  clearDice();
  notice('');
  rollGroups = [];
  const count = physicalCount(selection);
  for (const type of DICE_TYPES) {
    for (let i = 0; i < selection[type]; i++) {
      const group = { type, dice: [] };
      if (type === 100) {
        group.dice.push(makeDie(10, 'tens', dice.length, count), makeDie(10, 'units', dice.length, count));
      } else group.dice.push(makeDie(type, 'standard', dice.length, count));
      rollGroups.push(group);
    }
  }
  rolling = true;
  rollElapsed = 0;
  previousTime = performance.now();
  $('table-hint').hidden = true;
  $('result-total').textContent = '…';
  $('result-detail').textContent = 'The dice are in motion…';
  updateSelection();
  frameId = requestAnimationFrame(animate);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && frameId !== null) { cancelAnimationFrame(frameId); frameId = null; }
  else if (rolling && frameId === null) { previousTime = performance.now(); frameId = requestAnimationFrame(animate); }
});

try { setupTable(); }
catch {
  renderer = null;
  $('table-hint').textContent = '3D graphics are unavailable.';
  notice('This app needs WebGL 2. Try a current Safari version with WebGL enabled.');
}
updateSelection();

function updateConnection() {
  $('offline-status').textContent = navigator.onLine ? 'TABLETOP, ANYWHERE' : 'YOU’RE OFFLINE';
}
window.addEventListener('online', updateConnection);
window.addEventListener('offline', updateConnection);
updateConnection();

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => { $('install-status').textContent = 'Ready for offline adventures.'; })
    .catch(() => { $('install-status').textContent = 'Offline setup failed. Reconnect and reload to try again.'; });
} else {
  $('install-status').textContent = 'Use HTTPS (or localhost) to enable offline mode.';
}
