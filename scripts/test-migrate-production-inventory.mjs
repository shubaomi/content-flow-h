import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const dataDir = await mkdtemp(path.join(os.tmpdir(), "contentflow-inventory-migration-"));
const scriptPath = path.resolve("scripts/migrate-production-inventory.mjs");

try {
  await assert.rejects(
    execFileAsync(process.execPath, [scriptPath], {
      cwd: dataDir,
      env: { ...process.env, CONTENTFLOW_DATA_DIR: "" },
    }),
    /Missing CONTENTFLOW_DATA_DIR or --data-dir/u,
  );

  await mkdir(path.join(dataDir, "scripts"), { recursive: true });
  await writeJson("videos.json", [
    video("legacy", "review", undefined, "auto_ready"),
    video("accepted", "review", "daily_focus", "user_promoted"),
    video("filming", "filming", undefined, "user_promoted", ["review", "filming"]),
    video("published", "published", undefined, "user_promoted", ["review", "published"]),
  ]);
  await writeJson("topics.json", [
    topic("legacy"), topic("accepted"), topic("filming"), topic("published"),
  ]);
  await writeJson("scripts.json", []);

  const dryRun = await run([]);
  assert.equal(dryRun.action, "dry-run");
  assert.equal(dryRun.candidateCount, 1);
  assert.equal(dryRun.dailyFocusCount, 1);
  assert.equal(dryRun.inProductionCount, 1);
  assert.equal(dryRun.closedCount, 1);

  const applied = await run(["--apply"]);
  assert.equal(applied.action, "applied");
  assert.ok(applied.backupDir);
  const migrated = await readJson("videos.json");
  assert.equal(migrated.find(item => item.id === "legacy").status, "topic");
  assert.equal(migrated.find(item => item.id === "legacy").productionState, "candidate");

  const repeated = await run(["--apply"]);
  assert.equal(repeated.action, "unchanged");
  assert.equal(repeated.changedVideoCount, 0);

  await run(["--rollback", applied.backupDir]);
  const restored = await readJson("videos.json");
  assert.equal(restored.find(item => item.id === "legacy").status, "review");
  assert.equal(restored.find(item => item.id === "legacy").productionState, undefined);

  console.log("ContentFlow inventory migration tests passed.");
} finally {
  await rm(dataDir, { recursive: true, force: true });
}

function video(id, status, productionState, qualityStatus, history = [status]) {
  return {
    id,
    title: id,
    status,
    productionState,
    qualityStatus,
    topicId: `topic-${id}`,
    statusHistory: history.map(item => ({ status: item, changedAt: "2026-07-01T00:00:00.000Z" })),
    updatedAt: `2026-07-0${id === "accepted" ? 4 : 1}T00:00:00.000Z`,
  };
}

function topic(id) {
  return { id: `topic-${id}`, title: id, status: "in_progress", linkedVideoId: id, updatedAt: "2026-07-01T00:00:00.000Z" };
}

async function run(extra) {
  const { stdout } = await execFileAsync(process.execPath, [scriptPath, "--data-dir", dataDir, ...extra]);
  return JSON.parse(stdout);
}

async function readJson(name) {
  return JSON.parse(await readFile(path.join(dataDir, name), "utf8"));
}

async function writeJson(name, value) {
  await writeFile(path.join(dataDir, name), `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
