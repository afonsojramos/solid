/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 *
 * hydrate()'s `schedule` option: a write that re-runs an insert before a
 * deferred <Loading> in it has resumed keeps that boundary's server nodes in
 * the document. The HTML is renderToString's output for each tree.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createSignal, flush, Loading } from "solid-js";
import { hydrate } from "@solidjs/web";
import { bootstrapHydrationGlobal } from "../harness/hydration-bootstrap.js";

const sleep = () => new Promise(r => setTimeout(r, 0));

describe("hydrate({ schedule }): writes before a boundary resumes", () => {
  let dispose: (() => void) | undefined;
  let container: HTMLDivElement;
  let queue: (() => void)[];
  let warn: ReturnType<typeof vi.spyOn>;
  const schedule = (run: () => void) => queue.push(run);
  const mount = (html: string) => {
    container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = html;
  };

  beforeEach(() => {
    queue = [];
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    bootstrapHydrationGlobal();
  });
  afterEach(async () => {
    dispose?.();
    dispose = undefined;
    await sleep();
    container.remove();
    warn.mockRestore();
    delete (globalThis as any)._$HY;
  });

  const After = (p: { n: () => number; refs: Element[] }) => (
    <>
      {p.n()}
      <Loading fallback="pending">
        <span ref={el => p.refs.push(el)}>B</span>
      </Loading>
    </>
  );
  const AFTER = "0<span _hk=1000>B</span>";

  test("text before the boundary", () => {
    const [n, setN] = createSignal(0);
    const refs: Element[] = [];
    mount(AFTER);
    const b = container.querySelector("span")!;
    dispose = hydrate(() => <After n={n} refs={refs} />, container, { schedule });
    expect(queue.length).toBe(1);

    setN(1);
    flush();
    expect(b.isConnected).toBe(true);
    expect(container.textContent).toBe("1B");
    setN(2);
    flush();
    expect(container.textContent).toBe("2B");

    queue.shift()!();
    expect(container.textContent).toBe("2B");
    expect(refs).toEqual([b]);
    expect(container.querySelector("span")).toBe(b);
    setN(3);
    flush();
    expect(container.textContent).toBe("3B");
    expect(warn).not.toHaveBeenCalled();
  });

  test("without the option the same write keeps the boundary's nodes", () => {
    const [n, setN] = createSignal(0);
    const refs: Element[] = [];
    mount(AFTER);
    const b = container.querySelector("span")!;
    dispose = hydrate(() => <After n={n} refs={refs} />, container);
    setN(1);
    flush();
    expect(container.textContent).toBe("1B");
    expect(refs).toEqual([b]);
  });

  test("an element appearing and leaving between two boundaries", () => {
    const [show, setShow] = createSignal(false);
    const refs: string[] = [];
    mount("<span _hk=0000>A</span><span _hk=2000>C</span>");
    const [a, c] = [...container.querySelectorAll("span")];
    dispose = hydrate(
      () => (
        <>
          <Loading fallback="a">
            <span ref={() => refs.push("A")}>A</span>
          </Loading>
          {show() ? <b>mid</b> : null}
          <Loading fallback="c">
            <span ref={() => refs.push("C")}>C</span>
          </Loading>
        </>
      ),
      container,
      { schedule }
    );
    expect(queue.length).toBe(2);

    setShow(true);
    flush();
    expect([...container.childNodes]).toEqual([a, container.querySelector("b"), c]);
    setShow(false);
    flush();
    expect([...container.childNodes]).toEqual([a, c]);

    queue[1]();
    setShow(true);
    flush();
    expect(container.textContent).toBe("AmidC");
    expect(a.isConnected).toBe(true);
    queue[0]();
    expect(refs).toEqual(["C", "A"]);
    expect([...container.querySelectorAll("span")]).toEqual([a, c]);
    expect(container.textContent).toBe("AmidC");
    expect(warn).not.toHaveBeenCalled();
  });

  test("text between a boundary's elements stays with them", () => {
    const [n, setN] = createSignal(0);
    mount("0<span _hk=1000>B</span>tail<span _hk=1001>D</span>");
    const server = [...container.childNodes];
    dispose = hydrate(
      () => (
        <>
          {n()}
          <Loading fallback="pending">
            <span>B</span>tail<span>D</span>
          </Loading>
        </>
      ),
      container,
      { schedule }
    );
    setN(1);
    flush();
    expect(container.textContent).toBe("1BtailD");
    queue.shift()!();
    expect([...container.childNodes]).toEqual(server);
    expect(warn).not.toHaveBeenCalled();
  });

  test("a boundary removed before its resume takes its server nodes with it", () => {
    const [show, setShow] = createSignal(true);
    const [n, setN] = createSignal(0);
    mount("0<span _hk=11000>B</span>");
    const b = container.querySelector("span")!;
    dispose = hydrate(
      () => (
        <>
          {n()}
          {show() ? (
            <Loading fallback="pending">
              <span>B</span>
            </Loading>
          ) : null}
        </>
      ),
      container,
      { schedule }
    );
    expect(queue.length).toBe(1);
    setN(1);
    flush();
    expect(container.textContent).toBe("1B");

    setShow(false);
    flush();
    expect(b.isConnected).toBe(false);
    expect(container.textContent).toBe("1");
    queue.shift()!();
    expect(container.textContent).toBe("1");
  });
});
