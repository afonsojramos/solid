/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 *
 * hydrate()'s `schedule` option belongs to the root that passed it. Two
 * roots share one sharedConfig, so a root whose render or boundary resume
 * runs after another root has started must still use its own schedule. The
 * HTML is renderToString's output for each tree, with renderId "a" or "b".
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createContext, flush, Loading, useContext } from "solid-js";
import { hydrate } from "@solidjs/web";
import { bootstrapHydrationGlobal } from "../harness/hydration-bootstrap.js";

const sleep = () => new Promise(r => setTimeout(r, 0));

const One = (p: { seen: string[]; label: string }) => (
  <Loading fallback="pending">
    <span ref={() => p.seen.push(p.label)}>{p.label}</span>
  </Loading>
);
const ONE = (id: string, label: string) => `<span _hk=${id}0000>${label}</span>`;

const Ctx = createContext("default");
const Nested = (p: { seen: string[] }) => {
  const Child = () => {
    const ctx = useContext(Ctx);
    return <button ref={() => p.seen.push(ctx)}>Inner</button>;
  };
  return (
    <Ctx value="provided">
      <Loading fallback="outer">
        <div>
          Outer
          <Loading fallback="inner">
            <Child />
          </Loading>
        </div>
      </Loading>
    </Ctx>
  );
};
const NESTED = "<div _hk=00000>Outer<!--$--><button _hk=00001001>Inner</button><!--/--></div>";

describe("hydrate({ schedule }) with several roots", () => {
  let disposers: (() => void)[] = [];
  let hosts: HTMLDivElement[] = [];
  const host = (html: string) => {
    const el = document.body.appendChild(document.createElement("div"));
    el.innerHTML = html;
    hosts.push(el);
    return el;
  };

  beforeEach(() => {
    bootstrapHydrationGlobal();
  });
  afterEach(async () => {
    disposers.forEach(d => d());
    disposers = [];
    await sleep();
    hosts.forEach(el => el.remove());
    hosts = [];
    delete (globalThis as any)._$HY;
  });

  test("a root waiting on its assets does not join a later root's schedule", async () => {
    const hy = (globalThis as any)._$HY;
    let land!: () => void;
    hy.r.a_assets = { modA: "/assets/a.js" };
    hy.modules = {};
    hy.loading = {
      modA: new Promise<void>(r => (land = r)).then(() => void (hy.modules.modA = {}))
    };
    const a = host(ONE("a", "A"));
    const b = host(ONE("b", "B"));
    const seenA: string[] = [];
    const seenB: string[] = [];
    const queue: (() => void)[] = [];
    disposers.push(hydrate(() => <One seen={seenA} label="A" />, a, { renderId: "a" }));
    disposers.push(
      hydrate(() => <One seen={seenB} label="B" />, b, {
        renderId: "b",
        schedule: run => queue.push(run)
      })
    );
    expect(queue.length).toBe(1);

    land();
    await sleep();
    flush();
    // A never asked for a schedule: it hydrates when its assets land.
    expect(seenA).toEqual(["A"]);
    expect(queue.length).toBe(1);
    expect(seenB).toEqual([]);
    queue.shift()!();
    expect(seenB).toEqual(["B"]);
  });

  test("a scheduled root waiting on its assets keeps its schedule", async () => {
    const hy = (globalThis as any)._$HY;
    let land!: () => void;
    hy.r.a_assets = { modA: "/assets/a.js" };
    hy.modules = {};
    hy.loading = {
      modA: new Promise<void>(r => (land = r)).then(() => void (hy.modules.modA = {}))
    };
    const a = host(ONE("a", "A"));
    const b = host(ONE("b", "B"));
    const seenA: string[] = [];
    const seenB: string[] = [];
    const queue: (() => void)[] = [];
    disposers.push(
      hydrate(() => <One seen={seenA} label="A" />, a, {
        renderId: "a",
        schedule: run => queue.push(run)
      })
    );
    disposers.push(hydrate(() => <One seen={seenB} label="B" />, b, { renderId: "b" }));
    expect(seenB).toEqual(["B"]);
    expect(queue.length).toBe(0);

    land();
    await sleep();
    flush();
    expect(seenA).toEqual([]);
    expect(queue.length).toBe(1);
    queue.shift()!();
    expect(seenA).toEqual(["A"]);
  });

  test("a nested boundary keeps its root's schedule after another root starts", () => {
    const seen: string[] = [];
    const seenB: string[] = [];
    const queue: (() => void)[] = [];
    const a = host(NESTED);
    const b = host(ONE("b", "B"));
    disposers.push(hydrate(() => <Nested seen={seen} />, a, { schedule: run => queue.push(run) }));
    disposers.push(hydrate(() => <One seen={seenB} label="B" />, b, { renderId: "b" }));
    expect(seenB).toEqual(["B"]);
    expect(queue.length).toBe(1);

    // The outer boundary's resume registers the inner one: it goes to the
    // same schedule, not straight through.
    queue.shift()!();
    expect(seen).toEqual([]);
    expect(queue.length).toBe(1);
    queue.shift()!();
    expect(seen).toEqual(["provided"]);
  });
});
