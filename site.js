// The Good News site: card previews that turn their pages on hover, and the reader.
// The list of papers comes from papers.js (written by build_site.py).
const PAPERS = window.PAPERS || {};
const SITE_URL = "https://ohanaofgod.com/";
const RATIO = 198 / 306; // page width / height
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad = (n) => String(n).padStart(2, "0");
const pageSrc = (id, n, card) => `pages/${id}/${pad(n)}${card ? "-card" : ""}.webp`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // after the next paint
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const decoded = new Map();
function ready(src) {
  if (!decoded.has(src)) {
    const im = new Image();
    im.src = src;
    decoded.set(src, im.decode().catch(() => {}));
  }
  return decoded.get(src);
}

// A book that shows one page, or two-page spreads, and turns its pages with a 3D page turn.
class FlipBook {
  constructor(el, { card = false, duration = 750, onChange = () => {} } = {}) {
    this.el = el;
    this.card = card;
    this.duration = reduceMotion ? 0 : duration;
    this.onChange = onChange;
    this.left = el.querySelector(".slot.left img");
    this.right = el.querySelector(".slot.right img");
    this.gutter = el.querySelector(".gutter");
    this.spread = false;
    this.view = 0;
    this.busy = false;
    this.queued = 0;
  }
  open(id, page = 1) {
    this.id = id;
    this.N = PAPERS[id].pages;
    this.view = this.viewOf(page);
    this.paint();
  }
  setSpread(on) {
    if (on === this.spread) return;
    const first = this.id ? this.firstPage() : 1;
    this.spread = on;
    this.el.classList.toggle("spread", on);
    if (this.id) { this.view = this.viewOf(first); this.paint(); }
  }
  // spreads: [-,1] [2,3] ... [N,-]   single pages: [1] [2] ... [N]
  viewOf(n) { return this.spread ? Math.floor(n / 2) : n - 1; }
  lastView() { return this.spread ? Math.floor(this.N / 2) : this.N - 1; }
  pagesOf(v) {
    if (!this.spread) return [null, v + 1];
    return [v === 0 ? null : 2 * v, 2 * v + 1 <= this.N ? 2 * v + 1 : null];
  }
  firstPage() { const [l, r] = this.pagesOf(this.view); return l || r; }
  open2(v) { const [l, r] = this.pagesOf(v); return this.spread && !!l && !!r; } // two pages open, so a fold shows
  shiftOf(v) { // centre the book when only the front or back page shows
    if (!this.spread) return 0;
    const [l, r] = this.pagesOf(v);
    return !l ? -25 : !r ? 25 : 0;
  }
  src(n) { return pageSrc(this.id, n, this.card); }
  setImg(img, n) {
    if (!img) return;
    img.parentElement.hidden = !n;
    if (n) { img.src = this.src(n); img.alt = `${PAPERS[this.id].title}, page ${n}`; }
  }
  paint() {
    const [l, r] = this.pagesOf(this.view);
    this.setImg(this.left, l);
    this.setImg(this.right, r);
    this.el.classList.toggle("both", this.open2(this.view));
    this.el.style.transform = `translateX(${this.shiftOf(this.view)}%)`;
    this.onChange(this);
    for (const v of [this.view + 1, this.view + 2, this.view - 1]) {
      if (v >= 0 && v <= this.lastView()) for (const n of this.pagesOf(v)) if (n) ready(this.src(n));
    }
  }
  jump(v) { // straight to a view, no turn (used to go back to the front page)
    this.view = Math.max(0, Math.min(this.lastView(), v));
    this.paint();
  }
  async turn(dir) {
    if (!this.id) return;
    if (this.busy) { this.queued = Math.max(-6, Math.min(6, this.queued + dir)); return; }
    const v1 = this.view, v2 = v1 + dir;
    if (v2 < 0 || v2 > this.lastView()) { this.queued = 0; return; }
    this.busy = true;
    const [l1, r1] = this.pagesOf(v1), [l2, r2] = this.pagesOf(v2);
    const needed = [l1, r1, l2, r2].filter(Boolean).map((n) => ready(this.src(n)));
    await Promise.race([Promise.all(needed), sleep(1500)]);
    if (!this.duration) { this.jump(v2); this.busy = false; return this.runQueued(); }

    // front/back = the two sides of the turning leaf. Each side carries the same shadow and fold
    // shading as the page it copies, so the leaf matches the page under it where it starts and ends.
    const g1 = this.open2(v1), g2 = this.open2(v2);
    let side = "right", front, back = null, from = 0, to, frontCls = "", backCls = "", under;
    const look = (right, open) => (!this.spread ? "" : !open ? "solo" : right ? "pr" : "pl");
    if (this.spread) {
      if (dir > 0) { front = r1; back = l2; to = -180; under = () => this.setImg(this.right, r2); frontCls = look(true, g1); backCls = look(false, g2); }
      else { side = "left"; front = l1; back = r2; to = 180; under = () => this.setImg(this.left, l2); frontCls = look(false, g1); backCls = look(true, g2); }
    } else if (dir > 0) { front = r1; to = -180; under = () => this.setImg(this.right, r2); }
    else { front = r2; from = -180; to = 0; under = () => {}; } // the earlier page swings back in over this one

    const leaf = document.createElement("span");
    leaf.className = `leaf ${side}`;
    const face = (n, cls) => `<span class="face ${cls}">${n ? `<img src="${this.src(n)}" alt="">` : ""}<i class="fold"></i><i class="shade"></i></span>`;
    leaf.innerHTML = face(front, `front ${frontCls}`) + face(back, `back ${backCls}`);
    leaf.style.transform = `rotateY(${from}deg)`;
    this.el.appendChild(leaf);
    // let the leaf paint over the page it copies before anything underneath changes
    await Promise.all([...leaf.querySelectorAll("img")].map((im) => im.decode().catch(() => {})));
    await nextFrame();
    under();
    this.el.classList.toggle("both", g2); // page shadows ease to the new spread while the leaf turns

    const opts = { duration: this.duration, easing: "cubic-bezier(.45,.05,.3,1)", fill: "forwards" };
    const lifting = Math.abs(to) > Math.abs(from);
    const [fs, bs] = leaf.querySelectorAll(".shade");
    const anims = [
      leaf.animate([{ transform: `rotateY(${from}deg)` }, { transform: `rotateY(${to}deg)` }], opts),
      fs.animate([{ opacity: lifting ? 0 : 0.5 }, { opacity: lifting ? 0.5 : 0 }], opts),
      bs.animate([{ opacity: lifting ? 0.5 : 0 }, { opacity: lifting ? 0 : 0.5 }], opts),
    ];
    // the fold between the pages fades in or out during the turn, not after it
    if (this.gutter && g1 !== g2) anims.push(this.gutter.animate([{ opacity: +g1 }, { opacity: +g2 }], opts));
    const s1 = this.shiftOf(v1), s2 = this.shiftOf(v2);
    if (s1 !== s2) anims.push(this.el.animate([{ transform: `translateX(${s1}%)` }, { transform: `translateX(${s2}%)` }], opts));
    await Promise.all(anims.map((a) => a.finished.catch(() => {})));
    this.view = v2;
    this.paint(); // the pages under the leaf now show where it landed
    await Promise.all([this.left, this.right].filter((im) => im && !im.parentElement.hidden).map((im) => im.decode().catch(() => {})));
    await nextFrame();
    anims.forEach((a) => a.cancel());
    leaf.remove();
    this.busy = false;
    this.runQueued();
  }
  runQueued() { if (!this.queued) return; const d = Math.sign(this.queued); this.queued -= d; this.turn(d); }
}

// ---------------------------------------------------------------- card previews
for (const btn of document.querySelectorAll(".mini")) {
  const book = new FlipBook(btn.querySelector(".book"), { card: true, duration: 650 });
  book.open(btn.dataset.open, 1);
  let hovering = false, timer = null;
  const step = async () => {
    if (!hovering) return;
    if (book.view >= book.lastView()) {
      await sleep(600);
      if (!hovering) return;
      book.jump(0);
      book.el.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 300 });
    } else {
      await book.turn(1);
    }
    timer = setTimeout(step, 500);
  };
  btn.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse" || reduceMotion) return;
    hovering = true;
    for (let n = 2; n <= Math.min(4, book.N); n++) ready(book.src(n));
    clearTimeout(timer);
    timer = setTimeout(step, 300);
  });
  btn.addEventListener("pointerleave", () => {
    hovering = false;
    clearTimeout(timer);
    const back = () => {
      if (book.busy) return setTimeout(back, 80);
      if (!hovering && book.view !== 0) {
        book.jump(0);
        book.el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 250 });
      }
    };
    back();
  });
}

// ---------------------------------------------------------------- download menus
const DL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20"><path d="M12 3v12m0 0l-5-5m5 5l5-5M4 20h16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function downloadMenu(id) {
  const p = PAPERS[id];
  const links = p.prints.map((d) => `<a href="${d.href}" download>${esc(d.label)}</a>`).join("");
  return `<details class="dl in-viewer"><summary aria-label="Download ${esc(p.title)}">${DL_ICON}<span>Download</span></summary>` +
    `<div class="dl-menu"><p>Print, both sides</p>${links}<p>Read on screen</p>` +
    `<a href="${p.reading}" download>Reading copy (PDF)</a><a class="dl-help" href="#print">How to print and fold</a></div></details>`;
}
document.addEventListener("click", (e) => {
  for (const d of document.querySelectorAll("details.dl[open]")) if (!d.contains(e.target)) d.open = false;
});

// ---------------------------------------------------------------- copy link buttons
document.addEventListener("click", async (e) => {
  const b = e.target.closest(".copy");
  if (!b || !b.dataset.link) return;
  const link = b.dataset.link;
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    window.prompt("Copy this link:", link);
    return;
  }
  const old = b.textContent;
  b.textContent = "Copied!";
  b.classList.add("done");
  setTimeout(() => { b.textContent = old; b.classList.remove("done"); }, 1800);
});

// ---------------------------------------------------------------- the reader
const dlg = document.querySelector(".viewer");
const area = dlg.querySelector(".viewer-book-area");
const prevBtn = dlg.querySelector(".viewer-nav.prev");
const nextBtn = dlg.querySelector(".viewer-nav.next");
const big = new FlipBook(dlg.querySelector(".book.big"), { duration: 800, onChange: updateBar });

function updateBar(book) {
  const p = PAPERS[book.id];
  const [l, r] = book.pagesOf(book.view);
  dlg.querySelector(".viewer-count").textContent = l && r ? `Pages ${l}-${r} of ${p.pages}` : `Page ${l || r} of ${p.pages}`;
  prevBtn.disabled = book.view === 0;
  nextBtn.disabled = book.view === book.lastView();
}

function layout() {
  const w = area.clientWidth, h = area.clientHeight;
  const single = Math.min(h, w / RATIO), spread = Math.min(h, w / (2 * RATIO));
  const useSpread = w >= 640 && spread >= 0.75 * single;
  const ph = Math.floor(useSpread ? spread : single), pw = Math.floor(ph * RATIO);
  big.el.style.width = `${useSpread ? 2 * pw : pw}px`;
  big.el.style.height = `${ph}px`;
  big.setSpread(useSpread);
}

function openReader(id, setHash = true) {
  const p = PAPERS[id];
  if (!p) return;
  dlg.querySelector(".viewer-title").textContent = p.title;
  dlg.querySelector(".viewer-title").lang = p.lang;
  dlg.querySelector(".viewer-dl").innerHTML = downloadMenu(id);
  dlg.querySelector(".viewer-copy").dataset.link = `${SITE_URL}#${id}`;
  if (!dlg.open) dlg.showModal();
  layout();
  big.open(id, 1);
  if (setHash) history.replaceState(null, "", `#${id}`);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-open]");
  if (b) openReader(b.dataset.open);
});
prevBtn.addEventListener("click", () => big.turn(-1));
nextBtn.addEventListener("click", () => big.turn(1));
dlg.querySelector(".viewer-close").addEventListener("click", () => dlg.close());
dlg.addEventListener("close", () => {
  if (PAPERS[location.hash.slice(1)]) history.replaceState(null, "", location.pathname + location.search);
});
dlg.addEventListener("click", (e) => { if (e.target.closest('a[href="#print"]')) dlg.close(); });
document.addEventListener("keydown", (e) => {
  if (!dlg.open) return;
  if (e.key === "ArrowLeft") { e.preventDefault(); big.turn(-1); }
  if (e.key === "ArrowRight") { e.preventDefault(); big.turn(1); }
});
addEventListener("resize", () => { if (dlg.open) layout(); });

// tap a page: right page (or right side of a single page) = next, left = back
let swiped = false;
big.el.addEventListener("click", (e) => {
  if (swiped) return;
  if (big.spread) {
    const slot = e.target.closest(".slot");
    if (slot) big.turn(slot.classList.contains("left") ? -1 : 1);
  } else {
    const r = big.el.getBoundingClientRect();
    big.turn(e.clientX < r.left + r.width * 0.35 ? -1 : 1);
  }
});
// swipe left / right
let x0 = null;
area.addEventListener("pointerdown", (e) => { x0 = e.clientX; swiped = false; });
area.addEventListener("pointerup", (e) => {
  if (x0 === null) return;
  const dx = e.clientX - x0;
  x0 = null;
  if (Math.abs(dx) > 40) { swiped = true; big.turn(dx < 0 ? 1 : -1); }
});
area.addEventListener("dragstart", (e) => e.preventDefault());

// direct links: ohanaofgod.com/#khmer-good-news opens that paper
function openFromHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  if (PAPERS[id]) openReader(id, false);
}
addEventListener("hashchange", openFromHash);
openFromHash();
