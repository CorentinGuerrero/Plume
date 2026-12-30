// Keep the Markdown as the source of truth. Only replace the bytes of a cell
// when it changes, including in tables that omit the outer pipes.
function gridCells(line: string) {
  const spans: [number, number][] = [];
  let start = 0,
    slashes = 0;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === "|" && slashes % 2 === 0) {
      spans.push([start, i]);
      start = i + 1;
    }
    slashes = char === "\\" ? slashes + 1 : 0;
  }
  spans.push([start, line.length]);
  if (spans.length > 1 && !line.slice(...spans[0]).trim()) spans.shift();
  if (spans.length > 1 && !line.slice(...spans.at(-1)).trim()) spans.pop();
  return spans.map(([a, b]) => {
    const field = line.slice(a, b),
      value = field.trim();
    const from =
      a + (value ? field.indexOf(value) : Math.floor(field.length / 2));
    return { value, from, to: from + value.length };
  });
}
type GridCell = ReturnType<typeof gridCells>[number];
interface ParsedTable {
  start: number;
  lines: string[];
  rows: GridCell[][];
  align: (string | null)[];
}
interface Grid extends ParsedTable {
  root: HTMLDivElement;
  marker: TextMarker;
  cells: HTMLTableCellElement[][];
  selected: [number, number];
  scroll?: HTMLDivElement;
  widget?: LineWidget;
  observer?: ResizeObserver;
  removeCol?: HTMLButtonElement;
  removeRow?: HTMLButtonElement;
}
interface CellDraft {
  g: Grid;
  r: number;
  c: number;
  cell: GridCell;
  input: HTMLTextAreaElement;
}
function gridTables(text: string): ParsedTable[] {
  if (!text.includes("|")) return [];
  const tables = [];
  let offset = 0;
  for (const token of marked.lexer(text)) {
    const start = text.indexOf(token.raw, offset);
    if (start < 0) continue;
    offset = start + token.raw.length;
    if (token.type !== "table") continue;
    const lines = token.raw.trimEnd().split("\n");
    const rows = lines.map(gridCells);
    // Leave ambiguous rows in source mode rather than losing hidden fields.
    if (rows.some((row) => row.length !== token.header.length)) continue;
    tables.push({ start, lines, rows, align: token.align });
  }
  return tables;
}
function gridEscape(value: string) {
  return value
    .replace(/\r?\n/g, "<br>")
    .replace(
      /(\\*)\|/g,
      (_, slashes) => slashes + (slashes.length % 2 ? "|" : "\\|"),
    );
}
function attachTables(
  cm: Editor,
  dirty: () => void,
  openLink?: (href: string) => void,
) {
  const make = <T extends keyof HTMLElementTagNameMap>(
    tag: T,
    cls = "",
    text = "",
  ) => {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    return el;
  };
  const raw = document.querySelector<HTMLButtonElement>("#tableSource"),
    insert = document.querySelector<HTMLButtonElement>("#addTable");
  const task = /^((?:[-*+]\s+)?)\[([ xX])\](?=\s|$)/;
  let grids: Grid[] = [],
    draft: CellDraft | null = null,
    timer: ReturnType<typeof setTimeout>,
    plain = false,
    writing = false;
  function discard(grid: Grid) {
    grid.observer?.disconnect();
    grid.widget.clear();
    grid.marker.clear();
  }
  function clear() {
    clearTimeout(timer);
    grids.forEach(discard);
    grids = [];
  }
  function reset() {
    draft = null;
    plain = false;
    clear();
  }
  function diff() {
    if (!draft || draft.input.value === draft.cell.value) return null;
    const { g, r, cell, input } = draft,
      range = g.marker.find();
    if (!range) return null;
    const line = range.from.line + r;
    return {
      from: { line, ch: cell.from },
      to: { line, ch: cell.to },
      text: gridEscape(input.value),
    };
  }
  function value() {
    const src = cm.getValue(),
      change = diff();
    if (!change) return src;
    return (
      src.slice(0, cm.indexFromPos(change.from)) +
      change.text +
      src.slice(cm.indexFromPos(change.to))
    );
  }
  function draw() {
    clearTimeout(timer);
    if (draft || writing) return;
    const text = cm.getValue();
    const tables = gridTables(text);
    raw.hidden = !tables.length && !plain;
    raw.textContent = plain ? "Grille" : "MD";
    raw.title = plain
      ? "Afficher les tableaux en grille"
      : "Modifier les tableaux en Markdown";
    raw.setAttribute("aria-pressed", String(plain));
    // Preserve untouched tables, including their horizontal scroll position.
    cm.operation(() => {
      if (plain) {
        clear();
        return;
      }
      const byOffset = new Map(tables.map((t) => [t.start, t]));
      const keep = new Set();
      grids = grids.filter((g) => {
        const range = g.marker.find();
        const table = range && byOffset.get(cm.indexFromPos(range.from));
        if (
          table &&
          g.lines.join("\n") === table.lines.join("\n") &&
          cm.getRange(range.from, range.to) === g.lines.join("\n")
        ) {
          keep.add(table);
          return true;
        }
        discard(g);
        return false;
      });
      for (const table of tables) {
        if (keep.has(table)) continue;
        const from = cm.posFromIndex(table.start);
        if (from.ch !== 0) continue;
        const to = {
          line: from.line + table.lines.length - 1,
          ch: table.lines.at(-1).length,
        };
        const root = make("div", "mdGrid");
        const marker = cm.markText(from, to, { collapsed: true });
        const g: Grid = { ...table, root, marker, cells: [], selected: [0, 0] };
        build(g);
        g.widget = cm.addLineWidget(from.line, root, {
          handleMouseEvents: false,
          noHScroll: true,
        });
        if (window.ResizeObserver) {
          g.observer = new ResizeObserver(() => {
            if (
              g.marker.find() &&
              root.offsetHeight &&
              !root.closest(".CodeMirror-measure")
            )
              g.widget.changed();
          });
          g.observer.observe(root);
        }
        grids.push(g);
      }
    });
  }
  function replace(g: Grid, from: Pos, to: Pos, text: string) {
    const range = g.marker.find();
    if (!range) return;
    const left = g.scroll.scrollLeft,
      top = cm.getScrollInfo().top;
    const line = range.from.line;
    writing = true;
    try {
      cm.operation(() => {
        discard(g);
        grids = grids.filter((item) => item !== g);
        cm.replaceRange(text, from, to, "table");
      });
    } finally {
      writing = false;
    }
    draw();
    cm.scrollTo(null, top);
    const next = grids.find((item) => item.marker.find()?.from.line === line);
    if (next) next.scroll.scrollLeft = left;
    return next;
  }
  function finish(cancel = false) {
    if (!draft) return;
    const { g, input, r, c } = draft,
      delta = diff();
    draft = null;
    if (!cancel && delta) {
      const next = replace(g, delta.from, delta.to, delta.text);
      if (next?.cells[r]?.[c]) choose(next, r, c);
      return next;
    }
    input.remove();
    g.cells[r][c].classList.remove("editing");
    if (cancel && delta) dirty();
    return g;
  }
  function choose(g: Grid, r: number, c: number) {
    g.root.querySelector(".chosen")?.classList.remove("chosen");
    g.selected = [r, c];
    g.cells[r][c].classList.add("chosen");
    g.removeRow.disabled = r === 0;
    g.removeCol.disabled = g.align.length === 1;
  }
  function edit(g: Grid, r: number, c: number, select = false) {
    if (cm.getOption("readOnly") || !g) return;
    if (draft) {
      const same = draft.g === g;
      const next = finish();
      if (same) g = next;
    }
    if (!g?.marker.find() || !g.cells[r]?.[c]) return;
    const td = g.cells[r][c],
      cell = g.rows[r][c];
    choose(g, r, c);
    const input = make("textarea", "gridInput");
    input.value = cell.value;
    input.rows = 1;
    input.setAttribute("aria-label", td.getAttribute("aria-label"));
    td.classList.add("editing");
    td.append(input);
    draft = { g, r, c, cell, input };
    const resize = () => {
      input.style.height = "auto";
      input.style.height = Math.max(24, input.scrollHeight) + "px";
    };
    input.oninput = () => {
      resize();
      dirty();
    };
    input.onblur = () => {
      if (draft?.input === input) finish();
    };
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(true);
        td.focus();
        return;
      }
      if (e.key !== "Tab" && e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      let row = r,
        col = c;
      if (e.key === "Tab") {
        col += e.shiftKey ? -1 : 1;
        if (col < 0) {
          col = g.align.length - 1;
          row--;
        }
        if (col >= g.align.length) {
          col = 0;
          row++;
        }
      } else row += e.shiftKey ? -1 : 1;
      if (row === 1) row = e.shiftKey ? 0 : 2;
      const next = finish();
      if (!next) return;
      if (row < 0) {
        choose(next, 0, 0);
        next.cells[0][0].focus();
        return;
      }
      if (row >= next.rows.length) addRow(next, col);
      else edit(next, row, col, true);
    };
    input.focus({ preventScroll: true });
    resize();
    if (select) input.select();
    td.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
  function rewrite(g: Grid, lines: string[]) {
    const range = g.marker.find();
    if (range) return replace(g, range.from, range.to, lines.join("\n"));
  }
  function addRow(g: Grid, col = 0) {
    const cells = g.align.map((_, c) =>
      g.rows.slice(2).some((row) => task.test(row[c].value)) ? "- [ ]" : "",
    );
    const line = "| " + cells.join(" | ") + " |";
    const next = rewrite(g, [...g.lines, line]);
    if (next) edit(next, next.rows.length - 1, col, true);
  }
  function build(g: Grid) {
    const bar = make("div", "gridBar");
    const action = (
      label: string,
      title: string,
      handler: (g: Grid) => void,
    ) => {
      const btn = make("button", "", label);
      btn.type = "button";
      btn.title = title;
      btn.setAttribute("aria-label", title);
      btn.onclick = () => {
        if (cm.getOption("readOnly")) return;
        const target = draft?.g === g ? finish() : g;
        if (target?.marker.find()) handler(target);
      };
      bar.append(btn);
      return btn;
    };
    g.scroll = make("div", "gridScroll");
    const table = make("table");
    const head = make("thead"),
      body = make("tbody");
    table.append(head, body);
    g.scroll.append(table);
    g.root.append(g.scroll, bar);
    g.root.onmousedown = (e) => {
      if (!(e.target as Element).closest("textarea") && draft)
        e.preventDefault();
    };
    g.root.onkeydown = (e) => {
      if (e.key === "Escape" && !draft) {
        e.stopPropagation();
        cm.focus();
      }
    };
    const sizes: number[] = g.align.map((_, c) => {
      const lengths = g.rows
        .filter((_, r) => r !== 1)
        .map((row) => row[c].value.replace(/\]\([^)]*\)/g, "]").length);
      const max = lengths.reduce((a, b) => Math.max(a, b), 0);
      return max <= 6 ? 62 : max <= 13 ? 99 : max <= 32 ? 138 : 245;
    });
    table.style.minWidth = sizes.reduce((a, b) => a + b, 0) + "px";
    const total = sizes.reduce((a, b) => a + b, 0);
    g.rows.forEach((row, r) => {
      if (r === 1) return;
      const tr = make("tr");
      g.cells[r] = [];
      (r ? body : head).append(tr);
      row.forEach(({ value }, c) => {
        const td = make(r ? "td" : "th");
        g.cells[r].push(td);
        td.tabIndex = 0;
        td.setAttribute(
          "aria-label",
          (r ? "Ligne " + (r - 1) : "En-tête") +
            ", " +
            (g.rows[0][c].value || "colonne " + (c + 1)),
        );
        if (!r) td.style.width = (sizes[c] * 100) / total + "%";
        if (g.align[c]) td.style.textAlign = g.align[c];
        const match = r && value.match(task);
        const label = make("span", "gridText");
        if (match) {
          const box = make("input");
          box.type = "checkbox";
          box.checked = match[2] !== " ";
          box.setAttribute("aria-label", "Cocher la ligne " + (r - 1));
          box.onclick = (e) => {
            e.stopPropagation();
            if (cm.getOption("readOnly")) {
              e.preventDefault();
              return;
            }
            const target = draft?.g === g ? finish() : g;
            if (!target) return;
            const pos = {
              line: target.marker.find().from.line + r,
              ch: target.rows[r][c].from + match[1].length + 1,
            };
            replace(
              target,
              pos,
              { ...pos, ch: pos.ch + 1 },
              box.checked ? "x" : " ",
            );
          };
          td.append(box);
          if (match[0] === value) td.className = "checkOnly";
        }
        const display = value
          .slice(match ? match[0].length : 0)
          .replace(/\\\|/g, "|");
        if (display)
          label.innerHTML = DOMPurify.sanitize(
            marked.parseInline(display, { async: false }),
            {
              ALLOWED_TAGS: [
                "a",
                "strong",
                "em",
                "del",
                "code",
                "br",
                "s",
                "b",
                "i",
              ],
              ALLOWED_ATTR: ["href"],
            },
          );
        for (const a of label.querySelectorAll("a")) {
          const href = a.getAttribute("href");
          a.removeAttribute("href");
          if (openLink && /^https:\/\//i.test(href)) {
            a.title = "⌘ + clic pour ouvrir · " + href;
            a.onclick = (e) => {
              if (e.metaKey || e.ctrlKey) {
                e.stopPropagation();
                openLink(href);
              }
            };
          }
        }
        td.append(label);
        td.onclick = (e) => {
          if ((e.target as Element).tagName !== "TEXTAREA") edit(g, r, c);
        };
        td.onkeydown = (e) => {
          if (e.target === td && ["Enter", "F2"].includes(e.key)) {
            e.preventDefault();
            edit(g, r, c, true);
          }
        };
        tr.append(td);
      });
    });
    action("+ Ligne", "Ajouter une ligne", (target) => addRow(target));
    action("+ Colonne", "Ajouter une colonne", (target) => {
      const next = rewrite(
        target,
        target.lines.map(
          (l, i) =>
            l.trimEnd() +
            (l.trimEnd().endsWith("|") ? "" : " |") +
            (i === 1 ? " --- |" : "  |"),
        ),
      );
      if (next) edit(next, 0, next.align.length - 1, true);
    });
    bar.append(make("span", "grow"));
    g.removeRow = action(
      "− Ligne",
      "Supprimer la ligne sélectionnée",
      (target) => {
        const r = target.selected[0];
        if (r && confirm("Supprimer cette ligne ?"))
          rewrite(
            target,
            target.lines.filter((_, i) => i !== r),
          );
      },
    );
    g.removeCol = action(
      "− Colonne",
      "Supprimer la colonne sélectionnée",
      (target) => {
        const col = target.selected[1];
        if (
          target.align.length > 1 &&
          confirm("Supprimer cette colonne et son contenu ?")
        )
          rewrite(
            target,
            target.rows.map(
              (row) =>
                "| " +
                row
                  .filter((_, i) => i !== col)
                  .map((cell) => cell.value)
                  .join(" | ") +
                " |",
            ),
          );
      },
    );
    g.removeRow.disabled = true;
    g.removeCol.disabled = g.align.length === 1;
  }
  raw.onclick = () => {
    finish();
    plain = !plain;
    draw();
    cm.focus();
  };
  insert.onclick = () => {
    if (cm.getOption("readOnly")) return;
    finish();
    const pos = cm.getCursor("to");
    const line =
      grids.find((g) => g.marker.find()?.from.line === pos.line)?.marker.find()
        .to.line ?? pos.line;
    const at = { line, ch: cm.getLine(line).length };
    const pad = cm.getLine(line) ? "\n\n" : "";
    const start = line + pad.length;
    plain = false;
    cm.replaceRange(
      pad +
        "| Colonne 1 | Colonne 2 | Colonne 3 |\n| --- | --- | --- |\n|  |  |  |\n\n",
      at,
    );
    draw();
    const g = grids.find((x) => x.marker.find()?.from.line === start);
    if (g) edit(g, 0, 0, true);
  };
  // One accidental backspace next to an atomic range must not erase a table.
  cm.on("beforeChange", (_, change) => {
    if (change.origin !== "+delete" || cm.somethingSelected()) return;
    if (
      grids.some((g) => {
        const range = g.marker.find();
        return (
          range &&
          CodeMirror.cmpPos(change.from, range.to) < 0 &&
          CodeMirror.cmpPos(change.to, range.from) > 0
        );
      })
    )
      change.cancel();
  });
  cm.on("change", () => {
    if (writing) return;
    clearTimeout(timer);
    timer = setTimeout(draw, 220);
  });
  return { reset, draw, value, finish };
}
