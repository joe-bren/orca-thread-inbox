# Thread Inbox for Orca

A sidebar for triaging agent sessions across projects. Open **Thread Inbox**, pick a project or work across them all. Running agents move to **Working**. Input requests and completed work return to **Inbox**. Press **E** to settle a finished thread. A new run brings it back.

An unofficial adaptation of [T3 Code](https://github.com/pingdotgg/t3code), independent of T3 Tools and Orca. [Feature coverage and differences](docs/coverage.md).

![Inbox with example projects and synthetic sessions](docs/inbox.png)

## Install

Requires Orca 1.4.311 or newer with plugins enabled.

```sh
orca plugin install joe-bren/orca-thread-inbox@v1.1.1 --json
```

Review the requested permissions. If you agree, run the approval command Orca returns. Select **Thread Inbox** in the sidebar or run the following.

```sh
orca plugin open joe-bren.thread-inbox --panel inbox --json
```

## Daily use

- **Settle all** previews the eligible count for the current Inbox filter. Confirm to move that batch to Settled. If any selected thread changes activity, refresh and review the new count.
- Use **Thread actions → Nest under…** to choose a parent in the same project, move a child to the top level or restore automatic nesting. The arrow beside a parent folds its descendants. Search reveals matching children. A child keeps its own shelf, read state and actions.

- **All projects** filters the list. Pin favorites or use the project menu to change initials, open or rename a workspace, start a thread there or load its recent history.
- **+** starts an agent in an existing workspace. For a separate Git worktree, supply a new name and optionally a base branch. **Background** or Cmd/Ctrl+Enter starts the task and opens a fresh composer. **Save draft** keeps an unsent prompt locally.
- Click a live thread to focus it. **Resume** starts a past session in Orca. Right-click for pin, snooze, settle, group, archive, read state and details. Details include notes, links, branch, path, session ID and shortcuts into Orca. Renaming a thread only changes the panel label.
- Shift-click a range or Cmd/Ctrl-click individual threads, then use the selection menu. Drag within Inbox or Pinned to reorder or onto a section heading to move. Undo a change for five seconds with the toast or Cmd/Ctrl+Z.
- In the panel, use **/** for search, **J/K** for navigation, **E** to settle or return, **P** to pin or unpin and **S** to snooze. Use Settings for Archive, grouping and automatic settlement.

## Trust and data

This plugin runs a trusted Node worker with your account's machine access. Its Orca grants cover workspace metadata, navigation, renaming and creation, agent status, launch and resume, local session history metadata, and plugin storage. A session title may contain prompt text. Starting work may run project setup scripts and use a paid agent account.

The plugin uses documented host calls. It does not read terminal output, load T3's database, request keys or make external network requests. A link opens through Orca on your click. Notes, titles, saved prompts and inbox state are local, unencrypted plugin data. Keep secrets out. Disabling the plugin leaves native workspaces and sessions intact.

## Local logos and automatic nesting

Orca omits subagent transcripts from session history. This plugin nests sessions that Orca lists. It can match them by exact session ID to parent links from locally installed Cloudroom or Codex. Both integrations default to off. Put an optional file at `~/.config/orca-thread-inbox/projects.json` and refresh.

```json
{
  "cloudroom": true,
  "codex": true,
  "projects": {
    "/absolute/path/to/project": {
      "label": "Example",
      "source": "Example"
    }
  }
}
```

Add a `logo` field alongside `label` with a base64 PNG data URI up to 32 KiB. The project key must match the local Orca project path. Custom initials override a logo. The optional `source` matches a Cloudroom project name for sessions that Orca assigns to a folder. It changes the display and filter only. Opening the session still targets the original workspace.

Enable only sources you use. The worker opens `~/.gui-cloudroom/cloudroom.db` or `~/.codex/state_5.sqlite` read-only for project names and thread relationships. It never selects event bodies or prompts. These external schemas can change. If a source is unavailable, manual nesting remains available. A parent outside the current shelf or session window appears as a reference above its children.

## One-time settlement

To start with a clear Inbox, add a temporary top-level `baseline` object in the same local config file. Use `through` for the current Unix timestamp in milliseconds and `count` for the exact Inbox count (1–200). Optional `includeWaiting` defaults to false. When true, a waiting session moves to Settled and keeps a visible **Needs input** shortcut. Running agents and blocked approvals always prevent the batch.

Refresh the unfiltered All projects view within one hour. The panel checks count and timestamps and applies a cutoff only once. Remove the temporary field afterward. Use Undo immediately or move threads back from Settled. This changes only local triage metadata.

## Development

Use Node 22.23 or later and pnpm 12.9.1. Run `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm --filter quality exec playwright install chromium --only-shell` and `pnpm check`. The pnpm workspace and Turbo run strict TypeScript, ESLint, Prettier, Node tests, Playwright and a build. Orca loads the source directly. The runtime has no npm dependencies.

Run host checks in a clean export so Orca's file scanner never encounters pnpm symlinks.

```sh
out=$(mktemp -d)
git archive HEAD | tar -x -C "$out"
orca plugin validate "$out" --json
orca plugin test "$out" --json
orca plugin check "$out" --json
orca plugin inspect "$out" --json
```

The worker test runs on Orca's mock host. Playwright exercises the HTML panel against synthetic data. Generated Orca 1.4.311 API declarations are in `quality/sdk` under [Orca's MIT license](LICENSE-Orca). The [T3 license](LICENSE-T3) covers the upstream code.
