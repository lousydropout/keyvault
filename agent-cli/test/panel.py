"""Exercise Tk controls without showing a window or reading the user's screen."""
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
from io import StringIO
from pathlib import Path
import runpy
import tkinter as tk
import unittest

Panel = runpy.run_path(str(Path(__file__).parents[1] / "src" / "panel.py"))["Panel"]
GITHUB = "github_get_checks"
VERCEL = "vercel_get_deployments"


class ReviewWindow(unittest.TestCase):
    def make_panel(self, demo):
        window = tk.Tk()
        window.withdraw()
        expires = datetime.now(timezone.utc) + timedelta(minutes=2)
        panel = Panel(window, {
            "agent": "tester", "demo": demo, "review": True, "expiresAt": expires.isoformat(),
            "tools": [
                {"name": GITHUB, "scope": {"repo": "acme/app", "ref": "main"}},
                {"name": VERCEL, "scope": {"project": "prj_demo"}},
            ],
        })
        window.update()
        return panel

    def test_live_session_has_no_simulator(self):
        panel = self.make_panel(False)
        self.assertFalse(hasattr(panel, "simulate"))
        output = StringIO()
        with redirect_stdout(output):
            panel.allow.invoke()
            panel.update({"operation": GITHUB, "outcome": "requested", "id": "A"})
            panel.allow.invoke()
            panel.allow.invoke()
            panel.update({"operation": GITHUB, "outcome": "requested", "id": "B"})
            panel.deny.invoke()
            panel.revoke()
        self.assertEqual(output.getvalue(), "approve A\ndeny B\nrevoke\n")

    def test_simulate_and_review_in_one_window(self):
        panel = self.make_panel(True)
        output = StringIO()
        with redirect_stdout(output):
            panel.simulate.invoke()
            panel.simulate.invoke()
            panel.update({"operation": GITHUB, "outcome": "requested", "id": "A"})
            self.assertEqual(panel.simulate["state"], "disabled")
            panel.choices[1].invoke()
            self.assertEqual(panel.selection.get(), GITHUB)
            panel.allow.invoke()
            panel.update({"operation": GITHUB, "outcome": "completed", "id": "A"})
            panel.update({"simulation": {"ok": True, "result": {"counts": {"success": 5, "failure": 1}}}})
            self.assertIn("5 passed, 1 failed", panel.feedback["text"])
            panel.choices[1].invoke()
            panel.simulate.invoke()
            panel.update({"operation": VERCEL, "outcome": "requested", "id": "B"})
            panel.deny.invoke()
            panel.update({"operation": VERCEL, "outcome": "denied", "id": "B"})
            panel.update({"simulation": {"ok": False, "error": "denied"}})
            self.assertIn("No data shared", panel.feedback["text"])
            self.assertEqual(panel.simulate["state"], "normal")
            panel.revoke()
        self.assertEqual(output.getvalue(), f"simulate {GITHUB}\napprove A\nsimulate {VERCEL}\ndeny B\nrevoke\n")

    def test_external_request_and_rate_limit(self):
        panel = self.make_panel(True)
        panel.update({"operation": GITHUB, "outcome": "requested", "id": "A"})
        self.assertEqual(panel.simulate["state"], "disabled")
        panel.update({"operation": GITHUB, "outcome": "cancelled", "id": "A"})
        self.assertEqual(panel.simulate["state"], "normal")
        with redirect_stdout(StringIO()):
            panel.simulate.invoke()
            panel.update({"simulation": {"ok": False, "error": "rate_limited"}})
            self.assertIn("limit", panel.feedback["text"])
            self.assertEqual(panel.simulate["state"], "normal")
            panel.revoke()


if __name__ == "__main__":
    unittest.main()
