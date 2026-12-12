/**
 * AbortHandler — abortSignal Monitoring and Interrupting Module
 *
 * Outward abortSignal(Parallel execution mode) or ShutdownManager(Single run mode)
 * Use either of these and take care of the engine.
 * I'm also in charge of controlling the EPI error.
 */

import { interruptAllQueries } from '../../../infra/claude/query-manager.js';
import { ShutdownManager } from './shutdownManager.js';
import { forceExitAfterOpenCodeCleanup } from './forceShutdown.js';
import type { WorkflowEngine } from '../../../core/workflow/engine/WorkflowEngine.js';

export interface AbortHandlerOptions {
  /** Passed from the outside AbortSignal(Parallel Running Mode) */
  externalSignal?: AbortSignal;
  /** Handle SIGINT for a standalone run independently of the external signal. */
  handleSigint?: boolean;
  /** Internal interruption control used when there is no external signal */
  internalController: {
    readonly signal: AbortSignal;
    abort(reason?: unknown): void;
  };
  /** Call on stop */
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
   * Install the intercept handler.
   * Call after engine generation.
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
      // Linear running mode: delegate to external signal.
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
      // Single running mode: Handing SIGENT in person.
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
   * Clean up the handler.
   * It's really important that you call it in the final block.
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
