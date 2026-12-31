import { expect, test } from "bun:test";

const url = process.env["VITE_SUPABASE_URL"];
const key = process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
const liveTest = url && key ? test : test.skip;

async function isSuperAdmin(userId: string) {
  if (!url || !key) throw new Error("Test configuration unavailable");
  const response = await fetch(`${url}/rest/v1/rpc/is_super_admin`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ _user_id: userId }),
  });
  expect(response.status).toBe(200);
  return response.json();
}

liveTest("ABI BISMA has no Super Admin subscription bypass", async () => {
  expect(await isSuperAdmin("f1204e40-0201-449a-84c4-6df9b4f3d408")).toBe(false);
});

liveTest("only designated Fauzan retains verified Super Admin access", async () => {
  expect(await isSuperAdmin("9ef9400f-e784-4a25-aa6a-0d351054485e")).toBe(true);
});

liveTest("other previously assigned Super Admin accounts have no expiry bypass", async () => {
  expect(await isSuperAdmin("43a2c8a8-a7f3-4d69-8f1b-e75a01bab54c")).toBe(false);
});