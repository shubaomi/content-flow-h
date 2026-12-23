import crypto from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  productionStateForVideoStatus,
  productionStateForDisposition,
  resolvePortfolioProductionState,
  summarizeProductionWip,
  videoStatusForProductionState,
} from "./lib/production-state.mjs";
import { validateVaultRuntimeContract } from "./lib/runtime-contract-validation.mjs";

const VALID_SHOOTING_FORMATS = new Set(["landscape", "portrait", "talking", "demo", "talking_demo"]);
const IMPORT_RESETTABLE_STATUSES = new Set(["topic", "scripting", "review"]);
const PROTECTED_USER_WORK_STATUSES = new Set(["filming", "editing", "published", "archived"]);
const CLOSED_DISPOSITION_STATUSES = new Set(["rejected", "skipped", "discarded"]);

const args = parseArgs(process.argv.slice(2));
const date = args.date || todayId();
const vaultDir = args.vault || process.env.HONGRUN_CONTENT_VAULT_DIR;
const dataDir = args.dataDir || process.env.CONTENTFLOW_DATA_DIR;

if (!dataDir) {
  throw new Error("Missing CONTENTFLOW_DATA_DIR or --data-dir");
}
if (!vaultDir && !args.input) {
  throw new Error("Missing HONGRUN_CONTENT_VAULT_DIR or --input");
}

const inputPath = args.input
  ? path.resolve(args.input)
  : path.join(vaultDir, "contentflow-import", `${date}.json`);
const importRelativePath = args.input
  ? path.relative(vaultDir || process.cwd(), inputPath).replaceAll(path.sep, "/")
  : `contentflow-import/${date}.json`;
const inputText = await readFile(inputPath, "utf8");
const sourceHash = sha256(normalizeHashInput(inputText));
let inputJson = parseJsonText(inputText);
if (isDiscardedImport(inputJson)) {
  console.log(JSON.stringify({
    ok: true,
    date,
    inputPath,
    dataDir,
    skipped: true,
    reason: "packet-discarded",
  }, null, 2));
  process.exit(0);
}
const productionGate = readProductionGate(inputJson);
if (productionGate.closed) {
  console.log(JSON.stringify({
    ok: true,
    date,
    inputPath,
    dataDir,
    skipped: true,
    intentionalSkip: true,
    productionReady: false,
    reason: "packet-closed",
    dispositionStatus: productionGate.status,
    productionLayer: productionGate.productionLayer,
  }, null, 2));
  process.exit(0);
}
if (!hasImportableScript(inputJson)) {
  console.log(JSON.stringify({
    ok: true,
    date,
    inputPath,
    dataDir,
    skipped: true,
    intentionalSkip: true,
    productionReady: false,
    reason: "packet-incomplete",
    dispositionStatus: productionGate.status,
    productionLayer: productionGate.productionLayer,
  }, null, 2));
  process.exit(0);
}
if (vaultDir) {
  const source = readRecord(inputJson);
  const rawPayload = readRecord(source.contentFlowImport ?? source);
  const validatedPayload = await validateVaultRuntimeContract(
    path.join(vaultDir, "contracts", "runtime-contracts.json"),
    "contentFlowImport",
    rawPayload,
    { allowVersionlessLegacyWithoutManifest: true },
  );
  inputJson = source.contentFlowImport
    ? { ...source, contentFlowImport: validatedPayload }
    : validatedPayload;
}
const payload = parseContentFlowImport(inputJson);
const packetReview = vaultDir ? await readJson(path.join(vaultDir, "packet-reviews", `${date}.json`), null) : null;
const contentPortfolio = vaultDir ? await readJson(path.join(vaultDir, "state", "content-portfolio-latest.json"), null) : null;
const portfolioProductionState = resolvePortfolioProductionState({
  portfolio: contentPortfolio,
  date,
  payload,
  importRelativePath,
});
payload.notes = appendPacketReviewNote(payload.notes, packetReview);
const result = await importPacket({
  dataDir,
  payload,
  packetReview,
  importRelativePath,
  sourceHash,
  portfolioProductionState,
  productionGate,
});

console.log(JSON.stringify({
  ok: true,
  date,
  inputPath,
  dataDir,
  ...result,
}, null, 2));

async function importPacket({ dataDir, payload, packetReview, importRelativePath, sourceHash, portfolioProductionState, productionGate }) {
  const timestamp = new Date().toISOString();
  const importMarker = `vault-import:${importRelativePath}`;
  const topicsPath = path.join(dataDir, "topics.json");
  const videosPath = path.join(dataDir, "videos.json");
  const scriptsPath = path.join(dataDir, "scripts.json");

  const topics = await readJson(topicsPath, []);
  const videos = await readJson(videosPath, []);
  const scripts = await readJson(scriptsPath, []);

  let video = payload.packetIdentity?.packetId
    ? videos.find((item) => item.packetId === payload.packetIdentity.packetId)
    : null;
  video = video || videos.find((item) => String(item.notes || "").includes(importMarker));
  if (!video && !payload.packetIdentity) {
    video = videos.find((item) => normalizeTitle(item.title) === normalizeTitle(payload.videoTitle));
  }
  const isNewVideo = !video;
  if (video && importedSourceHash(video) === sourceHash) {
    return {
      imported: "unchanged",
      topicId: video.topicId,
      videoId: video.id,
      scriptId: video.scriptId,
      marker: importMarker,
      sourceHash,
      productionReady: productionGate.status === "user_promoted",
      dispositionStatus: productionGate.status,
      productionState: video.productionState,
      scriptPreserved: true,
      idempotent: true,
    };
  }

  const desiredProductionState = productionStateForDisposition(productionGate.status);
  const desiredStatus = videoStatusForProductionState(desiredProductionState);

  if (!video) {
    video = {
      id: genId("vid"),
      title: payload.videoTitle,
      status: desiredStatus,
      tagIds: [],
      shootingFormats: payload.shootingFormats,
      statusHistory: [{ status: desiredStatus, changedAt: timestamp }],
      platforms: [],
      thumbnailNote: payload.thumbnailNote,
      description: payload.videoDescription,
      notes: appendImportMarker(payload.notes, importMarker, sourceHash),
      ...videoPacketMetadata(payload, packetReview, desiredProductionState),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    videos.push(video);
  }

  let topic = video.topicId ? topics.find((item) => item.id === video.topicId) : null;
  if (!topic) {
    topic = topics.find((item) => normalizeTitle(item.title) === normalizeTitle(payload.topicTitle));
  }
  if (!topic) {
    topic = {
      id: genId("topic"),
      title: payload.topicTitle,
      description: payload.videoDescription,
      status: desiredProductionState === "candidate" ? "inspiration" : "in_progress",
      tagIds: [],
      inspiration: appendImportMarker(payload.notes, importMarker, sourceHash),
      linkedVideoId: video.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    topics.push(topic);
  }

  let script = video.scriptId ? scripts.find((item) => item.id === video.scriptId) : null;
  if (!script) {
    script = scripts.find((item) => item.videoId === video.id);
  }
  if (!script) {
    script = {
      id: genId("script"),
      videoId: video.id,
      topicId: topic.id,
      title: payload.videoTitle,
      wordCount: 0,
      estimatedDuration: 0,
      tagIds: [],
      version: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    scripts.push(script);
  }

  const wordCount = payload.scriptMarkdown.replace(/\s+/g, "").length;
  const nextStatus = isNewVideo || IMPORT_RESETTABLE_STATUSES.has(video.status) ? desiredStatus : video.status || desiredStatus;
  const statusChanged = video.status !== nextStatus;
  const currentScriptPath = path.join(dataDir, "scripts", `${script.id}.md`);
  const currentScript = isNewVideo ? "" : await readText(currentScriptPath, "");
  const currentScriptHash = currentScript ? sha256(normalizeHashInput(currentScript)) : "";
  const importedScriptHash = String(video.importedScriptHash || "").replace(/^sha256:/u, "");
  const hasManualScriptChanges = Boolean(currentScriptHash && importedScriptHash && currentScriptHash !== importedScriptHash);
  const protectUserWork = !isNewVideo && (
    PROTECTED_USER_WORK_STATUSES.has(video.status) || hasManualScriptChanges
  );

  if (!protectUserWork) {
    topic.title = payload.topicTitle;
    topic.description = payload.videoDescription;
  }
  topic.status = topic.status === "done"
    ? topic.status
    : desiredProductionState === "candidate" ? "inspiration" : "in_progress";
  topic.inspiration = appendImportMarker(protectUserWork ? topic.inspiration : payload.notes, importMarker, sourceHash);
  topic.linkedVideoId = video.id;
  topic.updatedAt = timestamp;

  if (!protectUserWork) {
    video.title = payload.videoTitle;
    video.shootingFormats = payload.shootingFormats;
    video.thumbnailNote = payload.thumbnailNote;
    video.description = payload.videoDescription;
  }
  video.status = nextStatus;
  video.topicId = topic.id;
  video.scriptId = script.id;
  video.notes = appendImportMarker(protectUserWork ? video.notes : payload.notes, importMarker, sourceHash);
  Object.assign(video, videoPacketMetadata(payload, packetReview, desiredProductionState));
  video.productionState = productionStateForVideoStatus(video.status, video.productionState);
  video.importedScriptHash = `sha256:${sha256(normalizeHashInput(payload.scriptMarkdown))}`;
  video.updatedAt = timestamp;
  if (statusChanged) {
    video.statusHistory = [...(video.statusHistory || []), { status: nextStatus, changedAt: timestamp }];
  }

  script.videoId = video.id;
  script.topicId = topic.id;
  if (!protectUserWork) {
    script.title = payload.videoTitle;
    script.wordCount = wordCount;
    script.estimatedDuration = Math.round(wordCount / 3.5);
    script.updatedAt = timestamp;
    if (!isNewVideo) script.version = Math.max(Number(script.version) || 1, 1) + 1;
  }

  await mkdir(path.join(dataDir, "scripts"), { recursive: true });
  if (!protectUserWork) {
    if (currentScript && currentScript !== payload.scriptMarkdown) {
      await preserveScriptVersion({
        dataDir,
        script,
        content: currentScript,
        source: hasManualScriptChanges ? "manual" : "import",
        timestamp,
      });
    }
    await writeFile(currentScriptPath, payload.scriptMarkdown, "utf8");
  }

  if (desiredProductionState === "daily_focus") {
    demotePreviousDailyFocus(videos, video.id, timestamp);
  }
  await writeJson(topicsPath, topics);
  await writeJson(videosPath, videos);
  await writeJson(scriptsPath, scripts);

  return {
    imported: isNewVideo ? "created" : "updated",
    topicId: topic.id,
    videoId: video.id,
    scriptId: script.id,
    marker: importMarker,
    sourceHash,
    productionReady: productionGate.status === "user_promoted",
    dispositionStatus: payload.productionDisposition?.status || "legacy",
    productionState: video.productionState,
    scriptPreserved: protectUserWork,
    previousManualScriptPreserved: hasManualScriptChanges,
    protectedStatus: protectUserWork ? video.status : undefined,
    wip: summarizeProductionWip(videos),
  };
}

function parseContentFlowImport(input) {
  const source = readRecord(input);
  const payload = readRecord(source.contentFlowImport ?? source);
  const commercialIntent = readCommercialIntent(payload.commercialIntent ?? source.commercialIntent);
  const viewpointSource = readViewpointSource(payload.viewpointSource ?? source.viewpointSource);
  const { formats, note } = readShootingFormats(payload.shootingFormats);
  const notes = [readOptionalString(payload, "notes"), note].filter(Boolean).join("\n");
  return {
    topicTitle: readRequiredString(payload, "topicTitle"),
    videoTitle: readRequiredString(payload, "videoTitle"),
    videoDescription: readOptionalString(payload, "videoDescription"),
    scriptMarkdown: readRequiredString(payload, "scriptMarkdown"),
    thumbnailNote: readOptionalString(payload, "thumbnailNote"),
    notes: appendViewpointSourceNote(
      appendCommercialIntentNote(notes, commercialIntent),
      viewpointSource,
    ),
    shootingFormats: formats,
    commercialIntent,
    packetIdentity: readPacketIdentity(payload.packetIdentity ?? source.identity ?? source.packetIdentity),
    productionDisposition: readProductionDisposition(payload.productionDisposition ?? source.productionDisposition),
    complianceStatus: readStringValue(payload.complianceStatus ?? source.complianceStatus),
    complianceReview: readComplianceReview(payload.complianceReview ?? source.complianceReview),
  };
}

function readViewpointSource(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value.source && typeof value.source === "object" && !Array.isArray(value.source) ? value.source : {};
  const position = value.hongrunPosition && typeof value.hongrunPosition === "object" && !Array.isArray(value.hongrunPosition)
    ? value.hongrunPosition
    : {};
  const creatorName = readStringValue(source.creatorName);
  const url = readStringValue(source.url);
  if (!creatorName && !url) return null;
  return {
    creatorName,
    platform: readStringValue(source.platform),
    url,
    originalThesis: readStringValue(value.originalThesis),
    hongrunPosition: readStringValue(position.statement),
    evidenceIds: (Array.isArray(value.evidenceClaims) ? value.evidenceClaims : [])
      .map((item) => readStringValue(item?.id))
      .filter(Boolean)
      .slice(0, 4),
  };
}

function readProductionGate(input) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const payload = source.contentFlowImport && typeof source.contentFlowImport === "object" && !Array.isArray(source.contentFlowImport)
    ? source.contentFlowImport
    : source;
  const disposition = payload.productionDisposition && typeof payload.productionDisposition === "object" && !Array.isArray(payload.productionDisposition)
    ? payload.productionDisposition
    : source.productionDisposition && typeof source.productionDisposition === "object" && !Array.isArray(source.productionDisposition)
      ? source.productionDisposition
      : null;
  if (!disposition) return { closed: false, status: "legacy", productionLayer: "candidate" };
  const status = readStringValue(disposition.status);
  return {
    closed: CLOSED_DISPOSITION_STATUSES.has(status),
    status: status || "invalid",
    productionLayer: readStringValue(disposition.productionLayer),
  };
}

function hasImportableScript(input) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const payload = source.contentFlowImport && typeof source.contentFlowImport === "object" && !Array.isArray(source.contentFlowImport)
    ? source.contentFlowImport
    : source;
  return Boolean(readStringValue(payload.scriptMarkdown));
}

function readPacketIdentity(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const packetId = readStringValue(value.packetId);
  const packetVersion = Number(value.packetVersion ?? value.version);
  if (!packetId || !Number.isInteger(packetVersion) || packetVersion < 1) return null;
  return {
    packetId,
    packetVersion,
    contentHash: readStringValue(value.contentHash),
  };
}

function readProductionDisposition(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const status = readStringValue(value.status);
  if (!status) return null;
  return {
    status,
    productionLayer: readStringValue(value.productionLayer),
    reason: readStringValue(value.reason),
    decidedBy: readStringValue(value.decidedBy),
    decidedAt: readStringValue(value.decidedAt),
  };
}

function readComplianceReview(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const status = readStringValue(value.status);
  if (!status) return null;
  return JSON.parse(JSON.stringify(value));
}

function videoPacketMetadata(payload, packetReview, portfolioProductionState) {
  const metadata = {};
  const identity = payload.packetIdentity;
  const disposition = payload.productionDisposition;
  if (identity?.packetId) metadata.packetId = identity.packetId;
  if (identity?.packetVersion) metadata.packetVersion = identity.packetVersion;
  if (identity?.contentHash) metadata.packetContentHash = identity.contentHash;
  if (disposition?.status) metadata.qualityStatus = disposition.status;
  if (portfolioProductionState || disposition?.productionLayer) {
    metadata.productionState = portfolioProductionState || disposition.productionLayer;
  }
  if (packetReview?.status) metadata.editorialStatus = String(packetReview.status);
  if (Number.isFinite(Number(packetReview?.score))) metadata.editorialScore = Number(packetReview.score);
  if (payload.complianceStatus || payload.complianceReview?.status) {
    metadata.complianceStatus = payload.complianceStatus || payload.complianceReview.status;
  }
  if (payload.complianceReview) metadata.complianceReport = payload.complianceReview;
  return metadata;
}

function importedSourceHash(video) {
  const match = String(video?.notes || "").match(/Source-Hash: sha256:([a-f0-9]{64})/u);
  return match?.[1] || "";
}

function demotePreviousDailyFocus(videos, currentVideoId, timestamp) {
  for (const item of videos) {
    if (item.id === currentVideoId || item.productionState !== "daily_focus") continue;
    if (PROTECTED_USER_WORK_STATUSES.has(item.status)) continue;
    item.productionState = "ready_reserve";
    item.updatedAt = timestamp;
  }
}

async function preserveScriptVersion({ dataDir, script, content, source, timestamp }) {
  const historyDir = path.join(dataDir, "scripts", "history");
  await mkdir(historyDir, { recursive: true });
  const version = Math.max(Number(script.version) || 1, 1);
  const suffix = String(timestamp).replace(/[:.]/g, "-");
  const filename = `${script.id}-v${version}-${source}-${suffix}.md`;
  await writeFile(path.join(historyDir, filename), content, "utf8");
}

function isDiscardedImport(input) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const payload = source.contentFlowImport && typeof source.contentFlowImport === "object" && !Array.isArray(source.contentFlowImport)
    ? source.contentFlowImport
    : {};
  return source.lifecycle?.status === "discarded"
    || source.archive?.status === "discarded"
    || payload.lifecycle?.status === "discarded"
    || payload.archive?.status === "discarded";
}

function readRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Import content must be a JSON object");
  }
  return value;
}

function readRequiredString(record, key) {
  const value = record[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing required field: ${key}`);
  }
  return value.trim();
}

function readOptionalString(record, key) {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readCommercialIntent(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const intent = {
    stage: readStringValue(value.stage),
    targetAudience: readStringValue(value.targetAudience),
    audiencePain: readStringValue(value.audiencePain),
    businessHypothesis: readStringValue(value.businessHypothesis),
    cta: readStringValue(value.cta),
    relatedOffer: readStringValue(value.relatedOffer),
  };
  return Object.values(intent).some(Boolean) ? intent : null;
}

function readStringValue(value) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function appendCommercialIntentNote(notes, intent) {
  const text = String(notes || "").trim();
  if (!intent || text.includes("商业意图:")) return text || undefined;
  const block = [
    "商业意图:",
    intent.stage ? `- 阶段: ${intent.stage}` : "",
    intent.targetAudience ? `- 目标人群: ${intent.targetAudience}` : "",
    intent.audiencePain ? `- 痛点: ${intent.audiencePain}` : "",
    intent.businessHypothesis ? `- 假设: ${intent.businessHypothesis}` : "",
    intent.cta ? `- CTA: ${intent.cta}` : "",
    intent.relatedOffer ? `- 关联产品/服务: ${intent.relatedOffer}` : "",
  ].filter(Boolean).join("\n");
  return [text, block].filter(Boolean).join("\n\n");
}

function appendViewpointSourceNote(notes, viewpoint) {
  const text = String(notes || "").trim();
  if (!viewpoint || text.includes("创作者观点来源:")) return text || undefined;
  const block = [
    "创作者观点来源:",
    viewpoint.creatorName ? `- 创作者: ${viewpoint.creatorName}` : "",
    viewpoint.platform ? `- 平台: ${viewpoint.platform}` : "",
    viewpoint.url ? `- 原链接: ${viewpoint.url}` : "",
    viewpoint.originalThesis ? `- 原观点: ${viewpoint.originalThesis}` : "",
    viewpoint.hongrunPosition ? `- 洪润回应: ${viewpoint.hongrunPosition}` : "",
    viewpoint.evidenceIds.length > 0 ? `- 证据 ID: ${viewpoint.evidenceIds.join(", ")}` : "",
    "- 使用边界: 必须署名；不得复制原文结构、模仿原作者语气或冒用原作者经历。",
  ].filter(Boolean).join("\n");
  return [text, block].filter(Boolean).join("\n\n");
}

function appendPacketReviewNote(notes, review) {
  const text = String(notes || "").trim();
  if (!review || typeof review !== "object" || Array.isArray(review) || text.includes("人工审稿参考:")) {
    return text || undefined;
  }

  const issues = Array.isArray(review.issues) ? review.issues : [];
  const block = [
    "人工审稿参考:",
    review.status ? `- 状态: ${review.status}` : "",
    Number.isFinite(Number(review.score)) ? `- 分数: ${review.score}${Number.isFinite(Number(review.minScore)) ? ` / 最低 ${review.minScore}` : ""}` : "",
    review.focusCluster?.label ? `- 主题簇: ${review.focusCluster.label}` : "",
    review.summary ? `- 结论: ${review.summary}` : "",
    issues.length > 0 ? "- 问题线索:" : "",
    ...issues.slice(0, 8).map((issue) => {
      const severity = issue?.severity || "info";
      const message = issue?.message || issue?.code || "";
      return message ? `- [${severity}] ${message}` : "";
    }),
  ].filter(Boolean).join("\n");

  return [text, block].filter(Boolean).join("\n\n") || undefined;
}

function readShootingFormats(value = []) {
  if (!Array.isArray(value)) throw new Error("shootingFormats must be an array");
  const formats = new Set();
  const hints = new Set();
  for (const item of value) {
    if (typeof item !== "string" || !/^[\w-]{1,64}$/u.test(item)) {
      throw new Error("Invalid shooting format");
    }
    if (VALID_SHOOTING_FORMATS.has(item)) {
      formats.add(item);
    } else {
      if (["screen-recording", "screen-capture", "whiteboard-overlay"].includes(item)) formats.add("demo");
      hints.add(item);
    }
  }
  return {
    formats: formats.size ? [...formats] : ["talking"],
    note: hints.size ? "原始画面提示（请核对） " + [...hints].join("、") : "",
  };
}

async function readJson(filePath, fallback) {
  try {
    return parseJsonText(await readFile(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

async function readText(filePath, fallback) {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return fallback;
  }
}

function parseJsonText(text) {
  return JSON.parse(stripBom(text));
}

function stripBom(text) {
  return String(text || "").replace(/^\uFEFF/, "");
}

async function writeJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function appendImportMarker(notes, marker, sourceHash) {
  const text = String(notes || "").trim();
  const lines = text
    .split(/\r?\n/u)
    .filter((line) => !line.startsWith("Source: vault-import:") && !line.startsWith("Source-Hash: sha256:"));
  return [
    lines.join("\n").trim(),
    `Source: ${marker}`,
    sourceHash ? `Source-Hash: sha256:${sourceHash}` : "",
  ].filter(Boolean).join("\n\n");
}

function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function normalizeHashInput(value) {
  return stripBom(value).replace(/\r\n/g, "\n");
}

function normalizeTitle(value) {
  return String(value || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function genId(prefix) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;
}

function todayId() {
  return new Date().toISOString().slice(0, 10);
}

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === "--date") parsed.date = values[++index];
    else if (value === "--vault") parsed.vault = values[++index];
    else if (value === "--data-dir") parsed.dataDir = values[++index];
    else if (value === "--input") parsed.input = values[++index];
  }
  return parsed;
}
