"""The bot loop."""

from __future__ import annotations

import sys
import threading
import time
import traceback
from typing import Any, Callable, Optional, TypeVar

from .errors import is_dpra_api_error

C = TypeVar("C")


def run_bot(
    client: C,
    tick: Callable[[C, int], Any],
    *,
    every: float = 60.0,
    turns: Optional[int] = None,
    stop: Optional[threading.Event] = None,
    on_error: Optional[Callable[[BaseException, int], Optional[str]]] = None,
) -> None:
    """Calls ``tick(client, turn)`` every ``every`` seconds until stopped, one turn at a time.

    - The first turn runs at once. Each next one starts ``every`` seconds
      after the previous one started, or at once if that one took longer.
    - ``turn`` counts from 1.
    - A failing turn does not stop the loop. Without ``on_error`` the error
      is printed to stderr. The loop ends when ``on_error`` returns
      ``"stop"``, and always on ``unauthorized``, because a deleted key never
      works again.
    - The loop ends after ``turns`` turns (with no wait after the last), or
      as soon as ``stop`` is set, even mid-wait. A turn already running is
      allowed to finish. ``KeyboardInterrupt`` (Ctrl+C) also ends it.

    Returns when the loop ends.
    """
    if not callable(tick):
        raise TypeError("run_bot needs a tick function.")
    if not every >= 0:
        raise ValueError("every must be 0 or more seconds.")

    turn = 0
    try:
        while True:
            turn += 1
            if stop is not None and stop.is_set():
                return
            if turns is not None and turn > turns:
                return

            started = time.monotonic()
            try:
                tick(client, turn)
            except Exception as error:  # noqa: BLE001 - a turn may fail in any way
                decision = None
                if on_error is not None:
                    decision = on_error(error, turn)
                else:
                    print(f"[dpra-market] turn {turn} failed:", file=sys.stderr)
                    traceback.print_exception(type(error), error, error.__traceback__, file=sys.stderr)
                if decision == "stop" or is_dpra_api_error(error, "unauthorized"):
                    return

            if stop is not None and stop.is_set():
                return
            if turns is not None and turn >= turns:
                return
            delay = max(0.0, started + every - time.monotonic())
            if stop is not None:
                if stop.wait(delay):
                    return
            else:
                time.sleep(delay)
    except KeyboardInterrupt:
        return
