import argparse
import os
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from threading import Event

from resources import container_ids, record_resources


def restore_work_data():
    subprocess.run(['docker', 'compose', 'stop', 'app'], check=True)
    subprocess.run(
        ['docker', 'compose', 'run', '--rm', 'app', 'python', '-m', 'scripts.seed', 'work'],
        check=True,
    )
    subprocess.run(['docker', 'compose', 'up', '-d', 'app'], check=True)


def main():
    parser = argparse.ArgumentParser(description='Рабочее наполнение, ступень k6 и ряд ресурсов')
    parser.add_argument('profile', choices=('mixed', 'summary'))
    parser.add_argument('rate', type=int)
    parser.add_argument('duration', nargs='?', default='30s')
    args = parser.parse_args()
    if args.rate < 1:
        parser.error('Частота должна быть положительным целым числом.')
    if not re.fullmatch(r'[1-9][0-9]*s', args.duration):
        parser.error('Длительность задаётся в секундах, например 30s.')

    restore_work_data()
    containers = container_ids()
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    stem = f'{args.profile}-{args.rate}-{stamp}'
    relative_dir = Path('dz2/runs')
    directory = Path('report_data') / relative_dir
    directory.mkdir(parents=True, exist_ok=True)
    result_file = relative_dir / f'{stem}-k6.json'
    resource_file = directory / f'{stem}-resources.csv'
    command = [
        'docker', 'compose', '--profile', 'load', 'run', '--rm',
        '--user', f'{os.getuid()}:{os.getgid()}', 'k6', 'run',
        '-e', f'PROFILE={args.profile}', '-e', f'RATE={args.rate}',
        '-e', f'DURATION={args.duration}', '-e', f'RESULT_FILE=/results/{result_file}',
        '/load/tests/open-step.test.js',
    ]

    stop = Event()
    ready = Event()
    try:
        with ThreadPoolExecutor(1) as pool:
            recording = pool.submit(record_resources, resource_file, containers, stop, ready)
            try:
                while not ready.wait(0.1):
                    if recording.done():
                        recording.result()
                run = subprocess.run(command, check=False)
                time.sleep(4)
            finally:
                stop.set()
            recording.result()
    except KeyboardInterrupt:
        return 130

    if not (Path('report_data') / result_file).is_file():
        raise SystemExit('k6 не сохранил итог ступени.')
    print(f'Результаты: report_data/{result_file}')
    print(f'Ресурсы: {resource_file}')
    return run.returncode


if __name__ == '__main__':
    raise SystemExit(main())
