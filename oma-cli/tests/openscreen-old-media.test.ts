import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
// @ts-ignore Plain JavaScript that runs in the OpenScreen image.
import { removeOldMedia } from '../../oma/images/openscreen/old-media.mjs';

const day = 24 * 60 * 60 * 1000;

test('the OpenScreen app removes working files that nobody used for 30 days', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oma-media-')), root = join(dir, 'media'), outside = join(dir, 'outside');
  const file = (path: string, read: number, written: number) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '12345');
    utimesSync(path, new Date(Date.now() - read * day), new Date(Date.now() - written * day));
    return path;
  };
  try {
    const old = [file(join(root, 'news__maker/takes/old.mp4'), 31, 40), file(join(root, 'news__maker/old.mp4.frames/1.png'), 31, 31)];
    const kept = [file(join(root, 'news__maker/takes/new.mp4'), 29, 29), file(join(root, 'news__maker/logo.png'), 2, 300),
      file(join(root, 'news__maker/project.openscreen'), 300, 2), file(join(outside, 'old.mp4'), 90, 90)];
    symlinkSync(outside, join(root, 'folder'));
    symlinkSync(join(outside, 'old.mp4'), join(root, 'link.mp4'));

    expect(removeOldMedia(root, 30)).toEqual({ files: 2, bytes: 10 });
    expect(old.filter(existsSync)).toEqual([]);
    expect(kept.filter(existsSync)).toEqual(kept);
    // An agent exports to its folder without making it again.
    expect(existsSync(join(root, 'news__maker/takes'))).toBe(true);
    expect(removeOldMedia(root, Number.NaN)).toEqual({ files: 0, bytes: 0 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
