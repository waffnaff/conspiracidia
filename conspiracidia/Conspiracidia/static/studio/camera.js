import {clamp} from './model.js';

// Screen <-> world transform. Only explicit navigation changes it; object edits never do.
export class Camera {
  constructor(view, world, onChange) {
    Object.assign(this, {view, world, onChange, x:0, y:0, scale:1, max:4, inset:{top:0, right:0, bottom:0, left:0}});
    this.extents = {left:-1000, top:-1000, right:1000, bottom:1000, width:2000, height:2000};
    this.size = [view.clientWidth, view.clientHeight];
    this.queued = false;
    new ResizeObserver(() => this.resized()).observe(view);
  }

  get width() { return this.view.clientWidth; }
  get height() { return this.view.clientHeight; }

  min() {
    const r = this.extents;
    return clamp(Math.min(this.width / r.width, this.height / r.height) * .9, .02, 1);
  }

  toWorld(px, py) { return {x:(px - this.x) / this.scale, y:(py - this.y) / this.scale}; }
  toScreen(wx, wy) { return {x:wx * this.scale + this.x, y:wy * this.scale + this.y}; }

  // Point relative to the viewport from a pointer or mouse event.
  point(event) {
    const box = this.view.getBoundingClientRect();
    return {x:event.clientX - box.left, y:event.clientY - box.top};
  }

  center() {
    const i = this.inset;
    return this.toWorld((i.left + this.width - i.right) / 2, (i.top + this.height - i.bottom) / 2);
  }

  apply(animate = false) {
    const r = this.extents;
    const cx = this.width / 2, cy = this.height / 2;
    this.scale = clamp(this.scale, this.min(), this.max);
    this.x = clamp(this.x, cx - r.right * this.scale, cx - r.left * this.scale);
    this.y = clamp(this.y, cy - r.bottom * this.scale, cy - r.top * this.scale);
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.world.classList.add('glide');
      clearTimeout(this.glide);
      this.glide = setTimeout(() => this.world.classList.remove('glide'), 360);
    } else this.world.classList.remove('glide');
    this.world.style.transform = `translate(${this.x}px,${this.y}px) scale(${this.scale})`;
    this.world.style.setProperty('--zoom', this.scale);
    if (!this.queued) {
      this.queued = true;
      requestAnimationFrame(() => {
        this.queued = false;
        this.onChange?.();
      });
    }
  }

  zoomAt(factor, at = {x:this.width / 2, y:this.height / 2}, animate = false) {
    const next = clamp(this.scale * factor, this.min(), this.max);
    this.x = at.x - (at.x - this.x) * next / this.scale;
    this.y = at.y - (at.y - this.y) * next / this.scale;
    this.scale = next;
    this.apply(animate);
  }

  panBy(dx, dy) {
    this.x += dx;
    this.y += dy;
    this.apply();
  }

  lookAt(wx, wy, scale = this.scale, animate = true) {
    const i = this.inset;
    this.scale = clamp(scale, this.min(), this.max);
    this.x = (i.left + this.width - i.right) / 2 - wx * this.scale;
    this.y = (i.top + this.height - i.bottom) / 2 - wy * this.scale;
    this.apply(animate);
  }

  frame(r, {pad = 40, most = 1.25, animate = true} = {}) {
    const i = this.inset;
    const w = Math.max(80, this.width - i.left - i.right - pad * 2);
    const h = Math.max(80, this.height - i.top - i.bottom - pad * 2);
    this.lookAt(r.cx ?? (r.left + r.right) / 2, r.cy ?? (r.top + r.bottom) / 2,
      Math.min(most, w / Math.max(1, r.right - r.left), h / Math.max(1, r.bottom - r.top)), animate);
  }

  // Keep the same world point centred when the viewport changes size.
  resized() {
    const [w, h] = this.size;
    if (!w || !h) {
      this.size = [this.width, this.height];
      return;
    }
    const center = this.toWorld(w / 2, h / 2);
    this.size = [this.width, this.height];
    this.x = this.width / 2 - center.x * this.scale;
    this.y = this.height / 2 - center.y * this.scale;
    this.apply();
  }
}
