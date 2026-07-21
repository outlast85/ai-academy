import { describe, it, expect, vi } from "vitest";
import { getOrCreateUser } from "@/lib/users";

describe("getOrCreateUser", () => {
  it("upserts by clerkId and returns the row", async () => {
    const upsert = vi.fn().mockResolvedValue({ id: "u_1", clerkId: "ck_1", background: null });
    const fakeDb = { user: { upsert } };

    const user = await getOrCreateUser(fakeDb, "ck_1", "gal@example.com");

    expect(user.id).toBe("u_1");
    expect(user.background).toBe(null);
    expect(upsert).toHaveBeenCalledWith({
      where: { clerkId: "ck_1" },
      update: { email: "gal@example.com" },
      create: { clerkId: "ck_1", email: "gal@example.com" },
    });
  });
});
