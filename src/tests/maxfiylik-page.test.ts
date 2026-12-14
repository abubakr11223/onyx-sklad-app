import { describe, expect, it } from "vitest";
import { isProxyPublicPath } from "@/lib/gated-request";
import { supportContacts } from "@/lib/support-contacts";

describe("/maxfiylik — App Store privacy & support page", () => {
  it("opens without login", () => {
    expect(isProxyPublicPath("/maxfiylik")).toBe(true);
    expect(isProxyPublicPath("/maxfiylik/x")).toBe(false);
  });

  it("reads support contacts from env, blanks are null", () => {
    expect(supportContacts({})).toEqual({ email: null, phone: null, telegram: null });
    expect(supportContacts({ ONYX_SUPPORT_EMAIL: "  ", ONYX_SUPPORT_PHONE: "" })).toEqual({
      email: null,
      phone: null,
      telegram: null,
    });
    expect(
      supportContacts({
        ONYX_SUPPORT_EMAIL: " a@b.uz ",
        ONYX_SUPPORT_PHONE: "+998 90 000 00 00",
        TELEGRAM_BOT_USERNAME: "@Onyx_uz_bot",
      }),
    ).toEqual({ email: "a@b.uz", phone: "+998 90 000 00 00", telegram: "Onyx_uz_bot" });
    expect(supportContacts({ NEXT_PUBLIC_TELEGRAM_BOT_USERNAME: "bad name/x" }).telegram).toBeNull();
  });
});
