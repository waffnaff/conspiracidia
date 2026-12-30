import {BODY, HEAD, STEPS, merge, runsOf, spliceRuns, styleOf, styleSpan, writeRuns} from './richtext.js';
import {bounds, clamp} from './model.js';

const COLORS = ['#211812', '#5c0f0f', '#a11119', '#e5533d', '#2c5f8a', '#2c6b3f', '#6a4c93', '#7a5a2a',
  '#ffffff', '#fff59d', '#ffd54a', '#f6c87a', '#f28b82', '#a8d5a2', '#cfe3f2', '#e6dcf2'];
const SIZES = 'conspiracidia-sizes';
const INSERTS = ['insertText', 'insertReplacementText', 'insertFromPaste', 'insertFromDrop',
  'insertParagraph', 'insertLineBreak'];

// Inline editing of formatted text, with a floating toolbar for the selection or the caret.
export class TextEditor {
  constructor(editor) {
    this.editor = editor;
    this.scene = editor.scene;
    this.bar = editor.room.root.querySelector('.floatbar');
    this.palette = this.bar.querySelector('.palette');
    this.active = null;
    editor.on('before-select', () => this.close());
    editor.on('before-restore', () => this.close(false));
    editor.on('camera', () => this.position());
    editor.on('open', ({node, target}) => {
      if (!editor.textCapable(node)) return;
      this.open(node, node.type === 'newspaper' && target?.closest('.mast') ? HEAD : BODY);
    });
    editor.on('change', ({ids}) => {
      const t = this.active;
      if (t && !this.internal && ids?.includes(t.node.id)) this.open(t.node, t.zone, this.caret);
    });
    document.addEventListener('selectionchange', () => this.track());
    this.bindBar();
  }

  get node() { return this.active?.node; }

  open(n, zone = BODY, caret = null) {
    if (this.active && this.active.node !== n) this.close();
    const entry = this.scene.items.get(n.id);
    if (!entry) return;
    if (!this.active) this.editor.select([n.id]);
    const host = zone === HEAD ? entry.face.querySelector('.mast') : entry.face.querySelector('.txt');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'editable';
    el.contentEditable = 'plaintext-only';
    el.spellcheck = true;
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-multiline', zone === BODY);
    el.setAttribute('aria-label', zone === HEAD ? 'Headline' : n.image || n.type === 'image' ? 'Caption' : 'Text');
    el.dataset.placeholder = zone === HEAD ? 'Headline' : 'Type here…';
    host.replaceChildren(el);
    writeRuns(el, n, zone);
    entry.el.classList.add('typing');
    this.active = {node:n, zone, el};
    this.selection = null;
    this.pending = null;
    this.typing = false;
    el.addEventListener('beforeinput', e => this.beforeInput(e));
    el.addEventListener('input', () => this.input());
    el.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
        this.editor.room.view.focus({preventScroll:true});
      }
    });
    el.addEventListener('blur', () => { this.typing = false; });
    this.place(caret ?? (n[zone.text] ?? '').length);
    this.bar.hidden = false;
    this.position();
    this.sync();
  }

  close(commit = true) {
    const t = this.active;
    if (!t) return;
    this.active = null;
    this.bar.hidden = true;
    this.closePalette();
    this.scene.items.get(t.node.id)?.el.classList.remove('typing');
    if (commit && this.scene.node(t.node.id)) {
      this.internal = true;
      this.scene.dress(t.node);
      if (t.edited) this.editor.changed({ids:[t.node.id]});
      else this.editor.drawHandles();
      this.internal = false;
    }
  }

  position() {
    const t = this.active;
    if (!t) return;
    const c = this.editor.camera, b = bounds(t.node);
    const top = c.toScreen(b.cx, b.top), bottom = c.toScreen(b.cx, b.bottom);
    const w = this.bar.offsetWidth, h = this.bar.offsetHeight;
    const y = top.y - h - 14 > 8 ? top.y - h - 14 : Math.min(bottom.y + 14, c.height - h - 8);
    this.bar.style.left = `${clamp(top.x - w / 2, 8, c.width - w - 8)}px`;
    this.bar.style.top = `${clamp(y, 8, c.height - h - 8)}px`;
  }

  // ---- Caret and selection, as character offsets in the text ----
  offsets(range) {
    const prefix = range.cloneRange();
    prefix.selectNodeContents(this.active.el);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = prefix.toString().length;
    return [start, start + range.toString().length];
  }

  locate(offset) {
    const walker = document.createTreeWalker(this.active.el, NodeFilter.SHOW_TEXT);
    let node, last = null;
    while ((node = walker.nextNode())) {
      if (offset <= node.length) return [node, offset];
      offset -= node.length;
      last = node;
    }
    return last ? [last, last.length] : [this.active.el, 0];
  }

  place(start, end = start) {
    const el = this.active.el;
    el.focus({preventScroll:true});
    const range = document.createRange();
    range.setStart(...this.locate(start));
    range.setEnd(...this.locate(end));
    const current = document.getSelection();
    current.removeAllRanges();
    current.addRange(range);
    this.caret = start;
  }

  track() {
    const t = this.active, current = document.getSelection();
    if (!t || !current.rangeCount || !t.el.contains(current.anchorNode) || !t.el.contains(current.focusNode)) return;
    const [start, end] = this.offsets(current.getRangeAt(0));
    this.selection = start === end ? null : [start, end];
    this.caret = start;
    if (this.pending && (this.selection || this.caret !== this.pending.offset)) this.pending = null;
    this.sync();
  }

  // ---- Typing ----
  text() { return this.active.node[this.active.zone.text] ?? ''; }

  remembered() {
    try {
      const sizes = JSON.parse(localStorage.getItem(SIZES) || '{}');
      const size = sizes[this.active.zone === HEAD ? 'newspaper-title' : this.active.node.type];
      return Number.isInteger(size) && size >= 8 && size <= 96 ? {size} : {};
    } catch {
      return {};
    }
  }

  remember(size) {
    if (!Number.isInteger(size)) return;
    try {
      const sizes = JSON.parse(localStorage.getItem(SIZES) || '{}');
      sizes[this.active.zone === HEAD ? 'newspaper-title' : this.active.node.type] = size;
      localStorage.setItem(SIZES, JSON.stringify(sizes));
    } catch {}
  }

  begin() {
    this.active.edited = true;
    if (this.typing) return;
    this.editor.checkpoint();
    this.typing = true;
  }

  beforeInput(e) {
    const {node:n, zone:z, el} = this.active;
    if (!this.pending && !this.text() && this.remembered().size) this.pending = {offset:0, style:this.remembered()};
    if (!this.pending || !INSERTS.includes(e.inputType)) return;
    const data = e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak' ? '\n' :
      e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
    const current = document.getSelection();
    if (!data || !current.rangeCount) return;
    e.preventDefault();
    const [start, end] = this.offsets(current.getRangeAt(0));
    const text = data.slice(0, z.max - this.text().length + end - start);
    this.begin();
    n[z.runs] = spliceRuns(runsOf(n, z), start, end, [{...this.pending.style, text}]);
    n[z.text] = n[z.runs].map(run => run.text).join('');
    this.pending.offset = start + text.length;
    writeRuns(el, n, z);
    this.place(this.pending.offset);
    this.editor.emit('dirty');
  }

  input() {
    const {node:n, zone:z, el} = this.active;
    this.begin();
    const runs = [];
    for (const child of el.childNodes) {
      const text = child.textContent;
      if (!text) continue;
      const style = n[z.runs]?.[child.dataset?.run ?? (el.children.length ? -1 : 0)];
      runs.push({...style, text});
    }
    n[z.text] = runs.map(run => run.text).join('');
    let rewrite = n[z.text].length > z.max;
    if (rewrite) {
      n[z.runs] = spliceRuns(runs, z.max, Infinity, []);
      n[z.text] = n[z.text].slice(0, z.max);
    }
    if (!n[z.text]) {
      delete n[z.runs];
      el.replaceChildren();
    } else if (n[z.runs]) {
      if (!rewrite) n[z.runs] = merge(runs);
      rewrite ||= n[z.runs].length !== runs.length;
    }
    if (rewrite) {
      const current = document.getSelection();
      const at = current.rangeCount ? this.offsets(current.getRangeAt(0))[0] : n[z.text].length;
      writeRuns(el, n, z);
      this.place(Math.min(at, n[z.text].length));
    } else if (n[z.runs]) {
      let index = 0;
      for (const child of el.childNodes) {
        if (child.dataset && child.textContent) child.dataset.run = index;
        if (child.textContent) index++;
      }
    }
    this.editor.scene.items.get(n.id).el.setAttribute('aria-label', this.scene.label(n));
    this.editor.emit('dirty');
  }

  // ---- Formatting: the selection, or what is typed next at the caret ----
  styleAt(offset) {
    const t = this.active;
    if (!this.text()) return this.remembered();
    let position = 0;
    for (const run of runsOf(t.node, t.zone)) {
      position += run.text.length;
      if (offset <= position && run.text.length) return styleOf(run);
    }
    return {};
  }

  current() {
    if (this.pending) return this.pending.style;
    return this.styleAt(this.selection ? this.selection[0] + 1 : this.caret ?? this.text().length);
  }

  baseSize() {
    return Math.round(parseFloat(getComputedStyle(this.active.el).fontSize)) || 16;
  }

  restyle(style, action, value, toggle) {
    const next = action === 'clear' ? {} : {...style};
    const size = style.size || this.baseSize();
    if (['bold', 'italic', 'underline'].includes(action)) next[action] = toggle;
    else if (action === 'ink' || action === 'highlight') next[action] = value;
    else if (action === 'size') next.size = clamp(Math.round(Number(value)) || size, 8, 96);
    else if (action === 'bigger') next.size = STEPS.find(step => step > size) || 96;
    else if (action === 'smaller') next.size = [...STEPS].reverse().find(step => step < size) || 8;
    else if (action === 'heading') Object.assign(next, {size:Math.max(28, size), bold:true});
    return styleOf(next);
  }

  format(action, value) {
    const t = this.active;
    if (!t) return;
    this.typing = false;
    const flag = ['bold', 'italic', 'underline'].includes(action) ? action : null;
    if (!this.selection) {
      const at = this.caret ?? this.text().length;
      const style = this.pending?.offset === at ? this.pending.style : this.styleAt(at);
      this.pending = {offset:at, style:this.restyle(style, action, value, flag ? !style[flag] : false)};
      if (['size', 'bigger', 'smaller', 'heading'].includes(action)) this.remember(this.pending.style.size);
      if (!this.text()) styleSpan(t.el, this.pending.style);
      this.place(at);
      this.sync();
      return;
    }
    this.editor.checkpoint();
    t.edited = true;
    const [start, end] = this.selection, n = t.node, z = t.zone;
    const inside = merge(spliceRuns(spliceRuns(runsOf(n, z), 0, start, []), end - start, Infinity, []));
    const on = flag ? !inside.every(run => run[flag]) : false;
    const changed = inside.map(run => ({...this.restyle(run, action, value, on), text:run.text}));
    if (['size', 'bigger', 'smaller', 'heading'].includes(action)) this.remember(changed[0]?.size);
    n[z.runs] = spliceRuns(runsOf(n, z), start, end, changed);
    writeRuns(t.el, n, z);
    this.place(start, end);
    this.selection = [start, end];
    this.sync();
    this.editor.emit('dirty');
  }

  sync() {
    if (!this.active) return;
    const style = this.current();
    this.bar.querySelector('[data-format=size]').value = style.size || this.baseSize();
    for (const flag of ['bold', 'italic', 'underline']) {
      this.bar.querySelector(`[data-format=${flag}]`).setAttribute('aria-pressed', !!style[flag]);
    }
    this.bar.querySelector('[data-pick=ink]').style.setProperty('--swatch', style.ink || 'currentColor');
    this.bar.querySelector('[data-pick=highlight]').style.setProperty('--swatch', style.highlight || 'transparent');
  }

  // ---- Toolbar ----
  bindBar() {
    // Keep the text selection while clicking toolbar buttons.
    this.bar.addEventListener('pointerdown', e => {
      this.track();
      if (e.target.closest('button')) e.preventDefault();
    });
    for (const control of this.bar.querySelectorAll('[data-format]')) {
      const run = () => this.format(control.dataset.format, control.value);
      if (control.type === 'number') {
        control.addEventListener('change', run);
        control.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            run();
          }
        });
      } else control.addEventListener('click', run);
    }
    for (const control of this.bar.querySelectorAll('[data-pick]')) {
      control.addEventListener('click', () => this.openPalette(control.dataset.pick, control));
    }
    this.bar.querySelector('[data-text=done]').addEventListener('click', () => this.close());
    const grid = this.palette.querySelector('.swatches');
    for (const color of COLORS) {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'swatch-btn';
      swatch.style.setProperty('--swatch', color);
      swatch.dataset.color = color;
      swatch.setAttribute('aria-label', color);
      grid.append(swatch);
    }
    this.palette.addEventListener('click', e => {
      const pick = e.target.closest('[data-color]');
      if (pick) this.pickColor(pick.dataset.color);
    });
    this.palette.querySelector('input[type=color]').addEventListener('change', e => this.pickColor(e.target.value));
  }

  openPalette(kind, control) {
    if (this.picking === kind) return this.closePalette();
    this.picking = kind;
    this.palette.hidden = false;
    this.palette.querySelector('.palette-title').textContent = kind === 'ink' ? 'Text color' : 'Highlight';
    this.palette.querySelector('[data-color=""]').textContent = kind === 'ink' ? 'Automatic' : 'None';
    this.palette.style.left = `${control.offsetLeft}px`;
  }

  closePalette() {
    this.picking = null;
    this.palette.hidden = true;
  }

  pickColor(value) {
    if (this.picking) this.format(this.picking, value);
    this.closePalette();
  }
}
