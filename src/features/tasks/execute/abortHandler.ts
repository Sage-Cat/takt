/**
 * AbortHandler monitors cancellation and interrupts workflow execution.
 *
 * Interrupt the engine through an external AbortSignal in parallel mode or
 * through ShutdownManager in standalone mode. Also suppress EPIPE errors.
 */

import { interruptAllQueries } from '../../../infra/claude/query-manager.js';
import { ShutdownManager } from './shutdownManager.js';
import { forceExitAfterOpenCodeCleanup } from './forceShutdown.js';
import type { WorkflowEngine } from '../../../core/workflow/engine/WorkflowEngine.js';

export interface AbortHandlerOptions {
  /** External AbortSignal for parallel execution. */
  externalSignal?: AbortSignal;
  /** Handle SIGINT for a standalone run independently of the external signal. */
  handleSigint?: boolean;
  /** Internal cancellation control used without an external signal. */
  internalController: {
    readonly signal: AbortSignal;
    abort(reason?: unknown): void;
  };
  /** Lazy reference to the WorkflowEngine instance to interrupt. */
  getEngine: () => WorkflowEngine | null;
}

export class AbortHandler {
  private readonly options: AbortHandlerOptions;
  private shutdownManager: ShutdownManager | undefined;
  private onAbortSignal: (() => void) | undefined;
  private onEpipe: ((err: NodeJS.ErrnoException) => void) | undefined;

  constructor(options: AbortHandlerOptions) {
    this.options = options;
  }

  /**
   * Install the abort handler after creating the engine.
   */
  install(): void {
    const { externalSignal, internalController, getEngine } = this.options;

    this.onEpipe = (err: NodeJS.ErrnoException) => {
      if (err.code === 'EPIPE') return;
      throw err;
    };

    const prepareAbort = (reason?: unknown): WorkflowEngine => {
      const engine = getEngine();
      if (!engine || !this.onEpipe) {
        throw new Error('Abort handler invoked before WorkflowEngine initialization');
      }
      if (!internalController.signal.aborted) {
        internalController.abort(reason);
      }
      process.on('uncaughtException', this.onEpipe);
      return engine;
    };

    if (externalSignal) {
      // In parallel mode, delegate cancellation to the external signal.
      this.onAbortSignal = () => {
        prepareAbort(externalSignal.reason);
      };
      if (externalSignal.aborted) {
        this.onAbortSignal();
      } else {
        externalSignal.addEventListener('abort', this.onAbortSignal, { once: true });
      }
    }
    if (this.options.handleSigint ?? externalSignal === undefined) {
      // In standalone mode, handle SIGINT directly.
      this.shutdownManager = new ShutdownManager({
        callbacks: {
          onGraceful: () => {
            const engine = prepareAbort();
            interruptAllQueries();
            engine.abort();
          },
          onForceKill: () => { void forceExitAfterOpenCodeCleanup(); },
        },
      });
      this.shutdownManager.install();
    }
  }

  /**
   * Clean up the handler in the finally block.
   */
  cleanup(): void {
    this.shutdownManager?.cleanup();
    if (this.onAbortSignal && this.options.externalSignal) {
      this.options.externalSignal.removeEventListener('abort', this.onAbortSignal);
    }
    if (this.onEpipe) {
      process.removeListener('uncaughtException', this.onEpipe);
    }
  }
}
