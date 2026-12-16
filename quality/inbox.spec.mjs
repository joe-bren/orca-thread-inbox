import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import ts from "typescript";
test.use({ viewport: { width: 330, height: 700 } });
test.beforeEach(async ({ page }) => {
  await page.route("https://panel.test/**", async (route) => {
    const file =
      new URL(route.request().url()).pathname.slice(1) || "panel.html";
    if (!/^[a-z]+\.(ts|css|html)$/.test(file)) return route.abort();
    const raw = await readFile("../src/" + file, "utf8");
    if (file.endsWith(".ts"))
      return route.fulfill({
        contentType: "text/javascript",
        body: ts.transpileModule(raw, {
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
          },
        }).outputText,
      });
    await route.fulfill({
      body: raw,
      contentType: file.endsWith("css") ? "text/css" : "text/html",
    });
  });
  await page.addInitScript(() => {
    const spaces = ["Atlas", "Orbit"].map((project, i) => ({
      project,
      projectId: project,
      id: String(i),
      name: i ? "Docs" : "Web",
      kind: "worktree",
      branch: i ? "chore/docs" : "main",
      path: "/example",
      hostId: "local",
    }));
    const threads = [
      "Check mobile layout",
      "Review signup copy",
      "Refine search filters",
      "Add release notes",
      "Test keyboard focus",
      "Fix empty states",
    ].map((title, i) => ({
      title,
      id: "t" + i,
      agent: i % 2 ? "claude" : "codex",
      at: Date.now() - (i + 1) * 135000,
      state: ["waiting", "done", "working", "past", "done", "working"][i],
      workspace: String(i % 2),
    }));
    window.orca = {
      storage: {
        get: async () => JSON.parse(localStorage.getItem("data")),
        set: async (k, v) => localStorage.setItem("data", JSON.stringify(v)),
      },
      on: () => {},
      plugin: {
        on: () => {},
        request: async (k, d) => {
          if (k === "snapshot")
            return { threads, spaces, warnings: [], projects: [] };
          window.last = [k, d];
          return { focused: true };
        },
      },
    };
  });
  await page.goto("https://panel.test/");
  await expect(page.locator(".thread")).toHaveCount(4);
  if (process.env.PREVIEW) await page.screenshot({ path: process.env.PREVIEW });
});
const b = (p, name) => p.getByRole("button", { name, exact: true });
test("search, pin, persist, settle, undo and snooze", async ({ page: p }) => {
  const s = p.getByRole("searchbox");
  await s.pressSequentially("signup");
  await expect(p.locator(".thread")).toHaveCount(1);
  await s.fill("");
  const row = b(p, "Open Review signup copy");
  await row.click({ button: "right" });
  await b(p, "Pin").click();
  await p.reload();
  await expect(b(p, "Pinned")).toBeVisible();
  await row.focus();
  await p.keyboard.press("e");
  await expect(row).toBeHidden();
  await b(p, "Undo").click();
  await expect(row).toBeVisible();
  await row.focus();
  await p.keyboard.press("s");
  await b(p, "In one hour").click();
  await expect(row).toBeHidden();
  await b(p, "Snoozed").click();
  await expect(row).toBeVisible();
});
test("projects, draft isolation and background submission", async ({
  page: p,
}) => {
  await b(p, "All projects").click();
  await p
    .locator("dialog")
    .getByText(/A\s+Atlas/)
    .click();
  await expect(p.locator(".thread")).toHaveCount(2);
  await b(p, "New thread").click();
  await p.locator("textarea").fill("Add tests");
  await b(p, "Save draft").click();
  await p.locator(".draft").click();
  await expect(p.locator("textarea")).toHaveValue("Add tests");
  await b(p, "Background").click();
  await expect(p.locator("textarea")).toHaveValue("");
  expect(await p.evaluate(() => window.last)).toMatchObject([
    "launch",
    { background: true, workspace: "0", prompt: "Add tests" },
  ]);
});
test("archive, restore and narrow layout", async ({ page: p }) => {
  await p.setViewportSize({ width: 245, height: 540 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    245,
  );
  const row = b(p, "Resume Add release notes");
  await row.click({ button: "right" });
  await b(p, "Archive").click();
  await expect(row).toBeHidden();
  await b(p, "Settings").click();
  await b(p, "Archive").click();
  await row.click({ button: "right" });
  await b(p, "Restore").click();
  await b(p, "Archive").first().click();
  await expect(row).toBeVisible();
});
