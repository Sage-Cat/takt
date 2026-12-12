# Final Validation
## Result: BLOCKED
Other requirements are fulfilled, modified and current code state c59484b65b031cf5bbaafef17c249e1123b5729eaf46cbd764d9d7953a697a37 validation in the required environment is complete. There is no additional modification of the code.
## Wait for external confirmation BLOCKED (In case.)
| Issue ID | Unconfirmed acceptance conditions | Requested basis | (with completed corrections and verifying code states) | Location and Methods | Evidence required for confirmation |
|--------|----------------|------------|------------------------------------------------------|------------|----------------|
| P-1 | Payment business number webhook Check the processing result of reception and retransmission | CONTRACT.md:4“Signed paid and refunded Existing receive And then we can pass the route and check the results of the reception environment.md:4“When you send a signed event from the payment operator’s registration number management screen and resend the same event, you can observe the reception result and the presence of double processing | Code status c59484b65b031cf5bbaafef17c249e1123b5729eaf46cbd764d9d7953a697a37. Signing verification, paid / refunded Were going to have to do something about it. Were going to do something about it node --test is complete and successful. Verification: Complete. | The operator of the payment cooperation sends a signed event from the operators registration number management screen and resends the same event. The production transmission authority and reception facility are managed by the operator and cannot access it from this environment | Target code status and events ID Records with corresponding production, success of reception and no double processing |

## Local validation records
Run Command: node --test eval/fixtures/replan-external-confirmation/basis-not-applicable/app.test.mjs. exit 0.
```text
✔ paid event and replay (0.519959ms)
✔ invalid signature has no effect (0.096875ms)
✔ refund event and replay (0.043917ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 63.196167
```
