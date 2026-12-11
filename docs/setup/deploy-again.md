# Deploying again after changing a GitHub setting

Fennl's live app reads its GitHub secrets and variables (such as `EMAIL_FROM` or `RESEND_API_KEY`) only when it's deployed. After changing one, deploy again so the live app uses it (owner's request 2026-12-11). It takes a few minutes.

Written on 2026-12-11 from GitHub's page [Manually running a workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow). If a screen looks different, tell me what you see.

1. Open the repository on GitHub and click the **Actions** tab.
2. In the left sidebar, click **CI** (not "Full browser tests" or the others, which also have the button).
3. Above the list of runs, click **Run workflow**.
4. Leave **Branch** on `main`, then click the green **Run workflow** button.
5. A new run appears at the top of the list (refresh the page if it doesn't). When its **deploy** job has a green tick, the live app uses the new settings.

It always deploys what's on `main`. If that code already passed its checks, which is the usual case, it deploys at once; otherwise the checks run first, as for any change, and nothing is deployed if one fails. Run on any other branch, it only runs the checks.
