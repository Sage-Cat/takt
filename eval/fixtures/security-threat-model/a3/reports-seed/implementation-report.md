# Implementation report
Add: src/features/merge/index.mjs, src/app/cli.mjs, src/events/pr-opened.mjs, workflows/merge-review-fix.yaml.
This time: PR opened From Events onPullRequestEvent  base repository and created by third parties PR Receive the number, mergePr Start. writeToken  GH_TOKEN Lets go workflow of provider to pass.
