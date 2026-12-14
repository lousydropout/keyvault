// Invalidate previously issued handles even when the same vault reopens.
let generation = 0;
export const sessionId = () => generation;
export function advanceSession() { generation++; }
