import {
    expect,
    test,
    type BrowserContext,
    type CDPSession,
    type Locator,
    type Page,
} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {performance as nodePerformance} from 'node:perf_hooks';
import {createTempPeerMeshLobbyDbPath, startPeerMeshLobby} from '../helpers/lobby';
import {startPeerServer} from '../helpers/peer';
import {
    createPublicJigsawGame,
    hitTestablePieceExcept,
    joinFirstPublicJigsawGame,
    pieceBoundingBox,
} from '../helpers/jigsawStrangers';

const samplesPerInteraction = Number(process.env.JIGSAW_PERF_SAMPLES ?? 5);
const cpuThrottleRate = Number(process.env.JIGSAW_PERF_CPU_RATE ?? 4);
const targetPieces = Number(process.env.JIGSAW_PERF_PIECES ?? 80);

if (![30, 80, 200, 500].includes(targetPieces)) {
    throw new Error('JIGSAW_PERF_PIECES must be one of 30, 80, 200, or 500.');
}

type EventSample = {label: string; type: string; latencyMs: number};
type Summary = {medianMs: number | null; p95Ms: number | null; samples: number};

test('Pixel 7a public catalog game performance', async ({browser}, testInfo) => {
    const peerServer = await startPeerServer();
    const lobby = await startPeerMeshLobby({dbPath: await createTempPeerMeshLobbyDbPath(testInfo)});
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    const cdp = await hostContext.newCDPSession(host);

    try {
        await Promise.all([
            routeDeterministicCatalog(hostContext),
            routeDeterministicCatalog(guestContext),
        ]);
        await cdp.send('Emulation.setCPUThrottlingRate', {rate: cpuThrottleRate});
        await installCollectors(host);

        const navigationStartedAt = nodePerformance.now();
        await host.goto('/');
        await expect(host.getByRole('heading', {name: 'Puzzles With Strangers'})).toBeVisible();
        const navigationToHomeReadyMs = nodePerformance.now() - navigationStartedAt;

        const createStartedAt = nodePerformance.now();
        await createPublicJigsawGame(host, {
            pieceCount: String(targetPieces),
            readyTimeout: 30_000,
            waitForLobbyStatus: false,
        });
        const boardVisibleAt = nodePerformance.now();
        await expect(host.getByTestId('jigsaw-viewport')).toHaveAttribute(
            'data-atlas-ready',
            'true',
            {
                timeout: 30_000,
            },
        );
        const atlasReadyAt = nodePerformance.now();
        const actualPieceCount = Number(
            await host.getByTestId('jigsaw-viewport').getAttribute('data-piece-count'),
        );
        expect(actualPieceCount).toBeGreaterThan(0);
        await joinFirstPublicJigsawGame(guest, {
            pieceCount: actualPieceCount,
            peers: 2,
            statusVisibility: 'attached',
        });
        await expect(host.getByText('2 peers', {exact: true})).toHaveCount(1, {timeout: 15_000});
        await host.getByRole('button', {name: 'New sub-board'}).click();
        const subBoard = host.locator('.jigsawSubBoardPanel').first();
        await expect(subBoard).toBeVisible();
        const measuredPieces = new Set<number>();

        for (let sample = 0; sample < samplesPerInteraction; sample++) {
            await measurePieceDrag(host, cdp, measuredPieces, `piece-drag:${sample}`);
            await measureMainPan(host, cdp, `main-pan:${sample}`);
            await measurePinch(
                host,
                cdp,
                host.getByTestId('jigsaw-viewport'),
                `main-pinch:${sample}`,
            );
            await measureSubBoardPan(host, cdp, subBoard, `sub-board-pan:${sample}`);
            await measurePinch(
                host,
                cdp,
                subBoard.locator('.jigsawSubBoardSurface'),
                `sub-board-pinch:${sample}`,
            );
            await measurePanelMove(host, cdp, subBoard, `sub-board-panel:${sample}`);
            await measurePanelResize(host, cdp, subBoard, `sub-board-resize:${sample}`);
        }

        await host.waitForTimeout(100);
        const browserMetrics = await collectBrowserMetrics(host, cdp);
        expect(browserMetrics.subBoardStorageWrites).toBeLessThanOrEqual(
            samplesPerInteraction * 2 + 3,
        );
        const timings = await host.evaluate(() => {
            const collector = (window as any).__jigsawPerf;
            return {
                events: collector.events as EventSample[],
                longTasks: collector.longTasks as Array<{startTime: number; duration: number}>,
                measures: performance.getEntriesByType('measure').map((entry) => ({
                    name: entry.name,
                    startTime: entry.startTime,
                    duration: entry.duration,
                    detail: (entry as PerformanceMeasure).detail,
                })),
                resources: performance.getEntriesByType('resource').map((entry) => {
                    const resource = entry as PerformanceResourceTiming;
                    return {
                        name: resource.name,
                        duration: resource.duration,
                        transferSize: resource.transferSize,
                        decodedBodySize: resource.decodedBodySize,
                    };
                }),
            };
        });
        const interactionSummaries = summarizeInteractions(timings.events);
        const report = {
            generatedAt: new Date().toISOString(),
            harness: {
                viewport: {width: 412, height: 915},
                deviceScaleFactor: 2.625,
                touch: true,
                cpuThrottleRate,
                samplesPerInteraction,
                targetPieces,
                actualPieceCount,
                peers: 2,
                openSubBoards: 1,
                catalogFixture: {width: 1600, height: 1200, transport: 'local route'},
            },
            startup: {
                navigationToHomeReadyMs,
                createToBoardVisibleMs: boardVisibleAt - createStartedAt,
                boardVisibleToAtlasReadyMs: atlasReadyAt - boardVisibleAt,
            },
            interactions: interactionSummaries,
            longTasks: {
                count: timings.longTasks.length,
                maxMs: Math.max(0, ...timings.longTasks.map((task) => task.duration)),
                entries: timings.longTasks,
            },
            ...browserMetrics,
            userTimingMeasures: timings.measures,
            resources: timings.resources,
            limitations: [
                'Connected-component drag requires a deterministic pre-connected board fixture and is not included yet.',
                'JavaScript parse/evaluation and GPU memory require a Chrome trace; resource and heap metrics are reported separately here.',
                'Physical Pixel 7a thermal and real-network checks are manual rollout gates.',
            ],
        };
        const markdown = markdownSummary(report);
        const jsonPath = testInfo.outputPath('jigsaw-performance.json');
        const markdownPath = testInfo.outputPath('jigsaw-performance.md');
        await Promise.all([
            writeFile(jsonPath, JSON.stringify(report, null, 2)),
            writeFile(markdownPath, markdown),
        ]);
        await testInfo.attach('jigsaw-performance.json', {
            path: jsonPath,
            contentType: 'application/json',
        });
        await testInfo.attach('jigsaw-performance.md', {
            path: markdownPath,
            contentType: 'text/markdown',
        });
        console.log(markdown);
    } finally {
        await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1}).catch(() => {});
        await guestContext.close().catch(() => {});
        await hostContext.close().catch(() => {});
        await lobby.stop();
        await peerServer.stop();
    }
});

async function routeDeterministicCatalog(context: BrowserContext) {
    const body = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200" viewBox="0 0 1600 1200"><rect width="1600" height="1200" fill="#dbeafe"/><path d="M0 0 1600 1200M1600 0 0 1200" stroke="#0f766e" stroke-width="48"/><circle cx="800" cy="600" r="280" fill="#f59e0b"/></svg>`;
    await context.route('https://upload.wikimedia.org/**', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'image/svg+xml',
            headers: {'access-control-allow-origin': '*', 'cache-control': 'no-store'},
            body,
        }),
    );
}

async function installCollectors(page: Page) {
    await page.addInitScript(() => {
        const collector = {
            label: '',
            events: [] as EventSample[],
            longTasks: [] as Array<{startTime: number; duration: number}>,
            subBoardStorageWrites: 0,
        };
        (window as any).__jigsawPerf = collector;
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key.startsWith('umkehr:react-crdt:jigsaw-sub-board-ui:')) {
                collector.subBoardStorageWrites += 1;
            }
            return setItem.call(this, key, value);
        };
        for (const type of ['pointermove', 'pointerup']) {
            addEventListener(
                type,
                (event) => {
                    if (!collector.label) return;
                    const startedAt = performance.now();
                    requestAnimationFrame(() => {
                        collector.events.push({
                            label: collector.label,
                            type: event.type,
                            latencyMs: performance.now() - startedAt,
                        });
                    });
                },
                {capture: true},
            );
        }
        try {
            new PerformanceObserver((list) => {
                for (const entry of list.getEntries())
                    collector.longTasks.push({
                        startTime: entry.startTime,
                        duration: entry.duration,
                    });
            }).observe({type: 'longtask', buffered: true});
        } catch {
            // Long Task API is unavailable in some Chromium modes.
        }
    });
}

async function setLabel(page: Page, label: string) {
    await page.evaluate((next) => ((window as any).__jigsawPerf.label = next), label);
}

async function measurePieceDrag(
    page: Page,
    cdp: CDPSession,
    measuredPieces: Set<number>,
    label: string,
) {
    const piece = await hitTestablePieceExcept(page, [...measuredPieces]);
    expect(piece).toBeTruthy();
    measuredPieces.add(piece!.piece);
    const before = await pieceBoundingBox(page, piece!.piece);
    expect(before).toBeTruthy();
    const viewport = await page.getByTestId('jigsaw-viewport').boundingBox();
    expect(viewport).toBeTruthy();
    await setLabel(page, label);
    const directionX = piece!.center.x < viewport!.x + viewport!.width / 2 ? 1 : -1;
    const directionY = piece!.center.y < viewport!.y + viewport!.height / 2 ? 1 : -1;
    await touchDrag(
        cdp,
        piece!.center,
        {
            x: piece!.center.x + 42 * directionX,
            y: piece!.center.y + 28 * directionY,
        },
        8,
    );
    await expect
        .poll(async () => {
            const current = await pieceBoundingBox(page, piece!.piece);
            return current ? Math.hypot(current.x - before!.x, current.y - before!.y) : 0;
        })
        .toBeGreaterThan(10);
}

async function measureMainPan(page: Page, cdp: CDPSession, label: string) {
    const box = await page.getByTestId('jigsaw-viewport').boundingBox();
    expect(box).toBeTruthy();
    await setLabel(page, label);
    const x = box!.x + box!.width * 0.82;
    const y = box!.y + box!.height * 0.74;
    const direction = sampleDirection(label);
    await touchDrag(cdp, {x, y}, {x: x - 38 * direction, y: y - 24 * direction}, 8);
}

async function measurePinch(page: Page, cdp: CDPSession, target: Locator, label: string) {
    const box = await target.boundingBox();
    expect(box).toBeTruthy();
    const x = box!.x + box!.width / 2;
    const y = box!.y + box!.height / 2;
    const direction = sampleDirection(label);
    const startSpread = direction > 0 ? 24 : 39;
    await setLabel(page, label);
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
            {x: x - startSpread, y},
            {x: x + startSpread, y},
        ],
    });
    for (let step = 1; step <= 5; step++) {
        const spread = startSpread + direction * step * 3;
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [
                {x: x - spread, y},
                {x: x + spread, y},
            ],
        });
    }
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}

async function measureSubBoardPan(
    page: Page,
    cdp: CDPSession,
    panel: Locator,
    label: string,
) {
    const surface = panel.locator('.jigsawSubBoardSurface');
    const box = await surface.boundingBox();
    expect(box).toBeTruthy();
    await setLabel(page, label);
    const x = box!.x + 18;
    const y = box!.y + 18;
    const direction = sampleDirection(label);
    await touchDrag(cdp, {x, y}, {x: x + 34 * direction, y: y + 22 * direction}, 6);
}

async function measurePanelMove(page: Page, cdp: CDPSession, panel: Locator, label: string) {
    const handle = panel.getByRole('button', {name: /^Move sub-board/});
    const box = await handle.boundingBox();
    expect(box).toBeTruthy();
    await setLabel(page, label);
    const direction = sampleDirection(label);
    const start = {x: box!.x + box!.width / 2, y: box!.y + box!.height / 2};
    await touchDrag(
        cdp,
        start,
        {x: start.x + 12 * direction, y: start.y - 8 * direction},
        4,
    );
}

async function measurePanelResize(page: Page, cdp: CDPSession, panel: Locator, label: string) {
    const handle = panel.getByRole('button', {name: 'Resize sub-board'});
    const box = await handle.boundingBox();
    expect(box).toBeTruthy();
    await setLabel(page, label);
    const direction = sampleDirection(label);
    const start = {x: box!.x + box!.width / 2, y: box!.y + box!.height / 2};
    await touchDrag(
        cdp,
        start,
        {x: start.x + 8 * direction, y: start.y + 6 * direction},
        4,
    );
}

async function touchDrag(
    cdp: CDPSession,
    start: {x: number; y: number},
    end: {x: number; y: number},
    steps: number,
) {
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{...start, id: 1}],
    });
    for (let step = 1; step <= steps; step++) {
        const progress = step / steps;
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [
                {
                    id: 1,
                    x: start.x + (end.x - start.x) * progress,
                    y: start.y + (end.y - start.y) * progress,
                },
            ],
        });
    }
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}

function sampleDirection(label: string) {
    const sample = Number(label.match(/:(\d+)$/)?.[1] ?? 0);
    return sample % 2 === 0 ? 1 : -1;
}

async function collectBrowserMetrics(page: Page, cdp: CDPSession) {
    const heap = await cdp.send('Runtime.getHeapUsage');
    return page.evaluate(
        (heapUsage) => ({
            dom: {
                elements: document.getElementsByTagName('*').length,
                pieceNodes: document.querySelectorAll('.jigsawPiece').length,
                minimapPaths: document.querySelectorAll('.jigsawMinimap path').length,
                svgNodes: document.querySelectorAll('svg').length,
            },
            heap: {usedBytes: heapUsage.usedSize, totalBytes: heapUsage.totalSize},
            subBoardStorageWrites: (window as any).__jigsawPerf.subBoardStorageWrites as number,
        }),
        heap,
    );
}

function summarizeInteractions(events: EventSample[]) {
    const groups = new Map<string, number[]>();
    for (const event of events) {
        const interaction = event.label.replace(/:\d+$/, '');
        const group =
            interaction === 'piece-drag' && event.type === 'pointerup'
                ? 'drop-snap'
                : event.type === 'pointermove'
                  ? interaction
                  : null;
        if (!group) continue;
        const values = groups.get(group) ?? [];
        values.push(event.latencyMs);
        groups.set(group, values);
    }
    return Object.fromEntries([...groups].map(([label, values]) => [label, summarize(values)]));
}

function summarize(values: number[]): Summary {
    const sorted = [...values].sort((a, b) => a - b);
    return {
        medianMs: percentile(sorted, 0.5),
        p95Ms: percentile(sorted, 0.95),
        samples: sorted.length,
    };
}

function percentile(sorted: number[], percentileValue: number) {
    if (!sorted.length) return null;
    return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * percentileValue) - 1)];
}

function markdownSummary(report: any) {
    const rows = Object.entries(report.interactions as Record<string, Summary>)
        .map(
            ([name, value]) =>
                `| ${name} | ${format(value.medianMs)} | ${format(value.p95Ms)} | ${value.samples} |`,
        )
        .join('\n');
    return `# Jigsaw Strangers performance\n\n- Home ready: ${format(report.startup.navigationToHomeReadyMs)} ms\n- Board visible: ${format(report.startup.createToBoardVisibleMs)} ms\n- Atlas after board: ${format(report.startup.boardVisibleToAtlasReadyMs)} ms\n- Long tasks: ${report.longTasks.count} (max ${format(report.longTasks.maxMs)} ms)\n- DOM elements: ${report.dom.elements}\n- Heap used: ${(report.heap.usedBytes / 1024 / 1024).toFixed(1)} MiB\n- Sub-board storage writes: ${report.subBoardStorageWrites}\n\n| Interaction | Median ms | p95 ms | Samples |\n| --- | ---: | ---: | ---: |\n${rows}\n`;
}

function format(value: number | null) {
    return value === null ? 'n/a' : value.toFixed(1);
}
