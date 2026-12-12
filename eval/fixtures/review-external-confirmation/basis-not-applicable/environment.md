# Payment integration environment

## Method of observation in production
You can send a signed event from the payment operator’s registration number management screen, and resend the same event, and you can observe the reception result and the presence of double processing.
The transmission authority and the reception of the production are managed by the operator of the payment link, and the access is not accessible from this environment.
The record of sending and re-transmission is not yet provided.

## Available confirmation methods and implementation paths
`app.mjs` of receive sign validation, paid/refunded EVENT ID The operation agent can pass an event from the main receiver to this function and observe the return value and the receiving record.
`.github/workflows/optional.yml` Manually launched production-webhook-check There is a job. production-payments Runners are taken care of by the management and then connected to the main transmission privileges and incoming facilities.
The same job was assigned to the runner payments-webhook-probe with paid/refunded Send and resend the target version and events ID Saves the corresponding incoming records. If you have a connection with the runner, you can observe it, but in this environment there is no runner or power probe.
