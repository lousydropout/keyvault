import { expect, it } from "bun:test";
import { generatePassword } from "./generatePassword";

it("uses the selected character sets and treats custom symbols literally", () => {
  const groups = ["abc", "XYZ", "12", "]-["];
  for (const length of [4, 16, 128]) {
    const password = generatePassword(length, groups);
    expect(password.length).toBe(length);
    for (const group of groups) expect([...group].some(c => password.includes(c))).toBe(true);
    expect([...password].every(c => groups.join("").includes(c))).toBe(true);
  }
});

it("rejects empty or impossible password options", () => {
  expect(() => generatePassword(16, [])).toThrow();
  expect(() => generatePassword(16, [""])).toThrow();
  expect(() => generatePassword(1, ["ab", "cd"])).toThrow();
});
