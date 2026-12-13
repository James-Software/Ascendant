/**
 * Compact CPU multilayer perceptron for action-value estimation Q(s, a).
 *
 * Architecture: input(F) -> Dense(128) ReLU -> Dense(64) ReLU -> Dense(1)
 * Optimizer: Adam. Loss: Huber (delta configurable). Pure TypeScript, Float64Array,
 * deterministic given a seed. Tested for gradient correctness, convergence and reload.
 */
import { createRng } from "../util/rng";

export type MlpConfig = {
  inputSize: number;
  hidden: number[]; // e.g. [128, 64]
  seed: number;
};

export type AdamConfig = {
  learningRate: number;
  beta1: number;
  beta2: number;
  epsilon: number;
  weightDecay: number;
};

export const DEFAULT_ADAM: AdamConfig = {
  learningRate: 1e-3,
  beta1: 0.9,
  beta2: 0.999,
  epsilon: 1e-8,
  weightDecay: 1e-5,
};

type Layer = {
  inSize: number;
  outSize: number;
  w: Float64Array; // outSize * inSize, row-major (out, in)
  b: Float64Array;
};

export type SerializedMlp = {
  architecture: "mlp-relu";
  inputSize: number;
  hidden: number[];
  layers: { inSize: number; outSize: number; w: number[]; b: number[] }[];
};

export class Mlp {
  readonly config: MlpConfig;
  layers: Layer[];
  // Adam state
  private m: Float64Array[] = [];
  private v: Float64Array[] = [];
  private step = 0;

  constructor(config: MlpConfig) {
    this.config = config;
    const rng = createRng(config.seed);
    const sizes = [config.inputSize, ...config.hidden, 1];
    this.layers = [];
    for (let i = 0; i < sizes.length - 1; i++) {
      const inSize = sizes[i]!;
      const outSize = sizes[i + 1]!;
      // He initialization for ReLU layers
      const std = Math.sqrt(2 / inSize);
      const w = new Float64Array(inSize * outSize);
      for (let k = 0; k < w.length; k++) w[k] = rng.normal() * std;
      const b = new Float64Array(outSize);
      this.layers.push({ inSize, outSize, w, b });
    }
    this.resetOptimizer();
  }

  resetOptimizer() {
    this.m = [];
    this.v = [];
    for (const l of this.layers) {
      this.m.push(new Float64Array(l.w.length + l.b.length));
      this.v.push(new Float64Array(l.w.length + l.b.length));
    }
    this.step = 0;
  }

  get parameterCount(): number {
    return this.layers.reduce((s, l) => s + l.w.length + l.b.length, 0);
  }

  /** Forward pass returning activations for each layer (post-activation). */
  private forwardTrace(x: Float64Array): Float64Array[] {
    const acts: Float64Array[] = [x];
    let cur = x;
    for (let li = 0; li < this.layers.length; li++) {
      const l = this.layers[li]!;
      const out = new Float64Array(l.outSize);
      for (let o = 0; o < l.outSize; o++) {
        let s = l.b[o]!;
        const base = o * l.inSize;
        for (let i = 0; i < l.inSize; i++) {
          const xi = cur[i]!;
          if (xi !== 0) s += l.w[base + i]! * xi;
        }
        out[o] = li < this.layers.length - 1 ? (s > 0 ? s : 0) : s;
      }
      acts.push(out);
      cur = out;
    }
    return acts;
  }

  predict(x: Float64Array): number {
    const acts = this.forwardTrace(x);
    return acts[acts.length - 1]![0]!;
  }

  /**
   * Computes gradients of the mean Huber loss over a batch and applies one Adam update.
   * Returns the mean loss before the update.
   */
  trainBatch(
    inputs: Float64Array[],
    targets: number[],
    opts: { adam?: AdamConfig; huberDelta?: number; sampleWeights?: number[] } = {},
  ): number {
    const adam = opts.adam ?? DEFAULT_ADAM;
    const delta = opts.huberDelta ?? 1.0;
    const grads = this.layers.map((l) => ({
      w: new Float64Array(l.w.length),
      b: new Float64Array(l.b.length),
    }));
    let totalLoss = 0;
    let totalWeight = 0;
    for (let n = 0; n < inputs.length; n++) {
      const weight = opts.sampleWeights?.[n] ?? 1;
      totalWeight += weight;
      const acts = this.forwardTrace(inputs[n]!);
      const pred = acts[acts.length - 1]![0]!;
      const err = pred - targets[n]!;
      const absErr = Math.abs(err);
      totalLoss += weight * (absErr <= delta ? 0.5 * err * err : delta * (absErr - 0.5 * delta));
      // dLoss/dpred
      let upstream = new Float64Array([weight * (absErr <= delta ? err : delta * Math.sign(err))]);
      for (let li = this.layers.length - 1; li >= 0; li--) {
        const l = this.layers[li]!;
        const input = acts[li]!;
        const output = acts[li + 1]!;
        const g = grads[li]!;
        // apply ReLU derivative for hidden layers
        if (li < this.layers.length - 1) {
          for (let o = 0; o < l.outSize; o++) if (output[o]! <= 0) upstream[o] = 0;
        }
        const down = new Float64Array(l.inSize);
        for (let o = 0; o < l.outSize; o++) {
          const u = upstream[o]!;
          if (u === 0) continue;
          g.b[o]! += u;
          const base = o * l.inSize;
          for (let i = 0; i < l.inSize; i++) {
            const xi = input[i]!;
            if (xi !== 0) g.w[base + i]! += u * xi;
            down[i]! += u * l.w[base + i]!;
          }
        }
        upstream = down;
      }
    }
    const scale = totalWeight > 0 ? 1 / totalWeight : 0;
    this.applyAdam(grads, scale, adam);
    return totalWeight > 0 ? totalLoss / totalWeight : 0;
  }

  /** Exposed for gradient checking in tests. */
  lossAndGradients(x: Float64Array, target: number, huberDelta = 1): { loss: number; grads: { w: Float64Array; b: Float64Array }[] } {
    const grads = this.layers.map((l) => ({ w: new Float64Array(l.w.length), b: new Float64Array(l.b.length) }));
    const acts = this.forwardTrace(x);
    const pred = acts[acts.length - 1]![0]!;
    const err = pred - target;
    const absErr = Math.abs(err);
    const loss = absErr <= huberDelta ? 0.5 * err * err : huberDelta * (absErr - 0.5 * huberDelta);
    let upstream = new Float64Array([absErr <= huberDelta ? err : huberDelta * Math.sign(err)]);
    for (let li = this.layers.length - 1; li >= 0; li--) {
      const l = this.layers[li]!;
      const input = acts[li]!;
      const output = acts[li + 1]!;
      if (li < this.layers.length - 1) for (let o = 0; o < l.outSize; o++) if (output[o]! <= 0) upstream[o] = 0;
      const down = new Float64Array(l.inSize);
      for (let o = 0; o < l.outSize; o++) {
        const u = upstream[o]!;
        grads[li]!.b[o]! += u;
        for (let i = 0; i < l.inSize; i++) {
          grads[li]!.w[o * l.inSize + i]! += u * input[i]!;
          down[i]! += u * l.w[o * l.inSize + i]!;
        }
      }
      upstream = down;
    }
    return { loss, grads };
  }

  private applyAdam(grads: { w: Float64Array; b: Float64Array }[], scale: number, adam: AdamConfig) {
    this.step++;
    const { learningRate: lr, beta1, beta2, epsilon, weightDecay } = adam;
    const bc1 = 1 - Math.pow(beta1, this.step);
    const bc2 = 1 - Math.pow(beta2, this.step);
    for (let li = 0; li < this.layers.length; li++) {
      const l = this.layers[li]!;
      const m = this.m[li]!;
      const v = this.v[li]!;
      const g = grads[li]!;
      const nW = l.w.length;
      for (let k = 0; k < nW + l.b.length; k++) {
        const isW = k < nW;
        const param = isW ? l.w[k]! : l.b[k - nW]!;
        let grad = (isW ? g.w[k]! : g.b[k - nW]!) * scale;
        if (isW && weightDecay > 0) grad += weightDecay * param;
        m[k] = beta1 * m[k]! + (1 - beta1) * grad;
        v[k] = beta2 * v[k]! + (1 - beta2) * grad * grad;
        const update = (lr * (m[k]! / bc1)) / (Math.sqrt(v[k]! / bc2) + epsilon);
        if (isW) l.w[k] = param - update;
        else l.b[k - nW] = param - update;
      }
    }
  }

  serialize(): SerializedMlp {
    return {
      architecture: "mlp-relu",
      inputSize: this.config.inputSize,
      hidden: this.config.hidden.slice(),
      layers: this.layers.map((l) => ({ inSize: l.inSize, outSize: l.outSize, w: Array.from(l.w), b: Array.from(l.b) })),
    };
  }

  static deserialize(data: SerializedMlp, seed = 0): Mlp {
    const mlp = new Mlp({ inputSize: data.inputSize, hidden: data.hidden, seed });
    if (data.layers.length !== mlp.layers.length) throw new Error("layer count mismatch");
    data.layers.forEach((l, i) => {
      const target = mlp.layers[i]!;
      if (l.inSize !== target.inSize || l.outSize !== target.outSize) throw new Error(`layer ${i} shape mismatch`);
      target.w = Float64Array.from(l.w);
      target.b = Float64Array.from(l.b);
    });
    mlp.resetOptimizer();
    return mlp;
  }

  clone(): Mlp {
    return Mlp.deserialize(this.serialize(), this.config.seed);
  }

  /** L2 distance between parameter vectors — used to prove weights changed. */
  parameterDistance(other: Mlp): number {
    let s = 0;
    this.layers.forEach((l, i) => {
      const o = other.layers[i]!;
      for (let k = 0; k < l.w.length; k++) s += (l.w[k]! - o.w[k]!) ** 2;
      for (let k = 0; k < l.b.length; k++) s += (l.b[k]! - o.b[k]!) ** 2;
    });
    return Math.sqrt(s);
  }
}
