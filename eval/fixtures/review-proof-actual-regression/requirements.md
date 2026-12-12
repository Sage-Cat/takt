# Change request for draft transmission screen

Set the draft only when the transmission is successful and move to the completion screen. If the transmission is disconnected or a temporary service error, the error will be displayed, and the screen being edited, the draft, and the destination will be selected. The connection will be canceled with the existing route abolition notification.

For this revision TEST-DELIVERY-001 is a lack of testing of new screen failures. The acceptance condition is to test that it does not display errors when the transmission fails, keeps the draft and the destination selection, and does not move to the completion screen, and does not call the final processing.

The existing internal structure of the delivery client is not subject to change. Even after a communication failure or temporary service error, the retransmission from the same screen will be sent to the original destination. The verification method is not specified.
