// Formatted text is stored as plain text plus "runs": spans of text with optional styles.
export const STEPS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96];
export const BODY = {text:'text', runs:'runs', max:20000};
export const HEAD = {text:'title', runs:'titleRuns', max:120};

export const styleOf = run => Object.fromEntries(Object.entries(run).filter(([key, value]) => key !== 'text' && value));
export const runsOf = (n, zone = BODY) => n[zone.runs]?.length ? n[zone.runs] : [{text:n[zone.text] ?? ''}];

export function merge(runs) {
  const out = [];
  for (const run of runs) {
    if (!run.text) continue;
    const style = styleOf(run), last = out[out.length - 1];
    if (last && JSON.stringify(styleOf(last)) === JSON.stringify(style)) last.text += run.text;
    else out.push({...style, text:run.text});
  }
  return out;
}

export function spliceRuns(runs, start, end, insert) {
  const before = [], after = [];
  let offset = 0;
  for (const run of runs) {
    const length = run.text.length;
    if (offset + length <= start) before.push(run);
    else if (offset >= end) after.push(run);
    else {
      if (start > offset) before.push({...run, text:run.text.slice(0, start - offset)});
      if (end < offset + length) after.push({...run, text:run.text.slice(end - offset)});
    }
    offset += length;
  }
  return merge([...before, ...insert, ...after]);
}

// Store runs only when some text is styled.
export function setRuns(n, zone, runs) {
  runs = merge(runs);
  n[zone.text] = runs.map(run => run.text).join('');
  if (runs.some(run => Object.keys(styleOf(run)).length)) n[zone.runs] = runs;
  else delete n[zone.runs];
}

export function styleSpan(span, run) {
  span.style.color = run.ink || '';
  span.style.backgroundColor = run.highlight || '';
  span.style.fontWeight = run.bold ? '800' : '';
  span.style.fontStyle = run.italic ? 'italic' : '';
  span.style.textDecoration = run.underline ? 'underline' : '';
  span.style.fontSize = run.size ? `${run.size}px` : '';
}

// Editable form: one span per run, in a pre-wrapped container.
export function writeRuns(container, n, zone = BODY) {
  container.replaceChildren();
  const text = n[zone.text] ?? '';
  if (!text) return;
  if (!n[zone.runs]?.length) {
    container.textContent = text;
    return;
  }
  for (const [index, run] of n[zone.runs].entries()) {
    const span = document.createElement('span');
    span.dataset.run = index;
    span.textContent = run.text;
    styleSpan(span, run);
    container.append(span);
  }
}

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

function safeHref(text) {
  try {
    const url = new URL(text);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

// One line of styled segments, with links found across segment boundaries.
function writeLine(line, segments) {
  const text = segments.map(segment => segment.text).join('');
  const links = [...text.matchAll(URL_PATTERN)].map(m => ({start:m.index, end:m.index + m[0].length, href:safeHref(m[0])}))
    .filter(link => link.href);
  let offset = 0, anchor = null, current = null;
  for (const {text:part, run} of segments) {
    let i = 0;
    while (i < part.length) {
      const at = offset + i;
      const link = links.find(l => at >= l.start && at < l.end);
      const stop = link ? link.end : Math.min(...links.filter(l => l.start > at).map(l => l.start), Infinity);
      const piece = part.slice(i, Math.min(part.length, stop - offset));
      const span = document.createElement('span');
      styleSpan(span, run);
      span.textContent = piece;
      if (link) {
        if (current !== link) {
          anchor = document.createElement('a');
          anchor.href = link.href;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer nofollow';
          line.append(anchor);
          current = link;
        }
        anchor.append(span);
      } else {
        current = null;
        line.append(span);
      }
      i += piece.length;
    }
    offset += part.length;
  }
}

// Display form: one block per line so lists and paragraph spacing can be styled, with safe links.
export function renderRich(container, n, zone = BODY) {
  container.replaceChildren();
  const text = n[zone.text] ?? '';
  if (!text) return;
  const lines = [[]];
  for (const run of runsOf(n, zone)) {
    run.text.split('\n').forEach((part, index) => {
      if (index) lines.push([]);
      if (part) lines.at(-1).push({text:part, run});
    });
  }
  let count = 0;
  for (const segments of lines) {
    const line = document.createElement('div');
    line.className = 'ln';
    if (segments.length) {
      writeLine(line, segments);
      line.dataset.n = ++count;
    } else line.classList.add('blank');
    container.append(line);
  }
}
