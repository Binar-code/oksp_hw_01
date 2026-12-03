import { scenario } from "k6/execution";
import { Counter, Gauge, Rate } from "k6/metrics";
import { DURATION, LIMIT_MS, PROFILE, RATE } from "../config.js";
import { login } from "../flows/auth.js";
import { mixedOperation, operations, runOperation, summary } from "../scenarios/support.js";
import { stepSummary } from "../step-summary.js";

if (!["mixed", "summary"].includes(PROFILE)) {
  throw new Error("PROFILE: допустимы mixed и summary");
}
if (!Number.isSafeInteger(RATE) || RATE < 1) {
  throw new Error("RATE: укажите целое число запросов в секунду от 1");
}
if (!/^[1-9][0-9]*s$/.test(DURATION)) {
  throw new Error("DURATION: укажите длительность в целых секундах, например 30s");
}

const seconds = Number(DURATION.slice(0, -1));
const contractFailures = new Rate("contract_failures");
const completedInWindow = new Counter("completed_in_window");
const expectedConflicts = new Counter("expected_conflicts");
const loadStart = new Gauge("load_start_ms");
const responseEnd = new Gauge("response_end_ms");
const operationCounts = Object.fromEntries(
  operations.map(({ name }) => [name, new Counter(`operations_${name}`)]),
);

export const options = {
  scenarios: {
    [PROFILE]: {
      executor: "constant-arrival-rate",
      rate: RATE,
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: Math.max(20, RATE * 4),
      maxVUs: Math.max(100, RATE * 20),
    },
  },
  summaryTrendStats: ["med", "p(95)", "max"],
  thresholds: {
    "http_req_duration{phase:load}": [`p(95)<${LIMIT_MS}`],
    "http_req_failed{phase:load}": ["rate<0.01"],
    "http_reqs{phase:load}": ["count>0"],
    contract_failures: ["rate<0.01"],
  },
};

export function setup() {
  return login();
}

export default function (data) {
  const iteration = scenario.iterationInTest;
  const operation = PROFILE === "summary" ? summary : mixedOperation(iteration);
  if (iteration === 0) {
    loadStart.add(scenario.startTime);
  }
  const { passed, rejected } = runOperation(operation, iteration, data, true);
  const endedAt = Date.now();
  responseEnd.add(endedAt);
  completedInWindow.add(endedAt < scenario.startTime + seconds * 1000 ? 1 : 0);
  expectedConflicts.add(rejected ? 1 : 0);
  contractFailures.add(!passed);
  operationCounts[operation.name].add(1);
}

export function handleSummary(data) {
  return stepSummary(data, PROFILE, RATE, seconds);
}
