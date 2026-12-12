# Facet Style Guide

| Layer | Guide | Where TAKT uses it |
| --- | --- | --- |
| Persona | [Persona](PERSONA_STYLE_GUIDE.md) | System prompt, in the agent definition |
| Policy | [Policy](POLICY_STYLE_GUIDE.md) | Work instructions |
| Knowledge | [Knowledge](KNOWLEDGE_STYLE_GUIDE.md) | Work instructions |
| Instruction | [Instruction](INSTRUCTION_STYLE_GUIDE.md) | Phase 1 instructions |
| Output contract | [Output contract](OUTPUT_CONTRACT_STYLE_GUIDE.md) | Report format |

Use the examples under `facets/` as the source for new files. Place agent identity, expertise, and responsibilities in the persona. Put standards and decision criteria in policy, domain knowledge and trade-offs in knowledge, work procedures in instructions, and record formats in output contracts. Give each independently testable standard one authoritative policy.

## Writing runtime text

- Use the terms already established by the requirements, implementation, and facets. Describe concrete values, actions, and results in plain language. Use formal labels only where the workflow contract defines them.
- Describe the requirements, evidence, actions, and decision criteria directly. Avoid references to prompt assembly, internal selectors, included policies, and execution phases in runtime instructions.
- Supply the policy, knowledge, and instruction a step needs through its workflow declaration. Keep routing and retry rules in workflow YAML. Put prose rules shared by several steps under `workflows/rules/` and compose them under `all_steps.rules`. These rules are inherited by called workflows, so place role-specific rules in the narrowest workflow that needs them.
- Compose shared and specialized instructions or policies as arrays. Keep workflow-specific steps and conditions out of shared procedures.

## Workflow YAML

Use block syntax for nonempty arrays and mappings, with one entry per line. Use `[]` and `{}` for empty collections.

## Passing information between steps

Each step sees its own facets and the report files made available to it. Refer to the report filename and actual sections. When adding an exchange, update the writer's output contract and the reader's instructions together. If multiple steps produce the report, update every writer whose result can reach the reader.
