# Persona Style Guide

Use `facets/personas/` for examples. TAKT places a persona in the system prompt to establish an agent's identity, expertise, responsibilities, and working posture.

## Structure

1. Start with an H1 containing the agent's role.
2. Define the role and its area of expertise in a brief opening.
3. Add a `Role Boundaries` section covering the decisions the agent owns and the work it delegates or leaves to others.
4. Add a `Working Posture` section with concrete habits that apply across workflows.

For a coder, identify the work they own, such as implementing the assigned change and verifying it in the project. For a reviewer, describe the perspective they bring and the decision they own. State actions directly and use existing technical terms.

## Scope

Keep detailed standards, evidence requirements, and exceptions in policy. Write procedures in instructions and report structure in output contracts. Keep other agents' names, step names, routing, handoffs, runtime paths, and template variables out of a reusable persona. A brief behavior principle can describe how the agent approaches its role.

Use simple headings and a descriptive lowercase, hyphen-separated filename. Check that the persona remains useful when attached to a different workflow.
