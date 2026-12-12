/* eslint-disable @typescript-eslint/no-restricted-imports, no-restricted-syntax -- Select the React build synchronously before starting the daemon. */
import { createRequire } from 'node:module';

// Use production only to select the build. Do not expose this temporary setting to user commands.
if (process.env.NODE_ENV === undefined) {
  process.env.NODE_ENV = 'production';
  try {
    const require = createRequire(import.meta.url);
    require('react');
    require('react/jsx-runtime');

    const requireFromInk = createRequire(require.resolve('ink'));
    requireFromInk('react');
    requireFromInk('react-reconciler');
    requireFromInk('react-reconciler/constants.js');
    requireFromInk('scheduler');

    // Recoler dependencies will be loaded when a fax call is made.
    const requireFromReconciler = createRequire(requireFromInk.resolve('react-reconciler'));
    requireFromReconciler('react');
    requireFromReconciler('scheduler');
  } finally {
    delete process.env.NODE_ENV;
  }
}
/* eslint-enable @typescript-eslint/no-restricted-imports, no-restricted-syntax */
