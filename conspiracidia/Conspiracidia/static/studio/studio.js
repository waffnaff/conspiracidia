import {normalize, starterLayout} from './model.js';
import {Room} from './room.js';
import {Editor} from './editor.js';
import {TextEditor} from './text.js';
import {Panels} from './panels.js';
import {Saver, wizard} from './saving.js';

const root = document.querySelector('.studio-room');
const data = JSON.parse(document.getElementById('room-data').textContent);
const form = document.getElementById('editor');
const VIEW_INSET = {top:76, right:16, bottom:76, left:16};
const EDIT_INSET = {top:16, right:16, bottom:76, left:16};

const meta = form ? () => {
  const f = form.elements;
  return {title:f.title.value.trim(), category:data.categories[f.category.value] ?? '', body:f.body.value,
    sources:f.sources.value, author:data.author, day:data.day};
} : () => data.meta;

const layout = data.mode === 'edit' && !data.theory ? starterLayout('classic') : normalize(data.layout);
const room = new Room(root, {layout, meta, mode:data.mode});
siteMenu();
for (const open of root.querySelectorAll('[data-open]')) {
  open.addEventListener('click', () => root.querySelector(open.dataset.open)?.showModal());
}
for (const close of root.querySelectorAll('[data-close]')) {
  close.addEventListener('click', () => close.closest('dialog').close());
}

if (data.mode === 'edit' && !data.theory) wizard(root, form);
else if (data.mode === 'edit') studio();

function studio() {
  const editor = new Editor(room, form);
  const text = new TextEditor(editor);
  const panels = new Panels(editor, text);
  const saver = new Saver(editor, {form, theory:data.theory, published:data.published, pending:data.pending});
  const cmd = name => root.querySelector(`[data-cmd="${name}"]`);
  editor.on('history', () => {
    cmd('undo').disabled = !editor.past.length;
    cmd('redo').disabled = !editor.future.length;
  });
  editor.emit('history');
  cmd('undo').addEventListener('click', () => editor.undo());
  cmd('redo').addEventListener('click', () => editor.redo());
  const panel = (name, other) => () => {
    root.classList.toggle(`show-${name}`);
    root.classList.remove(`show-${other}`);
    root.classList.toggle(`hide-${name}`, !root.classList.contains(`show-${name}`) && innerWidth > 900);
  };
  cmd('library').addEventListener('click', panel('library', 'props'));
  cmd('props').addEventListener('click', panel('props', 'library'));
  const ui = () => {
    text.close();
    root.classList.toggle('bare');
    room.say(root.classList.contains('bare') ? 'Interface hidden. Press \\ or use the button to show it again.' : '');
  };
  cmd('ui').addEventListener('click', ui);
  cmd('show-ui').addEventListener('click', ui);
  editor.on('select', () => {
    if (innerWidth <= 900 && (editor.sel.size || editor.link)) root.classList.add('show-props');
  });

  // Preview shows the room exactly as visitors will. Lamp switches made there are not kept.
  let lamps = null;
  const preview = () => {
    const entering = !root.classList.contains('previewing');
    if (entering) {
      text.close();
      panels.stopConnect();
      editor.clear();
      lamps = new Map(layout.nodes.filter(n => n.type === 'lamp').map(n => [n.id, n.lit]));
      root.classList.add('previewing');
      room.camera.inset = VIEW_INSET;
      room.scene.setMode('view');
      room.start();
    } else {
      room.closeLoupe();
      room.reader?.close();
      for (const n of layout.nodes) if (lamps.has(n.id)) n.lit = lamps.get(n.id);
      root.classList.remove('previewing');
      room.camera.inset = EDIT_INSET;
      room.scene.setMode('edit');
      room.drawMap();
      editor.paintSelection();
    }
    cmd('preview').setAttribute('aria-pressed', entering);
    for (const button of root.querySelectorAll('[data-cmd=preview] span, [data-cmd=exit-preview] span')) {
      button.textContent = entering ? 'Back to editing' : 'Preview';
    }
  };
  cmd('preview').addEventListener('click', preview);
  cmd('exit-preview').addEventListener('click', preview);

  editor.keyDown = e => {
    if (!editor.editing) {
      if (e.key === 'Escape' && root.classList.contains('previewing') && !room.loupe) {
        preview();
        return true;
      }
      return false;
    }
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    const run = fn => {
      e.preventDefault();
      fn();
      return true;
    };
    const n = editor.primary();
    if (mod) {
      if (key === 'z') return run(() => e.shiftKey ? editor.redo() : editor.undo());
      if (key === 'y') return run(() => editor.redo());
      if (key === 's') return run(() => saver.save('draft'));
      if (key === 'c') return run(() => editor.copy());
      if (key === 'x') return run(() => editor.cut());
      if (key === 'v') return run(() => editor.paste());
      if (key === 'd') return run(() => editor.duplicate());
      if (key === 'a') return run(() => editor.select(layout.nodes.map(node => node.id)));
      if (key === 'g') return run(() => e.shiftKey ? editor.ungroup() : editor.group());
      if (key === 'l') return run(() => editor.update(node => { node.locked ? delete node.locked : node.locked = true; }));
      if (key === ']') return run(() => editor.order('front'));
      if (key === '[') return run(() => editor.order('back'));
      return false;
    }
    if (e.altKey) return false;
    if (key === 'escape') {
      if (editor.connecting) return run(() => panels.stopConnect());
      if (editor.sel.size || editor.link) return run(() => editor.clear());
      return false;
    }
    if (key === 'delete' || key === 'backspace') return run(() => editor.remove());
    const arrows = {arrowleft:[-1, 0], arrowright:[1, 0], arrowup:[0, -1], arrowdown:[0, 1]};
    if (arrows[key] && editor.sel.size) {
      const [dx, dy] = arrows[key], k = e.shiftKey ? 10 : 1;
      return run(() => editor.nudge(dx * k, dy * k));
    }
    if (key === 'enter' && n) {
      return run(() => {
        if (editor.textCapable(n) && !editor.container(n)) text.open(n);
        else editor.emit('open', {node:n});
      });
    }
    if (key === ']') return run(() => editor.order('forward'));
    if (key === '[') return run(() => editor.order('backward'));
    if (key === 'f' && (editor.sel.size || editor.link)) return run(() => editor.focusSelection());
    if (key === '\\') return run(ui);
    return false;
  };

  // Double-click on a record opens the case details; on a container, its pages.
  editor.on('open', ({node}) => {
    if (['casefile', 'report', 'sources', 'classification'].includes(node.type)) editor.emit('case-details');
    else if (editor.container(node)) root.querySelector('.props-body .pages textarea')?.focus();
    else if (node.type === 'lamp') editor.update(lamp => { lamp.lit = !lamp.lit; });
    else if (['image', 'map', 'frame'].includes(node.type) && !room.scene.imageURL(node)) {
      root.querySelector('.props-body .prop-actions button')?.click();
    }
  });
  window.studio = {room, editor, text, panels, saver};
}

// The site navigation stays available from the room's Menu button.
function siteMenu() {
  const menu = root.querySelector('.room-menu');
  if (!menu) return;
  const header = document.querySelector('body > header');
  const set = open => {
    menu.setAttribute('aria-expanded', open);
    document.body.classList.toggle('site-menu', open);
  };
  menu.addEventListener('click', () => {
    set(menu.getAttribute('aria-expanded') !== 'true');
    if (menu.getAttribute('aria-expanded') === 'true') header.querySelector('.brand')?.focus();
  });
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('body > header, .room-menu')) set(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      set(false);
      menu.focus();
    }
  });
}
