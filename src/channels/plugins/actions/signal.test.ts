import { describe, expect, it, vi } from "vitest";
import type { OpenClawConfig } from "../../../config/config.js";
import { signalMessageActions } from "./signal.js";

const mocks = vi.hoisted(() => ({
  sendReactionSignal: vi.fn(async () => ({ ok: true })),
  removeReactionSignal: vi.fn(async () => ({ ok: true })),
  sendRemoteDeleteSignal: vi.fn(async () => true),
  sendPollVoteSignal: vi.fn(async () => ({ messageId: "999", timestamp: 999 })),
  sendPollTerminateSignal: vi.fn(async () => ({ messageId: "999", timestamp: 999 })),
}));

vi.mock("../../../signal/send-reactions.js", () => ({
  sendReactionSignal: mocks.sendReactionSignal,
  removeReactionSignal: mocks.removeReactionSignal,
}));

vi.mock("../../../signal/send.js", () => ({
  sendRemoteDeleteSignal: mocks.sendRemoteDeleteSignal,
  sendPollVoteSignal: mocks.sendPollVoteSignal,
  sendPollTerminateSignal: mocks.sendPollTerminateSignal,
}));

const handleAction = (
  input: Omit<
    NonNullable<typeof signalMessageActions.handleAction> extends (arg: infer T) => unknown
      ? T
      : never,
    "channel"
  >,
) => signalMessageActions.handleAction!({ ...input, channel: "signal" });

const listActions = signalMessageActions.listActions!;

describe("signalMessageActions", () => {
  it("returns no actions when no configured accounts exist", () => {
    const cfg = {} as OpenClawConfig;
    expect(listActions({ cfg })).toEqual([]);
  });

  it("hides react when reactions are disabled", () => {
    const cfg = {
      channels: { signal: { account: "+15550001111", actions: { reactions: false } } },
    } as OpenClawConfig;
    expect(listActions({ cfg })).toEqual(["send", "unsend", "pollVote", "pollClose"]);
  });

  it("enables react when at least one account allows reactions", () => {
    const cfg = {
      channels: {
        signal: {
          actions: { reactions: false },
          accounts: {
            work: { account: "+15550001111", actions: { reactions: true } },
          },
        },
      },
    } as OpenClawConfig;
    expect(listActions({ cfg })).toEqual(["send", "react", "unsend", "pollVote", "pollClose"]);
  });

  it("skips send for plugin dispatch", () => {
    expect(signalMessageActions.supportsAction?.({ action: "send" })).toBe(false);
    expect(signalMessageActions.supportsAction?.({ action: "react" })).toBe(true);
  });

  it("blocks reactions when action gate is disabled", async () => {
    const cfg = {
      channels: { signal: { account: "+15550001111", actions: { reactions: false } } },
    } as OpenClawConfig;

    await expect(
      handleAction({
        action: "react",
        params: { to: "+15550001111", messageId: "123", emoji: "✅" },
        cfg,
        accountId: undefined,
      }),
    ).rejects.toThrow(/actions\.reactions/);
  });

  it("uses account-level actions when enabled", async () => {
    mocks.sendReactionSignal.mockClear();
    const cfg = {
      channels: {
        signal: {
          actions: { reactions: false },
          accounts: {
            work: { account: "+15550001111", actions: { reactions: true } },
          },
        },
      },
    } as OpenClawConfig;

    await handleAction({
      action: "react",
      params: { to: "+15550001111", messageId: "123", emoji: "👍" },
      cfg,
      accountId: "work",
    });

    expect(mocks.sendReactionSignal).toHaveBeenCalledWith("+15550001111", 123, "👍", {
      accountId: "work",
    });
  });

  it("normalizes uuid recipients", async () => {
    mocks.sendReactionSignal.mockClear();
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await handleAction({
      action: "react",
      params: {
        recipient: "uuid:123e4567-e89b-12d3-a456-426614174000",
        messageId: "123",
        emoji: "🔥",
      },
      cfg,
      accountId: undefined,
    });

    expect(mocks.sendReactionSignal).toHaveBeenCalledWith(
      "123e4567-e89b-12d3-a456-426614174000",
      123,
      "🔥",
      { accountId: undefined },
    );
  });

  it("requires targetAuthor for group reactions", async () => {
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await expect(
      handleAction({
        action: "react",
        params: { to: "signal:group:group-id", messageId: "123", emoji: "✅" },
        cfg,
        accountId: undefined,
      }),
    ).rejects.toThrow(/targetAuthor/);
  });

  it("passes groupId and targetAuthor for group reactions", async () => {
    mocks.sendReactionSignal.mockClear();
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await handleAction({
      action: "react",
      params: {
        to: "signal:group:group-id",
        targetAuthor: "uuid:123e4567-e89b-12d3-a456-426614174000",
        messageId: "123",
        emoji: "✅",
      },
      cfg,
      accountId: undefined,
    });

    expect(mocks.sendReactionSignal).toHaveBeenCalledWith("", 123, "✅", {
      accountId: undefined,
      groupId: "group-id",
      targetAuthor: "uuid:123e4567-e89b-12d3-a456-426614174000",
      targetAuthorUuid: undefined,
    });
  });

  it("handles unsend action", async () => {
    mocks.sendRemoteDeleteSignal.mockClear();
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    const result = await handleAction({
      action: "unsend",
      params: {
        to: "+15551234567",
        messageId: "1234567890",
      },
      cfg,
      accountId: undefined,
    });

    expect(mocks.sendRemoteDeleteSignal).toHaveBeenCalledWith("+15551234567", 1234567890, {
      accountId: undefined,
    });
    expect(result.details).toMatchObject({
      ok: true,
      deleted: "1234567890",
    });
  });

  it("handles unsend for group target", async () => {
    mocks.sendRemoteDeleteSignal.mockClear();
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await handleAction({
      action: "unsend",
      params: {
        to: "signal:group:group-id",
        messageId: "9876543210",
      },
      cfg,
      accountId: undefined,
    });

    expect(mocks.sendRemoteDeleteSignal).toHaveBeenCalledWith("signal:group:group-id", 9876543210, {
      accountId: undefined,
    });
  });

  it("rejects unsend when action is disabled", async () => {
    const cfg = {
      channels: { signal: { account: "+15550001111", actions: { unsend: false } } },
    } as OpenClawConfig;

    await expect(
      handleAction({
        action: "unsend",
        params: {
          to: "+15551234567",
          messageId: "1234567890",
        },
        cfg,
        accountId: undefined,
      }),
    ).rejects.toThrow(/actions\.unsend/);
  });

  it("rejects unsend with invalid messageId", async () => {
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await expect(
      handleAction({
        action: "unsend",
        params: {
          to: "+15551234567",
          messageId: "0",
        },
        cfg,
        accountId: undefined,
      }),
    ).rejects.toThrow(/Invalid messageId/);
  });

  it("rejects unsend when remote delete fails", async () => {
    mocks.sendRemoteDeleteSignal.mockClear().mockResolvedValueOnce(false);
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await expect(
      handleAction({
        action: "unsend",
        params: {
          to: "+15551234567",
          messageId: "1234567890",
        },
        cfg,
        accountId: undefined,
      }),
    ).rejects.toThrow(/Failed to delete/);
  });

  it("enables pollVote and pollClose by default", () => {
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;
    const actions = listActions({ cfg });
    expect(actions).toContain("pollVote");
    expect(actions).toContain("pollClose");
  });

  it("hides pollVote when disabled", () => {
    const cfg = {
      channels: { signal: { account: "+15550001111", actions: { pollVote: false } } },
    } as OpenClawConfig;
    const actions = listActions({ cfg });
    expect(actions).not.toContain("pollVote");
  });

  it("hides pollClose when disabled", () => {
    const cfg = {
      channels: { signal: { account: "+15550001111", actions: { pollClose: false } } },
    } as OpenClawConfig;
    const actions = listActions({ cfg });
    expect(actions).not.toContain("pollClose");
  });

  it("handles pollVote action", async () => {
    mocks.sendPollVoteSignal.mockClear();
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    const result = await handleAction({
      action: "pollVote",
      params: {
        to: "+15551234567",
        messageId: "1234567890",
        targetAuthor: "+15559999999",
        pollOptions: [0, 2],
      },
      cfg,
      accountId: undefined,
    });

    expect(mocks.sendPollVoteSignal).toHaveBeenCalledWith("+15551234567", {
      pollAuthor: "+15559999999",
      pollTimestamp: 1234567890,
      optionIndexes: [0, 2],
      accountId: undefined,
    });
    expect(result.details).toMatchObject({
      ok: true,
      voted: [0, 2],
    });
  });

  it("handles pollVote for group target", async () => {
    mocks.sendPollVoteSignal.mockClear();
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await handleAction({
      action: "pollVote",
      params: {
        to: "group:abc123",
        messageId: "9876543210",
        targetAuthor: "+15559999999",
        pollOptions: [1],
      },
      cfg,
      accountId: undefined,
    });

    expect(mocks.sendPollVoteSignal).toHaveBeenCalledWith("group:abc123", {
      pollAuthor: "+15559999999",
      pollTimestamp: 9876543210,
      optionIndexes: [1],
      accountId: undefined,
    });
  });

  it("rejects pollVote when action is disabled", async () => {
    const cfg = {
      channels: { signal: { account: "+15550001111", actions: { pollVote: false } } },
    } as OpenClawConfig;

    await expect(
      handleAction({
        action: "pollVote",
        params: {
          to: "+15551234567",
          messageId: "1234567890",
          targetAuthor: "+15559999999",
          pollOptions: [0],
        },
        cfg,
        accountId: undefined,
      }),
    ).rejects.toThrow(/actions\.pollVote/);
  });

  it("accepts pollOption (singular) for pollVote", async () => {
    mocks.sendPollVoteSignal.mockClear();
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await handleAction({
      action: "pollVote",
      params: {
        to: "+15551234567",
        messageId: "1234567890",
        targetAuthor: "+15559999999",
        pollOption: [1],
      },
      cfg,
      accountId: undefined,
    });

    expect(mocks.sendPollVoteSignal).toHaveBeenCalledWith("+15551234567", {
      pollAuthor: "+15559999999",
      pollTimestamp: 1234567890,
      optionIndexes: [1],
      accountId: undefined,
    });
  });

  it("rejects pollVote without pollOptions", async () => {
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await expect(
      handleAction({
        action: "pollVote",
        params: {
          to: "+15551234567",
          messageId: "1234567890",
          targetAuthor: "+15559999999",
        },
        cfg,
        accountId: undefined,
      }),
    ).rejects.toThrow(/pollOptions/);
  });

  it("handles pollClose action", async () => {
    mocks.sendPollTerminateSignal.mockClear();
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    const result = await handleAction({
      action: "pollClose",
      params: {
        to: "+15551234567",
        messageId: "1234567890",
      },
      cfg,
      accountId: undefined,
    });

    expect(mocks.sendPollTerminateSignal).toHaveBeenCalledWith("+15551234567", {
      pollTimestamp: 1234567890,
      accountId: undefined,
    });
    expect(result.details).toMatchObject({
      ok: true,
      closed: "1234567890",
    });
  });

  it("handles pollClose for group target", async () => {
    mocks.sendPollTerminateSignal.mockClear();
    const cfg = {
      channels: { signal: { account: "+15550001111" } },
    } as OpenClawConfig;

    await handleAction({
      action: "pollClose",
      params: {
        to: "group:xyz789",
        messageId: "9876543210",
      },
      cfg,
      accountId: undefined,
    });

    expect(mocks.sendPollTerminateSignal).toHaveBeenCalledWith("group:xyz789", {
      pollTimestamp: 9876543210,
      accountId: undefined,
    });
  });

  it("rejects pollClose when action is disabled", async () => {
    const cfg = {
      channels: { signal: { account: "+15550001111", actions: { pollClose: false } } },
    } as OpenClawConfig;

    await expect(
      handleAction({
        action: "pollClose",
        params: {
          to: "+15551234567",
          messageId: "1234567890",
        },
        cfg,
        accountId: undefined,
      }),
    ).rejects.toThrow(/actions\.pollClose/);
  });
});
