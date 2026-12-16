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
