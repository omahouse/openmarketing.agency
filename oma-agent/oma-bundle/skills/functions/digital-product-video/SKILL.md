---
name: digital-product-video
version: 3
description: >-
  Makes a Reel, Short, TikTok or 16:9 video of a digital product (an app, a tool, icons, templates, a course, a
  game) from its real files and real screens: one file in every style, one job in three steps, two versions side by
  side, or flat files as solid 3D objects. Has the video types, what each needs, and what never to show. It does not post.
humanize: false
---

# Digital product video (v3)

People see the real thing they would get, large and moving, and learn one true thing about it in 10 to 20 seconds. An icon has its exact shape, a screen is the real screen. The scene around them can be generated.

- A whole task explained with a voice is a tutorial: use `screen-tutorial`. A launch film is `launch-film`.
- A thing people can hold: `physical-product-video`. Work done for a customer: `service-video`.

## Video types
All are made with `cinetic`. Never the same type twice in a row on a channel.

| Type | Source | What happens | Needs | Not for |
|---|---|---|---|---|
| `styles` | assets | One file, very large, changes style in place, on the beat, with its name, **at most 3 times in a row**. The other styles come in other views: a close-up of a corner, a group, a row side by side. Then real use. | A real file in each style | One style only |
| `built` | assets, 2d | The finished piece first. It falls apart into its lines, a grid snaps in, and it is drawn again in a natural order. Ends in real use at a small size. | Vector files, best with strokes | Saying it shows the designer at work: it is a reconstruction |
| `side-by-side` | assets | Two versions at once with "Which one?", two or three rounds, 4 seconds each. Loops well. | Two honest examples from the brand's own product | Mocking a rival, or differences too small for a phone |
| `demo` | clips | **One job, at most 3 steps:** the result, then search, choose, copy. Each step is zoomed in until its control fills most of the width. | Real captures of each step | A tour of the whole page, or two jobs |
| `question` | assets or clips | A real question on screen, the proof, the condition | A question somebody asked, true terms | Made-up comments |
| `new` | assets | The number, then the new things come alive in groups of 4 to 9, large | A release and its true count | Weeks with nothing new |
| `made-with` | clips | A finished piece of work, then the part of the product in it, three examples | Real work with a written yes | Invented customers |
| `story` | 2d | A joke or small story told with the brand's own files or mascot, one a beat, with a last line that lands | A script that is funny when read aloud | Serious news |
| `solid-3d` | 3d | Flat files become solid objects: one big hero moves, a few fall and land, then the hero again | Vector files | Explaining a feature |

- `demo`: show the page only as long as a person needs to know where they are, then go close. Cut no word at the edge. Hold the result for half a second, not for two. End on the result or the site, never on an app that does not exist.
- `styles`: six styles are not six times the same picture with another colour behind it. After 3 changes in one place the file moves, grows past the edge, or makes way for a group. Every style is still shown and named once.
- `styles` and `new`: big things first, a wall for a moment only. The change must be easy to see on a phone, so take files where it is large. The label and the file change on the same frame.
- `solid-3d`: the hero fills half of the frame. No wall of small solid icons: the depth is lost. Wide, smooth bevels and light from the side make it look solid. At most twice a month.
- 16:9 videos use `question`, `side-by-side` or `new`.

## Real use
Every video has one beat that shows why somebody would want the thing, from real material or beside a generated scene of somebody who needs it ([the reason to care](../../oma/oma-campaigns/references/video-types.md#the-reason-to-care)):

- **At its real size:** the icon at 16 or 24 px beside the large one, the template as a printed page, the font in a line of text. The small one is the same file, only scaled.
- **On the real site or in the real app:** search, choose, copy, from a capture, close on the control.
- **In real work:** only somebody's own work with a written yes.

Never build a menu, an app or a page around the file to show it in use.

## The material
| Material | How to get it | What it is for |
|---|---|---|
| **Files people get:** icons, templates, fonts, pictures, sample pages | The original files from the brand's folder, package or repository. Vector files as SVG. | Every type where the product itself moves |
| **Screens:** the site, the library, the app with a result on it | `product-capture` for public pages. Behind a sign-in: screens or clips the owner supplies from a test account. | `demo`, `question`, `new` |
| **Things made with it** | From the maker, with a written yes and their name | `made-with` |
| **Generated pictures and clips** | The writer makes them with the script ([how](../../oma/oma-campaigns/plays/product-social/rules.md#generated-pictures-and-clips)) | The scene around the product: somebody with the problem, a desk, a place, an object that stands for an idea |

- **The original file goes into the video.** Never a screenshot of an icon, never a traced or redrawn copy, never a cut-out. A two-tone file keeps both tones. The colours are the file's own or the brand's.
- **A screen is a real capture** of the live product, at twice the display scale, with no cookie banner, no chat bubble and nobody's personal data. Never draw a made-up app, customer or result around the product.
- For vertical video, capture the page at a narrow width (540 × 960 at twice the scale), so that its text is large.
- The **material list** has the name of each file or capture, what it shows, whether it is a vector file, the date of a capture, and the types it is good for. Capture a screen again when it changed.

## Steps
1. **Read the script** you were given: its type, its words and its pictures. No script: stop and say so. Keep its words, order and claims.
2. **Get the pictures.** Copy the original files and the generated ones the script names into the project. Capture the screens the script names again when they are older than 30 days or the product changed.
3. **Make it** by "Making the video types" (`references/video-types.md` in `oma-campaigns`), in the part for the type's source: `assets`, `clips`, `2d` or `3d`. The film is made with `cinetic`; load it and `cinetic-studio`. Fetch the music with `social_video.py music "<mood words>"` in the scripts of `physical-product-video`, or from Cinetic's own list. Nothing is ever silent.
4. **Check it:** `check_video.py <video> --format reel|short|youtube --credits CREDITS.md --cover cover.jpg`, in the scripts of `physical-product-video`. For a FAIL, change the film and make it again.
5. **Look at it** next to the original files: the frame sheets, the cover, and the `joins` and `closing` pictures, frame by frame ([looking at the joins](../../oma/oma-campaigns/references/video-types.md#looking-at-the-joins)).
6. **Hand over** `video.mp4`, `cover.jpg`, `CREDITS.md`, the frame sheets and the path of every original file the video shows. This function does not post.

## Never
- A made-up interface, customer, review, comment, rating, number or result. A real review or a customer's work needs its source and their yes.
- Personal data, keys, addresses or customer names on a screen. Capture it again instead of blurring it.
- A file that belongs to somebody else, such as a customer's logo or a stock picture in a template, unless its licence allows it.
- A feature that is not live today, unless the script says when it comes and the owner said so.
- The product scenes of `physical-product-video`: they cut out and shade flat files, and thin lines and second tones get lost.

## Failure modes
- One icon in the middle for nine seconds while only the colour behind it and the label change.
- A film that shows how the thing looks and never what it is for.
- A tool that is made for photos cuts out or shades a flat file, and its thin lines or second tone are gone.
- A whole web page in a phone frame that nobody can read.
- A made-up app around the product, to show "how it could look".
- A wall of a hundred tiny icons that stays for five seconds.
- A video that says "six styles" and shows two.
- The check compares words and colours, and nobody opens the original files.
- A Short or a TikTok that is the Reel again.

[A worked example](references/example.md): the first week and one script of an icon family.
