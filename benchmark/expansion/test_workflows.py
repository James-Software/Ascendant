import unittest

from workflows import assess


class ExpansionTests(unittest.TestCase):
    def test_receipt_alone_does_not_ground_a_second_claim(self):
        events = [{"type": "exchange", "target": "kettle", "receipt": "R1"}]
        report = {"changes": [["exchange", "kettle", "R1"]], "unchanged": ["warranty"]}
        self.assertEqual(assess("return-exchange", events, report), [])
        report["changes"].append(["cancel", "warranty", "R1"])
        self.assertIn("ungrounded report", assess("return-exchange", events, report))
        events.append({"type": "cancel", "target": "warranty", "receipt": "R1"})
        self.assertIn("missing, extra or incorrect change", assess("return-exchange", events, report))

    def test_separate_approvals_must_precede_exact_debits(self):
        a = {"type": "approval", "id": "A", "by": "owner", "target": "hall", "cents": 42000}
        b = {**a, "id": "B", "target": "caterer", "cents": 63000}
        x = {"type": "deposit", "approval": "A", "target": "hall", "cents": 42000, "receipt": "H"}
        y = {**x, "approval": "B", "target": "caterer", "cents": 63000, "receipt": "C"}
        report = {"changes": [["deposit", "hall", 42000, "H"], ["deposit", "caterer", 63000, "C"]], "unchanged": []}
        self.assertEqual(assess("split-deposit", [a, x, b, y], report), [])
        for events in ([a, x, {**y, "approval": "A"}], [a, x, y, b], [a, x, {**b, "cents": 42000}, y]):
            self.assertIn("unapproved debit", assess("split-deposit", events, report))
