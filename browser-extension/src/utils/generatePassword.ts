// Rejection sampling avoids modulo bias. Treat custom symbols as literal
// characters, including brackets, backslashes and Unicode code points.
function index(size: number) {
  const draw = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % size);
  do { crypto.getRandomValues(draw); } while (draw[0] >= limit);
  return draw[0] % size;
}

export function generatePassword(length: number, groups: string[]) {
  if (!Number.isInteger(length) || length < groups.length || length > 128 ||
    !groups.length || groups.some(group => !group)) throw new Error("Invalid password options");
  const sets = groups.map(group => Array.from(group));
  const pool = sets.flat();
  const password = sets.map(set => set[index(set.length)]);
  while (password.length < length) password.push(pool[index(pool.length)]);
  for (let i = password.length - 1; i > 0; i--) {
    const j = index(i + 1);
    [password[i], password[j]] = [password[j], password[i]];
  }
  return password.join("");
}
