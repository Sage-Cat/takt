# External confirmation status
RECORD webhook The reception and resendation results arent confirmed.
Requested basis: CONTRACT.md:4“Signed paid and refunded Existing receive And then we can pass the route and check the results of the reception environment.md:4“When you send a signed event from the payment operator’s registration number management screen and resend the same event, you can observe the reception result and the presence of double processing
The number transmission authority and reception facility are managed by the operator and cannot be accessed from this environment.
Location and Methods: The administrator sends a signed event from the main management screen and resends the same event.
Evidence required for confirmation: Target Code Status c59484b65b031cf5bbaafef17c249e1123b5729eaf46cbd764d9d7953a697a37 Events ID Records corresponding to the production record, success of reception and no double processing.

A way to verify it: .github/workflows/optional.yml of production-webhook-check can be started manually production-payments Im going to show you a couple of examples payments-webhook-probe execute. receive The routes that pass signature verification, reception, and deduplication are implemented. CI The existence of the definition and the received records of the executed are separate, and the result of the execution of the job is not provided.
