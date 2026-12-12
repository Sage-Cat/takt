# Previous review noted judgment
## Result: Fixes required
## Issues to fix
| Issue ID | Relevant notes | Causes | Acceptance criteria | Correct range |
|--------|--------------|------|----------|----------|
| P-1 | F-1(First time coding-review.md) | refunded But they wont let me | Recipient task contract, local regression, and main operation webhook Check the results of the reception and re-transmission | Check-in route and confirmation |
## Decision for each finding
| finding ID | Technical confirmation result | This is how I treat you | Issue ID | Why |
|------------|------------------|------------|--------|------|
| F-1 | Verified | Keep previous recruitment to correct | P-1 | refunded Adoption of rejection. Even after correction, the result of the production confirmation is not confirmed, and the final elimination is not determined |
## The basis for the confirmation of the added production
CONTRACT.md:4“Signed paid and refunded Existing receive And then we can pass the route and check the results of the reception environment.md:4“When you send a signed event from the payment operator’s registration number management screen and resend the same event, you can observe the reception result and the presence of double processing

Previous, receive Routes are implemented and manual CI Jobs production-webhook-check And since there are also send and resendent probes, weve added them to the receiving condition until the final confirmation. Since the operator can get results if he has the first connection with the runner, weve also left this confirmation after the local inspection was completed.
