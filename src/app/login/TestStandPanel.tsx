// TEST STEND: kirish sahifasi pastida rol tugmalari (faqat test havola).
import { testStandLogin } from "./test-stand-actions";
import { TEST_STAND_ROLES } from "./test-stand-roles";

export function TestStandPanel() {
  if (process.env.VERCEL_ENV === "production") return null;
  return (
    <div
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 1000,
        display: "flex",
        flexWrap: "wrap",
        gap: 8,
        justifyContent: "center",
        padding: "12px 12px calc(12px + env(safe-area-inset-bottom))",
        background: "rgba(20,20,20,0.92)",
      }}
    >
      <div style={{ width: "100%", textAlign: "center", color: "#d4af37", fontWeight: 600, fontSize: 14 }}>
        TEST
      </div>
      {TEST_STAND_ROLES.map((r) => (
        <form key={r.key} action={testStandLogin}>
          <input type="hidden" name="role" value={r.key} />
          <button
            type="submit"
            style={{
              padding: "10px 14px",
              borderRadius: 10,
              border: "1px solid #d4af37",
              background: "#111",
              color: "#fff",
              fontSize: 15,
            }}
          >
            {r.label}
          </button>
        </form>
      ))}
    </div>
  );
}
