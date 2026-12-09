import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const version = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
).version;
test("MCP settings create a token once, generate agent configs and revoke access", async ({
  page,
  request,
}, testInfo) => {
  const required = (await (await request.get("/api/setup")).json()).required;
  const login = await request.post(required ? "/api/setup" : "/api/login", {
    data: {
      email: "demo@example.test",
      password: "demo-only-password",
      ...(required
        ? { name: "Demo administrator", workspace: "Orbit studio" }
        : {}),
    },
  });
  expect(login.ok()).toBeTruthy();
  await page.context().addCookies((await request.storageState()).cookies);
  await page.route("**/sw.js", (route) => route.abort());
  await page.addInitScript(() =>
    localStorage.setItem("taskorbit.theme", "dark"),
  );
  let releaseTokens!: () => void;
  const pendingTokens = new Promise<void>((resolve) => {
    releaseTokens = resolve;
  });
  let interceptInitialTokens = true;
  await page.route("**/api/me/tokens", async (route) => {
    if (interceptInitialTokens && route.request().method() === "GET") {
      interceptInitialTokens = false;
      await pendingTokens;
    }
    await route.continue();
  });
  await page.goto("/");
  if ((page.viewportSize()?.width || 1280) < 760)
    await page.locator(".mobile-toggle").click();
  await page
    .locator(".main-nav")
    .getByRole("button", { name: /Settings/ })
    .click();
  await page.getByRole("tab", { name: "Integrations", exact: true }).click();
  const panel = page.locator(".mcp-panel");
  await expect(
    panel.getByRole("heading", { name: "AI integrations · MCP" }),
  ).toBeVisible();
  const mercuryDarkPrimary = "rgb(226, 183, 156)";
  await expect(
    page.getByRole("tab", { name: "Integrations", exact: true }),
  ).toHaveCSS("color", mercuryDarkPrimary);
  await expect(panel.getByRole("button", { name: "Create token" })).toHaveCSS(
    "background-color",
    mercuryDarkPrimary,
  );
  const results = panel.locator(".mcp-token-results");
  await expect(results).toHaveAttribute("aria-busy", "true");
  const cardPositions = () =>
    panel.locator(".mcp-card").evaluateAll((cards) =>
      cards.map((card) => {
        const { x, y, width, height } = card.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
  const before = await cardPositions();
  releaseTokens();
  await expect(results).toHaveAttribute("aria-busy", "false");
  expect(await cardPositions()).toEqual(before);
  await panel
    .getByRole("textbox", { name: /^Token name/ })
    .fill(`UI agent ${testInfo.project.name}`);
  await panel
    .getByRole("button", { name: "Create token", exact: true })
    .click();
  const secret = panel.getByRole("textbox", { name: "MCP token", exact: true });
  await expect(secret).toHaveValue(/^to_/);
  const token = await secret.inputValue();
  expect(
    (
      await request.get("/api/me/token-info", {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).ok(),
  ).toBeTruthy();
  const list = await (await request.get("/api/me/tokens")).json();
  expect(JSON.stringify(list)).not.toContain(token);
  await panel.getByRole("button", { name: "I have saved my token" }).click();
  await expect(secret).toHaveCount(0);
  const stored = await page.evaluate(() =>
    JSON.stringify({
      local: { ...localStorage },
      session: { ...sessionStorage },
    }),
  );
  expect(stored).not.toContain(token);
  await expect(panel.locator("pre")).toContainText("bearer_token_env_var");
  await panel.getByLabel("Agent / connection method").selectOption("cursor");
  await expect(panel.locator("pre")).toContainText("${env:TASKORBIT_TOKEN}");
  await panel
    .getByLabel("Agent / connection method")
    .selectOption("stdio-windows");
  await expect(panel.locator("pre")).toContainText('"command": "cmd"');
  await expect(panel.locator("pre")).toContainText(
    `taskorbit-mcp-${version}.tgz`,
  );
  await panel
    .getByText("Test the connection and troubleshoot", { exact: true })
    .click();
  await expect(
    panel.getByRole("link", { name: /Full setup guide/ }),
  ).toHaveAttribute("href", /docs\/MCP\.md$/);
  page.once("dialog", (d) => d.accept());
  await panel
    .getByRole("button", {
      name: `Revoke UI agent ${testInfo.project.name}`,
      exact: true,
    })
    .click();
  await expect(
    panel.getByText(`UI agent ${testInfo.project.name}`, { exact: true }),
  ).toHaveCount(0);
  expect(
    (
      await request.get("/api/me/token-info", {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).status(),
  ).toBe(401);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 2,
    ),
  ).toBeTruthy();
});
