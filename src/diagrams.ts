// Mermaid diagrams become plain SVG images. Nothing they contain can run or
// load a remote resource, and the page keeps its strict content policy.
let mermaidLoading: Promise<void> | undefined,
  diagramQueue: Promise<unknown> = Promise.resolve(),
  diagramCount = 0;
const diagramCache = new Map<string, Promise<string>>();
const diagramTemplate = `\`\`\`mermaid
flowchart TD
  A[Début] --> B{Choix ?}
  B -->|Oui| C[Action]
  B -->|Non| D[Fin]
\`\`\``;

// Mermaid computes the other shades from these ones and needs plain colours.
function diagramColors(dark: boolean) {
  const c = dark
    ? {
        paper: "#232329", ink: "#eeeceb", muted: "#b0abb4", line: "#4a4a55",
        accent: "#ff8583", pink: "#482f35", soft: "#2d2d36", blue: "#2c3b4a",
        green: "#2d4038", gold: "#463d2b",
        slices: ["#c95f60", "#5f86ad", "#5d9a7c", "#b08d4c", "#8d73ad", "#4f9a9c", "#a8697f", "#7a7a88"],
      }
    : {
        paper: "#fffefd", ink: "#302f34", muted: "#77747a", line: "#d8d3cf",
        accent: "#bb4247", pink: "#f9e9e6", soft: "#f4f1ee", blue: "#e6eef5",
        green: "#e6f1ea", gold: "#f7efdc",
        slices: ["#e09a98", "#9dbad6", "#a3cdb6", "#e3c98f", "#c1aed8", "#9dced0", "#dcaabb", "#c4c1c6"],
      };
  return {
    darkMode: dark,
    background: c.paper,
    fontFamily: "-apple-system, sans-serif",
    fontSize: "15px",
    primaryColor: c.pink,
    primaryTextColor: c.ink,
    primaryBorderColor: c.accent,
    secondaryColor: c.blue,
    secondaryTextColor: c.ink,
    secondaryBorderColor: c.line,
    tertiaryColor: c.soft,
    tertiaryTextColor: c.ink,
    tertiaryBorderColor: c.line,
    lineColor: c.muted,
    textColor: c.ink,
    titleColor: c.ink,
    clusterBkg: c.soft,
    clusterBorder: c.line,
    edgeLabelBackground: c.paper,
    noteBkgColor: c.gold,
    noteTextColor: c.ink,
    noteBorderColor: c.line,
    activationBkgColor: c.blue,
    activationBorderColor: c.muted,
    gridColor: c.line,
    sectionBkgColor: c.soft,
    altSectionBkgColor: c.paper,
    sectionBkgColor2: c.soft,
    taskBkgColor: c.pink,
    taskBorderColor: c.accent,
    taskTextColor: c.ink,
    taskTextDarkColor: c.ink,
    taskTextLightColor: c.ink,
    taskTextOutsideColor: c.ink,
    activeTaskBkgColor: c.blue,
    activeTaskBorderColor: c.muted,
    doneTaskBkgColor: c.green,
    doneTaskBorderColor: c.muted,
    critBkgColor: c.gold,
    critBorderColor: c.accent,
    todayLineColor: c.accent,
    pieTitleTextColor: c.ink,
    pieSectionTextColor: dark ? "#ffffff" : c.ink,
    pieLegendTextColor: c.ink,
    pieStrokeColor: c.paper,
    pieOuterStrokeColor: c.line,
    pieOpacity: "1",
    ...Object.fromEntries(c.slices.map((s, i) => ["pie" + (i + 1), s])),
    ...Object.fromEntries(
      c.slices.flatMap((s, i) => [
        ["cScale" + i, s],
        ["cScaleInv" + i, s],
        ["git" + i, s],
        ["gitBranchLabel" + i, dark ? "#ffffff" : c.ink],
        ["cScaleLabel" + i, dark ? "#ffffff" : c.ink],
      ]),
    ),
  };
}
// The library is large. Load it with the first diagram only.
function loadMermaid() {
  if (window.mermaid) return Promise.resolve();
  mermaidLoading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "node_modules/mermaid/dist/mermaid.min.js";
    script.onload = () => resolve();
    script.onerror = () => {
      mermaidLoading = undefined;
      reject(Error("Mermaid est indisponible."));
    };
    document.body.append(script);
  });
  return mermaidLoading;
}
async function drawDiagram(code: string, dark: boolean) {
  await loadMermaid();
  const stage = document.createElement("div");
  stage.className = "diagramStage";
  document.body.append(stage);
  try {
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: "base",
      themeVariables: diagramColors(dark),
      fontFamily: "-apple-system, sans-serif",
      htmlLabels: false,
      flowchart: { htmlLabels: false },
    });
    const { svg } = await window.mermaid.render(
      "plume-diagram-" + ++diagramCount,
      code,
      stage,
    );
    const image = new DOMParser()
      .parseFromString(svg, "text/html")
      .querySelector("svg");
    // An image needs its own size, unlike an inline drawing.
    const [, , width, height] = image
      .getAttribute("viewBox")
      .split(/[\s,]+/)
      .map(Number);
    image.setAttribute("width", String(Math.ceil(width)));
    image.setAttribute("height", String(Math.ceil(height)));
    image.style.maxWidth = "";
    return (
      "data:image/svg+xml;charset=utf-8," +
      encodeURIComponent(new XMLSerializer().serializeToString(image))
    );
  } finally {
    stage.remove();
  }
}
// Mermaid keeps global settings: draw one diagram at a time.
function diagramURL(code: string, dark: boolean) {
  const key = (dark ? "dark\n" : "light\n") + code;
  let url = diagramCache.get(key);
  if (!url) {
    url = diagramQueue.then(() => drawDiagram(code, dark));
    diagramQueue = url.catch(() => {});
    diagramCache.set(key, url);
    url.catch(() => diagramCache.delete(key));
    if (diagramCache.size > 60)
      diagramCache.delete(diagramCache.keys().next().value);
  }
  return url;
}
function fencedDiagrams(text: string) {
  const found: { line: number; code: string }[] = [];
  let fence = "",
    diagram = false,
    code: string[] = [];
  text.split("\n").forEach((value, line) => {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(value);
    if (!fence) {
      if (!mark || (mark[1][0] === "`" && mark[2].includes("`"))) return;
      fence = mark[1];
      diagram = /^mermaid$/i.test(mark[2].trim());
      code = [];
    } else if (
      mark &&
      mark[1][0] === fence[0] &&
      mark[1].length >= fence.length &&
      !mark[2].trim()
    ) {
      if (diagram && code.join("").trim())
        found.push({ line, code: code.join("\n") });
      fence = "";
    } else code.push(value);
  });
  return found;
}
function attachDiagrams(cm: Editor, isDark: () => boolean) {
  interface View {
    widget: LineWidget;
    box: HTMLDivElement;
    key: string;
  }
  const views = new Map<LineHandle, View>();
  function update() {
    const keep = new Set<LineHandle>(),
      dark = isDark();
    cm.operation(() => {
      for (const { line, code } of fencedDiagrams(cm.getValue())) {
        const handle = cm.getLineHandle(line),
          key = dark + code;
        keep.add(handle);
        let view = views.get(handle);
        if (view?.key === key) continue;
        if (!view) {
          const box = document.createElement("div");
          box.className = "photos diagram";
          view = { box, key, widget: cm.addLineWidget(handle, box) };
          views.set(handle, view);
        }
        view.key = key;
        const target = view;
        const show = (...content: HTMLElement[]) => {
          // Ignore a drawing that a newer keystroke already replaced.
          if (views.get(handle) !== target || target.key !== key) return;
          target.box.replaceChildren(...content);
          target.widget.changed();
        };
        diagramURL(code, dark).then(
          async (url) => {
            const img = document.createElement("img");
            img.alt = "Schéma";
            img.src = url;
            await img.decode?.().catch(() => {});
            show(img);
          },
          (error: Error) => {
            const note = document.createElement("small");
            note.textContent =
              "Schéma incomplet · " + error.message.split("\n")[0].slice(0, 160);
            // Keep the last valid drawing while the text is being edited.
            const last = target.box.querySelector("img");
            show(...(last ? [last, note] : [note]));
          },
        );
      }
      for (const [handle, view] of views)
        if (!keep.has(handle)) {
          view.widget.clear();
          views.delete(handle);
        }
    });
  }
  function insert() {
    if (cm.getOption("readOnly")) return;
    const { line } = cm.getCursor("to"),
      text = cm.getLine(line);
    const start = line + (text ? 2 : 0);
    cm.replaceRange((text ? "\n\n" : "") + diagramTemplate + "\n\n", {
      line,
      ch: text.length,
    });
    // Select the first label, ready to be replaced.
    const first = cm.getLine(start + 2),
      from = first.indexOf("[") + 1;
    cm.setSelection(
      { line: start + 2, ch: from },
      { line: start + 2, ch: first.indexOf("]") },
    );
    cm.focus();
  }
  return { update, insert };
}
