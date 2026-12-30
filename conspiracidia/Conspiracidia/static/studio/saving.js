import {PRESETS, RECORDS, STARTERS, normalize, starterLayout} from './model.js';

const $ = (selector, root = document) => root.querySelector(selector);
const refs = layout => new Set(layout.nodes.map(n => n.image).filter(src => src?.startsWith('/media/')));
const when = iso => {
  const date = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString([], {dateStyle:'medium', timeStyle:'short'});
};

// Saving, autosave, recovery, versions and draft management for the editor page.
export class Saver {
  constructor(editor, {form, theory, published, pending}) {
    Object.assign(this, {editor, form, theory, published, room:editor.room});
    this.root = editor.room.root;
    this.status = $('.save-status', this.root);
    this.dirty = false;
    this.version = 0;
    this.saving = null;
    this.retries = 0;
    this.saved = refs(editor.layout);
    this.backupKey = theory ? `conspiracidia-backup-${theory}` : null;
    for (const event of ['dirty', 'change']) editor.on(event, () => this.touch());
    form.addEventListener('input', e => {
      if (e.target.closest('.case-details, .topbar')) {
        this.touch();
        for (const n of this.editor.layout.nodes) if (RECORDS.has(n.type)) this.editor.scene.dress(n);
      }
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      this.save(e.submitter?.value === 'draft' ? 'draft' : 'publish');
    });
    window.addEventListener('beforeunload', e => {
      if (this.dirty || this.saving) {
        this.backup();
        e.preventDefault();
        e.returnValue = '';
      }
    });
    window.addEventListener('online', () => { if (this.dirty) this.schedule(500); });
    this.bindTitle();
    this.bindFileMenu();
    this.offerRecovery(pending);
    this.show('saved', theory ? 'All changes saved' : '');
  }

  // ---- State ----
  touch() {
    this.dirty = true;
    this.version++;
    this.show('dirty', 'Unsaved changes');
    this.schedule();
  }

  show(state, text) {
    this.status.dataset.state = state;
    this.status.textContent = text;
  }

  schedule(delay = 2500) {
    clearTimeout(this.timer);
    if (!this.theory) return;
    this.timer = setTimeout(() => this.save('auto'), delay);
  }

  mediaChanged() {
    const current = refs(this.editor.layout);
    return this.editor.uploads.size > 0 || this.form.elements.image?.files.length > 0 ||
      [...this.saved].some(src => !current.has(src));
  }

  fields() {
    const f = this.form.elements;
    return Object.fromEntries(['title', 'category', 'body', 'sources', 'tags'].map(key => [key, f[key].value]));
  }

  setFields(values) {
    const f = this.form.elements;
    for (const key of ['title', 'body', 'sources', 'tags']) f[key].value = values[key] ?? '';
    f.category.value = values.category ?? '';
    $('.title-inline', this.root).value = f.title.value;
  }

  // ---- Saving ----
  async save(kind) {
    clearTimeout(this.timer);
    if (this.saving) {
      await this.saving.catch(() => {});
      if (kind === 'auto' && !this.dirty) return;
    }
    if (kind === 'auto' && !this.dirty) return;
    if (kind === 'publish' && !this.ready()) return;
    if (kind === 'auto' && this.mediaChanged() || kind === 'draft' && this.published && this.mediaChanged()) {
      this.show('dirty', this.published ? 'Unsaved image changes · Save live changes to keep them' :
        'Unsaved image changes · Save draft to keep them');
      return;
    }
    this.editor.emit('before-save');
    const version = this.version;
    const data = new FormData(this.form);
    data.set('layout', JSON.stringify(this.editor.layout));
    data.set('action', kind === 'publish' ? 'publish' : 'draft');
    if (kind === 'auto' || (kind === 'draft' && this.published)) data.set('autosave', '1');
    if (kind !== 'auto') for (const [id, file] of this.editor.uploads) data.set(`upload:${id}`, file);
    else data.delete('image');
    this.show('saving', kind === 'publish' ? (this.published ? 'Saving live changes…' : 'Publishing…') : 'Saving…');
    const request = fetch(this.theory ? `/theory/${this.theory}/edit` : '/publish', {
      method:'POST', body:data, headers:{Accept:'application/json'}});
    this.saving = request;
    let result;
    try {
      const response = await request;
      if (response.redirected) throw Object.assign(new Error('You were signed out. Sign in again in another tab, then save.'), {fatal:true});
      if (response.status === 413) throw Object.assign(new Error('Too much to upload at once (32 MB). Save fewer images at a time.'), {fatal:true});
      if (!response.ok) {
        const text = response.headers.get('Content-Type')?.startsWith('text/plain') ? await response.text() : '';
        throw Object.assign(new Error(text || `The server could not save (${response.status}).`), {fatal:response.status < 500});
      }
      result = await response.json();
    } catch (error) {
      this.saving = null;
      return this.failed(error, kind);
    }
    this.saving = null;
    this.retries = 0;
    this.adopt(result.layout);
    try { localStorage.removeItem(this.backupKey); } catch {}
    if (kind === 'publish') {
      this.dirty = false;
      location.assign(result.url);
      return;
    }
    if (!this.theory) return location.assign(result.url);
    if (this.version === version) {
      this.dirty = false;
      const time = new Date().toLocaleTimeString([], {timeStyle:'short'});
      this.show('saved', result.pending ? `Saved privately ${time} · visitors see the published version` :
        `${kind === 'auto' ? 'Autosaved' : 'Draft saved'} ${time}`);
    } else this.schedule();
  }

  // Swap local upload references for the stored image addresses the server assigned.
  adopt(layout) {
    if (!layout) return;
    const stored = new Map(layout.nodes.map(n => [n.id, n.image]));
    for (const n of this.editor.layout.nodes) {
      const image = stored.get(n.id);
      if (n.image?.startsWith('upload:') && image?.startsWith('/media/')) {
        n.image = image;
        this.editor.uploads.delete(n.id);
        this.editor.scene.dress(n);
      }
    }
    this.saved = refs(layout);
    const cover = this.form.elements.image;
    if (cover) cover.value = '';
  }

  failed(error, kind) {
    const offline = !navigator.onLine || error instanceof TypeError;
    if (!error.fatal) this.backup();
    if (kind === 'auto' && !error.fatal) {
      const delay = [5, 15, 30, 60][Math.min(this.retries++, 3)];
      this.show('error', `${offline ? 'Offline' : 'Save failed'} · retrying in ${delay}s · changes kept in this browser`);
      this.schedule(delay * 1000);
      return;
    }
    this.show('error', offline ? 'Offline · your changes are kept in this browser. Try again when connected.' : error.message);
    this.room.say(error.message);
  }

  ready() {
    const f = this.form.elements;
    const missing = ['title', 'category', 'body'].filter(key => !f[key].value.trim());
    if (!missing.length) return true;
    this.openDetails();
    this.form.reportValidity();
    this.show('error', 'Add a title, category and description before publishing');
    return false;
  }

  // ---- Recovery ----
  backup() {
    if (!this.backupKey || !this.dirty) return;
    try {
      localStorage.setItem(this.backupKey, JSON.stringify({at:Date.now(), fields:this.fields(), layout:this.editor.layout}));
    } catch {}
  }

  offerRecovery(pending) {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(this.backupKey) || 'null'); } catch {}
    const banner = $('.recover', this.root);
    const offer = (message, restore, discard) => {
      $('.recover-text', banner).textContent = message;
      $('[data-recover=restore]', banner).onclick = () => { restore(); banner.hidden = true; };
      $('[data-recover=discard]', banner).onclick = () => { discard(); banner.hidden = true; };
      banner.hidden = false;
    };
    if (local?.layout) {
      offer(`Unsaved work from ${new Date(local.at).toLocaleString([], {dateStyle:'medium', timeStyle:'short'})} was kept in this browser.`,
        () => this.apply(local.fields, local.layout, 'Recovered unsaved work · save to keep it'),
        () => { try { localStorage.removeItem(this.backupKey); } catch {} });
    } else if (pending) {
      offer('You have unpublished changes saved privately. Visitors still see the published version.',
        () => this.apply(pending, pending.layout, 'Unpublished changes restored · Save live changes to publish them'),
        () => fetch(`/theory/${this.theory}/pending/discard`, {method:'POST', headers:{Accept:'application/json'},
          body:new URLSearchParams({token:this.form.elements.token.value})}));
    }
  }

  apply(fields, layout, message) {
    this.editor.checkpoint();
    this.setFields(fields);
    this.editor.load(normalize(layout));
    this.touch();
    this.show('dirty', message);
  }

  // ---- Title, file menu and dialogs ----
  bindTitle() {
    const inline = $('.title-inline', this.root), field = this.form.elements.title;
    inline.value = field.value;
    inline.addEventListener('input', () => { field.value = inline.value; });
    field.addEventListener('input', () => { inline.value = field.value; });
  }

  openDetails() {
    const dialog = $('.case-details', this.root);
    if (!dialog.open) dialog.showModal();
  }

  bindFileMenu() {
    const actions = {
      details:() => this.openDetails(),
      versions:() => this.versions(),
      duplicate:() => this.duplicate(),
      delete:() => this.remove(),
      site:() => this.root.querySelector('.room-menu')?.click(),
    };
    for (const item of this.root.querySelectorAll('[data-file]')) {
      item.addEventListener('click', () => {
        item.closest('details')?.removeAttribute('open');
        actions[item.dataset.file]?.();
      });
    }
    this.editor.on('case-details', () => this.openDetails());
  }

  async post(url) {
    const response = await fetch(url, {method:'POST', headers:{Accept:'application/json'},
      body:new URLSearchParams({token:this.form.elements.token.value})});
    if (!response.ok) throw new Error(await response.text() || 'Request failed.');
    return response.json();
  }

  async duplicate() {
    if (!this.theory) return;
    if (this.dirty && !confirm('The copy is made from the last saved version. Unsaved changes are not included. Continue?')) return;
    try {
      this.dirty = false;
      location.assign((await this.post(`/theory/${this.theory}/duplicate`)).url);
    } catch (error) {
      this.dirty = true;
      this.room.say(error.message);
    }
  }

  async remove() {
    if (!this.theory || this.published) return;
    if (!confirm('Delete this draft and its images permanently?')) return;
    try {
      this.dirty = false;
      clearTimeout(this.timer);
      try { localStorage.removeItem(this.backupKey); } catch {}
      location.assign((await this.post(`/theory/${this.theory}/delete`)).url);
    } catch (error) {
      this.room.say(error.message);
    }
  }

  async versions() {
    const dialog = $('.versions', this.root), list = $('.version-list', dialog);
    list.textContent = 'Loading…';
    dialog.showModal();
    try {
      const response = await fetch(`/theory/${this.theory}/revisions`, {headers:{Accept:'application/json'}});
      const {revisions} = await response.json();
      list.replaceChildren();
      if (!revisions.length) list.textContent = 'No saved versions yet. Each manual save or publish adds one.';
      for (const revision of revisions) {
        const load = document.createElement('button');
        load.type = 'button';
        load.textContent = 'Load';
        load.addEventListener('click', () => this.loadVersion(revision, dialog));
        const row = document.createElement('div');
        row.className = 'version';
        row.append(Object.assign(document.createElement('span'), {textContent:when(revision.created)}),
          Object.assign(document.createElement('b'), {textContent:revision.published ? 'Published' : 'Draft'}),
          Object.assign(document.createElement('span'), {textContent:revision.title || 'Untitled'}), load);
        list.append(row);
      }
    } catch {
      list.textContent = 'Could not load versions. Check your connection.';
    }
  }

  async loadVersion(revision, dialog) {
    if (this.dirty && !confirm('Replace your unsaved changes with this version? You can undo afterwards.')) return;
    const response = await fetch(`/theory/${this.theory}/revisions/${revision.id}`, {headers:{Accept:'application/json'}});
    if (!response.ok) return this.room.say('Could not load that version.');
    const data = await response.json();
    dialog.close();
    this.apply(data, data.layout, `Loaded the version from ${when(revision.created)} · save to keep it`);
  }
}

// Step 1 asks for the case, step 2 picks a starter room. Creates a draft and opens the studio.
export function wizard(root, form) {
  const dialog = $('.wizard', root);
  const steps = dialog.querySelectorAll('.wizard-step');
  const choice = {preset:'classic', starter:'evidence'};
  const cards = (grid, options, key) => {
    for (const [value, option] of Object.entries(options)) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `preset-card ${key === 'preset' ? 'p' : 'st'}-${value}`;
      card.setAttribute('aria-pressed', value === choice[key]);
      card.innerHTML = '<span class="preset-art"></span><b></b><small></small>';
      card.querySelector('b').textContent = option.label;
      card.querySelector('small').textContent = option.note;
      card.addEventListener('click', () => {
        choice[key] = value;
        for (const other of grid.children) other.setAttribute('aria-pressed', other === card);
      });
      grid.append(card);
    }
  };
  cards($('.preset-grid', dialog), PRESETS, 'preset');
  cards($('.starter-grid', dialog), STARTERS, 'starter');
  const show = index => steps.forEach((step, i) => { step.hidden = i !== index; });
  const fields = [...steps[0].querySelectorAll('input, select, textarea')];
  $('[data-wizard=next]', dialog).addEventListener('click', () => {
    if (fields.every(field => field.reportValidity())) show(1);
  });
  $('[data-wizard=back]', dialog).addEventListener('click', () => show(0));
  $('[data-wizard=cancel]', dialog).addEventListener('click', () => location.assign('/'));
  dialog.addEventListener('cancel', e => e.preventDefault());
  $('[data-wizard=create]', dialog).addEventListener('click', async e => {
    const button = e.currentTarget, message = $('.wizard-error', dialog);
    button.disabled = true;
    message.textContent = 'Creating your case…';
    const data = new FormData(form);
    for (const field of fields) {
      if (field.type === 'file') {
        if (field.files[0]) data.set('image', field.files[0]);
      } else data.set(field.name.replace('wizard-', ''), field.value);
    }
    data.set('layout', JSON.stringify(starterLayout(choice.preset, choice.starter)));
    data.set('action', 'draft');
    try {
      const response = await fetch('/publish', {method:'POST', body:data, headers:{Accept:'application/json'}});
      if (!response.ok) throw new Error(await response.text() || 'Could not create the case.');
      location.assign((await response.json()).url);
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
    }
  });
  show(0);
  dialog.showModal();
}
