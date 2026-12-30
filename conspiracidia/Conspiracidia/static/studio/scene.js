import {CENTER_X, DESK_TOP, RECORDS, IMAGE_TYPES, CONTAINERS, PROPS, bounds, geometry, onDesk, pinned, radians} from './model.js';
import {HEAD, renderRich} from './richtext.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, cls, parent) => {
  const el = document.createElementNS(SVG, tag);
  if (cls) el.setAttribute('class', cls);
  parent?.append(el);
  return el;
};
const div = (cls, parent) => {
  const el = document.createElement('div');
  el.className = cls;
  parent?.append(el);
  return el;
};
const MASTHEAD = 'THE EVENING LEDGER';
const SAG = {curve:.18, dashed:.18, loose:.36, taut:.05, straight:0, arrow:.06};
const PIN_COLORS = ['red', 'blue', 'yellow', 'green', 'white'];
const FAR = 14000;

export const IMAGE_SOURCE = /^\/(?:(?:media|image)\/\d+|static\/[\w-]+\.jpg)$/;

export class Scene {
  constructor(root, {mode, meta, preview}) {
    Object.assign(this, {root, mode, meta, preview});
    this.world = root.querySelector('.world');
    this.items = new Map();
    this.links = new Map();
    this.byNode = new Map();
    this.layers = {};
    for (const name of ['scenery', 'hits', 'items', 'strings', 'pins', 'glows']) {
      this.layers[name] = name === 'hits' || name === 'strings' ? svg('svg', `layer ${name}`, this.world)
        : div(`layer ${name}`, this.world);
    }
    for (const layer of [this.layers.hits, this.layers.strings]) {
      layer.setAttribute('width', 1);
      layer.setAttribute('height', 1);
      layer.setAttribute('aria-hidden', 'true');
    }
  }

  get nodes() { return this.layout.nodes; }
  node(id) { return this.items.get(id)?.node; }
  visible(n) { return this.mode === 'edit' || !n.hidden; }

  imageURL(n) {
    return this.preview?.(n) || (IMAGE_SOURCE.test(n.image || '') ? n.image : null);
  }

  // ---- Room: an endless wall above an endless desk, with the board as the lit centrepiece ----
  room() {
    const room = this.layout.room, g = geometry(room);
    const scenery = this.layers.scenery;
    scenery.replaceChildren();
    const box = (cls, r, parent = scenery) => {
      const el = div(cls, parent);
      Object.assign(el.style, {left:`${r.left}px`, top:`${r.top}px`, width:`${r.right - r.left}px`,
        height:`${r.bottom - r.top}px`});
      return el;
    };
    const wide = {left:CENTER_X - FAR, right:CENTER_X + FAR};
    box('sc-wall', {...wide, top:g.outer.top - FAR, bottom:DESK_TOP});
    box('sc-tint', {...wide, top:g.outer.top - FAR, bottom:DESK_TOP});
    box('sc-spot', {left:g.outer.left - 900, right:g.outer.right + 900, top:g.outer.top - 700, bottom:DESK_TOP + 500});
    box('sc-desk', {...wide, top:DESK_TOP, bottom:DESK_TOP + FAR});
    box('sc-contact', {...wide, top:DESK_TOP - 46, bottom:DESK_TOP + 2});
    const board = box('sc-board', g.outer);
    board.style.setProperty('--frame', `${g.frame}px`);
    const inner = {left:g.frame, top:g.frame, right:g.outer.width - g.frame, bottom:g.outer.height - g.frame};
    box('mat', inner, board);
    box('texture', inner, board);
    if (room.boardColor) box('tone', inner, board).style.background = room.boardColor;
    box('sheen', inner, board);
    for (const [key, value] of Object.entries({wall:room.wall, desk:room.desk, board:room.board, frame:room.frame,
      light:room.light, pin:room.pin, thread:room.thread})) this.world.dataset[key] = value;
    this.world.style.setProperty('--wall-tint', room.wallColor || 'transparent');
    this.world.style.setProperty('--shadow', (room.shadow ?? 60) / 100);
    this.world.style.setProperty('--texture', (room.texture ?? 60) / 100);
    this.root.dataset.light = room.light;
    this.root.dataset.wall = room.wall;
    const level = room.brightness ?? 100;
    const tint = level < 100 ? '12,7,3' : '255,240,210';
    this.root.style.setProperty('--exposure', `rgba(${tint},${Math.abs(level - 100) / 120})`);
  }

  // ---- Items ----
  renderAll() {
    this.layers.items.replaceChildren();
    this.layers.pins.replaceChildren();
    this.items.clear();
    for (const n of this.nodes) this.create(n);
    this.renderLinks();
    this.lights();
  }

  create(n) {
    const el = div('it', this.layers.items);
    el.dataset.id = n.id;
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    const face = div('face', el);
    const pin = div('pin', this.layers.pins);
    pin.dataset.hue = PIN_COLORS[[...n.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % PIN_COLORS.length];
    div('needle', pin);
    const entry = {node:n, el, face, pin, key:''};
    this.items.set(n.id, entry);
    this.dress(n);
    return entry;
  }

  destroy(id) {
    const entry = this.items.get(id);
    if (!entry) return;
    entry.el.remove();
    entry.pin.remove();
    this.items.delete(id);
  }

  // Cheap geometry update, used while dragging.
  place(n) {
    const entry = this.items.get(n.id);
    if (!entry) return;
    const {el, pin} = entry;
    const s = el.style;
    s.left = `${n.x}px`;
    s.top = `${n.y}px`;
    s.width = `${n.w}px`;
    s.height = `${n.h}px`;
    s.setProperty('--r', `${n.rotation}deg`);
    s.setProperty('--tint', n.color);
    s.zIndex = this.nodes.indexOf(n) + 1;
    s.opacity = n.opacity ?? '';
    const [px, py] = this.anchor(n);
    pin.style.left = `${px}px`;
    pin.style.top = `${py}px`;
    const desk = onDesk(n);
    el.classList.toggle('on-desk', desk);
    pin.hidden = !this.visible(n) || !(pinned(n) || this.byNode.has(n.id));
    pin.classList.toggle('dot', !pinned(n));
  }

  // Full visual update after content or style changes.
  dress(n) {
    const entry = this.items.get(n.id);
    if (!entry) return;
    const {el, face} = entry;
    el.className = `it t-${n.type}` + (n.style ? ` s-${n.style}` : '') + (n.hidden ? ' hidden' : '') +
      (n.locked ? ' locked' : '') + (n.type === 'lamp' && n.lit ? ' lit' : '') + (onDesk(n) ? ' on-desk' : '');
    el.hidden = !this.visible(n);
    const [r, g, b] = n.color.slice(1).match(/../g).map(hex => parseInt(hex, 16));
    el.style.setProperty('--ink', r * .3 + g * .59 + b * .11 > 135 ? '#211812' : '#fbf3e1');
    face.style.cssText = '';
    const text = {font:n.font, align:n.align, lineHeight:n.lineHeight, letterSpacing:n.letterSpacing,
      paraSpace:n.paraSpace, list:n.list};
    face.dataset.font = text.font || '';
    face.dataset.list = text.list || '';
    if (text.align) face.style.textAlign = text.align;
    if (text.lineHeight) face.style.lineHeight = text.lineHeight;
    if (text.letterSpacing) face.style.letterSpacing = `${text.letterSpacing}px`;
    if (text.paraSpace) face.style.setProperty('--para', `${text.paraSpace}px`);
    if (n.border) face.style.boxShadow = `inset 0 0 0 ${n.border}px ${n.borderColor || '#1d140d'}`;
    face.replaceChildren();
    if (n.type === 'newspaper') {
      const mast = div('mast', face);
      renderRich(mast, n.title === undefined ? {...n, title:MASTHEAD} : n, HEAD);
    }
    if (IMAGE_TYPES.has(n.type)) {
      const url = this.imageURL(n);
      const holder = div('photo', face);
      if (url) {
        const img = new Image();
        img.decoding = 'async';
        img.loading = 'lazy';
        img.draggable = false;
        img.alt = n.text || '';
        img.src = url;
        if (n.crop) {
          img.style.objectPosition = `${n.crop[0]}% ${n.crop[1]}%`;
          img.style.transform = `scale(${n.crop[2]})`;
          img.style.transformOrigin = `${n.crop[0]}% ${n.crop[1]}%`;
        }
        holder.append(img);
      } else holder.classList.add('empty');
    }
    if (PROPS.has(n.type)) div('art', face);
    const txt = div('txt', face);
    if (RECORDS.has(n.type)) this.record(txt, n);
    else if (CONTAINERS.has(n.type)) {
      div('cover', face);
      renderRich(txt, n);
    } else renderRich(txt, n);
    el.setAttribute('aria-label', this.label(n));
    this.place(n);
  }

  record(txt, n) {
    const meta = this.meta();
    const line = (cls, value) => {
      const el = div(cls, txt);
      el.textContent = value;
      return el;
    };
    if (n.type === 'casefile') {
      line('cat', meta.category || 'Uncategorised');
      line('title', meta.title || 'Untitled theory');
    } else if (n.type === 'classification') line('cat', meta.category || 'Uncategorised');
    else if (n.type === 'identity') {
      line('by', 'Filed by');
      line('who', meta.author);
      line('when', meta.day);
    } else if (n.type === 'report') {
      line('head', 'Investigation report');
      line('when', meta.day);
      renderRich(div('body', txt), {text:meta.body || 'No description yet.'});
    } else if (n.type === 'sources') {
      line('head', 'Sources');
      renderRich(div('body', txt), {text:meta.sources || 'No sources supplied.'});
    }
  }

  recordText(n) {
    const meta = this.meta();
    return {casefile:`${meta.category}\n${meta.title || 'Untitled theory'}`, classification:meta.category,
      identity:`Filed by ${meta.author}\n${meta.day}`, report:`${meta.day}\n\n${meta.body}`,
      sources:meta.sources || 'No sources supplied.'}[n.type] ?? n.text;
  }

  label(n) {
    const names = {casefile:'Case title', report:'Investigation report', identity:'Filed by card',
      sources:'Sources', classification:'Category'};
    const text = (RECORDS.has(n.type) ? this.recordText(n) : n.text || n.title || '').replace(/\s+/g, ' ').trim();
    const kind = names[n.type] || (n.style ? `${n.type} (${n.style})` : n.type);
    return text ? `${kind}: ${text.slice(0, 60)}` : kind;
  }

  anchor(n) {
    if (!pinned(n)) return [n.x, n.y];
    const a = radians(n.rotation);
    // Tape labels are pinned at their left end so the pin never covers the words.
    const [lx, ly] = ['label', 'classification'].includes(n.type) ? [-n.w / 2 + Math.min(26, n.w * .12), 0] : [0, -(n.h / 2 - Math.min(20, n.h * .16))];
    return [n.x + lx * Math.cos(a) - ly * Math.sin(a), n.y + lx * Math.sin(a) + ly * Math.cos(a)];
  }

  // ---- Strings ----
  renderLinks() {
    this.layers.hits.replaceChildren();
    this.layers.strings.replaceChildren();
    for (const old of this.links.values()) old.tag?.remove();
    this.links.clear();
    this.byNode.clear();
    for (const link of this.layout.links) {
      const group = svg('g', 'string', this.layers.strings);
      const shade = svg('path', 'shade', group), glow = svg('path', 'glow', group), line = svg('path', 'line', group);
      const twist = svg('path', 'twist', group), head = svg('path', 'head', group);
      const hit = svg('path', 'hit', this.layers.hits);
      hit.dataset.link = link.id;
      let tag = null;
      if (link.tag && link.why) {
        tag = div('tag', this.layers.pins);
        tag.textContent = link.why;
      }
      this.links.set(link.id, {link, group, shade, glow, line, twist, head, hit, tag});
      for (const end of [link.a, link.b]) {
        if (!this.byNode.has(end)) this.byNode.set(end, new Set());
        this.byNode.get(end).add(link.id);
      }
    }
    for (const n of this.nodes) this.place(n);
    this.drawLinks();
  }

  drawLinks(ids) {
    const targets = ids ? new Set([...ids].flatMap(id => [...(this.byNode.get(id) || [])])) : this.links.keys();
    for (const key of targets) {
      const entry = this.links.get(key);
      if (!entry) continue;
      const {link, group, shade, glow, line, twist, head, hit, tag} = entry;
      const a = this.node(link.a), b = this.node(link.b);
      const show = a && b && this.visible(a) && this.visible(b);
      group.style.display = hit.style.display = show ? '' : 'none';
      if (tag) tag.hidden = !show;
      if (!show) continue;
      const [ax, ay] = this.anchor(a), [bx, by] = this.anchor(b);
      const style = link.style || 'curve';
      const sag = Math.min(style === 'loose' ? 320 : 140, Math.hypot(bx - ax, by - ay) * (SAG[style] ?? .18));
      const mx = (ax + bx) / 2, my = Math.max(ay, by) + sag;
      const d = sag ? `M${ax} ${ay}Q${mx} ${my} ${bx} ${by}` : `M${ax} ${ay}L${bx} ${by}`;
      for (const path of [shade, glow, line, twist, hit]) path.setAttribute('d', d);
      if (link.color) group.style.setProperty('--string', link.color);
      else group.style.removeProperty('--string');
      group.style.setProperty('--weight', link.width || 3);
      group.classList.toggle('dashed', style === 'dashed');
      if (style === 'arrow') {
        const [cx, cy] = sag ? [mx, my] : [ax, ay];
        const angle = Math.atan2(by - cy, bx - cx), size = 26 + (link.width || 3) * 4;
        const tip = this.items.get(link.b) && !pinned(b) ? edgePoint(b, angle) : [bx, by];
        const left = [tip[0] - Math.cos(angle - .45) * size, tip[1] - Math.sin(angle - .45) * size];
        const right = [tip[0] - Math.cos(angle + .45) * size, tip[1] - Math.sin(angle + .45) * size];
        head.setAttribute('d', `M${tip.join(' ')}L${left.join(' ')}L${right.join(' ')}Z`);
      } else head.removeAttribute('d');
      if (tag) {
        tag.style.left = `${(ax + bx) / 2}px`;
        tag.style.top = `${(ay + by) / 2 + sag / 2}px`;
      }
    }
  }

  // ---- Light ----
  lights() {
    const layer = this.layers.glows;
    layer.replaceChildren();
    for (const n of this.nodes) {
      if (n.type !== 'lamp' || !n.lit || !this.visible(n)) continue;
      const reach = 500 + (n.glow ?? 70) * 14;
      const glow = div(`glow ${n.tone === 'cool' ? 'cool' : 'warm'}`, layer);
      Object.assign(glow.style, {left:`${n.x}px`, top:`${n.y + n.h * .32}px`, width:`${reach * 2}px`,
        height:`${reach * 1.5}px`, opacity:.35 + (n.glow ?? 70) / 160});
    }
  }

  setMode(mode) {
    this.mode = mode;
    this.root.dataset.mode = mode;
    for (const n of this.nodes) this.dress(n);
    this.drawLinks();
    this.lights();
  }

  hitTest(target) {
    const item = target.closest?.('.it[data-id]');
    if (item) return {node:this.node(item.dataset.id)};
    const hit = target.closest?.('[data-link]');
    if (hit) return {link:this.links.get(hit.dataset.link)?.link};
    return {};
  }

  visibleBounds() {
    const nodes = this.nodes.filter(n => this.visible(n));
    return nodes.length ? nodes.map(bounds) : [];
  }
}

// Where a straight line from the centre at the given angle leaves an item's rectangle.
function edgePoint(n, angle) {
  const local = angle - radians(n.rotation);
  const dx = Math.cos(local), dy = Math.sin(local);
  const t = Math.min(Math.abs(n.w / 2 / (dx || 1e-9)), Math.abs(n.h / 2 / (dy || 1e-9)));
  return [n.x - Math.cos(angle) * t, n.y - Math.sin(angle) * t];
}
