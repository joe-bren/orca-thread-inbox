import {
  agents,
  baselineBatch,
  canNest,
  canSettle,
  parentOf,
  tree,
  type Branch,
  attention,
  defaults,
  edit,
  link,
  order,
  reconcile,
  rehome,
  shelf,
  unread,
  woke,
  type Config,
  type Edit,
  type Launch,
  type Meta,
  type Shelf,
  type Snapshot,
  type Thread,
  type Workspace,
} from "./model.ts";
import { localSnoozeDate, localSnoozeTime } from "./upstream.ts";
import {
  el,
  icon,
  btn,
  field,
  modal,
  dialog,
  age,
  choice,
  tell,
  toast,
  fail,
} from "./ui.ts";
type Prefs = Config & {
  baselineAt?: number;
  project: string;
  icons: Record<string, string>;
  favorites: string[];
  collapsed: string[];
  drafts: Record<string, Launch>;
  agent: string;
};
type Store = { prefs: Prefs; meta: Record<string, Meta> };
let prefs: Prefs = {
  ...defaults,
  project: "",
  icons: {},
  favorites: [],
  collapsed: ["Working", "Snoozed", "Settled"],
  drafts: {},
  agent: "codex",
};
let meta: Store["meta"] = {},
  snapshot: Snapshot = { threads: [], projects: [], spaces: [], warnings: [] },
  spaces = new Map<string, Workspace>();
let archive = false,
  filter = "",
  onlyUnread = false,
  selected = new Set<string>(),
  visible: Thread[] = [],
  drag: Thread | undefined,
  anchor = "",
  loaded = false;
const head = document.querySelector("header")!,
  main = document.querySelector("main")!,
  foot = document.querySelector("footer")!,
  notice = document.querySelector("#notice")!;
const search = el("input"),
  project = (w: Workspace) =>
    JSON.stringify([w.hostId || "local", w.projectId || w.id]);
const space = (t: Thread) => spaces.get(t.workspace)!,
  m = (t: Thread) => meta[t.id] ?? {},
  name = (t: Thread) => m(t).title || t.title;
const displaySpace = (t: Thread) =>
  (t.displayProject &&
    snapshot.spaces.find(
      (w) =>
        w.projectId === t.displayProject && (w.hostId || "local") === "local",
    )) ||
  space(t);
const info = (w: Workspace) =>
  snapshot.projects.find(
    (p) =>
      p.id === w.projectId && (p.hostId || "local") === (w.hostId || "local"),
  );
function logo(w: Workspace) {
  const src = info(w)?.logo;
  if (!src || prefs.icons[project(w)]) return;
  const image = el("img", "logo");
  image.src = src;
  image.alt = "";
  return image;
}
const projectName = (w: Workspace) =>
  info(w)?.alias ||
  w.project ||
  snapshot.projects.find((p) => p.id === w.projectId && p.hostId === w.hostId)
    ?.name ||
  w.name;
const badge = (w: Workspace) =>
  prefs.icons[project(w)] || projectName(w).slice(0, 1).toUpperCase();
const scoped = () =>
  snapshot.spaces.filter((w) => !prefs.project || project(w) === prefs.project);
let historyId = "";
let saving = Promise.resolve();
function save() {
  const data = JSON.parse(JSON.stringify({ prefs, meta }));
  saving = saving
    .then(() => orca.storage.set("inbox-v1", data))
    .then(() => {
      notice.textContent = "";
    })
    .catch(() => {
      notice.textContent =
        "Save failed. Changes are only in this panel. Free space and retry.";
    });
  return saving;
}
function mutate(text: string, fn: () => void) {
  const old = structuredClone({ prefs, meta });
  try {
    fn();
  } catch (e) {
    ({ prefs, meta } = old);
    throw e;
  }
  dialog.close();
  selected.clear();
  draw();
  void save();
  tell(text, () => {
    ({ prefs, meta } = old);
    draw();
    void save();
  });
}
function change(rows: Thread[], action: Edit, until?: number) {
  const now = Date.now();
  mutate(
    rows.length + " thread" + (rows.length === 1 ? "" : "s") + " updated",
    () => {
      for (const t of rows) meta[t.id] = edit(t, m(t), action, now, until);
    },
  );
}
function projectFilter(key: string) {
  historyId = "";
  prefs.project = key;
  void refresh();
  selected.clear();
  dialog.close();
  draw();
  void save();
}
function projects() {
  const list = el("div", "list"),
    query = field("Find a project");
  const display = () => {
    list.replaceChildren(
      btn("All projects", () => projectFilter(""), "folder", "label"),
    );
    const seen = new Set<string>();
    const ordered = [...snapshot.spaces].sort(
      (a, b) =>
        Number(prefs.favorites.includes(project(b))) -
          Number(prefs.favorites.includes(project(a))) || last(b) - last(a),
    );
    for (const w of ordered) {
      const id = project(w);
      if (
        seen.has(id) ||
        !projectName(w).toLowerCase().includes(query.input.value.toLowerCase())
      )
        continue;
      seen.add(id);
      const line = el("div", "line");
      const fav = prefs.favorites.includes(id);
      const image = logo(w);
      const pick = btn(
        (image ? "" : badge(w)) +
          "  " +
          projectName(w) +
          (w.hostId && w.hostId !== "local" ? " · " + w.hostId : ""),
        () => projectFilter(id),
        undefined,
        "fill truncate",
      );
      if (image) pick.prepend(image);
      line.append(
        pick,
        btn(
          fav ? "Unpin project" : "Pin project",
          () => {
            prefs.favorites = fav
              ? prefs.favorites.filter((x) => x !== id)
              : [...prefs.favorites, id];
            display();
            void save();
          },
          "pin",
          fav ? "accent" : "",
        ),
        btn("Manage project", () => manage(w), "more"),
      );
      list.append(line);
    }
  };
  query.input.oninput = display;
  display();
  modal("Projects", query.box, list);
  query.input.focus();
}
function last(w: Workspace) {
  return Math.max(
    0,
    ...snapshot.threads.filter((t) => t.workspace === w.id).map((t) => t.at),
  );
}
function manage(w: Workspace) {
  const id = project(w),
    image = field("Project emoji or initials", prefs.icons[id]),
    box = el("div", "list");
  image.input.maxLength = 8;
  box.append(
    image.box,
    btn("Save icon", () =>
      mutate(
        "Project icon updated",
        () => (prefs.icons[id] = image.input.value.trim()),
      ),
    ),
  );
  for (const item of snapshot.spaces.filter((x) => project(x) === id)) {
    const line = el("div", "line");
    line.append(
      btn(
        item.name,
        async () => {
          await orca.plugin.request("workspace", { id: item.id });
          dialog.close();
        },
        undefined,
        "fill truncate",
      ),
      btn(
        "Rename workspace",
        () => {
          const n = field("Orca workspace name", item.name);
          modal(
            "Rename workspace",
            n.box,
            btn("Rename in Orca", async () => {
              await orca.plugin.request("workspace", {
                id: item.id,
                name: n.input.value,
              });
              dialog.close();
              await refresh();
            }),
          );
        },
        "edit",
      ),
      btn(
        "Workspace history",
        async () => {
          historyId = item.id;
          prefs.project = id;
          selected.clear();
          dialog.close();
          await refresh();
        },
        "clock",
      ),
      btn("New thread here", () => compose(undefined, item.id), "add"),
    );
    box.append(line, el("small", "path", item.path));
  }
  modal(projectName(w), box);
}
function compose(key?: string, workspace?: string) {
  const draft = key ? prefs.drafts[key] : undefined,
    opts = workspace
      ? snapshot.spaces.filter(
          (w) => project(w) === project(spaces.get(workspace)!),
        )
      : scoped();
  if (!opts.length) throw Error("Add a project in Orca first.");
  const dest = choice(
    "Workspace",
    opts.map((w) => [
      w.id,
      projectName(w) + " / " + w.name + " · " + (w.hostId || "local"),
    ]),
    draft?.workspace || workspace || snapshot.current || "",
  );
  const agent = choice(
    "Agent",
    agents.map((a) => [a, a]),
    draft?.agent || prefs.agent,
  );
  const task = field("What should we work on?", draft?.prompt, true),
    branch = field("New worktree name · optional", draft?.name),
    base = field("Base branch · optional", draft?.base);
  const sync = () => {
    branch.box.hidden = spaces.get(dest.value)?.kind !== "worktree";
    base.box.hidden = branch.box.hidden || !branch.input.value;
  };
  dest.onchange = sync;
  branch.input.oninput = sync;
  sync();
  const read = (background = false): Launch => ({
    workspace: dest.value,
    agent: agents.find((x) => x === agent.value)!,
    name: branch.box.hidden ? "" : branch.input.value.trim(),
    base: base.box.hidden ? "" : base.input.value.trim(),
    prompt: task.input.value,
    background,
  });
  let busy = false;
  const send = async (background = false) => {
    if (busy) return;
    const input = read(background);
    if (!input.prompt.trim()) throw Error("Enter a task.");
    busy = true;
    try {
      const result = await orca.plugin.request("launch", input, {
        timeoutMs: 120000,
      });
      if (key) delete prefs.drafts[key];
      prefs.agent = input.agent;
      void save();
      dialog.close();
      tell(result.focused ? "Started thread" : "Started in background");
      if (background) compose(undefined, input.workspace);
      await refresh();
    } finally {
      busy = false;
    }
  };
  const controls = el("div", "actions");
  controls.append(
    btn("Save draft", () =>
      mutate("Draft saved", () => {
        prefs.drafts[key || crypto.randomUUID()] = read();
      }),
    ),
    btn("Background", () => send(true)),
    btn("Start", () => send(), undefined, "primary"),
  );
  if (key)
    controls.append(
      btn("Discard", () =>
        mutate("Draft removed", () => delete prefs.drafts[key]),
      ),
    );
  task.input.onkeydown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void send(true).catch(fail);
    }
  };
  modal(
    "New thread",
    dest,
    agent,
    task.box,
    branch.box,
    base.box,
    controls,
    el(
      "small",
      "",
      "Saved drafts stay in local plugin storage. Keep secrets out.",
    ),
  );
  task.input.focus();
}
function snooze(rows: Thread[]) {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const custom = el("input");
  custom.type = "datetime-local";
  custom.value = localSnoozeDate(tomorrow) + "T" + localSnoozeTime(tomorrow);
  custom.setAttribute("aria-label", "Wake at");
  const wake = (until: number) => change(rows, "snooze", until);
  modal(
    "Snooze",
    btn("In one hour", () => wake(Date.now() + 3600000)),
    btn("In three hours", () => wake(Date.now() + 10800000)),
    btn("Tomorrow at 9 AM", () => wake(+tomorrow)),
    btn("In one week", () => wake(Date.now() + 604800000)),
    btn("Indefinitely", () => wake(253402300799000)),
    custom,
    btn("Set custom time", () => wake(+new Date(custom.value))),
  );
}
function details(t: Thread) {
  const w = space(t),
    p = m(t),
    title = field("Thread name", name(t)),
    url = field("GitHub or GitLab link", p.link),
    note = field("Private note", p.note, true);
  note.input.maxLength = 1500;
  url.input.maxLength = 1024;
  const box = el("div", "list");
  box.append(
    el(
      "small",
      "path",
      [
        t.agent,
        w.hostId || "local",
        t.branch || w.branch,
        w.path,
        t.session,
        t.messages !== undefined
          ? t.messages + " messages · " + t.tokens + " tokens"
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
    ),
    title.box,
    url.box,
    note.box,
    btn(
      "Save",
      () =>
        mutate("Details saved", () => {
          meta[t.id] = {
            ...p,
            title: title.input.value.trim(),
            link: link(url.input.value.trim()),
            note: note.input.value,
          };
        }),
      undefined,
      "primary",
    ),
  );
  if (p.link)
    box.append(
      btn("Open linked issue or PR", () =>
        orca.host.call("shell.openExternal", { url: link(p.link!) }),
      ),
    );
  box.append(
    btn("New thread here", () => compose(undefined, w.id)),
    btn("Manage project", () => manage(w)),
  );
  const views = el("div", "actions");
  for (const view of ["Changes", "Checks", "Files", "Tasks", "Board"] as const)
    views.append(
      btn(view, async () => {
        await orca.plugin.request("navigate", { id: w.id, view });
        dialog.close();
      }),
    );
  box.append(views);
  const copy = el("div", "actions");
  for (const [label, value] of [
    ["path", w.path],
    ["branch", t.branch || w.branch],
    ["session ID", t.session],
  ] as const) {
    if (value)
      copy.append(
        btn("Copy " + label, () => {
          const input = el("textarea");
          input.value = value;
          dialog.append(input);
          input.select();
          const ok = document.execCommand("copy");
          input.remove();
          if (!ok)
            throw Error("Copy unavailable. Select the value in details.");
          dialog.close();
          tell("Copied " + label);
        }),
      );
  }
  box.append(copy);
  modal("Thread details", box);
}
function group(rows: Thread[]) {
  const f = field("Group name", m(rows[0]).group),
    list = el("div", "actions");
  const set = (v: string) =>
    mutate("Group updated", () => {
      for (const t of rows) meta[t.id] = { ...m(t), group: v };
    });
  for (const g of new Set(Object.values(meta).map((v) => v.group)))
    if (g) list.append(btn(g, () => set(g)));
  modal(
    "Group threads",
    f.box,
    list,
    btn("Save group", () => set(f.input.value.trim())),
    btn("Remove from group", () => set("")),
  );
}
function nest(t: Thread) {
  const query = field("Find a parent thread"),
    list = el("div", "list");
  const byId = new Map(snapshot.threads.map((r) => [r.id, r]));
  const candidates = snapshot.threads.filter(
    (r) =>
      !m(r).archived &&
      project(displaySpace(r)) === project(displaySpace(t)) &&
      canNest(t, r, byId, meta),
  );
  const set = (parent?: string | null) =>
    mutate("Nesting updated", () => {
      meta[t.id] = { ...m(t), parent };
    });
  const display = () => {
    list.replaceChildren();
    if (parentOf(t, meta) || (t.outside && m(t).parent === undefined))
      list.append(btn("Move to top level", () => set(null)));
    if (m(t).parent !== undefined)
      list.append(btn("Use automatic nesting", () => set()));
    for (const r of candidates) {
      const text = name(r) + " · " + r.agent + " · " + shelf(r, m(r), prefs);
      if (text.toLowerCase().includes(query.input.value.toLowerCase()))
        list.append(btn(text, () => set(r.id), undefined, "truncate"));
    }
    if (!list.children.length)
      list.append(el("small", "", "No eligible parent in this project"));
  };
  query.input.oninput = display;
  display();
  modal("Nest under", query.box, list);
  query.input.focus();
}
function actions(rows: Thread[]) {
  const t = rows[0],
    p = m(t),
    list = el("div", "list");
  const action = (title: string, e: Edit) => btn(title, () => change(rows, e));
  if (archive) list.append(action("Restore", "restore"));
  else {
    list.append(
      p.pin ? action("Unpin", "unpin") : action("Pin", "pin"),
      p.until || p.settled
        ? action(p.until ? "Wake" : "Un-settle", "wake")
        : action("Settle", "settle"),
      btn("Snooze…", () => snooze(rows)),
      unread(t, p)
        ? action("Mark read", "read")
        : action("Mark unread", "unread"),
      btn("Group…", () => group(rows)),
    );
    if (rows.length === 1)
      list.append(
        btn("Rename, link & details", () => details(t)),
        btn("Nest under…", () => nest(t)),
        btn("Filter by project", () => projectFilter(project(displaySpace(t)))),
        btn("New thread here", () => compose(undefined, t.workspace)),
      );
    list.append(
      btn(
        p.never ? "Auto-settle · follow settings" : "Auto-settle · never",
        () =>
          mutate("Auto-settle updated", () => {
            for (const r of rows) meta[r.id] = { ...m(r), never: !p.never };
          }),
      ),
      action("Archive", "archive"),
    );
  }
  modal(rows.length === 1 ? name(t) : rows.length + " selected", list);
}
function settings() {
  const days = field("Auto-settle after days · 0 disables", String(prefs.days));
  const box = el("div", "list"),
    next = { ...prefs };
  for (const [key, label] of [
    ["working", "Working section"],
    ["groupProjects", "Group by project"],
    ["keepPR", "Keep threads with linked PRs"],
  ] as const) {
    const row = el("label", "line"),
      check = el("input");
    check.type = "checkbox";
    check.checked = next[key];
    check.onchange = () => (next[key] = check.checked);
    row.append(check, label);
    box.append(row);
  }
  modal(
    "Inbox settings",
    days.box,
    box,
    btn(
      "Save settings",
      () => {
        if (!/^\d{1,3}$/.test(days.input.value))
          throw Error("Use 0 to 999 days.");
        prefs = { ...next, days: Number(days.input.value) };
        dialog.close();
        tick();
        draw();
        void save();
      },
      undefined,
      "primary",
    ),
    btn("Archive", () => {
      archive = true;
      selected.clear();
      dialog.close();
      draw();
    }),
    el(
      "small",
      "",
      "Shift-click selects a range. Right-click for actions. Use J/K to move, E to settle, P to pin, S to snooze and / to search.",
    ),
  );
}
async function open(t: Thread) {
  const { focused } = await orca.plugin.request("open", { id: t.id });
  if (!focused)
    throw Error("Orca could not focus the terminal. Refresh and try again.");
  meta[t.id] = edit(t, m(t), "read", Date.now());
  draw();
  void save();
}
function drop(e: DragEvent, s: Shelf, onto?: Thread) {
  e.preventDefault();
  e.stopPropagation();
  const t = drag;
  drag = undefined;
  if (!t || t === onto) return;
  try {
    if (s === "Snoozed") return snooze([t]);
    if (s === "Settled") return change([t], "settle");
    if (s !== "Inbox" && s !== "Pinned") return;
    mutate("Thread moved", () => {
      const now = Date.now();
      let updated = edit(t, m(t), s === "Pinned" ? "pin" : "wake", now);
      if (s === "Inbox") updated = edit(t, updated, "unpin", now);
      updated.group = onto ? m(onto).group : "";
      const ordered = visible.filter(
        (r) => r !== t && shelf(r, m(r), prefs) === s,
      );
      ordered.splice(onto ? ordered.indexOf(onto) : 0, 0, t);
      meta[t.id] = updated;
      ordered.forEach(
        (r, i) => (meta[r.id] = { ...m(r), rank: now - i, rankAt: now }),
      );
    });
  } catch (err) {
    fail(err);
  }
}
function row(t: Thread, s: Shelf) {
  const w = space(t),
    p = m(t),
    fresh = unread(t, p);
  const r = el(
    "div",
    "row" + (selected.has(t.id) ? " selected" : "") + (fresh ? " unread" : ""),
  );
  r.dataset.id = t.id;
  r.draggable = true;
  r.ondragstart = (e) => {
    drag = t;
    e.dataTransfer?.setData("text/plain", "Thread");
  };
  r.ondragend = () => (drag = undefined);
  r.ondragover = (e) => e.preventDefault();
  r.ondrop = (e) => drop(e, s, t);
  r.oncontextmenu = (e) => {
    e.preventDefault();
    actions(
      selected.has(t.id) ? visible.filter((x) => selected.has(x.id)) : [t],
    );
  };
  const b = el("button", "thread");
  b.title = name(t);
  b.setAttribute(
    "aria-label",
    (t.state === "past" ? "Resume " : "Open ") + name(t),
  );
  b.onclick = (e) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey || selected.size) {
      if (e.shiftKey && anchor) {
        const a = visible.findIndex((x) => x.id === anchor),
          z = visible.indexOf(t);
        if (a >= 0)
          for (const x of visible.slice(Math.min(a, z), Math.max(a, z) + 1))
            selected.add(x.id);
      } else if (selected.has(t.id)) selected.delete(t.id);
      else selected.add(t.id);
      anchor = t.id;
      draw();
    } else {
      anchor = t.id;
      b.disabled = true;
      void open(t)
        .catch(fail)
        .finally(() => (b.disabled = false));
    }
  };
  const copy = el("span", "copy"),
    sub = el("span", "sub");
  const state = attention(t)
    ? t.state === "failed"
      ? "Failed"
      : "Input"
    : p.until
      ? p.until > 2e14
        ? "Later"
        : new Date(p.until).toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })
      : woke(t, p)
        ? "Woke"
        : t.state === "working"
          ? "Working"
          : t.state === "past"
            ? "Resume"
            : fresh
              ? "Done"
              : "";
  if (state)
    sub.append(
      el(
        "span",
        attention(t) ? "alert" : t.state === "working" ? "accent" : "status",
        state,
      ),
    );
  sub.append(
    el(
      "span",
      "truncate",
      [
        projectName(displaySpace(t)),
        t.branch || w.branch || w.name,
        t.agent,
        p.link ? "Linked" : "",
        p.note ? "Note" : "",
      ]
        .filter(Boolean)
        .join(" · "),
    ),
  );
  copy.append(el("span", "title truncate", name(t)), sub);
  const mark = el("span", "mark"),
    brand = displaySpace(t);
  mark.append(selected.has(t.id) ? "✓" : (logo(brand) ?? badge(brand)));
  b.append(mark, copy);
  const side = el("div", "side");
  side.append(el("small", "time", age(t.at)));
  if (!archive)
    side.append(
      p.until || p.settled
        ? btn(p.until ? "Wake" : "Un-settle", () => change([t], "wake"), "back")
        : btn("Settle", () => change([t], "settle"), "check"),
    );
  side.append(btn("Thread actions", () => actions([t]), "more"));
  r.append(b, side);
  return r;
}
function toggle(key: string) {
  prefs.collapsed = prefs.collapsed.includes(key)
    ? prefs.collapsed.filter((x) => x !== key)
    : [...prefs.collapsed, key];
  draw();
  void save();
}
function settleAll(rows: Thread[]) {
  const batch = rows.filter(canSettle);
  modal(
    "Settle " + batch.length + " threads?",
    el(
      "p",
      "",
      "Moves eligible threads in this Inbox view to Settled. Running agents and input requests stay visible. No sessions are deleted.",
    ),
    btn(
      "Settle " + batch.length + " threads",
      async () => {
        const next = historyId
          ? await orca.plugin.request("history", { id: historyId })
          : await orca.plugin.request("snapshot");
        const current = new Map(next.threads.map((t) => [t.id, t]));
        const checked = batch.map((t) => {
          const latest = current.get(t.id);
          if (
            !latest ||
            latest.at !== t.at ||
            !canSettle(latest) ||
            shelf(latest, m(latest), prefs) !== "Inbox"
          )
            throw Error("Threads changed. Close and refresh before settling.");
          return latest;
        });
        change(checked, "settle");
      },
      undefined,
      "primary",
    ),
  );
}
function renderTree(list: HTMLElement, items: Thread[], s: Shelf) {
  const add = (branch: Branch, depth: number) => {
    const { t, count, nodes } = branch,
      r = row(t, s);
    visible.push(t);
    if (depth) {
      r.style.marginLeft = Math.min(depth, 5) * 14 + "px";
      r.classList.add("nested");
    }
    const key = "branch:" + t.id;
    const locked = !!filter || nodes.some((n) => n.active);
    const folded = !locked && prefs.collapsed.includes(key);
    if (count) {
      const toggleBranch = btn(
        (folded ? "Expand " : "Collapse ") +
          count +
          (count === 1 ? " subagent" : " subagents"),
        () => toggle(key),
        folded ? "right" : "down",
        "disclosure",
      );
      toggleBranch.setAttribute("aria-expanded", String(!folded));
      toggleBranch.disabled = locked;
      toggleBranch.append(String(count));
      r.prepend(toggleBranch);
    }
    list.append(r);
    if (!folded) for (const child of nodes) add(child, depth + 1);
  };
  const families = new Map<string, Branch[]>();
  for (const b of tree(items, meta)) {
    const t = b.t;
    const key =
      parentOf(t, meta) ?? (m(t).parent === undefined ? t.outside : undefined);
    if (!key) {
      add(b, 0);
      continue;
    }
    const branches = families.get(key) ?? [];
    branches.push(b);
    families.set(key, branches);
  }
  for (const [id, branches] of families) {
    const parent = snapshot.threads.find((t) => t.id === id);
    const key = "family:" + id;
    const locked = !!filter || branches.some((b) => b.active);
    const folded = !locked && prefs.collapsed.includes(key);
    const caption =
      parent && !m(parent).archived
        ? name(parent)
        : "Parent outside view · " + (parent ? "archived" : id.slice(-8));
    const header = btn(
      caption,
      () => toggle(key),
      folded ? "right" : "down",
      "label family truncate",
    );
    header.append(
      el(
        "span",
        "count",
        String(branches.reduce((n, b) => n + b.count + 1, 0)),
      ),
    );
    header.disabled = locked;
    header.setAttribute("aria-expanded", String(!folded));
    list.append(header);
    if (!folded) for (const b of branches) add(b, 1);
  }
}
function draw() {
  const focus =
    document.activeElement?.closest<HTMLElement>(".row")?.dataset.id;
  const w = scoped()[0];
  const bar = el("div", "line bar");
  bar.append(
    btn(
      archive
        ? "Archive"
        : prefs.project && w
          ? projectName(w)
          : "All projects",
      archive
        ? () => {
            archive = false;
            draw();
          }
        : projects,
      archive ? "back" : "folder",
      "label fill truncate picker",
    ),
    btn("Refresh", refresh, "refresh"),
    btn("Settings", settings, "settings"),
    btn("New thread", () => compose(), "add", "primary"),
  );
  const image = !archive && prefs.project && w && logo(w);
  if (image) bar.querySelector(".picker svg")?.replaceWith(image);
  const strip = el("div", "line strip");
  if (!head.contains(search)) strip.append(icon("search"), search);
  strip.append(
    btn(
      "Unread",
      () => {
        onlyUnread = !onlyUnread;
        draw();
      },
      undefined,
      onlyUnread ? "active" : "",
    ),
  );
  if (!head.contains(search)) head.replaceChildren(bar, strip);
  else {
    head.firstElementChild?.replaceWith(bar);
    head.lastElementChild?.lastElementChild?.replaceWith(
      strip.lastElementChild!,
    );
  }
  const match = (t: Thread) => {
    const p = m(t),
      w = space(t);
    return (
      (!historyId || t.workspace === historyId) &&
      !!p.archived === archive &&
      (!prefs.project || project(displaySpace(t)) === prefs.project) &&
      (!onlyUnread || unread(t, p)) &&
      [
        name(t),
        p.note,
        p.group,
        p.link,
        w.name,
        w.path,
        projectName(displaySpace(t)),
        w.branch,
        t.branch,
        t.agent,
        t.session,
      ]
        .join(" ")
        .toLowerCase()
        .includes(filter)
    );
  };
  const rows = snapshot.threads.filter(match);
  selected = new Set(rows.filter((t) => selected.has(t.id)).map((t) => t.id));
  visible = [];
  main.replaceChildren();
  foot.replaceChildren();
  if (historyId)
    main.append(
      btn(
        "History · " + (spaces.get(historyId)?.name || "workspace"),
        () => projectFilter(""),
        "close",
        "label",
      ),
    );
  if (selected.size) {
    const batch = el("div", "line batch");
    batch.append(
      btn(
        selected.size + " selected",
        () => actions(rows.filter((t) => selected.has(t.id))),
        "more",
        "label fill",
      ),
      btn(
        "Clear selection",
        () => {
          selected.clear();
          draw();
        },
        "close",
      ),
    );
    main.append(batch);
  }
  if (!archive)
    for (const [key, d] of Object.entries(prefs.drafts)) {
      const dest = spaces.get(d.workspace);
      if (
        dest &&
        (!prefs.project || prefs.project === project(dest)) &&
        d.prompt.toLowerCase().includes(filter)
      )
        main.append(
          btn(
            "Draft · " + (d.prompt || dest.name),
            () => compose(key),
            "edit",
            "label draft truncate",
          ),
        );
    }
  for (const t of rows) {
    if (
      !archive &&
      m(t).settled &&
      (t.state === "waiting" || t.state === "blocked")
    ) {
      const prompt = btn(
        "Needs input · " + name(t),
        () => open(t),
        undefined,
        "request truncate",
      );
      main.append(prompt);
    }
  }
  const sections: Shelf[] = archive
    ? ["Archive"]
    : ["Pinned", "Inbox", "Working", "Snoozed", "Settled"];
  for (const s of sections) {
    const matches = rows
      .filter((t) => shelf(t, m(t), prefs) === s)
      .sort(
        (a, b) =>
          order(b, m(b), s) - order(a, m(a), s) || a.id.localeCompare(b.id),
      );
    if (s === "Working" && (!prefs.working || prefs.groupProjects)) continue;
    if (!matches.length && s === "Pinned" && !drag) continue;
    const box = el("section"),
      closed = !filter && prefs.collapsed.includes(s),
      label = btn(
        s,
        () => toggle(s),
        closed ? "right" : "down",
        "label section",
      );
    label.append(el("span", "count", String(matches.length)));
    label.setAttribute("aria-expanded", String(!closed));
    label.ondragover = (e) => e.preventDefault();
    label.ondrop = (e) => drop(e, s);
    const heading = el("div", "line");
    heading.append(label);
    if (s === "Inbox" && matches.some(canSettle))
      heading.append(
        btn("Settle all", () => settleAll(matches), "check", "label settleAll"),
      );
    box.append(heading);
    if (!closed) {
      const list = el("div", "rows"),
        groups = new Map<string, Thread[]>();
      for (const t of matches) {
        const g =
          s === "Inbox" && prefs.groupProjects
            ? projectName(displaySpace(t))
            : m(t).group || "";
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push(t);
      }
      for (const [g, items] of [...groups].sort(
        ([a], [b]) => Number(!a) - Number(!b),
      )) {
        if (g) {
          const id = JSON.stringify([s, g]),
            fold = !filter && prefs.collapsed.includes(id);
          const groupBar = el("div", "line group");
          groupBar.append(
            btn(
              g + " · " + items.length,
              () => toggle(id),
              fold ? "right" : "down",
              "label fill truncate",
            ),
            btn("Group actions", () => actions(items), "more"),
          );
          const brand =
            s === "Inbox" &&
            prefs.groupProjects &&
            logo(displaySpace(items[0]));
          if (brand)
            groupBar.firstElementChild?.firstElementChild?.after(brand);
          list.append(groupBar);
          if (fold) continue;
        }
        renderTree(list, items, s);
      }
      if (!matches.length && (s === "Inbox" || s === "Archive"))
        list.append(
          el(
            "div",
            "empty",
            filter || onlyUnread
              ? "No matching threads"
              : archive
                ? "Archive is empty"
                : "Inbox clear",
          ),
        );
      box.append(list);
    }
    if (["Working", "Snoozed", "Settled"].includes(s) && !filter)
      foot.append(box);
    else main.append(box);
  }
  if (snapshot.warnings.length)
    main.append(el("small", "warning", snapshot.warnings.join(" ")));
  if (focus) focusRow(visible.findIndex((t) => t.id === focus));
}
function focusRow(i: number) {
  if (i >= 0)
    document
      .querySelectorAll<HTMLButtonElement>(".thread")
      [i]?.focus({ preventScroll: true });
}
function tick() {
  const now = Date.now();
  let changed = false;
  for (const t of snapshot.threads) {
    const prev = m(t),
      next = reconcile(t, prev, prefs, now);
    if (JSON.stringify(prev) !== JSON.stringify(next)) {
      meta[t.id] = next;
      changed = true;
    }
  }
  if (changed) {
    draw();
    void save();
  }
}
let pending = false,
  again = false;
async function refresh() {
  if (pending) {
    again = true;
    return;
  }
  pending = true;
  try {
    if (!loaded) {
      const store = (await orca.storage.get("inbox-v1")) as Store | null;
      if (store) {
        prefs = { ...prefs, ...store.prefs };
        meta = store.meta;
      }
      loaded = true;
    }
    const next = historyId
      ? await orca.plugin
          .request("history", { id: historyId })
          .catch(async () => {
            historyId = "";
            return orca.plugin.request("snapshot");
          })
      : await orca.plugin.request("snapshot");
    for (const t of next.threads) {
      if (t.session && t.terminal && !meta[t.id]) {
        const temp = JSON.stringify([
          t.workspace,
          t.agent,
          "terminal",
          t.terminal,
        ]);
        if (meta[temp]) {
          meta[t.id] = meta[temp];
          delete meta[temp];
          void save();
        }
      }
    }
    if (!historyId && rehome(next, meta, prefs.collapsed)) void save();
    snapshot = next;
    spaces = new Map(next.spaces.map((w) => [w.id, w]));
    if (!scoped().length) prefs.project = "";
    const plan = next.baseline;
    if (
      plan &&
      plan.through > (prefs.baselineAt ?? 0) &&
      !historyId &&
      !prefs.project &&
      !archive &&
      !filter &&
      !onlyUnread &&
      !dialog.open &&
      !selected.size
    ) {
      const rows = baselineBatch(next, meta, prefs, Date.now());
      if (rows.length) {
        prefs.baselineAt = plan.through;
        mutate(rows.length + " threads settled", () => {
          for (const t of rows) {
            meta[t.id] =
              t.state === "waiting"
                ? { ...m(t), settled: plan.through }
                : edit(t, m(t), "settle", plan.through);
          }
        });
      } else
        next.warnings.push(
          "Settlement skipped. Check the Inbox count and cutoff.",
        );
    }
    tick();
    draw();
  } catch (err) {
    if (!head.children.length)
      main.replaceChildren(btn("Retry loading inbox", refresh));
    fail(err);
  } finally {
    pending = false;
    if (again) {
      again = false;
      schedule();
    }
  }
}
let timeout = 0;
function schedule() {
  clearTimeout(timeout);
  timeout = window.setTimeout(refresh, 420);
}
search.placeholder = "Search threads, branches, projects";
search.setAttribute("aria-label", "Search threads");
search.type = "search";
search.oninput = () => {
  filter = search.value.trim().toLowerCase();
  selected.clear();
  draw();
  main.scrollTop = 0;
};
document.onkeydown = (e) => {
  if (dialog.open || e.target instanceof HTMLInputElement) return;
  const i = visible.findIndex(
    (t) =>
      t.id === document.activeElement?.closest<HTMLElement>(".row")?.dataset.id,
  );
  const t = visible[i];
  try {
    if ((e.metaKey || e.ctrlKey) && e.key === "z" && !toast.hidden) {
      toast.querySelector("button")?.click();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "/") {
      e.preventDefault();
      search.focus();
    }
    if (e.key === "Escape") {
      selected.clear();
      draw();
    }
    if (e.key === "j" || e.key === "k") {
      const next = Math.max(
        0,
        Math.min(visible.length - 1, i + (e.key === "j" ? 1 : -1)),
      );
      focusRow(next);
      document.activeElement?.scrollIntoView({ block: "nearest" });
    }
    if (t && !archive) {
      if (e.key === "s") snooze([t]);
      if (e.key === "p") change([t], m(t).pin ? "unpin" : "pin");
      if (e.key === "e") {
        change([t], m(t).settled || m(t).until ? "wake" : "settle");
        focusRow(Math.min(i, visible.length - 1));
      }
    }
  } catch (err) {
    fail(err);
  }
};
orca.plugin.on("changed", schedule);
orca.on("workspace.changed", schedule);
orca.on("workspace.created", schedule);
orca.on("workspace.removed", schedule);
document.onvisibilitychange = () => {
  if (!document.hidden) schedule();
};
setInterval(() => {
  if (!document.hidden && loaded) {
    tick();
    if (!dialog.open && !drag) void refresh();
  }
}, 30000);
void refresh();
