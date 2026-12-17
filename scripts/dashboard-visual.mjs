import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";

const require = createRequire(process.env.PLAYWRIGHT_REQUIRE || import.meta.url);
const bcrypt = require("bcryptjs");
const { chromium } = require("playwright");
const databaseUrl = process.env.DATABASE_URL || "";
if (!databaseUrl.includes("vmcontrol_test")) {
  console.error("Refusing to seed a database whose name is not vmcontrol_test");
  process.exit(1);
}
const prisma = new PrismaClient();
const base = process.env.VISUAL_BASE_URL || "http://127.0.0.1:3011";
const outDir =
  process.env.VISUAL_OUT ||
  "/home/mikemin/.local/state/cursor/agent-stores/cursor_agent_stores/bc-85821822-22a1-4f19-b3a1-5809c4a327cc/files/media/dashboard-v2";

function day(iso) {
  return new Date(`${iso}T00:00:00.000Z`);
}

async function seed() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "Subscription", "ActivityEvent", "DolphinProxyAssignment", "ProxyAssignment",
      "Proxy", "HermesProxyDraft", "DolphinAccount", "Machine", "Server",
      "Session", "LoginAttempt", "User", "AppSettings"
    RESTART IDENTITY CASCADE;
  `);
  await prisma.appSettings.create({ data: { id: 1, displayTimezone: "Europe/Kyiv" } });
  const user = await prisma.user.create({
    data: {
      email: "visual@example.com",
      passwordHash: await bcrypt.hash("visual-password-1", 4),
      displayName: "admin",
    },
  });
  const xeon1 = await prisma.server.create({ data: { name: "Visual Xeon 1" } });
  const xeon2 = await prisma.server.create({ data: { name: "Visual Xeon 2" } });
  for (const [server, start] of [[xeon1, 101], [xeon2, 201]]) {
    for (let index = 0; index < 2; index += 1) {
      await prisma.machine.create({
        data: {
          vmid: start + index,
          displayName: `vm-${start + index}`,
          serverId: server.id,
          lifecycleStatus: index === 0 ? "ACTIVE" : "PREPARING",
        },
      });
    }
  }
  const dolphin = await prisma.dolphinAccount.create({
    data: { accountName: "Visual Dolphin 01", walletAddress: "visual-wallet" },
  });
  const dolphin2 = await prisma.dolphinAccount.create({
    data: { accountName: "Visual Dolphin 02", walletAddress: "visual-wallet-2", machineId: (await prisma.machine.findFirstOrThrow()).id },
  });
  await prisma.proxy.create({
    data: {
      ip: "203.0.113.21",
      provider: "Visual",
      kind: "VM",
      reminderName: "Visual Proxy",
      renewalDate: day("2026-12-17"),
      availability: "ASSIGNED",
      billingStatus: "ACTIVE",
      purchaseSourceDolphinId: dolphin.id,
    },
  });
  await prisma.proxy.create({
    data: {
      ip: "203.0.113.99",
      provider: "Retired",
      kind: "VM",
      reminderName: "Retired proxy",
      renewalDate: day("2026-12-17"),
      availability: "RETIRED",
      billingStatus: "ACTIVE",
      purchaseSourceDolphinId: dolphin.id,
    },
  });
  await prisma.subscription.create({
    data: { displayName: "Visual Xeon 1", category: "SERVER", expirationDate: day("2026-12-21"), serverId: xeon1.id },
  });
  await prisma.subscription.create({
    data: { displayName: "Visual Xeon 2", category: "SERVER", expirationDate: day("2027-01-14"), serverId: xeon2.id },
  });
  await prisma.subscription.create({
    data: {
      displayName: "Visual Dolphin 01",
      category: "DOLPHIN",
      planName: "Team",
      billingCycle: "Monthly",
      expirationDate: day("2026-12-18"),
      dolphinAccountId: dolphin.id,
    },
  });
  await prisma.subscription.create({
    data: {
      displayName: "Visual Dolphin 02",
      category: "DOLPHIN",
      planName: "Base",
      billingCycle: "Annual",
      expirationDate: day("2027-01-05"),
      dolphinAccountId: dolphin2.id,
    },
  });
  await prisma.subscription.create({
    data: { displayName: "Visual storage", category: "GENERIC", expirationDate: day("2026-12-23") },
  });
  await prisma.subscription.create({
    data: { displayName: "Unlinked shelf", category: "SERVER", expirationDate: day("2026-12-19") },
  });
  await prisma.subscription.create({
    data: {
      displayName: "Unlinked dolphin",
      category: "DOLPHIN",
      planName: "Starter",
      billingCycle: "Monthly",
      expirationDate: day("2026-12-19"),
    },
  });
  await prisma.activityEvent.create({
    data: { type: "machine.created", message: "VM-108 created", actorId: user.id, metadata: { source: "vm-control" } },
  });
}

async function shot(page, name) {
  await page.screenshot({ path: `${outDir}/${name}.png`, fullPage: true });
}

const findings = [];

async function main() {
  await mkdir(outDir, { recursive: true });
  await seed();
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const desktop = await context.newPage();
  await desktop.goto(`${base}/login`);
  await desktop.locator('input[name="email"]').fill("visual@example.com");
  await desktop.locator('input[name="password"]').fill("visual-password-1");
  await desktop.getByRole("button", { name: "Sign in" }).click();
  await desktop.waitForURL("**/dashboard");
  await desktop.getByRole("heading", { name: "Dashboard" }).waitFor();
  const text = await desktop.locator("body").innerText();
  for (const label of ["Upcoming renewals", "Servers", "Dolphin accounts", "Recent activity", "Hermes Bot", "Virtual machines", "Add new"]) {
    if (!text.includes(label)) findings.push(`missing ${label} at 1440`);
  }
  if (text.includes("CPU") || text.includes("Integrations")) findings.push("unrequested widget visible");
  if (!text.includes("Unlinked shelf") || !text.includes("Starter · Monthly")) {
    findings.push("category subscriptions are missing from the dashboard");
  }
  if (text.includes("Retired proxy")) findings.push("retired proxy shown");
  const card = (name) => desktop.locator("section").filter({ has: desktop.getByRole("heading", { name }) });
  const renewals = await card("Upcoming renewals").boundingBox();
  const servers = await card("Servers").boundingBox();
  const dolphins = await card("Dolphin accounts").boundingBox();
  const activity = await card("Recent activity").boundingBox();
  if (!renewals || !servers || !dolphins || !activity) findings.push("missing card boxes");
  else {
    if (!(renewals.x + renewals.width <= servers.x + 8)) findings.push("renewals not left of servers");
    if (!(servers.y < dolphins.y)) findings.push("servers not above dolphin accounts");
    if (!(activity.y > renewals.y && activity.width > renewals.width)) findings.push("activity not full width below");
  }
  await shot(desktop, "1440x900");
  await desktop.getByRole("button", { name: "Add new" }).click();
  await desktop.getByRole("link", { name: "Subscription", exact: true }).click();
  await desktop.getByRole("heading", { name: "Add subscription" }).waitFor();
  const create = desktop.getByRole("button", { name: "Create" });
  await create.scrollIntoViewIfNeeded();
  if (!(await create.isVisible())) findings.push("create action not visible in dialog");
  await shot(desktop, "1440x900-add-subscription");
  await desktop.keyboard.press("Escape");

  for (const [width, height] of [[1920, 1080], [1366, 768], [390, 844]]) {
    const page = await context.newPage();
    await page.setViewportSize({ width, height });
    await page.goto(`${base}/dashboard`);
    await page.getByRole("heading", { name: "Dashboard" }).waitFor();
    if (width < 800) {
      await page.getByRole("button", { name: "Open navigation" }).click();
      const drawer = page.locator("aside").filter({ has: page.getByRole("button", { name: "Close" }) });
      await drawer.getByRole("link", { name: "Dashboard" }).waitFor();
      if (!(await drawer.getByText("Hermes Bot").isVisible())) findings.push("mobile nav hides Hermes Bot");
      if (!(await drawer.getByRole("link", { name: "Settings" }).isVisible())) findings.push("mobile nav hides Settings");
    }
    await shot(page, `${width}x${height}`);
    await page.close();
  }

  await desktop.goto(`${base}/settings`);
  await desktop.getByRole("button", { name: "Turn on privacy mode" }).click();
  await desktop.getByRole("button", { name: "Privacy mode on" }).waitFor({ timeout: 10000 });
  await desktop.goto(`${base}/dashboard`);
  await desktop.getByRole("heading", { name: "Dashboard" }).waitFor();
  const privateText = await desktop.locator("body").innerText();
  if (privateText.includes("Visual Xeon 1") || privateText.includes("Visual Proxy") || privateText.includes("Unlinked shelf")) {
    findings.push("privacy mode still shows names");
  }
  if (!privateText.includes("Hidden")) findings.push("privacy mode did not anonymize");
  await shot(desktop, "1440x900-privacy");
  await browser.close();
  if (findings.length) {
    console.error(findings.join("\n"));
    process.exit(1);
  }
  console.log(`visual-ok ${outDir}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
