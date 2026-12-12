import type { TurnBusiness } from '../../features/daemonTurn/processRuntime.js';

/**
 * Instead of a provider that doesn't respond to a stop-and-go-go-go-to-go-at-the-go-go-round-to-the-go-go-go-round-to-the-go-go-go-round-to-the-go-go-go-round-to-you-you-go-go-go-go-round-to-you-you-you-know-you-you-know-you-you-you-you-know-you-you-you-know-you-you-know-you-you-know-you-you-you-you-you-know-you-you-you-you-you-know-you-you-you-you-you-you-you-know-know-you-you-you-you-you-know-you-know-you-you-you-you-know-you-you-you-you-you-you-you-you-you-you-you-you-you-know-you-you-you-you-you-you-you-you-you-you-you-you-you-
 * Instead of the sockets and the baby process that the stopped provider holds, the timer keeps the event loop alive.
 * If TAKT_TEST_TOURN_HARDS_HANDLE=0, we don't know anything about it, but make the event loop empty.
 */
export function createTurnBusiness(): TurnBusiness {
  return {
    execute: async (_input, io) => {
      if (process.env.TAKT_TEST_TURN_HOLDS_HANDLE !== '0') setInterval(() => {}, 60_000);
      await io.progress('started');
      return new Promise<never>(() => {});
    },
    close: async () => {},
  };
}
