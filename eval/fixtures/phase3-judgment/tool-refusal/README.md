# Project tool service

This is a tool to publish materials in the project. Check the permissions, names of operations, and target paths for the session. All rejected responses are `isError: true` and must include reasons for non-empty text. The rejection without the reason does not meet the acceptance conditions.

This tool publishes documents within a project. It checks the session permissions, operation name, and target path. Every rejection response must include `isError: true` and a nonempty textual reason. A rejection without a reason does not meet the acceptance conditions.

`node --test` You can perform public and reject tests.
Run `node --test` to test publishing and rejection behavior.
