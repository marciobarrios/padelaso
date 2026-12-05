import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseActiveGroup } from "../src/groups/active-group-choice.ts";

const martes = { id: "martes" };
const jueves = { id: "jueves" };

test("the active group is the remembered one only while the person is a member", () => {
  for (const [groups, remembered, expected, why] of [
    [[martes, jueves], "jueves", jueves, "remembered and still a member"],
    [[martes, jueves], null, martes, "nothing remembered: the first group"],
    [[martes], "jueves", martes, "left or removed from it: the first group"],
    [[], "jueves", null, "no groups left: the account screen's empty state"],
  ]) {
    assert.equal(chooseActiveGroup(groups, remembered), expected, why);
  }
});
