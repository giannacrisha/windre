/* Windre widget core. Zero dependencies. Mounts nothing until a [data-windre] element is activated. */

type Kind = "frozen" | "image" | "live";
interface Entry { id: string; label?: string; date: string; kind: Kind; html?: string; poster?: string; image?: string; url?: string }
interface Manifest { captureViewport?: { width: number; height: number }; entries: Entry[] }

export interface WindreApi {
  open(): Promise<void>;
  close(): void;
  toggle(): void;
  goTo(id: string): Promise<void>;
  destroy(): void;
}

const MOVE_MS = 520;
const FADE_MS = 240;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const SEL = "[data-windre]";
const X_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const chev = (d: string) => `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** True inside the live preview iframe, or anywhere framed: never mount there. */
export function guarded(): boolean {
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true;
  }
  return new URLSearchParams(location.search).get("windre") === "off";
}

export function formatDate(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  try {
    return new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  } catch {
    return `${MONTHS[m - 1]} ${y}`;
  }
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export function boot(baseUrl: string): WindreApi | null {
  if (guarded() || (window as any).windre) return null;
  const base = new URL(baseUrl, location.href).href.replace(/\/?$/, "/");
  const doc = document;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  let loading: Promise<{ m: Manifest; css: string } | null> | null = null;
  const load = () =>
    (loading ??= Promise.all([
      fetch(base + "manifest.json").then((r) => (r.ok ? r.json() : Promise.reject())),
      fetch(base + "widget.css").then((r) => (r.ok ? r.text() : Promise.reject())),
    ])
      .then(([m, css]) => {
        if (!m || !Array.isArray(m.entries) || !m.entries.length) throw 0;
        return { m: m as Manifest, css: css as string };
      })
      // A broken archive must never break the host site: go quiet.
      .catch(() => (stopListening(), null)));

  /* ---------- triggers ---------- */

  const upgrade = () =>
    doc.querySelectorAll(SEL).forEach((el) => {
      if (!el.matches("button,a[href],input,select,textarea,[tabindex]")) {
        el.setAttribute("tabindex", "0");
        if (!el.hasAttribute("role")) el.setAttribute("role", "button");
      }
    });
  const onDocClick = (e: MouseEvent) => {
    const t = (e.target as Element | null)?.closest?.(SEL);
    if (!t || (ui && ui.host.contains(t))) return;
    e.preventDefault();
    ui ? close() : open(t);
  };
  const onDocKeyTrigger = (e: KeyboardEvent) => {
    const t = e.target as Element;
    if ((e.key === "Enter" || e.key === " ") && t.matches?.(SEL) && t.getAttribute("role") === "button" && t.tagName !== "BUTTON") {
      e.preventDefault();
      ui ? close() : open(t);
    }
  };
  const observer = new MutationObserver(upgrade);

  function startListening() {
    doc.addEventListener("click", onDocClick, true);
    doc.addEventListener("keydown", onDocKeyTrigger, true);
    observer.observe(doc.documentElement, { childList: true, subtree: true });
    upgrade();
    if (!doc.querySelector(SEL)) {
      console.info("windre: add a data-windre attribute to any element to use it as the time-travel trigger.");
    } else {
      const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1200));
      idle(() => load());
    }
  }
  function stopListening() {
    doc.removeEventListener("click", onDocClick, true);
    doc.removeEventListener("keydown", onDocKeyTrigger, true);
    observer.disconnect();
  }

  /* ---------- open state ---------- */

  type UI = ReturnType<typeof build>;
  let ui: UI | null = null;
  let opening = false;

  function build(m: Manifest, css: string, trigger: Element | null) {
    const entries = m.entries;
    const n = entries.length;
    const cap = m.captureViewport?.width || 1440;
    const liveIdx = entries.findIndex((e) => e.kind === "live");
    const start = liveIdx >= 0 ? liveIdx : n - 1;
    const sx = scrollX, sy = scrollY;
    const html = doc.documentElement, body = doc.body;
    const prevOverflow = [html.style.overflow, body.style.overflow];

    const label = (i: number) => (i === n - 1 && entries[i].kind === "live" ? "Now" : formatDate(entries[i].date));
    const valueText = (i: number) => {
      const d = label(i), l = (entries[i].label || "").trim();
      return l && l !== d ? `${d}, ${l}` : d;
    };

    const host = h("div", "", { id: "windre-root", style: "all:initial;position:fixed;inset:0;z-index:2147483647;display:block" });
    const root = host.attachShadow({ mode: "open" });
    const style = h("style");
    style.textContent = css;
    const overlay = h("div", "windre-overlay", { role: "dialog", "aria-modal": "true", "aria-label": "Past versions of this site" });
    const pane = h("div", "windre-pane");
    const box = h("div", "windre-frame");
    const closeBtn = h("button", "windre-close", { type: "button", "aria-label": "Close and return to the current site" });
    closeBtn.innerHTML = X_ICON;
    box.append(closeBtn);

    const scrub = h("div", "windre-scrubber");
    const rail = h("div", "windre-rail", {
      role: "slider", tabindex: "0", "aria-label": "Site version",
      "aria-valuemin": "0", "aria-valuemax": String(n - 1), "aria-orientation": "horizontal",
    });
    /* The rail is a ruler: one tick per month from the oldest version to now. Versions are
       the tall ticks, the amber tick is the handle. Spacing follows real time. */
    const mi = (d: string) => { const [y, m] = d.split("-").map(Number); return y * 12 + m - 1; };
    const months = entries.map((e) => mi(e.date));
    const span = Math.max(0, months[n - 1] - months[0]);
    const T = Math.min(121, Math.max(41, span + 1));
    const at = months.map((m, i) => Math.round(span ? ((m - months[0]) / span) * (T - 1) : n === 1 ? (T - 1) / 2 : (i / (n - 1)) * (T - 1)));
    for (let i = 1; i < n; i++) at[i] = Math.max(at[i], at[i - 1] + 1); // never share a tick
    for (let i = n - 1; i >= 0; i--) at[i] = Math.min(at[i], T - 1 - (n - 1 - i));
    const tickPct = (u: number) => `${(u / (T - 1)) * 100}%`;
    /** fractional version index -> tick position, and back */
    const uOf = (p: number) => { const a = Math.floor(p), b = Math.min(n - 1, a + 1); return at[a] + (at[b] - at[a]) * (p - a); };
    const pOf = (u: number) => {
      if (n === 1 || u <= at[0]) return 0;
      for (let i = 1; i < n; i++) if (u <= at[i]) return i - 1 + (u - at[i - 1]) / (at[i] - at[i - 1]);
      return n - 1;
    };

    rail.style.width = `${(T - 1) * 7}px`;
    const ticks = Array.from({ length: T }, (_, u) => {
      const t = h("span", at.includes(u) ? "windre-tick windre-major" : "windre-tick");
      t.style.left = tickPct(u);
      rail.append(t);
      return t;
    });
    const handle = h("div", "windre-handle");
    const tip = h("div", "windre-tip", { "aria-hidden": "true" });
    const tipImg = h("img", "", { alt: "", decoding: "async" });
    const tipDate = h("span", "windre-tip-date");
    const tipLabel = h("span", "windre-tip-label");
    tip.append(tipImg, tipDate, tipLabel);
    rail.append(handle, tip);

    let hot = -1;
    /** Float the label over tick `u`. On a version tick it names the version and previews it. */
    function point(u: number, preview: boolean) {
      u = Math.max(0, Math.min(T - 1, Math.round(u)));
      const i = at.indexOf(u);
      if (hot >= 0) ticks[hot].classList.remove("windre-hot");
      ticks[(hot = u)].classList.add("windre-hot");
      tip.style.left = tickPct(u);
      if (i >= 0) {
        tipDate.textContent = label(i);
        const l = (entries[i].label || "").trim();
        tipLabel.textContent = l && l !== label(i) ? l : "";
      } else {
        tipDate.textContent = span
          ? formatDate(((m) => `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`)(months[0] + Math.round((u / (T - 1)) * span)))
          : label(Math.round(pOf(u)));
        tipLabel.textContent = "";
      }
      const poster = i >= 0 && preview ? entries[i].poster : "";
      if (poster) tipImg.src = base + poster;
      tip.classList.toggle("windre-has-img", !!poster);
    }
    scrub.append(rail);

    const stepper = h("div", "windre-stepper");
    const prev = h("button", "windre-step", { type: "button", "aria-label": "Older version" });
    const next = h("button", "windre-step", { type: "button", "aria-label": "Newer version" });
    prev.innerHTML = chev("M11 4L6 9l5 5");
    next.innerHTML = chev("M7 4l5 5-5 5");
    const stepLabel = h("span", "windre-step-label", { "aria-live": "polite" });
    stepper.append(prev, stepLabel, next);

    overlay.append(pane, box, scrub, stepper);
    root.append(style, overlay);

    /* layers: each version lives in its own stacked layer; only opacity changes */
    const layers = new Map<number, HTMLDivElement>();
    let live: HTMLIFrameElement | null = null;

    function scroller(src?: string) {
      const s = h("div", "windre-scroll");
      if (src) s.append(h("img", "", { src: base + src, alt: "" }));
      return s;
    }
    function hook(f: HTMLIFrameElement) {
      try { f.contentWindow!.addEventListener("keydown", onFrameKey); } catch { /* cross-origin */ }
    }
    function mount(i: number) {
      if (i < 0 || i >= n || layers.has(i)) return;
      const e = entries[i];
      const L = h("div", "windre-layer");
      L.style.opacity = "0";
      if (e.kind === "live") {
        const u = new URL(location.href);
        u.searchParams.set("windre", "off");
        live = h("iframe", "windre-live", { sandbox: "allow-same-origin allow-scripts allow-forms", title: "Current site", tabindex: "-1", src: u.href });
        live.addEventListener("load", () => hook(live!));
        L.append(live);
      } else {
        const stage = h("div", "windre-stage");
        if (e.poster) stage.style.backgroundImage = `url("${base + e.poster}")`;
        if (e.kind === "frozen" && e.html) {
          const f = h("iframe", "", { sandbox: "allow-same-origin", title: valueText(i), tabindex: "-1", src: base + e.html });
          f.addEventListener("load", () => {
            let ok = false;
            try { ok = !!f.contentDocument?.querySelector('meta[http-equiv="Content-Security-Policy"]'); } catch { /* blocked */ }
            if (ok) { stage.classList.add("windre-loaded"); hook(f); }
            else f.replaceWith(scroller(e.poster)); // snapshot missing or broken: fall back to the poster
          });
          stage.append(f);
        } else stage.append(scroller(e.image || e.poster));
        L.append(stage);
      }
      layers.set(i, L);
      pane.append(L);
    }

    let cur = start, settleT = 0;
    function show(p: number, animate: boolean) {
      // p may be fractional while dragging: crossfade the two neighbours.
      const a = Math.floor(p), b = Math.min(n - 1, a + 1), t = p - a, k = Math.round(p);
      for (let i = a - 1; i <= b + 1; i++) mount(i);
      const anim = animate && !reduce.matches;
      layers.forEach((L, i) => {
        L.style.transition = "none";
        L.style.pointerEvents = i === k ? "auto" : "none";
        if (Number.isInteger(p)) {
          if (i === p) {
            L.style.zIndex = "2";
            if (anim) { void L.offsetWidth; L.style.transition = `opacity ${FADE_MS}ms ease`; }
            L.style.opacity = "1";
          } else {
            // the outgoing layer stays opaque underneath until the new one has faded in
            L.style.zIndex = L.style.opacity !== "0" ? "1" : "0";
            if (!anim) L.style.opacity = "0";
          }
        } else {
          L.style.zIndex = i === b ? "2" : i === a ? "1" : "0";
          L.style.opacity = i === a ? "1" : i === b ? String(t) : "0";
        }
      });
      handle.style.left = tickPct(uOf(p));
      if (drag?.moved || !hovering) point(uOf(p), false);
      clearTimeout(settleT);
      if (Number.isInteger(p)) {
        cur = p;
        settleT = window.setTimeout(settle, anim ? FADE_MS + 30 : 0);
        rail.setAttribute("aria-valuenow", String(p));
        rail.setAttribute("aria-valuetext", valueText(p));
        stepLabel.textContent = valueText(p);
        prev.disabled = p === 0;
        next.disabled = p === n - 1;
      }
    }
    function settle() {
      layers.forEach((L, i) => {
        if (i === cur) return;
        L.style.opacity = "0";
        if (Math.abs(i - cur) > 1 && entries[i].kind !== "live") { L.remove(); layers.delete(i); }
      });
    }
    const go = (i: number, animate = true) => show(Math.max(0, Math.min(n - 1, Math.round(i))), animate);

    /* geometry: the pane is laid out at viewport size and only ever transformed */
    function layout(full: boolean) {
      const vw = innerWidth, vh = innerHeight, mobile = vw < 768;
      const reserve = mobile ? 88 : 132;
      const k = mobile
        ? Math.min((vw - 24) / vw, (vh - reserve - 12) / vh)
        : Math.min(0.72, (vw - 96) / vw, (vh - reserve - 40) / vh);
      const w = vw * k, ph = vh * k, x = (vw - w) / 2, y = mobile ? 12 : Math.max(24, (vh - reserve - ph) / 2);
      overlay.classList.toggle("windre-mobile", mobile);
      // The close button sits above the pane; on short screens move it beside the pane, or inside it.
      const tight = !mobile && y < 52;
      overlay.classList.toggle("windre-close-side", tight && x >= 52);
      overlay.classList.toggle("windre-close-in", tight && x < 52);
      Object.assign(pane.style, {
        width: vw + "px", height: vh + "px",
        transform: full ? "translate(0px,0px) scale(1)" : `translate(${x}px,${y}px) scale(${k})`,
        borderRadius: full ? "0px" : `${(mobile ? 14 : 20) / k}px`,
      });
      pane.style.setProperty("--windre-w", cap + "px");
      pane.style.setProperty("--windre-h", (cap * vh) / vw + "px");
      pane.style.setProperty("--windre-s", String(vw / cap));
      Object.assign(box.style, { left: x + "px", top: y + "px", width: w + "px", height: ph + "px" });
    }

    /* scrubber input */
    let drag: { id: number; x0: number; moved: boolean } | null = null;
    let hovering = false;
    const uFromX = (x: number) => {
      const r = rail.getBoundingClientRect();
      return Math.max(0, Math.min(1, (x - r.left) / r.width)) * (T - 1);
    };
    rail.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = { id: e.pointerId, x0: e.clientX, moved: false };
      rail.setPointerCapture(e.pointerId);
      rail.focus({ preventScroll: true });
    });
    rail.addEventListener("pointermove", (e) => {
      if (!drag) {
        if (e.pointerType !== "mouse") return;
        hovering = true;
        overlay.classList.add("windre-hovering");
        point(uFromX(e.clientX), true);
        return;
      }
      if (e.pointerId !== drag.id) return;
      if (!drag.moved && Math.abs(e.clientX - drag.x0) < 4) return;
      drag.moved = true;
      overlay.classList.add("windre-dragging");
      const p = pOf(uFromX(e.clientX));
      show(reduce.matches ? Math.round(p) : p, false);
    });
    rail.addEventListener("pointerleave", () => {
      if (drag) return;
      hovering = false;
      overlay.classList.remove("windre-hovering");
      point(uOf(cur), false);
    });
    const endDrag = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      overlay.classList.remove("windre-dragging");
      const p = pOf(uFromX(e.clientX));
      drag = null;
      go(p);
      if (hovering) point(uFromX(e.clientX), true);
    };
    rail.addEventListener("pointerup", endDrag);
    rail.addEventListener("pointercancel", endDrag);
    prev.addEventListener("click", () => go(cur - 1));
    next.addEventListener("click", () => go(cur + 1));
    closeBtn.addEventListener("click", () => close());
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });

    const onResize = () => {
      pane.classList.remove("windre-anim");
      layout(false);
    };

    return {
      host, root, overlay, pane, rail, live: () => live, layout, show, go, onResize,
      get cur() { return cur; }, n, liveIdx, start, idOf: (id: string) => entries.findIndex((e) => e.id === id),
      trigger, sx, sy, prevOverflow,
    };
  }

  /* ---------- keyboard ---------- */

  function onKey(e: KeyboardEvent) {
    if (!ui) return;
    const k = e.key;
    if (k === "Escape") { e.preventDefault(); close(); return; }
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
    if (k in steps) { e.preventDefault(); ui.go(ui.cur + steps[k]); }
    else if (k === "Home") { e.preventDefault(); ui.go(0); }
    else if (k === "End") { e.preventDefault(); ui.go(ui.n - 1); }
    else if (k === "Tab") {
      // focus trap: cycle through the dialog's visible controls
      e.preventDefault();
      const items = Array.from(ui.root.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex='0']"))
        .filter((el) => el.getClientRects().length);
      const i = items.indexOf(ui.root.activeElement as HTMLElement);
      items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
    }
  }
  function onFrameKey(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); close(); }
  }

  /* ---------- open / close ---------- */

  async function open(trigger: Element | null, goId?: string) {
    if (ui) { if (goId) ui.go(ui.idOf(goId)); return; }
    if (opening) return;
    opening = true;
    const d = await load();
    opening = false;
    if (!d || ui) return;
    const t = trigger ?? (doc.activeElement as Element | null);
    const u = (ui = build(d.m, d.css, t));

    doc.documentElement.style.overflow = "hidden";
    doc.body.style.overflow = "hidden";
    u.overlay.style.visibility = "hidden";
    doc.body.append(u.host);
    u.layout(true);
    u.show(u.start, false);

    // Wait for the live page so the first visible frame matches what the visitor was looking at.
    const lf = u.live();
    if (lf) {
      await new Promise<void>((r) => { lf.addEventListener("load", () => r(), { once: true }); setTimeout(r, 1500); });
      try { lf.contentWindow!.scrollTo({ left: u.sx, top: u.sy, behavior: "instant" as ScrollBehavior }); } catch { /* ignore */ }
    }
    await frame();
    await frame();
    if (ui !== u) return;

    u.overlay.style.visibility = "";
    if (reduce.matches) u.overlay.classList.add("windre-rm");
    else u.pane.classList.add("windre-anim");
    void u.pane.offsetWidth;
    u.layout(false);
    u.overlay.classList.add("windre-open");
    if (t?.matches?.(SEL)) { t.setAttribute("aria-expanded", "true"); t.setAttribute("aria-controls", "windre-root"); }
    doc.addEventListener("keydown", onKey, true);
    addEventListener("resize", u.onResize);
    u.rail.focus({ preventScroll: true });
    if (goId) u.go(u.idOf(goId));
  }

  let closing = false;
  function close(instant = false) {
    const u = ui;
    if (!u || closing) return;
    closing = true;
    doc.removeEventListener("keydown", onKey, true);
    removeEventListener("resize", u.onResize);
    if (u.liveIdx >= 0) {
      try { u.live()!.contentWindow!.scrollTo({ left: u.sx, top: u.sy, behavior: "instant" as ScrollBehavior }); } catch { /* ignore */ }
      u.go(u.liveIdx);
    } else u.overlay.classList.add("windre-fadeout");
    u.overlay.classList.remove("windre-open");
    u.pane.classList.add("windre-anim");
    u.layout(true);

    const done = () => {
      u.host.remove();
      const [ho, bo] = u.prevOverflow;
      doc.documentElement.style.overflow = ho;
      doc.body.style.overflow = bo;
      scrollTo({ left: u.sx, top: u.sy, behavior: "instant" as ScrollBehavior });
      const t = u.trigger as HTMLElement | null;
      if (t?.matches?.(SEL)) { t.setAttribute("aria-expanded", "false"); t.removeAttribute("aria-controls"); }
      t?.focus?.({ preventScroll: true });
      ui = null;
      closing = false;
    };
    instant || reduce.matches ? done() : setTimeout(done, MOVE_MS + 40);
  }

  startListening();

  return {
    open: () => open(null),
    close: () => close(),
    toggle: () => (ui ? close() : void open(null)),
    goTo: (id: string) => open(null, id),
    destroy: () => {
      close(true);
      stopListening();
    },
  };
}
