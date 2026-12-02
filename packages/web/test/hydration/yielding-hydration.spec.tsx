/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 *
 * hydrate()'s `schedule` option: the root pass leaves each <Loading>
 * boundary's server nodes in place and unclaimed, and the boundary's resume
 * claims them when the schedule runs it. The HTML is renderToString's output
 * for the tree below.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createSignal, flush, Loading, onHydrationEnd } from "solid-js";
import { hydrate, yieldingHydration } from "@solidjs/web";
import { bootstrapHydrationGlobal } from "../harness/hydration-bootstrap.js";

const HTML =
  "<button _hk=00><!--$-->A<!--/--><!--$-->0<!--/--></button>" +
  "<button _hk=1000><!--$-->B<!--/--><!--$-->0<!--/--></button>" +
  "<button _hk=2000><!--$-->C<!--/--><!--$-->0<!--/--></button>";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

describe("hydrate({ schedule })", () => {
  let dispose: (() => void) | undefined;
  let container: HTMLDivElement;
  let n: () => number;
  let setN: (v: number) => void;
  let clicks: string[];
  let order: string[];
  let warn: ReturnType<typeof vi.spyOn>;

  const App = () => {
    const part = (name: string) => (
      <button ref={() => order.push(name)} onClick={() => clicks.push(name)}>
        {name}
        {n()}
      </button>
    );
    return (
      <>
        {part("A")}
        <Loading fallback="b">{part("B")}</Loading>
        <Loading fallback="c">{part("C")}</Loading>
      </>
    );
  };
  const click = (i: number) => (container.childNodes[i] as HTMLElement).click();

  beforeEach(() => {
    [n, setN] = createSignal(0);
    clicks = [];
    order = [];
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    bootstrapHydrationGlobal();
    container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = HTML;
  });
  afterEach(async () => {
    dispose?.();
    dispose = undefined;
    await sleep(0);
    container.remove();
    warn.mockRestore();
    delete (globalThis as any)._$HY;
  });

  test("without the option every boundary hydrates in the root pass", () => {
    dispose = hydrate(App, container);
    flush();
    expect(order).toEqual(["A", "B", "C"]);
    expect(warn).not.toHaveBeenCalled();
  });

  test("a boundary stays unclaimed until its resume runs", async () => {
    const server = [...container.childNodes];
    const pending: [() => void, string][] = [];
    let ended = false;
    dispose = hydrate(App, container, { schedule: (run, id) => pending.push([run, id]) });
    onHydrationEnd(() => (ended = true));
    flush();
    await sleep(0);
    expect(pending.map(p => p[1])).toEqual(["1", "2"]);
    expect(order).toEqual(["A"]);
    expect([...container.childNodes]).toEqual(server);

    // A write before the resumes reaches hydrated content now and deferred
    // content when it resumes.
    setN(1);
    flush();
    expect(container.textContent).toBe("A1B0C0");
    click(0);
    click(1);
    expect(clicks).toEqual(["A"]);

    // Out of document order: B's server nodes stay where they are.
    const moved: Node[] = [];
    const observer = new MutationObserver(records => {
      for (const r of records) if (r.type === "childList") moved.push(r.target);
    });
    observer.observe(container, { childList: true });
    pending[1][0]();
    expect(observer.takeRecords()).toEqual([]);
    expect(moved).toEqual([]);
    observer.disconnect();
    expect(order).toEqual(["A", "C"]);
    expect(container.textContent).toBe("A1B0C1");
    expect(ended).toBe(false);

    pending[0][0]();
    expect(container.textContent).toBe("A1B1C1");
    expect(ended).toBe(true);
    expect([...container.childNodes]).toEqual(server);
    click(1);
    click(2);
    expect(clicks).toEqual(["A", "B", "C"]);
    expect(warn).not.toHaveBeenCalled();
  });

  test("yieldingHydration runs one task per boundary when the budget is spent", async () => {
    let ended: string[] | undefined;
    dispose = hydrate(App, container, { schedule: yieldingHydration({ budget: 0 }) });
    onHydrationEnd(() => (ended = [...order]));
    expect(order).toEqual(["A"]);
    await new Promise<void>(r => onHydrationEnd(r));
    expect(ended).toEqual(["A", "B", "C"]);
    expect(warn).not.toHaveBeenCalled();
  });

  test("yieldingHydration resumes a boundary with queued input first", async () => {
    dispose = hydrate(App, container, { schedule: yieldingHydration({ budget: 0 }) });
    // What the bootstrap script records for a click on C before it hydrates.
    (globalThis as any)._$HY.events.push([container.childNodes[2], new MouseEvent("click")]);
    await new Promise<void>(r => onHydrationEnd(r));
    expect(order).toEqual(["A", "C", "B"]);
  });

  test("disposing before the resumes leaves nothing pending", async () => {
    const pending: (() => void)[] = [];
    let ended = false;
    dispose = hydrate(App, container, { schedule: run => pending.push(run) });
    onHydrationEnd(() => (ended = true));
    dispose();
    dispose = undefined;
    expect(ended).toBe(true);
    pending.forEach(run => run());
    expect(order).toEqual(["A"]);
  });
});
