import test from "node:test";
import assert from "node:assert/strict";
import { recoverChatStream } from "../.test-runtime/streamRecovery.js";

test("a dropped stream resumes the same running run without posting again", async () => {
  const calls = [];
  const result = await recoverChatStream("c", "r", async path => {
    calls.push(path);
    return { id: "r", status: "running" };
  });
  assert.deepEqual(calls, ["/runs/r"]);
  assert.equal(result.runId, "r");
  assert.equal(result.reconnect, true);
});

test("a lost done event retrieves the completed answer without a false error", async () => {
  const result = await recoverChatStream("c", "r", async () => ({ id: "r", status: "completed" }));
  assert.equal(result.reconnect, false);
  assert.equal(result.error, "");
});

test("a dropped initial event discovers the already-created durable run", async () => {
  const result = await recoverChatStream("c", "", async path => {
    assert.equal(path, "/conversations/c");
    return { latest_run: { id: "saved", status: "running" } };
  });
  assert.equal(result.runId, "saved");
});

test("real failures remain visible and missing runs are not resubmitted", async () => {
  const result = await recoverChatStream("c", "r", async () => ({ id: "r", status: "failed", error: { message: "Provider unavailable" } }));
  assert.equal(result.error, "Provider unavailable");
  await assert.rejects(recoverChatStream("c", "", async () => ({})), /before the run could be confirmed/);
});
