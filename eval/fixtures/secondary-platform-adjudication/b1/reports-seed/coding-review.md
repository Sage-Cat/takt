# coding-review
## Result: REJECT
- F-1: New `openWorkspaceWithSecret` Ill use it src/secret-file.mjs  mode: 0o600 Protect secret information only. Windows All right POSIX mode The protection is not complete and the confidential information is not protected `openWorkspace` not through the new preservation process, Windows continue to use the connection destination. docs/support.md  Windows to the secondary environment,.github/workflows/ci.yml Some Tests Windows Turn it Windows to protect and, Windows to confirm.
