import DialogDeleteConfirmation from "@/components/DialogDeleteConfirmation.vue";
import {
  eventbus,
  type DeleteConfirmationDialogEvent,
} from "@/plugins/eventbus";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const { storeMock } = vi.hoisted(() => ({
  storeMock: {
    dialogActive: false,
  },
}));

vi.mock("@/plugins/store", () => ({
  store: storeMock,
}));

vi.mock("vue-i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-i18n")>()),
  useI18n: () => ({
    t: (key: string) => key,
  }),
}));

const passthroughStub = { template: "<div><slot /></div>" };
// the real dialog only mounts its content while it is open, so the stub does too
const DialogStub = {
  props: ["open"],
  emits: ["update:open"],
  template: '<div v-if="open"><slot /></div>',
};

function mountDialog() {
  return mount(DialogDeleteConfirmation, {
    global: {
      mocks: {
        $t: (key: string) => key,
      },
      stubs: {
        Button: {
          props: ["disabled"],
          template:
            '<button v-bind="$attrs" :disabled="disabled"><slot /></button>',
        },
        Dialog: DialogStub,
        DialogContent: passthroughStub,
        DialogFooter: passthroughStub,
        DialogHeader: passthroughStub,
        DialogTitle: passthroughStub,
      },
    },
  });
}

async function openDialog(
  overrides: Partial<DeleteConfirmationDialogEvent> = {},
) {
  const event: DeleteConfirmationDialogEvent = {
    message: "Remove it?",
    onConfirm: vi.fn(),
    ...overrides,
  };
  eventbus.emit("deleteConfirmationDialog", event);
  await flushPromises();
  return event;
}

describe("DialogDeleteConfirmation", () => {
  enableAutoUnmount(afterEach);

  beforeEach(() => {
    storeMock.dialogActive = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps confirm disabled until the acknowledgement is ticked", async () => {
    const wrapper = mountDialog();
    const event = await openDialog({ acknowledgement: "I understand" });

    const confirm = wrapper.get('[data-testid="delete-confirmation-confirm"]');
    const checkbox = wrapper.get(
      '[data-testid="delete-confirmation-acknowledge"]',
    );
    expect(wrapper.text()).toContain("I understand");
    // the label is associated with the checkbox, so it can be clicked too
    expect(
      wrapper.get(`label[for="${checkbox.attributes("id")}"]`).text(),
    ).toBe("I understand");
    expect(confirm.attributes("disabled")).toBeDefined();

    await checkbox.trigger("click");
    expect(confirm.attributes("disabled")).toBeUndefined();

    await confirm.trigger("click");
    await flushPromises();
    expect(event.onConfirm).toHaveBeenCalledOnce();
  });

  it("lets the user keep the library without acknowledging removal and retry on failure", async () => {
    const wrapper = mountDialog();
    const keep = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(undefined);
    const event = await openDialog({
      acknowledgement: "I understand",
      alternative: { label: "Keep library", onConfirm: keep },
    });

    const keepButton = wrapper
      .findAll("button")
      .find((button) => button.text() === "Keep library")!;
    expect(keepButton.attributes("disabled")).toBeUndefined();
    await keepButton.trigger("click");
    await flushPromises();

    expect(keepButton.attributes("disabled")).toBeUndefined();
    expect(event.onConfirm).not.toHaveBeenCalled();
    await keepButton.trigger("click");
    await flushPromises();

    expect(keep).toHaveBeenCalledTimes(2);
    expect(
      wrapper.find('[data-testid="delete-confirmation-confirm"]').exists(),
    ).toBe(false);
  });

  it("calls the destructive action only after the second confirmation", async () => {
    vi.useFakeTimers();
    const wrapper = mountDialog();
    const event = await openDialog({
      confirmLabel: "Remove associated library",
      alternative: { label: "Keep library", onConfirm: vi.fn() },
      finalConfirmation: {
        title: "Remove Tidal and its library?",
        message: "Music saved only through Tidal will be removed.",
        confirmLabel: "Remove Tidal and its library",
      },
    });
    const button = '[data-testid="delete-confirmation-confirm"]';
    await wrapper.get(button).trigger("click");
    expect(event.onConfirm).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Remove Tidal and its library?");
    expect(wrapper.text()).not.toContain("Keep library");
    expect(
      wrapper.find('[data-testid="delete-confirmation-acknowledge"]').exists(),
    ).toBe(false);
    // a deliberate second click, not the second half of a double click
    vi.advanceTimersByTime(400);
    await wrapper.get(button).trigger("click");
    await flushPromises();
    expect(event.onConfirm).toHaveBeenCalledOnce();
  });

  it("does not let a double click pass the second confirmation", async () => {
    vi.useFakeTimers();
    const wrapper = mountDialog();
    const event = await openDialog({
      confirmLabel: "Remove associated library",
      finalConfirmation: {
        title: "Remove Tidal and its library?",
        message: "Music saved only through Tidal will be removed.",
        confirmLabel: "Remove Tidal and its library",
      },
    });
    const button = '[data-testid="delete-confirmation-confirm"]';
    await wrapper.get(button).trigger("click");
    await wrapper.get(button).trigger("click");
    await flushPromises();
    expect(event.onConfirm).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Remove Tidal and its library?");

    vi.advanceTimersByTime(400);
    await wrapper.get(button).trigger("click");
    await flushPromises();
    expect(event.onConfirm).toHaveBeenCalledOnce();
  });

  it("stays open while the removal runs, and after it failed", async () => {
    const wrapper = mountDialog();
    let finish: (result: void | false) => void = () => {};
    const event = await openDialog({
      onConfirm: vi.fn(
        () => new Promise<void | false>((resolve) => (finish = resolve)),
      ),
    });
    const button = '[data-testid="delete-confirmation-confirm"]';
    await wrapper.get(button).trigger("click");
    expect(wrapper.get(button).attributes("disabled")).toBeDefined();

    // Escape, a click outside or the close button ask the dialog to close
    wrapper.findComponent(DialogStub).vm.$emit("update:open", false);
    await flushPromises();
    expect(wrapper.find(button).exists()).toBe(true);

    // a failed removal leaves the dialog open, so the user can try again
    finish(false);
    await flushPromises();
    expect(wrapper.get(button).attributes("disabled")).toBeUndefined();
    expect(event.onConfirm).toHaveBeenCalledOnce();

    await wrapper.get(button).trigger("click");
    finish(undefined);
    await flushPromises();
    expect(wrapper.find(button).exists()).toBe(false);
    expect(event.onConfirm).toHaveBeenCalledTimes(2);
  });

  it("enables confirm right away without an acknowledgement", async () => {
    const wrapper = mountDialog();
    const event = await openDialog();

    expect(
      wrapper.find('[data-testid="delete-confirmation-acknowledge"]').exists(),
    ).toBe(false);
    const confirm = wrapper.get('[data-testid="delete-confirmation-confirm"]');
    expect(confirm.attributes("disabled")).toBeUndefined();

    await confirm.trigger("click");
    await flushPromises();
    expect(event.onConfirm).toHaveBeenCalledOnce();
  });

  it("closes without confirming on cancel", async () => {
    const wrapper = mountDialog();
    const event = await openDialog();

    const cancel = wrapper.findAll("button").find((b) => b.text() === "cancel");
    await cancel!.trigger("click");
    await flushPromises();

    expect(
      wrapper.find('[data-testid="delete-confirmation-confirm"]').exists(),
    ).toBe(false);
    expect(event.onConfirm).not.toHaveBeenCalled();
  });

  it("lists the items below the message", async () => {
    const wrapper = mountDialog();
    await openDialog({ items: ["Kitchen", "Garage"] });

    const list = wrapper.get('[data-testid="delete-confirmation-items"]');
    expect(list.findAll("li").map((item) => item.text())).toEqual([
      "Kitchen",
      "Garage",
    ]);
    // a long list scrolls, which the keyboard only does for an element it can focus
    expect(list.attributes("tabindex")).toBe("0");
  });

  it("shows no list without items, also after a confirmation with them", async () => {
    const wrapper = mountDialog();
    await openDialog({ items: ["Kitchen"] });

    await openDialog();

    expect(wrapper.text()).toContain("Remove it?");
    expect(
      wrapper.find('[data-testid="delete-confirmation-items"]').exists(),
    ).toBe(false);
  });

  it("starts a later acknowledgement unticked", async () => {
    vi.useFakeTimers();
    const wrapper = mountDialog();
    await openDialog({ acknowledgement: "I understand" });
    await wrapper
      .get('[data-testid="delete-confirmation-acknowledge"]')
      .trigger("click");
    await wrapper
      .get('[data-testid="delete-confirmation-confirm"]')
      .trigger("click");
    await flushPromises();
    // the state is reset once the close animation has finished
    vi.advanceTimersByTime(200);

    await openDialog({ acknowledgement: "I understand" });

    expect(
      wrapper
        .get('[data-testid="delete-confirmation-acknowledge"]')
        .attributes("data-state"),
    ).toBe("unchecked");
    expect(
      wrapper
        .get('[data-testid="delete-confirmation-confirm"]')
        .attributes("disabled"),
    ).toBeDefined();
  });

  it("shows the progress only while the confirmation runs", async () => {
    const wrapper = mountDialog();
    const progress = ref("Removing Spotify…");
    let finish: () => void = () => {};
    await openDialog({
      progress,
      alternative: {
        label: "Keep library",
        onConfirm: () => new Promise<void>((resolve) => (finish = resolve)),
      },
    });
    const progressLine = () =>
      wrapper.find('[data-testid="delete-confirmation-progress"]');
    expect(progressLine().exists()).toBe(false);

    const keep = wrapper
      .findAll("button")
      .find((button) => button.text() === "Keep library");
    await keep?.trigger("click");
    expect(progressLine().text()).toBe("Removing Spotify…");

    progress.value = "Copying playlists: 3 of 23";
    await flushPromises();
    expect(progressLine().text()).toBe("Copying playlists: 3 of 23");

    finish();
    await flushPromises();
    expect(progressLine().exists()).toBe(false);
  });
});
