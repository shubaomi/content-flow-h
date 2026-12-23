const IN_PRODUCTION_STATUSES = new Set(["filming", "editing"]);
const CLOSED_STATUSES = new Set(["published", "archived"]);
const ACTIVE_PRODUCTION_STATES = new Set(["daily_focus", "in_production"]);

export function resolvePortfolioProductionState({ portfolio, date, payload, importRelativePath }) {
  if (!portfolio || String(portfolio.date || "") !== String(date || "")) return "";

  const matchesPacket = (item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    if (payload?.packetIdentity?.packetId && item.packetId === payload.packetIdentity.packetId) return true;
    return normalizeVaultPath(item.contentFlowImportPath) === normalizeVaultPath(importRelativePath);
  };

  if (matchesPacket(portfolio.dailyFocus?.primary)) return "daily_focus";
  if (matchesPacket(portfolio.dailyFocus?.backup)) return "ready_reserve";
  return "";
}

export function productionStateForVideoStatus(status, currentState = "") {
  if (IN_PRODUCTION_STATUSES.has(status)) return "in_production";
  if (CLOSED_STATUSES.has(status)) return "closed";
  return currentState;
}

export function productionStateForDisposition(dispositionStatus) {
  if (dispositionStatus === "user_promoted") return "daily_focus";
  if (["rejected", "skipped", "discarded"].includes(dispositionStatus)) return "closed";
  return "candidate";
}

export function videoStatusForProductionState(productionState) {
  if (productionState === "candidate") return "topic";
  if (productionState === "closed") return "archived";
  return "review";
}

export function summarizeProductionWip(videos, maxInProduction = 2) {
  const rows = Array.isArray(videos) ? videos.filter(Boolean) : [];
  const unique = new Map(rows.map(video => [video.id || video, video]));
  const inProductionCount = [...unique.values()].filter(video =>
    !CLOSED_STATUSES.has(video.status) && video.productionState !== "closed"
    && (IN_PRODUCTION_STATUSES.has(video.status) || ACTIVE_PRODUCTION_STATES.has(video.productionState))
  ).length;

  return {
    inProductionCount,
    maxInProduction,
    overLimit: inProductionCount > maxInProduction,
  };
}

function normalizeVaultPath(value) {
  return String(value || "").trim().replaceAll("\\", "/").replace(/^\.\//u, "");
}
