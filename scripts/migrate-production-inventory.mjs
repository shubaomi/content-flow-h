import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const args = parseArgs(process.argv.slice(2));
const rawDataDir = String(args.dataDir || process.env.CONTENTFLOW_DATA_DIR || "").trim();
if (!rawDataDir) throw new Error("Missing CONTENTFLOW_DATA_DIR or --data-dir");
const dataDir = path.resolve(rawDataDir);

const backupRoot = path.join(dataDir, "backups", "production-inventory-migration");
if (args.rollback) {
  const backupDir = path.resolve(args.rollback);
  assertInside(backupRoot, backupDir);
  await restoreBackup(dataDir, backupDir);
  console.log(JSON.stringify({ ok: true, action: "rollback", dataDir, backupDir }, null, 2));
  process.exit(0);
}

const [videos, topics] = await Promise.all([
  readJson(path.join(dataDir, "videos.json"), []),
  readJson(path.join(dataDir, "topics.json"), []),
]);
const result = migrateInventory(videos, topics);

if (!args.apply || result.changedVideoCount === 0) {
  console.log(JSON.stringify({
    ok: true,
    action: args.apply ? "unchanged" : "dry-run",
    dataDir,
    ...result.summary,
    changedVideoCount: result.changedVideoCount,
    changedTopicCount: result.changedTopicCount,
    backupDir: "",
  }, null, 2));
  process.exit(0);
}

const backupDir = path.join(backupRoot, timestampId());
await createBackup(dataDir, backupDir);
await Promise.all([
  writeJson(path.join(dataDir, "videos.json"), result.videos),
  writeJson(path.join(dataDir, "topics.json"), result.topics),
]);
await writeJson(path.join(backupDir, "migration-manifest.json"), {
  schemaVersion: "1.0",
  createdAt: new Date().toISOString(),
  dataDir,
  backupDir,
  changedVideoCount: result.changedVideoCount,
  changedTopicCount: result.changedTopicCount,
  summary: result.summary,
  rollbackCommand: `npm run vault:migrate-inventory -- --data-dir "${dataDir}" --rollback "${backupDir}"`,
});

console.log(JSON.stringify({
  ok: true,
  action: "applied",
  dataDir,
  ...result.summary,
  changedVideoCount: result.changedVideoCount,
  changedTopicCount: result.changedTopicCount,
  backupDir,
}, null, 2));

function migrateInventory(sourceVideos, sourceTopics) {
  const videos = structuredClone(sourceVideos);
  const topics = structuredClone(sourceTopics);
  const timestamp = new Date().toISOString();
  const explicitFocus = videos
    .filter(video => video.productionState === "daily_focus" || video.qualityStatus === "user_promoted")
    .filter(video => !["filming", "editing", "published", "archived"].includes(video.status))
    .sort((left, right) => String(right.updatedAt || "").localeCompare(String(left.updatedAt || "")))[0];
  let changedVideoCount = 0;
  let changedTopicCount = 0;

  for (const video of videos) {
    const previous = JSON.stringify({ status: video.status, productionState: video.productionState });
    const next = classifyVideo(video, explicitFocus?.id);
    video.status = next.status;
    video.productionState = next.productionState;
    if (previous !== JSON.stringify(next)) {
      video.statusHistory = [...(video.statusHistory || []), { status: next.status, changedAt: timestamp }];
      video.updatedAt = timestamp;
      changedVideoCount += 1;
    }
    const topic = topics.find(item => item.id === video.topicId || item.linkedVideoId === video.id);
    if (!topic || topic.status === "done") continue;
    const nextTopicStatus = next.productionState === "candidate" ? "inspiration" : "in_progress";
    if (topic.status !== nextTopicStatus) {
      topic.status = nextTopicStatus;
      topic.updatedAt = timestamp;
      changedTopicCount += 1;
    }
  }

  return {
    videos,
    topics,
    changedVideoCount,
    changedTopicCount,
    summary: summarize(videos),
  };
}

function classifyVideo(video, focusId) {
  if (video.status === "published" || video.status === "archived") {
    return { status: video.status, productionState: "closed" };
  }
  if (video.status === "filming" || video.status === "editing") {
    return { status: video.status, productionState: "in_production" };
  }
  if (video.productionState === "candidate") return { status: "topic", productionState: "candidate" };
  if (video.id === focusId) return { status: "review", productionState: "daily_focus" };
  if (video.qualityStatus === "user_promoted" || video.productionState === "ready_reserve" || video.productionState === "daily_focus") {
    return { status: video.status === "topic" ? "review" : video.status, productionState: "ready_reserve" };
  }
  const history = Array.isArray(video.statusHistory) ? video.statusHistory : [];
  const hasManualProgress = history.length > 1 && history.some(item => ["scripting", "review", "filming", "editing"].includes(item.status));
  if (hasManualProgress) return { status: video.status, productionState: "ready_reserve" };
  return { status: "topic", productionState: "candidate" };
}

function summarize(videos) {
  return {
    totalCount: videos.length,
    candidateCount: videos.filter(video => video.productionState === "candidate").length,
    readyReserveCount: videos.filter(video => video.productionState === "ready_reserve").length,
    dailyFocusCount: videos.filter(video => video.productionState === "daily_focus").length,
    inProductionCount: videos.filter(video => video.productionState === "in_production").length,
    closedCount: videos.filter(video => video.productionState === "closed").length,
  };
}

async function createBackup(dataDir, backupDir) {
  await mkdir(backupDir, { recursive: true });
  for (const relativePath of ["videos.json", "topics.json", "scripts.json", "scripts"]) {
    const source = path.join(dataDir, relativePath);
    try {
      await cp(source, path.join(backupDir, relativePath), { recursive: true, force: false });
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
}

async function restoreBackup(dataDir, backupDir) {
  for (const relativePath of ["videos.json", "topics.json", "scripts.json", "scripts"]) {
    const source = path.join(backupDir, relativePath);
    try {
      await cp(source, path.join(dataDir, relativePath), { recursive: true, force: true });
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
}

function assertInside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Rollback path must be a migration backup below ${root}`);
  }
}

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(String(await readFile(filePath, "utf8")).replace(/^\uFEFF/u, ""));
  } catch (error) {
    if (error?.code === "ENOENT") return fallback;
    throw error;
  }
}

async function writeJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function timestampId() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function parseArgs(values) {
  const parsed = { apply: false, rollback: "", dataDir: "" };
  for (let index = 0; index < values.length; index += 1) {
    if (values[index] === "--apply") parsed.apply = true;
    else if (values[index] === "--data-dir") parsed.dataDir = values[++index];
    else if (values[index] === "--rollback") parsed.rollback = values[++index];
  }
  return parsed;
}
