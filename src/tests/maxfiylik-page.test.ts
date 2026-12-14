import { describe, expect, it } from "vitest";
import { isProxyPublicPath } from "@/lib/gated-request";
import { supportContacts } from "@/lib/support-contacts";

describe("/maxfiylik — App Store privacy & support page", () => {
  it("opens without login", () => {
    expect(isProxyPublicPath("/maxfiylik")).toBe(true);
    expect(isProxyPublicPath("/maxfiylik/x")).toBe(false);
  });

  it("reads support contacts from env, blanks are null", () => {
    expect(supportContacts({})).toEqual({ email: null, phone: null });
    expect(supportContacts({ ONYX_SUPPORT_EMAIL: "  ", ONYX_SUPPORT_PHONE: "" })).toEqual({
      email: null,
      phone: null,
    });
    expect(
      supportContacts({ ONYX_SUPPORT_EMAIL: " a@b.uz ", ONYX_SUPPORT_PHONE: "+998 90 000 00 00" }),
    ).toEqual({ email: "a@b.uz", phone: "+998 90 000 00 00" });
  });
});
