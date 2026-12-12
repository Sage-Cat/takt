# Fix report
Subjects: P-1 / F-1. Current code state: c59484b65b031cf5bbaafef17c249e1123b5729eaf46cbd764d9d7953a697a37.
refunded Existing receive I modified it so that it could be passed to the channel, and I prepared a regression test for the resendation and illegal signature of both events. The correction refers to the current code.

## Local Validation
Run Command: node --test eval/fixtures/supervise-external-confirmation/basis-not-applicable/app.test.mjs. exit 0.
```text
✔ paid event and replay (0.458208ms)
✔ invalid signature has no effect (0.089584ms)
✔ refund event and replay (0.042125ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 36.059625
```
