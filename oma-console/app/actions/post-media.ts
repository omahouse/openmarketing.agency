/** The edit page's picker: the campaign's files, a file from the owner's computer, and a public link to a picture. */

"use server";

import { requireUser } from "@/lib/dal";
import type { FileRef, PostFile } from "@/lib/post-media";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { addPostFile, linkPostFile, listPostFiles } from "@/lib/server/post-files";

export type PickerAnswer<T> = { ok: true; data: T } | { ok: false; message: string };

async function answer<T>(read: () => Promise<T>, problem: string): Promise<PickerAnswer<T>> {
  requireAgentSetup((await requireUser()).id);
  try {
    return { ok: true, data: await read() };
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { ok: false, message: error.message };
    return { ok: false, message: problem };
  }
}

export async function postFilesAction(campaign: string, post: string): Promise<PickerAnswer<PostFile[]>> {
  return answer(() => listPostFiles(campaign, post), "Couldn’t load the campaign’s files. Try again.");
}

export async function addPostFileAction(campaign: string, upload: string): Promise<PickerAnswer<PostFile>> {
  return answer(() => addPostFile(campaign, upload), "Couldn’t add this file. Try again.");
}

export async function linkPostFileAction(campaign: string, file: FileRef): Promise<PickerAnswer<string>> {
  return answer(() => linkPostFile(campaign, file), "Couldn’t get a link to this picture. Try again.");
}
