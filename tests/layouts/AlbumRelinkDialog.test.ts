import AlbumRelinkDialog from "@/layouts/default/AlbumRelinkDialog.vue";
import { eventbus } from "@/plugins/eventbus";
import { i18n } from "@/plugins/i18n";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getAlbumMatchCandidates: vi.fn(),
  rejectAlbumMatchCandidate: vi.fn(),
  confirmAlbumMatch: vi.fn(),
  getAlbumRelinkHistory: vi.fn(),
  undoAlbumMatch: vi.fn(),
  getProvider: vi.fn(),
}));
vi.mock("@/plugins/api", () => ({ api, default: api }));
vi.mock("vue-sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

enableAutoUnmount(afterEach);

const candidate = {
  provider_instance: "tidal--test",
  provider_name: "Test Tidal",
  item_id: "first",
  name: "Original release",
  artists: ["Test Artist"],
  version: "",
  year: 2001,
  evidence: "needs_confirmation",
};

beforeEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = "";
  mount(AlbumRelinkDialog, {
    attachTo: document.body,
    global: { plugins: [i18n] },
  });
});

async function open(mode: "candidates" | "history") {
  eventbus.emit("albumRelinkDialog", {
    mode,
    albumId: "42",
    albumName: "Test Album",
  });
  await flushPromises();
}

function dialogText() {
  return document.querySelector('[role="dialog"]')?.textContent;
}

async function click(label: string) {
  const button = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
  ).find((entry) => entry.textContent?.trim() === label);
  expect(button).toBeDefined();
  button!.click();
  await flushPromises();
}

describe("album relink dialog", () => {
  it("rejects one result and confirms the remaining release by provider and item ID", async () => {
    api.getAlbumMatchCandidates.mockResolvedValue([
      candidate,
      { ...candidate, item_id: "second", name: "Remastered release" },
    ]);

    await open("candidates");
    expect(api.getAlbumMatchCandidates).toHaveBeenCalledWith("42");
    expect(dialogText()).toContain("Test Artist");
    expect(api.confirmAlbumMatch).not.toHaveBeenCalled();
    await click("Reject");
    expect(api.rejectAlbumMatchCandidate).toHaveBeenCalledWith(
      "42",
      "tidal--test",
      "first",
    );
    expect(dialogText()).not.toContain("Original release");
    await click("Confirm match");
    expect(api.confirmAlbumMatch).toHaveBeenCalledWith(
      "42",
      "tidal--test",
      "second",
    );
  });

  it("undoes the selected active operation and ignores entries already undone", async () => {
    const operation = {
      id: 8,
      provider_instance: "tidal--test",
      provider_item_id: "active",
      timestamp_created: 1,
      undone: false,
    };
    api.getAlbumRelinkHistory.mockResolvedValue([
      { ...operation, id: 9, provider_item_id: "already undone", undone: true },
      operation,
    ]);

    await open("history");
    expect(api.getAlbumRelinkHistory).toHaveBeenCalledWith("42");
    expect(dialogText()).not.toContain("already undone");
    await click("Undo match");
    expect(api.undoAlbumMatch).toHaveBeenCalledWith("42", 8);
    expect(dialogText()).toContain("no matches to undo");
  });

  it("keeps a candidate visible after a failed rejection", async () => {
    api.getAlbumMatchCandidates.mockResolvedValue([candidate]);
    api.rejectAlbumMatchCandidate.mockRejectedValue(
      new Error("Provider unavailable"),
    );

    await open("candidates");
    await click("Reject");
    expect(dialogText()).toContain("Original release");
  });
});
