import {Camera} from './camera.js';
import {Scene} from './scene.js';
import {CONTAINERS, DESK_TOP, IMAGE_TYPES, PROPS, RECORDS, bounds, clamp, extents, geometry, union, rect} from './model.js';
import {renderRich} from './richtext.js';

const $ = (selector, root = document) => root.querySelector(selector);

// One investigation room: camera, rendering, navigation and visitor interactions.
export class Room {
  constructor(root, {layout, meta, mode, preview}) {
    this.root = root;
    this.view = $('.viewport', root);
    this.layout = layout;
    this.scene = new Scene(root, {mode, meta, preview});
    this.scene.layout = layout;
    this.camera = new Camera(this.view, this.scene.world, () => this.cameraChanged());
    this.camera.inset = mode === 'edit' ? {top:16, right:16, bottom:76, left:16} : {top:76, right:16, bottom:76, left:16};
    this.reader = $('.reader', root);
    this.touches = new Map();
    this.gesture = null;
    this.scene.room();
    this.scene.renderAll();
    this.refit();
    if (mode !== 'edit') root.classList.add('no-map');
    this.bind();
    this.minimap();
    this.start(false);
  }

  get mode() { return this.scene.mode; }

  // Recompute navigable bounds; only on load and explicit room changes.
  refit() {
    this.camera.extents = extents(this.layout);
    this.camera.apply();
  }

  // ---- Navigation commands. The board comes first; the desk is a glance away. ----
  boardView(animate = true) {
    const g = geometry(this.layout.room), c = this.camera, i = c.inset;
    const view = rect(g.outer.left - 30, g.outer.top - 30, g.outer.right + 30, DESK_TOP + 150);
    c.frame(view, {pad:12, most:4, animate});
    // On tall, narrow screens a whole landscape board would be tiny: let it fill most of the height
    // and pan sideways instead. Fit board still shows all of it.
    const tall = (c.height - i.top - i.bottom) * .62 / view.height;
    if (tall > c.scale * 1.15) c.lookAt(view.cx, g.outer.cy, Math.min(tall, c.max), animate);
  }
  fitBoard() {
    const g = geometry(this.layout.room);
    this.camera.frame(rect(g.outer.left - 20, g.outer.top - 20, g.outer.right + 20, g.outer.bottom + 20), {pad:16, most:4});
  }
  desk() {
    const g = geometry(this.layout.room);
    this.camera.frame(rect(g.desk.left, DESK_TOP - 140, g.desk.right, g.desk.bottom), {pad:16, most:4});
  }
  overview(animate = true) { this.camera.frame(geometry(this.layout.room).room, {pad:10, most:4, animate}); }
  fit() {
    const boxes = this.scene.visibleBounds();
    if (!boxes.length) return this.boardView();
    this.camera.frame(union(boxes));
  }
  focus(n) { this.camera.frame(bounds(n), {pad:60, most:2}); }
  start(animate = true) { this.boardView(animate); }
  reset() {
    this.closeLoupe();
    this.highlight(null);
    this.boardView();
  }

  cameraChanged() {
    const zoom = $('[data-nav=zoom]', this.root);
    if (zoom) zoom.textContent = `${Math.round(this.camera.scale * 100)}%`;
    this.drawViewport();
    this.editor?.cameraChanged();
    if (this.loupe) this.moveLoupe(this.loupe.at);
  }

  // ---- Input ----
  bind() {
    const view = this.view;
    view.addEventListener('wheel', e => {
      if (e.target.closest('.panel, .reader, input, textarea, select') ||
          (e.target.isContentEditable && !e.ctrlKey)) return;
      e.preventDefault();
      if (this.safari) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.camera.height : 1;
      if (e.shiftKey && !e.ctrlKey) return this.camera.panBy(-(e.deltaY || e.deltaX) * unit, 0);
      const delta = e.deltaY * unit;
      this.camera.zoomAt(Math.exp(clamp(-delta * (e.ctrlKey ? .01 : .0022), -.5, .5)), this.camera.point(e));
    }, {passive:false});
    // Safari reports trackpad pinches as gesture events.
    view.addEventListener('gesturestart', e => { e.preventDefault(); this.safari = e.scale; });
    view.addEventListener('gesturechange', e => {
      e.preventDefault();
      if (!this.safari || this.touches.size) return;
      this.camera.zoomAt(e.scale / this.safari, this.camera.point(e));
      this.safari = e.scale;
    });
    view.addEventListener('gestureend', () => { this.safari = null; });

    view.addEventListener('pointerdown', e => this.down(e));
    view.addEventListener('pointermove', e => this.move(e));
    view.addEventListener('pointerup', e => this.up(e));
    view.addEventListener('pointercancel', e => this.up(e, true));
    view.addEventListener('pointerover', e => {
      if (!this.gesture && !this.editor?.busy()) this.highlight(this.scene.hitTest(e.target).node);
    });
    view.addEventListener('pointerleave', () => { if (!this.gesture) this.highlight(this.editor?.primary()); });
    view.addEventListener('contextmenu', e => { if (this.gesture?.type === 'pan') e.preventDefault(); });

    this.root.addEventListener('keydown', e => this.key(e));
    window.addEventListener('keyup', e => { if (e.code === 'Space') this.space = false; });

    for (const control of this.root.querySelectorAll('[data-nav]')) {
      const action = control.dataset.nav;
      control.addEventListener('click', () => this.navigate(action));
    }
    this.reader?.addEventListener('close', () => this.closeReader());
    $('[data-reader=close]', this.root)?.addEventListener('click', () => this.reader.close());
    for (const step of this.root.querySelectorAll('[data-reader-zoom]')) {
      step.addEventListener('click', () => {
        const body = $('.reader-body', this.reader);
        const size = clamp((parseFloat(body.style.fontSize) || 18) + Number(step.dataset.readerZoom) * 2, 12, 40);
        body.style.fontSize = `${size}px`;
      });
    }
  }

  navigate(action) {
    const c = this.camera;
    ({
      'zoom-in':() => c.zoomAt(1.25, undefined, true), 'zoom-out':() => c.zoomAt(.8, undefined, true),
      zoom:() => c.lookAt(c.center().x, c.center().y, 1), board:() => this.boardView(), 'fit-board':() => this.fitBoard(),
      desk:() => this.desk(), reset:() => this.reset(), fit:() => this.fit(), overview:() => this.overview(),
      index:() => this.showIndex(), map:() => this.root.classList.toggle('no-map'),
      focus:() => this.editor?.focusSelection(),
    })[action]?.();
  }

  down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    if (e.target.closest('a[href], button, input, textarea, select, .panel, .reader, .floatbar')) return;
    if (e.target.isContentEditable) return;
    const p = this.camera.point(e);
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, p);
      if (this.touches.size === 2) {
        this.editor?.cancel();
        this.gesture = {type:'pinch', pinch:this.pinch()};
        return;
      }
      if (this.touches.size > 2) return;
    }
    this.view.focus({preventScroll:true});
    if (this.loupe) {
      this.gesture = {type:'loupe', pointer:e.pointerId, start:p};
      this.view.setPointerCapture(e.pointerId);
      this.moveLoupe(p);
      return;
    }
    const hit = this.scene.hitTest(e.target);
    const pan = e.button === 1 || this.space;
    if (!pan && this.editor?.pointerDown(e, p, hit)) {
      this.gesture = {type:'editor', pointer:e.pointerId};
      this.view.setPointerCapture(e.pointerId);
      return;
    }
    this.gesture = {type:'pan', pointer:e.pointerId, start:p, from:{x:this.camera.x, y:this.camera.y}, hit, moved:false};
    this.view.setPointerCapture(e.pointerId);
  }

  pinch() {
    const [a, b] = this.touches.values();
    return {x:(a.x + b.x) / 2, y:(a.y + b.y) / 2, d:Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))};
  }

  move(e) {
    const p = this.camera.point(e);
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, p);
    const g = this.gesture;
    if (!g) {
      this.editor?.hover(e, p);
      return;
    }
    if (g.type === 'pinch') {
      if (this.touches.size < 2) return;
      const next = this.pinch();
      this.camera.x += next.x - g.pinch.x;
      this.camera.y += next.y - g.pinch.y;
      this.camera.zoomAt(next.d / g.pinch.d, next);
      g.pinch = next;
      return;
    }
    if (e.pointerId !== g.pointer) return;
    if (g.type === 'editor') return this.editor.pointerMove(e, p);
    if (g.type === 'loupe') return this.moveLoupe(p);
    if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) < 5) return;
    g.moved = true;
    this.view.classList.add('panning');
    this.camera.x = g.from.x + p.x - g.start.x;
    this.camera.y = g.from.y + p.y - g.start.y;
    this.camera.apply();
  }

  up(e, cancelled = false) {
    const wasTouch = this.touches.delete(e.pointerId);
    const g = this.gesture;
    if (g?.type === 'pinch') {
      if (this.touches.size < 2) this.gesture = null;
      return;
    }
    if (!g || e.pointerId !== g.pointer) return;
    this.gesture = null;
    this.view.classList.remove('panning');
    if (g.type === 'editor') return this.editor.pointerUp(e, this.camera.point(e), cancelled);
    if (g.type === 'loupe') {
      const p = this.camera.point(e);
      if (Math.hypot(p.x - g.start.x, p.y - g.start.y) < 5) this.closeLoupe();
      return;
    }
    if (g.moved || cancelled || (wasTouch && this.touches.size)) return;
    if (this.editor?.tap(e, g.hit)) return;
    if (g.hit.node) this.act(g.hit.node);
    else if (g.hit.link) this.openLink(g.hit.link);
    else this.highlight(null);
  }

  key(e) {
    if (e.target.closest('input, textarea, select, dialog') || e.target.isContentEditable) return;
    if (e.code === 'Space' && !e.repeat) this.space = true;
    if (this.editor?.keyDown(e)) return;
    const c = this.camera, step = e.shiftKey ? 240 : 80;
    const keys = {
      '+':() => c.zoomAt(1.25, undefined, true), '=':() => c.zoomAt(1.25, undefined, true),
      '-':() => c.zoomAt(.8, undefined, true), '0':() => this.fitBoard(), '1':() => this.boardView(),
      '2':() => this.desk(), '3':() => this.overview(), Home:() => this.reset(),
      ArrowLeft:() => c.panBy(step, 0), ArrowRight:() => c.panBy(-step, 0),
      ArrowUp:() => c.panBy(0, step), ArrowDown:() => c.panBy(0, -step),
      Escape:() => { this.closeLoupe(); this.highlight(null); },
    };
    if (e.ctrlKey || e.metaKey || e.altKey || !keys[e.key]) return;
    if (e.key.startsWith('Arrow') && !this.view.contains(e.target)) return;
    e.preventDefault();
    keys[e.key]();
  }

  // ---- Visitor interactions ----
  act(n) {
    if (n.type === 'lamp') {
      n.lit = !n.lit;
      this.scene.dress(n);
      this.scene.lights();
      return;
    }
    if (n.type === 'lens') return this.openLoupe(n);
    if (PROPS.has(n.type) && !['holder', 'mat', 'shelf'].includes(n.type) && !n.text) {
      this.highlight(n);
      return this.focus(n);
    }
    this.read(n);
  }

  highlight(n) {
    const near = new Set(n ? [n.id] : []);
    for (const {link, group} of this.scene.links.values()) {
      const on = !!n && (link.a === n.id || link.b === n.id);
      if (on) {
        near.add(link.a);
        near.add(link.b);
      }
      group.classList.toggle('on', on);
      group.classList.toggle('faded', !!n && !on && near.size > 1);
    }
    for (const [id, {el}] of this.scene.items) el.classList.toggle('near', !!n && near.size > 1 && near.has(id) && id !== n.id);
  }

  read(n, page = 0) {
    const reader = this.reader;
    if (!reader) return;
    const kinds = {folder:'Folder', notebook:'Notebook', envelope:'Envelope', stack:'Papers', image:'Photograph',
      map:'Map', newspaper:'Newspaper', letter:'Letter', report:'Investigation report', sources:'Sources',
      casefile:'Case file', identity:'Filed by', classification:'Category'};
    $('.reader-kind', reader).textContent = kinds[n.type] || (n.style ? n.style.replace(/-/g, ' ') : n.type);
    const title = $('.reader-title', reader);
    title.textContent = n.type === 'newspaper' ? (n.title ?? 'THE EVENING LEDGER') :
      CONTAINERS.has(n.type) ? n.text || kinds[n.type] : '';
    const figure = $('.reader-figure', reader), img = $('img', figure);
    const url = IMAGE_TYPES.has(n.type) && this.scene.imageURL(n);
    figure.hidden = !url;
    if (url) img.src = url;
    img.alt = n.text || '';
    const body = $('.reader-body', reader);
    const pages = $('.reader-pages', reader);
    pages.hidden = !CONTAINERS.has(n.type);
    reader.dataset.type = n.type;
    if (CONTAINERS.has(n.type)) this.showPage(n, page);
    else if (RECORDS.has(n.type)) {
      body.replaceChildren();
      this.scene.record(body, n);
    } else renderRich(body, n);
    body.dataset.list = n.list || '';
    const links = $('.reader-links', reader);
    links.replaceChildren();
    for (const {link} of this.scene.links.values()) {
      if (link.a !== n.id && link.b !== n.id) continue;
      const other = this.scene.node(link.a === n.id ? link.b : link.a);
      if (!other || !this.scene.visible(other)) continue;
      const follow = document.createElement('button');
      follow.type = 'button';
      follow.textContent = `${this.scene.label(other)}${link.why ? ` — ${link.why}` : ''}`;
      follow.addEventListener('click', () => this.follow(other));
      links.append(follow);
    }
    $('.reader-strings', reader).hidden = !links.childElementCount;
    this.reading = n;
    if (!reader.open) reader.showModal();
    reader.scrollTop = 0;
  }

  showPage(n, index) {
    const reader = this.reader, pages = n.pages || [];
    const body = $('.reader-body', reader);
    index = clamp(index, 0, Math.max(0, pages.length - 1));
    const tabs = $('.reader-tabs', reader);
    tabs.replaceChildren();
    if (n.type === 'folder' || n.type === 'envelope' || n.type === 'stack') {
      pages.forEach((page, i) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.textContent = page.split('\n')[0].trim().slice(0, 40) || `Document ${i + 1}`;
        tab.setAttribute('aria-current', i === index);
        tab.addEventListener('click', () => this.showPage(n, i));
        tabs.append(tab);
      });
    }
    renderRich(body, {text:pages[index] || 'Nothing written here yet.'});
    body.classList.remove('turn');
    void body.offsetWidth;
    body.classList.add('turn');
    $('.reader-count', reader).textContent = pages.length ? `${n.type === 'notebook' ? 'Page' : 'Document'} ${index + 1} of ${pages.length}` : 'Empty';
    const prev = $('[data-reader=prev]', reader), next = $('[data-reader=next]', reader);
    prev.disabled = index <= 0;
    next.disabled = index >= pages.length - 1;
    prev.onclick = () => this.showPage(n, index - 1);
    next.onclick = () => this.showPage(n, index + 1);
  }

  openLink(link) {
    const a = this.scene.node(link.a), b = this.scene.node(link.b);
    if (!a || !b) return;
    this.highlight(a);
    this.camera.frame(union([bounds(a), bounds(b)]), {pad:80, most:1.5});
  }

  follow(n) {
    this.reader.close();
    this.focus(n);
    this.highlight(n);
  }

  closeReader() {
    this.reading = null;
    this.view.focus({preventScroll:true});
  }

  // A real magnifier: a clipped, enlarged copy of the room that follows the pointer.
  openLoupe(lens) {
    this.closeLoupe();
    const loupe = document.createElement('div');
    loupe.className = 'loupe';
    loupe.setAttribute('aria-hidden', 'true');
    const copy = this.scene.world.cloneNode(true);
    copy.classList.remove('glide');
    copy.removeAttribute('id');
    loupe.append(copy);
    this.view.append(loupe);
    const at = this.camera.toScreen(lens.x, lens.y - lens.h * .3);
    this.loupe = {el:loupe, copy, at};
    this.root.classList.add('magnifying');
    this.say('Magnifying glass: move to inspect, tap again or press Escape to put it down.');
    this.moveLoupe(at);
  }

  moveLoupe(p) {
    const {el, copy} = this.loupe;
    this.loupe.at = p;
    const radius = el.offsetWidth / 2, zoom = this.camera.scale * 2.6;
    const w = this.camera.toWorld(p.x, p.y);
    el.style.left = `${p.x - radius}px`;
    el.style.top = `${p.y - radius}px`;
    copy.style.transform = `translate(${radius - w.x * zoom}px,${radius - w.y * zoom}px) scale(${zoom})`;
  }

  closeLoupe() {
    if (!this.loupe) return;
    this.loupe.el.remove();
    this.loupe = null;
    this.root.classList.remove('magnifying');
  }

  say(message) {
    const status = $('.room-status', this.root);
    if (!status) return;
    status.textContent = message;
    clearTimeout(this.saying);
    this.saying = setTimeout(() => { status.textContent = ''; }, 4000);
  }

  showIndex() {
    const dialog = $('.room-index', this.root);
    if (!dialog) return;
    const list = $('.index-list', dialog), filter = $('input', dialog);
    const fill = () => {
      const term = filter.value.trim().toLowerCase();
      list.replaceChildren();
      const groups = [['Case', n => RECORDS.has(n.type)], ['Evidence', n => !RECORDS.has(n.type) && !PROPS.has(n.type)],
        ['Objects', n => PROPS.has(n.type)]];
      for (const [name, test] of groups) {
        const nodes = this.layout.nodes.filter(n => test(n) && this.scene.visible(n) &&
          this.scene.label(n).toLowerCase().includes(term));
        if (!nodes.length) continue;
        const heading = document.createElement('h3');
        heading.textContent = name;
        list.append(heading);
        for (const n of nodes) {
          const entry = document.createElement('button');
          entry.type = 'button';
          entry.textContent = this.scene.label(n);
          entry.addEventListener('click', () => {
            dialog.close();
            this.focus(n);
            this.highlight(n);
            this.editor?.select([n.id]);
          });
          list.append(entry);
        }
      }
      const strings = this.layout.links.filter(l => this.scene.node(l.a) && this.scene.node(l.b) &&
        `${l.why}`.toLowerCase().includes(term));
      if (strings.length) {
        const heading = document.createElement('h3');
        heading.textContent = 'Strings';
        list.append(heading);
        for (const link of strings) {
          const entry = document.createElement('button');
          entry.type = 'button';
          entry.textContent = `${this.scene.label(this.scene.node(link.a))} ↔ ${this.scene.label(this.scene.node(link.b))}` +
            (link.why ? ` — ${link.why}` : '');
          entry.addEventListener('click', () => {
            dialog.close();
            this.openLink(link);
            this.editor?.selectLink(link);
          });
          list.append(entry);
        }
      }
      if (!list.childElementCount) list.textContent = 'Nothing matches.';
    };
    filter.value = '';
    filter.oninput = fill;
    fill();
    dialog.showModal();
  }

  // ---- Minimap ----
  minimap() {
    const map = $('.minimap', this.root);
    if (!map) return;
    this.map = map;
    const drag = e => {
      const box = map.getBoundingClientRect(), r = this.camera.extents;
      const s = Math.max(r.width / box.width, r.height / box.height);
      const ox = (box.width - r.width / s) / 2, oy = (box.height - r.height / s) / 2;
      this.camera.lookAt(r.left + (e.clientX - box.left - ox) * s, r.top + (e.clientY - box.top - oy) * s,
        this.camera.scale, false);
    };
    map.addEventListener('pointerdown', e => {
      map.setPointerCapture(e.pointerId);
      drag(e);
      map.onpointermove = drag;
    });
    map.addEventListener('pointerup', () => { map.onpointermove = null; });
    this.drawMap();
  }

  drawMap() {
    if (!this.map) return;
    const svg = this.map, r = this.camera.extents, g = geometry(this.layout.room);
    svg.setAttribute('viewBox', `${r.left} ${r.top} ${r.width} ${r.height}`);
    const parts = [`<rect class="m-wall" x="${r.left}" y="${r.top}" width="${r.width}" height="${DESK_TOP - r.top}"/>`];
    const add = (cls, b) => parts.push(`<rect class="${cls}" x="${b.left}" y="${b.top}" width="${b.right - b.left}" height="${b.bottom - b.top}"/>`);
    add('m-desk', rect(r.left, DESK_TOP, r.right, r.bottom));
    add('m-board', g.outer);
    for (const n of this.layout.nodes) if (this.scene.visible(n)) add(PROPS.has(n.type) ? 'm-prop' : 'm-item', bounds(n));
    parts.push('<rect class="m-view"/>');
    svg.innerHTML = parts.join('');
    this.drawViewport();
  }

  drawViewport() {
    const view = this.map?.querySelector('.m-view');
    if (!view) return;
    const a = this.camera.toWorld(0, 0), b = this.camera.toWorld(this.camera.width, this.camera.height);
    view.setAttribute('x', a.x);
    view.setAttribute('y', a.y);
    view.setAttribute('width', b.x - a.x);
    view.setAttribute('height', b.y - a.y);
    view.setAttribute('stroke-width', (b.x - a.x) / 90);
  }
}
