import type { Browser, Page } from "@playwright/test";
import { test as base, expect, type Show } from "../fixtures.mjs";
import { drawnMarchers, goTo, readField, waitForIdle } from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// Measurement for #1777: a placed circle of 200 stalls once per drag of its size handle (170-470 ms,
// seen on Linux with an RTX 3060 Ti). A measurement, not a check: it runs only with CIRCLE_STALL=1,
// in a headed Chromium on the GPU. Each drag goes round a small circle by the handle for 2.5 s, as
// shape-turn-fps.spec.mts drags, and prints the frame gaps over CIRCLE_STALL_GAP ms (25), the
// WebGL calls made during it, and, from a CPU profile, where the time went in each busy stretch.
//
//   CIRCLE_STALL=1 pnpm exec playwright test --project=browser --workers=1 \
//     e2e/browser/tests/circle-resize-stall.spec.mts
//
// Knobs: CIRCLE_STALL_RUNS (drags, 3), CIRCLE_STALL_PROFILE=0 (no CPU profile, which slows the
// page), CIRCLE_STALL_TRACE=<path prefix> (a Chrome trace of each drag), CIRCLE_STALL_CPU=<rate>
// (CPU throttling), CIRCLE_STALL_PROBE=1 (time window.fieldTest.shapeOverlay() mid-drag, as the
// fps spec does), CIRCLE_STALL_ARGS (more Chromium flags), CIRCLE_STALL_MIN, _SELF and _TOTAL
// (the profile's stretch length and how many functions it lists).

const test = base.extend<
    Record<string, never>,
    { chromium: Browser | undefined }
>({
    chromium: [
        async ({ playwright }, use) => {
            const browser = await playwright.chromium.launch({
                headless: process.env.CIRCLE_STALL_HEADLESS === "1",
                args: [
                    "--ignore-gpu-blocklist",
                    ...(process.env.CIRCLE_STALL_ARGS?.split(" ").filter(
                        Boolean,
                    ) ?? []),
                ],
            });
            await use(browser);
            await browser.close();
        },
        { scope: "worker" },
    ],
});

const RUN = process.env.CIRCLE_STALL === "1";
test.skip(!RUN, "a measurement: set CIRCLE_STALL=1");

const BAND: SeedPosition[] = Array.from({ length: 200 }, (_, i) => [
    i + 1,
    380 + (i % 20) * 26,
    200 + Math.floor(i / 20) * 26,
]);

test.use({
    appSettings: { optOutAnalytics: true, editorMode: "basic" },
    seedSql: [
        ...seedShowSql({
            beats: 44,
            measureStarts: [1, 5, 9, 13, 17, 21, 25, 29, 33, 37, 41],
            pageStarts: [1, 9, 17, 25, 33],
            marchers: BAND.map(([id]) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [BAND, [], [], [], [], []],
        }),
        "DELETE FROM timeline_change_log",
    ],
    allowedPageErrors: [/Audio worklet error/],
});

type Point = { x: number; y: number };

async function toScreen(page: Page, p: Point): Promise<Point> {
    const [marcher] = await drawnMarchers(page);
    const { zoom } = (await readField(page)).viewport;
    return {
        x: marcher!.screen.x + (p.x - marcher!.x) * zoom,
        y: marcher!.screen.y + (p.y - marcher!.y) * zoom,
    };
}

async function fieldDrag(page: Page, from: Point, to: Point) {
    const a = await toScreen(page, from);
    const b = await toScreen(page, to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
}

const recipes = (show: Show) =>
    show.query<{ id: number }>("SELECT id FROM timeline_shape_recipes");

type ProfileNode = {
    id: number;
    callFrame: {
        functionName: string;
        url: string;
        lineNumber: number;
    };
    children?: number[];
};
type Profile = {
    nodes: ProfileNode[];
    startTime: number;
    samples: number[];
    timeDeltas: number[];
};

/** Every stretch of samples off idle over 25 ms, and the time in each by function */
function stretches(profile: Profile) {
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const parent = new Map<number, number>();
    for (const n of profile.nodes)
        for (const c of n.children ?? []) parent.set(c, n.id);
    const idle = (id: number) =>
        byId.get(id)!.callFrame.functionName === "(idle)";
    let t = profile.startTime;
    const times = profile.timeDeltas.map((d) => (t += d));
    const runs: { from: number; to: number }[] = [];
    let start = -1;
    let lastBusy = -1;
    const close = () => {
        if (
            start >= 0 &&
            times[lastBusy]! - times[start]! >
                Number(process.env.CIRCLE_STALL_MIN ?? 25) * 1000
        )
            runs.push({ from: start, to: lastBusy });
        start = -1;
    };
    for (let i = 0; i < profile.samples.length; i++) {
        if (idle(profile.samples[i]!)) {
            if (start >= 0 && times[i]! - times[lastBusy]! > 2000) close();
            continue;
        }
        if (start < 0) start = i;
        lastBusy = i;
    }
    close();
    const label = (n: ProfileNode) =>
        `${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").pop()}:${n.callFrame.lineNumber + 1}`;
    const top = (m: Map<string, number>, n: number) =>
        [...m]
            .sort((a, b) => b[1] - a[1])
            .slice(0, n)
            .map(([k, v]) => `${v.toFixed(1)}ms ${k}`);
    return runs.map((best) => {
        const self = new Map<string, number>();
        const total = new Map<string, number>();
        for (let i = best.from + 1; i <= best.to; i++) {
            const dt = (times[i]! - times[i - 1]!) / 1000;
            const id = profile.samples[i]!;
            const node = byId.get(id)!;
            self.set(label(node), (self.get(label(node)) ?? 0) + dt);
            const seen = new Set<string>();
            for (
                let at: number | undefined = id;
                at !== undefined;
                at = parent.get(at)
            ) {
                const l = label(byId.get(at)!);
                if (seen.has(l)) continue;
                seen.add(l);
                total.set(l, (total.get(l) ?? 0) + dt);
            }
        }
        return {
            ms: Math.round((times[best.to]! - times[best.from]!) / 1000),
            atMs: Math.round((times[best.from]! - profile.startTime) / 1000),
            self: top(self, Number(process.env.CIRCLE_STALL_SELF ?? 12)),
            total: top(total, Number(process.env.CIRCLE_STALL_TOTAL ?? 40)),
        };
    });
}

async function dragWithProfile(show: Show) {
    const { page } = show;
    const handles = await page.evaluate(
        () => window.fieldTest!.shapeOverlay?.()?.handles ?? [],
    );
    expect(handles.length).toBeGreaterThan(0);
    const h = handles[0]!;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Profiler.enable");
    if (process.env.CIRCLE_STALL_CPU)
        await cdp.send("Emulation.setCPUThrottlingRate", {
            rate: Number(process.env.CIRCLE_STALL_CPU),
        });
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await page.evaluate(() => {
        const w = window as unknown as {
            __frames: number[];
            __on: boolean;
        };
        w.__frames = [];
        w.__on = true;
        const gen = ((w as unknown as { __gen: number }).__gen =
            ((w as unknown as { __gen?: number }).__gen ?? 0) + 1);
        const tick = (t: number) => {
            if ((w as unknown as { __gen: number }).__gen !== gen) return;
            w.__frames.push(t);
            if (w.__on) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
    const profiling = process.env.CIRCLE_STALL_PROFILE !== "0";
    const tracePath = process.env.CIRCLE_STALL_TRACE
        ? `${process.env.CIRCLE_STALL_TRACE}-${Date.now()}.json`
        : null;
    if (tracePath)
        await page
            .context()
            .browser()!
            .startTracing(page, {
                path: tracePath,
                categories: [
                    "devtools.timeline",
                    "disabled-by-default-devtools.timeline",
                    "blink",
                    "cc",
                    "gpu",
                    "viz",
                    "v8",
                    "toplevel",
                ],
            });
    if (profiling) await cdp.send("Profiler.start");
    const t0 = await page.evaluate(() => performance.now());
    await page.mouse.move(h.x, h.y);
    await page.mouse.down();
    const tDown = await page.evaluate(() => performance.now());
    const sizes: number[] = [];
    let moves = 0;
    let probe: number[] | null = null;
    const until = Date.now() + 2500;
    for (let i = 0; Date.now() < until; i++) {
        // Round a small circle by the handle, as shape-turn-fps.spec.mts drags
        const a = (i / 30) * 2 * Math.PI;
        await page.mouse.move(
            h.x - 20 + 20 * Math.cos(a),
            h.y - 20 + 20 * Math.sin(a),
        );
        moves++;
        if (i === 40 && process.env.CIRCLE_STALL_PROBE === "1")
            probe = await page.evaluate(() => {
                const t = performance.now();
                const o = window.fieldTest!.shapeOverlay?.();
                return [
                    Math.round(t),
                    Math.round(performance.now() - t),
                    o?.walks.length ?? -1,
                ];
            });
        if (i % 25 === 0)
            sizes.push(
                await page.evaluate(() => {
                    const o = window.fieldTest!.shapeOverlay?.();
                    const xs = (o?.spots ?? []).map((p) => p.x);
                    return Math.round(Math.max(...xs) - Math.min(...xs));
                }),
            );
    }
    const tUp = await page.evaluate(() => performance.now());
    await page.mouse.up();
    await waitForIdle(page);
    if (tracePath) await page.context().browser()!.stopTracing();
    const profile = profiling
        ? ((await cdp.send("Profiler.stop")) as unknown as { profile: Profile })
              .profile
        : null;
    const { frames } = await page.evaluate(() => {
        const w = window as unknown as {
            __frames: number[];
            __on: boolean;
        };
        w.__on = false;
        return { frames: w.__frames };
    });
    const gl = await page.evaluate(() => {
        const w = window as unknown as { __gl?: [number, string, number][] };
        const out = w.__gl ?? [];
        w.__gl = [];
        return out;
    });
    const glCalls = new Map<
        string,
        { n: number; sum: number; first: number }
    >();
    for (const [at, name, v] of gl) {
        if (at < t0) continue;
        const e = glCalls.get(name) ?? {
            n: 0,
            sum: 0,
            first: Math.round(at - t0),
        };
        e.n++;
        e.sum += v;
        glCalls.set(name, e);
    }
    const gaps = frames.slice(1).map((t, i) => t - frames[i]!);
    const slow = gaps.flatMap((g, i) =>
        g > Number(process.env.CIRCLE_STALL_GAP ?? 25)
            ? [`${Math.round(frames[i]! - t0)}+${Math.round(g)}`]
            : [],
    );
    return {
        sizes,
        downAt: Math.round(tDown - t0),
        upAt: Math.round(tUp - t0),
        slow,
        median: [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)],
        fps: Math.round(
            (frames.length - 1) / ((frames.at(-1)! - frames[0]!) / 1000),
        ),
        moves,
        trace: tracePath,
        gl: Object.fromEntries(glCalls),
        probe: probe && `${probe[0]! - t0}+${probe[1]} (${probe[2]} walks)`,
        stretches: profile ? stretches(profile) : [],
    };
}

/** Logs the WebGL calls that cost the driver most: compiles, links, texture and buffer uploads */
function glSpy() {
    const log: [number, string, number][] = [];
    (window as unknown as { __gl: typeof log }).__gl = log;
    for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
        const proto = C.prototype as unknown as Record<
            string,
            (...a: unknown[]) => unknown
        >;
        const sizeOf = (a: unknown[]) => {
            for (const x of a)
                if (x && typeof x === "object" && "byteLength" in (x as object))
                    return (x as ArrayBufferView).byteLength;
            const w = a.find(
                (x) => typeof x === "object" && x && "width" in (x as object),
            ) as { width: number; height: number } | undefined;
            return w
                ? w.width * w.height * 4
                : typeof a[1] === "number"
                  ? (a[1] as number)
                  : 0;
        };
        for (const name of [
            "compileShader",
            "linkProgram",
            "texImage2D",
            "texImage3D",
            "texStorage2D",
            "bufferData",
            "bufferSubData",
            "drawElementsInstanced",
            "drawArraysInstanced",
            "drawElements",
            "drawArrays",
            "readPixels",
            "getProgramParameter",
            "getShaderParameter",
            "createTexture",
            "createBuffer",
            "deleteProgram",
            "deleteTexture",
            "deleteBuffer",
        ]) {
            const f = proto[name];
            if (!f) continue;
            proto[name] = function (this: unknown, ...a: unknown[]) {
                const t = performance.now();
                const out = f.apply(this, a);
                log.push([
                    t,
                    name,
                    name.startsWith("tex") || name.startsWith("buffer")
                        ? sizeOf(a)
                        : Math.round((performance.now() - t) * 10) / 10,
                ]);
                return out;
            };
        }
    }
}

test("200 members: dragging a placed circle's size handle", async ({
    show,
}) => {
    const { page } = show;
    await page.addInitScript(glSpy);
    await page.reload();
    await waitForIdle(page);
    await goTo(page, "m5");
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection.length)
        .toBe(200);
    await page.keyboard.press("o");
    await fieldDrag(page, { x: 640, y: 330 }, { x: 900, y: 330 });
    await expect(page.getByTestId("shape-tool-readout")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await recipes(show)).length).toBe(1);
    await waitForIdle(page);
    for (let run = 0; run < Number(process.env.CIRCLE_STALL_RUNS ?? 3); run++) {
        const result = await dragWithProfile(show);
        console.log(`run ${run}: ${JSON.stringify(result, null, 1)}`);
    }
});
