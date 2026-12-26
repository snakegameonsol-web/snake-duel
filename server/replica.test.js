const assert = require("node:assert/strict");
const test = require("node:test");
test("cloud saves survive a restart, unresolved entries are refunded", async () => {
  process.env.ARENA_CLOUD = "1";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  let row = { revision: "original", payload: "" };
  global.fetch = async (url, options) => {
    if (options.method === "PATCH") {
      assert.ok(url.includes("revision=eq." + row.revision));
      row = JSON.parse(options.body);
    }
    return Response.json([row]);
  };
  const store = require("./store");
  await store.initialize("https://test.invalid");
  for (const id of ["a", "b"]) {
    store.register(id, id);
    store.action(id, {
      type: "wallet",
      requestId: crypto.randomUUID(),
      currency: "USD",
      amount: 600,
      kind: "Deposit",
    });
  }
  store.hold("first", "a", "b", "USD", 600);
  await store.pending();
  delete require.cache[require.resolve("./store")];
  const restored = require("./store");
  await restored.initialize("https://test.invalid");
  assert.equal(restored.action("a", { type: "data" }).balances[0].total, 600);
  assert.equal(restored.action("b", { type: "data" }).balances[0].total, 600);
});
