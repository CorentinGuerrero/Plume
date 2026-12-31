const paths: Record<string, string> = {
  table: "M3 4h18v16H3zM3 9h18M3 14.5h18M10 9v11",
  fields: "M3 4h18v16H3zM7 9h3M7 14.5h3M13 9h4.5M13 14.5h4.5",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
  unlock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 7.9-1M12 14v3",
  feather: "M3 21 17 7M6 18v-6l8-8a5 5 0 0 1 7 7l-3 3h-5l2 2-2 2Z",
  moon: "M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z",
  sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
  plus: "M12 5v14M5 12h14",
  git: "M6 8v8m12-8c0 8-12 2-12 8M9 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  sync: "M3 10a9 9 0 0 1 16-4l2 3m0-6v6h-6m6 5a9 9 0 0 1-16 4l-2-3m0 6v-6h6",
  sort: "M4 5h11M4 10h8M4 15h5M18 5v14l-3-3m3 3 3-3",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  panel: "M3 4h18v16H3zM9 4v16",
  folder: "M2 7V5a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v11H2Zm0 3h20",
  star: "M12 2l3 6.4 7 1-5 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5-5 7-1Z",
  move: "M3 19V5h7l3 3h8v11ZM8 14h8l-3-3m3 3-3 3",
  trash: "M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7",
  list: "M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1",
  task: "M20 12v8H4V4h11M8 11l4 4 9-10",
  quote: "M4 13h6v6H4v-7q0-5 5-6m5 7h6v6h-6v-7q0-5 5-6",
  code: "M7 6l-6 6 6 6m10-12 6 6-6 6M14 4l-4 16",
  image:
    "M3 4h18v16H3zM3 17l5-5 4 4 4-6 5 7M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  eye: "M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  pen: "M4 16 17 3l4 4L8 20l-5 1ZM14 6l4 4",
  link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5",
  mic: "M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4M8 22h8",
  gear: "M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M10.5 2h3l.6 2.8 2 .8 2.4-1.5 2.1 2.1-1.5 2.4.8 2 2.8.6v3l-2.8.6-.8 2 1.5 2.4-2.1 2.1-2.4-1.5-2 .8-.6 2.8h-3l-.6-2.8-2-.8-2.4 1.5-2.1-2.1 1.5-2.4-.8-2L1.300 13.500v-3l2.800-.6.8-2L3.400 5.500l2.100-2.100 2.400 1.500 2-.8Z",
  graph: "M8 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0M14 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8 6.5l8 2M6.5 8.5l3 8M17.5 11.5l-4.5 5.5",
  flow: "M8 3h8v5H8zM2 16h8v5H2zM14 16h8v5h-8zM12 8v4M6 16v-4h12v4",
  spark: "M11 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM19 3v4m-2-2h4M19 17v4m-2-2h4",
  notes: "M6 3h14v16H6ZM3 7v15h13M10 8h6m-6 4h4",
  inbox: "M2 13l4-9h12l4 9v7H2ZM2 13h6l2 3h4l2-3h6",
  hash: "M10 3 6 21M18 3l-4 18M4 9h17M3 15h17",
  down: "M6 9l6 6 6-6",
  right: "M9 6l6 6-6 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
};
function icon(name: string) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}
for (const el of document.querySelectorAll<HTMLElement>("[data-icon]"))
  el.prepend(icon(el.dataset.icon));
