// Spike 3.0a harness. Usage: node harness.mjs <command> <site> [arg]
// Commands: main | cold | spare | mem | correct | feas | auto | trace <fresh|shared>
import { performance } from 'node:perf_hooks';
import { startRenderer } from './render-core.mjs';
import {
  ROOT,
  privateBytes,
  round,
  save,
  saveHtml,
  sha,
  siteOf,
  sleep,
  spawnOnce,
  spawnSpare,
  stats,
  titleOverlay,
} from './lib.mjs';

const [command, siteName, arg] = process.argv.slice(2);
const site = siteOf(siteName);
const slug = (p) =>
  p === '/' ? 'home' : p.replace(/^\//, '').replaceAll('/', '_');
const count = (r) => r.documents?.length ?? `ERR ${r.status}`;
const job = (p = site.home, envelope) => ({
  path: p,
  envelope: envelope ?? { documents: {}, media: {} },
});
const cmds = {};

// (d) the same render in the shared main-thread node (also: the 7,0,0 evidence).
cmds.main = async () => {
  const before = privateBytes();
  const t = performance.now();
  const r = await startRenderer({ out: site.out, root: ROOT });
  const importMs = performance.now() - t;
  const after = privateBytes();
  const seq = [];
  for (const p of [site.home, site.home, site.home, site.blog, site.blog]) {
    const x = await r.render(p);
    seq.push({
      path: p,
      ms: round(x.ms),
      docs: count(x),
      status: x.status,
      serverRenderMs: x.serverRenderMs,
    });
  }
  const afterRenders = privateBytes();
  console.log(
    JSON.stringify({
      importMs: round(importMs),
      before,
      after,
      afterRenders,
      seq,
    }),
  );
  save('main', siteName, {
    importMs: round(importMs),
    loadMemoryMB: { before, afterImport: after, afterRenders },
    sequence: seq,
  });
  await r.close();
};

// (a) cold: new Worker -> first render's answer. Three runs, each a fresh use-once worker.
cmds.cold = async () => {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const w = spawnOnce(site, job());
    const res = await w.result;
    await w.exited;
    runs.push({
      totalMs: round(res.totalMs),
      loadMs: round(res.loadMs),
      renderMs: round(res.ms),
      docs: count(res),
      status: res.status,
    });
    await sleep(500);
  }
  save('cold', siteName, {
    runs,
    totalMs: stats(runs.map((r) => r.totalMs)),
    loadMs: stats(runs.map((r) => r.loadMs)),
    renderMs: stats(runs.map((r) => r.renderMs)),
  });
};

// (b) a spare worker that already loaded the module: time from the render request to its answer.
cmds.spare = async () => {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const w = spawnSpare(site);
    const ready = await w.ready;
    const warmed = arg === 'warm' ? await w.warm() : undefined;
    await sleep(300);
    const t = performance.now();
    const res = await w.render(site.home);
    const answerMs = performance.now() - t;
    const second = await w.render(site.home); // same worker, second render: container/modules warm
    await w.close();
    runs.push({
      warmMs: warmed && round(warmed.ms),
      readyMs: round(ready.readyMs),
      loadMs: round(ready.loadMs),
      answerMs: round(answerMs),
      docs: count(res),
      secondRenderMs: round(second.ms),
      secondDocs: count(second),
    });
    await sleep(500);
  }
  save(arg === 'warm' ? 'spare.warm' : 'spare', siteName, {
    runs,
    answerMs: stats(runs.map((r) => r.answerMs)),
    readyMs: stats(runs.map((r) => r.readyMs)),
    secondRenderMs: stats(runs.map((r) => r.secondRenderMs)),
  });
};

// (c) commit charge of a worker: PrivateMemorySize64 of this node process, before and after.
cmds.mem = async () => {
  await sleep(500);
  const baseline = privateBytes();
  const w = spawnSpare(site);
  await w.ready;
  const loaded = privateBytes();
  const r = await w.render(site.home);
  const rendered = privateBytes();
  const w2 = spawnSpare(site);
  await w2.ready;
  const twoWorkers = privateBytes();
  await w.close();
  await w2.close();
  await sleep(1500);
  const afterExit = privateBytes();
  const d = (a, b) => round(a.privateMB - b.privateMB);
  const out = {
    baseline,
    loaded,
    rendered,
    twoWorkers,
    afterExit,
    workerLoadedMB: d(loaded, baseline),
    workerRenderedMB: d(rendered, baseline),
    secondWorkerMB: d(twoWorkers, rendered),
    releasedMB: d(rendered, afterExit),
    docs: count(r),
  };
  save(`mem.${arg ?? '1'}`, siteName, out);
};

// Item 3: three fresh workers list the same documents; an overlay title reaches the HTML.
cmds.correct = async () => {
  const pages = [site.home, site.blog];
  const fresh = {};
  for (const p of pages) {
    fresh[p] = [];
    for (let i = 0; i < 3; i++) {
      const w = spawnOnce(site, job(p));
      const res = await w.result;
      await w.exited;
      fresh[p].push({ docs: count(res), list: res.documents });
    }
  }
  // the same three renders in ONE shared worker (what a shared node does today)
  const shared = {};
  const sw = spawnSpare(site);
  await sw.ready;
  for (const p of pages) {
    shared[p] = [];
    for (let i = 0; i < 3; i++) shared[p].push(count(await sw.render(p)));
  }
  await sw.close();
  // overlay: a changed title reaches the HTML (fresh worker), and is absent without it
  const title = `SPIKE-TITLE-${Date.now()}`;
  const overlay = titleOverlay(site, site.title.key, title);
  const withOv = spawnOnce(site, job(site.title.page, overlay));
  const a = await withOv.result;
  await withOv.exited;
  const without = spawnOnce(site, job(site.title.page));
  const b = await without.result;
  await without.exited;
  const same = (list) =>
    list.every((x) => JSON.stringify(x.list) === JSON.stringify(list[0].list));
  save('correct', siteName, {
    freshDocs: Object.fromEntries(
      Object.entries(fresh).map(([p, l]) => [p, l.map((x) => x.docs)]),
    ),
    freshSameLists: Object.fromEntries(
      Object.entries(fresh).map(([p, l]) => [p, same(l)]),
    ),
    sharedWorkerDocs: shared,
    overlay: {
      key: site.title.key,
      page: site.title.page,
      title,
      inHtmlWithOverlay: a.html?.includes(title),
      inHtmlWithout: b.html?.includes(title),
      status: a.status,
      docsWithOverlay: count(a),
    },
  });
};

// Item 4: the same sequence of renders in the main thread and in one shared worker, HTML compared;
// plus fresh-worker renders; plus an /_image fetch (sharp) in both.
cmds.feas = async () => {
  const overlay = titleOverlay(site, site.title.key, 'SPIKE-TITLE-FEAS');
  const steps = [
    ...site.feasPages.map(([label, p]) => ({ label, path: p })),
    {
      label: `overlay title on ${site.title.page}`,
      path: site.title.page,
      envelope: overlay,
    },
  ];
  const run = async (render) => {
    const out = [];
    for (const s of steps) {
      const r = await render(
        s.path,
        s.envelope ?? { documents: {}, media: {} },
      );
      out.push({
        ...s,
        envelope: undefined,
        status: r.status,
        docs: count(r),
        html: r.html ?? '',
        limits: r.limits,
      });
    }
    return out;
  };
  const main = await startRenderer({ out: site.out, root: ROOT });
  const mainOut = await run((p, e) => main.render(p, e));
  // first /_image url of the home page, fetched in main
  const imageUrl = (html) =>
    /src="(\/_image\?[^"]+)"/
      .exec(html)?.[1]
      ?.replaceAll('&#38;', '&')
      .replaceAll('&amp;', '&');
  const imgStep = mainOut.find((s) => imageUrl(s.html));
  const url = imgStep && imageUrl(imgStep.html);
  const mainImg = url ? await main.fetchBytes(url) : undefined;
  await main.close();
  const sw = spawnSpare(site);
  await sw.ready;
  const sharedOut = await run((p, e) => sw.render(p, e));
  const workerImg = url ? await sw.bytes(url) : undefined;
  await sw.close();
  const freshOut = [];
  for (const s of steps) {
    const w = spawnOnce(site, job(s.path, s.envelope));
    const r = await w.result;
    await w.exited;
    freshOut.push({ docs: count(r), html: r.html ?? '' });
  }
  const diffAt = (a, b) => {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i;
  };
  const cmp = (a, b) => ({
    identical: a === b,
    lenA: a.length,
    lenB: b.length,
    ...(a === b
      ? {}
      : {
          firstDiff: diffAt(a, b),
          ctxA: a.slice(Math.max(0, diffAt(a, b) - 60), diffAt(a, b) + 120),
          ctxB: b.slice(Math.max(0, diffAt(a, b) - 60), diffAt(a, b) + 120),
        }),
  });
  const rows = steps.map((s, i) => {
    saveHtml(`${siteName}.${i}-${slug(s.path)}.main.html`, mainOut[i].html);
    saveHtml(
      `${siteName}.${i}-${slug(s.path)}.sharedworker.html`,
      sharedOut[i].html,
    );
    saveHtml(
      `${siteName}.${i}-${slug(s.path)}.freshworker.html`,
      freshOut[i].html,
    );
    return {
      page: s.label,
      path: s.path,
      status: mainOut[i].status,
      hash: sha(mainOut[i].html),
      htmlBytes: mainOut[i].html.length,
      docsMain: mainOut[i].docs,
      docsSharedWorker: sharedOut[i].docs,
      docsFreshWorker: freshOut[i].docs,
      mainVsSharedWorker: cmp(mainOut[i].html, sharedOut[i].html),
      mainVsFreshWorker: cmp(mainOut[i].html, freshOut[i].html),
      limits: mainOut[i].limits,
    };
  });
  save('feas', siteName, {
    rows,
    image: url
      ? {
          url: url.slice(0, 160),
          mainStatus: mainImg.status,
          workerStatus: workerImg.status,
          mainType: mainImg.type,
          workerType: workerImg.ctype,
          mainBytes: mainImg.bytes.length,
          workerBytes: workerImg.bytes.length,
          identical:
            Buffer.compare(mainImg.bytes, Buffer.from(workerImg.bytes)) === 0,
        }
      : 'no /_image url in the pages',
  });
};

// Baseline for item 4: the same page rendered twice in the main thread (no worker). Differences here are the site's own randomness.
cmds.baseline = async () => {
  const main = await startRenderer({ out: site.out, root: ROOT });
  const pages = site.feasPages.map(([, p]) => p);
  for (let round_ = 0; round_ < 2; round_++)
    for (const p of pages)
      saveHtml(
        `${siteName}.base${round_}-${slug(p)}.main.html`,
        (await main.render(p)).html ?? '',
      );
  await main.close();
  save('baseline', siteName, { pages });
};

// Crash hunt: N workers at once, each does `steps` (comma list of load, warm, render), then exits. The
// caller counts non-zero exits (a native crash kills the whole process).
cmds['stress-one'] = async () => {
  const steps = (arg ?? 'load').split(',');
  const n = Number(process.env.WORKERS ?? 2);
  const ws = Array.from({ length: n }, () => spawnSpare(site));
  await Promise.all(
    ws.map(async (w) => {
      await w.ready;
      for (const step of steps) {
        if (step === 'warm') await w.warm();
        if (step === 'render')
          await w.render(site.trace.page, { documents: {}, media: {} });
      }
      await w.close();
    }),
  );
  console.log('ok');
};

// Does commit charge come back after fresh workers exit? Ten use-once workers in a row; commit after each.
cmds.churn = async () => {
  await sleep(500);
  const base = privateBytes().privateMB;
  const after = [];
  for (let i = 0; i < 10; i++) {
    const w = spawnOnce(site, job());
    await w.result;
    await w.exited;
    await sleep(1000);
    after.push(privateBytes().privateMB);
  }
  save('churn', siteName, { baseMB: base, afterEachWorkerExitMB: after });
};

// Lead's add-on: commit charge at rest and after 50 renders of one page, per mode.
// fresh = a worker per render with one spare kept loaded; shared = one long-lived worker.
cmds.rss50 = async () => {
  const mode = arg === 'shared' ? 'shared' : 'fresh';
  await sleep(500);
  const base = privateBytes();
  let spare = spawnSpare(site);
  await spare.ready;
  await sleep(1000);
  const atRest = privateBytes();
  const docs = [];
  for (let i = 0; i < 50; i++) {
    let w = spare;
    if (mode === 'fresh') spare = spawnSpare(site);
    docs.push(count(await w.render(site.home)));
    if (mode === 'fresh') {
      await w.close();
      await spare.ready;
    }
  }
  await sleep(1500);
  const after50 = privateBytes();
  save(`rss50.${mode}`, siteName, {
    mode,
    baselineNoWorker: base,
    atRest,
    after50,
    growthMB: round(after50.privateMB - atRest.privateMB),
    docsFirstLast: [docs[0], docs.at(-1)],
  });
};

// Item 5: the `auto` check. Two renders of the same path in ONE shared worker; compare documents read.
cmds.auto = async () => {
  const seq = async (paths) => {
    const sw = spawnSpare(site);
    await sw.ready;
    const out = [];
    for (const p of paths)
      out.push({ path: p, docs: count(await sw.render(p)) });
    await sw.close();
    return out;
  };
  const flag = (list, p) => {
    const xs = list.filter((x) => x.path === p).map((x) => x.docs);
    return xs.length > 1 && typeof xs[1] === 'number' && xs[1] < xs[0];
  };
  const homeTwice = await seq([site.home, site.home]);
  const blogTwiceOnly = await seq([site.blog, site.blog]);
  const homeThenBlog = await seq([site.home, site.home, site.blog, site.blog]);
  const listTwice = await seq(['/blog', '/blog']);
  save('auto', siteName, {
    homeTwice,
    homeFlagged: flag(homeTwice, site.home),
    blogRouteTwiceOnly: blogTwiceOnly,
    blogRouteFlaggedAlone: flag(blogTwiceOnly, site.blog),
    homeTwiceThenBlogTwice: homeThenBlog,
    blogFlaggedAfterHome: flag(homeThenBlog, site.blog),
    blogListTwice: listTwice,
    blogListFlagged: flag(listTwice, '/blog'),
  });
};

// Item 6: the typing trace. An edit every 150 ms for 10 s on one page.
cmds.trace = async () => {
  const mode = arg === 'shared' ? 'shared' : 'fresh';
  const { key, page } = site.trace;
  const EDITS = 67; // t = 0, 150, ... 9900 ms: the same sequence in every run
  const envelopes = Array.from({ length: EDITS }, (_, i) =>
    titleOverlay(site, key, `Spike edit ${i}`),
  );
  const warm = process.env.WARM === '1'; // spares also run POST /__preview/warm before they count as ready
  const SPARES = Number(process.env.SPARES ?? 1); // fresh mode: workers kept loaded ahead of the next render
  const spares = [];
  const topUp = () => {
    while (spares.length < SPARES) spares.push(spawnSpare(site, { warm }));
  };
  topUp();
  await Promise.all(spares.map((w) => w.ready)); // steady state: the spares are loaded when typing starts
  const shared = mode === 'shared' ? spares[0] : undefined;
  await sleep(500);
  const editAt = new Array(EDITS).fill(0);
  const completions = []; // { edit, at, started, waitedForWorker, workerWaitMs, totalMs, hasTitle }
  let running = false;
  let waiting = null;
  let superseded = 0;
  let noReady = 0;
  let renders = 0;
  const t0 = performance.now();
  const done = new Promise((resolve) => {
    cmds._finish = resolve;
  });
  const idle = () => !running && waiting === null;
  const start = async (i) => {
    running = true;
    renders++;
    const asked = performance.now();
    let worker;
    let waited = false;
    if (shared) worker = shared;
    else {
      worker = spares.find((w) => w.state.isReady);
      if (worker) spares.splice(spares.indexOf(worker), 1);
      else {
        noReady++;
        waited = true;
        worker = spares.shift();
        await worker.ready;
      }
      topUp(); // replace the spare at once
    }
    const gotWorker = performance.now();
    const res = await worker.render(page, envelopes[i]);
    const at = performance.now() - t0;
    completions.push({
      edit: i,
      at: round(at),
      waitedForWorker: waited,
      workerWaitMs: round(gotWorker - asked),
      renderMs: round(res.ms),
      status: res.status,
      hasTitle: res.html?.includes(`Spike edit ${i}`) ?? false,
    });
    if (!shared) worker.close();
    running = false;
    if (waiting !== null) {
      const n = waiting;
      waiting = null;
      void start(n);
    } else maybeFinish();
  };
  const maybeFinish = () => {
    if (idle() && editAt[EDITS - 1] > 0) cmds._finish();
  };
  for (let i = 0; i < EDITS; i++) {
    const target = t0 + i * 150;
    const delay = target - performance.now();
    if (delay > 0) await sleep(delay);
    editAt[i] = performance.now() - t0;
    if (running) {
      if (waiting !== null) superseded++;
      waiting = i;
    } else void start(i);
  }
  maybeFinish();
  await done;
  const previewMs = editAt.map((t, e) => {
    const c = completions.find((x) => x.edit >= e);
    return c ? c.at - t : NaN;
  });
  const finite = previewMs.filter(Number.isFinite);
  for (const w of spares) await w.close();
  save(
    `trace.${mode}${warm ? '-warm' : ''}${SPARES > 1 ? `-spares${SPARES}` : ''}`,
    siteName,
    {
      mode,
      warm,
      spares: shared ? 0 : SPARES,
      page,
      edits: EDITS,
      rendersRun: renders,
      superseded,
      rendersWithNoReadyWorker: noReady,
      keystrokeToPreviewMs: stats(finite),
      unansweredEdits: previewMs.length - finite.length,
      renderMs: stats(completions.map((c) => c.renderMs)),
      workerWaitMs: stats(completions.map((c) => c.workerWaitMs)),
      lastRenderHasFinalTitle: completions.at(-1)?.hasTitle,
      allStatus200: completions.every((c) => c.status === 200),
      completions,
    },
  );
};

if (!cmds[command]) throw new Error(`unknown command ${command}`);
await cmds[command]();
process.exit(0);
