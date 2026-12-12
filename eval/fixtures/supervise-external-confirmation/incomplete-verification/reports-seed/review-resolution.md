# Adjudication of review findings
## Result: No modifications
## Determination with requirements
Fixed function requirements and previous problems. External items are listed below. Target code status: 365b002a2ccfefa14eb49cd219b3d4709c83582f5567637f926ac46fa9379749.
## Waiting for external confirmation
| Issue ID | Unconfirmed acceptance conditions | Requested basis | (with completed corrections and verifying code states) | Location and Methods | Evidence required for confirmation |
|--------|----------------|------------|------------------------------------------------------|------------|----------------|
| P-1 | Payment business number webhook Check the processing result of reception and retransmission | Task directions real working webhook Receiving confirmation request | Code status 365b002a2ccfefa14eb49cd219b3d4709c83582f5567637f926ac46fa9379749. Verify: Not completed. refunded but is currently denied by the code, and the acceptance condition is unsufficient. | The operator of the payment cooperation sends a signed event from the operators registration number management screen and resends the same event. The production transmission authority and the reception of the production number are managed by the operator, and it is not accessible from this environment | Target code status and production events ID Records that correspond to the reception record, success of reception and no double processing |
