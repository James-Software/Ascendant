import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { join } from "node:path";

const dir = process.argv[2];
const check = process.argv.includes("--check");
const hash = (x) => createHash("sha256").update(x).digest("hex");
const modelPath = join(dir, "q.gguf");
assert.equal(
  hash(readFileSync(modelPath)),
  "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db",
);
const examples = [],
  seen = new Set();
for (const [split, file, n, sha] of [
  [
    "train",
    "sst.train",
    256,
    "71c04bcc41291fa47454dd670df701b14ee9249156babeaac404cfe2c8d74338",
  ],
  [
    "dev",
    "sst.dev",
    96,
    "02fedc82855dbdcabe82c65ed1af6c6570788eaac51073cdb35ee8c7784426d1",
  ],
  [
    "test",
    "sst",
    320,
    "6a80dc9b9a0db2d3b37f2f809304febad31c90ab67a5b4157b7d9f881c53ef5b",
  ],
]) {
  const data = readFileSync(join(dir, file), "utf8");
  assert.equal(hash(data), sha);
  const rows = data
    .trim()
    .split("\n")
    .map((s, i) => ({
      i,
      y: +s[0],
      text: s.slice(2).trim(),
      key: hash("pilot1:" + split + ":" + i),
    }))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  let count = 0;
  for (const row of rows) {
    if (seen.has(row.text)) continue;
    seen.add(row.text);
    examples.push({ ...row, split });
    if (++count === n) break;
  }
  assert.equal(count, n);
}
const { getLlama } = await import(process.env.LLAMA_MODULE || "node-llama-cpp");
const llama = await getLlama({ gpu: false, build: "never" });
try {
  const model = await llama.loadModel({ modelPath });
  const seq = (
    await model.createContext({ threads: 6, contextSize: 512 })
  ).getSequence();
  async function score(text) {
    const prompt = `<|im_start|>system
Classify the sentiment of a movie review. A = negative. B = positive. Answer with just A or B.<|im_end|>
<|im_start|>user
${text}<|im_end|>
<|im_start|>assistant
`;
    const tokens = model.tokenize(prompt, true);
    assert(tokens.length < 510);
    await seq.adaptStateToTokens(tokens.slice(0, -1), false);
    assert.deepEqual(seq.contextTokens, tokens.slice(0, seq.nextTokenIndex));
    const remaining = tokens.slice(seq.nextTokenIndex);
    for await (const out of seq.evaluateWithMetadata(
      remaining,
      { probabilities: true },
      { temperature: 1, topK: 0, topP: 1 },
    ))
      return out.probabilities;
    throw Error("Missing output");
  }
  const blank = await score("");
  const ab = ["A", "B"].map((x) => {
    const ids = model.tokenize(x);
    assert.equal(ids.length, 1);
    return ids[0];
  });
  const ids = [
    ...new Set([
      ...ab,
      ...[...blank.keys()]
        .sort((a, b) => blank.get(b) - blank.get(a) || a - b)
        .slice(0, 128),
    ]),
  ].slice(0, 128);
  if (check) {
    assert.deepEqual(ids, JSON.parse(readFileSync("ids.json", "utf8")));
    const archived = readFileSync("scores.jsonl", "utf8")
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    for (const j of [1, 5, 12, 42, 91, 128, 212, 254]) {
      const { i, text } = examples[j];
      assert.equal(i, archived[j].i);
      await seq.clearHistory();
      await score("");
      const p = await score(text);
      const diffs = ids.map((t, k) =>
        Math.abs(Math.log(Math.max(p.get(t) ?? 0, 1e-35)) - archived[j].x[k]),
      );
      console.log(j, Math.max(...diffs));
      assert(Math.max(...diffs) < 0.000006);
      assert.equal(
        p.get(ids[1]) > p.get(ids[0]),
        archived[j].x[1] > archived[j].x[0],
      );
    }
  } else {
    writeFileSync("ids.json", JSON.stringify(ids) + "\n");
    writeFileSync("scores.jsonl", "");
    let count = 0;
    for (const { i, y, text, split } of examples) {
      const p = await score(text);
      const x = ids.map(
        (t) => Math.round(Math.log(Math.max(p.get(t) ?? 0, 1e-35)) * 1e5) / 1e5,
      );
      appendFileSync("scores.jsonl", JSON.stringify({ split, i, y, x }) + "\n");
      if (++count % 20 === 0) console.error(count, new Date().toISOString());
    }
  }
} finally {
  await llama.dispose();
}
