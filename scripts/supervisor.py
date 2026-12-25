#!/usr/bin/env python3
"""
LinkedIn Following Cleanup — macOS + Google Chrome.

Скрипт управляет только вкладкой Chrome, URL которой начинается с
https://www.linkedin.com/mynetwork/network-manager/people-follow/following
(раздел «Отслеживаете»). Другие вкладки и страницы не затрагиваются.
"""

import json
import os
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
CONTROLLER = SCRIPT_DIR / "controller.js"
PAGE_JS = SCRIPT_DIR / "page_probe.js"
PERSIST_JS = SCRIPT_DIR / "persist.js"

FOLLOW_URL = (
    "https://www.linkedin.com/mynetwork/network-manager/people-follow/following"
)
STOP_REQUESTED = False


def log(message):
    print(time.strftime("%H:%M:%S"), message, flush=True)


def run_js_file(path, timeout=25):
    escaped_path = str(path).replace('"', '\\"')
    script = f'''set js to read POSIX file "{escaped_path}" as «class utf8»
tell application "Google Chrome"
  repeat with w in windows
    repeat with t in tabs of w
      if (URL of t) starts with "{FOLLOW_URL}" then
        return execute t javascript js
      end if
    end repeat
  end repeat
  return "__NO_TAB__"
end tell'''
    result = subprocess.run(
        ["/usr/bin/osascript", "-e", script],
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    if result.returncode != 0:
        raise RuntimeError((result.stderr or result.stdout).strip())
    return result.stdout.strip()


def run_js_code(code, timeout=25):
    handle, path = tempfile.mkstemp(
        prefix="linkedin-following-cleanup-", suffix=".js"
    )
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as file:
            file.write(code)
        return run_js_file(path, timeout)
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass


def probe():
    value = run_js_file(PAGE_JS)
    if value == "__NO_TAB__":
        return None
    return json.loads(value)


def handle_signal(signum, frame):
    global STOP_REQUESTED
    STOP_REQUESTED = True
    log("Получен сигнал остановки; завершаю текущее действие...")


def wait_for_page(timeout=60):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if STOP_REQUESTED:
            return None
        try:
            page = probe()
        except Exception as exc:
            log("probe_error " + str(exc)[:300])
            time.sleep(2)
            continue
        if page is None:
            return "NO_TAB"
        if page.get("warning"):
            return page
        if (
            page.get("ready") == "complete"
            and page.get("hasMain")
            and page.get("header") is not None
        ):
            return page
        time.sleep(1)
    return None


def start_js(prior):
    code = (
        "window.__dshPrior="
        + json.dumps(prior)
        + ";\n"
        + CONTROLLER.read_text(encoding="utf-8")
    )
    return run_js_code(code)


def clear_saved():
    return run_js_code(
        "(() => { try { localStorage.removeItem('__dshFollowingCleanupSaved'); } catch (e) {} return 'cleared'; })()"
    )


def send_stop():
    return run_js_code(
        "(() => { const state=window.__dshFollowingCleanup; if(!state) return 'no_state'; "
        "state.stop=true; return JSON.stringify({stopRequested:true, running:state.running, "
        "processed:state.processed, success:state.success, errors:state.errors}); })()"
    )


def monitor():
    global STOP_REQUESTED

    log("LinkedIn Following Cleanup")
    log("Поиск вкладки «Отслеживаете»...")

    page = wait_for_page()
    if page is None:
        log("ERROR: вкладка не найдена или страница не готова.")
        return 2
    if page == "NO_TAB":
        log("ERROR: вкладка не найдена. Откройте:")
        log(FOLLOW_URL)
        return 2
    if page.get("warning"):
        log("WARNING: на странице предупреждение или CAPTCHA. Не запускаю.")
        return 1
    if page.get("header") == 0:
        log("DONE: людей в списке нет.")
        return 0

    existing = page.get("state")
    last_state = None

    if existing and existing.get("running"):
        log(
            "Уже работает цикл отписки — подключаюсь к нему. "
            "Для нового запуска перезагрузите вкладку «Отслеживаете»."
        )
        last_state = existing
    else:
        if existing:
            log("Найден старый незавершённый state — начинаю новый запуск.")
        else:
            log("Начинаю новый запуск.")
        try:
            clear_saved()
            log("Сохранённый счётчик прогресса очищен.")
            log(
                "Старт контроллера: "
                + start_js({"processed": 0, "success": 0, "errors": 0})
            )
            run_js_file(PERSIST_JS)
        except Exception as exc:
            log("ERROR запуска контроллера: " + str(exc)[:500])
            return 1
        time.sleep(1)

    last_report = 0.0

    while True:
        if STOP_REQUESTED:
            log("Останавливаю процесс...")
            try:
                log("stop " + str(send_stop()))
            except Exception as exc:
                log("stop_error " + str(exc)[:300])
            for _ in range(15):
                time.sleep(1)
                try:
                    check = probe()
                except Exception:
                    check = None
                if (
                    not check
                    or not check.get("state")
                    or not check["state"].get("running")
                ):
                    break
            log("Остановлено.")
            return 0

        try:
            page = probe()
        except Exception as exc:
            log("probe_error " + str(exc)[:300])
            time.sleep(3)
            continue

        if page is None:
            log(
                "ERROR: вкладка «Отслеживаете» не найдена "
                "(закрыта или ушла с этого URL). Останавливаюсь."
            )
            return 1
        if page.get("warning"):
            log("WARNING: на странице предупреждение. Останавливаюсь.")
            try:
                send_stop()
            except Exception:
                pass
            return 1
        if not (page.get("url") or "").startswith(FOLLOW_URL):
            log(
                "ERROR: вкладка ушла с URL «Отслеживаете». "
                "Останавливаюсь, другие страницы не обрабатываю."
            )
            try:
                send_stop()
            except Exception:
                pass
            return 1
        if page.get("ready") != "complete" or not page.get("hasMain"):
            time.sleep(1)
            continue

        state = page.get("state")
        if state:
            last_state = state

            if state.get("running"):
                if not page.get("persister"):
                    try:
                        run_js_file(PERSIST_JS)
                    except Exception as exc:
                        log("persister_error " + str(exc)[:200])

                now = time.time()
                if now - last_report >= 15:
                    log(
                        json.dumps(
                            {
                                "processed": state.get("processed"),
                                "success": state.get("success"),
                                "errors": state.get("errors"),
                                "remainingHeader": page.get("header"),
                                "followingButtons": page.get("followingButtons"),
                                "last": state.get("last"),
                            },
                            ensure_ascii=False,
                        )
                    )
                    last_report = now
                time.sleep(2)
                continue

            log(
                "STOPPED "
                + json.dumps(
                    {
                        "stopReason": state.get("stopReason"),
                        "processed": state.get("processed"),
                        "success": state.get("success"),
                        "errors": state.get("errors"),
                        "remainingHeader": page.get("header"),
                        "lastError": state.get("lastError"),
                    },
                    ensure_ascii=False,
                )
            )
            if state.get("stopReason") == "DONE" or page.get("header") == 0:
                return 0
            return 1

        # state отсутствует: страницу перезагрузили. Продолжаем с того же места.
        if page.get("header") == 0:
            log("DONE: счётчик показывает 0.")
            return 0
        if page.get("header") is None:
            time.sleep(1)
            continue

        saved = page.get("saved")
        candidates = [x for x in (saved, last_state) if isinstance(x, dict)]
        if candidates:
            chosen = max(
                candidates,
                key=lambda x: (x.get("success") or 0, x.get("processed") or 0),
            )
            prior = {
                "processed": chosen.get("processed") or 0,
                "success": chosen.get("success") or 0,
                "errors": chosen.get("errors") or 0,
            }
        else:
            prior = {"processed": 0, "success": 0, "errors": 0}

        log("Страница перезагружена — продолжаю. prior=" + json.dumps(prior))
        try:
            log("resume " + start_js(prior))
            run_js_file(PERSIST_JS)
        except Exception as exc:
            log("resume_error " + str(exc)[:500])
            time.sleep(3)
            continue
        time.sleep(1)


def main():
    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)
    return monitor()


if __name__ == "__main__":
    sys.exit(main())
