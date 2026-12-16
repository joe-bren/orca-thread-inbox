import type { HostResult, HostParams } from "orca/host";
import { isThreadWokeUnseen } from "./upstream.ts";
export type Workspace = HostResult<"workspace.list">["workspaces"][number];
export type Project = HostResult<"project.list">["projects"][number];
export type Agent = HostParams<"agent.resume">["agent"];
export const agents: Agent[] = [
  "codex",
  "claude",
  "gemini",
  "opencode",
  "pi",
  "cursor",
  "droid",
  "kimi",
  "grok",
  "copilot",
  "antigravity",
  "codebuddy",
  "qoder",
  "qoder-cn",
  "qwen-code",
  "opencode2",
  "mimo-code",
  "devin",
  "omp",
  "prime-agent",
  "muse",
  "zcode",
  "dsh",
  "jcode",
  "kiro",
  "hermes",
];
export type Thread = {
  id: string;
  workspace: string;
  title: string;
  agent: string;
  state: "working" | "waiting" | "blocked" | "done" | "failed" | "past";
  at: number;
  terminal?: string;
  session?: string;
  branch?: string;
  messages?: number;
  tokens?: number;
};
export type Snapshot = {
  projects: Project[];
  spaces: Workspace[];
  threads: Thread[];
  warnings: string[];
  current?: string;
};
export type Launch = {
  workspace: string;
  agent: Agent;
  prompt: string;
  name: string;
  base: string;
  background: boolean;
};
export type Meta = {
  title?: string;
  group?: string;
  pin?: number;
  until?: number;
  since?: number;
  woke?: number;
  settled?: number;
  archived?: boolean;
  seen?: number;
  never?: boolean;
  link?: string;
  note?: string;
  rank?: number;
  rankAt?: number;
  returned?: number;
};
export type Shelf =
  "Pinned" | "Inbox" | "Working" | "Snoozed" | "Settled" | "Archive";
export type Config = {
  days: number;
  working: boolean;
  groupProjects: boolean;
  keepPR: boolean;
};
export const defaults: Config = {
  days: 7,
  working: true,
  groupProjects: false,
  keepPR: true,
};
export function attention(t: Thread) {
  return ["blocked", "waiting", "failed"].includes(t.state);
}
export function unread(t: Thread, m: Meta) {
  return (
    m.seen === 0 ||
    ((m.seen ?? 0) < Math.max(t.at, m.woke ?? 0) &&
      (t.state !== "past" || !!m.woke))
  );
}
const iso = (at?: number) => (at ? new Date(at).toISOString() : null);
export function woke(t: Thread, m: Meta) {
  return isThreadWokeUnseen({
    wokeAt: iso(m.woke),
    settled: !!m.settled,
    lastVisitedAt: iso(m.seen),
    latestRunCompletedAt: t.state === "done" ? iso(t.at) : null,
  });
}
// Port of threadSettled and threadInbox placement rules to Orca agent state edges.
export function reconcile(t: Thread, prev: Meta, c: Config, now: number): Meta {
  const m = { ...prev };
  if (m.archived) return m;
  if (m.settled && t.at > m.settled) {
    delete m.settled;
    m.returned = t.at;
  }
  if (
    m.until &&
    (now >= m.until ||
      t.state === "blocked" ||
      (attention(t) && t.at > (m.since ?? 0)))
  ) {
    m.woke = Math.min(m.until, Math.max(t.at, m.since ?? 0));
    if (!attention(t) || t.at <= (m.since ?? 0)) m.woke = m.until;
    m.returned = m.woke;
    delete m.until;
    delete m.since;
  }
  const last = Math.max(t.at, m.returned ?? 0, m.seen ?? 0);
  if (
    c.days > 0 &&
    last > 0 &&
    now - last >= c.days * 86400000 &&
    !m.never &&
    !m.settled &&
    !m.pin &&
    !m.until &&
    !m.note &&
    !unread(t, m) &&
    !attention(t) &&
    t.state !== "working" &&
    !(c.keepPR && m.link?.includes("/pull/"))
  )
    m.settled = now;
  return m;
}
export function shelf(t: Thread, m: Meta, c: Config): Shelf {
  if (m.archived) return "Archive";
  if (m.settled) return "Settled";
  if (m.until) return "Snoozed";
  if (m.pin) return "Pinned";
  if (c.working && !c.groupProjects && !m.group && t.state === "working")
    return "Working";
  return "Inbox";
}
export type Edit =
  | "pin"
  | "unpin"
  | "settle"
  | "wake"
  | "archive"
  | "restore"
  | "read"
  | "unread"
  | "snooze";
export function edit(
  t: Thread,
  prev: Meta,
  action: Edit,
  now: number,
  until?: number,
): Meta {
  const m = { ...prev };
  switch (action) {
    case "read":
      m.seen = Math.max(now, t.at, m.woke ?? 0);
      break;
    case "unread":
      m.seen = 0;
      break;
    case "pin":
      m.pin = now;
      delete m.settled;
      delete m.until;
      break;
    case "unpin":
      delete m.pin;
      break;
    case "settle":
      if (
        t.state === "working" ||
        t.state === "blocked" ||
        t.state === "waiting"
      )
        throw Error("Finish active work and answer requests before settling.");
      delete m.pin;
      delete m.until;
      m.seen = m.settled = Math.max(now, t.at);
      break;
    case "snooze":
      if (t.state === "blocked")
        throw Error("Answer the approval request first.");
      if (!until || !Number.isFinite(until) || until <= now)
        throw Error("Choose a future wake time.");
      m.until = until;
      m.since = Math.max(now, t.at);
      delete m.settled;
      delete m.woke;
      break;
    case "archive":
      m.archived = true;
      break;
    case "restore":
    case "wake":
      delete m.archived;
      delete m.settled;
      delete m.until;
      m.returned = now;
      break;
  }
  return m;
}
export function order(t: Thread, m: Meta, s: Shelf) {
  if (s === "Snoozed") return -(m.until ?? 0);
  if (s === "Settled") return m.settled ?? 0;
  const at = Math.max(t.at, m.returned ?? 0);
  if (m.rank !== undefined && (s === "Pinned" || at <= (m.rankAt ?? 0)))
    return m.rank;
  return s === "Pinned" ? (m.pin ?? 0) : at;
}
export function link(value: string) {
  if (!value) return "";
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !["github.com", "gitlab.com"].includes(url.hostname) ||
    url.search ||
    url.hash
  )
    throw Error("Use a plain HTTPS issue or PR link on GitHub or GitLab.");
  return url.href;
}
