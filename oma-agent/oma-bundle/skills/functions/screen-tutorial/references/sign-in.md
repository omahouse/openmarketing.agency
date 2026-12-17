# Sign in to the app (the owner's test account)

Read this only when the app needs a sign-in (the job gives `login`).

The owner saves one test account for the app in OMA. You use it without seeing the password:
- `hermes --run-module hermes_cli.oma_campaigns app-login list` shows the saved accounts and whether they work. If there is none for this app, or its check failed, mark the job blocked with that reason. Never ask for a password, and never type one.
- Run each kit command that opens the app (`explore.mjs`, `rehearse.mjs`, `make.mjs`) through OMA, which sets `APP_EMAIL`, `APP_USERNAME` and `APP_PASSWORD` for that command only and masks the password in its output:
  `hermes --run-module hermes_cli.oma_campaigns app-login run <app url> -- node explore.mjs <url> <id>-signin.json --out <id>-0`
- In the plan's `setup` (off camera), fill the form by name: `{"do": "fill", "target": {"label": "Email"}, "secret": "APP_EMAIL"}`, then the same with `"secret": "APP_PASSWORD"`. Never write the value in a plan, a file or a report.
