import type { Snapshot, Launch } from "./model.ts";
declare module "orca" {
  interface PluginRequests {
    snapshot: { output: Snapshot };
    history: { input: { id: string }; output: Snapshot };
    navigate: {
      input: {
        id: string;
        view: "Changes" | "Checks" | "Board" | "Tasks" | "Files";
      };
      output: { ran: boolean };
    };
    open: { input: { id: string }; output: { focused: boolean } };
    launch: { input: Launch; output: { focused: boolean } };
    workspace: {
      input: { id: string; name?: string };
      output: { ok: boolean };
    };
  }
  interface PluginPanelEvents {
    changed: { at: number };
  }
}
