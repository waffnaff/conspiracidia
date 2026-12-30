// Room geometry, the object library and layout upgrades. All positions are world coordinates.
export const CENTER_X = 600;
export const BOARD_BOTTOM = 1190;
export const DESK_TOP = 1290;
export const GRID = 20;

export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
export const radians = degrees => degrees * Math.PI / 180;
export const makeId = prefix => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

export function rect(left, top, right, bottom) {
  return {left, top, right, bottom, width:right - left, height:bottom - top,
    cx:(left + right) / 2, cy:(top + bottom) / 2};
}

export function union(rects) {
  if (!rects.length) return null;
  return rect(Math.min(...rects.map(r => r.left)), Math.min(...rects.map(r => r.top)),
    Math.max(...rects.map(r => r.right)), Math.max(...rects.map(r => r.bottom)));
}

// Axis-aligned bounds of a rotated item.
export function bounds(n) {
  const c = Math.abs(Math.cos(radians(n.rotation))), s = Math.abs(Math.sin(radians(n.rotation)));
  const hw = (n.w * c + n.h * s) / 2, hh = (n.h * c + n.w * s) / 2;
  return rect(n.x - hw, n.y - hh, n.x + hw, n.y + hh);
}

// Board sizes are presets so layouts stay predictable. [width, height] in landscape.
export const BOARD_SIZES = {s:[1600, 1100], m:[2000, 1350], l:[2500, 1700], xl:[3200, 2200]};
export const BOARD_SIZE_NAMES = {s:'Small', m:'Medium', l:'Large', xl:'Extra large'};
export const FRAME_WIDTHS = {darkwood:56, walnut:56, metal:28, brass:36, minimal:16, none:0};
export const DESK_DEPTH_VIEW = 760;

export const DEFAULT_ROOM = {wall:'wood', desk:'walnut', light:'warm', brightness:100, shadow:60,
  board:'cork', frame:'darkwood', size:'m', orient:'land', texture:60, pin:'red', thread:'classic',
  boardW:2000, boardH:1350};

export function boardDims(size = 'm', orient = 'land') {
  const [w, h] = BOARD_SIZES[size] || BOARD_SIZES.m;
  return orient === 'port' ? [h, w] : [w, h];
}

export const frameWidth = room => room.frameW ?? FRAME_WIDTHS[room.frame] ?? 40;

// The workspace is sized only by its settings, never by the objects in it.
export function geometry(room) {
  const W = room.boardW ?? 2000, H = room.boardH ?? 1350, f = frameWidth(room);
  const board = rect(CENTER_X - W / 2, BOARD_BOTTOM - H, CENTER_X + W / 2, BOARD_BOTTOM);
  const outer = rect(board.left - f, board.top - f, board.right + f, board.bottom + f);
  const deskWidth = Math.max(W + 900, 2600);
  const desk = rect(CENTER_X - deskWidth / 2, DESK_TOP, CENTER_X + deskWidth / 2, DESK_TOP + DESK_DEPTH_VIEW);
  const area = rect(Math.min(outer.left - 500, desk.left - 150), outer.top - 420,
    Math.max(outer.right + 500, desk.right + 150), desk.bottom + 80);
  return {board, outer, desk, room:area, frame:f};
}

// Board looks. Each sets the board first; the wall, desk and light only frame it.
export const PRESETS = {
  classic:{label:'Classic cork', note:'Cork in a dark wooden frame, red pins, warm light',
    room:{board:'cork', frame:'darkwood', pin:'red', thread:'classic', wall:'wood', desk:'walnut', light:'warm', brightness:100, shadow:60}},
  darkcork:{label:'Dark cork', note:'Dark cork, black metal frame, brass pins, low light',
    room:{board:'darkcork', frame:'metal', pin:'brass', thread:'classic', wall:'dark', desk:'black', light:'dim', brightness:88, shadow:75}},
  vintage:{label:'Vintage board', note:'Aged cork, brass frame, twine-red thread',
    room:{board:'vintage', frame:'brass', pin:'brass', thread:'yarn', wall:'wallpaper', desk:'vintage', light:'warm', brightness:102, shadow:55}},
  black:{label:'Black investigation board', note:'Black felt, minimal frame, white pins, cold light',
    room:{board:'black', frame:'minimal', pin:'white', thread:'fine', wall:'concrete', desk:'metal', light:'cold', brightness:96, shadow:65}},
};

export const STARTERS = {
  empty:{label:'Empty board', note:'Just the case file, report and sources'},
  evidence:{label:'Evidence investigation', note:'Evidence cards and photo slots joined to the case'},
  timeline:{label:'Timeline investigation', note:'A timeline with dated events in order'},
  mystery:{label:'Mystery analysis', note:'Questions, a main theory, alternatives and a conclusion'},
};

const I = (key, type, style, label, w, h, color, surface = 'board', extra = {}) =>
  ({key, type, style, label, w, h, color, surface, ...extra});

export const LIBRARY = [
  {id:'notes', zone:'board', label:'Notes', items:[
    I('sticky', 'sticky', 'classic', 'Sticky note', 220, 200, '#efd98e'),
    I('sticky-yellow', 'sticky', 'yellow', 'Yellow sticky note', 220, 200, '#ffe45c'),
    I('note-white', 'paper', 'white', 'White paper note', 300, 230, '#fbf8f0'),
    I('note-vintage', 'paper', 'vintage', 'Vintage paper', 300, 240, '#ead9b0'),
    I('note-torn', 'paper', 'torn', 'Torn paper', 290, 220, '#f3ead3'),
    I('note-lined', 'paper', 'lined', 'Lined paper', 300, 380, '#fbf8ef'),
    I('card', 'card', 'index', 'Index card', 320, 200, '#fdfbf3'),
    I('evidence', 'evidence', 'note', 'Evidence card', 260, 200, '#e6e6cf'),
    I('warning', 'paper', 'warning', 'Warning note', 280, 200, '#ffd9c9'),
    I('text', 'text', 'plain', 'Text box', 320, 90, '#fff1c9'),
    I('label', 'label', 'tape', 'Label', 220, 64, '#ead49c'),
  ]},
  {id:'documents', zone:'board', label:'Documents', items:[
    I('doc-report', 'document', 'report', 'Report', 380, 480, '#f6efdc'),
    I('doc-classified', 'document', 'classified', 'Classified document', 380, 480, '#efe6cc'),
    I('doc-police', 'document', 'police', 'Police report', 380, 480, '#eef0ea'),
    I('newspaper', 'newspaper', 'clipping', 'Newspaper clipping', 300, 260, '#ddd2b6'),
    I('letter', 'letter', 'plain', 'Letter', 320, 240, '#f7ebce'),
    I('doc-casefile', 'document', 'casefile', 'Case file', 380, 280, '#d8ae6c'),
    I('doc-evidence', 'document', 'evidence-sheet', 'Evidence sheet', 380, 480, '#f3f1e4'),
    I('doc-timeline', 'document', 'timeline', 'Timeline', 520, 300, '#f6efdc'),
    I('doc-research', 'document', 'research', 'Research notes', 380, 480, '#fbf8ef'),
    I('doc-blank', 'document', 'blank', 'Blank paper', 340, 440, '#fbf8f0'),
  ]},
  {id:'images', zone:'board', label:'Photos & maps', items:[
    I('photo', 'image', 'photo', 'Photograph', 300, 240, '#f4efe3', 'board', {upload:true}),
    I('polaroid', 'image', 'polaroid', 'Polaroid', 260, 300, '#fbfaf4', 'board', {upload:true}),
    I('evidence-photo', 'image', 'evidence', 'Evidence photo', 300, 280, '#f1ece0', 'board', {upload:true}),
    I('pinned-photo', 'image', 'pinned', 'Pinned photograph', 280, 230, '#f4efe3', 'board', {upload:true}),
    I('vintage-photo', 'image', 'vintage', 'Vintage photo', 280, 230, '#efe2c2', 'board', {upload:true}),
    I('image-frame', 'image', 'frame', 'Framed picture', 320, 260, '#3b2618', 'board', {upload:true}),
    I('screenshot', 'image', 'screenshot', 'Screenshot', 400, 260, '#e9ecef', 'board', {upload:true}),
    I('newspaper-image', 'image', 'newspaper', 'Newspaper photo', 300, 260, '#ddd2b6', 'board', {upload:true}),
    I('map', 'map', 'map', 'Map', 460, 330, '#e7d8ab', 'board', {upload:true}),
    I('diagram', 'map', 'diagram', 'Diagram', 420, 320, '#f2f3ee', 'board', {upload:true}),
  ]},
  {id:'case', zone:'board', label:'Case information', items:[
    I('casefile', 'casefile', 'manila', 'Case title file', 460, 200, '#d8ae6c'),
    I('classification', 'classification', 'stamp', 'Category label', 260, 80, '#f1e2b2'),
    I('report', 'report', 'typed', 'Investigation report (description)', 400, 440, '#fff3d2'),
    I('sources', 'sources', 'sheet', 'Sources', 360, 280, '#e6e6cf'),
  ]},
  {id:'connections', zone:'board', label:'Pins & strings', items:[
    I('pushpin', 'pushpin', 'red', 'Loose pin', 55, 55, '#b52016'),
    I('link-red', 'link', 'curve', 'Red string', 0, 0, '#a11119'),
    I('link-taut', 'link', 'taut', 'Tight string', 0, 0, '#a11119'),
    I('link-loose', 'link', 'loose', 'Loose string', 0, 0, '#a11119'),
    I('link-straight', 'link', 'straight', 'Straight string', 0, 0, '#a11119'),
    I('link-dashed', 'link', 'dashed', 'Dotted relationship', 0, 0, '#2f4f7a'),
    I('link-arrow', 'link', 'arrow', 'Arrow', 0, 0, '#22201d'),
    I('link-evidence', 'link', 'curve', 'Green string', 0, 0, '#2c6b3f'),
  ]},
  {id:'desk', zone:'desk', label:'On the desk', items:[
    I('lamp', 'lamp', 'banker', 'Desk lamp', 390, 535, '#a17c3c', 'desk', {lit:true, glow:70, tone:'warm'}),
    I('coffee', 'coffee', 'cup', 'Coffee cup', 190, 175, '#fbf0d9', 'desk'),
    I('lens', 'lens', 'brass', 'Magnifying glass', 220, 285, '#433427', 'desk'),
    I('pen', 'pen', 'fountain', 'Pen', 310, 44, '#28221b', 'desk'),
    I('pencil', 'pen', 'pencil', 'Pencil', 300, 34, '#d9a531', 'desk'),
    I('notebook', 'notebook', 'leather', 'Notebook', 240, 320, '#573325', 'desk', {pages:['']}),
    I('folder', 'folder', 'manila', 'Folder', 360, 250, '#d8ae6c', 'desk', {pages:['']}),
    I('envelope', 'envelope', 'kraft', 'Envelope', 340, 220, '#c9a46c', 'desk', {pages:['']}),
    I('stack', 'stack', 'papers', 'Stack of papers', 340, 260, '#f3ecd9', 'desk', {pages:['']}),
    I('clips', 'clips', 'steel', 'Paper clips', 150, 110, '#9aa1a6', 'desk'),
    I('binder', 'binder', 'black', 'Binder clip', 120, 100, '#1f1f22', 'desk'),
    I('identity', 'identity', 'card', 'Filed by card', 305, 155, '#f4e7c1', 'desk'),
  ]},
  {id:'decor', zone:'desk', label:'Decorative', items:[
    I('doc-open', 'document', 'open', 'Open document', 520, 360, '#f6efdc', 'desk'),
    I('doc-closed', 'document', 'closed', 'Closed document', 330, 240, '#cfa86b', 'desk'),
    I('camera', 'camera', 'vintage', 'Vintage camera', 320, 220, '#2a2622', 'desk'),
    I('clock', 'clock', 'desk', 'Clock', 210, 210, '#eee0bd', 'desk'),
    I('marker', 'marker', 'tent', 'Evidence marker', 120, 120, '#f2c230', 'desk', {text:'1'}),
    I('ruler', 'ruler', 'wood', 'Ruler', 480, 60, '#d7b47a', 'desk'),
    I('tape', 'tape', 'roll', 'Tape', 150, 150, '#d9cfae', 'desk'),
    I('decor-plant', 'decor', 'plant', 'Potted plant', 260, 360, '#3f6b3a', 'desk'),
    I('decor-phone', 'decor', 'phone', 'Rotary phone', 340, 250, '#1d1a18', 'desk'),
    I('decor-hat', 'decor', 'hat', 'Fedora', 380, 230, '#3a3029', 'desk'),
    I('mat', 'mat', 'leather', 'Desk mat', 1100, 620, '#2c3a2f', 'desk'),
    I('holder', 'holder', 'wire', 'Document holder', 360, 300, '#2b2a28', 'desk'),
  ]},
  // Older rooms may still contain these; they are no longer offered.
  {id:'legacy', zone:'hidden', label:'Older objects', items:[
    I('corkboard', 'corkboard', 'large', 'Secondary corkboard', 900, 640, '#a06a40'),
    I('pinboard', 'corkboard', 'small', 'Small pinboard', 520, 380, '#a06a40'),
    I('frame', 'frame', 'wall', 'Wall-mounted frame', 420, 320, '#3b2618', 'board', {upload:true}),
    I('shelf', 'shelf', 'wood', 'Shelf', 900, 90, '#4a2f1d'),
    I('clock-wall', 'clock', 'wall', 'Clock', 210, 210, '#eee0bd', 'desk'),
  ]},
];

export const CATALOG = new Map(LIBRARY.flatMap(group => group.items.map(item => [item.key, item])));
export const RECORDS = new Set(['casefile', 'report', 'identity', 'sources', 'classification']);
export const CONTAINERS = new Set(['folder', 'notebook', 'envelope', 'stack']);
export const PROPS = new Set(['lamp', 'lens', 'coffee', 'pen', 'clock', 'pushpin', 'camera', 'ruler', 'tape',
  'binder', 'clips', 'decor', 'shelf', 'holder', 'mat']);
export const TEXT_TYPES = new Set(['sticky', 'paper', 'card', 'evidence', 'text', 'label', 'document',
  'newspaper', 'letter', 'image', 'map', 'folder', 'notebook', 'stack', 'envelope', 'marker', 'frame', 'corkboard']);
export const IMAGE_TYPES = new Set(['image', 'map', 'frame']);
export const keepsRatio = n => IMAGE_TYPES.has(n.type);
const PINNED = new Set(['sticky', 'paper', 'card', 'evidence', 'document', 'newspaper', 'letter', 'image', 'map',
  'casefile', 'report', 'classification', 'sources', 'label']);
export const OUTLINE = ['Main theory', 'Supporting evidence', 'Questions', 'Sources', 'Conclusions',
  'Alternative explanations'];

// Accessories rest on the desk; evidence is pinned to the board. Nothing else is placeable.
const DESK_TYPES = new Set(['folder', 'notebook', 'stack', 'envelope', 'lens', 'pen', 'clips', 'lamp', 'coffee', 'clock',
  'camera', 'marker', 'ruler', 'tape', 'binder', 'decor', 'holder', 'mat', 'identity']);
export const surface = n => DESK_TYPES.has(n.type) || (n.type === 'document' && ['open', 'closed'].includes(n.style))
  ? 'desk' : 'board';
export const onDesk = n => surface(n) === 'desk';
export const pinned = n => !onDesk(n) && PINNED.has(n.type);

// ---- Object sizes: presets instead of free stretching ----
export const SIZES = {s:.75, m:1, l:1.3, xl:1.6};
export const SIZE_NAMES = {s:'Small', m:'Medium', l:'Large', xl:'Extra large'};
const XL_TYPES = new Set(['document', 'newspaper', 'letter', 'image', 'map', 'report', 'sources', 'casefile', 'frame']);
export const sizesFor = n => Object.keys(SIZES).filter(key => key !== 'xl' || XL_TYPES.has(n.type));

// The library item an object was made from; its dimensions are the Medium size.
export function baseOf(n) {
  let fallback = null;
  for (const item of CATALOG.values()) {
    if (item.type !== n.type) continue;
    if (item.style === n.style) return item;
    fallback ??= item;
  }
  return fallback || {w:n.w, h:n.h};
}

export function sizeDims(n, size, room) {
  const base = baseOf(n), k = SIZES[size] ?? 1;
  let w = base.w * k, h = base.h * k;
  if (IMAGE_TYPES.has(n.type) && n.w > 0 && n.h > 0) {
    // Pictures keep their own proportions at the same area.
    const aspect = clamp(n.w / n.h, .4, 2.5);
    w = Math.sqrt(base.w * base.h * k * k * aspect);
    h = w / aspect;
  }
  if (room && surface(n) === 'board') {
    const fit = Math.min(1, room.boardW * .5 / w, room.boardH * .6 / h);
    w *= fit;
    h *= fit;
  }
  return [Math.round(w), Math.round(h)];
}

// Nearest preset to an item's current size.
export function inferSize(n) {
  const base = baseOf(n), ratio = Math.sqrt((n.w * n.h) / Math.max(1, base.w * base.h));
  return sizesFor(n).reduce((best, key) => Math.abs(SIZES[key] - ratio) < Math.abs(SIZES[best] - ratio) ? key : best, 'm');
}

export function applySize(n, size, room) {
  n.size = size;
  if (size === 'm') delete n.size;
  [n.w, n.h] = sizeDims(n, size, room);
}

// Where the centre of an item may go so that it stays on its surface.
export function surfaceArea(room, n) {
  const g = geometry(room), b = bounds({...n, x:0, y:0});
  const r = surface(n) === 'desk' ? g.desk : g.board, pad = surface(n) === 'desk' ? 10 : 6;
  const fit = (low, high, a, z) => low - a + pad > high - z - pad ? [(low + high) / 2 - (a + z) / 2, (low + high) / 2 - (a + z) / 2]
    : [low - a + pad, high - z - pad];
  const [left, right] = fit(r.left, r.right, b.left, b.right);
  const [top, bottom] = fit(r.top, r.bottom, b.top, b.bottom);
  return {left, right, top, bottom};
}

export const deskArea = (room, n) => surfaceArea(room, n);

export function clampToSurface(room, n, x = n.x, y = n.y) {
  const a = surfaceArea(room, n);
  return [Math.round(clamp(x, a.left, a.right)), Math.round(clamp(y, a.top, a.bottom))];
}

export function makeNode(spec, x, y, extra = {}) {
  const node = {id:makeId('n'), type:spec.type, w:spec.w, h:spec.h, color:spec.color, text:spec.text ?? '',
    rotation:0, x:Math.round(x), y:Math.round(y)};
  if (spec.style) node.style = spec.style;
  for (const key of ['pages', 'lit', 'glow', 'tone']) if (spec[key] !== undefined) node[key] = structuredClone(spec[key]);
  return Object.assign(node, extra);
}

// Positions as fractions of the board ([u, v, rotation]) or desk-relative offsets.
const RECORD_SPOTS = {casefile:[.5, .13, -2], classification:[.74, .07, 4], report:[.14, .52, -2], sources:[.86, .52, 2]};
const DESK_SPOTS = {identity:[.62, .45, 3], lamp:[.16, .3, 0], notebook:[.33, .55, -6], lens:[.8, .55, -18],
  coffee:[.9, .32, 0], pen:[.48, .78, -12], folder:[.72, .3, 5]};

function boardPoint(room, [u, v, rotation]) {
  const {board} = geometry(room);
  return [board.left + board.width * u, board.top + board.height * v, rotation];
}

function deskPoint(room, [u, v, rotation]) {
  const {desk} = geometry(room);
  return [desk.left + desk.width * u, desk.top + desk.height * v, rotation];
}

const overlaps = (a, nodes) => nodes.some(n => {
  const b = bounds(n);
  return a.left < b.right + 30 && a.right > b.left - 30 && a.top < b.bottom + 30 && a.bottom > b.top - 30;
});

// Place an item, nudging it sideways until it no longer covers existing evidence.
function place(nodes, key, [x, y, rotation], room, extra = {}) {
  const node = makeNode(CATALOG.get(key), x, y, {rotation, ...extra});
  [node.x, node.y] = clampToSurface(room, node);
  const start = node.x;
  for (let step = 0; step < 16 && overlaps(bounds(node), nodes); step++) {
    [node.x, node.y] = clampToSurface(room, node, start + (step % 2 ? -1 : 1) * Math.ceil((step + 1) / 2) * 180, node.y);
  }
  nodes.push(node);
  return node;
}

const link = (a, b, why = '', extra = {}) => ({id:makeId('l'), a:a.id, b:b.id, why, ...extra});

export function starterLayout(presetKey = 'classic', starter = 'empty') {
  const preset = PRESETS[presetKey] || PRESETS.classic;
  const room = {...DEFAULT_ROOM, ...preset.room};
  [room.boardW, room.boardH] = boardDims(room.size, room.orient);
  const nodes = [], links = [];
  const on = (key, spot, extra) => place(nodes, key, boardPoint(room, spot), room, extra);
  const desk = (key, extra) => place(nodes, key, deskPoint(room, DESK_SPOTS[key]), room, extra);
  const records = {};
  for (const key of ['casefile', 'classification', 'report', 'sources']) records[key] = on(key, RECORD_SPOTS[key]);
  links.push(link(records.casefile, records.report, 'Investigation report'));
  if (starter === 'evidence') {
    const a = on('evidence', [.38, .46, -3], {text:'Evidence #1\nWhat did you find?'});
    const b = on('evidence', [.62, .46, 3], {text:'Evidence #2\nWhere did it come from?'});
    const p1 = on('polaroid', [.34, .8, 4], {text:'Add a photo'});
    const p2 = on('photo', [.66, .8, -3], {text:'Add a photo'});
    const q = on('sticky', [.5, .74, -4], {text:'Key question?'});
    links.push(link(records.casefile, a), link(records.casefile, b), link(a, p1), link(b, p2), link(a, q), link(b, q));
  } else if (starter === 'timeline') {
    const line = on('doc-timeline', [.5, .42, 0], {text:'Write the sequence of events here.'});
    applySize(line, 'l', room);
    const cards = [.2, .4, .6, .8].map((u, i) => on('card', [u, .8, i % 2 ? 2 : -2],
      {text:`Date ${i + 1}\nWhat happened?`}));
    links.push(link(records.casefile, line));
    cards.forEach((card, i) => links.push(i ? link(cards[i - 1], card, '', {style:'taut'}) : link(line, card)));
  } else if (starter === 'mystery') {
    const what = on('sticky', [.38, .42, -4], {text:'What happened?'});
    const who = on('sticky-yellow', [.62, .42, 3], {text:'Who benefits?'});
    const theory = on('note-white', [.3, .78, -2], {text:'Main theory\nWhat do you think explains it?'});
    const other = on('card', [.55, .8, 2], {text:'Alternative explanations\n• '});
    const end = on('doc-blank', [.5, .5, 0], {text:'Conclusion'});
    applySize(end, 's', room);
    [end.x, end.y] = clampToSurface(room, end, ...boardPoint(room, [.5, .58, 0]));
    const odd = on('warning', [.72, .76, -3], {text:"What doesn't fit?"});
    links.push(link(records.casefile, what), link(records.casefile, who), link(what, theory), link(who, theory),
      link(theory, end), link(other, end, '', {style:'dashed', color:'#2f4f7a'}), link(odd, other));
  }
  desk('identity');
  desk('lamp');
  desk('notebook');
  if (presetKey === 'classic' || presetKey === 'vintage') desk('lens');
  return {version:1, room, nodes, links};
}

const LEGACY_BOARD = {framed:'cork', large:'cork', none:'cork'};
const LEGACY_FRAME = {wood:'darkwood'};

// Pick the smallest board size that holds these board items, at least `minimum`.
function fittingSize(nodes, orient, minimum) {
  const keys = Object.keys(BOARD_SIZES);
  const items = nodes.filter(n => surface(n) === 'board');
  const box = items.length ? union(items.map(bounds)) : null;
  for (const key of keys.slice(keys.indexOf(minimum))) {
    const [w, h] = boardDims(key, orient);
    if (!box || (box.left >= CENTER_X - w / 2 && box.right <= CENTER_X + w / 2 && box.top >= BOARD_BOTTOM - h)) return key;
  }
  return 'xl';
}

// Upgrade older rooms and boards to the board-focused workspace.
export function normalize(source) {
  const layout = structuredClone(source);
  layout.nodes = Array.isArray(layout.nodes) ? layout.nodes : [];
  layout.links = Array.isArray(layout.links) ? layout.links : [];
  const legacy = !layout.room;
  const room = layout.room = {...DEFAULT_ROOM, ...(layout.room || {})};
  delete room.expansion;
  delete room.camera;
  room.board = LEGACY_BOARD[room.board] ?? room.board;
  room.frame = LEGACY_FRAME[room.frame] ?? room.frame;
  if (legacy) {
    // Older boards are re-centred below, so only the extent of their evidence matters.
    const box = layout.nodes.length ? union(layout.nodes.map(bounds)) : rect(0, 0, 0, 0);
    room.size = Object.keys(BOARD_SIZES).slice(1).find(key => {
      const [w, h] = boardDims(key, room.orient);
      return box.width + 200 <= w && box.height + 560 <= h;
    }) || 'xl';
  } else if (!source.room?.size) {
    const current = Object.entries(BOARD_SIZES).reduce((best, [key, [w]]) =>
      Math.abs(w - (source.room?.boardW ?? 2000)) < Math.abs(BOARD_SIZES[best][0] - (source.room?.boardW ?? 2000)) ? key : best, 'm');
    room.size = fittingSize(layout.nodes, room.orient, current);
  }
  [room.boardW, room.boardH] = boardDims(room.size, room.orient);
  if (legacy) {
    // Centre the original evidence on the board, below the case file.
    if (layout.nodes.length) {
      const box = union(layout.nodes.map(bounds)), {board} = geometry(room);
      const dx = Math.round(board.cx - box.cx), dy = Math.round(board.top + board.height * .56 - box.cy);
      for (const n of layout.nodes) {
        n.x += dx;
        n.y += dy;
      }
    }
    const ids = {};
    for (const key of ['casefile', 'classification', 'report', 'sources']) {
      ids[key] = place(layout.nodes, key, boardPoint(room, RECORD_SPOTS[key]), room).id;
    }
    for (const key of ['lamp', 'lens', 'coffee', 'pen']) place(layout.nodes, key, deskPoint(room, DESK_SPOTS[key]), room);
    layout.links.push({id:makeId('l'), a:ids.casefile, b:ids.report, why:'Investigation report'});
  }
  // One Filed by card, resting on the desk.
  const cards = layout.nodes.filter(n => n.type === 'identity');
  const removed = new Set(cards.slice(1).map(n => n.id));
  layout.nodes = layout.nodes.filter(n => !removed.has(n.id));
  layout.links = layout.links.filter(l => !removed.has(l.a) && !removed.has(l.b));
  const card = cards[0] || place(layout.nodes, 'identity', deskPoint(room, DESK_SPOTS.identity), room);
  delete card.hidden;
  for (const n of layout.nodes) {
    delete n.ratio;
    // Items made from a library preset snap to its sizes; older free-form items keep their shape until resized.
    if (n.size && SIZES[n.size] || baseOf(n).style === n.style) applySize(n, n.size && SIZES[n.size] ? n.size : inferSize(n), room);
    else {
      const [w, h] = [n.w, n.h], fit = surface(n) === 'board' ? Math.min(1, room.boardW * .5 / w, room.boardH * .6 / h) : 1;
      [n.w, n.h] = [Math.round(w * fit), Math.round(h * fit)];
    }
    [n.x, n.y] = clampToSurface(room, n);
  }
  for (const l of layout.links) l.id ??= makeId('l');
  return layout;
}

// Navigable area. Fixed by the room settings; recomputed only when they change.
export function extents(layout) {
  return geometry(layout.room).room;
}
