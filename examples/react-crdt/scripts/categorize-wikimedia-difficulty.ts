import {readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

type CatalogDifficulty = 'easy' | 'medium' | 'hard' | 'uncategorized';

type CatalogVariant = {
    targetMaxEdge: number;
    url: string;
    width: number;
    height: number;
};

type CatalogEntry = Record<string, unknown> & {
    id: string;
    difficulty: CatalogDifficulty;
    title?: string;
    credit?: string;
    license?: string;
    sourceUrl?: string;
    thumbnailUrl?: string;
    thumbnailWidth?: number;
    thumbnailHeight?: number;
    originalWidth?: number;
    originalHeight?: number;
    variants?: CatalogVariant[];
};

const catalogPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../src/apps/jigsaw/catalogImages.generated.ts',
);
const difficultyValues = ['easy', 'medium', 'hard', 'uncategorized'] as const;
const hostname = '127.0.0.1';
const port = Number.parseInt(Bun.env.PORT ?? '18889', 10);

let writeQueue: Promise<unknown> = Promise.resolve();

const server = Bun.serve({
    hostname,
    port,
    async fetch(request) {
        const url = new URL(request.url);
        try {
            if (request.method === 'GET' && url.pathname === '/') {
                return htmlResponse(reviewPageHtml());
            }
            if (request.method === 'GET' && url.pathname === '/api/catalog') {
                return jsonResponse(catalogPayload(await readCatalog()));
            }
            if (request.method === 'POST' && url.pathname === '/api/difficulty') {
                const body = await readJsonBody(request);
                const id = typeof body.id === 'string' ? body.id : '';
                const difficulty = body.difficulty;
                if (!id) throw new HttpError(400, 'Expected an image id.');
                if (!isCatalogDifficulty(difficulty)) throw new HttpError(400, 'Expected a valid difficulty.');
                const entries = await queueDifficultyUpdate(id, difficulty);
                return jsonResponse(catalogPayload(entries));
            }
            return jsonResponse({error: 'Not found'}, 404);
        } catch (error) {
            const status = error instanceof HttpError ? error.status : 500;
            return jsonResponse({error: errorMessage(error)}, status);
        }
    },
});

console.log(`Jigsaw catalog difficulty reviewer: http://${server.hostname}:${server.port}/`);

async function readJsonBody(request: Request) {
    try {
        const body = await request.json();
        if (typeof body === 'object' && body !== null) return body as Record<string, unknown>;
    } catch {
        // Fall through to the typed error below.
    }
    throw new HttpError(400, 'Expected a JSON object body.');
}

function queueDifficultyUpdate(id: string, difficulty: CatalogDifficulty): Promise<CatalogEntry[]> {
    const update = writeQueue.then(async () => {
        const entries = await readCatalog();
        let found = false;
        const updated = entries.map((entry) => {
            if (entry.id !== id) return entry;
            found = true;
            return {...entry, difficulty};
        });
        if (!found) throw new HttpError(404, `Unknown catalog image id: ${id}`);
        await writeCatalog(updated);
        return updated;
    });
    writeQueue = update.catch(() => undefined);
    return update;
}

async function readCatalog(): Promise<CatalogEntry[]> {
    return normalizeCatalogEntries(parseGeneratedCatalogSource(await readFile(catalogPath, 'utf8')));
}

async function writeCatalog(entries: readonly CatalogEntry[]) {
    await writeFile(catalogPath, generatedCatalogSource(entries));
}

function parseGeneratedCatalogSource(source: string): unknown[] {
    const prefix = 'export const generatedPuzzleCatalogImages = ';
    const suffix = ' as const;';
    const start = source.indexOf(prefix);
    if (start < 0) throw new Error('Could not find generatedPuzzleCatalogImages export.');
    const arrayStart = start + prefix.length;
    const arrayEnd = source.indexOf(suffix, arrayStart);
    if (arrayEnd < 0) throw new Error('Could not find generatedPuzzleCatalogImages export suffix.');
    const parsed = JSON.parse(source.slice(arrayStart, arrayEnd).trim()) as unknown;
    if (!Array.isArray(parsed)) throw new Error('Expected generatedPuzzleCatalogImages to be an array.');
    return parsed;
}

function normalizeCatalogEntries(entries: readonly unknown[]): CatalogEntry[] {
    return entries.map((entry) => {
        if (typeof entry !== 'object' || entry === null || typeof (entry as {id?: unknown}).id !== 'string') {
            throw new Error('Expected generated catalog entries to contain string ids.');
        }
        const difficulty = (entry as {difficulty?: unknown}).difficulty;
        return {
            ...(entry as Record<string, unknown>),
            difficulty: isCatalogDifficulty(difficulty) ? difficulty : 'uncategorized',
        } as CatalogEntry;
    });
}

function generatedCatalogSource(entries: readonly CatalogEntry[]) {
    return `// Generated by scripts/generate-wikimedia-catalog.ts. Do not edit by hand.\n\nexport const generatedPuzzleCatalogImages = ${JSON.stringify(
        entries,
        null,
        4,
    )} as const;\n`;
}

function catalogPayload(entries: readonly CatalogEntry[]) {
    const counts: Record<CatalogDifficulty | 'total', number> = {
        total: entries.length,
        easy: 0,
        medium: 0,
        hard: 0,
        uncategorized: 0,
    };
    for (const entry of entries) {
        counts[entry.difficulty] += 1;
    }
    return {images: entries, counts};
}

function isCatalogDifficulty(input: unknown): input is CatalogDifficulty {
    return typeof input === 'string' && (difficultyValues as readonly string[]).includes(input);
}

function htmlResponse(body: string) {
    return new Response(body, {
        headers: {
            'content-type': 'text/html; charset=utf-8',
        },
    });
}

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body, null, 2), {
        status,
        headers: {
            'content-type': 'application/json; charset=utf-8',
        },
    });
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

class HttpError extends Error {
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
    }
}

function reviewPageHtml() {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jigsaw Catalog Difficulty</title>
<style>
:root {
    color-scheme: light;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: #eef2f7;
    color: #111827;
}
* {
    box-sizing: border-box;
}
body {
    margin: 0;
}
button,
input {
    font: inherit;
}
.shell {
    min-height: 100vh;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
}
.topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 18px;
    border-bottom: 1px solid #cbd5e1;
    background: #f8fafc;
}
.topbar h1 {
    margin: 0;
    font-size: 18px;
    letter-spacing: 0;
}
.counts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-end;
}
.count {
    border: 1px solid #cbd5e1;
    border-radius: 999px;
    padding: 4px 9px;
    background: #fff;
    font-size: 12px;
    font-weight: 700;
}
.layout {
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
}
.rail {
    min-height: 0;
    overflow: auto;
    border-right: 1px solid #cbd5e1;
    background: #f8fafc;
    padding: 10px;
}
.thumb {
    width: 100%;
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    align-items: center;
    gap: 9px;
    border: 1px solid transparent;
    border-radius: 7px;
    padding: 7px;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
}
.thumb + .thumb {
    margin-top: 5px;
}
.thumb[aria-current="true"] {
    border-color: #2563eb;
    background: #dbeafe;
}
.thumb img {
    width: 64px;
    height: 48px;
    border-radius: 5px;
    object-fit: cover;
    background: #dbe3ed;
}
.thumb strong,
.thumb span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.thumb strong {
    font-size: 12px;
}
.thumb span {
    margin-top: 3px;
    color: #64748b;
    font-size: 11px;
    font-weight: 700;
}
.main {
    min-width: 0;
    overflow: auto;
    padding: 18px;
}
.preview {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(260px, 360px);
    gap: 18px;
    align-items: start;
}
.imageFrame {
    min-height: 360px;
    display: grid;
    place-items: center;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    background: #111827;
    overflow: hidden;
}
.imageFrame img {
    display: block;
    max-width: 100%;
    max-height: calc(100vh - 150px);
    object-fit: contain;
}
.panel {
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    background: #fff;
    padding: 14px;
}
.panel h2 {
    margin: 0;
    font-size: 19px;
    line-height: 1.2;
}
.meta {
    margin: 12px 0 0;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 7px 10px;
    color: #334155;
    font-size: 13px;
}
.meta dt {
    color: #64748b;
    font-weight: 700;
}
.meta dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
}
.meta a {
    color: #1d4ed8;
}
.actions {
    margin-top: 16px;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
}
.actions button,
.nav button {
    border: 1px solid #94a3b8;
    border-radius: 7px;
    background: #fff;
    color: #0f172a;
    padding: 9px 11px;
    font-weight: 800;
    cursor: pointer;
}
.actions button.current {
    border-color: #2563eb;
    background: #dbeafe;
}
.nav {
    margin-top: 10px;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
}
.status {
    min-height: 20px;
    margin-top: 12px;
    color: #475569;
    font-size: 13px;
    font-weight: 700;
}
.error {
    color: #b91c1c;
}
@media (max-width: 820px) {
    .layout {
        grid-template-columns: 1fr;
    }
    .rail {
        max-height: 210px;
        border-right: 0;
        border-bottom: 1px solid #cbd5e1;
    }
    .preview {
        grid-template-columns: 1fr;
    }
}
</style>
</head>
<body>
<div class="shell">
    <header class="topbar">
        <h1>Jigsaw Catalog Difficulty</h1>
        <div class="counts" id="counts"></div>
    </header>
    <div class="layout">
        <nav class="rail" id="rail" aria-label="Catalog images"></nav>
        <main class="main">
            <section class="preview" id="preview" aria-live="polite"></section>
        </main>
    </div>
</div>
<script>
const difficulties = ["easy", "medium", "hard", "uncategorized"];
const labels = {easy: "Easy", medium: "Medium", hard: "Hard", uncategorized: "Uncategorized"};
const keys = {1: "easy", e: "easy", E: "easy", 2: "medium", m: "medium", M: "medium", 3: "hard", h: "hard", H: "hard", 0: "uncategorized", u: "uncategorized", U: "uncategorized"};
const state = {images: [], counts: null, index: 0, status: "", error: ""};

loadCatalog();

document.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const difficulty = keys[event.key];
    if (difficulty) {
        event.preventDefault();
        setDifficulty(difficulty);
        return;
    }
    if (event.key === "ArrowRight") {
        event.preventDefault();
        selectIndex(state.index + 1);
    }
    if (event.key === "ArrowLeft") {
        event.preventDefault();
        selectIndex(state.index - 1);
    }
});

async function loadCatalog() {
    try {
        const response = await fetch("/api/catalog");
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load catalog.");
        state.images = payload.images || [];
        state.counts = payload.counts || null;
        state.index = Math.min(state.index, Math.max(0, state.images.length - 1));
        state.error = "";
        render();
    } catch (error) {
        state.error = error instanceof Error ? error.message : String(error);
        render();
    }
}

async function setDifficulty(difficulty) {
    const image = selectedImage();
    if (!image) return;
    state.status = "Saving...";
    state.error = "";
    render();
    try {
        const response = await fetch("/api/difficulty", {
            method: "POST",
            headers: {"content-type": "application/json"},
            body: JSON.stringify({id: image.id, difficulty}),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not save difficulty.");
        state.images = payload.images || state.images;
        state.counts = payload.counts || state.counts;
        state.index = Math.min(state.index + 1, Math.max(0, state.images.length - 1));
        state.status = "Saved.";
        state.error = "";
        render();
    } catch (error) {
        state.status = "";
        state.error = error instanceof Error ? error.message : String(error);
        render();
    }
}

function selectedImage() {
    return state.images[state.index] || null;
}

function selectIndex(index) {
    if (!state.images.length) return;
    state.index = Math.max(0, Math.min(index, state.images.length - 1));
    state.status = "";
    state.error = "";
    render();
}

function render() {
    renderCounts();
    renderRail();
    renderPreview();
}

function renderCounts() {
    const counts = document.getElementById("counts");
    counts.replaceChildren();
    const values = state.counts || {total: 0, easy: 0, medium: 0, hard: 0, uncategorized: 0};
    [["total", "Total"], ...difficulties.map((difficulty) => [difficulty, labels[difficulty]])].forEach(([key, label]) => {
        const item = document.createElement("span");
        item.className = "count";
        item.textContent = label + ": " + (values[key] || 0);
        counts.append(item);
    });
}

function renderRail() {
    const rail = document.getElementById("rail");
    rail.replaceChildren();
    state.images.forEach((image, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "thumb";
        button.setAttribute("aria-current", index === state.index ? "true" : "false");
        button.addEventListener("click", () => selectIndex(index));
        const img = document.createElement("img");
        img.src = image.thumbnailUrl || "";
        img.alt = "";
        img.loading = "lazy";
        const text = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = image.title || image.id;
        const difficulty = document.createElement("span");
        difficulty.textContent = labels[image.difficulty] || "Uncategorized";
        text.append(title, difficulty);
        button.append(img, text);
        rail.append(button);
    });
}

function renderPreview() {
    const preview = document.getElementById("preview");
    preview.replaceChildren();
    if (state.error && !state.images.length) {
        const error = document.createElement("p");
        error.className = "error";
        error.textContent = state.error;
        preview.append(error);
        return;
    }
    const image = selectedImage();
    if (!image) {
        const empty = document.createElement("p");
        empty.textContent = "No catalog images found.";
        preview.append(empty);
        return;
    }
    const variant = variantForImage(image);
    const frame = document.createElement("div");
    frame.className = "imageFrame";
    const img = document.createElement("img");
    img.src = variant.url || image.thumbnailUrl || "";
    img.alt = image.title || image.id;
    frame.append(img);

    const panel = document.createElement("aside");
    panel.className = "panel";
    const title = document.createElement("h2");
    title.textContent = image.title || image.id;
    const meta = document.createElement("dl");
    meta.className = "meta";
    addMeta(meta, "Difficulty", labels[image.difficulty] || "Uncategorized");
    addMeta(meta, "Image", (state.index + 1) + " of " + state.images.length);
    addMeta(meta, "ID", image.id);
    addMeta(meta, "Credit", image.credit || "");
    addMeta(meta, "License", image.license || "");
    addMeta(meta, "Size", (image.originalWidth || "?") + " x " + (image.originalHeight || "?"));
    addMeta(meta, "Source", image.sourceUrl || "", image.sourceUrl || "");

    const actions = document.createElement("div");
    actions.className = "actions";
    difficulties.forEach((difficulty) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = image.difficulty === difficulty ? "current" : "";
        button.textContent = labels[difficulty] + " (" + shortcutForDifficulty(difficulty) + ")";
        button.addEventListener("click", () => setDifficulty(difficulty));
        actions.append(button);
    });

    const nav = document.createElement("div");
    nav.className = "nav";
    const previous = document.createElement("button");
    previous.type = "button";
    previous.textContent = "Previous";
    previous.disabled = state.index <= 0;
    previous.addEventListener("click", () => selectIndex(state.index - 1));
    const next = document.createElement("button");
    next.type = "button";
    next.textContent = "Next";
    next.disabled = state.index >= state.images.length - 1;
    next.addEventListener("click", () => selectIndex(state.index + 1));
    nav.append(previous, next);

    const status = document.createElement("p");
    status.className = state.error ? "status error" : "status";
    status.textContent = state.error || state.status || "Shortcuts: 1 easy, 2 medium, 3 hard, 0 uncategorized. Arrow keys move.";

    panel.append(title, meta, actions, nav, status);
    preview.append(frame, panel);
}

function addMeta(meta, label, value, href) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    if (href) {
        const link = document.createElement("a");
        link.href = href;
        link.target = "_blank";
        link.rel = "noreferrer";
        link.textContent = value;
        dd.append(link);
    } else {
        dd.textContent = value;
    }
    meta.append(dt, dd);
}

function variantForImage(image) {
    const variants = Array.isArray(image.variants) ? image.variants.slice() : [];
    variants.sort((a, b) => (a.targetMaxEdge || 0) - (b.targetMaxEdge || 0));
    return variants.find((variant) => (variant.targetMaxEdge || 0) >= 1440) || variants[0] || {
        url: image.thumbnailUrl || "",
        width: image.thumbnailWidth || 0,
        height: image.thumbnailHeight || 0,
    };
}

function shortcutForDifficulty(difficulty) {
    if (difficulty === "easy") return "1";
    if (difficulty === "medium") return "2";
    if (difficulty === "hard") return "3";
    return "0";
}
</script>
</body>
</html>`;
}
