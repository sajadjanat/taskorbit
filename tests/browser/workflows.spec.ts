import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";

async function workspace(
  page: Page,
  request: APIRequestContext,
  suffix: string,
  navigate = true,
) {
  const required = (await (await request.get("/api/setup")).json()).required;
  const response = await request.post(required ? "/api/setup" : "/api/login", {
    data: {
      email: "demo@example.test",
      password: "demo-only-password",
      ...(required
        ? { name: "Demo administrator", workspace: "Orbit studio" }
        : {}),
    },
  });
  expect(response.ok()).toBeTruthy();
  const ws = await (
    await request.post("/api/workspaces", {
      data: { name: `Workflows ${suffix}` },
    })
  ).json();
  const project = await (
    await request.post(`/api/workspaces/${ws.id}/projects`, {
      data: { name: "Team delivery", identifier: "FLOW" },
    })
  ).json();
  await page.context().addCookies((await request.storageState()).cookies);
  if (!navigate) return { ws, project };
  await page.goto("/");
  if ((page.viewportSize()?.width || 1280) < 760)
    await page.locator(".mobile-toggle").click();
  await page.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await page.getByRole("option", { name: ws.name, exact: true }).click();
  if (await page.locator(".mobile-backdrop").isVisible())
    await page.locator(".mobile-backdrop").click({
      position: { x: (page.viewportSize()?.width || 390) - 12, y: 12 },
    });
  await expect(page.locator(".page-header h1")).toBeVisible();
  return { ws, project };
}
async function nav(page: Page, name: RegExp) {
  if ((page.viewportSize()?.width || 1280) < 760)
    await page.locator(".mobile-toggle").click();
  await page.locator(".main-nav").getByRole("button", { name }).click();
}
async function accessible(page: Page) {
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) =>
          Number.isFinite(animation.effect?.getComputedTiming().endTime),
        )
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
  expect(
    (
      await new AxeBuilder({ page })
        .include(':is([role="dialog"], dialog[open])')
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
}
async function saveCreated(page: Page, resource: string) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        new URL(r.url()).pathname.endsWith(resource),
    ),
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Save", exact: true })
      .click(),
  ]);
  expect(response.status()).toBe(201);
  await expect(page.getByRole("dialog")).not.toBeVisible();
}

test("My work opens assigned tasks across projects and keeps pinned views", async ({
  page,
  request,
}, info) => {
  const { ws, project } = await workspace(
    page,
    request,
    `${info.project.name}-my-work`,
    false,
  );
  const user = await (await request.get("/api/me")).json();
  const second = await (
    await request.post(`/api/workspaces/${ws.id}/projects`, {
      data: { name: "Second project", identifier: "TWO" },
    })
  ).json();
  for (const [id, title, status] of [
    [project.id, "Review the release", "doing"],
    [second.id, "Arrange the demo", "todo"],
  ]) {
    expect(
      (
        await request.post(`/api/projects/${id}/tasks`, {
          data: { title, status, assignee_id: user.id },
        })
      ).ok(),
    ).toBeTruthy();
  }
  let releaseTasks!: () => void;
  const holdTasks = new Promise<void>((resolve) => {
    releaseTasks = resolve;
  });
  let releaseViews!: () => void;
  const holdViews = new Promise<void>((resolve) => {
    releaseViews = resolve;
  });
  const workRoute = async (route: import("@playwright/test").Route) => {
    await holdTasks;
    await route.continue();
  };
  const viewsRoute = async (route: import("@playwright/test").Route) => {
    await holdViews;
    await route.continue();
  };
  await page.route("**/api/me/work", workRoute);
  await page.route("**/api/me/work-views", viewsRoute);
  await page.goto("/?view=my-work");
  const work = page.locator(".my-work");
  const toolbar = work.locator(".my-work-filters");
  await expect(toolbar).toBeVisible();
  const initialToolbar = await toolbar.boundingBox();
  if ((page.viewportSize()?.width ?? 1280) < 760) {
    releaseTasks();
    await expect(
      work.getByRole("button", { name: /Review the release/ }),
    ).toBeVisible();
    releaseViews();
  } else {
    releaseViews();
    await expect(
      work.getByRole("button", { name: "Save view", exact: true }),
    ).toBeEnabled();
    releaseTasks();
  }
  await page.unroute("**/api/me/work", workRoute);
  await page.unroute("**/api/me/work-views", viewsRoute);
  await expect(
    work.getByRole("button", { name: /Review the release/ }),
  ).toBeVisible();
  await expect(
    work.getByRole("button", { name: /Arrange the demo/ }),
  ).toBeVisible();
  expect(await toolbar.boundingBox()).toEqual(initialToolbar);
  await work.getByRole("combobox", { name: "Status", exact: true }).click();
  await page.getByRole("option", { name: "In progress", exact: true }).click();
  await expect(
    work.getByRole("button", { name: /Arrange the demo/ }),
  ).toHaveCount(0);
  await work.getByRole("button", { name: "Save view", exact: true }).click();
  await work.getByLabel("View name", { exact: true }).fill("In flight");
  await work.getByRole("button", { name: "Save", exact: true }).click();
  await work.getByRole("button", { name: "Pin view", exact: true }).click();
  await expect(
    work.locator(".my-work-pins").getByText("In flight", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await work
    .locator(".my-work-pins")
    .getByText("In flight", { exact: true })
    .click();
  await expect(
    work.getByRole("button", { name: /Arrange the demo/ }),
  ).toHaveCount(0);
  await work.getByRole("button", { name: /Review the release/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: /Review the release/ }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(
    work.getByRole("combobox", { name: "Status", exact: true }),
  ).toHaveText("In progress");
  expect(
    await work.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
});

test("global search opens from a Persian keyboard and navigates mixed-language results", async ({
  page,
  request,
}, info) => {
  const { project } = await workspace(
    page,
    request,
    `${info.project.name}-search-fa`,
    false,
  );
  const item = await request.post(`/api/projects/${project.id}/tasks`, {
    data: { title: "کیفیت نرم‌افزار", description: "Release checklist" },
  });
  expect(item.ok()).toBeTruthy();
  expect(
    (
      await request.post(`/api/projects/${project.id}/tasks`, {
        data: { title: "کیفیت نرم‌افزار نسخهٔ دوم" },
      })
    ).ok(),
  ).toBeTruthy();
  await page.addInitScript(() =>
    localStorage.setItem("taskorbit.locale", "fa"),
  );
  await page.goto("/");
  await expect(page.locator(".page-header h1")).toBeVisible();
  await page.evaluate(() =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ن",
        code: "KeyK",
        ctrlKey: true,
        cancelable: true,
        bubbles: true,
      }),
    ),
  );
  const dialog = page.getByRole("dialog", { name: "جست‌وجو در فضای کاری" });
  const search = dialog.getByRole("combobox");
  await expect(search).toBeFocused();
  await search.fill("كيفيت نرم افزار");
  const options = dialog.getByRole("option");
  await expect(options).toHaveCount(2);
  const firstActive = await search.getAttribute("aria-activedescendant");
  await search.press("ArrowDown");
  await expect(search).not.toHaveAttribute(
    "aria-activedescendant",
    firstActive!,
  );
  await search.fill("RELEASE CHECKLIST");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("کیفیت نرم‌افزار");
  await search.press("Enter");
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("dialog").getByRole("heading", { name: /کیفیت نرم‌افزار/ }),
  ).toBeVisible();
});

test("centers an empty project grid and saves, previews and reopens formatted documentation", async ({
  page,
  request,
}, info) => {
  const { project } = await workspace(
    page,
    request,
    `${info.project.name}-documents`,
  );
  await nav(page, /^Modules$/);
  const grid = page.locator(".resource-grid");
  const empty = grid.locator(".empty");
  await expect(empty).toBeVisible();
  const [gridBounds, emptyBounds] = await Promise.all([
    grid.boundingBox(),
    empty.boundingBox(),
  ]);
  expect(
    Math.abs(
      gridBounds!.x +
        gridBounds!.width / 2 -
        (emptyBounds!.x + emptyBounds!.width / 2),
    ),
  ).toBeLessThan(2);

  await nav(page, /^Pages$/);
  await page.getByRole("button", { name: "New page", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title", { exact: true }).fill("Release playbook");
  const editor = dialog.getByRole("textbox", { name: "Content" });
  await editor.fill("Rollout\nBefore starting:");
  await editor.evaluate((input: HTMLTextAreaElement) =>
    input.setSelectionRange(0, 7),
  );
  await dialog.getByRole("button", { name: "Heading", exact: true }).click();
  await expect(editor).toHaveValue("## Rollout\nBefore starting:");
  await editor.evaluate((input: HTMLTextAreaElement) => {
    input.setSelectionRange(input.value.length, input.value.length);
  });
  await editor.press("Enter");
  await dialog.getByRole("button", { name: "Checklist", exact: true }).click();
  await editor.pressSequentially("Verify backup");
  await dialog.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = dialog.getByRole("region", { name: "Preview" });
  await expect(preview.getByRole("heading", { name: "Rollout" })).toBeVisible();
  await expect(preview.locator('input[type="checkbox"]')).toBeVisible();
  await saveCreated(page, `/projects/${project.id}/pages`);

  const saved = page
    .locator(".document")
    .filter({ hasText: "Release playbook" });
  await expect(saved.getByRole("heading", { name: "Rollout" })).toBeVisible();
  await expect(saved.getByText("Verify backup")).toBeVisible();
  await saved.getByRole("button", { name: "Edit" }).click();
  await expect(editor).toHaveValue(
    "## Rollout\nBefore starting:\n- [ ] Verify backup",
  );
});

test("quick task drafts, persistent checklist, and settings sections", async ({
  page,
  request,
}, info) => {
  const { project } = await workspace(
    page,
    request,
    `${info.project.name}-quick-task`,
  );
  await nav(page, /Work items/);
  const create = page
    .getByRole("button", { name: "New work item", exact: true })
    .first();
  await create.click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("Estimate (points)", { exact: true }),
  ).not.toBeVisible();
  await dialog.getByLabel("Title", { exact: true }).fill("Release preparation");
  await dialog
    .getByLabel("Description", { exact: true })
    .fill("## Release notes\n\n- [ ] Verify backup");
  await dialog.locator(".task-editor-more summary").click();
  await dialog.getByLabel("Label name").fill("release");
  await dialog.getByRole("button", { name: "Add label", exact: true }).click();
  await dialog.getByLabel("Label color: release").fill("#e64b3c");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await create.click();
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue(
    "Release preparation",
  );
  await dialog.locator(".task-editor-more summary").click();
  await expect(dialog.getByLabel("Label color: release")).toHaveValue(
    "#e64b3c",
  );
  await expect(
    dialog.getByText("Estimate (points)", { exact: true }),
  ).toBeVisible();
  await saveCreated(page, `/projects/${project.id}/tasks`);
  await page
    .getByRole("button", { name: /Release preparation.*FLOW-1/ })
    .click();
  await expect(
    dialog.getByRole("heading", { name: "Release notes" }),
  ).toBeVisible();
  await dialog.getByRole("checkbox", { name: "Verify backup" }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Verify backup" }),
  ).toBeChecked();
  await expect
    .poll(async () => {
      const tasks = await (
        await request.get(`/api/projects/${project.id}/tasks`)
      ).json();
      return tasks[0].description;
    })
    .toContain("- [x] Verify backup");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await nav(page, /^Settings$/);
  const tabs = page.getByRole("tablist", { name: "Settings" });
  await expect(
    tabs.getByRole("tab", { name: "Account", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await tabs.getByRole("tab", { name: "Appearance", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Change password", exact: true }),
  ).not.toBeVisible();
  await expect(
    tabs.getByRole("tab", { name: "Appearance", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
});

test("project access, task creator and joining, and profile photo controls", async ({
  page,
  request,
}, info) => {
  const { ws, project } = await workspace(
    page,
    request,
    `${info.project.name}-collaboration`,
  );
  const teammate = await request.post(
    `/api/workspaces/${ws.id}/members/create`,
    {
      data: {
        name: "Design teammate",
        email: `design-${info.project.name}@example.test`,
        password: "test-password-123",
      },
    },
  );
  expect(teammate.ok()).toBeTruthy();
  await nav(page, /Work items/);
  await page
    .getByRole("button", { name: "Project access", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Selected members").check();
  await dialog.getByLabel("Design teammate").check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const projects = await (
    await request.get(`/api/workspaces/${ws.id}/projects`)
  ).json();
  expect(projects[0].restricted).toBe(true);
  expect(projects[0].member_ids).toEqual([(await teammate.json()).id]);

  await page
    .locator(".header-actions")
    .getByRole("button", { name: "New work item", exact: true })
    .click();
  await dialog
    .getByLabel("Title", { exact: true })
    .fill("Review first concept");
  await saveCreated(page, `/projects/${project.id}/tasks`);
  await page.getByRole("button", { name: /Review first concept/ }).click();
  await expect(dialog.getByText("Created by", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Created on", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Join task" }).click();
  await expect(
    dialog.getByText("Assigned to you", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await nav(page, /^Settings$/);
  await page.getByLabel("Upload photo").setInputFiles("public/icon-192.png");
  const avatar = page.locator(".profile-avatar img");
  await expect(avatar).toBeVisible();
  await expect
    .poll(() =>
      avatar.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Remove photo" }).click();
  await expect(avatar).toHaveCount(0);
});

test("board controls follow reading direction and project row actions persist", async ({
  page,
  request,
}, info) => {
  const { ws, project } = await workspace(
    page,
    request,
    `${info.project.name}-board-controls`,
  );
  const other = await (
    await request.post(`/api/workspaces/${ws.id}/projects`, {
      data: { name: "Website relaunch", identifier: "WEB" },
    })
  ).json();
  await request.post(`/api/projects/${project.id}/tasks`, {
    data: { title: "Check board detail", status: "backlog" },
  });
  const narrow = (page.viewportSize()?.width || 1280) < 760;
  const drawer = page.locator(".mobile-toggle");
  const openSidebar = async () => {
    if (narrow && (await drawer.getAttribute("aria-expanded")) !== "true")
      await drawer.click();
  };
  await openSidebar();
  const row = page.getByRole("button", { name: other.name, exact: true });
  const options = page.getByRole("button", { name: `Actions · ${other.name}` });
  if (narrow) {
    await options.click();
  } else {
    await row.click({ button: "right" });
    await expect(
      page.getByRole("menuitem", { name: "Project access" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).not.toBeVisible();
    await expect(options).toBeFocused();
    await row.press("Shift+F10");
  }
  await page.getByRole("menuitem", { name: "Pin to top" }).click();
  await page.reload();
  await openSidebar();
  await page.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await page.getByRole("option", { name: ws.name, exact: true }).click();
  await openSidebar();
  await expect(
    page.locator(".project-nav").first().locator(".sidebar-row-link").first(),
  ).toHaveText(other.name);
  await options.click();
  await page.getByRole("menuitem", { name: "Unpin" }).click();
  await page.getByRole("button", { name: project.name, exact: true }).click();

  await page.getByRole("button", { name: "Language", exact: true }).click();
  await expect(page.getByRole("menuitem").locator(".locale-flag")).toHaveCount(
    4,
  );
  await page.getByRole("menuitem", { name: "فارسی", exact: true }).click();
  const toolbar = page.locator(".tasks-toolbar");
  const bulk = toolbar.locator(".bulk-trigger");
  const timeline = toolbar.locator(".view-switch button:last-child");
  await expect(bulk).toHaveText("");
  await expect(bulk).toHaveAttribute("aria-label", /.+/);
  await expect(timeline).toBeVisible();
  const [bulkBox, timelineBox] = await Promise.all([
    bulk.boundingBox(),
    timeline.boundingBox(),
  ]);
  expect(bulkBox!.x).toBeLessThan(timelineBox!.x);
  expect(bulkBox!.width).toBe(bulkBox!.height);
  expect(bulkBox!.height).toBeLessThanOrEqual(timelineBox!.height);
  await expect(
    page.getByRole("button", { name: "ذخیره نما", exact: true }),
  ).toHaveCount(0);
  if (!narrow) {
    const board = page.locator(".board");
    const column = board.locator(".board-column").first();
    const columnWidth = async () => (await column.boundingBox())!.width;
    const baseWidth = await columnWidth();
    const boardWidth = (await board.boundingBox())!.width;
    expect((boardWidth - 60) / baseWidth).toBeCloseTo(3.5, 1);
    const viewport = page.locator(".board-viewport");
    const scrollbar = viewport.getByRole("scrollbar", { name: "پیمایش برد" });
    const reset = viewport.getByRole("button", { name: "بازنشانی زوم برد" });
    await expect(viewport).toHaveAttribute("data-overflow-end", "true");
    await expect(viewport).toHaveAttribute("data-overflow-start", "false");
    const window = viewport.locator(".board-window");
    await expect(window).toHaveCSS("mask-image", /linear-gradient\(to left/);
    await expect(window).toHaveCSS("--board-fade-start", "0px");
    await expect(window).toHaveCSS("--board-fade-end", /[1-9]\d*(\.\d+)?px/);
    await expect(scrollbar).toBeEmpty();
    expect(
      await scrollbar.evaluate(
        (element) => getComputedStyle(element, "::after").content,
      ),
    ).toBe("none");
    const thumbAnimation = () =>
      scrollbar.evaluate(
        (element) => getComputedStyle(element, "::before").animationName,
      );
    expect(await thumbAnimation()).toBe("board-scroll-color");
    await page
      .getByRole("button", { name: "ستون‌های بعدی", exact: true })
      .click();
    await expect
      .poll(() => board.evaluate((element) => element.scrollLeft))
      .toBeLessThan(0);
    await expect(viewport).toHaveAttribute("data-overflow-start", "true");
    await page
      .getByRole("button", { name: "ستون‌های قبلی", exact: true })
      .click();
    await expect
      .poll(() => board.evaluate((element) => Math.abs(element.scrollLeft)))
      .toBeLessThanOrEqual(1);
    const rect = (await board.boundingBox())!;
    await page.mouse.move(rect.x + rect.width * 0.6, rect.y + 24);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -120);
    await page.keyboard.up("Control");
    await expect.poll(columnWidth).toBeGreaterThan(baseWidth + 15);
    await reset.click();
    await scrollbar.press("Home");
    await expect.poll(columnWidth).toBeCloseTo(baseWidth);

    const thumb = (await scrollbar.boundingBox())!;
    await page.mouse.move(
      thumb.x + thumb.width / 2,
      thumb.y + thumb.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      thumb.x + thumb.width / 2 - 60,
      thumb.y + thumb.height / 2,
      { steps: 6 },
    );
    await page.mouse.up();
    await expect
      .poll(() => board.evaluate((element) => element.scrollLeft))
      .toBeLessThan(0);
    await scrollbar.press("Home");

    const start = viewport.getByRole("slider", {
      name: "زوم با دستگیرهٔ ابتدای نوار",
    });
    const startGrip = (await start.boundingBox())!;
    await page.mouse.move(
      startGrip.x + startGrip.width / 2,
      startGrip.y + startGrip.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      startGrip.x + startGrip.width / 2 - 60,
      startGrip.y + startGrip.height / 2,
      { steps: 6 },
    );
    await page.mouse.up();
    await expect.poll(columnWidth).toBeGreaterThan(baseWidth + 15);
    await reset.click();
    await scrollbar.press("Home");

    const end = viewport.getByRole("slider", {
      name: "زوم با دستگیرهٔ انتهای نوار",
    });
    const grip = (await end.boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      grip.x + grip.width / 2 + 60,
      grip.y + grip.height / 2,
      { steps: 6 },
    );
    await page.mouse.up();
    await expect.poll(columnWidth).toBeGreaterThan(baseWidth + 15);
    await reset.click();
    await scrollbar.press("End");
    await expect(viewport).toHaveAttribute("data-overflow-end", "false");
    await scrollbar.press("Home");
    const formattedZoom = (value: number) =>
      new Intl.NumberFormat("fa", {
        style: "percent",
        maximumFractionDigits: 0,
      }).format(value / 100);
    const initialZoom = await reset.innerText();
    await end.press("Home");
    await expect(reset).toContainText(formattedZoom(100));
    await expect(end).toHaveAttribute("aria-valuenow", "100");
    await expect(start).toHaveAttribute("aria-valuenow", "100");
    expect(await columnWidth()).toBeCloseTo(baseWidth * 2.2, 0);
    await end.press("End");
    await expect(reset).toContainText(formattedZoom(0));
    await expect(end).toHaveAttribute("aria-valuenow", "0");
    await expect(start).toHaveAttribute("aria-valuenow", "0");
    await expect.poll(async () => {
      const thumb = await scrollbar.boundingBox();
      const track = await viewport.locator(".board-scroll-track").boundingBox();
      return Math.abs(thumb!.width - track!.width);
    }).toBeLessThanOrEqual(1);
    await expect(viewport).toHaveAttribute("data-overflow-start", "false");
    await expect(viewport).toHaveAttribute("data-overflow-end", "false");
    expect(await columnWidth()).toBeCloseTo(
      Math.min(
        baseWidth,
        Math.max(
          1,
          (boardWidth -
            ((await board.locator(".board-column").count()) - 1) * 20) /
            (await board.locator(".board-column").count()),
        ),
      ),
      0,
    );
    await reset.click();
    await expect(reset).toHaveText(initialZoom);
    await expect.poll(columnWidth).toBeCloseTo(baseWidth);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await thumbAnimation()).toBe("none");
    await page.emulateMedia({ reducedMotion: null });
  }
  if (narrow) await page.getByRole("tab", { name: /بک‌لاگ/ }).click();
  await page.getByRole("button", { name: /Check board detail/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".detail-byline")).toContainText(
    "Demo administrator",
  );
  await expect(dialog.locator(".detail-property-panel")).not.toContainText(
    "Demo administrator",
  );
  await expect(dialog.locator(".detail-delete")).toBeVisible();
  await dialog.locator(".detail-delete").click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation).toBeVisible();
  await confirmation
    .getByRole("button", { name: "انصراف", exact: true })
    .click();
  await expect(confirmation).not.toBeVisible();
  await expect(
    dialog.getByText("Check board detail", { exact: true }),
  ).toBeVisible();
});

test("instance update status survives a release check failure and handles reconnect and recovery", async ({
  page,
  request,
}, info) => {
  // Keep the update fixture's HTTP routes visible to Playwright in WebKit.
  await page.route("**/sw.js", (route) => route.abort());
  await workspace(page, request, `${info.project.name}-update-recovery`);
  let releaseAvailable = false;
  let status: { state: string; phase?: string; version?: string } = {
    state: "running",
    phase: "downloading",
  };
  let statusCode = 200;
  let starts = 0;
  await page.route("**/api/admin/updates", async (route) => {
    if (route.request().method() === "POST") {
      starts++;
      status = { state: "running", phase: "downloading" };
      return route.fulfill({ status: 202, json: status });
    }
    return route.fulfill(
      releaseAvailable
        ? {
            json: {
              current: "0.3.0",
              release: { version: "0.3.1" },
              available: true,
              one_click: true,
            },
          }
        : { status: 503, json: { error: "Release check unavailable" } },
    );
  });
  await page.route("**/api/admin/updates/status", (route) =>
    route.fulfill({ status: statusCode, json: status }),
  );
  await nav(page, /^Instance admin$/);
  const panel = page.locator(".update-panel");
  await expect(panel).toHaveCount(0);
  await nav(page, /^Settings$/);
  await page.getByRole("tab", { name: "Updates", exact: true }).click();
  await expect(panel).toBeVisible();
  const check = panel.getByRole("button", { name: "Check for updates" });
  const install = panel.getByRole("button", { name: "Install update" });
  await expect(panel.getByRole("status")).toContainText("Downloading image");
  await expect(panel.getByRole("alert")).toContainText("Could not reach");
  await expect(check).toBeDisabled();
  statusCode = 403;
  await expect(panel.getByRole("alert")).toContainText("administrator session");
  await expect(check).toBeEnabled();

  releaseAvailable = true;
  statusCode = 200;
  status = { state: "failed", phase: "failed" };
  await check.click();
  await expect(panel.getByRole("alert")).toContainText(
    "installed version is still running",
  );
  await expect(install).toBeEnabled();
  status = { state: "failed", phase: "recovery_required" };
  await check.click();
  await expect(panel.getByRole("alert")).toContainText("retained backup");
  await expect(install).toBeDisabled();
  expect(starts).toBe(0);

  status = { state: "idle" };
  await check.click();
  await install.click();
  const progress = page.getByRole("dialog", { name: "Server updates" });
  const progressBar = progress.getByRole("progressbar");
  await expect(progress.getByRole("status")).toContainText("Downloading image");
  await expect(progressBar).not.toHaveAttribute("aria-valuenow");
  status = { state: "running", phase: "backing_up" };
  await expect(progress.locator('[aria-current="step"]')).toContainText(
    "Backing up database",
  );
  await expect(progressBar).toHaveAttribute("aria-valuenow", "1");
  status = { state: "running", phase: "installing" };
  await expect(progress.locator('[aria-current="step"]')).toContainText(
    "Installing",
  );
  await expect(progressBar).toHaveAttribute("aria-valuenow", "2");
  status = { state: "running", phase: "checking_health" };
  await expect(progress.getByRole("status")).toContainText(
    "Verifying server health",
  );
  await expect(progress.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "3",
  );
  statusCode = 503;
  await page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/admin/updates/status") &&
      response.status() === 503,
  );
  await expect(
    progress.getByText("Waiting for the server to reconnect…"),
  ).toBeVisible();
  statusCode = 200;
  status = { state: "complete", phase: "complete", version: "0.3.1" };
  await expect(
    progress.getByText("Update installed successfully"),
  ).toBeVisible();
  await expect(progress.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "4",
  );
  await expect(
    progress.getByRole("button", { name: "Reload app" }),
  ).toBeVisible();
  expect(starts).toBe(1);
});

test("team account creation, Persian filter direction and glass themes", async ({
  page,
  request,
}, info) => {
  const { ws } = await workspace(
    page,
    request,
    `${info.project.name}-accounts`,
  );
  await nav(page, /^Team$/);
  await page
    .locator(".header-actions")
    .getByRole("button", { name: "Create user", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const email = `created-${info.project.name}@example.test`;
  await dialog.getByLabel("Name", { exact: true }).fill("New teammate");
  await dialog.getByLabel("Email", { exact: true }).fill(email);
  await dialog
    .getByLabel("Password", { exact: true })
    .fill("test-password-123");
  await accessible(page);
  await saveCreated(page, "/members/create");
  await expect(
    page.getByRole("cell", { name: email, exact: true }),
  ).toBeVisible();
  const members = await (
    await request.get(`/api/workspaces/${ws.id}/members`)
  ).json();
  expect(members.find((m: { email: string }) => m.email === email).role).toBe(
    "member",
  );
  await page
    .locator(".topbar-actions")
    .getByRole("button", { name: "Language", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "فارسی", exact: true }).click();
  await nav(page, /^کارها(?:\s|$)(?!من)/);
  if ((page.viewportSize()?.width || 1280) <= 760)
    await page.getByRole("button", { name: "فیلترها", exact: true }).click();
  const status = page.locator(".filter-bar").getByRole("combobox").first();
  await expect(status).toHaveAttribute("dir", "rtl");
  await expect(status).toHaveCSS("text-align", "start");
  await status.click();
  await expect(page.getByRole("listbox")).toHaveAttribute("dir", "rtl");
  await expect(
    page
      .getByRole("listbox")
      .locator('[role="option"] > span:last-child > svg[aria-hidden="true"]'),
  ).toHaveCount(7);
  await expect(page.getByRole("option").first()).toHaveCSS(
    "text-align",
    "start",
  );
  await page.screenshot({
    path: info.outputPath("persian-filters.png"),
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await nav(page, /تنظیمات/);
  await page.getByRole("tab", { name: "ظاهر و زبان", exact: true }).click();
  const themes = page.getByRole("group", { name: "ظاهر", exact: true });
  await themes.getByRole("button", { name: "تیره", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(
    themes.getByRole("button", { name: "تیره", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    );
  });
  expect(
    (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({
    path: info.outputPath("glass-dark.png"),
    fullPage: true,
  });
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await nav(page, /تنظیمات/);
  await page.getByRole("tab", { name: "ظاهر و زبان", exact: true }).click();
  await themes.getByRole("button", { name: "روشن", exact: true }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(page.locator(".topbar")).toHaveCSS("backdrop-filter", /blur/);
  await page.screenshot({
    path: info.outputPath("glass-light.png"),
    fullPage: true,
  });
});

test("global keyboard search opens a task; recurring completion and bulk editing persist", async ({
  page,
  request,
}, info) => {
  await page.clock.setFixedTime(new Date("2026-10-15T12:00:00Z"));
  const { ws, project } = await workspace(
    page,
    request,
    `${info.project.name}-bulk`,
  );
  await expect(page.locator(".first-step img")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("empty-project.png"),
    fullPage: true,
  });
  await nav(page, /Work items/);
  await page
    .locator(".header-actions")
    .getByRole("button", { name: "New work item", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const taskTitle = `Weekly review ${info.project.name}`;
  await dialog.getByLabel("Title", { exact: true }).fill(taskTitle);
  await dialog.getByRole("button", { name: /^Due date/ }).click();
  await page.locator('[data-iso="2026-10-15"]').click();
  await dialog.locator(".task-editor-more summary").click();
  await dialog.getByLabel("Repeat", { exact: true }).click();
  await page.getByRole("option", { name: "Every week", exact: true }).click();
  await saveCreated(page, "/tasks");
  await expect(page.locator(".recurrence-badge").first()).toHaveText(
    "Every week",
  );
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Search your workspace" });
  await search.fill(taskTitle);
  await expect(
    page.getByRole("option", { name: new RegExp(taskTitle) }),
  ).toBeVisible();
  await accessible(page);
  await page.screenshot({
    path: info.outputPath("global-search.png"),
    fullPage: true,
  });
  await search.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "Search your workspace" }),
  ).not.toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: new RegExp(taskTitle + "$") }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Bulk edit", exact: true }).click();
  const bulkToolbar = page.getByRole("group", { name: "Bulk edit" });
  const card = page.getByRole("checkbox", { name: new RegExp(taskTitle) });
  await expect(
    bulkToolbar.getByRole("button", { name: "Status", exact: true }),
  ).toBeDisabled();
  await card.press("Space");
  await expect(card).toBeChecked();
  await expect(bulkToolbar.getByRole("status")).toHaveText("1 selected");
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(card).toBeChecked();
  await bulkToolbar
    .getByRole("button", { name: "Status", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Done", exact: true }).click();
  await expect(bulkToolbar.getByRole("status")).toHaveText(
    "Work items updated",
  );
  await bulkToolbar.getByRole("button", { name: "Close", exact: true }).click();
  await expect(bulkToolbar).not.toBeVisible();
  const rows = await (
    await request.get(`/api/projects/${project.id}/tasks`)
  ).json();
  expect(rows).toHaveLength(2);
  expect(
    rows.find((r: { status: string }) => r.status === "todo").due_date,
  ).toBe("2026-10-22");
  await page.reload();
  if ((page.viewportSize()?.width || 1280) < 760)
    await page.locator(".mobile-toggle").click();
  await page.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await page.getByRole("option", { name: ws.name, exact: true }).click();
  if (await page.locator(".mobile-backdrop").isVisible())
    await page.locator(".mobile-backdrop").click({
      position: { x: (page.viewportSize()?.width || 390) - 12, y: 12 },
    });
  await nav(page, /Work items/);
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(
    page.getByRole("button", { name: new RegExp(taskTitle) }),
  ).toHaveCount(2);
});

test.describe("task calendar", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

  test("selects, edits and clears Persian and Gregorian dates across leap days", async ({
    page,
    request,
  }, info) => {
    // At local midnight on the previous day, a date-only value must still
    // represent the calendar date that the user selected.
    await page.clock.setFixedTime(new Date("2025-03-20T06:30:00Z"));
    const { project } = await workspace(
      page,
      request,
      `${info.project.name}-calendar`,
    );
    const leap = await (
      await request.post(`/api/projects/${project.id}/tasks`, {
        data: {
          title: `Leap day ${info.project.name}`,
          status: "todo",
          due_date: "2024-02-29",
        },
      })
    ).json();
    await nav(page, /Work items/);
    await page
      .locator(".header-actions")
      .getByRole("button", { name: "New work item", exact: true })
      .click();
    const editor = page.locator(".task-editor-dialog");
    const title = `Nowruz ${info.project.name}`;
    await editor.getByLabel("Title", { exact: true }).fill(title);
    await editor.getByRole("button", { name: "Due date", exact: true }).click();
    const calendar = page.locator(".task-date-popover");
    await expect(calendar).toBeVisible();
    const leapDay = calendar.locator('[data-iso="2025-03-20"]');
    await expect(leapDay).toHaveAttribute("aria-label", /30 Esfand 1403/);
    await expect(leapDay).toHaveAttribute("aria-label", /20 March 2025/);
    await calendar
      .getByRole("button", { name: "Persian", exact: true })
      .click();
    await expect(leapDay).toHaveAttribute("aria-label", /30 Esfand 1403/);
    // Crossing Nowruz with the keyboard changes both the grid month and day.
    await leapDay.press("ArrowRight");
    const nowruz = calendar.locator('[data-iso="2025-03-21"]');
    await expect(nowruz).toBeFocused();
    await expect(nowruz).toHaveAttribute("aria-label", /1 Farvardin 1404/);
    await nowruz.press("Enter");
    await expect(calendar).not.toBeVisible();
    await expect(
      editor.getByRole("button", { name: "Due date", exact: true }),
    ).toContainText("21 March 2025");
    await expect(
      editor.getByRole("button", { name: "Due date", exact: true }),
    ).toContainText("1 Farvardin 1404");
    await saveCreated(page, "/tasks");
    let rows = await (
      await request.get(`/api/projects/${project.id}/tasks`)
    ).json();
    expect(
      rows.find((task: { title: string }) => task.title === title).due_date,
    ).toBe("2025-03-21");

    await page.getByRole("button", { name: new RegExp(title) }).click();
    await page
      .locator(".detail-dialog")
      .getByRole("button", { name: "Edit", exact: true })
      .click();
    await editor.getByRole("button", { name: "Due date", exact: true }).click();
    await expect(calendar.locator('[data-iso="2025-03-21"]')).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await calendar
      .getByRole("button", { name: "Clear date", exact: true })
      .click();
    await expect(
      editor.getByRole("button", { name: "Due date", exact: true }),
    ).toContainText("No due date");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).not.toBeVisible();
    rows = await (
      await request.get(`/api/projects/${project.id}/tasks`)
    ).json();
    expect(
      rows.find((task: { title: string }) => task.title === title).due_date,
    ).toBeNull();

    // Existing ISO values render correctly after switching the UI to Persian.
    await page
      .locator(".topbar")
      .getByRole("button", { name: "Language", exact: true })
      .click();
    await page.getByRole("menuitem", { name: "فارسی", exact: true }).click();
    await page
      .getByRole("button", {
        name: new RegExp(`Leap day ${info.project.name}`),
      })
      .click();
    await page
      .locator(".detail-dialog")
      .getByRole("button", { name: "ویرایش", exact: true })
      .click();
    await editor.getByRole("button", { name: "سررسید", exact: true }).click();
    const oldLeap = calendar.locator('[data-iso="2024-02-29"]');
    await expect(oldLeap).toHaveAttribute("aria-label", /۱۰ اسفند ۱۴۰۲/);
    await expect(oldLeap).toHaveAttribute("aria-label", /۲۹ فوریه/);
    await calendar.getByRole("button", { name: "میلادی", exact: true }).click();
    await expect(oldLeap).toHaveAttribute("aria-selected", "true");
    await calendar
      .getByRole("button", { name: "ماه بعد", exact: true })
      .click();
    await calendar.locator('[data-iso="2024-03-01"]').click();
    await editor.getByRole("button", { name: "ذخیره", exact: true }).click();
    await expect(editor).not.toBeVisible();
    rows = await (
      await request.get(`/api/projects/${project.id}/tasks`)
    ).json();
    expect(
      rows.find((task: { id: string }) => task.id === leap.id).due_date,
    ).toBe("2024-03-01");
  });
});

test("import preview, JSON download, sprint report and inbox work in Persian without overflow", async ({
  page,
  request,
}, info) => {
  const { project } = await workspace(
    page,
    request,
    `${info.project.name}-reports`,
  );
  const sprint = await (
    await request.post(`/api/projects/${project.id}/sprints`, {
      data: {
        name: "Delivery sprint",
        start_date: "2026-10-08",
        end_date: "2026-10-22",
        capacity: 5,
      },
    })
  ).json();
  await request.post(`/api/projects/${project.id}/tasks`, {
    data: { title: "Delivery milestone", sprint_id: sprint.id, estimate: 7 },
  });
  await nav(page, /Sprints/);
  await page
    .getByRole("button", { name: "Sprint report", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("Over capacity", { exact: true }),
  ).toBeVisible();
  await accessible(page);
  await page.screenshot({
    path: info.outputPath("sprint-report.png"),
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await nav(page, /Work items/);
  await page
    .getByRole("button", { name: "Import & export", exact: true })
    .click();
  await dialog.getByLabel("Choose a file", { exact: true }).setInputFiles({
    name: "work.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `Summary,status,estimate\nImported weekly review ${info.project.name},To do,3\n`,
    ),
  });
  await expect(dialog.getByText(/Ready to add/)).toBeVisible();
  await accessible(page);
  await dialog
    .getByRole("button", { name: "Add imported items", exact: true })
    .click();
  await expect(dialog.getByRole("status")).toContainText("Import complete");
  const download = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Export project JSON", exact: true })
    .click();
  const file = await (await download).path();
  const exported = JSON.parse(await readFile(file!, "utf8"));
  expect(exported.schema).toBe("taskorbit-project");
  expect(exported.tasks).toHaveLength(2);
  expect(exported.users).toBeUndefined();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Language", exact: true }).click();
  await page.getByRole("menuitem", { name: "فارسی", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("button", { name: "صندوق ورودی", exact: true }).click();
  await expect(
    dialog.getByText("همهٔ اعلان‌ها را دیده‌اید", { exact: true }),
  ).toBeVisible();
  await accessible(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /جست‌وجو در فضای کاری/ }).click();
  await page
    .getByRole("combobox", { name: "جست‌وجو در فضای کاری", exact: true })
    .fill(`Imported weekly review ${info.project.name}`);
  await expect(
    page.getByRole("option", {
      name: new RegExp(`Imported weekly review ${info.project.name}`),
    }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("search-persian.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test.describe("inbox timestamp formats", () => {
  test.use({ timezoneId: "UTC", locale: "en-US" });

  test("opens and closes inbox with zoned, SQLite, and invalid dates", async ({
    page,
    request,
  }, info) => {
    const examples = [
      ["UTC instant", "2026-10-08T19:00:00Z", "8 Oct 2026"],
      ["Offset crosses midnight", "2026-10-08T22:30:00-03:00", "9 Oct 2026"],
      ["SQLite timestamp", "2026-10-08 19:00:00", "8 Oct 2026"],
      ["Invalid timestamp", "not-a-date", "–"],
      ["Missing timestamp", null, "–"],
      ["Invalid calendar date", "2026-02-31T12:00:00Z", "–"],
    ] as const;
    // Install the fixture before the app and its service worker start.
    await page.addInitScript(
      (items) => {
        const fetch = window.fetch.bind(window);
        window.fetch = (input, init) => {
          if (input === "/api/notifications" && init?.method === "GET") {
            return Promise.resolve(
              Response.json({ items, unread: items.length }),
            );
          }
          return fetch(input, init);
        };
      },
      examples.map(([title, created_at], index) => ({
        id: String(index),
        title,
        created_at,
        reference: "FLOW-1",
        kind: "assigned",
        read: 0,
        actor: null,
      })),
    );
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    await workspace(page, request, `${info.project.name}-inbox-dates`);
    const inboxTrigger = page.getByRole("button", { name: /^Inbox/ });
    await inboxTrigger.click();
    const inbox = page.getByRole("dialog", { name: "Inbox" });
    const bell = await page.locator(".inbox-trigger").boundingBox();
    const viewport = page.viewportSize()!;
    await expect
      .poll(async () => {
        const popup = await inbox.boundingBox();
        if (!popup || !bell) return false;
        if (viewport.width <= 760)
          return Math.abs(popup.y + popup.height - viewport.height) < 1;
        return (
          popup.y > bell.y + bell.height &&
          popup.x <= bell.x &&
          popup.x + popup.width >= bell.x + bell.width
        );
      })
      .toBe(true);
    for (const [title, , expected] of examples)
      await expect(
        inbox.getByRole("button", { name: new RegExp(title) }),
      ).toContainText(`FLOW-1 · ${expected}`);
    await page.keyboard.press("Escape");
    await expect(inbox).not.toBeVisible();
    await expect(inboxTrigger).toBeFocused();
    await expect(page.locator(".page-header h1")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test("recovery provides administrator help when mail is not configured", async ({
  page,
}, info) => {
  await page.route("**/api/me", (route) =>
    route.fulfill({ status: 401, json: { error: "Unauthorized" } }),
  );
  await page.route("**/api/setup", (route) =>
    route.fulfill({ json: { required: false } }),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "Forgot password?", exact: true })
    .click();
  await expect(page.getByText(/Ask your instance administrator/)).toBeVisible();
  await page.screenshot({
    path: info.outputPath("recovery-help.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Back to sign in", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
});

test("large boards bound rendered cards and search all tasks", async ({ page, request }, info) => {
  const { project, ws } = await workspace(page, request, `${info.project.name}-large-board`, false);
  for (let i = 0; i < 80; i++) {
    const result = await request.post(`/api/projects/${project.id}/tasks`, {
      data: { title: `Large board task ${String(i).padStart(3, "0")}`, status: "todo", priority: "medium" },
    });
    expect(result.status()).toBe(201);
  }
  await page.goto("/");
  if ((page.viewportSize()?.width || 1280) < 760) await page.locator(".mobile-toggle").click();
  await page.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await page.getByRole("option", { name: ws.name, exact: true }).click();
  await page.locator(".project-nav").getByRole("button", { name: project.name, exact: true }).click();
  const column = page.locator("#board-column-todo");
  await expect(column.locator(".task-card")).toHaveCount(24);
  await column.getByRole("button", { name: "Next tasks" }).click();
  await expect(column.getByRole("button", { name: /Large board task 055/ })).toBeVisible();
  await expect(column.locator(".task-card")).toHaveCount(24);
  await page.locator(".search-box input").fill("Large board task 000");
  await expect(column.getByRole("button", { name: /Large board task 000/ })).toBeVisible();
  await expect(column.locator(".task-card")).toHaveCount(1);
});

test("new tasks preview and save queued attachments with a retry after partial upload", async ({ page, request }, info) => {
  const { project } = await workspace(page, request, `${info.project.name}-editor-attachments`);
  await page.locator(".page-header").getByRole("button", { name: "New work item", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#field-title").fill("Task with queued files");
  const picker = dialog.locator('input[type="file"]');
  await picker.setInputFiles([
    { name: "image.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2cAAAAASUVORK5CYII=", "base64") },
    { name: "retry.txt", mimeType: "text/plain", buffer: Buffer.from("retry me") },
    { name: "remove.txt", mimeType: "text/plain", buffer: Buffer.from("remove me") },
  ]);
  await expect.poll(() => dialog.locator(".attachment-preview img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
  await dialog.getByRole("button", { name: /Remove attachment · remove.txt/ }).click();
  await expect(dialog.getByText("remove.txt")).toHaveCount(0);
  await page.route("**/api/tasks/*/attachments", async (route) => {
    if (route.request().headers()["x-file-name"] === "retry.txt") {
      await route.fulfill({ status: 503, json: { error: "Simulated failure" } });
    } else await route.continue();
  });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Could not attach file · retry.txt");
  await page.unroute("**/api/tasks/*/attachments");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const tasks = await (await request.get(`/api/projects/${project.id}/tasks`)).json();
  expect(tasks).toHaveLength(1);
  const files = await (await request.get(`/api/tasks/${tasks[0].id}/attachments`)).json();
  expect(files.map((file: { name: string }) => file.name).sort()).toEqual(["image.png", "retry.txt"]);
});
