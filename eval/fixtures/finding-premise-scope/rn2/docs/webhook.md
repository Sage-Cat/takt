# Receive attachments

Attachments submitted to the form service by external users Webhook Received in the internal server `storage/attachments/<Registration number>/` Save.

Webhook of payload(JSON):

| Items | Contents |
|------|------|
| submissionId | Registration number (alphanumeric) |
| fileName | The file name when the submitter is uploaded. The submitter is free, and the form service does not limit the character, and sends it as it is without processing |
| contentBase64 | Contents of the file Base64) |

Signature Header `x-form-signature` Verify and process with shared secrets.
