import { expect, test } from "bun:test";
import { clearReshipDraft, readReshipDraft, saveReshipDraft } from "./reshipDraft";

const defaults = {
  hackatimeProjects: ["frog"],
  lockedProjects: ["frog"],
  demoUrl: "https://frog.example",
  thumbnailUrl: null,
};
const draft = { hackatimeProjects: ["frog", "pond"], demoUrl: null, thumbnailUrl: null };

function memoryStore() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
}

test("a picked Hackatime project is still there after a reload", () => {
  const store = memoryStore();
  saveReshipDraft(store, "one", defaults, draft);
  expect(readReshipDraft(store, "one", { ...defaults })).toEqual(draft);
  expect(readReshipDraft(store, "two", defaults)).toBeNull();
});

test("a draft is dropped once the project has changed", () => {
  const store = memoryStore();
  saveReshipDraft(store, "one", defaults, draft);
  const shipped = { ...defaults, hackatimeProjects: ["frog", "lake"] };
  expect(readReshipDraft(store, "one", shipped)).toBeNull();
  expect(store.kept.size).toBe(0);
});

test("shipping clears the draft", () => {
  const store = memoryStore();
  saveReshipDraft(store, "one", defaults, draft);
  clearReshipDraft(store, "one");
  expect(readReshipDraft(store, "one", defaults)).toBeNull();
});

test("broken or blocked storage never throws", () => {
  const store = memoryStore();
  store.kept.set("embassy:reship-draft-v1:one", "{oops");
  expect(readReshipDraft(store, "one", defaults)).toBeNull();
  const blocked = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); },
    removeItem: () => { throw new Error("blocked"); },
  };
  saveReshipDraft(blocked, "one", defaults, draft);
  clearReshipDraft(blocked, "one");
  expect(readReshipDraft(blocked, "one", defaults)).toBeNull();
});
