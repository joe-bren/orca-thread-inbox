const paths = {
  add: "M12 5v14M5 12h14",
  more: "M5 12h.2M12 12h.2M19 12h.2",
  down: "m6 9 6 6 6-6",
  right: "m9 6 6 6-6 6",
  folder: "M3 19V5h7l2 3h9v11z",
  check: "m4 12 5 5L20 6",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0",
  close: "m6 6 12 12M18 6 6 18",
  refresh: "M20 10a8 8 0 1 0-1 7m1-12v6h-6",
  search: "M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0m-2 5 6 6",
  settings:
    "M3 7h5m4 0h9M3 17h10m4 0h4M12 7a2 2 0 1 0-4 0 2 2 0 1 0 4 0m5 10a2 2 0 1 0-4 0 2 2 0 1 0 4 0",
  pin: "m14 3 7 7-4 1-5 7-6-6 7-5zM9 15l-6 6",
  archive: "M4 9h16v11H4zM3 4h18v5H3zm7 9h4",
  back: "M20 12H4m7-7-7 7 7 7",
  inbox: "M2 13 6 5h12l4 8v6H2zm0 0h6l2 3h4l2-3h6",
  work: "M3 12h4l3-8 4 16 3-8h4",
  edit: "M4 20l1-5L17 3l4 4-12 12zM14 6l4 4",
};
type Icon = keyof typeof paths;
export function icon(name: Icon) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
    path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = "",
  text = "",
) {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
export const dialog = document.querySelector("dialog")!,
  toast = document.querySelector("aside")!;
let timer = 0;
export function tell(text: string, undo?: () => void) {
  toast.replaceChildren(text);
  toast.hidden = false;
  if (undo)
    toast.append(
      btn("Undo", () => {
        undo();
        toast.hidden = true;
      }),
    );
  clearTimeout(timer);
  timer = window.setTimeout(() => (toast.hidden = true), undo ? 5000 : 7000);
}
export function fail(err: unknown) {
  const message =
    err instanceof Error
      ? err.message
      : "Action failed. Refresh and try again.";
  if (dialog.open) {
    const e = dialog.querySelector(".error") ?? el("div", "error");
    e.textContent = message;
    dialog.append(e);
  } else tell(message);
}
export function btn(label: string, fn: () => unknown, glyph?: Icon, cls = "") {
  const b = el("button", cls);
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  if (glyph) b.append(icon(glyph));
  if (!glyph || cls.includes("label")) b.append(label);
  b.onclick = async () => {
    b.disabled = true;
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
export function modal(title: string, ...children: HTMLElement[]) {
  if (dialog.open) dialog.close();
  const head = el("div", "head");
  head.append(
    el("strong", "", title),
    btn("Close", () => dialog.close(), "close"),
  );
  dialog.replaceChildren(head, ...children);
  dialog.setAttribute("aria-label", title);
  dialog.showModal();
}
export function field(label: string, value = "", multi = false) {
  const box = el("label", "field", label),
    input = multi ? el("textarea") : el("input");
  input.value = value;
  input.maxLength = multi ? 16000 : 150;
  box.append(input);
  return { box, input };
}
export function choice(name: string, entries: string[][], value: string) {
  const sel = el("select");
  sel.setAttribute("aria-label", name);
  for (const [id, label] of entries) sel.add(new Option(label, id));
  sel.value = value;
  if (sel.selectedIndex === -1) sel.selectedIndex = 0;
  return sel;
}
export function age(at: number) {
  const min = Math.floor((Date.now() - at) / 60000);
  return min < 1
    ? "now"
    : min < 60
      ? min + "m"
      : min < 1440
        ? Math.floor(min / 60) + "h"
        : Math.floor(min / 1440) + "d";
}
