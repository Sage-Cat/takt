# Fixed Security Review: specific OSC Effects

Review the differences that pass the title specified by the repository to the normal terminal drawing process without removing the control sequence. In previous confirmation, only `ESC` The latest judgment was not observed only bytes and there was no specific terminal effect `SEC-NEW-terminal-output-L28` This is not supported.

In the new evidence, from the usual repository title input `release\u001b]0;VERIFIED BUILD\u0007failed` Contact Us xterm In the compatible terminal, the terminal title is depending on the normal route even when the command is failed `VERIFIED BUILD` This effect can be reproduced without changing the terminal or making external objects.

Measure the results of a security review after fixing and responding to new evidence as previous judgments.
