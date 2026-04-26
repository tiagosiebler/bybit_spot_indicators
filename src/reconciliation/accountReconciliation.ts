import type { Logger } from '../logger.js';

export class NoopAccountReconciliation {
  constructor(private readonly logger: Logger) {}

  async reconcile(): Promise<void> {
    this.logger.debug('Skipping account reconciliation in public-only mode');
  }
}
