# Knowledge Style Guide

Use `facets/knowledge/` for examples. A knowledge facet gives an agent technical facts, alternatives, trade-offs, and signals to consider in a specific domain.

## Structure

- Start with the subject and the principles needed to reason about it.
- Group related concepts under short topic headings. Explain the conditions that make each approach suitable and the risks or limitations of the approach.
- Use a table when several options can be compared on the same criteria. Use minimal examples with clear context when a pattern or anti-pattern is easier to recognize in code.

For technology-specific knowledge, cover the relevant layers, design choices, data and state, testing, and recurring problems. For a design pattern, explain its intent, application conditions, structure, and failure modes. For a subject that crosses layers, organize by the risk or decision the reader needs to assess.

## Scope

Start with stable concepts and use framework examples to illustrate them. Keep common conduct, commands to search or edit files, workflow steps, and runtime paths in their respective policy or instruction layers. Domain-specific evidence that helps make a decision belongs in knowledge.

Use shallow headings, short tables, and a lowercase, hyphen-separated filename. Check that the facet gives enough context to make a decision without requiring any particular workflow.
