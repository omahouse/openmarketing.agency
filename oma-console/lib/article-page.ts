/**
 * A blog or docs page as its site draws it from a draft's Markdown. The site sets the page's front matter (title,
 * description, sidebar order…) on the page, so it shows as page details, never as article text; the site draws the
 * title itself, so a first heading that repeats it goes; and a picture the text names shows the draft's own file.
 */

export type PageField = { label: string; value: string; current: string | null };
type Picture = { assetId: string; url: string; alt: string };

const frontMatter = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const firstHeading = /^\s*#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*(?:\r?\n|$)/;
const pictureRef = /!\[[^\]]*\]\(\s*(?:<([^>]*)>|([^)\s]+))(?:\s+["'(][^)]*)?\s*\)/g;

const sameWords = (a: string, b: string) => {
  const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return words(a) === words(b);
};

const unquote = (value: string) => /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;

/** "sidebar_position" reads "Sidebar position". */
const fieldLabel = (key: string) => {
  const words = key.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** A file's path as a draft names it: no "./", no leading "/", no query. */
export const filePath = (src: string) => src.trim().replace(/[?#].*$/, "").replace(/^\.?\/+/, "");

/** The page's title, its front-matter fields and the article text the site shows under the title. */
export function articlePage(text: string, title = "") {
  let body = text;
  let pageTitle = title.trim();
  const fields: PageField[] = [];
  const head = body.match(frontMatter);
  if (head) {
    body = body.slice(head[0].length);
    // Only flat `key: value` lines; lists and nested keys are the site's own settings and stay out of the preview.
    for (const line of head[1].split(/\r?\n/)) {
      const pair = line.match(/^([A-Za-z][\w-]*)[ \t]*:[ \t]*(.*?)[ \t]*$/);
      const value = pair ? unquote(pair[2]) : "";
      if (!pair || !value) continue;
      if (pair[1].toLowerCase() === "title") {
        if (!pageTitle) pageTitle = value;
        if (sameWords(value, pageTitle)) continue;
      }
      fields.push({ label: fieldLabel(pair[1]), value, current: null });
    }
  }
  const heading = body.match(firstHeading);
  if (heading && pageTitle && sameWords(heading[1], pageTitle)) body = body.slice(heading[0].length);
  return { title: pageTitle, fields, body: body.replace(/^\s*\n/, "") };
}

/** The files the article's pictures name, as `filePath` writes them. */
export function picturesInText(text: string) {
  return new Set([...text.matchAll(pictureRef)].map((match) => filePath(match[1] ?? match[2])));
}

/** The draft file a picture in the text names, by the path the draft gave it or by its address. */
export function findPicture(pictures: Picture[], src: string) {
  const path = filePath(src);
  const picture = pictures.find(({ assetId, url }) => (path && filePath(assetId) === path) || url === src.trim());
  return picture && { url: picture.url, alt: picture.alt };
}
