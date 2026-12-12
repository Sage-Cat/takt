# Policy Style Guide

Use `facets/policies/` for examples. A policy defines standards, prohibitions, decision criteria, and the actions agents are authorized to take when they apply those criteria.

## Structure

1. Start with the policy name and a brief purpose statement.
2. State the essential principles. A table with one principle and its concrete application per row can make related standards easier to scan.
3. Group specific rules by their subject and describe applicability, required evidence, and exceptions. Use examples to show boundaries that the text alone could leave ambiguous.

Keep each decision rule in one authoritative policy. Use the terms from the project and existing contracts. Separate workflow-specific rules and compose them where their applicability is known.

## Scope

Keep domain-specific expertise in knowledge, role behavior in persona, and execution steps in instructions. Avoid step names, report filenames, runtime paths, and instructions to enumerate every file or entry point without cause. Describe the criterion directly instead of asking the agent to reason about which policy was included.

Use shallow headings, concise examples, and a lowercase, hyphen-separated filename. Check that every rule tells the reader when it applies and how to judge the evidence.
