import { decorate } from "./local.ts";
import type { OrcaWorkerApi } from "orca/worker";
import {
  agents,
  type Snapshot,
  type Thread,
  type Agent,
  type Launch,
} from "./model.ts";

function string(x: unknown, limit = 1024) {
  if (typeof x !== "string" || x.length > limit || x.includes("\0"))
    throw Error("Invalid text or length.");
  return x;
}
function provider(x: unknown): Agent {
  const found = agents.find((a) => a === x);
  if (!found) throw Error("Orca cannot resume this provider by ID.");
  return found;
}
function identity(
  workspace: string,
  agent: string,
  session?: string,
  terminal?: string,
) {
  return JSON.stringify([
    workspace,
    agent,
    session ? "session" : "terminal",
    session || terminal,
  ]);
}
export default function activate(o: OrcaWorkerApi) {
  let latest: Snapshot | undefined;
  let inflight: Promise<Snapshot> | undefined;
  const failures = new Map<string, number>();
  o.events.on("agent.status.changed", (e) => {
    const key = e.sessionId || e.terminalId;
    if (key) {
      if (e.mainAgent?.outcome === "failure")
        failures.set(key, e.mainAgent.stateStartedAt);
      else failures.delete(key);
    }
    o.panels.post("changed", { at: e.receivedAt });
  });
  async function scan(workspaceId?: string): Promise<Snapshot> {
    const [ws, ps, ctx] = await Promise.all([
      o.host.call("workspace.list", { includeStatus: true }),
      o.host.call("project.list"),
      o.host.call("workspace.readContext"),
    ]);
    const warnings: string[] = [];
    if (ws.truncated || ps.truncated || ws.statusTruncated)
      warnings.push("Orca returned a partial workspace list.");
    const rows = new Map<string, Thread>();
    const history = await o.host
      .call(
        "agent.listSessions",
        workspaceId ? { workspaceId, limit: 200 } : { limit: 200 },
      )
      .catch(() => null);
    if (!history)
      warnings.push("Session history unavailable. Showing live agents.");
    else if (history.truncated)
      warnings.push("Only recent sessions are included.");
    const available = new Set(ws.workspaces.map((w) => w.id));
    for (const h of history?.sessions ?? []) {
      if (!h.workspaceId || !available.has(h.workspaceId)) continue;
      const id = identity(h.workspaceId, h.agent, h.sessionId);
      rows.set(id, {
        id,
        session: h.sessionId,
        workspace: h.workspaceId,
        agent: h.agent,
        title: h.title || h.agent,
        at: h.updatedAt,
        state: h.running ? "working" : "past",
        running: h.running,
        branch: h.branch ?? undefined,
        messages: h.messageCount,
        tokens: h.totalTokens,
      });
    }
    const queue = ws.workspaces.filter(
      (w) =>
        w.status?.terminalCount !== 0 ||
        w.status?.state === "working" ||
        w.status?.state === "permission",
    );
    let missed = 0;
    async function collect() {
      while (queue.length) {
        const w = queue.shift()!;
        const result = await o.host
          .call("agents.list", { workspaceId: w.id })
          .catch(() => null);
        if (!result) {
          missed++;
          continue;
        }
        for (const a of result.agents) {
          const session = a.sessionId || undefined,
            terminal = a.terminalId || undefined;
          if (!session && !terminal) continue;
          const agent = a.agent || "Agent",
            id = identity(w.id, agent, session, terminal),
            prior = rows.get(id);
          const failure = failures.get(session || terminal!);
          rows.set(id, {
            ...prior,
            running: a.state === "working",
            id,
            workspace: w.id,
            agent,
            terminal,
            session,
            title: a.task?.title || prior?.title || a.title || agent,
            state:
              failure !== undefined &&
              failure >= a.stateStartedAt &&
              a.state === "done"
                ? "failed"
                : a.state,
            at: Math.max(prior?.at ?? 0, a.stateStartedAt),
          });
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, collect));
    if (missed)
      warnings.push(
        "Could not load agents in " + missed + " workspaces. Refresh to retry.",
      );
    const snapshot: Snapshot = {
      spaces: ws.workspaces,
      projects: ps.projects,
      threads: [...rows.values()],
      warnings,
      current: ctx?.workspaceId,
    };
    await decorate(snapshot);
    return (latest = JSON.parse(JSON.stringify(snapshot)));
  }
  function snapshot() {
    return (inflight ??= scan().finally(() => {
      inflight = undefined;
    }));
  }
  o.panels.handle("snapshot", snapshot);
  async function space(id: string) {
    string(id);
    const w = (latest ?? (await snapshot())).spaces.find((w) => w.id === id);
    if (!w) throw Error("Workspace unavailable. Refresh the inbox.");
    return w;
  }
  o.panels.handle("history", async ({ id }) => {
    const w = await space(id);
    return scan(w.id);
  });
  o.panels.handle("navigate", async ({ id, view }) => {
    const w = await space(id);
    const actions = {
      Changes: "sidebar.sourceControl.toggle",
      Checks: "sidebar.checks.toggle",
      Board: "workspace.openBoard",
      Tasks: "view.tasks",
      Files: "sidebar.explorer.toggle",
    } as const;
    if (!Object.hasOwn(actions, view)) throw Error("Unsupported destination.");
    await o.host.call("workspace.open", { workspaceId: w.id });
    return o.host.call("commands.run", { action: actions[view] });
  });
  o.panels.handle("workspace", async (input) => {
    const w = await space(input.id);
    if (input.name !== undefined) {
      const name = string(input.name, 100).trim();
      if (!name) throw Error("Enter a workspace name.");
      await o.host.call("workspace.rename", { workspaceId: w.id, name });
    } else await o.host.call("workspace.open", { workspaceId: w.id });
    return { ok: true };
  });
  o.panels.handle("open", async (input) => {
    const id = string(input.id, 4096);
    const t = (latest ?? (await snapshot())).threads.find((r) => r.id === id);
    if (!t) throw Error("Thread no longer available. Refresh and try again.");
    let terminalId = t.terminal;
    if (!terminalId && t.session && t.state === "past") {
      const result = await o.host.call("agent.resume", {
        workspaceId: t.workspace,
        agent: provider(t.agent),
        sessionId: t.session,
      });
      terminalId = result.terminalId;
    }
    if (terminalId) return o.host.call("terminal.focus", { terminalId });
    await o.host.call("workspace.open", { workspaceId: t.workspace });
    return { focused: true };
  });
  let launching = false;
  async function launch(input: Launch) {
    const w = await space(input.workspace);
    const agent = provider(input.agent),
      prompt = string(input.prompt, 16000).trim(),
      name = string(input.name, 80).trim(),
      baseBranch = string(input.base, 200).trim();
    if (!prompt || typeof input.background !== "boolean")
      throw Error("Enter a task to start.");
    if (name) {
      if (!w.projectId || w.kind !== "worktree")
        throw Error("Select a Git workspace.");
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(name) || name.includes(".."))
        throw Error("Use a branch-style name.");
      await o.host.call("workspace.create", {
        projectId: w.projectId,
        ...(w.hostId ? { hostId: w.hostId } : {}),
        name,
        ...(baseBranch ? { baseBranch } : {}),
        agent,
        prompt,
        open: !input.background,
      });
      return { focused: !input.background };
    }
    const { terminalId } = await o.host.call("agent.launch", {
      workspaceId: w.id,
      agent,
      prompt,
    });
    if (input.background) return { focused: false };
    return o.host
      .call("terminal.focus", { terminalId })
      .catch(() => ({ focused: false }));
  }
  o.panels.handle("launch", async (input) => {
    if (launching) throw Error("Another launch is still starting.");
    launching = true;
    try {
      return await launch(input);
    } finally {
      launching = false;
    }
  });
}
