import { expect, it } from "vitest";
import { compare } from "./play";

// care beats absence in every scenario, and nobody who skips the lockout gets a good grade (split in three files to run side by side)
it.each(["quiet-bearing", "two-at-once", "late-truck"])("%s", (id) => {
  const { good, bad, twice } = compare(id);
  expect(good.total, JSON.stringify({ good, bad })).toBeGreaterThan(bad.total + 15);
  expect(twice, "asked again for the plan that was approved already").toBe(0);
  expect(["S", "A", "B"]).toContain(good.grade); expect(["C", "D"]).toContain(bad.grade);
}, 60_000);
