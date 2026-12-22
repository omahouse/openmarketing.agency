import { lstatSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Remove the files under `root` that nobody wrote or read for `days` days: takes, projects, exports and uploads.
 * What agents and publishers use are the copies in the agents' saves/, so these are only working files. Reading counts
 * as use, so a take that an old project still plays stays (on a disk mounted `noatime`, only writing counts).
 * Folders stay, and links are not followed (Node's own recursive listing follows them).
 */
export function removeOldMedia(root, days, now = Date.now()) {
	const removed = { files: 0, bytes: 0 };
	const folders = [root];
	while (folders.length) {
		const folder = folders.pop();
		for (const entry of readdirSync(folder, { withFileTypes: true })) {
			const path = join(folder, entry.name);
			if (entry.isDirectory()) folders.push(path);
			if (!entry.isFile()) continue;
			try {
				const info = lstatSync(path);
				if (!(Math.max(info.mtimeMs, info.atimeMs) < now - days * DAY_MS)) continue;
				unlinkSync(path);
				removed.files += 1;
				removed.bytes += info.size;
			} catch (error) {
				if (error.code !== "ENOENT") throw error; // an agent removed or replaced it meanwhile
			}
		}
	}
	return removed;
}
