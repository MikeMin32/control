import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL || "";
if (!databaseUrl.includes("vmcontrol_test")) {
  console.error("Refusing to write a database whose name is not vmcontrol_test");
  process.exit(1);
}
const prisma = new PrismaClient();
const [command, id, value] = process.argv.slice(2);

if (command === "date") {
  await prisma.subscription.update({
    where: { id },
    data: { expirationDate: new Date(`${value}T00:00:00.000Z`), status: "ACTIVE" },
  });
} else if (command === "archive") {
  await prisma.subscription.update({
    where: { id },
    data: { status: "ARCHIVED", archivedAt: new Date() },
  });
} else if (command === "clear-date") {
  await prisma.subscription.update({
    where: { id },
    data: { expirationDate: null, status: "ACTIVE" },
  });
} else if (command === "detail") {
  const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
  process.stdout.write(
    JSON.stringify({
      status: row.status,
      expirationDate: row.expirationDate ? row.expirationDate.toISOString().slice(0, 10) : null,
      reminderMode: row.reminderMode,
      displayName: row.displayName,
    }) + "\n",
  );
} else if (command === "read") {
  const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
  process.stdout.write(
    `${row.status} ${row.expirationDate ? row.expirationDate.toISOString().slice(0, 10) : "null"}\n`,
  );
} else if (command === "proxy") {
  const dolphin = await prisma.dolphinAccount.create({
    data: { accountName: "E2E Dolphin", walletAddress: "e2e-wallet" },
  });
  const proxy = await prisma.proxy.create({
    data: {
      ip: "203.0.113.40",
      provider: `E2E-${Date.now()}`,
      kind: "VM",
      purchaseSourceDolphinId: dolphin.id,
      reminderName: "E2E Proxy",
      renewalDate: new Date("2026-12-19T00:00:00.000Z"),
      availability: "AVAILABLE",
      billingStatus: "ACTIVE",
    },
  });
  process.stdout.write(`${proxy.id}\n`);
} else if (command === "count-subscriptions") {
  process.stdout.write(`${await prisma.subscription.count()}\n`);
} else {
  throw new Error("unknown command");
}

await prisma.$disconnect();
