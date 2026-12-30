import {CATALOG, DESK_TOP, GRID, RECORDS, SIZE_NAMES, TEXT_TYPES, CONTAINERS, applySize, baseOf, bounds, clamp, clampToSurface,
  geometry, makeId, makeNode, surface, union, OUTLINE} from './model.js';

const SETTINGS = 'conspiracidia-studio';
const SURFACE_NOTE = {desk:'Desk accessories stay on the desk.', board:'Evidence stays on the board. Use the desk library for accessories.'};

// Selection, direct manipulation, history and object operations.
export class Editor {
  constructor(room, form) {
    Object.assign(this, {room, form, scene:room.scene, camera:room.camera, layout:room.layout});
    this.sel = new Set();
    this.link = null;
    this.past = [];
    this.future = [];
    this.uploads = new Map();
    this.previews = new Map();
    this.gesture = null;
    this.clip = null;
    this.prefs = {snap:false, guides:true, angles:false, nudge:1};
    try { Object.assign(this.prefs, JSON.parse(localStorage.getItem(SETTINGS) || '{}')); } catch {}
    this.overlay = room.root.querySelector('.handles');
    this.guideLayer = room.root.querySelector('.guides');
    this.marquee = room.root.querySelector('.marquee');
    this.scene.preview = n => this.previews.get(n.id);
    room.editor = this;
    this.listeners = [];
  }

  on(event, fn) { this.listeners.push([event, fn]); }
  emit(event, detail) { for (const [name, fn] of this.listeners) if (name === event) fn(detail); }
  savePrefs() { try { localStorage.setItem(SETTINGS, JSON.stringify(this.prefs)); } catch {} }
  get editing() { return this.room.mode === 'edit'; }
  busy() { return !!this.gesture; }
  nodes() { return [...this.sel].map(id => this.scene.node(id)).filter(Boolean); }
  primary() { return this.sel.size === 1 ? this.nodes()[0] : null; }
  isIdentity = n => n.type === 'identity';

  // ---- History ----
  snapshot() { return {json:JSON.stringify(this.layout), uploads:new Map(this.uploads)}; }
  checkpoint() {
    this.past.push(this.snapshot());
    if (this.past.length > 80) this.past.shift();
    this.future.length = 0;
    this.emit('history');
  }
  undo() { this.restore(this.past, this.future); }
  redo() { this.restore(this.future, this.past); }
  restore(from, to) {
    if (!from.length) return;
    this.emit('before-restore');
    to.push(this.snapshot());
    const state = from.pop();
    this.load(JSON.parse(state.json), state.uploads);
    this.emit('history');
  }

  // Replace the room contents in place so every module keeps the same layout object.
  load(next, uploads = new Map()) {
    const roomChanged = JSON.stringify(next.room) !== JSON.stringify(this.layout.room);
    this.layout.room = next.room;
    this.layout.nodes = next.nodes;
    this.layout.links = next.links;
    this.uploads = uploads;
    for (const url of this.previews.values()) URL.revokeObjectURL(url);
    this.previews.clear();
    for (const [id, file] of uploads) this.previews.set(id, URL.createObjectURL(file));
    if (roomChanged) {
      this.scene.room();
      this.room.refit();
    }
    this.scene.renderAll();
    this.sel = new Set([...this.sel].filter(id => this.scene.node(id)));
    if (this.link && !this.layout.links.includes(this.link)) this.link = this.layout.links.find(l => l.id === this.link.id) || null;
    this.changed({structure:true});
  }

  // Called after every edit. Keeps handles, panels and the minimap in step.
  changed({structure = false, ids = null} = {}) {
    if (structure) this.room.drawMap();
    else if (ids) {
      clearTimeout(this.mapTimer);
      this.mapTimer = setTimeout(() => this.room.drawMap(), 120);
    }
    this.drawHandles();
    this.emit('change', {structure, ids});
  }

  // ---- Selection ----
  expand(n) {
    if (!n.group) return [n.id];
    return this.layout.nodes.filter(other => other.group === n.group).map(other => other.id);
  }

  select(ids, {add = false} = {}) {
    this.emit('before-select');
    if (!add) this.sel.clear();
    for (const id of ids) this.sel.add(id);
    this.link = null;
    this.paintSelection();
  }

  toggle(ids) {
    const all = ids.every(id => this.sel.has(id));
    for (const id of ids) all ? this.sel.delete(id) : this.sel.add(id);
    this.link = null;
    this.paintSelection();
  }

  selectLink(link) {
    this.emit('before-select');
    this.sel.clear();
    this.link = link;
    this.paintSelection();
  }

  clear() { this.select([]); }

  paintSelection() {
    for (const [id, {el}] of this.scene.items) el.classList.toggle('selected', this.sel.has(id));
    for (const {link, group} of this.scene.links.values()) group.classList.toggle('selected', link === this.link);
    this.room.highlight(this.primary());
    this.drawHandles();
    this.emit('select');
  }

  focusSelection() {
    const nodes = this.nodes();
    if (this.link) return this.room.openLink(this.link);
    if (nodes.length) this.camera.frame(union(nodes.map(bounds)), {pad:80, most:2});
  }

  // ---- Handles drawn in screen space so they keep their size at every zoom ----
  cameraChanged() {
    this.drawHandles();
    this.emit('camera');
  }

  drawHandles() {
    const overlay = this.overlay;
    overlay.replaceChildren();
    if (!this.editing) return;
    const nodes = this.nodes();
    const c = this.camera;
    if (nodes.length === 1) {
      const n = nodes[0], at = c.toScreen(n.x, n.y);
      const box = document.createElement('div');
      box.className = 'sel-box' + (n.locked ? ' locked' : '');
      Object.assign(box.style, {left:`${at.x}px`, top:`${at.y}px`, width:`${n.w * c.scale}px`,
        height:`${n.h * c.scale}px`, transform:`translate(-50%,-50%) rotate(${n.rotation}deg)`});
      if (!n.locked) box.append(handle('rotate', 'Rotate (Shift snaps to 15°)'));
      else box.append(Object.assign(document.createElement('span'), {className:'lock-badge', title:'Locked'}));
      const size = document.createElement('span');
      size.className = 'size-tag';
      size.textContent = `${SIZE_NAMES[n.size || 'm']}${surface(n) === 'desk' ? ' · desk' : ''}`;
      box.append(size);
      overlay.append(box);
    } else if (nodes.length > 1) {
      const r = union(nodes.map(bounds)), a = c.toScreen(r.left, r.top), b = c.toScreen(r.right, r.bottom);
      const box = document.createElement('div');
      box.className = 'sel-box multi';
      Object.assign(box.style, {left:`${a.x}px`, top:`${a.y}px`, width:`${b.x - a.x}px`, height:`${b.y - a.y}px`});
      overlay.append(box);
    } else if (this.link) {
      for (const end of ['a', 'b']) {
        const n = this.scene.node(this.link[end]);
        if (!n) continue;
        const [x, y] = this.scene.anchor(n), at = c.toScreen(x, y);
        const h = handle(`end-${end}`, 'Drag onto another item to reconnect');
        h.classList.add('endpoint');
        Object.assign(h.style, {left:`${at.x}px`, top:`${at.y}px`});
        overlay.append(h);
      }
    }
  }

  // ---- Pointer gestures (the room calls these) ----
  pointerDown(e, p, hit) {
    if (!this.editing) return false;
    const h = e.target.closest('[data-handle]');
    const w = this.camera.toWorld(p.x, p.y);
    if (h) {
      const kind = h.dataset.handle;
      if (kind.startsWith('end-')) {
        this.gesture = {type:'endpoint', end:kind.slice(4), p};
        return true;
      }
      const n = this.primary();
      if (!n || n.locked || kind !== 'rotate') return false;
      this.gesture = {type:'rotate', n, start:{...n}, w, p, moved:false};
      return true;
    }
    if (this.connecting) {
      if (!hit.node) return false;
      this.emit('connect-pick', hit.node);
      return true;
    }
    if (hit.node) {
      const ids = this.expand(hit.node);
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        this.toggle(ids);
        return true;
      }
      const fresh = !ids.every(id => this.sel.has(id));
      if (fresh) this.select(ids);
      const movable = this.nodes().filter(n => !n.locked);
      this.gesture = {type:'move', w, p, moved:false, clicked:ids, fresh, node:hit.node, target:e.target,
        origins:new Map(movable.map(n => [n.id, {x:n.x, y:n.y}]))};
      return true;
    }
    if (hit.link) {
      this.selectLink(hit.link);
      return true;
    }
    if (e.shiftKey) {
      this.gesture = {type:'marquee', p, add:true};
      return true;
    }
    return false;
  }

  pointerMove(e, p) {
    const g = this.gesture;
    if (!g) return;
    g.last = {e, p};
    if (!g.moved && Math.hypot(p.x - g.p.x, p.y - g.p.y) < 3) return;
    if (!g.moved) {
      g.moved = true;
      if (['move', 'rotate'].includes(g.type)) {
        this.checkpoint();
        if (g.type === 'move') g.guides = this.guideTargets(g.origins);
      }
    }
    if (g.type === 'move') {
      this.drag(p, e.altKey);
      this.autoPan(p);
    } else if (g.type === 'rotate') this.rotate(g, p, e.shiftKey);
    else if (g.type === 'marquee') this.drawMarquee(g.p, p);
    else if (g.type === 'endpoint') this.emit('endpoint-drag', {end:g.end, p});
  }

  pointerUp(e, p, cancelled) {
    const g = this.gesture;
    this.gesture = null;
    cancelAnimationFrame(this.panLoop);
    this.panLoop = null;
    this.guideLayer.replaceChildren();
    if (!g) return;
    if (g.type === 'marquee') {
      this.marquee.hidden = true;
      if (!cancelled) this.marqueeSelect(g.p, p);
      return;
    }
    if (g.type === 'endpoint') return this.emit('endpoint-drop', {end:g.end, e, cancelled});
    if (!g.moved) {
      if (g.type !== 'move') return;
      // Pointer capture retargets dblclick, so detect a double press on the same item here (works for touch too).
      const now = performance.now();
      if (this.lastTap?.id === g.node.id && now - this.lastTap.at < 450) {
        this.lastTap = null;
        this.select([g.node.id]);
        this.emit('open', {node:g.node, target:g.target});
        return;
      }
      this.lastTap = {id:g.node.id, at:now};
      // A plain click inside a multi-selection narrows it to the clicked item or group.
      if (!g.fresh && this.sel.size > g.clicked.length) this.select(g.clicked);
      return;
    }
    const ids = g.type === 'move' ? [...g.origins.keys()] : [g.n.id];
    for (const id of ids) this.scene.dress(this.scene.node(id));
    this.scene.lights();
    this.changed({ids});
  }

  cancel() {
    if (this.gesture?.moved && this.past.length) this.undo();
    this.gesture = null;
    this.marquee.hidden = true;
    this.guideLayer.replaceChildren();
  }

  tap(e, hit) {
    if (!this.editing) return false;
    if (!hit.node && !hit.link) {
      this.emit('tap-empty');
      this.clear();
    }
    return true;
  }

  hover(e, p) { if (this.connecting) this.emit('connect-hover', p); }

  // ---- Move with snapping, clamping and edge auto-pan ----
  limits(n, x, y) { return clampToSurface(this.layout.room, n, x, y); }

  drag(p, free) {
    const g = this.gesture, w = this.camera.toWorld(p.x, p.y);
    let dx = w.x - g.w.x, dy = w.y - g.w.y;
    const moving = [...g.origins].map(([id, o]) => ({n:this.scene.node(id), o}));
    if (!moving.length) return;
    const box = union(moving.map(({n, o}) => bounds({...n, x:o.x + dx, y:o.y + dy})));
    const lines = [];
    if (!free && this.prefs.guides) {
      const limit = 7 / this.camera.scale;
      const snapAxis = (edges, targets) => {
        let best = null;
        for (const edge of edges) for (const t of targets) {
          const d = t - edge;
          if (Math.abs(d) <= limit && (!best || Math.abs(d) < Math.abs(best.d))) best = {d, at:t};
        }
        return best;
      };
      const sx = snapAxis([box.left, box.cx, box.right], g.guides.x);
      const sy = snapAxis([box.top, box.cy, box.bottom], g.guides.y);
      if (sx) { dx += sx.d; lines.push(['x', sx.at]); }
      if (sy) { dy += sy.d; lines.push(['y', sy.at]); }
    }
    if (!free && this.prefs.snap && !lines.length) {
      const first = moving[0];
      dx = Math.round((first.o.x + dx) / GRID) * GRID - first.o.x;
      dy = Math.round((first.o.y + dy) / GRID) * GRID - first.o.y;
    }
    for (const {n, o} of moving) {
      const want = [Math.round(o.x + dx), Math.round(o.y + dy)];
      [n.x, n.y] = this.limits(n, ...want);
      if (!g.warned && n === g.node && Math.hypot(n.x - want[0], n.y - want[1]) > 120) {
        g.warned = true;
        this.room.say(SURFACE_NOTE[surface(n)]);
      }
      this.scene.place(n);
    }
    this.scene.drawLinks(g.origins.keys());
    this.drawGuides(lines);
    this.drawHandles();
  }

  guideTargets(origins) {
    const x = [], y = [];
    for (const n of this.layout.nodes) {
      if (origins.has(n.id) || !this.scene.visible(n)) continue;
      const b = bounds(n);
      x.push(b.left, b.cx, b.right);
      y.push(b.top, b.cy, b.bottom);
    }
    const g = geometry(this.layout.room);
    x.push(g.board.left, g.board.cx, g.board.right);
    y.push(g.board.top, g.board.bottom, DESK_TOP);
    return {x, y};
  }

  drawGuides(lines) {
    const layer = this.guideLayer;
    layer.replaceChildren();
    for (const [axis, value] of lines) {
      const line = document.createElement('div');
      line.className = `guide ${axis}`;
      const at = this.camera.toScreen(value, value);
      line.style[axis === 'x' ? 'left' : 'top'] = `${axis === 'x' ? at.x : at.y}px`;
      layer.append(line);
    }
  }

  // Pans the camera (never zooms) while an item is held near the viewport edge.
  autoPan(p) {
    const edge = 40, c = this.camera;
    const vx = p.x < edge ? edge - p.x : p.x > c.width - edge ? c.width - edge - p.x : 0;
    const vy = p.y < edge ? edge - p.y : p.y > c.height - edge ? c.height - edge - p.y : 0;
    if (!vx && !vy) {
      cancelAnimationFrame(this.panLoop);
      this.panLoop = null;
      return;
    }
    if (this.panLoop) return;
    const step = () => {
      const g = this.gesture;
      if (!g || g.type !== 'move' || !g.last) return (this.panLoop = null);
      const q = g.last.p;
      const sx = q.x < edge ? edge - q.x : q.x > c.width - edge ? c.width - edge - q.x : 0;
      const sy = q.y < edge ? edge - q.y : q.y > c.height - edge ? c.height - edge - q.y : 0;
      if (!sx && !sy) return (this.panLoop = null);
      c.panBy(clamp(sx * .35, -18, 18), clamp(sy * .35, -18, 18));
      this.drag(q, g.last.e.altKey);
      this.panLoop = requestAnimationFrame(step);
    };
    this.panLoop = requestAnimationFrame(step);
  }

  rotate(g, p, shift) {
    const n = g.n, c = this.camera.toScreen(n.x, n.y);
    const angle = Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(g.p.y - c.y, g.p.x - c.x);
    let deg = g.start.rotation + angle * 180 / Math.PI;
    if (shift || this.prefs.angles) deg = Math.round(deg / 15) * 15;
    n.rotation = ((Math.round(deg) + 540) % 360) - 180;
    this.scene.place(n);
    this.scene.drawLinks([n.id]);
    this.drawHandles();
  }

  drawMarquee(a, b) {
    Object.assign(this.marquee.style, {left:`${Math.min(a.x, b.x)}px`, top:`${Math.min(a.y, b.y)}px`,
      width:`${Math.abs(a.x - b.x)}px`, height:`${Math.abs(a.y - b.y)}px`});
    this.marquee.hidden = false;
  }

  marqueeSelect(a, b) {
    const p = this.camera.toWorld(Math.min(a.x, b.x), Math.min(a.y, b.y));
    const q = this.camera.toWorld(Math.max(a.x, b.x), Math.max(a.y, b.y));
    const ids = this.layout.nodes.filter(n => {
      const r = bounds(n);
      return r.left < q.x && r.right > p.x && r.top < q.y && r.bottom > p.y;
    }).flatMap(n => this.expand(n));
    this.select(ids, {add:true});
  }

  // ---- Object operations ----
  add(spec, at, extra = {}) {
    if (spec.type === 'identity') {
      const card = this.layout.nodes.find(this.isIdentity);
      if (card) {
        this.select([card.id]);
        this.room.focus(card);
        this.room.say('A room has one Filed by card. It has been selected on the desk.');
        return null;
      }
    }
    if (this.layout.nodes.length >= 300) {
      this.room.say('A room holds up to 300 objects. Delete something first.');
      return null;
    }
    const point = at || this.dropPoint(spec);
    const n = makeNode(spec, point.x, point.y, extra);
    for (let i = 0; i < 12 && this.layout.nodes.some(o => Math.abs(o.x - n.x) < 12 && Math.abs(o.y - n.y) < 12); i++) {
      n.x += 36;
      n.y += 30;
    }
    const wanted = [n.x, n.y];
    [n.x, n.y] = this.limits(n, n.x, n.y);
    if (at && Math.hypot(n.x - wanted[0], n.y - wanted[1]) > 120) {
      this.room.say(surface(n) === 'desk' ? `${spec.label} can only go on the desk, so it was placed there.`
        : `${spec.label} belongs on the board, so it was pinned there.`);
    }
    this.checkpoint();
    this.layout.nodes.push(n);
    this.scene.create(n);
    this.scene.lights();
    this.select([n.id]);
    this.changed({structure:true});
    return n;
  }

  // Centre of the view, moved onto the desk for desk objects when the desk is on screen.
  // Centre of the view if it is on the right surface, otherwise the nearest visible point of that surface.
  dropPoint(spec) {
    const center = this.camera.center(), g = geometry(this.layout.room);
    const r = surface(spec) === 'desk' ? g.desk : g.board;
    const a = this.camera.toWorld(0, 0), b = this.camera.toWorld(this.camera.width, this.camera.height);
    const visible = {left:Math.max(r.left, a.x), right:Math.min(r.right, b.x), top:Math.max(r.top, a.y), bottom:Math.min(r.bottom, b.y)};
    if (visible.left >= visible.right || visible.top >= visible.bottom) return {x:r.cx, y:r.cy};
    return {x:clamp(center.x, visible.left, visible.right), y:clamp(center.y, visible.top, visible.bottom)};
  }

  addOutline() {
    const c = this.camera.center();
    this.checkpoint();
    const created = [];
    OUTLINE.forEach((title, i) => {
      const x = c.x + (i % 3 - 1) * 520, y = c.y + Math.floor(i / 3) * 420 - 210;
      const group = makeId('g');
      const label = makeNode(CATALOG.get('label'), x, y - 130, {text:title, group});
      const card = makeNode(CATALOG.get('card'), x, y + 40, {group, rotation:(i % 2 ? 2 : -2)});
      for (const n of [label, card]) {
        [n.x, n.y] = this.limits(n, n.x, n.y);
        this.layout.nodes.push(n);
        this.scene.create(n);
        created.push(n.id);
      }
    });
    this.select(created);
    this.changed({structure:true});
  }

  remove() {
    if (this.link) {
      this.checkpoint();
      this.layout.links.splice(this.layout.links.indexOf(this.link), 1);
      this.link = null;
      this.scene.renderLinks();
      this.paintSelection();
      this.changed({structure:true});
      return;
    }
    const nodes = this.nodes().filter(n => !this.isIdentity(n));
    if (this.nodes().some(this.isIdentity)) this.room.say('The Filed by card stays in the room. Move it anywhere on the desk.');
    if (!nodes.length) return;
    this.checkpoint();
    const gone = new Set(nodes.map(n => n.id));
    this.layout.nodes = this.layout.nodes.filter(n => !gone.has(n.id));
    this.layout.links = this.layout.links.filter(l => !gone.has(l.a) && !gone.has(l.b));
    for (const id of gone) {
      this.scene.destroy(id);
      this.uploads.delete(id);
    }
    this.sel.clear();
    this.scene.renderLinks();
    this.scene.lights();
    this.paintSelection();
    this.changed({structure:true});
  }

  copy() {
    const nodes = this.nodes();
    if (!nodes.length) return false;
    const ids = new Set(nodes.map(n => n.id));
    this.clip = {nodes:structuredClone(nodes), links:structuredClone(this.layout.links.filter(l => ids.has(l.a) && ids.has(l.b))),
      uploads:new Map([...this.uploads].filter(([id]) => ids.has(id)))};
    return true;
  }

  paste(offset = 40) {
    if (!this.clip) return;
    this.checkpoint();
    const map = new Map(), groups = new Map(), created = [];
    for (const source of this.clip.nodes) {
      if (source.type === 'identity') continue;
      const n = structuredClone(source);
      n.id = makeId('n');
      map.set(source.id, n.id);
      n.x += offset;
      n.y += offset;
      if (n.group) {
        if (!groups.has(n.group)) groups.set(n.group, makeId('g'));
        n.group = groups.get(n.group);
      }
      if (this.clip.uploads.has(source.id)) {
        n.image = `upload:${n.id}`;
        this.uploads.set(n.id, this.clip.uploads.get(source.id));
        this.previews.set(n.id, URL.createObjectURL(this.clip.uploads.get(source.id)));
      }
      [n.x, n.y] = this.limits(n, n.x, n.y);
      this.layout.nodes.push(n);
      this.scene.create(n);
      created.push(n.id);
    }
    for (const source of this.clip.links) {
      if (map.has(source.a) && map.has(source.b)) {
        this.layout.links.push({...structuredClone(source), id:makeId('l'), a:map.get(source.a), b:map.get(source.b)});
      }
    }
    this.clip.nodes = this.clip.nodes.map(n => ({...n, x:n.x + offset, y:n.y + offset}));
    this.scene.renderLinks();
    this.scene.lights();
    this.select(created);
    this.changed({structure:true});
  }

  duplicate() {
    const saved = this.clip;
    if (this.copy()) this.paste(40);
    this.clip = saved;
  }

  cut() {
    if (this.copy()) this.remove();
  }

  // Apply a change to every selected item with one history entry.
  update(fn, {dress = true} = {}) {
    const nodes = this.nodes();
    if (!nodes.length) return;
    this.checkpoint();
    for (const n of nodes) {
      fn(n);
      [n.x, n.y] = this.limits(n, n.x, n.y);
      dress ? this.scene.dress(n) : this.scene.place(n);
    }
    this.scene.drawLinks(nodes.map(n => n.id));
    this.scene.lights();
    this.changed({ids:nodes.map(n => n.id)});
  }

  nudge(dx, dy) {
    const step = this.prefs.nudge || 1;
    this.update(n => {
      if (n.locked) return;
      n.x += dx * step;
      n.y += dy * step;
    }, {dress:false});
  }

  order(where) {
    const nodes = this.nodes();
    if (!nodes.length) return;
    this.checkpoint();
    const list = this.layout.nodes, chosen = new Set(nodes);
    if (where === 'front') this.layout.nodes = [...list.filter(n => !chosen.has(n)), ...nodes];
    else if (where === 'back') this.layout.nodes = [...nodes, ...list.filter(n => !chosen.has(n))];
    else {
      const step = where === 'forward' ? 1 : -1;
      const order = step > 0 ? [...list.keys()].reverse() : [...list.keys()];
      for (const i of order) {
        const j = i + step;
        if (chosen.has(list[i]) && j >= 0 && j < list.length && !chosen.has(list[j])) [list[i], list[j]] = [list[j], list[i]];
      }
    }
    for (const n of this.layout.nodes) this.scene.place(n);
    this.changed({ids:nodes.map(n => n.id)});
  }

  group() {
    const nodes = this.nodes();
    if (nodes.length < 2) return;
    const id = makeId('g');
    this.update(n => { n.group = id; }, {dress:false});
  }

  ungroup() { this.update(n => { delete n.group; }, {dress:false}); }

  align(edge) {
    const nodes = this.nodes();
    if (nodes.length < 2) return;
    const all = union(nodes.map(bounds));
    this.update(n => {
      if (n.locked) return;
      const b = bounds(n);
      if (edge === 'left') n.x += all.left - b.left;
      if (edge === 'right') n.x += all.right - b.right;
      if (edge === 'center') n.x += all.cx - b.cx;
      if (edge === 'top') n.y += all.top - b.top;
      if (edge === 'bottom') n.y += all.bottom - b.bottom;
      if (edge === 'middle') n.y += all.cy - b.cy;
    }, {dress:false});
  }

  distribute(axis) {
    const nodes = this.nodes().filter(n => !n.locked);
    if (nodes.length < 3) return;
    const key = axis === 'x' ? 'cx' : 'cy';
    const sorted = nodes.map(n => ({n, b:bounds(n)})).sort((a, b) => a.b[key] - b.b[key]);
    const first = sorted[0].b[key], step = (sorted.at(-1).b[key] - first) / (sorted.length - 1);
    this.update(n => {
      const i = sorted.findIndex(entry => entry.n === n);
      if (i < 0) return;
      n[axis] += first + step * i - sorted[i].b[key];
    }, {dress:false});
  }

  setSize(size) {
    this.update(n => {
      if (n.locked) return;
      applySize(n, size, this.layout.room);
    });
  }

  setImage(n, file) {
    this.uploads.set(n.id, file);
    if (this.previews.has(n.id)) URL.revokeObjectURL(this.previews.get(n.id));
    this.previews.set(n.id, URL.createObjectURL(file));
    n.image = `upload:${n.id}`;
  }

  roomSetting(key, value, {checkpoint = true, structure = true} = {}) {
    if (checkpoint) this.checkpoint();
    const room = this.layout.room;
    if (value === null || value === '') delete room[key];
    else room[key] = value;
    this.scene.room();
    if (['boardW', 'boardH', 'size', 'orient', 'frameW', 'frame'].includes(key)) this.refitRoom(['size', 'orient'].includes(key));
    this.changed(structure ? {structure:true} : {ids:[]});
  }

  // After the board changes size, keep every item on its surface and no larger than the board allows.
  refitRoom(reframe) {
    const room = this.layout.room;
    for (const n of this.layout.nodes) {
      if (surface(n) === 'board' && (n.size || baseOf(n).style === n.style)) applySize(n, n.size || 'm', room);
      [n.x, n.y] = this.limits(n, n.x, n.y);
      this.scene.place(n);
    }
    this.scene.drawLinks();
    this.room.refit();
    if (reframe) this.room.boardView();
  }

  textCapable(n) { return TEXT_TYPES.has(n.type) && !RECORDS.has(n.type); }
  container(n) { return CONTAINERS.has(n.type); }
}

function handle(kind, title) {
  const el = document.createElement('span');
  el.className = `handle h-${kind}`;
  el.dataset.handle = kind;
  el.title = title;
  return el;
}
