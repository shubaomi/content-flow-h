const IN_PRODUCTION_STATUSES = new Set(["filming", "editing"]);
const CLOSED_STATUSES = new Set(["published", "archived"]);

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

export function summarizeProductionWip(videos, maxInProduction = 2) {
  const inProductionCount = Array.isArray(videos)
    ? videos.filter((video) => IN_PRODUCTION_STATUSES.has(video?.status)).length
    : 0;

  return {
    inProductionCount,
    maxInProduction,
    overLimit: inProductionCount > maxInProduction,
  };
}

function normalizeVaultPath(value) {
  return String(value || "").trim().replaceAll("\\", "/").replace(/^\.\//u, "");
}
