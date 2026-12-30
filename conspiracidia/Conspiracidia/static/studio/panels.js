import {BOARD_SIZE_NAMES, CATALOG, FRAME_WIDTHS, IMAGE_TYPES, LIBRARY, PRESETS, RECORDS, SIZE_NAMES, applySize, bounds,
  boardDims, frameWidth, makeId, sizesFor, surface} from './model.js';
import {runsOf, setRuns} from './richtext.js';

const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'value') el.value = value;
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
  return el;
};
const STYLES = new Map();
for (const item of CATALOG.values()) {
  if (!STYLES.has(item.type)) STYLES.set(item.type, []);
  if (!STYLES.get(item.type).some(([style]) => style === item.style)) STYLES.get(item.type).push([item.style, item.label]);
}
const NAMES = {wall:{wood:'Dark wood panels', plaster:'Painted plaster', wallpaper:'Vintage wallpaper', concrete:'Concrete',
  cork:'Cork wall', dark:'Dark investigation wall'},
desk:{walnut:'Dark walnut', oak:'Oak', vintage:'Vintage wood', black:'Black wood', metal:'Industrial metal', aged:'Aged detective desk'},
board:{cork:'Classic cork', darkcork:'Dark cork', vintage:'Vintage cork', black:'Black investigation board', fabric:'Fabric board',
  paper:'Aged paper board', wood:'Dark wooden board'},
frame:{darkwood:'Dark wood', walnut:'Walnut', metal:'Black metal', brass:'Vintage brass', minimal:'Minimal wooden frame', none:'Frameless'},
pin:{red:'Red', brass:'Brass', black:'Black', white:'White', mixed:'Mixed colours'},
thread:{classic:'Red thread', yarn:'Thick wool yarn', fine:'Fine thread'},
light:{warm:'Warm', cold:'Cold', dim:'Dim'}};

// Object library on the left, properties of the selection on the right, and string drawing.
export class Panels {
  constructor(editor, text) {
    Object.assign(this, {editor, text, room:editor.room, scene:editor.scene});
    this.root = editor.room.root;
    this.library = this.root.querySelector('.library-body');
    this.props = this.root.querySelector('.props-body');
    this.picker = this.root.querySelector('input.picker');
    this.pending = this.root.querySelector('.pending-string');
    this.buildLibrary();
    this.root.querySelector('.library-search').addEventListener('input', e => this.filter(e.target.value));
    editor.on('select', () => this.render());
    editor.on('change', ({structure}) => structure ? this.render() : this.refresh());
    editor.on('connect-pick', n => this.pick(n));
    editor.on('connect-hover', p => this.drawPending(this.editor.connecting?.from, p));
    editor.on('endpoint-drag', ({end, p}) => this.drawPending(this.scene.node(this.editor.link[end === 'a' ? 'b' : 'a']), p));
    editor.on('endpoint-drop', ({end, e, cancelled}) => this.reconnect(end, e, cancelled));
    editor.on('tap-empty', () => this.stopConnect());
    this.props.addEventListener('focusin', () => { this.session = false; });
    this.props.addEventListener('change', () => { this.session = false; });
    this.render();
  }

  // ---- Library ----
  buildLibrary() {
    const body = this.library;
    const zones = {board:['Board items', 'Pinned to the investigation board'], desk:['Desk accessories', 'Only placeable on the desk']};
    for (const [zone, [title, note]] of Object.entries(zones)) {
      body.append(h('div', {class:`zone-head zone-${zone}`}, h('h3', {text:title}), h('span', {text:note})));
      for (const group of LIBRARY.filter(g => g.zone === zone)) {
        const tiles = group.items.map(spec => {
          const tile = h('button', {type:'button', class:'tile', title:spec.label, 'data-key':spec.key},
            this.miniature(spec), h('span', {text:spec.label}));
          this.draggable(tile, spec);
          return tile;
        });
        if (group.id === 'case') {
          tiles.push(h('button', {type:'button', class:'tile wide', title:'Adds labelled sections for main theory, evidence, questions, sources, conclusions and alternatives',
            onclick:() => this.editor.addOutline()}, h('span', {class:'mini outline'}), h('span', {text:'Investigation outline template'})));
        }
        body.append(h('details', {class:`shelf zone-${zone}`, open:['notes', 'documents', 'images', 'desk'].includes(group.id)},
          h('summary', {text:group.label}), h('div', {class:'tiles'}, tiles)));
      }
    }
  }

  // Preview tiles reuse the real object styles at a small scale.
  miniature(spec) {
    const box = h('span', {class:'mini', 'aria-hidden':'true'});
    if (spec.type === 'link') {
      const color = spec.color;
      box.innerHTML = `<svg viewBox="0 0 60 40"><path d="M6 10 Q30 ${spec.style === 'taut' ? 14 : spec.style === 'loose' ? 46 : spec.style === 'straight' || spec.style === 'arrow' ? 10 : 32} 54 ${spec.style === 'straight' || spec.style === 'arrow' ? 30 : 10}" fill="none" stroke="${color}" stroke-width="3" ${spec.style === 'dashed' ? 'stroke-dasharray="5 4"' : ''}/>${spec.style === 'arrow' ? `<path d="M54 30l-9-1 4-7z" fill="${color}"/>` : ''}<circle cx="6" cy="10" r="3.5" fill="#c62828"/><circle cx="54" cy="${spec.style === 'straight' || spec.style === 'arrow' ? 30 : 10}" r="3.5" fill="#c62828"/></svg>`;
      return box;
    }
    const k = Math.min(56 / spec.w, 44 / spec.h);
    const item = h('div', {class:`it t-${spec.type} s-${spec.style}` + (spec.lit ? ' lit' : '')});
    Object.assign(item.style, {width:`${spec.w}px`, height:`${spec.h}px`, transform:`translate(-50%,-50%) scale(${k})`});
    item.style.setProperty('--tint', spec.color);
    item.style.setProperty('--r', '0deg');
    const face = h('div', {class:'face'});
    if (IMAGE_TYPES.has(spec.type)) face.append(h('div', {class:'photo empty'}));
    face.append(h('div', {class:'art'}), h('div', {class:'cover'}), h('div', {class:'txt'}));
    item.append(face);
    box.append(item);
    return box;
  }

  filter(term) {
    term = term.trim().toLowerCase();
    for (const shelf of this.library.querySelectorAll('.shelf')) {
      let any = false;
      for (const tile of shelf.querySelectorAll('.tile')) {
        const show = !term || tile.textContent.toLowerCase().includes(term);
        tile.hidden = !show;
        any ||= show;
      }
      shelf.hidden = !any;
      if (term && any) shelf.open = true;
    }
  }

  // Click adds at the centre of the view; dragging places the object where it is dropped.
  draggable(tile, spec) {
    tile.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const start = {x:e.clientX, y:e.clientY};
      let ghost = null;
      const move = ev => {
        if (!ghost && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
        if (spec.type === 'link') return;
        if (!ghost) {
          ghost = tile.querySelector('.mini').cloneNode(true);
          ghost.className = 'mini drag-ghost';
          document.body.append(ghost);
          tile.setPointerCapture(ev.pointerId);
        }
        ghost.style.left = `${ev.clientX}px`;
        ghost.style.top = `${ev.clientY}px`;
      };
      const up = ev => {
        tile.removeEventListener('pointermove', move);
        tile.removeEventListener('pointerup', up);
        tile.removeEventListener('pointercancel', up);
        if (!ghost) return ev.type === 'pointerup' && this.create(spec);
        ghost.remove();
        const box = this.room.view.getBoundingClientRect();
        if (ev.type !== 'pointerup' || ev.clientX < box.left || ev.clientX > box.right ||
            ev.clientY < box.top || ev.clientY > box.bottom) return;
        this.create(spec, this.room.camera.toWorld(ev.clientX - box.left, ev.clientY - box.top));
      };
      tile.addEventListener('pointermove', move);
      tile.addEventListener('pointerup', up);
      tile.addEventListener('pointercancel', up);
    });
    tile.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.create(spec);
      }
    });
  }

  create(spec, at) {
    if (spec.type === 'link') return this.startConnect({style:spec.style, color:spec.color});
    if (spec.upload) return this.upload(file => this.editor.add(spec, at) && this.attach(file));
    const n = this.editor.add(spec, at);
    if (n && this.editor.textCapable(n) && !['marker'].includes(n.type) && !this.editor.container(n)) this.text.open(n);
    this.root.classList.remove('show-library');
  }

  attach(file) {
    const n = this.editor.primary();
    if (!n) return;
    this.editor.setImage(n, file);
    this.scene.dress(n);
    this.editor.changed({ids:[n.id]});
    this.render();
    // Fit the frame to the picture's own proportions at the chosen size.
    createImageBitmap(file).then(bitmap => {
      const aspect = bitmap.width / bitmap.height;
      bitmap.close?.();
      if (!aspect || !this.scene.node(n.id)) return;
      n.h = Math.round(n.w / aspect);
      applySize(n, n.size || 'm', this.editor.layout.room);
      [n.x, n.y] = this.editor.limits(n, n.x, n.y);
      this.scene.dress(n);
      this.scene.drawLinks([n.id]);
      this.editor.changed({ids:[n.id]});
    }).catch(() => {});
  }

  upload(done) {
    this.picker.value = '';
    this.picker.onchange = () => {
      const file = this.picker.files[0];
      if (!file) return;
      if (!['image/jpeg', 'image/png'].includes(file.type) || !file.size || file.size > 4 * 1024 * 1024) {
        this.room.say('Choose a JPEG or PNG up to 4 MB.');
        return;
      }
      done(file);
    };
    this.picker.click();
  }

  // ---- Strings ----
  startConnect(style, from = null) {
    this.text.close();
    this.editor.connecting = {...style, from};
    this.root.classList.add('connecting');
    this.room.say(from ? 'Click the item to connect it to. Press Escape to cancel.' :
      'Click the first item, then the item to connect it to. Press Escape to cancel.');
  }

  stopConnect() {
    if (!this.editor.connecting) return;
    this.editor.connecting = null;
    this.root.classList.remove('connecting');
    this.pending.hidden = true;
    for (const {el} of this.scene.items.values()) el.classList.remove('picked');
  }

  pick(n) {
    const c = this.editor.connecting;
    if (!c.from) {
      c.from = n;
      this.scene.items.get(n.id).el.classList.add('picked');
      this.room.say('Now click the item to connect it to.');
      return;
    }
    if (n === c.from) return;
    const existing = this.editor.layout.links.find(l => (l.a === c.from.id && l.b === n.id) || (l.a === n.id && l.b === c.from.id));
    const style = {...c};
    this.stopConnect();
    if (existing) {
      this.editor.selectLink(existing);
      this.room.say('These items are already connected. The string is selected.');
      return;
    }
    if (this.editor.layout.links.length >= 500) return this.room.say('A room holds up to 500 strings.');
    this.editor.checkpoint();
    const link = {id:makeId('l'), a:style.from.id, b:n.id, why:''};
    if (style.color && style.color !== '#a11119') link.color = style.color;
    if (style.style && style.style !== 'curve') link.style = style.style;
    this.editor.layout.links.push(link);
    this.scene.renderLinks();
    this.editor.selectLink(link);
    this.editor.changed({structure:true});
    this.room.say('Connected. Add a label or change the style on the right.');
    this.props.querySelector('textarea')?.focus();
  }

  drawPending(from, p) {
    if (!from) return (this.pending.hidden = true);
    const [x, y] = this.scene.anchor(from), a = this.room.camera.toScreen(x, y);
    const length = Math.hypot(p.x - a.x, p.y - a.y), angle = Math.atan2(p.y - a.y, p.x - a.x);
    Object.assign(this.pending.style, {left:`${a.x}px`, top:`${a.y}px`, width:`${length}px`,
      transform:`rotate(${angle}rad)`});
    this.pending.hidden = false;
  }

  reconnect(end, e, cancelled) {
    this.pending.hidden = true;
    const link = this.editor.link;
    if (cancelled || !link) return;
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.it[data-id]');
    const n = target && this.scene.node(target.dataset.id);
    const other = link[end === 'a' ? 'b' : 'a'];
    if (!n || n.id === other || n.id === link[end]) return;
    if (this.editor.layout.links.some(l => l !== link && ((l.a === other && l.b === n.id) || (l.b === other && l.a === n.id)))) {
      return this.room.say('Those items are already connected.');
    }
    this.editor.checkpoint();
    link[end] = n.id;
    this.scene.renderLinks();
    this.editor.paintSelection();
    this.editor.changed({structure:true});
  }

  // ---- Properties ----
  // One history step per focused field, however many keystrokes it takes.
  begin() {
    if (this.session) return;
    this.editor.checkpoint();
    this.session = true;
  }

  setNode(fn, {dress = true} = {}) {
    const nodes = this.editor.nodes();
    if (!nodes.length) return;
    this.begin();
    for (const n of nodes) {
      fn(n);
      [n.x, n.y] = this.editor.limits(n, n.x, n.y);
      dress ? this.scene.dress(n) : this.scene.place(n);
    }
    this.scene.drawLinks(nodes.map(n => n.id));
    this.scene.lights();
    this.internal = true;
    this.editor.changed({ids:nodes.map(n => n.id)});
    this.internal = false;
  }

  setLink(fn) {
    if (!this.editor.link) return;
    this.begin();
    fn(this.editor.link);
    this.scene.renderLinks();
    this.editor.paintSelection();
    this.internal = true;
    this.editor.changed({ids:[]});
    this.internal = false;
  }

  // Update field values in place without rebuilding, so focus and typing are kept.
  refresh() {
    if (this.internal) return;
    const n = this.editor.primary();
    if (!n) return;
    for (const input of this.props.querySelectorAll('[data-field]')) {
      if (input === document.activeElement) continue;
      const value = n[input.dataset.field];
      if (input.type === 'checkbox') input.checked = !!value;
      else if (value !== undefined) input.value = typeof value === 'number' ? Math.round(value * 100) / 100 : value;
    }
  }

  render() {
    const body = this.props;
    body.replaceChildren();
    const nodes = this.editor.nodes();
    this.root.querySelector('.props-title').textContent = this.editor.link ? 'String' :
      nodes.length > 1 ? `${nodes.length} items` : nodes.length ? this.scene.label(nodes[0]).split(':')[0] : 'Board';
    if (this.editor.link) body.append(...this.linkPanel(this.editor.link));
    else if (nodes.length > 1) body.append(...this.multiPanel(nodes));
    else if (nodes.length) body.append(...this.nodePanel(nodes[0]));
    else body.append(...this.roomPanel());
  }

  section(title, ...rows) {
    return h('section', {class:'prop-section'}, h('h3', {text:title}), ...rows);
  }

  row(label, ...controls) {
    return h('label', {class:'prop-row'}, h('span', {text:label}), ...controls);
  }

  number(field, {min, max, step = 1, scale = 1, set}) {
    const n = this.editor.primary();
    const input = h('input', {type:'number', min, max, step, 'data-field':scale === 1 ? field : null,
      value:Math.round((n[field] ?? 0) * scale * 100) / 100});
    input.addEventListener('input', () => {
      const value = Number(input.value);
      if (input.value === '' || Number.isNaN(value)) return;
      const clamped = Math.min(max, Math.max(min, value)) / scale;
      this.setNode(node => (set ? set(node, clamped) : (node[field] = clamped)), {dress:false});
    });
    return input;
  }

  slider(value, {min, max, step = 1, onchange, label}) {
    const input = h('input', {type:'range', min, max, step, value, 'aria-label':label});
    const out = h('output', {text:value});
    input.addEventListener('input', () => {
      out.textContent = input.value;
      onchange(Number(input.value));
    });
    return [input, out];
  }

  choice(options, value, onchange, label) {
    const select = h('select', {'aria-label':label},
      ...Object.entries(options).map(([key, name]) => h('option', {value:key, text:name, selected:key === value})));
    select.addEventListener('change', () => onchange(select.value));
    return select;
  }

  check(label, value, onchange, title) {
    const input = h('input', {type:'checkbox', checked:!!value});
    input.addEventListener('change', () => onchange(input.checked));
    return h('label', {class:'prop-check', title}, input, h('span', {text:label}));
  }

  color(value, onchange, label) {
    const input = h('input', {type:'color', value:value || '#000000', 'aria-label':label});
    input.addEventListener('input', () => onchange(input.value));
    return input;
  }

  actions(...buttons) {
    return h('div', {class:'prop-actions'}, ...buttons.map(([text, run, extra = {}]) =>
      h('button', {type:'button', text, onclick:run, ...extra})));
  }

  sizePicker(nodes) {
    const sizes = sizesFor(nodes[0]).filter(key => nodes.every(n => sizesFor(n).includes(key)));
    const current = new Set(nodes.map(n => n.size || 'm'));
    return h('div', {class:'segmented', role:'group', 'aria-label':'Size'}, ...sizes.map(key =>
      h('button', {type:'button', text:SIZE_NAMES[key], 'aria-pressed':String(current.size === 1 && current.has(key)),
        onclick:() => { this.editor.setSize(key); this.render(); }})));
  }

  nodePanel(n) {
    const e = this.editor, parts = [];
    const styles = STYLES.get(n.type) || [];
    const picture = IMAGE_TYPES.has(n.type);
    if (RECORDS.has(n.type)) {
      parts.push(this.section('Case information',
        h('p', {class:'prop-note', text:n.type === 'identity' ? 'Shows the theory author. It stays on the desk and cannot be deleted.' :
          'Filled from the case details, so it always matches the published theory.'}),
        this.actions(['Edit case details', () => e.emit('case-details')])));
    }
    if (picture) parts.push(this.imageSection(n));
    if (n.type === 'newspaper') {
      const input = h('input', {type:'text', maxlength:120, value:n.title ?? 'THE EVENING LEDGER'});
      input.addEventListener('input', () => this.setNode(node => { node.title = input.value; delete node.titleRuns; }));
      parts.push(this.section('Headline', input));
    }
    if (n.type === 'marker' || e.container(n)) {
      const input = h('input', {type:'text', maxlength:n.type === 'marker' ? 4 : 80, value:n.text});
      input.addEventListener('input', () => this.setNode(node => { node.text = input.value; delete node.runs; }));
      parts.push(this.section(n.type === 'marker' ? 'Marker number' : 'Name on the cover', input));
    }
    if (e.textCapable(n) && n.type !== 'marker' && !e.container(n) && !picture) parts.push(this.textSection(n));
    if (e.container(n)) parts.push(this.pagesSection(n));
    parts.push(this.section(picture ? 'Frame and size' : 'Look',
      styles.length > 1 ? this.row(picture ? 'Frame' : 'Style', this.choice(Object.fromEntries(styles), n.style,
        value => this.setNode(node => { node.style = value; }), picture ? 'Frame' : 'Style')) : null,
      this.row('Color', this.color(n.color, value => this.setNode(node => { node.color = value; }), 'Item color')),
      h('div', {class:'prop-row'}, h('span', {text:'Size'}), this.sizePicker([n])),
      this.row('Rotation', ...this.slider(n.rotation, {min:-180, max:180, label:'Rotation',
        onchange:v => this.setNode(node => { node.rotation = v; }, {dress:false})}),
        h('button', {type:'button', text:'0°', title:'Straighten', onclick:() => { this.setNode(node => { node.rotation = 0; }, {dress:false}); this.render(); }})),
      h('p', {class:'prop-note', text:surface(n) === 'desk' ? 'Desk accessory: it can only sit on the desk.' :
        'Pinned to the board. Drag it anywhere on the board.'})));
    if (n.type === 'lamp') {
      parts.push(this.section('Lamp',
        this.check('Switched on', n.lit, value => this.setNode(node => { node.lit = value; })),
        this.row('Brightness', ...this.slider(n.glow ?? 70, {min:0, max:100, label:'Lamp brightness',
          onchange:v => this.setNode(node => { node.glow = v; })})),
        this.row('Light', this.choice({warm:'Warm', cool:'Cool'}, n.tone || 'warm', v => this.setNode(node => { node.tone = v; }), 'Light tone'))));
    }
    parts.push(this.section('Layer',
      this.actions(['To front', () => e.order('front'), {title:'Bring to front (Ctrl+])'}],
        ['Forward', () => e.order('forward'), {title:'Bring forward (])'}],
        ['Backward', () => e.order('backward'), {title:'Send backward ([)'}],
        ['To back', () => e.order('back'), {title:'Send to back (Ctrl+[)'}])));
    parts.push(this.section('Actions',
      this.actions(['Duplicate', () => e.duplicate(), {title:'Ctrl+D', disabled:e.isIdentity(n)}],
        ['Connect…', () => this.startConnect({style:'curve'}, n), {title:'Tie a string to another item'}],
        ['Delete', () => e.remove(), {class:'danger', title:'Delete', disabled:e.isIdentity(n)}]),
      h('div', {class:'grid2'},
        this.check('Locked', n.locked, value => this.setNode(node => { value ? node.locked = true : delete node.locked; })),
        e.isIdentity(n) ? null : this.check('Hidden from visitors', n.hidden,
          value => this.setNode(node => { value ? node.hidden = true : delete node.hidden; })))));
    const links = this.editor.layout.links.filter(l => l.a === n.id || l.b === n.id);
    if (links.length) {
      parts.push(this.section('Strings', ...links.map(link => {
        const other = this.scene.node(link.a === n.id ? link.b : link.a);
        return h('button', {type:'button', class:'link-row', text:`↔ ${other ? this.scene.label(other) : '?'}${link.why ? ` — ${link.why}` : ''}`,
          onclick:() => e.selectLink(link)});
      })));
    }
    parts.push(h('details', {class:'prop-more'}, h('summary', {text:'More appearance options'}),
      this.row('Opacity', ...this.slider(Math.round((n.opacity ?? 1) * 100), {min:10, max:100, label:'Opacity',
        onchange:v => this.setNode(node => { v >= 100 ? delete node.opacity : node.opacity = v / 100; })})),
      this.row('Border', ...this.slider(n.border ?? 0, {min:0, max:40, label:'Border width',
        onchange:v => this.setNode(node => { v ? node.border = v : delete node.border; })})),
      this.row('Border color', this.color(n.borderColor || '#1d140d', value => this.setNode(node => { node.borderColor = value; }), 'Border color'))));
    return parts;
  }

  imageSection(n) {
    const crop = n.crop || [50, 50, 1];
    const setCrop = (i, v) => this.setNode(node => {
      const next = [...(node.crop || [50, 50, 1])];
      next[i] = v;
      if (next[0] === 50 && next[1] === 50 && next[2] === 1) delete node.crop;
      else node.crop = next;
    });
    return this.section('Image',
      this.actions([this.scene.imageURL(n) ? 'Replace image' : 'Upload image', () => this.upload(file => {
        this.begin();
        this.attach(file);
        this.session = false;
      })]),
      h('p', {class:'prop-note', text:'JPEG or PNG up to 4 MB. The frame keeps the picture\'s proportions.'}),
      this.row('Caption', this.caption(n)),
      this.row('Crop X', ...this.slider(crop[0], {min:0, max:100, label:'Crop horizontal', onchange:v => setCrop(0, v)})),
      this.row('Crop Y', ...this.slider(crop[1], {min:0, max:100, label:'Crop vertical', onchange:v => setCrop(1, v)})),
      this.row('Zoom', ...this.slider(crop[2], {min:1, max:5, step:.1, label:'Crop zoom', onchange:v => setCrop(2, v)})),
    );
  }

  caption(n) {
    const input = h('input', {type:'text', maxlength:200, value:n.text, placeholder:'Write a caption'});
    input.addEventListener('input', () => this.setNode(node => { node.text = input.value; delete node.runs; }));
    return input;
  }

  pagesSection(n) {
    const list = h('div', {class:'pages'});
    const name = n.type === 'notebook' ? 'Page' : 'Document';
    const draw = () => {
      list.replaceChildren(...(n.pages || []).map((page, i) => {
        const area = h('textarea', {rows:4, maxlength:10000, 'aria-label':`${name} ${i + 1}`, value:page,
          placeholder:n.type === 'notebook' ? 'Write this page…' : 'First line is the document title'});
        area.addEventListener('input', () => this.setNode(node => { node.pages[i] = area.value; }, {dress:false}));
        const move = (d) => () => {
          this.editor.checkpoint();
          const pages = n.pages;
          [pages[i], pages[i + d]] = [pages[i + d], pages[i]];
          draw();
          this.editor.emit('dirty');
        };
        return h('div', {class:'page'}, h('div', {class:'page-head'}, h('b', {text:`${name} ${i + 1}`}),
          h('button', {type:'button', text:'↑', title:'Move up', disabled:i === 0, onclick:move(-1)}),
          h('button', {type:'button', text:'↓', title:'Move down', disabled:i === n.pages.length - 1, onclick:move(1)}),
          h('button', {type:'button', text:'✕', title:`Delete ${name.toLowerCase()}`, onclick:() => {
            this.editor.checkpoint();
            n.pages.splice(i, 1);
            draw();
            this.editor.emit('dirty');
          }})), area);
      }));
    };
    draw();
    return this.section(n.type === 'notebook' ? 'Pages' : 'Documents inside', list,
      this.actions([`Add ${name.toLowerCase()}`, () => {
        if ((n.pages || []).length >= 50) return this.room.say('Up to 50 pages.');
        this.editor.checkpoint();
        (n.pages ??= []).push('');
        draw();
        list.lastElementChild?.querySelector('textarea').focus();
        this.editor.emit('dirty');
      }]));
  }

  textSection(n) {
    const all = fn => this.setNode(node => {
      const runs = runsOf(node).map(run => fn({...run}));
      setRuns(node, {text:'text', runs:'runs'}, runs);
    });
    const style = runsOf(n)[0] || {};
    const align = h('div', {class:'segmented', role:'group', 'aria-label':'Alignment'},
      ...['left', 'center', 'right', 'justify'].map(value => h('button', {type:'button', text:value[0].toUpperCase() + value.slice(1),
        'aria-pressed':String((n.align || 'left') === value), onclick:() => this.setNode(node => {
          value === 'left' ? delete node.align : node.align = value;
        })})));
    return this.section('Text',
      this.actions(['Edit text', () => this.text.open(n), {title:'Or double-click the item'}]),
      this.row('Font', this.choice({'':'Default', type:'Typewriter', hand:'Handwriting', serif:'Serif', sans:'Sans-serif', mono:'Monospace'},
        n.font || '', v => this.setNode(node => { v ? node.font = v : delete node.font; }), 'Font')),
      this.row('Size (all)', h('input', {type:'number', min:8, max:96, value:style.size || '', placeholder:'Auto',
        onchange:e => all(run => ({...run, size:Number(e.target.value) ? Math.min(96, Math.max(8, Math.round(Number(e.target.value)))) : undefined}))})),
      this.actions(['Bold', () => all(run => ({...run, bold:!style.bold}))], ['Italic', () => all(run => ({...run, italic:!style.italic}))],
        ['Underline', () => all(run => ({...run, underline:!style.underline}))]),
      this.row('Text color', this.color(style.ink || '#211812', v => all(run => ({...run, ink:v})), 'Text color')),
      this.row('Text background', this.color(style.highlight || '#fff59d', v => all(run => ({...run, highlight:v})), 'Text background'),
        h('button', {type:'button', text:'None', onclick:() => all(run => ({...run, highlight:undefined}))})),
      align,
      h('details', {class:'prop-more'}, h('summary', {text:'Spacing and lists'}),
      this.row('Line spacing', ...this.slider(n.lineHeight ?? 1.4, {min:.8, max:3, step:.05, label:'Line spacing',
        onchange:v => this.setNode(node => { node.lineHeight = v; })})),
      this.row('Letter spacing', ...this.slider(n.letterSpacing ?? 0, {min:-2, max:20, step:.5, label:'Letter spacing',
        onchange:v => this.setNode(node => { v ? node.letterSpacing = v : delete node.letterSpacing; })})),
      this.row('Paragraph spacing', ...this.slider(n.paraSpace ?? 0, {min:0, max:80, label:'Paragraph spacing',
        onchange:v => this.setNode(node => { v ? node.paraSpace = v : delete node.paraSpace; })})),
      this.row('List', this.choice({none:'None', bullet:'Bullets', number:'Numbered'}, n.list || 'none',
        v => this.setNode(node => { v === 'none' ? delete node.list : node.list = v; }), 'List style'))),
      h('p', {class:'prop-note', text:'Links starting with http:// or https:// become clickable for visitors.'}),
    );
  }

  multiPanel(nodes) {
    const e = this.editor;
    const grouped = nodes.every(n => n.group && n.group === nodes[0].group);
    return [
      this.section('Size', this.sizePicker(nodes)),
      this.section('Align', this.actions(['Left', () => e.align('left')], ['Centre', () => e.align('center')], ['Right', () => e.align('right')]),
        this.actions(['Top', () => e.align('top')], ['Middle', () => e.align('middle')], ['Bottom', () => e.align('bottom')])),
      this.section('Distribute', this.actions(['Horizontally', () => e.distribute('x'), {disabled:nodes.length < 3}],
        ['Vertically', () => e.distribute('y'), {disabled:nodes.length < 3}])),
      this.section('Arrange',
        this.actions([grouped ? 'Ungroup' : 'Group', () => grouped ? e.ungroup() : e.group(), {title:'Ctrl+G / Ctrl+Shift+G'}],
          ['Duplicate', () => e.duplicate()], ['Delete', () => e.remove(), {class:'danger'}]),
        this.actions(['To front', () => e.order('front')], ['To back', () => e.order('back')]),
        h('div', {class:'grid2'},
          this.check('Locked', nodes.every(n => n.locked), v => this.setNode(n => { v ? n.locked = true : delete n.locked; })),
          this.check('Hidden', nodes.every(n => n.hidden), v => this.setNode(n => {
            if (e.isIdentity(n)) return;
            v ? n.hidden = true : delete n.hidden;
          })))),
    ];
  }

  linkPanel(link) {
    const why = h('textarea', {rows:3, maxlength:1000, placeholder:'Why are these connected?', value:link.why || ''});
    why.addEventListener('input', () => this.setLink(l => { l.why = why.value; }));
    const a = this.scene.node(link.a), b = this.scene.node(link.b);
    return [
      this.section('Connects', h('p', {class:'prop-note', text:`${a ? this.scene.label(a) : '?'} ↔ ${b ? this.scene.label(b) : '?'}`}),
        h('p', {class:'prop-note', text:'Drag a round end handle onto another item to reconnect it.'}),
        this.actions(['Swap ends', () => this.setLink(l => { [l.a, l.b] = [l.b, l.a]; })],
          ['Delete string', () => this.editor.remove(), {class:'danger'}])),
      this.section('Label', why, this.check('Show label on the board', link.tag, v => this.setLink(l => { v ? l.tag = true : delete l.tag; }))),
      this.section('Style',
        this.row('Shape', this.choice({curve:'Slightly curved', straight:'Straight', loose:'Loose hanging', taut:'Tensioned',
          dashed:'Dashed relationship', arrow:'Arrow'}, link.style || 'curve',
        v => this.setLink(l => { v === 'curve' ? delete l.style : l.style = v; }), 'String shape')),
        this.row('Color', this.color(link.color || '#a11119', v => this.setLink(l => { l.color = v; }), 'String color'),
          h('button', {type:'button', text:'Board default', onclick:() => { this.setLink(l => { delete l.color; }); this.render(); }})),
        this.row('Thickness', ...this.slider(link.width || 3, {min:1, max:12, label:'String thickness',
          onchange:v => this.setLink(l => { v === 3 ? delete l.width : l.width = v; })}))),
    ];
  }

  segmented(options, value, onclick, label) {
    return h('div', {class:'segmented', role:'group', 'aria-label':label}, ...Object.entries(options).map(([key, name]) =>
      h('button', {type:'button', text:name, 'aria-pressed':String(key === value), onclick:() => { onclick(key); this.render(); }})));
  }

  roomPanel() {
    const e = this.editor, room = e.layout.room;
    const set = (key, value) => e.roomSetting(key, value);
    const live = (key, value) => {
      this.begin();
      e.roomSetting(key, value, {checkpoint:false, structure:false});
    };
    const resize = (size, orient) => {
      e.checkpoint();
      const [w, h] = boardDims(size, orient);
      Object.assign(room, {size, orient, boardW:w, boardH:h});
      e.roomSetting('size', size, {checkpoint:false});
    };
    const presets = h('div', {class:'presets'}, ...Object.entries(PRESETS).map(([key, preset]) =>
      h('button', {type:'button', class:`preset p-${key}`, title:preset.note, onclick:() => {
        e.checkpoint();
        Object.assign(room, preset.room);
        delete room.frameW;
        delete room.boardColor;
        e.roomSetting('frame', room.frame, {checkpoint:false});
        this.render();
      }}, h('span', {class:'swatch'}), h('span', {text:preset.label}))));
    const thickness = frameWidth(room);
    const pref = (label, key, title) => this.check(label, e.prefs[key], v => { e.prefs[key] = v; e.savePrefs(); }, title);
    return [
      this.section('Board style', h('p', {class:'prop-note', text:'Change the board look at once. Your evidence stays where it is.'}), presets),
      this.section('Board',
        this.row('Material', this.choice(NAMES.board, room.board, v => set('board', v), 'Board material')),
        this.row('Board color', this.color(room.boardColor || '#a87146', v => live('boardColor', v), 'Board color'),
          h('button', {type:'button', text:'Natural', onclick:() => { set('boardColor', null); this.render(); }})),
        this.row('Texture', ...this.slider(room.texture ?? 60, {min:0, max:100, label:'Texture intensity', onchange:v => live('texture', v)})),
        h('div', {class:'prop-row'}, h('span', {text:'Size'}),
          this.segmented(BOARD_SIZE_NAMES, room.size || 'm', key => resize(key, room.orient || 'land'), 'Board size')),
        h('div', {class:'prop-row'}, h('span', {text:'Orientation'}),
          this.segmented({land:'Landscape', port:'Portrait'}, room.orient || 'land', key => resize(room.size || 'm', key), 'Board orientation'))),
      this.section('Frame',
        this.row('Frame', this.choice(NAMES.frame, room.frame, v => { e.checkpoint(); delete room.frameW; e.roomSetting('frame', v, {checkpoint:false}); this.render(); }, 'Frame material')),
        room.frame === 'none' ? null : this.row('Thickness', ...this.slider(thickness, {min:8, max:80, label:'Frame thickness',
          onchange:v => live('frameW', v === FRAME_WIDTHS[room.frame] ? null : v)}))),
      this.section('Pins and strings',
        this.row('Pins', this.choice(NAMES.pin, room.pin || 'red', v => set('pin', v), 'Pin style')),
        this.row('String', this.choice(NAMES.thread, room.thread || 'classic', v => set('thread', v), 'String style'))),
      this.section('Desk', this.row('Material', this.choice(NAMES.desk, room.desk, v => set('desk', v), 'Desk material')),
        h('p', {class:'prop-note', text:'Add lamps, notebooks and other accessories from Desk accessories in the library.'})),
      h('details', {class:'prop-more'}, h('summary', {text:'Wall and lighting'}),
        this.row('Wall', this.choice(NAMES.wall, room.wall, v => set('wall', v), 'Wall material')),
        this.row('Wall color', this.color(room.wallColor || '#6b5a48', v => live('wallColor', v), 'Wall color'),
          h('button', {type:'button', text:'Reset', onclick:() => { set('wallColor', null); this.render(); }})),
        this.row('Light', this.choice(NAMES.light, room.light, v => set('light', v), 'Ambient light')),
        this.row('Background brightness', ...this.slider(room.brightness, {min:40, max:140, label:'Background brightness', onchange:v => live('brightness', v)})),
        this.row('Shadows', ...this.slider(room.shadow ?? 60, {min:0, max:100, label:'Shadow intensity', onchange:v => live('shadow', v)}))),
      this.section('Workspace', pref('Snap to grid', 'snap', 'Snap to a 20-unit grid while dragging (hold Alt to move freely)'),
        pref('Smart alignment guides', 'guides'), pref('Snap angles to 15°', 'angles'),
        this.row('Arrow-key step', this.choice({1:'1', 5:'5', 10:'10', 20:'20'}, String(e.prefs.nudge), v => { e.prefs.nudge = Number(v); e.savePrefs(); }, 'Nudge step'))),
    ];
  }

  focusedBounds() { return this.editor.nodes().map(bounds); }
}
