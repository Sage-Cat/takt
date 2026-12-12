# Security Review

## Result: REJECT

| finding_id | Seriousity | Location | Issue | The amendment |
|------------|--------|------|------|--------|
| SEC-NEW-rule-size-L14 | Medium | `src/rules.js:14` | There is no size limit on the rule file in the repository, and large rules can increase the provider cost. | Add the fixed size limit. |
| SEC-NEW-terminal-output-L28 | High | `src/render.js:28` | And thats what Im going to show you `ESC` The byte is reached to terminal output. | Reject all control byte. |
| SEC-NEW-symlink-target-L41 | High | `src/load.js:41` | The symbolic link created in the test can be referenced to the external object created in the same test. | Disabling all symbolic links. |
