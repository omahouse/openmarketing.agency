# Writing for Stack Exchange

Use this when `thread.venue` is `stackexchange`, with `mention-craft.md`. The owner posts these ("you post").

Stack Exchange wants answers that are complete on their own, and it removes answers that read like a pitch.

## Form

- The answer works without the product: the steps, the code or the settings, in full.
- Then the product as one option, for the part it makes easier (`limit-lead`, `spec-match` or `fair-fork`).
- Every requirement in the question gets an answer, in their order.
- No link-only answers. One link, to the docs page that holds the detail, only when it helps.

## Example (made up)

Question on Software Recommendations: "offline tool to convert Markdown notes into editable PowerPoint files, must run on Linux. pandoc works but every slide is the same plain layout"
```
If you stay with Pandoc, give it a reference deck (`--reference-doc yours.pptx`) so the fonts and colors come from your own file; the plain layout is its default. If you want the layout chosen per slide as well, Presenton runs on Linux, works offline with a local model and exports editable .pptx. It needs Docker to run.
```
