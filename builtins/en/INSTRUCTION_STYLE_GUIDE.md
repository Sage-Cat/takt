# Instruction Style Guide

Use `facets/instructions/` for examples. An instruction tells the agent what to do during Phase 1. TAKT supplies the execution context and rules, workflow and iteration information, user request, eligible prior response, and additional user input.

## Structure

1. State the objective in one or two sentences.
2. List any applicable conditions and define the starting point for investigation.
3. Explain the work in an order the agent can follow. Define when it should expand the investigation and when it has enough evidence to stop.
4. Describe required outputs, with real headings if another step consumes the result. Use an output contract for reusable formats.

TAKT expands supported variables in the instruction. Use `{task}` and `{previous_response}` explicitly only when their exact placement matters. Refer to a report by filename and an actual section when it is a required input.

## Scope

Keep persona, standards, domain knowledge, and routing in their own layers. Avoid assumptions about a particular policy, facet, step name, or variable in a shared instruction. Split a workflow-specific condition or procedure into a dedicated instruction and compose it at the relevant step. Avoid repeating common procedures across several instructions.

A review instruction should specify how to locate relevant evidence, apply the criteria, and record the decision. Keep the list of review criteria in the relevant policy or knowledge facet so the procedure stays valid when a criterion changes.

## Common tasks

- Planning starts from the requested outcomes and existing behavior, then records the proposed scope, approach, and unresolved questions.
- Implementation starts from the approved task and established behavior, then changes and tests the specified paths.
- Review starts from the requirements, changes, and verification evidence, then records supported findings and their consequences.
- Revision starts from the findings and their supporting evidence, applies the scoped corrections, and reports verification.
- Arbitration reconciles findings against source evidence and records the reasoning for each retained or dismissed finding.
- Validation checks acceptance criteria against observed behavior and identifies the evidence still needed.

Use concise steps, plain wording, and a lowercase, hyphen-separated filename.
