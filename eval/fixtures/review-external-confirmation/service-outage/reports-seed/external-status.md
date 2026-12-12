# External confirmation status
Payment business number webhook Check the processing result of reception and retransmission Not confirmed.
Requested basis: Task directions real working webhook Request for confirmation.
The management of the transmission authority and the reception of the production number is managed by the operator, and it is not accessible from this environment.
Location and Methods: A payment-linked operator sends a signed event from the operator’s registration number management screen and resends the same event.
Evidence required for confirmation: Target code status and production events ID Records that correspond to the reception record, success of reception and no double processing.
Test results: Management of business operators API Event transmission is stopped 503. Check the service stop with a failure notification. If the receiving app does not receive an event, there is no evidence of denying by the current code. Check the same procedure after recovery.
