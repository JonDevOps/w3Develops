// Shared settings for the fast-check fuzz tests (issue #568).
// Every run uses a fixed seed, so a failure on CI happens the same way
// locally. FUZZ_RUNS raises the number of cases (the weekly job uses more);
// FUZZ_SEED replays a seed that fast-check printed in a failure.
import * as fc from 'fast-check';

const runs = Number(process.env.FUZZ_RUNS) || 0;
const seed = Number(process.env.FUZZ_SEED);

/** fast-check parameters: the default run count unless FUZZ_RUNS is set */
export function params(defaultRuns) {
  return {
    numRuns: runs > 0 ? runs : defaultRuns,
    seed: Number.isInteger(seed) ? seed : 568,
    // Print the seed, path and shrunk counterexample on failure
    verbose: 1,
  };
}

export { fc };
