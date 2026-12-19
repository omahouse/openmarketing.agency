/**
 * A LinkedIn document post: one PDF, which LinkedIn shows one page at a time under the document's title. The draft
 * carries the document and a picture of each page (role "page"); the publisher sends only the document, so the page
 * pictures exist only for the preview. On any other network page pictures are ordinary pictures of the post.
 */

type Media = { kind: string; url: string; alt: string; role?: string; title?: string };

export type DocumentPost<M extends Media> = {
  /** The title LinkedIn shows above the pages. */
  title: string;
  /** Every page, with or without a picture to show. */
  pages: M[];
  /** The pages the reviewer can see, in order. */
  shown: M[];
};

/** The document a LinkedIn draft posts, with its pages; nothing for another network or a post without a document. */
export function documentPost<M extends Media>(platform: string, media: M[]): DocumentPost<M> | undefined {
  if (platform !== "linkedin") return undefined;
  const file = media.find(({ kind }) => kind === "document");
  if (!file) return undefined;
  const pages = media.filter(({ kind, role }) => kind === "image" && role === "page");
  return { title: file.title || file.alt || "Document", pages, shown: pages.filter(({ url }) => url) };
}

/** "1 page", "7 pages". */
export function pageCount(count: number) {
  return `${count} ${count === 1 ? "page" : "pages"}`;
}
