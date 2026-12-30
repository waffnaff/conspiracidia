const root = document.documentElement;
const lamp = document.querySelector('#lamp');
lamp.onclick = () => {
  const on = lamp.getAttribute('aria-pressed') !== 'true';
  lamp.setAttribute('aria-pressed', on);
  try { localStorage.setItem('conspiracidia-lamp', on ? 'on' : 'off'); } catch {}
};
document.addEventListener('pointermove', event => {
  if (event.pointerType !== 'mouse') return;
  root.style.setProperty('--x', `${event.clientX}px`);
  root.style.setProperty('--y', `${event.clientY}px`);
});

document.addEventListener('keydown', event => {
  if (event.key === '/' && !event.target.isContentEditable && !event.target.matches('input,textarea,select')) {
    event.preventDefault();
    document.querySelector('.search input').focus();
  }
});

const folder = document.querySelector('.folder .account');
if (folder) {
  const setFolder = open => folder.setAttribute('aria-expanded', open);
  folder.onclick = () => setFolder(folder.getAttribute('aria-expanded') !== 'true');
  document.addEventListener('click', event => {
    if (!event.target.closest('.folder')) setFolder(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') setFolder(false);
  });
}

for (const button of document.querySelectorAll('.like')) {
  button.onclick = async () => {
    button.disabled = true;
    try {
      const token = document.querySelector('meta[name=token]').content;
      const response = await fetch(`/theory/${button.dataset.id}`, {
        method: 'POST', body: new URLSearchParams({token})
      });
      if (response.redirected) {
        location.assign(response.url);
        return;
      }
      if (!response.ok) throw new Error('Reload the page and try again.');
      const data = await response.json();
      button.setAttribute('aria-pressed', data.liked);
      button.querySelector('b').textContent = data.likes.toLocaleString('en-US');
    } catch (error) {
      alert(`Could not update like. ${error.message}`);
    } finally {
      button.disabled = false;
    }
  };
}

// Layer irregular cork chips and fine paper grain into small repeating tiles.
const tile = document.createElement('canvas');
tile.width = tile.height = 420;
const ctx = tile.getContext('2d');
const random = Math.random;
const grain = ctx.createImageData(420,420);
for (let i=0; i<grain.data.length; i+=4) {
  const tone = random() > .5 ? 255 : 0;
  grain.data.set([tone,tone,tone,random()*27], i);
}
ctx.putImageData(grain,0,0);
root.style.setProperty('--grain', `url(${tile.toDataURL()})`);
if (document.querySelector('.studio-room')) {
  ctx.fillStyle = '#a57045';
  ctx.fillRect(0,0,420,420);
  for (let i=0; i<25000; i++) {
    const x = random()*420, y = random()*420;
    const size = 1 + random()**3 * 7;
    ctx.fillStyle = random() < .48 ? `rgba(51,19,4,${random()*.46})` : `rgba(251,192,123,${random()*.5})`;
    ctx.beginPath();
    for(let j=0; j<6; j++) {
      ctx.lineTo(x + Math.cos(j)*size*random(), y + Math.sin(j)*size*random());
    }
    ctx.fill();
  }
  const cork = ctx.getImageData(0,0,420,420);
  for (let i=0; i<cork.data.length; i+=4) {
    const delta = random()*46-23;
    for(let c=0; c<3; c++) cork.data[i+c] += delta;
  }
  ctx.putImageData(cork,0,0);
  root.style.setProperty('--cork', `url(${tile.toDataURL('image/jpeg',.94)})`);
}
