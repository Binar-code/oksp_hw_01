import csv
import json
import select
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime


CONNECTIONS_SQL = """
SELECT count(*), count(*) FILTER (WHERE state = 'active')
FROM pg_stat_activity
WHERE datname = current_database()
  AND backend_type = 'client backend'
  AND pid <> pg_backend_pid()
"""

FIELDS = (
    'timestamp', 'app_cpu_pct', 'app_memory', 'db_cpu_pct', 'db_memory',
    'connections', 'active_connections',
)


def docker(*args):
    return subprocess.check_output(['docker', *args], text=True, timeout=10).strip()


def container_ids():
    containers = [docker('compose', 'ps', '-q', service) for service in ('app', 'db')]
    if not all(containers):
        raise SystemExit('Запустите контейнеры app и db.')
    return containers


def container_stats(containers):
    output = docker('stats', '--no-stream', '--no-trunc', '--format', '{{json .}}', *containers)
    stats = {item['ID']: item for item in map(json.loads, output.splitlines())}
    values = []
    for container in containers:
        item = stats[container]
        values.extend((item['CPUPerc'].rstrip('%'), item['MemUsage'].split(' / ')[0]))
    return values


@contextmanager
def activity_session():
    command = [
        'docker', 'compose', 'exec', '-T', 'db', 'psql',
        '-qXAt', '-v', 'ON_ERROR_STOP=1', '-F', ',',
        '-U', 'yaroslav_dementev', '-d', 'yaroslav_dementev',
    ]
    with subprocess.Popen(
        command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
    ) as process:
        try:
            yield process
        finally:
            process.stdin.close()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()


def connections(session):
    session.stdin.write(CONNECTIONS_SQL + ';\n')
    session.stdin.flush()
    readable, _, _ = select.select([session.stdout], [], [], 10)
    if not readable:
        raise TimeoutError('Не получен ответ pg_stat_activity за 10 секунд.')
    row = session.stdout.readline().strip()
    if not row:
        raise RuntimeError('Соединение для сбора pg_stat_activity завершилось.')
    return row.split(',')


def record_resources(path, containers, stop, ready):
    with (
        path.open('w', newline='', encoding='utf-8') as output,
        ThreadPoolExecutor(2) as pool,
        activity_session() as activity_connection,
    ):
        writer = csv.writer(output)
        writer.writerow(FIELDS)
        while not stop.is_set():
            start = time.monotonic()
            timestamp = datetime.now().astimezone().isoformat(timespec='milliseconds')
            stats = pool.submit(container_stats, containers)
            activity = pool.submit(connections, activity_connection)
            writer.writerow([timestamp, *stats.result(), *activity.result()])
            output.flush()
            ready.set()
            stop.wait(max(0, 2 - (time.monotonic() - start)))
