## Release: say why the production deployment failed

- When the production deployment server refuses a request or cannot be reached, the `deploy-production` job log shows each attempt's HTTP status and the reason the server gave (or the network error and its cause), instead of only "Deployment request failed". A deployment that ends `failed` or `manual_recovery` also shows the reason the server reports with it.
- What the server says is kept to one line of at most 300 printable characters, so an answer cannot start a workflow command or flood the log.
