/** Evaluation-only limits. Never installed with the project skill. */
import { writeFileSync } from 'node:fs';

export default function budgetGuard(pi) {
  const maxTokens = Number(process.env.EVAL_MAX_TOKENS);
  const maxRounds = Number(process.env.EVAL_MAX_ROUNDS);
  const marker = process.env.EVAL_BUDGET_MARKER;
  if (!marker || ![maxTokens, maxRounds].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new Error('Expected positive evaluation limits and a marker path');
  }
  let tokens = 0, rounds = 0, ended = false;
  writeFileSync(marker, JSON.stringify({ loaded: true }));

  function stop(ctx, reason) {
    if (ended) return;
    ended = true;
    writeFileSync(marker, JSON.stringify({ loaded: true, reason, tokens, rounds }));
    ctx.abort();
  }

  pi.on('message_end', ({ message }, ctx) => {
    if (ended || message.role !== 'assistant') return;
    rounds++;
    const used = message.usage?.totalTokens;
    if (!Number.isSafeInteger(used) || used <= 0) {
      if (message.stopReason !== 'error' && message.stopReason !== 'aborted') stop(ctx, 'missing_usage');
      return;
    }
    tokens += used;
    // Don't execute tools from a response that already overspent either budget.
    if (tokens > maxTokens || rounds > maxRounds) stop(ctx, 'over_budget');
  });

  pi.on('turn_end', ({ message }, ctx) => {
    // At the exact boundary, allow the in-budget round's tools to finish, but
    // don't start another request. A final answer at the limit can finish normally.
    if (message.role === 'assistant' && message.stopReason === 'toolUse' &&
        (tokens === maxTokens || rounds === maxRounds)) stop(ctx, 'budget_exhausted');
  });
}
