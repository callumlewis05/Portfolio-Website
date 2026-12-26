const svg = document.querySelector('#projects-title');
// Stop flash at the start (wait for js to load to make svg visible)
// setTimeout(100).then(()  => {
//   svg.style.opacity = 1;
// })
svg.style.opacity = 1;

// Only pick original paths (in case you ever re-run the script)
const originalPaths = Array.from(svg.querySelectorAll('path:not(.base):not(.top)'));

const HITBOX_PADDING = 10;

// Wave timings
const WAVE_STEP_DELAY  = 250; // time between each outward "ring"

// redirect() (home.js) adds .page-leaving to <body> and draws the title out.
// From then on the hover wave must not touch the letters.
const isLeaving = () => document.body.classList.contains('page-leaving');

// Helper: create SVG element
function svgEl(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  return el;
}

// Group paths by letter key
function letterKeyFor(path, fallbackKey) {
  if (path.dataset.letter) return path.dataset.letter;
  const cls = Array.from(path.classList).find(c => c.startsWith('letter-'));
  if (cls) return cls; // e.g. "letter-O"
  return fallbackKey;  // singletons
}

const groups = new Map();
originalPaths.forEach((p, i) => {
  const key = letterKeyFor(p, `__single_${i}`);
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(p);
});

// We’ll store per-letter data here (in DOM order)
const letters = [];

// ---- Wave controller (global) ----
let waveTimers = [];
let waveToken = 0;
let activeCenterIndex = null;

function clearWaveTimers() {
  waveTimers.forEach(clearTimeout);
  waveTimers = [];
}

function setLetterState(letterRec, on) {
  // "on" means apply hover state (your existing behavior: hide tops)
  if (isLeaving()) return;
  letterRec.desired = on;

  if (letterRec.g.dataset.ready !== '1') return;
  const val = on ? (t => t.dataset.len) : (() => '0');
  letterRec.tops.forEach(t => {
    t.style.strokeDashoffset = on ? t.dataset.len : '0';
  });
}

function startWaveFrom(centerIdx) {
  if (isLeaving()) return;
  activeCenterIndex = centerIdx;
  waveToken++;
  const token = waveToken;

  clearWaveTimers();

  // Center reacts immediately (like your old hover)
  setLetterState(letters[centerIdx], true);

  const maxDist = Math.max(centerIdx, (letters.length - 1) - centerIdx);

  // After 0.1s, expand outward: dist 1,2,3...
  for (let dist = 1; dist <= maxDist; dist++) {
    const delay = (dist - 1) * WAVE_STEP_DELAY;
    waveTimers.push(setTimeout(() => {
      if (token !== waveToken || activeCenterIndex !== centerIdx) return;

      const left = centerIdx - dist;
      const right = centerIdx + dist;

      if (left >= 0) setLetterState(letters[left], true);
      if (right < letters.length) setLetterState(letters[right], true);
    }, delay));
  }
}

function reverseWaveFrom(centerIdx) {
  // If you want leave to always run, even if the active center changed,
  // comment out the next line.
  if (isLeaving() || activeCenterIndex !== centerIdx) return;

  waveToken++;
  const token = waveToken;

  clearWaveTimers();

  const maxDist = Math.max(centerIdx, (letters.length - 1) - centerIdx);

  // Turn off from center outward: 0, 1, 2, ...
  for (let dist = 0; dist <= maxDist; dist++) {
    const delay = dist * WAVE_STEP_DELAY;

    waveTimers.push(setTimeout(() => {
      if (token !== waveToken) return;

      const left = centerIdx - dist;
      const right = centerIdx + dist;

      if (dist === 0) {
        setLetterState(letters[centerIdx], false);
      } else {
        if (left >= 0) setLetterState(letters[left], false);
        if (right < letters.length) setLetterState(letters[right], false);
      }

      // Only clear at the very end
      if (dist === maxDist) activeCenterIndex = null;
    }, delay));
  }
}


// ---- Build one stroke-group + hitbox per letter ----
for (const [key, paths] of groups.entries()) {
  // Compute union bbox from the ORIGINAL paths (they are in DOM right now)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  paths.forEach(p => {
    const bb = p.getBBox();
    minX = Math.min(minX, bb.x);
    minY = Math.min(minY, bb.y);
    maxX = Math.max(maxX, bb.x + bb.width);
    maxY = Math.max(maxY, bb.y + bb.height);
  });

  const g = svgEl('g', { class: 'stroke-group' });
  g.dataset.letter = key;

  // Replace the first path with the group, remove the rest
  const first = paths[0];
  first.replaceWith(g);
  for (let i = 1; i < paths.length; i++) paths[i].remove();

  // Create ONE hitbox for the whole letter
  const hitbox = svgEl('rect', {
    class: 'hitbox',
    x: minX - HITBOX_PADDING,
    y: minY - HITBOX_PADDING,
    width: (maxX - minX) + HITBOX_PADDING * 2,
    height: (maxY - minY) + HITBOX_PADDING * 2,
  });
  g.appendChild(hitbox);

  // Record (used by wave logic)
  const letterRec = {
    g,
    hitbox,
    tops: [],
    bases: [],
    desired: false, // whether we WANT hover-state once ready
    drawing: false, // true while the draw-in is running (see drawTitleIn)
    pending: 0,     // strokes still drawing in
  };
  const myIndex = letters.length;
  letters.push(letterRec);
  hitbox.dataset.index = String(myIndex);

  // Recreate each path inside this letter group (base + top)
  paths.forEach((orig) => {
    const base = orig.cloneNode(true);
    base.classList.add('base');

    const top = orig.cloneNode(true);
    top.classList.add('top');

    g.appendChild(base);
    g.appendChild(top);

    const len = top.getTotalLength();
    top.dataset.len = String(len);
    top.style.strokeDasharray = `${len}`;
    letterRec.tops.push(top);
    letterRec.bases.push(base);

    // Draw-in finished for this stroke: show its orange base, and once the
    // whole letter is drawn, let the hover wave use it. Hover transitions also
    // end here, so only count while a draw-in is running.
    top.addEventListener('transitionend', (e) => {
      if (e.propertyName !== 'stroke-dashoffset') return;
      if (!letterRec.drawing || isLeaving()) return;
      base.style.opacity = '1';

      if (--letterRec.pending > 0) return;
      letterRec.drawing = false;
      g.dataset.ready = '1';

      // If a wave wants this letter "on" already, apply now
      if (letterRec.desired) {
        letterRec.tops.forEach(t => (t.style.strokeDashoffset = t.dataset.len));
      }
    });
  });

  // Hook into wave behavior
  hitbox.addEventListener('pointerenter', () => startWaveFrom(myIndex));
  hitbox.addEventListener('pointerleave', () => reverseWaveFrom(myIndex));
}

// Draw the title in from scratch: on first load, and again whenever the page
// is shown after leaving (the exit leaves the title drawn out).
function drawTitleIn() {
  // Drop any hover wave still running from before
  waveToken++;
  clearWaveTimers();
  activeCenterIndex = null;

  // Jump to the hidden state without transitions...
  letters.forEach(rec => {
    rec.desired = false;
    rec.drawing = true;
    rec.pending = rec.tops.length;
    rec.g.dataset.ready = '0';
    rec.bases.forEach(b => { b.style.transition = 'none'; b.style.opacity = '0'; });
    rec.tops.forEach(t => { t.style.transition = 'none'; t.style.strokeDashoffset = t.dataset.len; });
  });
  svg.getBoundingClientRect(); // commit the hidden state

  // ...then restore the CSS transitions and draw in on the next frame
  letters.forEach(rec => {
    rec.bases.forEach(b => { b.style.transition = ''; });
    rec.tops.forEach(t => { t.style.transition = ''; });
  });
  requestAnimationFrame(() => {
    letters.forEach(rec => rec.tops.forEach(t => { t.style.strokeDashoffset = '0'; }));
  });
}

drawTitleIn();

// document.querySelectorAll(".project-row").forEach(row => {
//   const img = row.querySelector(".gif");
//   if (!img) return; // this row has no gif

//   const still = img.dataset.still;
//   const anim  = img.dataset.anim;
//   if (!still || !anim) return;

//   row.addEventListener("mouseenter", () => { img.src = anim; });
//   row.addEventListener("mouseleave", () => { img.src = still; });
// });

document.querySelectorAll(".row-inner-container").forEach(row => {
  const vids = row.querySelectorAll("video");
  if (!vids) return;

  vids.forEach(v => {
    v.pause(); // ensure paused initially
    row.addEventListener("mouseenter", () => {v.play(); vids[0].classList.add('hi')});
    row.addEventListener("mouseleave", () => {v.pause(); vids[0].classList.remove('hi')}); // holds current frame
  })
});

// Coming back with the browser's Back/Forward buttons can restore this page
// exactly as it was left: exit finished, title drawn out, maybe mid-hover.
// Drop the exit class so the entrance plays again, and redraw the title.
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  document.body.classList.remove('page-leaving');
  drawTitleIn();
});
