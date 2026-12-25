import unittest
import numpy as np
from train import forward, gradient, threshold, paired, fit


class Tests(unittest.TestCase):
    def test_gradient(self):
        rng = np.random.default_rng(17)
        x = rng.normal(size=(7, 3))
        y = (x[:, :1] > 0).astype(float)
        for hidden in ([], [4]):
            params = fit(x, y, hidden, 1, .001, .001)[10]
            def loss():
                z = forward(params, x)[0]
                return np.mean(np.logaddexp(0, z)-y*z) + .0005*sum((w*w).sum() for w in params[::2])
            for p, g in zip(params, gradient(params, x, y, .001)):
                for i in np.ndindex(p.shape):
                    old = p[i]
                    p[i] = old + 1e-6
                    a = loss()
                    p[i] = old - 1e-6
                    b = loss()
                    p[i] = old
                    self.assertAlmostEqual(g[i], (a-b)/2e-6, places=6)

    def test_paired(self):
        a, b = np.ones(6), np.zeros(6)
        self.assertEqual(paired(a, b)["p"], .03125)
        self.assertEqual(paired(a, a)["p"], 1.)
        self.assertEqual(paired(b, a)["losses"], 6)

    def test_threshold(self):
        x = np.array([-2., 1., 3., 4.])
        self.assertEqual(threshold(x, x > 2), 2.)


if __name__ == "__main__":
    unittest.main()
