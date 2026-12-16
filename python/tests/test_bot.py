import io
import threading
import time
import unittest
from contextlib import redirect_stderr

from dpra_market import DpraApiError, run_bot


class RunBotTest(unittest.TestCase):
    def test_first_turn_at_once_then_every(self):
        starts = []
        t0 = time.monotonic()
        run_bot("c", lambda c, turn: starts.append(time.monotonic() - t0), every=0.05, turns=3)
        # A wait never ends early; a busy CI machine may make it end late.
        self.assertEqual(len(starts), 3)
        self.assertLess(starts[0], 0.2)
        self.assertGreaterEqual(starts[1], 0.049)
        self.assertLess(starts[1], 0.45)
        self.assertGreaterEqual(starts[2], 0.099)
        self.assertLess(starts[2], 0.9)

    def test_client_and_turn_numbers(self):
        seen = []
        run_bot("c", lambda c, turn: seen.append((c, turn)), every=0, turns=2)
        self.assertEqual(seen, [("c", 1), ("c", 2)])

    def test_long_turn_starts_next_at_once(self):
        starts, ends = [], []

        def tick(_c, turn):
            starts.append(time.monotonic())
            if turn == 1:
                time.sleep(0.6)  # longer than every
            ends.append(time.monotonic())

        run_bot(None, tick, every=0.5, turns=2)
        # The second turn starts right after the slow first one, not another 0.5 s later.
        self.assertLess(starts[1] - ends[0], 0.25)

    def test_survives_failing_turn(self):
        turns = []

        def tick(_c, turn):
            turns.append(turn)
            if turn == 1:
                raise RuntimeError("boom")

        stderr = io.StringIO()
        with redirect_stderr(stderr):
            run_bot(None, tick, every=0, turns=3)
        self.assertEqual(turns, [1, 2, 3])
        self.assertIn("boom", stderr.getvalue())

    def test_stops_on_unauthorized(self):
        turns = []

        def tick(_c, turn):
            turns.append(turn)
            raise DpraApiError("unauthorized", 401, "gone")

        with redirect_stderr(io.StringIO()):
            run_bot(None, tick, every=0, turns=10)
        self.assertEqual(turns, [1])

    def test_on_error_stop(self):
        errors = []

        def tick(_c, _turn):
            raise RuntimeError("x")

        def on_error(_error, turn):
            errors.append(turn)
            return "stop" if turn == 3 else None

        run_bot(None, tick, every=0, on_error=on_error)
        self.assertEqual(errors, [1, 2, 3])

    def test_no_wait_after_last_turn(self):
        t0 = time.monotonic()
        run_bot(None, lambda c, t: None, every=10, turns=1)
        self.assertLess(time.monotonic() - t0, 0.5)

    def test_stop_mid_wait(self):
        stop = threading.Event()
        turns = []
        threading.Timer(0.05, stop.set).start()
        t0 = time.monotonic()
        run_bot(None, lambda c, t: turns.append(t), every=10, stop=stop)
        self.assertLess(time.monotonic() - t0, 1)
        self.assertEqual(turns, [1])

    def test_running_turn_finishes(self):
        stop = threading.Event()
        finished = []

        def tick(_c, _t):
            stop.set()
            time.sleep(0.02)
            finished.append(True)

        run_bot(None, tick, stop=stop)
        self.assertEqual(finished, [True])

    def test_already_stopped(self):
        stop = threading.Event()
        stop.set()
        called = []
        run_bot(None, lambda c, t: called.append(t), stop=stop)
        self.assertEqual(called, [])


if __name__ == "__main__":
    unittest.main()
