/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 *
 * hydrate()'s `schedule` option and `<For>`: the pass that creates a list
 * hydrates its first 16 rows; each later row keeps its server nodes and its
 * owner, and creates its content when the schedule runs the list. The HTML
 * is renderToString's output for each tree.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createRoot, createSignal, flush, For, onHydrationEnd, Show } from "solid-js";
import { createStore } from "solid-js";
// A memo the hydration facade does not look up in the server's values.
import { createMemo as coreMemo } from "@solidjs/signals";
import { hydrate, yieldingHydration } from "@solidjs/web";
import { bootstrapHydrationGlobal } from "../harness/hydration-bootstrap.js";

type Item = { id: number; label: string };
type Run = (expired?: () => boolean, key?: string) => boolean | void;

// The lowered `<Show>` takes its ids from a different owner.
const SHOW_HK = process.env.LOWER_SHOW === "1" ? "01" : "20";
const INLINE = 16;
const N = 40;
const items = (n = N): Item[] => Array.from({ length: n }, (_, i) => ({ id: i, label: "r" + i }));
// A child owner's id, as the server and the client both format it.
const fid = (i: number) => {
  const s = i.toString(36);
  return (s.length > 1 ? String.fromCharCode(63 + s.length) : "") + s;
};
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const afterRows = (n: number) => {
  let left = n;
  return () => --left <= 0;
};

describe("hydrate({ schedule }) with <For>", () => {
  let dispose: (() => void) | undefined;
  let container: HTMLDivElement;
  let warn: ReturnType<typeof vi.spyOn>;
  let order: number[];
  let clicks: number[];
  let pending: [Run, string][];
  const schedule = (run: Run, id: string) => void pending.push([run, id]);
  const mount = (html: string, App: () => any, options?: object) => {
    container.innerHTML = html;
    dispose = hydrate(App, container, options);
    flush();
  };
  const lis = () => [...container.querySelectorAll("li")] as HTMLElement[];

  beforeEach(() => {
    order = [];
    clicks = [];
    pending = [];
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    bootstrapHydrationGlobal();
    container = document.body.appendChild(document.createElement("div"));
  });
  afterEach(async () => {
    dispose?.();
    dispose = undefined;
    await sleep(0);
    container.remove();
    warn.mockRestore();
    delete (globalThis as any)._$HY;
  });

  const KEYED =
    "<ul _hk=0>" +
    range(0, N)
      .map(i => `<li _hk=1${fid(i)}0><button>r${i}</button></li>`)
      .join("") +
    "</ul>";
  const keyed = (each: () => Item[]) => () => (
    <ul>
      <For each={each()}>
        {item => (
          <li ref={() => order.push(item.id)}>
            <button onClick={() => clicks.push(item.id)}>{item.label}</button>
          </li>
        )}
      </For>
    </ul>
  );
  const press = (li: HTMLElement) => (li.firstChild as HTMLElement).click();

  test("without the option every row hydrates in the root pass", () => {
    const [list] = createSignal(items());
    mount(KEYED, keyed(list));
    expect(order).toEqual(range(0, N));
    expect(warn).not.toHaveBeenCalled();
  });

  test("a list of 16 rows or fewer hydrates in the root pass", () => {
    const [list] = createSignal(items(INLINE));
    mount(
      "<ul _hk=0>" +
        range(0, INLINE)
          .map(i => `<li _hk=1${fid(i)}0><button>r${i}</button></li>`)
          .join("") +
        "</ul>",
      keyed(list),
      { schedule }
    );
    expect(order).toEqual(range(0, INLINE));
    expect(pending).toEqual([]);
  });

  test("later rows keep their server nodes until the list's run claims them", () => {
    const [list] = createSignal(items());
    let ended = false;
    container.innerHTML = KEYED;
    const server = lis();
    dispose = hydrate(keyed(list), container, { schedule });
    onHydrationEnd(() => (ended = true));
    flush();
    expect(pending.map(p => p[1])).toEqual(["1"]);
    expect(order).toEqual(range(0, INLINE));
    expect(lis()).toEqual(server);
    press(server[3]);
    press(server[20]);
    expect(clicks).toEqual([3]);
    expect(ended).toBe(false);

    const moved: MutationRecord[] = [];
    const observer = new MutationObserver(records => void moved.push(...records));
    observer.observe(container, { childList: true, subtree: true, characterData: true });
    // Eight rows, then the row a queued event sits in, then the rest.
    expect(pending[0][0](afterRows(8))).toBe(true);
    expect(order).toEqual(range(0, INLINE + 8));
    expect(pending[0][0](() => true, server[38].getAttribute("_hk")!)).toBe(true);
    expect(order.slice(-2)).toEqual([38, 24]);
    expect(ended).toBe(false);
    expect(pending[0][0]()).toBe(false);
    expect(observer.takeRecords()).toEqual([]);
    expect(moved).toEqual([]);
    observer.disconnect();
    expect([...order].sort((a, b) => a - b)).toEqual(range(0, N));
    expect(order.length).toBe(N);
    expect(ended).toBe(true);
    expect(lis()).toEqual(server);
    press(server[20]);
    press(server[39]);
    expect(clicks).toEqual([3, 20, 39]);
    expect(warn).not.toHaveBeenCalled();
  });

  test("a list change before the run removes, moves and adds rows with their server nodes", () => {
    const first = items();
    const [list, setList] = createSignal(first);
    container.innerHTML = KEYED;
    const server = lis();
    dispose = hydrate(keyed(list), container, { schedule });
    flush();

    // Drop a hydrated row and a waiting one, reverse the rest, add one.
    const added = { id: 99, label: "new" };
    const next = [added, ...first.filter(i => i.id !== 2 && i.id !== 30).reverse()];
    setList(next);
    flush();
    expect(lis().map(li => li.textContent)).toEqual(next.map(i => i.label));
    expect(lis().slice(1)).toEqual(next.slice(1).map(i => server[i.id]));
    expect(server[30].isConnected).toBe(false);
    // The added row is a client render; a waiting row is still the server's.
    expect(order).toEqual([...range(0, INLINE), 99]);
    press(lis()[0]);
    press(server[39]);
    expect(clicks).toEqual([99]);

    expect(pending[0][0]()).toBe(false);
    expect(lis().slice(1)).toEqual(next.slice(1).map(i => server[i.id]));
    expect(order).not.toContain(30);
    expect(order.length).toBe(N);
    press(server[39]);
    expect(clicks).toEqual([99, 39]);

    setList(first);
    flush();
    expect(lis().map(li => li.textContent)).toEqual(first.map(i => i.label));
    expect(warn).not.toHaveBeenCalled();
  });

  test("clearing the list before the run removes every server row", () => {
    const [list, setList] = createSignal(items());
    let ended = false;
    mount(KEYED, keyed(list), { schedule });
    onHydrationEnd(() => (ended = true));
    setList([]);
    flush();
    expect(lis()).toEqual([]);
    expect(pending[0][0]()).toBe(false);
    expect(order).toEqual(range(0, INLINE));
    expect(ended).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  const ROWS = (cell: (i: number) => string) =>
    "<ul _hk=0>" +
    range(0, N)
      .map(i => `<li _hk=1${fid(i)}0>${cell(i)}</li>`)
      .join("") +
    "</ul>";

  test("an index accessor and an outside signal reach a row when it hydrates", () => {
    const first = items();
    const [list, setList] = createSignal(first);
    const [n, setN] = createSignal(0);
    mount(
      ROWS(i => `<!--$-->${i}<!--/-->:<!--$-->r${i}<!--/-->:<!--$-->0<!--/-->`),
      () => (
        <ul>
          <For each={list()}>
            {(item, i) => (
              <li>
                {i()}:{item.label}:{n()}
              </li>
            )}
          </For>
        </ul>
      ),
      { schedule }
    );
    const server = lis();
    setN(1);
    setList(first.slice(1));
    flush();
    // Hydrated rows show the write; waiting rows show the server's text.
    expect(lis()[0].textContent).toBe("0:r1:1");
    expect(lis()[30].textContent).toBe("31:r31:0");
    expect(pending[0][0]()).toBe(false);
    expect(lis().map(li => li.textContent)).toEqual(
      first.slice(1).map((item, i) => `${i}:${item.label}:1`)
    );
    expect(lis()).toEqual(server.slice(1));
    expect(warn).not.toHaveBeenCalled();
  });

  test("keyed={false}: a row's new item shows when the row hydrates", () => {
    const first = items();
    const [list, setList] = createSignal(first);
    mount(
      ROWS(i => `<!--$-->${i}<!--/-->:<!--$-->r${i}<!--/-->`),
      () => (
        <ul>
          <For each={list()} keyed={false}>
            {(item, i) => (
              <li ref={() => order.push(i)}>
                {i}:{item().label}
              </li>
            )}
          </For>
        </ul>
      ),
      { schedule }
    );
    const server = lis();
    const next = first.map(i => (i.id === 1 || i.id === 30 ? { ...i, label: "x" + i.id } : i));
    setList(next.slice(0, 35));
    flush();
    expect(lis().length).toBe(35);
    expect(lis()[1].textContent).toBe("1:x1");
    expect(lis()[30].textContent).toBe("30:r30");
    expect(pending[0][0]()).toBe(false);
    expect(lis()[30].textContent).toBe("30:x30");
    expect(lis()).toEqual(server.slice(0, 35));
    expect(order).toEqual(range(0, 35));
    expect(warn).not.toHaveBeenCalled();
  });

  test("a store field written before the run shows when the row hydrates", () => {
    const [state, setState] = createStore({ list: items() });
    mount(
      ROWS(i => `r${i}`),
      () => (
        <ul>
          <For each={state.list}>{item => <li>{item.label}</li>}</For>
        </ul>
      ),
      { schedule }
    );
    setState(s => {
      s.list[2].label = "a";
      s.list[30].label = "b";
    });
    flush();
    expect(lis()[2].textContent).toBe("a");
    expect(lis()[30].textContent).toBe("r30");
    expect(pending[0][0]()).toBe(false);
    expect(lis()[30].textContent).toBe("b");
    expect(warn).not.toHaveBeenCalled();
  });

  test("a row that renders <Show> updates after it hydrates", () => {
    const [all, setAll] = createSignal(false);
    mount(
      "<ul _hk=0>" +
        range(0, N)
          .map(i => `<li _hk=1${fid(i)}${SHOW_HK} class="${i % 2 ? "odd" : "even"}">r${i}</li>`)
          .join("") +
        "</ul>",
      () => (
        <ul>
          <For each={items()}>
            {item => (
              <Show when={all() || item.id % 2 === 0} fallback={<li class="odd">{item.label}</li>}>
                <li class="even">{item.label}</li>
              </Show>
            )}
          </For>
        </ul>
      ),
      { schedule }
    );
    const server = lis();
    expect(pending[0][0](afterRows(4))).toBe(true);
    expect(pending[0][0]()).toBe(false);
    expect(lis()).toEqual(server);
    setAll(true);
    flush();
    expect(lis().map(li => li.className)).toEqual(range(0, N).map(() => "even"));
    expect(lis().map(li => li.textContent)).toEqual(range(0, N).map(i => "r" + i));
    expect(lis()[0]).toBe(server[0]);
    expect(lis()[30]).toBe(server[30]);
    expect(warn).not.toHaveBeenCalled();
  });

  test("a sibling in the same insert updates without touching waiting rows", () => {
    const [n, setN] = createSignal(0);
    const [extra, setExtra] = createSignal(false);
    mount(
      "<div _hk=0><p>0</p><!--$-->" +
        range(0, N)
          .map(i => `<span _hk=2${fid(i)}0>r${i}</span>`)
          .join("") +
        "<!--/--><!--$--><!--/--><p>end</p></div>",
      () => (
        <div>
          <p>{n()}</p>
          <For each={items()}>
            {item => <span ref={() => order.push(item.id)}>{item.label}</span>}
          </For>
          {extra() ? <b>x</b> : null}
          <p>end</p>
        </div>
      ),
      { schedule }
    );
    const spans = [...container.querySelectorAll("span")];
    setN(1);
    setExtra(true);
    flush();
    expect(container.firstChild!.textContent).toBe(
      "1" +
        range(0, N)
          .map(i => "r" + i)
          .join("") +
        "xend"
    );
    expect([...container.querySelectorAll("span")]).toEqual(spans);
    expect(pending[0][0]()).toBe(false);
    expect([...container.querySelectorAll("span")]).toEqual(spans);
    expect(order).toEqual(range(0, N));
    expect(warn).not.toHaveBeenCalled();
  });

  test("a nested list registers when its row hydrates, and hydration ends after all of them", () => {
    const M = 20;
    let ended = false;
    const cells: string[] = [];
    container.innerHTML =
      "<ul _hk=0>" +
      range(0, M)
        .map(
          i =>
            `<li _hk=1${fid(i)}0>` +
            range(0, M)
              .map(
                j => `<i _hk=1${fid(i)}1${fid(j)}0><!--$-->${i}<!--/-->.<!--$-->${j}<!--/--></i>`
              )
              .join("") +
            "</li>"
        )
        .join("") +
      "</ul>";
    const server = [...container.querySelectorAll("i")];
    dispose = hydrate(
      () => (
        <ul>
          <For each={items(M)}>
            {item => (
              <li>
                <For each={items(M)}>
                  {cell => (
                    <i ref={() => cells.push(item.id + "." + cell.id)}>
                      {item.id}.{cell.id}
                    </i>
                  )}
                </For>
              </li>
            )}
          </For>
        </ul>
      ),
      container,
      { schedule }
    );
    onHydrationEnd(() => (ended = true));
    flush();
    // 16 outer rows, 16 cells each; each has registered its own list.
    expect(cells.length).toBe(INLINE * INLINE);
    expect(pending.length).toBe(INLINE + 1);
    for (let i = 0; i <= INLINE; i++) expect(pending[i][0]()).toBe(false);
    // The four outer rows that waited registered their lists in that run.
    expect(pending.length).toBe(M + 1);
    expect(ended).toBe(false);
    for (let i = INLINE + 1; i <= M; i++) expect(pending[i][0]()).toBe(false);
    expect(ended).toBe(true);
    expect(cells.length).toBe(M * M);
    expect(new Set(cells).size).toBe(M * M);
    expect([...container.querySelectorAll("i")]).toEqual(server);
    expect(warn).not.toHaveBeenCalled();
  });

  test("yieldingHydration hydrates the row with queued input first and replays it", async () => {
    const [list] = createSignal(items());
    container.innerHTML = KEYED;
    const server = lis();
    // What the bootstrap script records: a click that reached a row before
    // its handlers existed, under the nearest element with a key.
    const button = server[30].firstChild as HTMLElement;
    button.addEventListener(
      "click",
      event => (globalThis as any)._$HY.events.push([server[30], event, button]),
      { capture: true, once: true }
    );
    dispose = hydrate(keyed(list), container, { schedule: yieldingHydration({ budget: 0 }) });
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(order).toEqual(range(0, INLINE));
    expect(clicks).toEqual([]);
    await new Promise<void>(r => onHydrationEnd(r));
    expect(order.slice(INLINE, INLINE + 3)).toEqual([30, 16, 17]);
    expect(order.length).toBe(N);
    await sleep(0);
    expect(clicks).toEqual([30]);
    expect(warn).not.toHaveBeenCalled();
  });

  test("clearing a waiting list ends hydration without the run", () => {
    const [list, setList] = createSignal(items());
    let ended = false;
    mount(KEYED, keyed(list), { schedule });
    onHydrationEnd(() => (ended = true));
    setList([]);
    flush();
    expect(ended).toBe(true);
    // A schedule may drop the work of a disposed root: nothing waits on it.
    dispose!();
    dispose = undefined;
    expect(pending[0][0]()).toBe(false);
    expect(order).toEqual(range(0, INLINE));
  });

  test("removing every waiting row ends hydration, and later rows render on the client", () => {
    const first = items();
    const [list, setList] = createSignal(first);
    let ended = false;
    mount(KEYED, keyed(list), { schedule });
    const server = lis();
    onHydrationEnd(() => (ended = true));
    setList(first.slice(0, INLINE));
    flush();
    expect(ended).toBe(true);
    expect(lis()).toEqual(server.slice(0, INLINE));

    setList([...first.slice(0, INLINE), { id: 99, label: "new" }]);
    flush();
    expect(pending[0][0]()).toBe(false);
    expect(lis().map(li => li.textContent)).toEqual([...range(0, INLINE).map(i => "r" + i), "new"]);
    press(lis()[INLINE]);
    expect(clicks).toEqual([99]);
    expect(warn).not.toHaveBeenCalled();
  });

  test("removing a row that waits for async data ends hydration", () => {
    let data!: () => string;
    const disposeData = createRoot(d => {
      data = coreMemo(() => new Promise<string>(() => {}));
      return d;
    });
    const first = items();
    const [list, setList] = createSignal(first);
    let ended = false;
    mount(
      KEYED,
      () => (
        <ul>
          <For each={list()}>
            {item => {
              if (item.id === 20) data();
              return (
                <li>
                  <button>{item.label}</button>
                </li>
              );
            }}
          </For>
        </ul>
      ),
      { schedule }
    );
    onHydrationEnd(() => (ended = true));
    expect(pending[0][0]()).toBe(false);
    expect(ended).toBe(false);
    setList(first.filter(item => item.id !== 20));
    flush();
    expect(ended).toBe(true);
    expect(lis().length).toBe(N - 1);
    disposeData();
  });

  // Rows the insert cannot hold by their elements: text only, text rows
  // between element rows, text around an element, and text rows after
  // element rows.
  const el = (i: number, k: number) => `<b _hk=1${fid(i)}${k}>r${i}</b>`;
  const SHAPES: Record<
    string,
    { html: string; row: (item: Item) => any; text: (item: Item) => string; units: number }
  > = {
    "text only": {
      html: range(0, N)
        .map(i => `r${i}|`)
        .join("<!--!$-->"),
      row: item => item.label + "|",
      text: item => item.label + "|",
      units: 0
    },
    "text between elements": {
      html: range(0, N)
        .map(i => (i % 2 ? `r${i}|` : el(i, 0)))
        .join(""),
      row: item => (item.id % 2 ? item.label + "|" : <b>{item.label}</b>),
      text: item => (item.id % 2 ? item.label + "|" : item.label),
      units: 0
    },
    "text around an element": {
      html: range(0, N)
        .map(i => `t<!--!$-->${i}${el(i, 1)};`)
        .join("<!--!$-->"),
      row: item => (
        <>
          t{item.id}
          <b>{item.label}</b>;
        </>
      ),
      text: item => "t" + item.id + item.label + ";",
      units: 0
    },
    "text after elements": {
      html:
        range(0, 30)
          .map(i => el(i, 0))
          .join("") +
        range(30, N)
          .map(i => `r${i}|`)
          .join("<!--!$-->"),
      row: item => (item.id < 30 ? <b>{item.label}</b> : item.label + "|"),
      text: item => (item.id < 30 ? item.label : item.label + "|"),
      units: 1
    }
  };
  const WRITES: Record<string, (list: Item[]) => Item[]> = {
    "no write": list => list,
    "remove the first": list => list.slice(1),
    reverse: list => list.slice().reverse(),
    "remove a late row": list => list.filter(item => item.id !== 25)
  };
  for (const [shape, { html, row, text, units }] of Object.entries(SHAPES))
    for (const [name, write] of Object.entries(WRITES))
      for (const scheduled of [false, true])
        test(`${shape}, ${name}, ${scheduled ? "scheduled" : "no option"}: every row's text shows`, () => {
          const first = items();
          const [list, setList] = createSignal(first);
          const shown = (rows: Item[]) => rows.map(text).join("");
          mount(
            `<div _hk=0>${html}</div>`,
            () => (
              <div>
                <For each={list()}>{row}</For>
              </div>
            ),
            scheduled ? { schedule } : undefined
          );
          expect(pending.length).toBe(scheduled ? units : 0);
          expect(container.textContent).toBe(shown(first));
          const next = write(first);
          setList(next);
          flush();
          expect(container.textContent).toBe(shown(next));
          for (let i = 0; i < pending.length; i++) pending[i][0]();
          flush();
          expect(container.textContent).toBe(shown(next));
          setList(first);
          flush();
          expect(container.textContent).toBe(shown(first));
          expect(warn).not.toHaveBeenCalled();
        });

  test("disposing before the run leaves nothing pending", () => {
    const [list] = createSignal(items());
    let ended = false;
    mount(KEYED, keyed(list), { schedule });
    onHydrationEnd(() => (ended = true));
    dispose!();
    dispose = undefined;
    expect(ended).toBe(true);
    expect(pending[0][0]()).toBe(false);
    expect(order).toEqual(range(0, INLINE));
  });

  test("a row that reads pending async data hydrates when the data arrives", async () => {
    let resolve!: (value: string) => void;
    const promise = new Promise<string>(r => (resolve = r));
    let data!: () => string;
    const disposeData = createRoot(d => {
      data = coreMemo(() => promise);
      return d;
    });
    const [list] = createSignal(items());
    mount(
      KEYED,
      () => (
        <ul>
          <For each={list()}>
            {item => {
              if (item.id === 20) data();
              order.push(item.id);
              return (
                <li>
                  <button onClick={() => clicks.push(item.id)}>{item.label}</button>
                </li>
              );
            }}
          </For>
        </ul>
      ),
      { schedule }
    );
    const server = lis();
    let ended = false;
    onHydrationEnd(() => (ended = true));
    // Nothing is left that can hydrate now, so the schedule is not asked again.
    expect(pending[0][0](() => false)).toBe(false);
    expect(order).toEqual(range(0, N).filter(i => i !== 20));
    expect(ended).toBe(false);
    expect(pending.length).toBe(1);

    resolve("ready");
    await sleep(0);
    flush();
    expect(pending.length).toBe(2);
    expect(pending[1][0]()).toBe(false);
    expect(order[N - 1]).toBe(20);
    expect(lis()).toEqual(server);
    press(lis()[20]);
    expect(clicks).toEqual([20]);
    expect(ended).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    disposeData();
  });

  test("yieldingHydration ends hydration after a row that waited for async data", async () => {
    let resolve!: (value: string) => void;
    const promise = new Promise<string>(r => (resolve = r));
    let data!: () => string;
    const disposeData = createRoot(d => {
      data = coreMemo(() => promise);
      return d;
    });
    const [list] = createSignal(items());
    container.innerHTML = KEYED;
    dispose = hydrate(
      () => (
        <ul>
          <For each={list()}>
            {item => {
              if (item.id === 20) data();
              order.push(item.id);
              return (
                <li>
                  <button onClick={() => clicks.push(item.id)}>{item.label}</button>
                </li>
              );
            }}
          </For>
        </ul>
      ),
      container,
      { schedule: yieldingHydration({ budget: 0 }) }
    );
    let ended = false;
    onHydrationEnd(() => (ended = true));
    await sleep(30);
    // The schedule is idle while the row waits: it is not asked again.
    expect(order).toEqual(range(0, N).filter(i => i !== 20));
    expect(ended).toBe(false);
    resolve("ready");
    await sleep(30);
    expect(order[N - 1]).toBe(20);
    expect(ended).toBe(true);
    press(lis()[20]);
    expect(clicks).toEqual([20]);
    expect(warn).not.toHaveBeenCalled();
    disposeData();
  });

  test("a row that claimed its element before a pending read is rendered again", async () => {
    let resolve!: (value: string) => void;
    const promise = new Promise<string>(r => (resolve = r));
    let data!: () => string;
    const disposeData = createRoot(d => {
      data = coreMemo(() => promise);
      return d;
    });
    const [list] = createSignal(items());
    mount(
      KEYED,
      () => (
        <ul>
          <For each={list()}>
            {item => {
              const li = (
                <li>
                  <button onClick={() => clicks.push(item.id)}>{item.label}</button>
                </li>
              );
              if (item.id === 20) data();
              return li;
            }}
          </For>
        </ul>
      ),
      { schedule }
    );
    const server = lis();
    let ended = false;
    onHydrationEnd(() => (ended = true));
    expect(pending[0][0]()).toBe(false);
    expect(ended).toBe(false);

    resolve("ready");
    await sleep(0);
    flush();
    expect(pending[1][0]()).toBe(false);
    // The first run took the server's node out of the registry, so the
    // second builds a new one, which replaces it in place.
    expect(lis().map(li => li.textContent)).toEqual(range(0, N).map(i => "r" + i));
    expect(lis().filter((li, i) => li !== server[i])).toEqual([lis()[20]]);
    press(lis()[20]);
    expect(clicks).toEqual([20]);
    expect(ended).toBe(true);
    disposeData();
  });
});
