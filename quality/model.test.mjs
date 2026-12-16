import test from "node:test";
import assert from "node:assert/strict";
import {
  edit,
  defaults as c,
  reconcile,
  shelf,
  link,
  woke,
  order,
} from "../src/model.ts";
import activate from "../src/worker.ts";
const t = { state: "done", at: 100 },
  sleep = edit(t, {}, "snooze", 110, 300),
  settled = edit(t, {}, "settle", 110);
test("a completion stays snoozed, a fresh failure wakes once", () => {
  assert.equal(reconcile({ ...t, at: 115 }, sleep, c, 120).until, 300);
  const err = { state: "failed", at: 115 },
    m = reconcile(err, sleep, c, 120);
  assert.equal(m.woke, 115);
  assert.equal(woke(err, m), true);
  assert.equal(woke(err, edit(err, m, "read", 150)), false);
  assert.equal(reconcile(err, m, c, 320).woke, 115);
});
test("existing questions wait, later input wakes and approvals stay visible", () => {
  const q = { state: "waiting", at: 101 };
  assert.equal(reconcile(q, sleep, c, 120).until, 300);
  assert.equal(reconcile({ ...q, at: 120 }, sleep, c, 122).until, undefined);
  assert.throws(() => edit({ ...q, state: "blocked" }, {}, "snooze", 110, 150));
  assert.equal(reconcile(t, sleep, c, 300).woke, 300);
  assert.throws(() => edit(t, {}, "snooze", 110, 105));
});
test("only new activity reopens settled work and supersedes manual order", () => {
  assert.equal(shelf(t, reconcile(t, settled, c, 200), c), "Settled");
  const active = { state: "working", at: 120 };
  assert.throws(() => edit(active, {}, "settle", 140));
  assert.equal(shelf(active, reconcile(active, settled, c, 200), c), "Working");
  assert.equal(shelf(active, { group: "Shipping" }, c), "Inbox");
  assert.equal(order(active, { rank: 1, rankAt: 115 }, "Inbox"), 120);
});
test("auto-settle respects blockers, overrides and PR protection", () => {
  const now = 1e9;
  assert.equal(reconcile(t, { seen: 110 }, c, now).settled, now);
  for (const extra of [
    { pin: 1 },
    { note: "Review" },
    { never: true },
    { link: "https://github.com/a/b/pull/1" },
    { seen: 0 },
  ])
    assert.equal(
      reconcile(t, { seen: 110, ...extra }, c, now).settled,
      undefined,
    );
  for (const state of ["waiting", "blocked", "working", "failed"])
    assert.equal(
      reconcile({ state, at: 100 }, { seen: 110 }, c, now).settled,
      undefined,
    );
});
test("archive stays reversible and URL validation rejects credential-bearing links", () => {
  assert.equal(shelf(t, edit(t, {}, "archive", 111), c), "Archive");
  assert.equal(
    shelf(t, edit(t, { archived: true }, "restore", 112), c),
    "Inbox",
  );
  for (const x of [
    "javascript:alert(1)",
    "https://github.com.evil.test",
    "https://u@github.com",
    "https://github.com/?q=test",
  ])
    assert.throws(() => link(x));
});
test("worker refuses arbitrary destinations and launches only validated tasks", async () => {
  const handlers = {},
    calls = [];
  activate({
    panels: { handle: (id, f) => (handlers[id] = f) },
    events: { on: () => {} },
    host: {
      call: async (id, args) => {
        calls.push([id, args]);
        return {
          "workspace.list": {
            workspaces: [{ id: "w", kind: "worktree", projectId: "p" }],
          },
          "project.list": { projects: [] },
          "agent.listSessions": { sessions: [] },
          "agents.list": { agents: [] },
          "agent.launch": { terminalId: "a" },
          "terminal.focus": { focused: true },
        }[id];
      },
    },
  });
  const launch = {
    workspace: "w",
    agent: "codex",
    prompt: "Review",
    name: "",
    base: "",
    background: false,
  };
  for (const patch of [
    { workspace: "other" },
    { agent: "invalid" },
    { prompt: "" },
    { name: "../away" },
    { background: "no" },
  ])
    await assert.rejects(handlers.launch({ ...launch, ...patch }));
  await assert.rejects(handlers.open({ id: "fake" }));
  assert.equal(
    calls.some(([x]) =>
      ["workspace.create", "agent.launch", "agent.resume"].includes(x),
    ),
    false,
  );
  await handlers.launch(launch);
  assert.equal(calls.at(-1)[0], "terminal.focus");
  await handlers.launch({ ...launch, name: "docs", background: true });
  assert.equal(calls.at(-1)[0], "workspace.create");
  assert.equal(calls.at(-1)[1].open, false);
});

import { associate } from "../src/local.ts";
import { tree, canNest, canSettle } from "../src/model.ts";
test("direct and indirect subagents follow their parent with stable membership", () => {
  const a = { ...t, id: "a" },
    b = { ...t, id: "b", parent: "a" },
    child = { ...t, id: "c", parent: "b", state: "waiting" };
  const family = [child, b, a];
  const nodes = tree(family, {});
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].count, 2);
  assert.equal(nodes[0].nodes[0].nodes[0].t.id, "c");
  assert.equal(nodes[0].active, true);
  assert.equal(
    canNest(a, child, new Map(family.map((x) => [x.id, x])), {}),
    false,
  );
  assert.equal(tree(family, { a: { parent: "c" } }).length, 3);
  assert.equal(tree([child, b], {})[0].count, 1);
  assert.equal(tree(family, { b: { parent: null } }).length, 2);
  assert.equal(canSettle({ ...t, running: true }), false);
});
test("match exact local IDs, reject ambiguous parents, ignore network images and preserve destinations", () => {
  const s = {
    projects: [
      { id: "p", path: "/demo", hostId: "local" },
      { id: "q", path: "/demo", hostId: "ssh:test" },
    ],
    spaces: [
      { id: "h", hostId: "local", kind: "folder" },
      { id: "r", hostId: "ssh:test" },
    ],
    threads: ["alpha", "bravo", "charlie", "delta"].map((session, i) => ({
      session,
      id: String(i),
      workspace: i === 3 ? "r" : "h",
    })),
  };
  associate(
    s,
    {
      projects: {
        "/demo": {
          label: "Demo",
          source: "demo",
          logo: "https://example.org/a.png",
        },
      },
    },
    [
      { child: "bravo", parent: "alpha", project: "demo" },
      { child: "delta", parent: "alpha" },
      { child: "charlie", parent: "alpha" },
      { child: "charlie", parent: "bravo" },
    ],
  );
  assert.equal(s.threads[1].parent, "0");
  assert.equal(s.threads[1].displayProject, "p");
  assert.equal(s.threads[1].workspace, "h");
  assert.equal(s.threads[2].parent, undefined);
  assert.equal(s.threads[3].parent, undefined);
  assert.equal(s.projects[0].logo, undefined);
  assert.equal(s.projects[0].alias, "Demo");
  assert.equal(s.projects[1].alias, undefined);
});
import { baselineBatch } from "../src/model.ts";
test("one-time settlement requires an exact count and cutoff and never mutes a blocked or running agent", () => {
  const baseline = { through: 100, count: 2, includeWaiting: true };
  const snapshot = {
    baseline,
    threads: [
      { ...t, id: "first" },
      { ...t, id: "second", state: "waiting" },
    ],
  };
  const batch = (now = 101) => baselineBatch(snapshot, {}, c, now).length;
  assert.equal(batch(), 2);
  assert.equal(batch(99), 0);
  assert.equal(batch(3600101), 0);
  baseline.count = 1;
  assert.equal(batch(), 0);
  baseline.count = 2;
  baseline.includeWaiting = false;
  assert.equal(batch(), 0);
  baseline.includeWaiting = true;
  snapshot.threads[0].at = 101;
  assert.equal(batch(), 0);
  snapshot.threads[0].at = 100;
  for (const state of ["working", "blocked"]) {
    snapshot.threads[1].state = state;
    assert.equal(batch(), 0);
  }
});

import { rehome } from "../src/model.ts";
test("importing a local project moves session state once without crossing hosts or matching by title", () => {
  const old = JSON.stringify(["home", "codex", "session", "a"]);
  const row = { id: "new", workspace: "repo", agent: "codex", session: "a" };
  const s = {
    spaces: [
      { id: "home", kind: "folder", path: "/demo", hostId: "local" },
      { id: "repo", kind: "worktree", path: "/demo/app", hostId: "local" },
    ],
    threads: [row],
  };
  const meta = { [old]: { settled: 81 }, child: { parent: old } };
  const collapsed = ["branch:" + old];
  s.spaces[1].hostId = "ssh:demo";
  assert.equal(rehome(s, meta, collapsed), false);
  s.spaces[1].hostId = "local";
  s.threads.push({ ...row, id: old, workspace: "home" });
  assert.equal(rehome(s, meta, collapsed), false);
  s.threads.pop();
  s.spaces[1].path = "/demo2/app";
  assert.equal(rehome(s, meta, collapsed), false);
  s.spaces[1].path = "/demo/app";
  assert.equal(rehome(s, meta, collapsed), true);
  assert.deepEqual(meta, { new: { settled: 81 }, child: { parent: "new" } });
  assert.deepEqual(collapsed, ["branch:new"]);
  assert.equal(rehome(s, meta, collapsed), false);
});
