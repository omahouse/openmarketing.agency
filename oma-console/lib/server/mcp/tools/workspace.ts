/** MCP tools for brand, brand knowledge, playbook, assets, layouts, workspace records and agents pages. */

import { toString } from "mdast-util-to-string";
import { z } from "zod";

import { approvalWords, brandAudience, brandDifference, brandLinks, brandRecords, brandWebsite, type BrandPoint } from "../../../brand-profile";
import { documentRetryHints } from "../../../document-target";
import { planLayoutMessage } from "../../../plan-layout";
import {
  brandUpdate, knowledgeUpdate, loadAgentWorkspace, loadBrandAsset, loadBrandDocument, loadBrandLogo, playbookUpdate,
  saveWorkspaceRecord, workspaceId, WorkspaceRequestError, type AgentWorkspace, type BrandAsset, type SavedBrand, type WorkspaceEdit,
} from "../../agent-workspace";
import { documentHash, DocumentLayoutValidationError, generateDocumentLayout, readDocumentLayout, type DocumentKind, type DocumentLayout } from "../../document-layout";
import { deleteAsset, listPreviews, validPreviewName } from "../../previews";
import { defineTool, McpToolError, refreshConsole, type ToolArea } from "../registry";

const SAVE_ACTION = "action:app/actions/workspace.ts#saveWorkspaceEdit";
const BRAND_PAGE = "page:app/(console)/(workspace)/brand/page.tsx";
/** Files up to this size come back base64-encoded when asked; larger ones are described with their Console path. */
export const MAX_INLINE_FILE_BYTES = 512 * 1024;

const brandIdInput = workspaceId.describe("Brand id, as read_brand returns it (brand.id).");
const revisionInput = z.string().regex(/^[a-f0-9]{64}$/);

async function workspaceRecords(): Promise<AgentWorkspace> {
  const { records, error } = await loadAgentWorkspace();
  if (!records) throw new McpToolError(error ?? "OMA's agent workspace isn't connected. Start the full Open Marketing Agency stack.");
  return records;
}

function findBrand(records: AgentWorkspace, id?: string): SavedBrand {
  const brand = id ? records.brands.find((item) => item.id === id) : brandRecords(records).brand;
  if (!brand) {
    throw new McpToolError(id ? "This brand was not found." : "No brand is saved yet. oma-agent saves it when it researches your business at the start.");
  }
  return brand;
}

function points(items: BrandPoint[]) {
  return items.map(({ lead, text }) => ({ ...(lead && { lead }), text: toString(text).trim() }));
}

/** Where Console shows a record: the brand on Brand · Overview, a playbook on Brand · Playbook. */
const recordPath = (collection: "brands" | "playbooks") => collection === "brands" ? "/brand" : "/brand/playbook";

const readBrand = defineTool({
  name: "read_brand",
  title: "Read brand",
  description: "Read the brand every campaign shares (or one brand by id): name, description, the full brand knowledge in Markdown, "
    + "who it is for, what sets it apart, links, channels, competitors, research documents, its playbooks and the campaigns that follow them. "
    + "Pass brand.revision to update_brand and brand.knowledgeRevision to update_brand_knowledge.",
  access: "read",
  input: { brand_id: brandIdInput.optional().describe("Brand id; omit for the brand every campaign shares.") },
  covers: [BRAND_PAGE, "page:app/(console)/(workspace)/brand/channels/page.tsx"],
  run: async (input) => {
    const records = await workspaceRecords();
    const brand = findBrand(records, input.brand_id);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- files and assets are left out; read_brand_assets lists them.
    const { assetFiles: _files, assets: _assets, ...saved } = brand;
    const playbooks = records.playbooks.filter(({ brandId }) => brandId === brand.id);
    const campaigns = records.campaigns.filter(({ playbookId }) => playbooks.some(({ id }) => id === playbookId));
    return {
      brand: saved,
      profile: {
        website: brandWebsite(brand) ?? null,
        audience: points(brandAudience(brand)),
        difference: points(brandDifference(brand)),
        links: brandLinks(brand),
      },
      // Brand knowledge kept in its own file has its own editor; older records keep it with the name and description.
      editing: brand.knowledgeRevision
        ? "Edit the knowledge with update_brand_knowledge (pass brand.knowledgeRevision); name and description with update_brand (pass brand.revision)."
        : "Edit name, description and knowledge together with update_brand (pass brand.revision).",
      playbooks: playbooks.map(({ id, name, description }) => ({ id, name, description })),
      campaigns: campaigns.map(({ id, name, lifecycleState, mode }) => ({ id, name, lifecycleState: lifecycleState ?? null, mode: mode ?? null })),
      otherBrands: records.brands.filter(({ id }) => id !== brand.id).map(({ id, name }) => ({ id, name })),
      consolePath: recordPath("brands"),
    };
  },
});

const readPlaybook = defineTool({
  name: "read_playbook",
  title: "Read playbook",
  description: "Read the playbook (marketing strategy in Markdown) every campaign follows, or one playbook by id, with its revision for "
    + "update_playbook, its brand, and each campaign's approval setting (what waits for the owner's OK).",
  access: "read",
  input: { playbook_id: workspaceId.optional().describe("Playbook id from read_brand's playbooks; omit for the shared brand's playbook.") },
  covers: ["page:app/(console)/(workspace)/brand/playbook/page.tsx"],
  run: async (input) => {
    const records = await workspaceRecords();
    const playbook = input.playbook_id ? records.playbooks.find(({ id }) => id === input.playbook_id) : brandRecords(records).playbook;
    if (!playbook) {
      throw new McpToolError(input.playbook_id ? "This playbook was not found." : "No playbook is saved yet. oma-agent writes it after it researches your business.");
    }
    const brand = records.brands.find(({ id }) => id === playbook.brandId);
    return {
      playbook,
      brand: brand ? { id: brand.id, name: brand.name } : null,
      campaigns: records.campaigns.filter(({ playbookId }) => playbookId === playbook.id).map((campaign) => {
        const words = approvalWords(campaign);
        return { id: campaign.id, name: campaign.name, approval: words.label, approvalDetail: words.detail };
      }),
      consolePath: recordPath("playbooks"),
    };
  },
});

const readBrandDocument = defineTool({
  name: "read_brand_document",
  title: "Read brand research document",
  description: "Read one of the brand's research documents (Markdown), such as a competitor report. Document ids are in read_brand's brand.documents.",
  access: "read",
  input: {
    brand_id: brandIdInput,
    document_id: z.string().regex(/^[a-f0-9]{16}$/).describe("Research document id (16 hex characters) from read_brand's brand.documents."),
  },
  covers: ["page:app/(console)/(workspace)/brand/research/page.tsx"],
  run: async (input) => {
    const result = await loadBrandDocument(input.brand_id, input.document_id);
    if (!result.document) throw new McpToolError(result.error, { status: result.status });
    return { ...result.document, consolePath: "/brand/research?document=" + input.document_id };
  },
});

const categories: BrandAsset["category"][] = ["logos", "icons", "images", "illustrations", "backgrounds", "screenshots", "fonts"];
const previewableLogo = (label: string, file: string) => /^[A-Za-z0-9_-]{1,64}$/.test(label) && /\.(png|jpe?g|gif|webp)$/i.test(file);

/** A brand's saved files as the Assets page lists them, with the ids read_brand_file takes. */
type BrandFile = {
  category: BrandAsset["category"]; label: string; file: string; mediaType?: string; sourceUrl?: string;
  assetId?: string; logo?: string; consolePath?: string;
};

function brandFiles(brand: SavedBrand): BrandFile[] {
  const root = "/api/workspace/brands/" + brand.id;
  if (!brand.assetFiles) {
    // An older agent still supplies logo previews and the original file listings.
    return categories.flatMap((category): BrandFile[] => category === "logos"
      ? Object.entries(brand.logos).map(([label, file]) => ({
        category, label, file, ...(previewableLogo(label, file) && { logo: label, consolePath: root + "/logos/" + label }),
      }))
      : (brand.assets[category] ?? []).map((file) => ({ category, label: "", file })));
  }
  return brand.assetFiles.map(({ id, category, label, file, sourceUrl, mediaType }) => ({
    category, label, file, mediaType, sourceUrl, assetId: id, consolePath: root + "/assets/" + id,
  }));
}

const readBrandAssets = defineTool({
  name: "read_brand_assets",
  title: "Read brand assets",
  description: "List the brand's colours, logos, icons, images, screenshots and fonts, the files the owner gave at onboarding, and the "
    + "assets OMA's agents generated (newsletters, landing pages…). Use read_brand_file with an assetId or logo to fetch one file; "
    + "use delete_generated_asset to delete a generated asset.",
  access: "read",
  input: { brand_id: brandIdInput.optional().describe("Brand id; omit for the brand every campaign shares.") },
  covers: ["page:app/(console)/(workspace)/brand/assets/page.tsx"],
  run: async (input) => {
    const brand = findBrand(await workspaceRecords(), input.brand_id);
    // An agent built before onboarding files, or before previews, has no such list: the page shows what there is.
    // Loaded on use: uploads is `server-only`, which plain Node scripts (the parity test) can't import.
    const { listUploads } = await import("../../uploads");
    const [uploads, previews] = await Promise.allSettled([listUploads(), listPreviews()]);
    return {
      brandId: brand.id,
      palette: Object.fromEntries(Object.entries(brand.palette).filter(([, hex]) => /^#[0-9a-f]{6}$/i.test(hex))),
      files: brandFiles(brand),
      uploads: uploads.status === "fulfilled"
        ? uploads.value.map(({ id, name, size, type, createdAt }) => ({ id, name, size, type, createdAt, consolePath: "/api/uploads/" + id }))
        : [],
      generatedAssets: previews.status === "fulfilled"
        ? previews.value.map(({ campaign, name, title, versions }) => ({ campaign, name, title, versions: versions.map(({ version }) => version) }))
        : [],
    };
  },
});

const readBrandFile = defineTool({
  name: "read_brand_file",
  title: "Read brand file",
  description: "Read one saved brand file: a brand asset by assetId or a legacy logo preview by logo name, both from read_brand_assets. "
    + `Returns its name, media type, size and Console path; with include_content, files up to ${MAX_INLINE_FILE_BYTES / 1024} KiB also come back base64-encoded.`,
  access: "read",
  input: {
    brand_id: brandIdInput,
    asset_id: z.string().regex(/^[a-f0-9]{32}$/).optional().describe("Brand asset id (32 hex characters) from read_brand_assets files[].assetId."),
    logo: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional().describe("Legacy logo name, such as mark, from read_brand_assets files[].logo."),
    include_content: z.boolean().optional().describe(`Also return the bytes as base64 when the file is at most ${MAX_INLINE_FILE_BYTES} bytes.`),
  },
  covers: ["route:app/api/workspace/brands/[id]/assets/[asset]/route.ts#GET", "route:app/api/workspace/brands/[id]/logos/[logo]/route.ts#GET"],
  run: async (input) => {
    if (Boolean(input.asset_id) === Boolean(input.logo)) throw new McpToolError("Pass either asset_id or logo.");
    const result = input.asset_id
      ? await loadBrandAsset(input.brand_id, input.asset_id)
      : await loadBrandLogo(input.brand_id, input.logo!);
    if (!result) throw new McpToolError("This brand file was not found.", { status: 404 });
    const size = Buffer.from(result.content, "base64").byteLength;
    const consolePath = "/api/workspace/brands/" + input.brand_id + (input.asset_id ? "/assets/" + input.asset_id : "/logos/" + input.logo);
    const inline = input.include_content && size <= MAX_INLINE_FILE_BYTES;
    return {
      filename: "filename" in result ? result.filename : input.logo,
      mediaType: result.mediaType,
      size,
      consolePath,
      ...(inline ? { contentBase64: result.content }
        : input.include_content ? { note: `The file is larger than ${MAX_INLINE_FILE_BYTES} bytes; open its Console path while signed in.` } : {}),
    };
  },
});

/** Save a brand, brand knowledge or playbook edit and refresh the pages the Console's form refreshes. */
async function saveRecord(collection: WorkspaceEdit, id: string, update: object) {
  await saveWorkspaceRecord(collection, id, update);
  const path = recordPath(collection === "playbooks" ? "playbooks" : "brands");
  refreshConsole("/campaigns", ["/campaigns/[id]", "page"], ["/brand", "layout"]);
  return { saved: true, consolePath: path, next: "Read the record again for its new revision before another edit." };
}

function checked<T>(result: { success: true; data: T } | { success: false }): T {
  if (!result.success) throw new McpToolError("Check the required fields and character limits.");
  return result.data;
}

const updateBrand = defineTool({
  name: "update_brand",
  title: "Update brand",
  description: "Change the brand's name and description (what you sell). Older brands without brand.knowledgeRevision also take the "
    + "knowledge here. Agents read the brand first, so the next drafts follow it. Pass the brand.revision read_brand returned.",
  access: "write",
  idempotent: true,
  input: {
    brand_id: brandIdInput,
    revision: revisionInput.describe("brand.revision from read_brand; a stale revision is refused."),
    name: z.string().min(1).max(120).describe("Brand name."),
    description: z.string().max(4000).describe("What the brand sells, in a few sentences."),
    knowledge_base: z.string().max(48_000).optional().describe("Full brand knowledge Markdown; only for brands without knowledgeRevision."),
  },
  covers: [SAVE_ACTION],
  run: async (input) => saveRecord("brands", input.brand_id, checked(brandUpdate.safeParse({
    revision: input.revision, name: input.name, description: input.description, knowledge_base: input.knowledge_base,
  }))),
});

const updateBrandKnowledge = defineTool({
  name: "update_brand_knowledge",
  title: "Update brand knowledge",
  description: "Replace the brand knowledge (Markdown: audience, positioning, voice, proof points…) that every campaign's agents read. "
    + "Send the whole document, edited. Pass brand.knowledgeRevision from read_brand.",
  access: "write",
  idempotent: true,
  input: {
    brand_id: brandIdInput,
    revision: revisionInput.describe("brand.knowledgeRevision from read_brand; a stale revision is refused."),
    knowledge_base: z.string().max(48_000).describe("The complete brand knowledge Markdown."),
  },
  covers: [SAVE_ACTION],
  run: async (input) => saveRecord("brand-knowledge", input.brand_id,
    checked(knowledgeUpdate.safeParse({ revision: input.revision, knowledge_base: input.knowledge_base }))),
});

const updatePlaybook = defineTool({
  name: "update_playbook",
  title: "Update playbook",
  description: "Replace the playbook's strategy (Markdown) every campaign follows. Send the whole document, edited. Pass playbook.revision from read_playbook.",
  access: "write",
  idempotent: true,
  input: {
    playbook_id: workspaceId.describe("Playbook id from read_playbook."),
    revision: revisionInput.describe("playbook.revision from read_playbook; a stale revision is refused."),
    strategy: z.string().max(48_000).describe("The complete strategy Markdown."),
  },
  covers: [SAVE_ACTION],
  run: async (input) => saveRecord("playbooks", input.playbook_id,
    checked(playbookUpdate.safeParse({ revision: input.revision, strategy: input.strategy }))),
});

const deleteGeneratedAsset = defineTool({
  name: "delete_generated_asset",
  title: "Delete generated asset",
  description: "Delete one version of an asset OMA's agents generated (a newsletter, landing page…), or the whole asset when no version "
    + "is given. Campaign and name come from read_brand_assets generatedAssets. Returns the versions left.",
  access: "write",
  destructive: true,
  input: {
    campaign: z.string().max(64).describe("The asset's campaign slug (generatedAssets[].campaign)."),
    name: z.string().max(64).describe("The asset's name slug (generatedAssets[].name)."),
    version: z.number().int().positive().optional().describe("Version to delete; omit to delete every version."),
  },
  covers: ["action:app/actions/assets.ts#removeAsset"],
  run: async (input) => {
    if (!validPreviewName(input.campaign) || !validPreviewName(input.name)) throw new McpToolError("Unknown asset.");
    try {
      const versions = await deleteAsset(input.campaign, input.name, input.version);
      refreshConsole(["/previews", "layout"]);
      return { versions };
    } catch (error) {
      throw new McpToolError(error instanceof WorkspaceRequestError && error.status < 500 ? error.message
        : "Couldn’t delete this asset. Refresh and try again.");
    }
  },
});

const layoutTarget = {
  kind: z.enum(["brand", "playbook", "research", "plan"]).describe("What page: the brand overview, a playbook, a research document, or a campaign plan."),
  id: workspaceId.describe("The brand, playbook or campaign id (for research: the brand id)."),
  document_id: z.string().regex(/^[a-f0-9]{16}$/).optional().describe("Research document id; required when kind is research."),
  content_hash: z.string().regex(/^[a-f0-9]{64}$/).optional().describe("contentHash you read; refused if the document changed since."),
};
type LayoutTarget = { kind: DocumentKind; id: string; document_id?: string; content_hash?: string };

/** Read the saved Markdown again on the server, so the design always matches what is stored (as the layouts route does). */
async function layoutMarkdown({ kind, id, document_id, content_hash }: LayoutTarget) {
  let markdown: string | undefined;
  if (kind === "research") {
    if (document_id) {
      const result = await loadBrandDocument(id, document_id);
      if (!result.document) throw new WorkspaceRequestError(result.status, result.error);
      markdown = result.document.content;
    }
  } else {
    const records = await workspaceRecords();
    if (kind === "plan") {
      const campaign = records.campaigns.find((item) => item.id === id);
      markdown = campaign?.plans.length ? planLayoutMessage(campaign) : undefined;
    } else {
      markdown = kind === "brand" ? records.brands.find((brand) => brand.id === id)?.knowledge
        : records.playbooks.find((playbook) => playbook.id === id)?.strategy;
    }
  }
  if (markdown === undefined) throw new WorkspaceRequestError(404, "This document was not found.");
  if (content_hash && content_hash !== documentHash(markdown)) {
    throw new WorkspaceRequestError(409, "The document changed. Reload to design the latest version.");
  }
  return markdown;
}

/** A saved design without the model prompts that made it. */
const publicLayout = (layout?: DocumentLayout) => layout ? { source: layout.source, generatedAt: layout.generatedAt } : null;

const readPageDesign = defineTool({
  name: "read_page_design",
  title: "Read page design",
  description: "Read the agent-designed visual page (an OpenUI program) saved for a brand overview, playbook, research document or "
    + "campaign plan, and whether a design is being generated now. Use after design_page to collect a finished design.",
  access: "read",
  input: layoutTarget,
  covers: ["route:app/api/workspace/layouts/route.ts#GET"],
  run: async (input, context) => {
    const state = readDocumentLayout(context.user.id, await layoutMarkdown(input), input.kind);
    return { contentHash: state.contentHash, generating: state.generating, layout: publicLayout(state.layout) };
  },
});

const designPage = defineTool({
  name: "design_page",
  title: "Design page",
  description: "Have OMA's agent design (or redesign) the visual page for a brand overview, playbook, research document or campaign "
    + "plan from its saved Markdown. Design takes a minute or more: this waits up to wait_seconds, and if it is still running, "
    + "returns status generating; then poll read_page_design. Uses the owner's model.",
  access: "write",
  input: {
    ...layoutTarget,
    reuse_existing: z.boolean().optional().describe("Return the saved design for this exact content instead of designing again."),
    retry_hint: z.enum(documentRetryHints).optional().describe("After a failed design: which kind of retry to ask for (from the error's retryHint)."),
    wait_seconds: z.number().int().min(0).max(110).optional().describe("How long to wait for the design before returning (default 45)."),
  },
  covers: ["route:app/api/workspace/layouts/route.ts#POST"],
  run: async (input, context) => {
    const markdown = await layoutMarkdown(input);
    const contentHash = documentHash(markdown);
    // Generation continues if the caller leaves, so the finished design is still saved (as in Console).
    // Brand pages are designed by the agent from the brand directory rather than from the Markdown alone.
    const design = generateDocumentLayout(context.user.id, markdown, () => {}, input.reuse_existing, input.retry_hint, input.kind,
      input.kind === "brand" ? input.id : undefined);
    const outcome = design.then((layout) => ({ layout }), (error: unknown) => ({ error }));
    let wake = () => {};
    const timeout = new Promise<undefined>((resolve) => { wake = () => resolve(undefined); });
    const timer = setTimeout(() => wake(), (input.wait_seconds ?? 45) * 1000);
    const waited = await Promise.race([outcome, timeout]);
    clearTimeout(timer);
    if (!waited) {
      return { status: "generating", contentHash, next: "Call read_page_design with the same kind and id until layout is set." };
    }
    if ("error" in waited) {
      const { error } = waited;
      if (error instanceof DocumentLayoutValidationError) throw new McpToolError(error.message, { status: error.status, retryHint: error.retryHint });
      if (error instanceof WorkspaceRequestError) throw new McpToolError(error.message, { status: error.status });
      throw new McpToolError("Couldn’t design this page. Try again.");
    }
    return { status: "saved", contentHash, layout: publicLayout(waited.layout) };
  },
});

export const area: ToolArea = {
  tools: [
    readBrand, readPlaybook, readBrandDocument, readBrandAssets, readBrandFile,
    updateBrand, updateBrandKnowledge, updatePlaybook, deleteGeneratedAsset, readPageDesign, designPage,
  ],
  excluded: {},
};
