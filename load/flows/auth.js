import http from "k6/http";
import { BASE, PASSWORD, USER } from "../config.js";

export function login() {
  const response = http.post(
    `${BASE}/login`,
    { username: USER, password: PASSWORD },
    { redirects: 0, responseCallback: http.expectedStatuses(303) },
  );
  const session = response.cookies.session;
  if (response.status !== 303 || !session || !session[0]?.value) {
    throw new Error(`Не удалось войти в сервис. HTTP ${response.status}`);
  }
  return { session: session[0].value };
}
