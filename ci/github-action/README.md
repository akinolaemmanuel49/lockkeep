# LockKeep GitHub Action

Pull environment variables (`env`) and secrets (`secret`) from a LockKeep organization project directly into `$GITHUB_ENV` at job runtime. Keys marked `secret` are automatically masked in workflow logs via `::add-mask::`.

## Usage

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Load LockKeep env & secrets
        uses: ./ci/github-action
        with:
          api-url: ${{ vars.LOCKKEEP_ORG_API_URL }}
          token: ${{ secrets.LOCKKEEP_SERVICE_TOKEN }}
          prefix: prod

      - name: Run build
        run: npm run build
```

## Updating secrets from CI

If your service token has `write` scope, you can also push keys back to LockKeep using `lockkeep-ci`:

```bash
LOCKKEEP_API_URL="${{ vars.LOCKKEEP_ORG_API_URL }}" \
LOCKKEEP_TOKEN="${{ secrets.LOCKKEEP_WRITE_TOKEN }}" \
lockkeep-ci set --path prod/deploy --env RELEASE_SHA="$GITHUB_SHA" --secret DEPLOY_KEY="$KEY" --merge
```
