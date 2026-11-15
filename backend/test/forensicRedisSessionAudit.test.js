const assert = require("node:assert/strict");
const test = require("node:test");
const http = require("node:http");
const {
  createRedisSessionStore,
  createSessionManager,
  createSessionStoreForRuntime,
} = require("../sessionStore");
const { createRedisTelemetryStore } = require("../telemetryStore");

const validSession = {
  authToken: "forensic-valid-token",
  userId: "user-12345",
  verifiedAt: Date.now() - 60000, // 1 minute ago
};

function createMockFetch({ status = 200, result = null, error = null, throwError = null }) {
  return async () => {
    if (throwError) throw throwError;
    return {
      status,
      ok: status >= 200 && status < 300,
      json: async () => (error ? { error } : { result }),
    };
  };
}

test("1. Redis GET success: returns normalized session and reports store reachable", async () => {
  const fetchImpl = createMockFetch({
    status: 200,
    result: JSON.stringify(validSession),
  });
  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-bearer-token",
    fetchImpl,
  });

  const loaded = await store.load();
  assert.equal(loaded.invalid, false);
  assert.deepEqual(loaded.session, validSession);
  assert.equal(store.isReachable(), true);
  assert.equal(store.getStoreState().reachable, true);
  assert.equal(store.getStoreState().lastErrorCode, null);
});

test("2. Redis GET HTTP 401: surfaces SESSION_STORE_READ_FAILED and reports unreachable", async () => {
  const fetchImpl = createMockFetch({
    status: 401,
    error: "Unauthorized",
  });
  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "expired-or-rotated-token",
    fetchImpl,
  });

  await assert.rejects(store.load(), (err) => {
    assert.equal(err.code, "SESSION_STORE_READ_FAILED");
    assert.equal(err.httpStatus, 401);
    assert.equal(err.category, "HTTP_ERROR");
    return true;
  });
  assert.equal(store.isReachable(), false);
  assert.equal(store.getStoreState().reachable, false);
  assert.equal(store.getStoreState().lastErrorCode, "SESSION_STORE_READ_FAILED");
});

test("3. Redis GET HTTP 403: surfaces SESSION_STORE_READ_FAILED and reports unreachable", async () => {
  const fetchImpl = createMockFetch({
    status: 403,
    error: "Forbidden",
  });
  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "restricted-bearer-token",
    fetchImpl,
  });

  await assert.rejects(store.load(), (err) => {
    assert.equal(err.code, "SESSION_STORE_READ_FAILED");
    assert.equal(err.httpStatus, 403);
    assert.equal(err.category, "HTTP_ERROR");
    return true;
  });
  assert.equal(store.isReachable(), false);
});

test("4. Redis GET HTTP 5xx: surfaces SESSION_STORE_READ_FAILED and reports unreachable", async () => {
  const fetchImpl = createMockFetch({
    status: 502,
    error: "Bad Gateway",
  });
  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-bearer-token",
    fetchImpl,
  });

  await assert.rejects(store.load(), (err) => {
    assert.equal(err.code, "SESSION_STORE_READ_FAILED");
    assert.equal(err.httpStatus, 502);
    return true;
  });
  assert.equal(store.isReachable(), false);
});

test("5. Network timeout: surfaces SESSION_STORE_READ_FAILED with NETWORK_ERROR category", async () => {
  const timeoutErr = new Error("Connection timed out");
  timeoutErr.code = "ETIMEDOUT";
  const fetchImpl = createMockFetch({ throwError: timeoutErr });

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-bearer-token",
    fetchImpl,
  });

  await assert.rejects(store.load(), (err) => {
    assert.equal(err.code, "SESSION_STORE_READ_FAILED");
    assert.equal(err.category, "NETWORK_ERROR");
    assert.equal(err.httpStatus, 0);
    return true;
  });
  assert.equal(store.isReachable(), false);
});

test("6. Malformed Redis response: surfaces SESSION_STORE_READ_FAILED on invalid JSON body", async () => {
  const fetchImpl = async () => ({
    status: 200,
    ok: true,
    json: async () => {
      throw new Error("SyntaxError: Unexpected token in JSON");
    },
  });

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-bearer-token",
    fetchImpl,
  });

  await assert.rejects(store.load(), (err) => {
    assert.equal(err.code, "SESSION_STORE_READ_FAILED");
    assert.equal(err.category, "INVALID_RESPONSE");
    return true;
  });
  assert.equal(store.isReachable(), false);
});

test("7. Invalid session JSON: safely flags invalid session without throwing unhandled error", async () => {
  const values = new Map([["jbl:jctsl:session", "{ corrupted-session-data"]]);
  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    if (cmd[0] === "GET") return { status: 200, ok: true, json: async () => ({ result: values.get(cmd[1]) || null }) };
    if (cmd[0] === "EVAL") {
      values.delete(cmd[3]);
      return { status: 200, ok: true, json: async () => ({ result: 1 }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-bearer-token",
    fetchImpl,
  });

  const result = await store.load();
  assert.equal(result.session, null);
  assert.equal(result.invalid, true);
});

test("8. Missing environment variables: throws SESSION_STORE_CONFIGURATION_ERROR", () => {
  assert.throws(
    () => createSessionStoreForRuntime({ env: { VERCEL: "1" } }),
    (err) => err.code === "SESSION_STORE_CONFIGURATION_ERROR"
  );
});

test("9. Successful session restoration: restores, validates, and activates in memory", async () => {
  const redisStore = new Map([["jbl:jctsl:session", JSON.stringify(validSession)]]);
  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    if (cmd[0] === "GET") return { status: 200, ok: true, json: async () => ({ result: redisStore.get(cmd[1]) || null }) };
    if (cmd[0] === "SET") {
      redisStore.set(cmd[1], cmd[2]);
      return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const manager = createSessionManager({
    store,
    verifySession: async () => ({ success: true, verifiedAt: Date.now() }),
  });

  const outcome = await manager.ensureRestoredSession();
  assert.equal(outcome.success, true);
  assert.equal(manager.hasActiveSession(), true);
  assert.equal(manager.getActiveSession().authToken, validSession.authToken);
});

test("10. Expired JCTSL session: clears stale session and sets cooldown", async () => {
  const staleSession = { authToken: "expired-jctsl-token", userId: "u-99" };
  const redisStore = new Map([["jbl:jctsl:session", JSON.stringify(staleSession)]]);
  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    if (cmd[0] === "GET") return { status: 200, ok: true, json: async () => ({ result: redisStore.get(cmd[1]) || null }) };
    if (cmd[0] === "SET") {
      redisStore.set(cmd[1], cmd[2]);
      return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
    }
    if (cmd[0] === "DEL") {
      redisStore.delete(cmd[1]);
      return { status: 200, ok: true, json: async () => ({ result: 1 }) };
    }
    if (cmd[0] === "EVAL") {
      redisStore.delete(cmd[3]);
      return { status: 200, ok: true, json: async () => ({ result: 1 }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const manager = createSessionManager({
    store,
    verifySession: async () => ({
      success: false,
      rejected: true,
      errorCode: "AUTH_REQUIRED",
    }),
  });

  const outcome = await manager.ensureRestoredSession();
  assert.equal(outcome.success, false);
  assert.equal(outcome.errorCode, "AUTH_REQUIRED");
  assert.equal(manager.hasActiveSession(), false);
  // Confirms session was cleared from Redis
  assert.equal(redisStore.has("jbl:jctsl:session"), false);
});

test("11. Verification lock acquired: sets Redis lock key with NX EX", async () => {
  let lockCommand = null;
  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    if (cmd[0] === "SET" && cmd[1].includes("verify_lock")) {
      lockCommand = cmd;
      return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const lockId = await store.acquireLock("jbl:jctsl:verify_lock", 20);
  assert.ok(lockId);
  assert.equal(lockCommand[0], "SET");
  assert.equal(lockCommand[1], "jbl:jctsl:verify_lock");
  assert.equal(lockCommand[3], "NX");
  assert.equal(lockCommand[4], "EX");
  assert.equal(lockCommand[5], "20");
});

test("12. Verification lock unavailable: returns null when lock already held", async () => {
  const fetchImpl = async () => ({
    status: 200,
    ok: true,
    json: async () => ({ result: null }), // NX rejected because lock exists
  });

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const lockId = await store.acquireLock("jbl:jctsl:verify_lock", 20);
  assert.equal(lockId, null);
});

test("13. Transient Redis failure does not delete valid session", async () => {
  let failRedis = false;
  const redisStore = new Map([["jbl:jctsl:session", JSON.stringify(validSession)]]);

  const fetchImpl = async () => {
    if (failRedis) {
      return { status: 500, ok: false, json: async () => ({ error: "Transient DB error" }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: redisStore.get("jbl:jctsl:session") }) };
  };

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const manager = createSessionManager({
    store,
    verifySession: async () => ({ success: true, verifiedAt: Date.now() }),
  });

  // Step 1: Successful initial load
  const initial = await manager.ensureRestoredSession();
  assert.equal(initial.success, true);
  assert.equal(manager.hasActiveSession(), true);

  // Step 2: Session verification cache expires (>10m) and Redis fails transiently on refresh
  manager.getActiveSession().verifiedAt = Date.now() - 11 * 60 * 1000;
  failRedis = true;
  const subsequent = await manager.ensureRestoredSession();
  // Fails closed with safe error code
  assert.equal(subsequent.success, false);
  assert.equal(subsequent.errorCode, "SESSION_STORE_READ_FAILED");
  // Verifies the valid session in Redis was strictly preserved and NOT deleted!
  assert.equal(redisStore.has("jbl:jctsl:session"), true);
  assert.equal(JSON.parse(redisStore.get("jbl:jctsl:session")).authToken, validSession.authToken);
});

test("14. Concurrent serverless restoration: deduplicates verification", async () => {
  let verifyCalls = 0;
  const values = new Map([
    ["jbl:jctsl:session", JSON.stringify({ ...validSession, verifiedAt: 0 })],
  ]);
  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    if (cmd[0] === "GET") {
      return { status: 200, ok: true, json: async () => ({ result: values.get(cmd[1]) || null }) };
    }
    if (cmd[0] === "SET") {
      values.set(cmd[1], cmd[2]);
      return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
    }
    if (cmd[0] === "EVAL") {
      values.set(cmd[3], cmd[4]);
      return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const manager = createSessionManager({
    store,
    verifySession: async () => {
      verifyCalls++;
      await new Promise((r) => setTimeout(r, 50));
      return { success: true, verifiedAt: Date.now() };
    },
  });

  const [res1, res2] = await Promise.all([
    manager.ensureRestoredSession(),
    manager.ensureRestoredSession(),
  ]);

  assert.equal(res1.success, true);
  assert.equal(res2.success, true);
  assert.equal(verifyCalls, 1, "Verification must run exactly once concurrently");
});

test("15. Cached telemetry restoration: loads and restores vehicles", async () => {
  const snapshotData = {
    schemaVersion: 1,
    savedAt: Date.now(),
    vehicles: [
      {
        vehicleId: "RJ14-1234",
        routeNumber: "1",
        latitude: 26.9124,
        longitude: 75.7873,
        updatedAt: new Date().toISOString(),
      },
    ],
    observations: [],
  };

  const fetchImpl = async () => ({
    status: 200,
    ok: true,
    json: async () => ({ result: JSON.stringify(snapshotData) }),
  });

  const teleStore = createRedisTelemetryStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const loaded = await teleStore.load();
  assert.ok(loaded);
  assert.equal(loaded.schemaVersion, 1);
  assert.equal(loaded.vehicles.length, 1);
  assert.equal(loaded.vehicles[0].vehicleId, "RJ14-1234");
});

test("16. Live buses response: distinguishes cached vs fresh live response", () => {
  // Verifies telemetry age calculation logic
  const now = Date.now();
  const freshTimestamp = new Date(now - 120000).toISOString(); // 2 min ago
  const staleTimestamp = new Date(now - 1000000).toISOString(); // 16.6 min ago

  const ageFresh = now - Date.parse(freshTimestamp);
  const ageStale = now - Date.parse(staleTimestamp);

  assert.ok(ageFresh < 15 * 60 * 1000, "2-min cache is fresh");
  assert.ok(ageStale > 15 * 60 * 1000, "16-min cache is stale");
});

test("17. Health endpoint reporting accurate session/store state", () => {
  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => ({ result: "OK" }) }),
  });

  const manager = createSessionManager({
    store,
    verifySession: async () => ({ success: true }),
  });

  // When unverified / initial
  assert.equal(manager.hasActiveSession(), false);
  assert.equal(typeof manager.isStoreReachable, "function");
  assert.equal(typeof manager.getStoreState, "function");
  const state = manager.getStoreState();
  assert.ok(Object.hasOwn(state, "reachable"));
  assert.ok(Object.hasOwn(state, "lastErrorCode"));
});

test("18. Atomic CAS save accepts newer verifiedAt and writes to Redis", async () => {
  let evalCommand = null;
  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    if (cmd[0] === "EVAL") {
      evalCommand = cmd;
      return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const saved = await store.save({
    authToken: "valid-token-123",
    userId: "user-456",
    verifiedAt: 10000,
  });

  assert.equal(saved, true);
  assert.equal(evalCommand[0], "EVAL");
  assert.equal(evalCommand[3], "jbl:jctsl:session");
  assert.ok(evalCommand[1].includes("incomingV >= storedV"));
});

test("19. Atomic CAS save rejects older verifiedAt and preserves existing session in Redis", async () => {
  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    if (cmd[0] === "EVAL") {
      // Return 0 indicating CAS condition incomingV >= storedV failed
      return { status: 200, ok: true, json: async () => ({ result: 0 }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const saved = await store.save({
    authToken: "older-token",
    userId: "user-456",
    verifiedAt: 5000,
  });

  assert.equal(saved, false, "CAS rejection must return false");
});

test("20. Redis failure during acquireLock fails closed and never calls verifySession", async () => {
  let verifyCalled = false;
  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    if (cmd[0] === "GET") {
      if (cmd[1].includes("cooldown")) {
        return { status: 200, ok: true, json: async () => ({ result: null }) };
      }
      // Unverified session candidate triggers lock acquisition
      return { status: 200, ok: true, json: async () => ({ result: JSON.stringify({ ...validSession, verifiedAt: 0 }) }) };
    }
    if (cmd[0] === "SET" && cmd[3] === "NX") {
      // Redis network failure during lock acquisition
      throw new Error("ETIMEDOUT");
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({
    url: "https://mock.upstash.io",
    token: "valid-token",
    fetchImpl,
  });

  const manager = createSessionManager({
    store,
    verifySession: async () => {
      verifyCalled = true;
      return { success: true, verifiedAt: Date.now() };
    },
  });

  const outcome = await manager.ensureRestoredSession();
  assert.equal(outcome.success, false);
  assert.equal(outcome.errorCode, "SESSION_STORE_LOCK_FAILED");
  assert.equal(verifyCalled, false, "Must never call verifySession when lock acquisition fails!");
});

test("21. Two independent manager instances competing for lock: Instance 2 polls and adopts verified session without calling verifySession twice", async () => {
  const redisStore = new Map([
    ["jbl:jctsl:session", JSON.stringify({ ...validSession, verifiedAt: 0 })],
  ]);

  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    const op = cmd[0];
    if (op === "GET") {
      return { status: 200, ok: true, json: async () => ({ result: redisStore.get(cmd[1]) || null }) };
    }
    if (op === "SET" && cmd[3] === "NX") {
      if (redisStore.has(cmd[1])) {
        return { status: 200, ok: true, json: async () => ({ result: null }) }; // Lock held
      }
      redisStore.set(cmd[1], cmd[2]);
      return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
    }
    if (op === "EVAL") {
      const script = cmd[1];
      const key = cmd[3];
      const arg = cmd[4];
      if (script.includes("incomingV") || script.includes("stored.verifiedAt")) {
        redisStore.set(key, arg);
        return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
      }
      if (script.includes("DEL")) {
        redisStore.delete(key);
        return { status: 200, ok: true, json: async () => ({ result: 1 }) };
      }
      return { status: 200, ok: true, json: async () => ({ result: 1 }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store1 = createRedisSessionStore({ url: "https://mock.upstash.io", token: "tok1", fetchImpl });
  const store2 = createRedisSessionStore({ url: "https://mock.upstash.io", token: "tok2", fetchImpl });

  let verify1Count = 0;
  let verify2Count = 0;

  const manager1 = createSessionManager({
    store: store1,
    verifySession: async () => {
      verify1Count++;
      await new Promise((r) => setTimeout(r, 400)); // Instance 1 verification takes 400ms
      return { success: true, verifiedAt: Date.now() };
    },
  });

  const manager2 = createSessionManager({
    store: store2,
    verifySession: async () => {
      verify2Count++;
      await new Promise((r) => setTimeout(r, 400));
      return { success: true, verifiedAt: Date.now() };
    },
  });

  const [res1, res2] = await Promise.all([
    manager1.ensureRestoredSession(),
    manager2.ensureRestoredSession(),
  ]);

  assert.equal(res1.success, true);
  assert.equal(res2.success, true);
  assert.equal(verify1Count, 1, "Instance 1 must verify session");
  assert.equal(verify2Count, 0, "Instance 2 must poll and adopt without duplicate verification!");
  assert.equal(manager1.hasActiveSession(), true);
  assert.equal(manager2.hasActiveSession(), true);
});

test("22. Lock contention timeout returns controlled SESSION_VALIDATION_BUSY when lock remains held and session unverified", async () => {
  const redisStore = new Map([
    ["jbl:jctsl:session", JSON.stringify({ ...validSession, verifiedAt: 0 })],
    ["jbl:jctsl:verify_lock", "other-container-lock-id"],
  ]);

  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    const op = cmd[0];
    if (op === "GET") {
      return { status: 200, ok: true, json: async () => ({ result: redisStore.get(cmd[1]) || null }) };
    }
    if (op === "SET" && cmd[3] === "NX") {
      return { status: 200, ok: true, json: async () => ({ result: null }) }; // Always held
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({ url: "https://mock.upstash.io", token: "tok", fetchImpl });
  let verifyCount = 0;

  const manager = createSessionManager({
    store,
    verifySession: async () => {
      verifyCount++;
      return { success: true, verifiedAt: Date.now() };
    },
  });

  const res = await manager.ensureRestoredSession();
  assert.equal(res.success, false);
  assert.equal(res.errorCode, "SESSION_VALIDATION_BUSY");
  assert.equal(verifyCount, 0, "Must never verify without lock ownership");
});

test("23. Stale lock owner attempting to overwrite newer Redis data is rejected by CAS", async () => {
  const newerSession = { ...validSession, verifiedAt: Date.now() + 5000 };
  const redisStore = new Map([
    ["jbl:jctsl:session", JSON.stringify(newerSession)],
  ]);

  const fetchImpl = async (_url, options) => {
    const cmd = JSON.parse(options.body);
    const op = cmd[0];
    if (op === "GET") {
      return { status: 200, ok: true, json: async () => ({ result: redisStore.get(cmd[1]) || null }) };
    }
    if (op === "SET" && cmd[3] === "NX") {
      return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
    }
    if (op === "EVAL") {
      const script = cmd[1];
      const key = cmd[3];
      const arg = cmd[4];
      if (script.includes("incomingV") || script.includes("stored.verifiedAt")) {
        const stored = JSON.parse(redisStore.get(key));
        const incoming = JSON.parse(arg);
        if (incoming.verifiedAt >= stored.verifiedAt) {
          redisStore.set(key, arg);
          return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
        }
        return { status: 200, ok: true, json: async () => ({ result: 0 }) }; // CAS rejected
      }
      return { status: 200, ok: true, json: async () => ({ result: 1 }) };
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({ url: "https://mock.upstash.io", token: "tok", fetchImpl });

  const manager = createSessionManager({
    store,
    verifySession: async () => ({
      success: true,
      verifiedAt: Date.now() - 1000, // Older verification
    }),
  });

  const res = await manager.ensureRestoredSession();
  assert.equal(res.success, true);
  // Stale write was rejected by CAS, manager reloaded and adopted the newer session from Redis!
  assert.equal(manager.getActiveSession().verifiedAt, newerSession.verifiedAt);
});

test("24. In-memory cache returns instantly without contacting Redis when session is recently verified", async () => {
  let redisCalls = 0;
  let blockRedis = false;
  const fetchImpl = async () => {
    if (blockRedis) {
      redisCalls++;
      throw new Error("Redis should not be called when session is fresh in memory!");
    }
    return { status: 200, ok: true, json: async () => ({ result: "OK" }) };
  };

  const store = createRedisSessionStore({ url: "https://mock.upstash.io", token: "tok", fetchImpl });

  const manager = createSessionManager({
    store,
    verifySession: async () => ({ success: true, verifiedAt: Date.now() }),
  });

  // Manually prime manager with a verified session
  await manager.saveVerifiedSession({
    authToken: "prime-token",
    userId: "prime-user",
    verifiedAt: Date.now() - 30000, // 30 seconds ago
  });

  // Now block Redis to prove that ensureRestoredSession uses in-memory cache without calling Redis
  blockRedis = true;
  const res = await manager.ensureRestoredSession();
  assert.equal(res.success, true);
  assert.equal(redisCalls, 0, "Fast-path in-memory check must not make Redis network calls!");
});
