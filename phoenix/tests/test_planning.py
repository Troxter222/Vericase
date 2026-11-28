import json
from pathlib import Path
import unittest

from phoenix.core import schedule
from phoenix.planner import DEMO, plan


DATA = Path(__file__).resolve().parents[1] / "data"


class PlanningTests(unittest.TestCase):
    def test_core_example(self):
        scenario = json.loads((DATA / "scenarios" / "core-example.json").read_text())
        result = schedule(scenario)
        self.assertEqual(result["metrics"], {"total_loss": 0, "on_time_rate": 1.0, "makespan": 45})
        self.assertEqual([row["job"] for row in result["schedule"]], ["A", "B", "C"])

    def test_mixer_failure_baselines(self):
        scenario = json.loads((DATA / "synthetic" / "mixer-failure.json").read_text())
        for algorithm, loss in (("fifo", 205), ("spt", 125), ("edd", 0), ("phoenix", 0)):
            with self.subTest(algorithm=algorithm):
                self.assertEqual(schedule(scenario, algorithm=algorithm)["metrics"]["total_loss"], loss)

    def test_dashboard_recovery_scores(self):
        result = plan(DEMO)
        self.assertEqual(result["baseline"]["score"], 402_500)
        self.assertEqual(result["optimized"]["score"], 7_300)
