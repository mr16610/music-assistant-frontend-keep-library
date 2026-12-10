import AlbumRelinkDialog from "@/layouts/default/AlbumRelinkDialog.vue";
import { eventbus } from "@/plugins/eventbus";
import { i18n } from "@/plugins/i18n";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "vue-sonner";

const api = vi.hoisted(() => ({
  getAlbumMatchCandidateProviders: vi.fn(),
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

const tidal = {
  provider_instance: "tidal--test",
  provider_domain: "tidal",
  provider_name: "Test Tidal",
};

beforeEach(() => {
  vi.resetAllMocks();
  api.getAlbumMatchCandidateProviders.mockResolvedValue([tidal]);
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
    expect(api.getAlbumMatchCandidates).toHaveBeenCalledWith(
      "42",
      "tidal--test",
    );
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
  describe("per-provider search", () => {
    const spotify = {
      provider_instance: "spotify--test",
      provider_domain: "spotify",
      provider_name: "Spotify",
    };
    const apple = {
      provider_instance: "apple_music--test",
      provider_domain: "apple_music",
      provider_name: "Apple Music",
    };
    const spotifyRelease = {
      ...candidate,
      provider_instance: "spotify--test",
      provider_name: "Spotify",
      item_id: "sp",
      name: "Spotify release",
    };
    const appleRelease = {
      ...candidate,
      provider_instance: "apple_music--test",
      provider_name: "Apple Music",
      item_id: "am",
      name: "Apple release",
      evidence: "match",
    };

    it("shows a fast provider's releases while a slow one is still searching", async () => {
      let answerSpotify: (value: unknown) => void = () => {};
      api.getAlbumMatchCandidateProviders.mockResolvedValue([spotify, apple]);
      api.getAlbumMatchCandidates.mockImplementation(
        (_id: string, provider: string) =>
          provider === "spotify--test"
            ? new Promise((resolve) => (answerSpotify = resolve))
            : Promise.resolve([appleRelease]),
      );

      await open("candidates");
      expect(api.getAlbumMatchCandidates).toHaveBeenCalledWith(
        "42",
        "spotify--test",
      );
      expect(api.getAlbumMatchCandidates).toHaveBeenCalledWith(
        "42",
        "apple_music--test",
      );
      expect(dialogText()).toContain("Apple release");
      expect(dialogText()).toContain("Searching Spotify…");
      expect(dialogText()).not.toContain("No matching releases");

      answerSpotify([spotifyRelease]);
      await flushPromises();
      const text = dialogText()!;
      expect(text).not.toContain("Searching");
      // the matching release stays ahead of the release to check
      expect(text.indexOf("Apple release")).toBeLessThan(
        text.indexOf("Spotify release"),
      );
    });

    it("keeps found releases when one provider fails and retries only that provider", async () => {
      api.getAlbumMatchCandidateProviders.mockResolvedValue([spotify, apple]);
      api.getAlbumMatchCandidates.mockImplementation(
        (_id: string, provider: string) =>
          provider === "spotify--test"
            ? Promise.reject(new Error("rate limited"))
            : Promise.resolve([appleRelease]),
      );

      await open("candidates");
      expect(dialogText()).toContain("Apple release");
      expect(dialogText()).toContain("Could not search Spotify.");
      expect(toast.error).toHaveBeenCalledWith("Could not search Spotify.");

      api.getAlbumMatchCandidates.mockReset();
      api.getAlbumMatchCandidates.mockResolvedValue([spotifyRelease]);
      await click("Retry");
      expect(api.getAlbumMatchCandidates).toHaveBeenCalledTimes(1);
      expect(api.getAlbumMatchCandidates).toHaveBeenCalledWith(
        "42",
        "spotify--test",
      );
      expect(dialogText()).toContain("Spotify release");
      expect(dialogText()).not.toContain("Could not search");
    });

    it("reports a failure when every provider fails", async () => {
      api.getAlbumMatchCandidateProviders.mockResolvedValue([spotify]);
      api.getAlbumMatchCandidates.mockRejectedValue(new Error("down"));

      await open("candidates");
      expect(dialogText()).toContain("Could not load album matches.");
    });

    it("reports no releases when no provider can be searched", async () => {
      api.getAlbumMatchCandidateProviders.mockResolvedValue([]);

      await open("candidates");
      expect(api.getAlbumMatchCandidates).not.toHaveBeenCalled();
      expect(dialogText()).toContain("No matching releases found");
    });
  });
});
