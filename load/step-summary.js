function values(data, metric) {
  return data.metrics[metric]?.values || {};
}

export function stepSummary(data, profile, rate, seconds) {
  const latency = values(data, "http_req_duration{phase:load}");
  const unexpected = values(data, "contract_failures").rate;
  const failedHttp = values(data, "http_req_failed{phase:load}").rate;
  const completed = values(data, "iterations").count || 0;
  const loadStart = values(data, "load_start_ms").value;
  const lastResponse = values(data, "response_end_ms").max;
  const tail = Math.max(0, lastResponse - loadStart - seconds * 1000) / 1000;
  const counts = Object.fromEntries(
    Object.keys(data.metrics)
      .filter((name) => name.startsWith("operations_"))
      .map((name) => [name.slice("operations_".length), values(data, name).count]),
  );
  const passed = completed > 0 && Object.values(data.metrics).every(
    ({ thresholds }) => Object.values(thresholds || {}).every(({ ok }) => ok),
  );
  const summary = {
    profile, rate, seconds,
    p50_ms: latency.med,
    p95_ms: latency["p(95)"],
    max_ms: latency.max,
    unexpected_pct: unexpected * 100,
    http_failed_pct: failedHttp * 100,
    dropped_iterations: values(data, "dropped_iterations").count || 0,
    actual_rps: (values(data, "completed_in_window").count || 0) / seconds,
    completed,
    tail_s: tail,
    expected_conflicts: values(data, "expected_conflicts").count || 0,
    counts,
    passed,
    started_at_ms: loadStart,
    last_response_at_ms: lastResponse,
  };
  const format = (number) => Number.isFinite(number) ? number.toFixed(3) : "—";
  const output = {
    stdout: [
      `${profile}: задано ${rate} запр/с, ${seconds} с`,
      `p50=${format(summary.p50_ms)} мс; p95=${format(summary.p95_ms)} мс; max=${format(summary.max_ms)} мс`,
      `Неожиданные ошибки=${format(summary.unexpected_pct)} %; из них HTTP=${format(summary.http_failed_pct)} %`,
      `dropped_iterations=${summary.dropped_iterations}; фактически в окне=${format(summary.actual_rps)} запр/с`,
      `Всего завершено=${completed}; завершение после окна=${format(tail)} с; ожидаемые 409=${summary.expected_conflicts}`,
      `Операции: ${JSON.stringify(counts)}`,
      `Порог: ${passed ? "ПРОЙДЕН" : "НАРУШЕН"}`,
      "",
    ].join("\n"),
  };
  if (__ENV.RESULT_FILE) {
    output[__ENV.RESULT_FILE] = JSON.stringify(summary, null, 2) + "\n";
  }
  return output;
}
