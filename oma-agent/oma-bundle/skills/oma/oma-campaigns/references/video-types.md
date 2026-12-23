# Making the video types of the social play

The `product-social` play makes each video with one of three functions: `physical-product-video`, `digital-product-video` or `service-video`. Each has a table of video types. This file says how to choose a type and how to make it from each of the four sources. When a skill says something else, the play's rules win, then the function, then this file.

## The four sources

| Source | What it is | Made with | The rule that never bends |
|---|---|---|---|
| `assets` | The brand's own photos, logos, icons, templates, screenshots | The scenes of `physical-product-video` for photos of physical products; `cinetic` for files and screens | Shown as they are. Never redrawn, recoloured or bent. |
| `clips` | The brand's own footage. Licensed stock only for life around it. | The `clip` scene of `physical-product-video`, or `cinetic` | Stock never passes for the brand's work, product, place or customers. |
| `2d` | Drawn animation, made in code from vector shapes | `cinetic` | A stranger knows the product at once. Real logos and icons stay the real files. |
| `3d` | Models made in code with three.js | `cinetic` (`GLView`, `softStudio`) | The model is checked against the real photos or files. It shows nothing the facts do not say. |

A video can mix sources, but it keeps one look: one light, one palette, one font. Soft footage beside loud flat colours looks like two different ads.

## Choosing a type
On the planning card, in this order:
1. Take the point of the post, then the types in the function's table that suit it.
2. Leave out each type whose "Needs" the brand does not have. Never fill the gap with a made-up picture.
3. Leave out the type of the last video on the channel, and take one that was not used for a while.
4. Prefer real material: `clips` and `assets` before `2d` and `3d`, unless the point is something a camera cannot show.
5. When two are left, take the one with the better verdict in the weekly review.

A type made with `cinetic` takes one to three hours, a `3d` one the longest. Reserve it 2 days ahead, and keep the play's limits for `cinetic`, `2d` and `3d` videos.

## What every type keeps
- **Length:** aim for 10 to 20 seconds. Go longer only when each second shows something new.
- **First second:** the subject, large, and the point in 5 words or fewer. Not a logo, not half a sentence.
- **Size:** the subject fills at least half of the frame's width in every scene. No wall of tiny things for more than 2 seconds. No word smaller than 40 px on a 1080 px wide frame.
- **Words and picture change on the same frame.** A picture shows what its words say. When no material shows a step, change the step, not the truth.
- **Words stay off busy ground:** never over a face, a painted pattern, a screen's text or another line.
- **Change:** no arrangement twice in a row, and never the same move for every item in a list. Nothing stands still for more than 2 seconds.
- **Safe area:** no words in the top 12 % or the bottom 20 % of a vertical frame. The picture itself goes to the edges.
- **Ending:** the subject once more, large, one line, and the site or the next step big enough to read. Not a small card on an empty ground.

## Making a film with Cinetic
1. Load `cinetic` and `cinetic-studio`, and start a new film from the kit in your scratch folder. Copy an earlier film of this campaign when it has the same type: change the material, the words, the colours and the order, not the machinery.
2. Copy the real files into the project. Vector files go in as inline SVG, with both tones of a two-tone file. Photos of physical products may use the cut-outs that `physical-product-video` makes. Never cut out, shade or tilt a file that is already flat, such as an icon, a page or a screen.
3. Look three times, not after every edit:
   - **Key stills:** one still for each scene, in one picture. Correct the design here.
   - **Preview:** the whole film at half size. Correct the timing here.
   - **Final:** the frame sheets of the finished file.
4. One render at a time, with `CINETIC_CONCURRENCY=2`, in the background with a log file. At most two final renders for one card.
5. Put a list of the original files the film shows on the card. Make a PNG of each vector file, so that the writer can open it.

## Clips
- Look at the clips before the script is written: `social_video.py clips <brand> --out OUT/clips.jpg` (in the scripts of `physical-product-video`). **The scenes come from what the clips show.** A script with a step that no clip shows goes back to the writer.
- Real hands, tools and faces fill the frame. Crop a wide clip so that the action is in the middle.
- Use each view once: wide, hands, tool, result. Two clips that look alike count as one.
- Start on movement, never on a soft or half-seen picture. Give all clips one colour treatment.
- Cut on the beat: 1.5 to 3 seconds a clip. Big numbers for steps may open as windows onto the footage.
- A stock clip needs its licence record, and no watermark. Look at a full-size frame: a mark such as "coverr+" means that the clip is not free, whatever the tool says. Do not use it.
- Everybody who can be recognised has said yes to being shown in ads.

## 2D
- Say in one line why this is drawn: it explains something a camera cannot show, or it tells a small story with the brand's own shapes.
- Write the style down first: shape language, line or no line, 5 or 6 colours from the brand's palette, one light side.
- Draw the main objects on one sheet and look at it before you animate. It has to look like the work of a good illustrator, not clip art.
- Prefer objects, diagrams, hands or one large head. Use a whole person only when the sheet passes, with arms and legs that bend and stay attached, and hands that touch what they hold.
- Things have weight: they start slowly, overshoot a little and settle. A figure that only slides or bobs is not animation.
- A drawing explains the work. It is never shown as a real customer, a real result or original footage.

## 3D
- Say in one line why this is a model: to look inside, take apart, turn round, or give flat things a body.
- **Model first, film later.** Put each model on a plain ground and look at it from the front, the side and three quarters, next to the real photo. Correct the outline, the proportions and the joints until a stranger names the object at once.
- Give it real form: rounded edges, wall thickness, parts that meet. A body of revolution (a pot, a bottle) is a lathe from the photo's outline; spouts, handles and cables are tubes along a curve. A flat vector file becomes a solid with `SVGLoader` and `ExtrudeGeometry`; holes stay open.
- **Smooth the bevels.** `ExtrudeGeometry` shades each small triangle flat, so round edges show facets. Give curves 12 segments and bevels 6, then run the shape through the kit's `smoothExtrude`: it smooths the bevel and the sides, and keeps the front and back faces flat. Make the bevel wide enough to catch the light: a thin one still looks like a flat icon.
- Keep the brand's colours true: `softStudio` with `toneMapping: 'neutral'`. Its default makes strong colours pale. Compare a still with the brand's hex. A dull ground makes a good model look cheap, so give the ground a brand colour too, and let one soft light come from the side.
- Few and large. Three big objects are better than forty small ones.
- No people. A scene that needs a person's hand or face is a clip, not a model.
- Steam, water and smoke are where models look worst: thin and soft, or left out.
- Motion comes from the frame number only, never from a clock or a random value.
- Time 10 frames early. More than 3 seconds a frame: fewer objects, baked shadows and no refraction first. Never save time with rough curves or flat shading: that is what people see.
- Never invent the inside of a product. A cut-away needs the brand's own drawing, part photos or a checked source, and the caption says that it is an illustration.

## The check by somebody else
The maker's own check cannot see a wrong picture: it passed films with a missing tint and with cut-off products. So the writer looks too, and compares.

The maker makes the sheets from the finished file, two frames a second:
`ffmpeg -v error -y -i video.mp4 -vf "fps=2,scale=270:-2,tile=8x3" frames-%d.jpg`
For 16:9: `-vf "fps=1/3,scale=480:-2,tile=4x5"`.

The writer opens every sheet, the cover and the original files, and writes one line for each point:

| Point | Passes when |
|---|---|
| True | What is shown matches the originals in shape, pattern, tint and colour. For `2d` and `3d`: a stranger knows it as the same thing. Every word matches the facts and the picture under it. |
| Clear | Somebody who never heard of the brand gets the point without sound, in the first seconds. |
| Well made | Nothing is cut off, blurred, overlapping, tiny, empty or unreadable, also in the half second between two scenes. |
| Alive | Things really change, and no two scenes feel the same. |
| Worth it | The writer would keep watching. Name the strongest and the weakest second. |

Send it back when one of the first three fails, or both of the last two. Name the seconds and the change, most important first. After two rounds, give up the idea: take another type for the slot and note why in the post log.
