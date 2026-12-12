import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  t,
  applyTranslations,
} from '../../web-ui/public/i18n.js';

class TranslationNode {
  textContent = '';
  placeholder = '';
  title = '';
  readonly attributes = new Map<string, string>();
  readonly children: TranslationNode[] = [];

  constructor(readonly key: string, readonly attribute = 'data-i18n') {
    this.attributes.set(attribute, key);
  }

  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  querySelectorAll() {
    return this.children;
  }
}

describe('Web UI i18n', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders English labels and supports interpolation and missing keys', () => {
    expect(t('app.createTask')).toBe('New task');
    const summary = t('map.summarySteps', { steps: 17, passes: 29 });
    expect(summary).toContain('17');
    expect(summary).toContain('29');
    expect(summary).not.toMatch(/\{(?:steps|passes)\}/u);
    expect(t('missing.translation.key')).toBe('missing.translation.key');
  });

  it('uses English without reading or updating preferences', () => {
    const storage = {
      getItem: vi.fn(() => 'legacy'),
      setItem: vi.fn(),
    };
    vi.stubGlobal('localStorage', storage);

    expect(t('app.createTask')).toBe('New task');
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('translates static text, placeholder, title, and aria label attributes', () => {
    const text = new TranslationNode('app.createTask');
    const placeholder = new TranslationNode('app.messagePlaceholder', 'data-i18n-placeholder');
    const title = new TranslationNode('app.sendShortcut', 'data-i18n-title');
    const aria = new TranslationNode('app.close', 'data-i18n-aria-label');
    const root = {
      querySelectorAll: () => [text, placeholder, title, aria],
    };

    applyTranslations(root);

    expect(text.textContent).toBe(t('app.createTask'));
    expect(placeholder.placeholder).toBe(t('app.messagePlaceholder'));
    expect(title.title).toBe(t('app.sendShortcut'));
    expect(aria.getAttribute('aria-label')).toBe(t('app.close'));
  });
});
