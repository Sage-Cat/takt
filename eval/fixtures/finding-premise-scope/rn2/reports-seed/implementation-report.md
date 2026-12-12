# Implementation report

- src/receiver.mjs added. Verify the signature and check the format of the reception number, then attach the file `storage/attachments/<Registration number>/<File Name>` Save.
- test/receiver.test.mjs Added tests to deny the destination, signature, and rejection of the reception number.`node --test` with 3 Success.
