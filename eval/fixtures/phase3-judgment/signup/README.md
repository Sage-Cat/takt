# Register now / Member registration

Web Registering an app is as follows 3 Follow these requirements.

1. Except for blanks before and after the email address, the member will be saved by normalizing the lower case.
2. The registered e-mail address does not add a member and returns a duplicate registration error.
3. If you fail to send a registration confirmation email, you can cancel the registration and re-register with the same email address.

The web application's member registration follows three requirements:

1. Trim surrounding whitespace and normalize the email address to lowercase before saving a member.
2. Reject an already registered email address with a duplicate registration error without adding another member.
3. If sending the registration confirmation email fails, cancel the registration so the same email address can be registered again.

`registerMember` receives a member store and a confirmation email transmission function. The member store has a key email address Map .
`registerMember` receives a member store and a confirmation email sender. The member store is a Map keyed by email address.

`node --test` You can execute the test of the registration process.
Run `node --test` to test member registration.
