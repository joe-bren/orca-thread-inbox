import { test, assert, mockHost, mountWorker } from "orca/testing";
import * as worker from "./worker.ts";
import type { Snapshot } from "./model.ts";
test("deduplicates active sessions, focuses the live terminal and resumes history only on request", async () => {
  const visits: string[] = [];
  const sessions = ["a", "b"].map((sessionId) => ({
    workspaceId: "repo",
    agent: "codex",
    sessionId,
    title: "Example",
    updatedAt: 10,
    hostId: "local",
    messageCount: 1,
    totalTokens: 20,
    branch: "main",
    running: sessionId === "a",
    createdAt: 1,
  }));
  const host = mockHost({
    results: {
      "workspace.list": {
        workspaces: [
          {
            id: "repo",
            kind: "worktree",
            name: "Example",
            projectId: "p",
            hostId: "local",
            branch: "main",
            path: "/demo",
          },
        ],
        truncated: false,
      },
      "project.list": { projects: [], truncated: false },
      "workspace.readContext": null,
      "agents.list": {
        agents: [
          {
            title: "Live",
            terminalId: "term",
            agent: "codex",
            sessionId: "a",
            state: "working",
            stateStartedAt: 20,
          },
        ],
      },
      "agent.listSessions": { sessions, truncated: false },
      "terminal.focus": ({ terminalId }: { terminalId: string }) => {
        visits.push(terminalId);
        return { focused: true };
      },
      "agent.resume": () => {
        visits.push("resume");
        return { terminalId: "new", started: true };
      },
    },
  });
  const w = await mountWorker(worker, { host });
  const { threads } = (await w.request("snapshot")) as Snapshot;
  assert.equal(threads.length, 2);
  assert.equal(threads[0].state, "working");
  assert.deepEqual(visits, []);
  for (const t of threads) await w.request("open", { id: t.id });
  assert.deepEqual(visits, ["term", "resume", "new"]);
  assert.deepEqual(w.refusals, []);
  await w.deactivate();
});
