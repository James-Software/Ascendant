import { describe, expect, it } from "vitest";
import { FEATURE_SIZE } from "../src/lib/learning/features";
import { DEFAULT_ADAM, Mlp } from "../src/lib/learning/mlp";
import { loadArtifact, manifestFor, trainPolicy, type Transition } from "../src/lib/learning/train";

describe("multilayer perceptron", () => {
  it.each([0.2, 5])("matches numerical Huber gradients at target %s", (target) => {
    const model = new Mlp({ inputSize: 2, hidden: [2], seed: 11 });
    model.layers[0]!.w.set([0.3, 0.5, -0.6, -0.4]);
    model.layers[0]!.b.set([0.2, -0.2]);
    model.layers[1]!.w.set([0.7, -0.1]);
    model.layers[1]!.b.set([0.15]);
    const x = Float64Array.of(0.6, 0.8);
    const delta = 0.8;
    const loss = () => {
      const err = Math.abs(model.predict(x) - target);
      return err <= delta ? 0.5 * err ** 2 : delta * (err - 0.5 * delta);
    };
    const analytical = model.lossAndGradients(x, target, delta);
    expect(analytical.loss).toBeCloseTo(loss(), 10);
    for (const [layerIndex, layer] of model.layers.entries()) {
      for (const kind of ["w", "b"] as const) {
        for (const [index, parameter] of layer[kind].entries()) {
          const epsilon = 1e-6;
          layer[kind][index] = parameter + epsilon;
          const plus = loss();
          layer[kind][index] = parameter - epsilon;
          const minus = loss();
          layer[kind][index] = parameter;
          expect(analytical.grads[layerIndex]![kind][index]).toBeCloseTo((plus - minus) / (2 * epsilon), 7);
        }
      }
    }
  });

  it("learns a toy nonlinear target and reloads identical weights and predictions", () => {
    const model = new Mlp({ inputSize: 2, hidden: [8], seed: 19 });
    const initial = model.clone();
    const inputs = [Float64Array.of(0, 0), Float64Array.of(0, 1), Float64Array.of(1, 0), Float64Array.of(1, 1)];
    const targets = [0, 1, 1, 0];
    const adam = { ...DEFAULT_ADAM, learningRate: 0.02, weightDecay: 0 };
    const mse = () => inputs.reduce((sum, x, i) => sum + (model.predict(x) - targets[i]!) ** 2, 0) / inputs.length;
    const before = mse();
    for (let i = 0; i < 400; i++) model.trainBatch(inputs, targets, { adam });
    expect(mse()).toBeLessThan(Math.min(0.005, before * 0.02));
    expect(model.parameterDistance(initial)).toBeGreaterThan(0.1);
    const reloaded = Mlp.deserialize(JSON.parse(JSON.stringify(model.serialize())));
    expect(reloaded.serialize()).toEqual(model.serialize());
    expect(inputs.map((x) => reloaded.predict(x))).toEqual(inputs.map((x) => model.predict(x)));
  });

  it("rejects a policy whose weights no longer match the embedded SHA", () => {
    const transition: Transition = {
      episodeKey: "synthetic:1", family: "bill_pay", features: Array(FEATURE_SIZE).fill(0.1), target: 2, sourceModel: "synthetic",
    };
    const { net, artifact } = trainPolicy([transition], manifestFor([], [transition], "synthetic-sha-fixture"), {
      versionId: "synthetic-sha-check", rewardVersion: "reward-v1", config: { epochs: 1, hidden: [2] },
    });
    expect(loadArtifact(artifact).serialize()).toEqual(net.serialize());
    const tampered = structuredClone(artifact);
    tampered.weights.layers[0]!.w[0]! += 0.125;
    expect(() => loadArtifact(tampered)).toThrow(/SHA-256 integrity check/);
  });
});
