// A project-owned check. The adapter decides which histories should be equivalent.
import { isDeepStrictEqual } from 'node:util';

export async function compareHistory(start, request, prior) {
  const alone = await start();
  const withHistory = await start();
  const expected = structuredClone(await alone(structuredClone(request)));
  for (const step of prior) await withHistory(structuredClone(step));
  const observed = structuredClone(await withHistory(structuredClone(request)));
  return { same: isDeepStrictEqual(expected, observed), expected, observed };
}
