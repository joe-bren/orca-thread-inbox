import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Snapshot, Thread } from "./model.ts";

type RecordValue = Record<string, unknown>;
function record(v: unknown): v is RecordValue {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function label(value: unknown) {
  return typeof value === "string" &&
    value.length <= 90 &&
    !/\p{Cc}/u.test(value)
    ? value
    : undefined;
}

// Both adapters are opt-in. Keep fixed local paths and never select messages or event payloads.
const sources = {
  cloudroom: [
    ".gui-cloudroom/cloudroom.db",
    `
 WITH sessions AS MATERIALIZED (
   SELECT t.id, t.parent_thread_id, p.name,
    (SELECT e.provider_thread_id FROM events e WHERE e.thread_id=t.id
     AND e.type='turn/started' AND e.provider_thread_id IS NOT NULL
     ORDER BY e.sequence DESC LIMIT 1) AS session
   FROM threads t LEFT JOIN projects p ON p.id=t.project_id
   WHERE t.deleted_at IS NULL
 )
 SELECT c.session AS child,p.session AS parent,c.name AS project
 FROM sessions c LEFT JOIN sessions p ON p.id=c.parent_thread_id WHERE c.session IS NOT NULL`,
  ],
  codex: [
    ".codex/state_5.sqlite",
    `
 SELECT child_thread_id AS child,parent_thread_id AS parent FROM thread_spawn_edges
 UNION SELECT id,attached_thread_parent_id FROM threads WHERE attached_thread_parent_id IS NOT NULL`,
  ],
} as const;

export function associate(
  s: Snapshot,
  config: RecordValue,
  links: RecordValue[],
) {
  const plan = config.baseline;
  if (
    record(plan) &&
    typeof plan.through === "number" &&
    Number.isSafeInteger(plan.through) &&
    typeof plan.count === "number" &&
    Number.isInteger(plan.count) &&
    plan.count > 0 &&
    plan.count <= 200
  ) {
    s.baseline = {
      through: plan.through,
      count: plan.count,
      includeWaiting: plan.includeWaiting === true,
    };
  }
  const local = (host: string | null) => !host || host === "local";
  const projects = new Map<string, string>();
  if (record(config.projects))
    for (const p of s.projects) {
      if (!local(p.hostId)) continue;
      const item = config.projects[p.path];
      if (!record(item)) continue;
      p.alias = label(item.label);
      if (
        typeof item.logo === "string" &&
        item.logo.length <= 32768 &&
        /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(
          item.logo,
        )
      )
        p.logo = item.logo;
      const key = label(item.source);
      if (key) projects.set(key, p.id);
    }
  const ids = new Map<string, Thread | null>();
  const spaces = new Map(
    s.spaces.filter((w) => local(w.hostId)).map((w) => [w.id, w]),
  );
  for (const t of s.threads)
    if (t.session && spaces.has(t.workspace))
      ids.set(t.session, ids.has(t.session) ? null : t);
  const parents = new Map<string, Set<string>>();
  for (const link of links) {
    if (typeof link.child !== "string") continue;
    const child = ids.get(link.child);
    if (!child) continue;
    if (
      typeof link.project === "string" &&
      spaces.get(child.workspace)?.kind === "folder"
    ) {
      child.displayProject = projects.get(link.project);
    }
    if (typeof link.parent !== "string" || link.child === link.parent) continue;
    const keys = parents.get(child.id) ?? new Set<string>();
    keys.add(link.parent);
    parents.set(child.id, keys);
  }
  for (const [child, keys] of parents) {
    if (keys.size !== 1) continue;
    const row = s.threads.find((t) => t.id === child)!;
    const key = [...keys][0];
    row.parent = ids.get(key)?.id;
    if (!row.parent && /^[a-z0-9-]{8,80}$/i.test(key)) row.outside = key;
  }
}
export async function decorate(s: Snapshot) {
  const file = join(homedir(), ".config/orca-thread-inbox/projects.json");
  try {
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isFile() || stat.size > 262144) throw Error();
    const config: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!record(config)) throw Error();
    const links: RecordValue[] = [];
    for (const [key, [path, sql]] of Object.entries(sources)) {
      if (config[key] !== true) continue;
      try {
        const { DatabaseSync } = await import("node:sqlite");
        const db = new DatabaseSync(join(homedir(), path), { readOnly: true });
        try {
          db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON");
          for (const row of db.prepare(sql).iterate()) links.push(row);
        } finally {
          db.close();
        }
      } catch {
        s.warnings.push("Could not read " + key + " parent links.");
      }
    }
    associate(s, config, links);
  } catch {
    s.warnings.push("Check your local project configuration.");
  }
}
