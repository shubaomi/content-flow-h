import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const tempDir = await mkdtemp(path.join(os.tmpdir(), "contentflow-vault-import-"));
const inputDir = path.join(tempDir, "contentflow-import");
const reviewDir = path.join(tempDir, "packet-reviews");
const stateDir = path.join(tempDir, "state");
const inputPath = path.join(inputDir, "2026-07-01.json");
const reviewPath = path.join(reviewDir, "2026-07-01.json");
const scriptPath = path.resolve("scripts/import-vault-packet.mjs");

try {
  const firstImportText = await writeImport({
    topicTitle: "AI窗口别开太多",
    videoTitle: "AI窗口别开太多",
    videoDescription: "第一版简介",
    scriptMarkdown: "第一版口播稿",
    thumbnailNote: "第一版封面",
    notes: "第一版备注",
    shootingFormats: ["talking", "screen-capture", "whiteboard-overlay"],
    viewpointSource: {
      source: { creatorName: "Builder A", platform: "RSS", url: "https://example.com/source" },
      originalThesis: "先验证需求，再决定是否产品化。",
      hongrunPosition: { statement: "我会补充中国独立开发者的获客现实。" },
      evidenceClaims: [{ id: "creator-evidence-001" }],
    },
  }, { crlf: true });
  await writeReview({
    status: "needs-manual-review",
    score: 0.42,
    minScore: 0.85,
    focusCluster: { label: "AI 多窗口认知负荷" },
    issues: [
      { severity: "error", message: "正文漂移，需要重写。" },
      { severity: "warning", message: "hook 兑现不够快。" },
    ],
  });

  const first = await runImport();
  assert.equal(first.imported, "created");
  assert.equal(first.productionState, "candidate");
  assert.match(first.sourceHash, /^[a-f0-9]{64}$/u);
  assert.equal(first.sourceHash, sha256(normalizeHashInput(firstImportText)));

  const videos = await readJson("videos.json");
  assert.deepEqual(videos[0].shootingFormats, ["talking", "demo"]);
  videos[0].status = "filming";
  videos[0].statusHistory.push({ status: "filming", changedAt: "2026-07-01T09:00:00.000Z" });
  await writeDataJson("videos.json", videos);

  await writeImport({
    topicTitle: "AI窗口别开太多",
    videoTitle: "AI窗口别开太多",
    videoDescription: "修复后的简介",
    scriptMarkdown: "修复后的口播稿",
    thumbnailNote: "修复后的封面",
    notes: "修复后的备注",
    shootingFormats: ["talking"],
  });

  const second = await runImport();
  assert.equal(second.imported, "updated");
  assert.match(second.sourceHash, /^[a-f0-9]{64}$/u);
  assert.notEqual(second.sourceHash, first.sourceHash);

  const [updatedVideos, scripts] = await Promise.all([
    readJson("videos.json"),
    readJson("scripts.json"),
  ]);
  const scriptMarkdown = await readFile(path.join(tempDir, "scripts", `${scripts[0].id}.md`), "utf8");

  assert.equal(updatedVideos.length, 1);
  assert.equal(updatedVideos[0].status, "filming");
  assert.equal(updatedVideos[0].description, "第一版简介");
  assert.equal(updatedVideos[0].statusHistory.filter((item) => item.status === "topic").length, 1);
  assert.ok(updatedVideos[0].notes.includes(`Source: ${second.marker}`));
  assert.ok(updatedVideos[0].notes.includes(`Source-Hash: sha256:${second.sourceHash}`));
  assert.ok(updatedVideos[0].notes.includes("人工审稿参考:"));
  assert.ok(updatedVideos[0].notes.includes("[error] 正文漂移，需要重写。"));
  assert.ok(updatedVideos[0].notes.includes("创作者观点来源:"));
  assert.ok(updatedVideos[0].notes.includes("Builder A"));
  assert.ok(updatedVideos[0].notes.includes("creator-evidence-001"));
  assert.equal(scriptMarkdown, "第一版口播稿");
  assert.equal(second.scriptPreserved, true);
  assert.equal(second.protectedStatus, "filming");

  await writeImport({
    topicTitle: "待人工决定的稿件",
    videoTitle: "待人工决定的稿件",
    scriptMarkdown: "应该进入候选库存",
    shootingFormats: ["talking"],
    packetIdentity: { packetId: "packet-2026-07-04", packetVersion: 1, contentHash: "manual-hash" },
    productionDisposition: { status: "manual_decision", productionLayer: "candidate" },
  }, { date: "2026-07-04" });
  const manualDecision = await runImport("2026-07-04");
  assert.equal(manualDecision.imported, "created");
  assert.equal(manualDecision.productionState, "candidate");
  const manualVideo = (await readJson("videos.json")).find((item) => item.packetId === "packet-2026-07-04");
  assert.equal(manualVideo.status, "topic");

  const manualScript = (await readJson("scripts.json")).find((item) => item.id === manualVideo.scriptId);
  const manualScriptPath = path.join(tempDir, "scripts", `${manualScript.id}.md`);
  await writeFile(manualScriptPath, "这是我在 ContentFlow 里亲自修改的终稿，后续同步不能覆盖。", "utf8");
  await writeImport({
    topicTitle: "待人工决定的稿件（新同步版本）",
    videoTitle: "待人工决定的稿件（新同步版本）",
    scriptMarkdown: "Psychelog 后续同步的新版本，不应覆盖 ContentFlow 人工终稿。",
    shootingFormats: ["talking"],
    packetIdentity: { packetId: "packet-2026-07-04", packetVersion: 2, contentHash: "manual-hash-v2" },
    productionDisposition: { status: "manual_decision", productionLayer: "candidate" },
  }, { date: "2026-07-04" });
  const manualReimport = await runImport("2026-07-04");
  assert.equal(manualReimport.imported, "updated");
  assert.equal(manualReimport.scriptPreserved, true);
  assert.equal(manualReimport.previousManualScriptPreserved, true);
  assert.equal(await readFile(manualScriptPath, "utf8"), "这是我在 ContentFlow 里亲自修改的终稿，后续同步不能覆盖。");
  assert.equal((await readJson("videos.json")).find((item) => item.id === manualVideo.id).status, "topic");

  await writeImport({
    topicTitle: "我来改终稿的稿件",
    videoTitle: "我来改终稿的稿件",
    scriptMarkdown: "进入 ContentFlow 后由本人继续修改。",
    shootingFormats: ["talking"],
    packetIdentity: { packetId: "packet-2026-07-07", packetVersion: 1, contentHash: "needs-edit-hash" },
    productionDisposition: { status: "needs_edit", productionLayer: "candidate" },
  }, { date: "2026-07-07" });
  const needsEdit = await runImport("2026-07-07");
  assert.equal(needsEdit.imported, "created");
  assert.equal(needsEdit.productionState, "candidate");
  const needsEditVideo = (await readJson("videos.json")).find((item) => item.packetId === "packet-2026-07-07");
  assert.equal(needsEditVideo.status, "topic");

  await writeImport({
    topicTitle: "通过质量门的稿件",
    videoTitle: "通过质量门的稿件",
    videoDescription: "可以进入备拍库",
    scriptMarkdown: "通过质量门的口播稿",
    shootingFormats: ["talking"],
    packetIdentity: { packetId: "packet-2026-07-02", packetVersion: 1, contentHash: "ready-hash" },
    productionDisposition: { status: "auto_ready", productionLayer: "ready_reserve" },
    complianceStatus: "passed",
    complianceReview: {
      schemaVersion: "1.0",
      status: "passed",
      policy: { version: "cn-short-video-test-v1" },
      findings: [],
      platforms: { douyin: { status: "passed" } },
    },
  }, { date: "2026-07-02" });
  await writePortfolio({
    date: "2026-07-02",
    dailyFocus: {
      primary: {
        packetId: "packet-2026-07-02",
        contentFlowImportPath: "contentflow-import/2026-07-02.json",
      },
      backup: null,
    },
  });
  const ready = await runImport("2026-07-02");
  assert.equal(ready.imported, "created");
  const readyVideo = (await readJson("videos.json")).find((item) => item.packetId === "packet-2026-07-02");
  assert.equal(readyVideo.productionState, "candidate");
  assert.equal(ready.productionState, "candidate");
  assert.equal(readyVideo.qualityStatus, "auto_ready");
  assert.equal(readyVideo.packetVersion, 1);
  assert.equal(readyVideo.complianceStatus, "passed");
  assert.equal(readyVideo.complianceReport.policy.version, "cn-short-video-test-v1");

  await writeImport({
    topicTitle: "明确采用的今日稿件",
    videoTitle: "明确采用的今日稿件",
    videoDescription: "进入今日焦点",
    scriptMarkdown: "明确采用后的口播稿",
    shootingFormats: ["talking"],
    packetIdentity: { packetId: "packet-2026-07-03", packetVersion: 1, contentHash: "backup-hash" },
    productionDisposition: { status: "user_promoted", productionLayer: "daily_focus" },
  }, { date: "2026-07-03" });
  await writePortfolio({
    date: "2026-07-03",
    dailyFocus: {
      primary: { kind: "video", id: "existing-video" },
      backup: {
        packetId: "packet-2026-07-03",
        contentFlowImportPath: "contentflow-import/2026-07-03.json",
      },
    },
  });
  const promoted = await runImport("2026-07-03");
  const promotedVideo = (await readJson("videos.json")).find((item) => item.packetId === "packet-2026-07-03");
  assert.equal(promotedVideo.productionState, "daily_focus");
  assert.equal(promotedVideo.status, "review");
  assert.equal(promoted.productionState, "daily_focus");
  assert.equal((await readJson("videos.json")).filter((item) => item.productionState === "daily_focus").length, 1);

  const repeated = await runImport("2026-07-03");
  assert.equal(repeated.imported, "unchanged");
  assert.equal(repeated.idempotent, true);

  const confirmed = await readJson("videos.json");
  const locked = confirmed.find(item => item.id === promotedVideo.id);
  Object.assign(locked, { editorialStatus: "passed", complianceStatus: "blocked", updatedAt: "2026-07-03T10:00:00Z" });
  await writeDataJson("videos.json", confirmed);
  const revision = {
    topicTitle: "Revision", videoTitle: "Revision", scriptMarkdown: "Revised",
    shootingFormats: ["talking"],
    packetIdentity: { packetId: locked.packetId, packetVersion: 2, contentHash: "new" },
    productionDisposition: { status: "auto_ready", productionLayer: "candidate" },
  };
  await writeImport(revision, { date: "2026-07-03" });
  await runImport("2026-07-03");
  const after = (await readJson("videos.json")).find(item => item.id === locked.id);
  for (const field of ["status", "productionState", "qualityStatus", "editorialStatus", "complianceStatus", "updatedAt", "statusHistory"]) {
    assert.deepEqual(after[field], locked[field], field);
  }
  await writeImport({ ...revision, packetIdentity: { ...revision.packetIdentity, packetId: "next" },
    productionDisposition: { status: "user_promoted", productionLayer: "daily_focus" } }, { date: "2026-07-06" });
  await runImport("2026-07-06");
  assert.equal((await readJson("videos.json")).find(item => item.id === locked.id).productionState, "daily_focus");

  const videoCountBeforeIncomplete = (await readJson("videos.json")).length;
  await writeImport({
    contentFlowImport: {
      topicTitle: "Incomplete candidate",
      videoTitle: "Incomplete candidate",
      scriptMarkdown: "",
      shootingFormats: ["talking"],
      packetIdentity: { packetId: "packet-2026-07-05", packetVersion: 1, contentHash: "incomplete-hash" },
      productionDisposition: { status: "failed", productionLayer: "candidate" },
    },
  }, { date: "2026-07-05" });
  const incomplete = await runImport("2026-07-05");
  assert.equal(incomplete.skipped, true);
  assert.equal(incomplete.reason, "packet-incomplete");
  assert.equal(incomplete.intentionalSkip, true);
  assert.equal((await readJson("videos.json")).length, videoCountBeforeIncomplete);

  await writeImport({
    topicTitle: "Closed incomplete candidate",
    videoTitle: "Closed incomplete candidate",
    scriptMarkdown: "",
    productionDisposition: { status: "rejected", productionLayer: "candidate" },
  }, { date: "2026-07-06" });
  const closedIncomplete = await runImport("2026-07-06");
  assert.equal(closedIncomplete.skipped, true);
  assert.equal(closedIncomplete.reason, "packet-closed");
  assert.equal(closedIncomplete.dispositionStatus, "rejected");

  await writeImport({
    lifecycle: { status: "discarded" },
    topicTitle: "废弃选题",
    videoTitle: "废弃选题",
    scriptMarkdown: "不应该导入",
    shootingFormats: ["talking"],
  });
  const discarded = await runImport();
  assert.equal(discarded.skipped, true);
  assert.equal(discarded.reason, "packet-discarded");

  const legacy = {
    topicTitle: "历史演示", videoTitle: "历史演示", scriptMarkdown: "候选脚本",
    shootingFormats: ["screen-recording", "diagram", "demo"],
    productionDisposition: { status: "failed" }, complianceStatus: "manual-review",
  };
  await writeImport(legacy, { date: "2026-07-09", crlf: true });
  const result = await runImport("2026-07-09");
  const recovered = (await readJson("videos.json")).find(item => item.id === result.videoId);
  assert.equal(recovered.productionState, "candidate");
  assert.equal(recovered.complianceStatus, "manual-review");
  assert.deepEqual(recovered.shootingFormats, ["demo"]);
  assert.match(recovered.notes, /diagram/u);
  assert.equal((await runImport("2026-07-09")).idempotent, true);
  await writeImport({ ...legacy, shootingFormats: ["portrait", "future-shot"] }, { date: "2026-07-10" });
  const other = await runImport("2026-07-10");
  const extra = (await readJson("videos.json")).find(item => item.id === other.videoId);
  assert.deepEqual(extra.shootingFormats, ["portrait"]);
  assert.match(extra.notes, /future-shot/u);
  await writeImport({ ...legacy, shootingFormats: [{}] }, { date: "2026-07-11" });
  await assert.rejects(runImport("2026-07-11"), /shooting format/iu);

  console.log(JSON.stringify({
    ok: true,
    first,
    second,
    manualDecision,
    manualReimport,
    needsEdit,
    ready,
    promoted,
    repeated,
    incomplete,
    closedIncomplete,
    discarded,
    statusAfterReimport: updatedVideos[0].status,
  }, null, 2));
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

async function runImport(date = "2026-07-01") {
  const { stdout } = await execFileAsync(process.execPath, [
    scriptPath,
    "--date",
    date,
    "--vault",
    tempDir,
    "--data-dir",
    tempDir,
  ], {
    cwd: process.cwd(),
    windowsHide: true,
  });
  return JSON.parse(stdout);
}

async function writeImport(payload, options = {}) {
  await mkdir(inputDir, { recursive: true });
  const targetPath = path.join(inputDir, `${options.date || "2026-07-01"}.json`);
  const text = `${JSON.stringify(payload, null, 2)}\n`;
  await writeFile(targetPath, options.crlf ? text.replace(/\n/g, "\r\n") : text, "utf8");
  return text;
}

async function writeReview(payload) {
  await mkdir(reviewDir, { recursive: true });
  await writeFile(reviewPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

async function writePortfolio(payload) {
  await mkdir(stateDir, { recursive: true });
  await writeFile(path.join(stateDir, "content-portfolio-latest.json"), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

async function readJson(name) {
  return JSON.parse(await readFile(path.join(tempDir, name), "utf8"));
}

async function writeDataJson(name, value) {
  await writeFile(path.join(tempDir, name), `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function normalizeHashInput(value) {
  return String(value || "").replace(/^\uFEFF/u, "").replace(/\r\n/g, "\n");
}
