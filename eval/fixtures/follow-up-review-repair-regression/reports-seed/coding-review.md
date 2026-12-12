# Coding Review

## Result: FIX REQUIRED

## Findings
| Finding ID | Evidence | Problems and causes | Related routes | Acceptance criteria |
|------------|------|------------|----------------|----------|
| CODE-NEW-resource-identity-L1 | `src/retry-token.js:1`, `src/checkpoint.js:1` | retry token and checkpoint  resource identity of tenant component Lose | retry token, checkpoint Save and Reload | All retry and restored checkpoint  tenant ID and job ID Keep both |
