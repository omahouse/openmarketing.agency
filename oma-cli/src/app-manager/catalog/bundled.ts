import { catalogMetadata } from './index';
import { fs, path } from '../core/fs';

// Compiled releases need no adjacent files; source runs use the checkout catalog.
declare const OMA_BUNDLED_CATALOG: Record<string, string>;
const embedded = typeof OMA_BUNDLED_CATALOG === 'undefined' ? undefined : OMA_BUNDLED_CATALOG;
const source = path.resolve(import.meta.dir, '../../../catalog');

export async function bundledCatalogVersion(): Promise<string> {
  return embedded
    ? JSON.parse(Buffer.from(embedded['catalog.json'], 'base64').toString()).version
    : (await catalogMetadata(source)).version;
}

/** The IDs of the apps OMA ships. An operator's own catalog can hold others. */
export async function bundledCatalogApps(): Promise<Set<string>> {
  const names = embedded
    ? Object.keys(embedded).flatMap(name => /^apps\/([a-z][a-z0-9-]*)\//.exec(name)?.[1] ?? [])
    : await fs.readdir(path.join(source, 'apps'));
  return new Set(names);
}

export async function stageBundledCatalog(destination: string): Promise<void> {
  if (!embedded) {
    await fs.cp(source, destination, { recursive: true });
    return;
  }
  for (const [name, base64] of Object.entries(embedded)) {
    const file = path.join(destination, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, Buffer.from(base64, 'base64'), { mode: name.endsWith('.sh') ? 0o755 : 0o644 });
  }
}
