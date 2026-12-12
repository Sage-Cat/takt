import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { formatWorkflowLoadWarning } from '../infra/config/loaders/workflowLoadWarning.js';

describe('formatWorkflowLoadWarning', () => {
  it('Embedded ANSI escape and control characters into warning sentences', () => {
    const error = new Error('bad\x1b]0;title\x07value\nnext');

    const warning = formatWorkflowLoadWarning('bad\n\x1b[31mname', error);

    expect(warning).toContain('bad\\nname');
    expect(warning).toContain('badvalue\\nnext');
    expect(warning).not.toContain('\x1b');
  });

  it('Zodor’s path and message also exist', () => {
    const error = new ZodError([
      {
        code: 'custom',
        path: ['steps', 0, 'name\nbad'],
        message: 'invalid\tvalue',
      },
    ]);

    const warning = formatWorkflowLoadWarning('workflow', error);

    expect(warning).toContain('workflow');
    expect(warning).toContain('steps.0.name\\nbad');
    expect(warning).toContain('invalid\\tvalue');
  });

  it('issue path shows the input value as it is', () => {
    const error = new ZodError([
      {
        code: 'custom',
        path: ['unknown_field'],
        message: 'required',
      },
    ]);

    const warning = formatWorkflowLoadWarning('workflow', error);

    expect(warning).toContain('unknown_field');
  });
});
