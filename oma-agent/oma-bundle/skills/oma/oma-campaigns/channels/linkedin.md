# LinkedIn: channel rules

Checked 2026-12-25.

## Who publishes
The publisher uses the campaign's authorized official connector and the account the user connected, whatever its name. A company page needs an admin on the connected member; posting as a member uses the member's own permission.

## Rules
- No scraping, automated connection requests, or automated messages.
- Disclose paid partnerships.
- No engagement pods or bought reactions.

## Formats and media
- Text up to 3,000 characters, 1 to 20 images, one video, or a PDF document that LinkedIn shows as a carousel: one page at a time with a page counter.
- Comments are at most 1,250 characters.
- Links work, but posts with an outside link usually reach fewer people: put the link in the [first comment](#first-comment). It carries one short name and no tracking tags ([links that people see](../references/tracked-links.md)).
- Media is a public https link or a published campaign preview file (`preview`). Pictures go to `LINKEDIN_CREATE_LINKED_IN_POST` as `images`, which takes only file references: run `hermes --run-module hermes_cli.oma_campaigns.media upload <id> <revision> --files` and pass each entry's `file` unchanged, in order.

## First comment
A post can carry one first comment, which OMA adds under it as the same account. Save both as one publication: the post's words, a line containing only `---`, then the comment (at most 1,250 characters). The owner sees and approves both. This is where a link goes. LinkedIn shows a post's most relevant comments first and can leave a new one out until the reader picks "Most recent" (seen 2026-12-23). So the post itself says what the link gives and that it is in the first comment, and the comment says something useful of its own, never only a label and a link.

The publisher's `claim` returns the comment as `first_comment`, apart from the post's words in `content.text`:

1. Publish the post with `content.text` only, and keep the URN LinkedIn returns (`urn:li:share:…` or `urn:li:ugcPost:…`).
2. Add the comment with `LINKEDIN_CREATE_COMMENT_ON_POST`: `target_urn` and `object` are that URN, `actor` is the account that posted (`urn:li:person:…` or `urn:li:organization:…`), and `message` is `{"text": first_comment}`, unchanged.
3. When LinkedIn refuses the comment, wait a minute and try once more: a new post can take a moment to accept comments. When the answer is unclear, such as a timeout, read the post's comments first, so the comment never goes out twice.
4. Finish with the post's `provider_id` and `url`, plus `first_comment_id` (the ID LinkedIn returned for the comment), or `first_comment_error` (one plain sentence) when LinkedIn refused it twice. OMA then asks the owner to add the comment. The post is live, so never `retry` it or send it again.

## Replies to comments
LinkedIn shows two levels: a comment, and the replies under it. A reply to a reply also goes under the top comment, after the one it answers, so start it with the person's first name.

Save the reply with `target.type: comment`, `target.id` and `target.url` of the comment it answers, and the post as `target.parent`, with the URN of the live post as its `id`. To send it, use `LINKEDIN_CREATE_COMMENT_ON_POST`:

| Field | Value |
|---|---|
| `target_urn` and `parent_comment` | the **top** comment's URN, in both |
| `object` | the post's `urn:li:share:…` or `urn:li:ugcPost:…`: the `provider_id` OMA recorded when it posted. Never `urn:li:activity:…` |
| `actor` | the account that posted (`urn:li:person:…` or `urn:li:organization:…`) |
| `message` | `{"text": <the approved reply>}`, unchanged |

**The top comment's URN** is in the comment's link, in `commentUrn`, also when the link opens a reply (the reply itself is then in `replyUrn`). Links hold a short form, so write it out in full: `commentUrn=urn:li:comment:(activity:7537,7540)` becomes `urn:li:comment:(urn:li:activity:7537,7540)`.

Without `parent_comment` the words go out as a new comment under the post, where the person gets no answer. So never leave it out, and never send a reply as a new comment because the call was refused. When the post's share or ugcPost URN isn't known (a post OMA didn't make), look for it in the post's link (`-share-…` or `-ugcPost-…`); when it isn't there, or LinkedIn refuses the reply, finish with `next_step: manual`, so the owner gets the approved reply with the comment's link. After an unclear answer, such as a timeout, read the comment's replies first, so the reply never goes out twice.

Finish with the reply's URN (`commentUrn` in the answer) as `provider_id` and the comment's link as `url`.

## Document posts (PDF carousels)
A document post has one media item of `kind: document` (the PDF, with the `title` LinkedIn shows on it) and one picture per page (`kind: image`, `role: page`, in page order). The page pictures are the owner's preview in Approvals; never send them, except in the [fallback](#when-linkedin-refuses-the-document). A document post carries nothing else: no other picture, video or cover. LinkedIn takes a PDF of up to 300 pages and 100 MB; a campaign preview file also holds at most 100 MB.

No Composio tool attaches a document to a post, so the publisher puts the PDF on LinkedIn and then calls LinkedIn's Posts API itself, through the connected account:

1. **Get the PDF's link.** Run `hermes --run-module hermes_cli.oma_campaigns.media upload <id> <revision>`. Its one entry is the document, with its `url`, its `title` and, when Composio hosts it, its `file`. Page pictures aren't in it.
2. **Upload it, owned by the post's author** (the saved `account.id`):
   - A member (`urn:li:person:…`): `LINKEDIN_UPLOAD_DOCUMENT` with `document_url` set to the entry's `url`, or `file` set to its `file`. It returns `document_urn` once LinkedIn has processed the file.
   - A company page (`urn:li:organization:…`): `LINKEDIN_INITIALIZE_DOCUMENT_UPLOAD` with `owner` set to the organization's URN. It returns `document` (the URN) and `upload_url`. In `COMPOSIO_REMOTE_WORKBENCH`, download the PDF from the entry's `url` and `PUT` its bytes to `upload_url` (`requests.put(upload_url, data=pdf)`); if LinkedIn answers 401, send the same `PUT` with the workbench's `proxy_execute` for the `linkedin` toolkit. Then read `LINKEDIN_GET_DOCUMENT` every few seconds until `status` is `AVAILABLE`.
3. **Create the post.** `COMPOSIO_PROXY_EXECUTE` (or `proxy_execute` in the workbench) with toolkit `linkedin`, method `POST`, endpoint `https://api.linkedin.com/rest/posts`, the headers `LinkedIn-Version` and `X-Restli-Protocol-Version: 2.0.0`, and this body:
   ```json
   {"author": "urn:li:organization:5518210",
    "commentary": "Five pricing mistakes from our first year \\(and what we changed\\). Swipe through.\n\n#pricing",
    "visibility": "PUBLIC",
    "distribution": {"feedDistribution": "MAIN_FEED", "targetEntities": [], "thirdPartyDistributionChannels": []},
    "content": {"media": {"id": "urn:li:document:D4E10AQGx2mPq7vR3sA", "title": "5 pricing mistakes from our first year"}},
    "lifecycleState": "PUBLISHED",
    "isReshareDisabledByAuthor": false}
   ```
   - `author` is the saved `account.id`; `content.media.id` the document's URN; `content.media.title` the document's `title` unchanged.
   - `commentary` is the approved text unchanged, written in LinkedIn's little text format: put a backslash before each `\`, `|`, `{`, `}`, `@`, `[`, `]`, `(`, `)`, `<`, `>`, `*`, `_` and `~`, and before a `#` that doesn't start a hashtag. A hashtag such as `#pricing` stays as it is. Without the backslashes LinkedIn cuts or changes the text.
   - `LinkedIn-Version` is the month two months before the current one, as `YYYYMM` (on 19 December 2026: `202610`). If LinkedIn says the version isn't active, use one month earlier.
4. **Record it.** LinkedIn answers 201 with the post's URN in the `x-restli-id` header (`urn:li:share:…` or `urn:li:ugcPost:…`). Finish with that URN as `provider_id` and `https://www.linkedin.com/feed/update/<urn>/` as `url`.

### When LinkedIn refuses the document
Never post the text alone. When the document can't go out (the upload is refused, the document's `status` is `PROCESSING_FAILED`, the Posts API refuses the document, or the call can't be made through the connected account), post the page pictures as a picture post instead:

1. After an unclear outcome, such as a timeout on the post call, look for the post on the account first. Never post twice.
2. Run `hermes --run-module hermes_cli.oma_campaigns.media upload <id> <revision> --pages --files`: one entry per page picture, in page order, each with its `file`.
3. `LINKEDIN_CREATE_LINKED_IN_POST` with the saved `author`, the approved text as `commentary`, and `images`: each page's `file` unchanged, in page order.
4. Finish with `provider_id`, `url` and `note`: one plain sentence for the owner, such as "LinkedIn refused the PDF, so the 8 pages went out as a picture post."

A picture post holds at most 20 pictures. When the document has more than 20 pages, don't fall back: finish with LinkedIn's error and `next_step: revise`.

## When the platform says no
Kinds are explained in `references/social-publishing.md`. A `finish` with `next_step` `manual`, `wait_for_message` or `reconnect` answers `block_card`: your terminal can't write the board, so block your own card with `kanban_block`, kind `needs_input`, and that error as `reason`, then stop. For a wait, `retry` and complete your card.

| What happens | Kind | What to do |
|---|---|---|
| A rate limit or a posting cap | wait | `retry` with the platform's reset time |
| A document's `status` is still `PROCESSING` after about 2 minutes | wait | `retry` 10 minutes later; the next run uploads it again |
| The document is refused or its processing failed | content | Post the pages as pictures ([fallback](#when-linkedin-refuses-the-document)) |
| No admin role on the company page, or the token expired (tokens last about 60 days) | setup | Finish with `next_step: reconnect` |
| Commenting on other people's posts isn't permitted through the API | not allowed | Hand the comment to a person |
| Direct messages aren't available through the API | not allowed | Hand the message to a person |

## Public questions
- Questions about price, stock, sizing, an order, a discount or a complaint get a short public reply that invites the person to message the brand. Don't answer them in full in public.
- A person sends the message from LinkedIn; the API can't.

## Limits
- Suggested starting cadence: up to 1 company post a day.
- Automated messages: 0.

## Sources to re-check
- LinkedIn Marketing API, posts: https://learn.microsoft.com/linkedin/marketing/community-management/shares/posts-api
- LinkedIn Marketing API, comments and nested comments: https://learn.microsoft.com/linkedin/marketing/community-management/shares/comments-api
- LinkedIn Marketing API, documents (100 MB, 300 pages): https://learn.microsoft.com/linkedin/marketing/community-management/shares/documents-api
- LinkedIn little text format (commentary escaping): https://learn.microsoft.com/linkedin/marketing/community-management/shares/little-text-format
- LinkedIn Professional Community Policies: https://www.linkedin.com/legal/professional-community-policies
