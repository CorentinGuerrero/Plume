type GraphNode = { id: string; title: string; tag: string; current: boolean };
type GraphData = { nodes: GraphNode[]; edges: [number, number][] };

// Spring layout. Repulsion only looks at nearby cells: thousands of notes stay
// fluid, where comparing every pair would not.
function graphLayout(count: number, edges: [number, number][]) {
  const x = new Float64Array(count),
    y = new Float64Array(count),
    dx = new Float64Array(count),
    dy = new Float64Array(count),
    degree = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const r = 26 * Math.sqrt(i + 0.5),
      a = i * 2.399963;
    x[i] = r * Math.cos(a);
    y[i] = r * Math.sin(a);
  }
  for (const [a, b] of edges) {
    degree[a]++;
    degree[b]++;
  }
  const reach = 150;
  let heat = 1;
  function step() {
    if (heat < 0.02) return false;
    dx.fill(0);
    dy.fill(0);
    const cells = new Map<string, number[]>();
    for (let i = 0; i < count; i++) {
      const key = Math.floor(x[i] / reach) + "," + Math.floor(y[i] / reach);
      if (cells.has(key)) cells.get(key).push(i);
      else cells.set(key, [i]);
    }
    const repel = (i: number, j: number) => {
      const ex = x[i] - x[j] || 0.01,
        ey = y[i] - y[j] || 0.01,
        d = Math.max(4, Math.hypot(ex, ey));
      if (d >= reach) return;
      const f = (900 / d) * (1 - d / reach);
      dx[i] += (ex / d) * f;
      dy[i] += (ey / d) * f;
      dx[j] -= (ex / d) * f;
      dy[j] -= (ey / d) * f;
    };
    for (const [key, own] of cells) {
      const [cx, cy] = key.split(",").map(Number);
      own.forEach((i, n) => {
        for (let m = n + 1; m < own.length; m++) repel(i, own[m]);
      });
      // Half of the neighbours: each pair is seen once.
      for (const [ox, oy] of [[1, 0], [-1, 1], [0, 1], [1, 1]])
        for (const j of cells.get(cx + ox + "," + (cy + oy)) || [])
          for (const i of own) repel(i, j);
    }
    for (const [a, b] of edges) {
      const ex = x[b] - x[a],
        ey = y[b] - y[a],
        d = Math.hypot(ex, ey) || 1,
        f = ((d - 85) * 0.35) / Math.sqrt(Math.min(degree[a], degree[b]));
      dx[a] += (ex / d) * f;
      dy[a] += (ey / d) * f;
      dx[b] -= (ex / d) * f;
      dy[b] -= (ey / d) * f;
    }
    for (let i = 0; i < count; i++) {
      dx[i] -= x[i] * 0.03;
      dy[i] -= y[i] * 0.03;
      const d = Math.hypot(dx[i], dy[i]) || 1,
        move = Math.min(d, 40 * heat);
      x[i] += (dx[i] / d) * move;
      y[i] += (dy[i] / d) * move;
    }
    heat *= 0.985;
    return true;
  }
  return { x, y, degree, step };
}
// The open note and what is at most two links away.
function graphAround({ nodes, edges }: GraphData): GraphData {
  const near = new Set(nodes.flatMap((n, i) => (n.current ? [i] : [])));
  for (let hop = 0; hop < 2; hop++) {
    const before = new Set(near);
    for (const [a, b] of edges) {
      if (before.has(a)) near.add(b);
      if (before.has(b)) near.add(a);
    }
  }
  const at = new Map([...near].map((old, i) => [old, i]));
  return {
    nodes: [...near].map((i) => nodes[i]),
    edges: edges
      .filter(([a, b]) => near.has(a) && near.has(b))
      .map(([a, b]) => [at.get(a), at.get(b)]),
  };
}
function setupGraph({
  data,
  open,
  tag,
  ready,
}: {
  data: (tags: boolean) => GraphData;
  open: (id: string) => void;
  tag: (tag: string) => void;
  // Saves pending edits, so that the latest links are drawn.
  ready: () => Promise<void>;
}) {
  const el = <T extends string>(id: T) =>
    document.getElementById(id) as Control<T>;
  const dialog = el("graph"),
    query = el("graphQuery"),
    near = el("graphNear"),
    tags = el("graphTags"),
    view = document.querySelector<HTMLCanvasElement>("#graphView");
  let graph: GraphData = { nodes: [], edges: [] },
    layout = graphLayout(0, []),
    links: Set<number>[] = [],
    hover = -1,
    scale = 1,
    left = 0,
    top = 0,
    fitted = true,
    moving = false,
    frame = 0;
  const plural = (n: number, word: string) =>
    n + " " + word + (n > 1 ? "s" : "");
  const radius = (i: number) =>
    Math.min(16, 5 + 1.7 * Math.sqrt(layout.degree[i]));
  const matching = (n: GraphNode) =>
    !!query.value.trim() && linkKey(n.title).includes(linkKey(query.value));
  function fit() {
    const { x, y } = layout,
      w = view.clientWidth,
      h = view.clientHeight;
    if (!x.length || !w || !h) return;
    let [x1, x2, y1, y2] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < x.length; i++) {
      x1 = Math.min(x1, x[i]);
      x2 = Math.max(x2, x[i]);
      y1 = Math.min(y1, y[i]);
      y2 = Math.max(y2, y[i]);
    }
    scale = Math.min(1.6, (w - 180) / (x2 - x1 + 1), (h - 90) / (y2 - y1 + 1));
    left = w / 2 - (scale * (x1 + x2)) / 2;
    top = h / 2 - (scale * (y1 + y2)) / 2;
  }
  function paint() {
    const ctx = view.getContext("2d");
    if (!ctx) return;
    const w = view.clientWidth,
      h = view.clientHeight,
      ratio = window.devicePixelRatio || 1;
    if (view.width !== Math.round(w * ratio)) view.width = Math.round(w * ratio);
    if (view.height !== Math.round(h * ratio))
      view.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const css = getComputedStyle(document.body),
      color = (name: string) => css.getPropertyValue(name).trim();
    const accent = color("--accent"),
      ink = color("--ink"),
      muted = color("--muted"),
      paper = color("--paper");
    const { nodes, edges } = graph,
      searching = !!query.value.trim();
    const strong = (i: number) =>
      hover >= 0
        ? i === hover || links[hover].has(i)
        : !searching || matching(nodes[i]);
    const px = (i: number) => left + layout.x[i] * scale,
      py = (i: number) => top + layout.y[i] * scale,
      size = Math.max(0.45, Math.min(1.5, Math.sqrt(scale)));
    for (const lit of [false, true]) {
      ctx.beginPath();
      for (const [a, b] of edges)
        if ((hover >= 0 && (a === hover || b === hover)) === lit) {
          ctx.moveTo(px(a), py(a));
          ctx.lineTo(px(b), py(b));
        }
      ctx.strokeStyle = lit ? accent : muted;
      ctx.globalAlpha = lit ? 0.9 : hover >= 0 || searching ? 0.12 : 0.4;
      ctx.lineWidth = lit ? 1.6 : 1;
      ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    nodes.forEach((n, i) => {
      const cx = px(i),
        cy = py(i),
        r = radius(i) * size;
      if (cx < -150 || cy < -40 || cx > w + 150 || cy > h + 20) return;
      const on = strong(i);
      ctx.globalAlpha = on ? 1 : 0.2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 7);
      ctx.fillStyle =
        n.current || i === hover || (searching && matching(n)) ? accent : muted;
      if (n.tag) {
        ctx.fillStyle = paper;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.fill();
      const named =
        n.current ||
        (on && (hover >= 0 || searching)) ||
        nodes.length < 40 ||
        scale * (1 + layout.degree[i] / 6) > 0.9;
      if (!named) return;
      ctx.font =
        (n.current || i === hover ? "600 " : "") +
        "12px -apple-system, sans-serif";
      ctx.lineWidth = 3;
      ctx.strokeStyle = paper;
      ctx.fillStyle = n.tag ? accent : ink;
      const label = n.title.length > 32 ? n.title.slice(0, 31) + "…" : n.title;
      ctx.strokeText(label, cx, cy + r + 4);
      ctx.fillText(label, cx, cy + r + 4);
    });
    ctx.globalAlpha = 1;
  }
  function tick() {
    frame = 0;
    if (!dialog.open) return;
    if (moving) {
      const until = performance.now() + 12;
      while ((moving = layout.step()) && performance.now() < until);
      if (fitted) fit();
    }
    paint();
    if (moving) draw();
  }
  function draw() {
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function load() {
    const all = data(tags.checked);
    near.disabled = !all.nodes.some((n) => n.current);
    if (near.disabled) near.checked = false;
    graph = near.checked ? graphAround(all) : all;
    layout = graphLayout(graph.nodes.length, graph.edges);
    links = graph.nodes.map(() => new Set());
    for (const [a, b] of graph.edges) {
      links[a].add(b);
      links[b].add(a);
    }
    hover = -1;
    fitted = moving = true;
    // No animation: go straight to the final layout, within reason.
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      const until = performance.now() + 1500;
      while ((moving = layout.step()) && performance.now() < until);
    }
    const notes = graph.nodes.filter((n) => !n.tag).length,
      text =
        plural(notes, "note") + " · " + plural(graph.edges.length, "lien");
    el("graphState").textContent = !graph.edges.length
      ? text +
        ". Tape [[ dans une note pour la relier à une autre" +
        (tags.checked ? "." : ", ou coche Étiquettes.")
      : text + " · Clique sur un point pour l’ouvrir, molette pour zoomer.";
    view.setAttribute("aria-label", "Graphe : " + text);
    draw();
  }
  const go = (n?: GraphNode) => {
    if (!n) return;
    dialog.close();
    if (n.tag) tag(n.tag);
    else open(n.id);
  };
  function at(e: MouseEvent) {
    let found = -1,
      best = 14;
    for (let i = 0; i < graph.nodes.length; i++) {
      const d = Math.hypot(
        left + layout.x[i] * scale - e.offsetX,
        top + layout.y[i] * scale - e.offsetY,
      );
      if (d < Math.max(best, d < radius(i) * scale ? Infinity : 0)) {
        best = d;
        found = i;
      }
    }
    return found;
  }
  let grab: { x: number; y: number; moved: boolean } | null = null;
  view.onpointerdown = (e) => {
    if (e.button) return;
    grab = { x: e.offsetX, y: e.offsetY, moved: false };
    view.setPointerCapture?.(e.pointerId);
  };
  view.onpointermove = (e) => {
    if (grab) {
      const mx = e.offsetX - grab.x,
        my = e.offsetY - grab.y;
      if (!grab.moved && Math.hypot(mx, my) < 4) return;
      left += mx;
      top += my;
      grab = { x: e.offsetX, y: e.offsetY, moved: true };
      fitted = false;
      return draw();
    }
    const found = at(e);
    if (found === hover) return;
    hover = found;
    view.classList.toggle("over", hover >= 0);
    draw();
  };
  view.onpointerup = (e) => {
    const click = grab && !grab.moved;
    grab = null;
    if (click) go(graph.nodes[at(e)]);
  };
  view.onpointercancel = () => {
    grab = null;
  };
  view.onpointerleave = () => {
    if (hover < 0) return;
    hover = -1;
    draw();
  };
  view.onwheel = (e) => {
    e.preventDefault();
    const next = Math.max(
      0.05,
      Math.min(4, scale * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002))),
    );
    left = e.offsetX - ((e.offsetX - left) * next) / scale;
    top = e.offsetY - ((e.offsetY - top) * next) / scale;
    scale = next;
    fitted = false;
    draw();
  };
  near.onchange = load;
  tags.onchange = () => {
    localStorage.graphTags = tags.checked ? "1" : "";
    load();
  };
  query.oninput = draw;
  query.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      go(graph.nodes.find(matching));
    }
  };
  el("graphFit").onclick = () => {
    fitted = true;
    fit();
    draw();
  };
  el("graphClose").onclick = () => dialog.close();
  if (window.ResizeObserver)
    new ResizeObserver(() => {
      if (!dialog.open) return;
      if (fitted) fit();
      draw();
    }).observe(view);
  return () => {
    query.value = "";
    near.checked = false;
    tags.checked = !!localStorage.graphTags;
    dialog.showModal();
    ready().then(load);
  };
}
