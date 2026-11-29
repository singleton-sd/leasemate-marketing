import assert from "node:assert/strict";
import test from "node:test";
import { visualCaptureStatus } from "./visual-status.mjs";

test("visual status is new when the baseline was not compared", () => {
  assert.equal(
    visualCaptureStatus({
      compared: false,
      baseOk: false,
      baseMissing: false,
      mismatched: 0,
    }),
    "new",
  );
});

test("visual status is new when the baseline cannot be produced", () => {
  assert.equal(
    visualCaptureStatus({
      compared: true,
      baseOk: false,
      baseMissing: false,
      mismatched: 0,
    }),
    "new",
  );
  assert.equal(
    visualCaptureStatus({
      compared: true,
      baseOk: true,
      baseMissing: true,
      mismatched: 0,
    }),
    "new",
  );
});

test("visual status is unchanged when the baseline matches", () => {
  assert.equal(
    visualCaptureStatus({
      compared: true,
      baseOk: true,
      baseMissing: false,
      mismatched: 0,
    }),
    "unchanged",
  );
});

test("visual status is changed when pixels differ against a real baseline", () => {
  assert.equal(
    visualCaptureStatus({
      compared: true,
      baseOk: true,
      baseMissing: false,
      mismatched: 12,
    }),
    "changed",
  );
});
