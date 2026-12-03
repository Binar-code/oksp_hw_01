import { check } from "k6";
import http from "k6/http";
import { BASE } from "../config.js";

const ticketCount = 50000;
const categoryCount = 10;

export const summary = {
  name: "summary",
  weight: 2,
  method: "GET",
  status: 200,
  marker: "Сводка по заявкам",
  request: () => ["/summary"],
};

export const operations = [
  {
    name: "list",
    weight: 35,
    method: "GET",
    status: 200,
    marker: "Создать заявку",
    request(iteration) {
      const page = 1 + iteration % 5;
      const filter = ["", "&status=new", "&status=in_progress"][iteration % 3];
      return [`/?page=${page}${filter}`];
    },
  },
  {
    name: "detail",
    weight: 30,
    method: "GET",
    status: 200,
    marker: "Переписка",
    request: (_, ticketId) => [`/tickets/${ticketId}`],
  },
  {
    name: "comment",
    weight: 15,
    method: "POST",
    status: 201,
    request: (_, ticketId) => [
      `/api/tickets/${ticketId}/comments`,
      { body: "Комментарий ДЗ 2" },
    ],
  },
  {
    name: "status",
    weight: 10,
    method: "PATCH",
    status: 200,
    rejection: 409,
    request(iteration) {
      const close = iteration % 2;
      const ticketId = 3 * (Math.floor(iteration / 2) % Math.floor(ticketCount / 3)) + 1 + close;
      const status = close ? "closed" : "in_progress";
      return [`/api/tickets/${ticketId}/status`, { status }];
    },
  },
  {
    name: "create",
    weight: 8,
    method: "POST",
    status: 201,
    request: (iteration) => [
      "/api/tickets",
      {
        title: `Заявка ДЗ 2 №${iteration + 1}`,
        body: "Описание заявки ДЗ 2",
        category_id: 1 + iteration % categoryCount,
      },
    ],
  },
  summary,
];

export function mixedOperation(iteration) {
  let slot = (iteration * 37) % 100;
  for (const operation of operations) {
    if (slot < operation.weight) {
      return operation;
    }
    slot -= operation.weight;
  }
  throw new Error("Сумма весов профиля должна быть равна 100");
}

export function runOperation(operation, iteration, data, allowRejection) {
  const ticketId = (iteration * 7919) % ticketCount + 1;
  const [path, body] = operation.request(iteration, ticketId);
  const statuses = [operation.status];
  if (allowRejection && operation.rejection) {
    statuses.push(operation.rejection);
  }
  const response = http.request(
    operation.method,
    BASE + path,
    body ? JSON.stringify(body) : null,
    {
      cookies: { session: data.session },
      headers: body ? { "Content-Type": "application/json" } : {},
      redirects: 0,
      timeout: "30s",
      tags: { phase: "load", operation: operation.name, name: operation.name },
      responseCallback: http.expectedStatuses(...statuses),
    },
  );
  const passed = check(response, {
    [`${operation.name}: ответ по контракту`]: (result) =>
      statuses.includes(result.status) &&
      (!operation.marker || result.body?.includes(operation.marker)) &&
      (result.status !== operation.rejection ||
        result.body?.includes("Недопустимый переход статуса")),
  });
  return {
    passed,
    rejected: passed && response.status === operation.rejection,
    status: response.status,
  };
}
