import assert from "node:assert/strict";
import {
  productionStateForDisposition,
  productionStateForVideoStatus,
  resolvePortfolioProductionState,
  summarizeProductionWip,
} from "./lib/production-state.mjs";

const date = "2026-07-10";
const packetId = "packet-2026-07-10-v1";
const portfolio = {
  date,
  dailyFocus: {
    primary: {
      packetId,
      contentFlowImportPath: "contentflow-import/2026-07-10.json",
    },
    backup: {
      packetId: "packet-backup-v1",
      contentFlowImportPath: "contentflow-import\\2026-07-09.json",
    },
  },
};

assert.equal(resolvePortfolioProductionState({
  portfolio,
  date,
  payload: { packetIdentity: { packetId } },
  importRelativePath: "contentflow-import/2026-07-10.json",
}), "daily_focus");

assert.equal(resolvePortfolioProductionState({
  portfolio,
  date,
  payload: {},
  importRelativePath: "./contentflow-import/2026-07-09.json",
}), "ready_reserve");

assert.equal(resolvePortfolioProductionState({
  portfolio,
  date: "2026-07-11",
  payload: { packetIdentity: { packetId } },
  importRelativePath: "contentflow-import/2026-07-10.json",
}), "");

assert.equal(productionStateForVideoStatus("filming", "daily_focus"), "in_production");
assert.equal(productionStateForVideoStatus("editing", "ready_reserve"), "in_production");
assert.equal(productionStateForVideoStatus("published", "daily_focus"), "closed");
assert.equal(productionStateForVideoStatus("archived", "ready_reserve"), "closed");
assert.equal(productionStateForVideoStatus("review", "daily_focus"), "daily_focus");
assert.equal(productionStateForDisposition("user_promoted"), "daily_focus");
assert.equal(productionStateForDisposition("auto_ready"), "candidate");
assert.equal(productionStateForDisposition("manual_decision"), "candidate");
assert.equal(productionStateForDisposition("skipped"), "closed");

assert.deepEqual(summarizeProductionWip([
  { status: "filming" },
  { status: "editing" },
  { status: "review" },
]), {
  inProductionCount: 2,
  maxInProduction: 2,
  overLimit: false,
});

assert.deepEqual(summarizeProductionWip([
  { status: "review", productionState: "daily_focus" },
  { status: "topic", productionState: "candidate" },
]), {
  inProductionCount: 1,
  maxInProduction: 2,
  overLimit: false,
});

assert.deepEqual(summarizeProductionWip([
  { status: "filming" },
  { status: "editing" },
  { status: "filming" },
]), {
  inProductionCount: 3,
  maxInProduction: 2,
  overLimit: true,
});

assert.equal(summarizeProductionWip([
  { id: "same", status: "filming", productionState: "daily_focus" },
  { id: "same", status: "filming" },
  { id: "done", status: "published", productionState: "daily_focus" },
  { id: "closed", status: "editing", productionState: "closed" },
]).inProductionCount, 1);

console.log("ContentFlow production state tests passed.");
