export function translate(key: string, variables?: Readonly<Record<string, unknown>>): string;
export const t: typeof translate;
export function applyTranslations(root?: unknown): void;
