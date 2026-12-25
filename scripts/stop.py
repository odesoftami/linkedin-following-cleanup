#!/usr/bin/env python3
"""Остановить уже запущенный цикл отписки в Chrome."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from supervisor import run_js_code

STOP_JS = """(() => {
  const state = window.__dshFollowingCleanup;
  if (!state) return 'no_state';
  state.stop = true;
  return JSON.stringify({
    stopRequested: true,
    running: state.running,
    processed: state.processed,
    success: state.success,
    errors: state.errors
  });
})()"""


def main():
    try:
        print(run_js_code(STOP_JS))
    except Exception as exc:
        print("ERROR: " + str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
