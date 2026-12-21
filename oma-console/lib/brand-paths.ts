/**
 * Where an old address of a brand or playbook record opens now. The brand's own page and its playbook's used to live at
 * /workspace/brands/<id> and /workspace/playbooks/<id>; everything they showed is on the Brand pages, so old links and
 * agent messages land on the matching tab, with the document, editor or saved notice they asked for.
 */

export function brandPageFor(pathname: string, search: URLSearchParams) {
  const record = /^\/workspace\/(brands|playbooks)\/[^/]+\/?$/.exec(pathname);
  if (!record) return;
  const next = new URLSearchParams();
  const keep = (name: string, allowed: RegExp) => {
    const value = search.get(name);
    if (value !== null && allowed.test(value)) next.set(name, value);
  };
  let path = "/brand";
  if (record[1] === "playbooks") {
    path = "/brand/playbook";
    keep("edit", /^1$/);
    keep("saved", /^1$/);
  } else {
    const view = search.get("view");
    if (search.has("document") || view === "research") {
      path = "/brand/research";
      keep("document", /^[a-f0-9]{16}$/);
    } else if (view === "channels" || view === "assets") {
      path = "/brand/" + view;
    } else {
      keep("edit", /^(?:1|knowledge)$/);
      keep("saved", /^(?:1|knowledge)$/);
    }
  }
  const query = next.toString();
  return query ? path + "?" + query : path;
}
