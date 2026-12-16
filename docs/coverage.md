# Feature coverage

This is an independent plugin for Orca. It uses [the upstream thread guide](https://github.com/pingdotgg/t3code/blob/e783df705d01577366c19e6bb2743c1386b07261/docs/user/thread-sidebar.md) and [Orca's plugin API](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-host-api.md). The reference revision is e783df705d01577366c19e6bb2743c1386b07261. The local date, time and unseen wake helpers in src/upstream.ts come from packages/client-runtime/src/state/threadSettled.ts. The placement and wake logic in src/model.ts adapts that file and threadInbox.ts to Orca's agent states.

| Workflow | Behavior here |
| --- | --- |
| Inbox and Working | A session or live agent terminal is a thread. Waiting and blocked statuses surface as Input. Failures depend on Orca reporting a failure event. Grouped work stays together. Pinning and manual order are local. |
| Projects | Uses Orca workspaces across hosts. Add or clone repos and manage machines in Orca. The plugin can create worktrees in existing Git projects. No independent scratch directory manager or moving conversations between repositories. |
| Thread management | Local aliases, groups, pin, read, notes, archive and restore, search, link and bulk actions. Archive only hides rows in this plugin. No native session deletion. |
| Snooze | Presets, indefinite or a local date and time. Approval requests stay visible. New questions and reported failures wake a thread early. Routine completion leaves the snooze in place. Wake and inactivity are evaluated on panel refresh, including after reopening. |
| Settlement | Keeps worktrees, terminals and jobs intact. Working agents and input requests block manual settlement. Default automatic settlement is seven days for idle read work. Exemptions include unread results, pins, notes, snoozes, failures, linked GitHub pull requests and per-thread opt-outs. Newer observed activity reopens settled threads. No PR merge event, cleanup scripts or server process. |
| Sessions | Up to 200 recent local sessions per history query, limited to workspaces Orca can match. Use a project's workspace history button for a narrower query. Older rows can fall outside the window. Search covers loaded metadata and notes. No transcript search, imported T3 conversations or cross-device inbox sync. |
| Launch and tools | Start one provider per task, save multiple drafts explicitly and use native Orca for ongoing chat, model selection, approvals, editing, diffs, Git, terminals, checks and tasks. No automatic title generation, remote T3 pairing, multi-model fan-out, T3 workflows, voice, mobile, guest sharing or T3 provider runtime. |

The panel is additive. It registers no global bindings, terminal interceptors, or replacements for native controls. The two applications have separate data and runtimes.
