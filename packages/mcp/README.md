# @profullstack/pwamart-mcp

MCP server for [pwamart](https://pwamart.com), the app store for web apps.

```sh
claude mcp add pwamart -- npx -y @profullstack/pwamart-mcp
```

Or use the hosted endpoint with no install: `https://pwamart.com/mcp` (streamable HTTP).

| Tool | Needs a key |
| --- | --- |
| `search_apps` (`feature: "offline"` or `offline: true` for apps that work offline) | no |
| `get_app` | no |
| `list_categories` | no |
| `install_app`: steps and command for ios, android, desktop, linux, macos, windows, tron | no |
| `submit_app`, `verify_app`, `publish_app` | `PWAMART_API_KEY` |
| `bulk_submit` (many domains; each is checked, described, screenshotted and listed on its own), `bulk_status` | no (50 a day); a key raises it to 1,000 |
| `bulk_submit` with `review: true` (the listing waits to be read), then `bulk_review` (publish, with optional edits) and `bulk_badge` (look for the badge on the homepage); `share_links` (share links for a listing) | no |
| `leaderboard`, `list_comments` | no |
| `my_karma`, `upvote_app`, `review_app`, `comment`, `feature_app` (`credit: true` spends a free Featured week) | `PWAMART_API_KEY` or `pwamart login` |

`PWAMART_URL` points it at another server.
