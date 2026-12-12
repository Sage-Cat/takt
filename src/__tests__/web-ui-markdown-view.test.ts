import { describe, expect, it } from 'vitest';
import { markdownTitle } from '../../web-ui/public/markdown-view.js';

describe('Web UI Markdown view', () => {
  it('uses the first Markdown heading as the compact task title', () => {
    expect(markdownTitle([
      '# Task instructions: Detect a configuration path conflict',
      '',
      '## Background',
      'Details',
    ].join('\n'))).toBe('Detect a configuration path conflict');
  });

  it('keeps ordinary first-line instructions readable', () => {
    expect(markdownTitle('Update dependencies\n\nAdditional requirements')).toBe('Update dependencies');
    expect(markdownTitle('# Task instructions: Update dependencies')).toBe('Update dependencies');
  });
});
