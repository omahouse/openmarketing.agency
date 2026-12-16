# Docs: channel rules

Checked 2026-12-16.

## Who publishes
Use the campaign's connected repository integration (for example GitHub) to open a pull request against the brand's documentation repository. Follow the [destination and blocker rules](README.md). A maintainer merges it; OMA never pushes to the default branch. When no docs repository is connected, publish the guide on the blog instead (`blog.md`), or record the blocker.

## Rules
- Follow the repository's own contribution guide, file layout, front matter and style. Read them before the first pull request.
- One task per pull request: the guide page, its screenshots, and the link from the nearest index page. No unrelated edits.
- Every step names each control as the product labels it today. Screenshots come from the real product, at the version the guide describes.
- Never put customer data, real people's emails, keys or tokens in text or screenshots.
- A video embed uses the published video's URL; never commit video files to the repository.

## Limits
- At most 2 open pull requests from OMA at a time. Wait for a review before opening more.

## Sources to re-check
- GitHub, creating a pull request: https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/creating-a-pull-request
