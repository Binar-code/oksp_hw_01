import { login } from "../flows/auth.js";
import { operations, runOperation } from "../scenarios/support.js";

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ["rate==1"] },
};

export function setup() {
  return login();
}

export default function (data) {
  operations.forEach((operation, iteration) => {
    const { passed, status } = runOperation(operation, iteration, data, false);
    if (!passed) {
      console.warn(`${operation.name}: HTTP ${status}`);
    }
  });
}
