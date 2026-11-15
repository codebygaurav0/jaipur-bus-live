const fs = require("fs");
const path = require("path");
const { randomBytes, createHash } = require("crypto");

const VERIFICATION_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const COOLDOWN_TTL_SECONDS = 60; // 60 seconds

function hashToken(token) {
  if (!token || typeof token !== "string") return "unknown";
  return createHash("sha256").update(token).digest("hex").slice(0, 16);
}

function normalizeSession(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const rawAuthToken = value.authToken;
  const authToken = typeof rawAuthToken === "string" ? rawAuthToken.trim() : "";
  const rawUserId = value.userId;
  const userId =
    typeof rawUserId === "string" || typeof rawUserId === "number"
      ? String(rawUserId).trim()
      : "";

  if (
    !authToken ||
    authToken.length > 8192 ||
    !userId ||
    userId.length > 256
  ) {
    return null;
  }

  const result = { authToken, userId };
  if (Number.isFinite(value.verifiedAt) && value.verifiedAt > 0) {
    result.verifiedAt = value.verifiedAt;
  }
  return result;
}

function createSessionStore(filePath) {
  const sessionFile = path.resolve(filePath);
  const localCooldowns = new Map();
  let activeLock = null;

  function clear() {
    try {
      fs.unlinkSync(sessionFile);
    } catch (error) {
      if (error.code !== "ENOENT") {
        const safeError = new Error("Unable to clear the local JCTSL session file");
        safeError.code = "SESSION_STORE_CLEAR_FAILED";
        throw safeError;
      }
    }
  }

  function clearIfMatch(value) {
    const expected = normalizeSession(value);
    if (!expected) return false;
    const loaded = load();
    if (
      !loaded.session ||
      loaded.session.authToken !== expected.authToken ||
      loaded.session.userId !== expected.userId
    ) {
      return false;
    }
    clear();
    return true;
  }

  function load() {
    let contents;
    try {
      if (process.platform !== "win32") fs.chmodSync(sessionFile, 0o600);
      contents = fs.readFileSync(sessionFile, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return { session: null, invalid: false };
      const safeError = new Error("Unable to read the local JCTSL session file");
      safeError.code = "SESSION_STORE_READ_FAILED";
      throw safeError;
    }

    let parsed;
    try {
      parsed = JSON.parse(contents);
    } catch {
      clear();
      return { session: null, invalid: true };
    }

    const session = normalizeSession(parsed);
    if (!session) {
      clear();
      return { session: null, invalid: true };
    }
    return { session, invalid: false };
  }

  function save(value) {
    const session = normalizeSession(value);
    if (!session) {
      const error = new Error("Refusing to persist an invalid JCTSL session");
      error.code = "INVALID_SESSION";
      throw error;
    }

    try {
      const loaded = load();
      if (loaded?.session) {
        const storedV = Number(loaded.session.verifiedAt) || 0;
        const incomingV = Number(session.verifiedAt) || 0;
        if (incomingV < storedV) {
          return false;
        }
      }
    } catch (_) {}

    const directory = path.dirname(sessionFile);
    const temporaryFile = `${sessionFile}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
    let descriptor;
    try {
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      descriptor = fs.openSync(temporaryFile, "wx", 0o600);
      fs.writeFileSync(descriptor, JSON.stringify(session), "utf8");
      fs.fsyncSync(descriptor);
      fs.closeSync(descriptor);
      descriptor = undefined;
      fs.renameSync(temporaryFile, sessionFile);
      if (process.platform !== "win32") fs.chmodSync(sessionFile, 0o600);
    } catch {
      if (descriptor !== undefined) {
        try {
          fs.closeSync(descriptor);
        } catch {}
      }
      try {
        fs.unlinkSync(temporaryFile);
      } catch {}
      const error = new Error("Unable to persist the local JCTSL session");
      error.code = "SESSION_STORE_WRITE_FAILED";
      throw error;
    }
  }

  function acquireLock(lockKey = "default", ttlSeconds = 20) {
    const now = Date.now();
    if (activeLock && activeLock.expiresAt > now) {
      return null;
    }
    const lockId = randomBytes(16).toString("hex");
    activeLock = { lockId, expiresAt: now + ttlSeconds * 1000 };
    return lockId;
  }

  function releaseLock(lockKey = "default", lockId) {
    if (activeLock && activeLock.lockId === lockId) {
      activeLock = null;
      return true;
    }
    return false;
  }

  function setCooldown(tokenHashKey, ttlSeconds = 60) {
    localCooldowns.set(tokenHashKey, Date.now() + ttlSeconds * 1000);
  }

  function isCooldown(tokenHashKey) {
    const expiresAt = localCooldowns.get(tokenHashKey);
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
      localCooldowns.delete(tokenHashKey);
      return false;
    }
    return true;
  }

  return {
    clear,
    clearIfMatch,
    load,
    save,
    acquireLock,
    releaseLock,
    setCooldown,
    isCooldown,
    isReachable: () => true,
    getStoreState: () => ({ reachable: true, lastCheckedAt: new Date().toISOString(), lastErrorCode: null }),
    filePath: sessionFile,
  };
}

function createRedisSessionStore({
  url,
  token,
  fetchImpl = globalThis.fetch,
  key = "jbl:jctsl:session",
}) {
  const cleanUrl = typeof url === "string" ? url.trim().replace(/^["']|["']$/g, "").trim() : "";
  const cleanToken = typeof token === "string" ? token.trim().replace(/^["']|["']$/g, "").trim() : "";

  let endpoint;
  try {
    endpoint = new URL(cleanUrl);
  } catch {
    throw new TypeError("A valid Upstash Redis REST URL is required");
  }
  if (
    endpoint.protocol !== "https:" ||
    typeof cleanToken !== "string" ||
    !cleanToken ||
    typeof fetchImpl !== "function" ||
    typeof key !== "string" ||
    !key.trim()
  ) {
    throw new TypeError("Valid Upstash Redis session store configuration is required");
  }

  const redisUrl = endpoint.toString().replace(/\/$/, "");

  let lastReachable = null;
  let lastReachableAt = null;
  let lastStoreErrorCode = null;

  // Race-safe save: never overwrite a newer session with an older verification
  const saveIfSafeScript =
    "local current = redis.call('GET', KEYS[1]); " +
    "if not current then return redis.call('SET', KEYS[1], ARGV[1]) end; " +
    "local ok, stored = pcall(cjson.decode, current); " +
    "if not ok or type(stored) ~= 'table' then return redis.call('SET', KEYS[1], ARGV[1]) end; " +
    "local inOk, incoming = pcall(cjson.decode, ARGV[1]); " +
    "if not inOk or type(incoming) ~= 'table' then return 0 end; " +
    "local storedV = tonumber(stored.verifiedAt) or 0; " +
    "local incomingV = tonumber(incoming.verifiedAt) or 0; " +
    "if incomingV >= storedV then " +
    "  return redis.call('SET', KEYS[1], ARGV[1]) " +
    "else " +
    "  return 0 " +
    "end";

  const deleteIfMatchScript =
    "local current = redis.call('GET', KEYS[1]); " +
    "if not current then return 0 end; " +
    "local ok, stored = pcall(cjson.decode, current); " +
    "local expOk, expected = pcall(cjson.decode, ARGV[1]); " +
    "if ok and expOk and type(stored) == 'table' and type(expected) == 'table' and " +
    "   stored.authToken == expected.authToken and tostring(stored.userId) == tostring(expected.userId) then " +
    "  return redis.call('DEL', KEYS[1]) " +
    "else " +
    "  return 0 " +
    "end";

  const deleteRawIfMatchScript =
    "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end";

  const releaseLockScript =
    "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end";

  async function command(parts, failureCode) {
    const op = Array.isArray(parts) ? parts[0] : "UNKNOWN";
    const targetKey = Array.isArray(parts) ? (op === "EVAL" ? parts[3] : parts[1]) : "unknown";
    const reqId = `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    let response;
    try {
      response = await fetchImpl(redisUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(parts),
      });
    } catch (err) {
      lastReachable = false;
      lastReachableAt = Date.now();
      lastStoreErrorCode = failureCode;
      const sanitizedError = err?.code || err?.name || "NETWORK_ERROR";
      console.error(
        `[Redis Store] reqId=${reqId} op=${op} key=${targetKey} status=0 category=NETWORK_ERROR code=${failureCode} error=${sanitizedError}`
      );
      const error = new Error("Upstash session storage is unavailable");
      error.code = failureCode;
      error.category = "NETWORK_ERROR";
      error.httpStatus = 0;
      throw error;
    }

    if (!response?.ok) {
      lastReachable = false;
      lastReachableAt = Date.now();
      lastStoreErrorCode = failureCode;
      const status = response?.status || 0;
      console.error(
        `[Redis Store] reqId=${reqId} op=${op} key=${targetKey} status=${status} category=HTTP_ERROR code=${failureCode}`
      );
      const error = new Error("Upstash session storage request failed");
      error.code = failureCode;
      error.category = "HTTP_ERROR";
      error.httpStatus = status;
      throw error;
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      lastReachable = false;
      lastReachableAt = Date.now();
      lastStoreErrorCode = failureCode;
      console.error(
        `[Redis Store] reqId=${reqId} op=${op} key=${targetKey} status=${response.status} category=INVALID_JSON code=${failureCode}`
      );
      const error = new Error("Upstash returned an invalid session storage response");
      error.code = failureCode;
      error.category = "INVALID_RESPONSE";
      error.httpStatus = response.status;
      throw error;
    }

    if (!payload || payload.error || !Object.hasOwn(payload, "result")) {
      lastReachable = false;
      lastReachableAt = Date.now();
      lastStoreErrorCode = failureCode;
      const errorDetail = typeof payload?.error === "string" ? payload.error.slice(0, 80) : "NO_RESULT";
      console.error(
        `[Redis Store] reqId=${reqId} op=${op} key=${targetKey} status=${response.status} category=UPSTASH_ERROR code=${failureCode} detail=${errorDetail}`
      );
      const error = new Error("Upstash session storage request failed");
      error.code = failureCode;
      error.category = "UPSTASH_ERROR";
      error.httpStatus = response.status;
      throw error;
    }

    lastReachable = true;
    lastReachableAt = Date.now();
    lastStoreErrorCode = null;
    return payload.result;
  }

  async function load() {
    const value = await command(["GET", key], "SESSION_STORE_READ_FAILED");
    if (value === null) return { session: null, invalid: false };
    if (typeof value !== "string") {
      const error = new Error("Upstash returned an invalid stored session");
      error.code = "SESSION_STORE_READ_FAILED";
      throw error;
    }

    let parsed;
    try {
      parsed = JSON.parse(value);
    } catch {
      try {
        await deleteRawIfMatch(value);
      } catch (_) {}
      return { session: null, invalid: true };
    }
    const session =
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      typeof parsed.authToken === "string" &&
      typeof parsed.userId === "string"
        ? normalizeSession(parsed)
        : null;
    if (!session) {
      try {
        await deleteRawIfMatch(value);
      } catch (_) {}
      return { session: null, invalid: true };
    }
    return { session, invalid: false };
  }

  async function deleteRawIfMatch(value) {
    await command(
      ["EVAL", deleteRawIfMatchScript, "1", key, value],
      "SESSION_STORE_CLEAR_FAILED"
    );
  }

  async function save(value) {
    const session = normalizeSession(value);
    if (!session) {
      const error = new Error("Refusing to persist an invalid JCTSL session");
      error.code = "INVALID_SESSION";
      throw error;
    }
    const result = await command(
      [
        "EVAL",
        saveIfSafeScript,
        "1",
        key,
        JSON.stringify(session),
      ],
      "SESSION_STORE_WRITE_FAILED"
    );
    return result === "OK" || Number(result) === 1;
  }

  async function clear() {
    await command(["DEL", key], "SESSION_STORE_CLEAR_FAILED");
  }

  async function clearIfMatch(value) {
    const session = normalizeSession(value);
    if (!session) return false;
    const result = await command(
      [
        "EVAL",
        deleteIfMatchScript,
        "1",
        key,
        JSON.stringify(session),
      ],
      "SESSION_STORE_CLEAR_FAILED"
    );
    return Number(result) === 1;
  }

  async function acquireLock(lockKey = "jbl:jctsl:verify_lock", ttlSeconds = 20) {
    const lockId = randomBytes(16).toString("hex");
    const res = await command(
      ["SET", lockKey, lockId, "NX", "EX", String(ttlSeconds)],
      "SESSION_STORE_LOCK_FAILED"
    );
    if (res === "OK") return lockId;
    return null;
  }

  async function releaseLock(lockKey = "jbl:jctsl:verify_lock", lockId) {
    if (!lockId) return false;
    try {
      const res = await command(
        ["EVAL", releaseLockScript, "1", lockKey, lockId],
        "SESSION_STORE_LOCK_FAILED"
      );
      return Number(res) === 1;
    } catch {
      return false;
    }
  }

  async function setCooldown(tokenHashKey, ttlSeconds = 60) {
    try {
      await command(
        ["SET", `jbl:jctsl:cooldown:${tokenHashKey}`, "1", "EX", String(ttlSeconds)],
        "SESSION_STORE_WRITE_FAILED"
      );
    } catch {}
  }

  async function isCooldown(tokenHashKey) {
    try {
      const res = await command(
        ["GET", `jbl:jctsl:cooldown:${tokenHashKey}`],
        "SESSION_STORE_READ_FAILED"
      );
      return res !== null;
    } catch {
      return false;
    }
  }

  function isReachable() {
    return lastReachable === true;
  }

  function getStoreState() {
    return {
      reachable: lastReachable,
      lastCheckedAt: lastReachableAt ? new Date(lastReachableAt).toISOString() : null,
      lastErrorCode: lastStoreErrorCode,
    };
  }

  return {
    clear,
    clearIfMatch,
    load,
    save,
    acquireLock,
    releaseLock,
    setCooldown,
    isCooldown,
    isReachable,
    getStoreState,
    refreshOnRead: true,
  };
}

function createSessionStoreForRuntime({
  env = process.env,
  localFilePath,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (env.VERCEL === "1") {
    if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
      const error = new Error("Upstash Redis session storage is not configured");
      error.code = "SESSION_STORE_CONFIGURATION_ERROR";
      throw error;
    }
    return createRedisSessionStore({
      url: env.UPSTASH_REDIS_REST_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN,
      fetchImpl,
    });
  }
  if (!localFilePath) {
    throw new TypeError("A local session file path is required outside Vercel");
  }
  return createSessionStore(localFilePath);
}

function createSessionManager({
  store,
  verifySession,
  requireStoredSession = false,
  getConfiguredSession = null,
}) {
  if (!store || typeof verifySession !== "function") {
    throw new TypeError("A session store and session verifier are required");
  }

  let activeSession = null;
  let activeSource = null;
  let restoredSession = null;
  let validationPromise = null;
  let lastValidationErrorCode = null;
  let hasLoggedOut = false;

  function getActiveSession() {
    return activeSession;
  }

  function getActiveSource() {
    return activeSource;
  }

  function sameSession(left, right) {
    const normalizedLeft = normalizeSession(left);
    const normalizedRight = normalizeSession(right);
    return Boolean(
      normalizedLeft &&
        normalizedRight &&
        normalizedLeft.authToken === normalizedRight.authToken &&
        normalizedLeft.userId === normalizedRight.userId
    );
  }

  function isRecentlyVerified(session, now = Date.now()) {
    if (!session || typeof session !== "object") return false;
    const vAt = session.verifiedAt;
    return Number.isFinite(vAt) && vAt > 0 && (vAt - now <= 60000) && (now - vAt < VERIFICATION_CACHE_TTL_MS);
  }

  function applyLoadedSession(loaded) {
    if (loaded.session) {
      if (!sameSession(activeSession, loaded.session) || activeSource !== "stored") {
        activeSession = null;
        activeSource = null;
        restoredSession = loaded.session;
      } else if (Number.isFinite(loaded.session.verifiedAt) && loaded.session.verifiedAt > (activeSession?.verifiedAt || 0)) {
        activeSession.verifiedAt = loaded.session.verifiedAt;
      }
      lastValidationErrorCode = null;
      return;
    }
    if (activeSource === "stored") {
      activeSession = null;
      activeSource = null;
    }
    restoredSession = null;
    if (loaded.invalid) {
      lastValidationErrorCode = "INVALID_STORED_SESSION";
    } else if (lastValidationErrorCode !== "AUTH_REQUIRED") {
      lastValidationErrorCode = null;
    }
  }

  let initialLoadPromise;
  try {
    const loaded = store.load();
    if (loaded && typeof loaded.then === "function") {
      initialLoadPromise = loaded.then(applyLoadedSession).catch((error) => {
        lastValidationErrorCode = error.code || "SESSION_STORE_READ_FAILED";
      });
    } else {
      applyLoadedSession(loaded);
      initialLoadPromise = Promise.resolve();
    }
  } catch (error) {
    lastValidationErrorCode = error.code || "SESSION_STORE_READ_FAILED";
    initialLoadPromise = Promise.resolve();
  }

  function hasActiveSession() {
    return Boolean(activeSession);
  }

  function hasRestoredSession() {
    return Boolean(restoredSession);
  }

  function getLastValidationErrorCode() {
    return lastValidationErrorCode;
  }

  function setConfiguredSession(session) {
    if (requireStoredSession) {
      const error = new Error("Configured sessions are disabled for this runtime");
      error.code = "CONFIGURED_SESSION_DISABLED";
      throw error;
    }
    const normalized = normalizeSession(session);
    if (!normalized) throw new TypeError("Configured JCTSL session is invalid");
    activeSession = { ...session, ...normalized };
    activeSource = "configured";
    restoredSession = null;
    lastValidationErrorCode = null;
    hasLoggedOut = false;
  }

  function saveVerifiedSession(session) {
    const normalized = normalizeSession(session);
    if (!normalized) throw new TypeError("Verified JCTSL session is invalid");
    if (!normalized.verifiedAt) normalized.verifiedAt = Date.now();
    const saved = store.save(normalized);
    const activate = () => {
      activeSession = { ...session, ...normalized };
      activeSource = "stored";
      restoredSession = null;
      lastValidationErrorCode = null;
      hasLoggedOut = false;
    };
    if (saved && typeof saved.then === "function") return saved.then(activate);
    activate();
  }

  function logout() {
    hasLoggedOut = true;
    const cleared = store.clear();
    const finish = () => {
      activeSession = null;
      activeSource = null;
      restoredSession = null;
      lastValidationErrorCode = null;
    };
    if (cleared && typeof cleared.then === "function") return cleared.then(finish);
    finish();
  }

  function reset() {
    activeSession = null;
    activeSource = null;
    restoredSession = null;
    lastValidationErrorCode = null;
    hasLoggedOut = false;
  }

  function invalidate() {
    return invalidateIfCurrent(activeSession);
  }

  async function invalidateIfCurrent(value) {
    const expected = normalizeSession(value);
    if (!expected) return false;
    const activeMatches = sameSession(activeSession, expected);
    if (activeMatches) {
      activeSession = null;
      activeSource = null;
    }
    if (sameSession(restoredSession, expected)) restoredSession = null;
    lastValidationErrorCode = "AUTH_REQUIRED";

    if (typeof store.setCooldown === "function" && expected.authToken) {
      await store.setCooldown(hashToken(expected.authToken), COOLDOWN_TTL_SECONDS);
    }

    let cleared = false;
    if (typeof store.clearIfMatch === "function") {
      cleared = await store.clearIfMatch(expected);
    } else if (activeMatches) {
      await store.clear();
      cleared = true;
    }
    return cleared;
  }

  async function refreshFromStore() {
    await initialLoadPromise;
    if (!store.refreshOnRead) return;
    const loaded = await store.load();
    applyLoadedSession(loaded);
  }

  async function ensureRestoredSession() {
    const now = Date.now();

    // 1. FAST PATH: If activeSession is present and recently verified within 10 minutes (or explicitly configured), trust it
    if (activeSession && (activeSource === "configured" || isRecentlyVerified(activeSession, now))) {
      return { success: true };
    }

    // 2. SLOW PATH: Synchronize from store on cold start or when activeSession is missing/stale
    try {
      await refreshFromStore();
    } catch (error) {
      lastValidationErrorCode = error.code || "SESSION_STORE_READ_FAILED";
      return { success: false, errorCode: lastValidationErrorCode };
    }

    // 3. If restoredSession was loaded from store and is recently verified, activate immediately
    if (restoredSession && isRecentlyVerified(restoredSession, now)) {
      activeSession = restoredSession;
      activeSource = "stored";
      restoredSession = null;
      lastValidationErrorCode = null;
      return { success: true };
    }

    // Determine candidate to verify
    let candidate = restoredSession;
    let candidateSource = "stored";

    if (!candidate) {
      if (!hasLoggedOut && typeof getConfiguredSession === "function") {
        const configured = getConfiguredSession();
        const confCandidate = normalizeSession(configured);
        if (confCandidate) {
          candidate = confCandidate;
          candidateSource = "configured";
        }
      }
    }

    if (!candidate) {
      return {
        success: false,
        errorCode: lastValidationErrorCode || "AUTH_REQUIRED",
      };
    }

    // Cooldown check: if token was confirmed expired recently, avoid hammering upstream
    const tokenHashKey = hashToken(candidate.authToken);
    if (typeof store.isCooldown === "function") {
      try {
        const inCooldown = await store.isCooldown(tokenHashKey);
        if (inCooldown) {
          lastValidationErrorCode = "AUTH_REQUIRED";
          return { success: false, errorCode: "AUTH_REQUIRED" };
        }
      } catch (_) {}
    }

    if (validationPromise) return validationPromise;

    validationPromise = (async () => {
      let lockId = null;
      let hasLock = false;

      if (typeof store.acquireLock === "function") {
        try {
          lockId = await store.acquireLock("jbl:jctsl:verify_lock", 20);
        } catch (error) {
          // Redis network or HTTP failure: fail closed, NEVER verify upstream without state coordination
          lastValidationErrorCode = error.code || "SESSION_STORE_LOCK_FAILED";
          return { success: false, errorCode: lastValidationErrorCode };
        }

        if (lockId) {
          hasLock = true;
        } else {
          // Lock contention: another instance is currently verifying.
          // Poll safely up to 2.5s (250ms interval) to allow the holding instance to finish
          const maxWaitMs = 2500;
          const pollIntervalMs = 250;
          const start = Date.now();
          while (Date.now() - start < maxWaitMs) {
            await new Promise((r) => setTimeout(r, pollIntervalMs));
            try {
              const reloaded = await store.load();
              if (reloaded?.session && isRecentlyVerified(reloaded.session, Date.now())) {
                activeSession = reloaded.session;
                activeSource = "stored";
                restoredSession = null;
                lastValidationErrorCode = null;
                return { success: true };
              }
            } catch (_) {}

            // Try to acquire the lock if the other instance finished or lock expired
            try {
              lockId = await store.acquireLock("jbl:jctsl:verify_lock", 20);
              if (lockId) {
                hasLock = true;
                break;
              }
            } catch (err) {
              lastValidationErrorCode = err.code || "SESSION_STORE_LOCK_FAILED";
              return { success: false, errorCode: lastValidationErrorCode };
            }
          }

          if (!hasLock) {
            // Lock remains held or unverified after waiting.
            // Do NOT permit uncoordinated verification without lock!
            lastValidationErrorCode = "SESSION_VALIDATION_BUSY";
            return { success: false, errorCode: "SESSION_VALIDATION_BUSY" };
          }
        }
      }

      try {
        let result;
        try {
          result = await verifySession(candidate);
        } catch (error) {
          result = {
            success: false,
            errorCode: /^[A-Z0-9_:-]{1,64}$/i.test(error?.code || "")
              ? error.code
              : "SESSION_VALIDATION_FAILED",
          };
        }

        if (result?.success) {
          const verifiedAt = result.verifiedAt || Date.now();
          const verifiedCandidate = {
            ...candidate,
            verifiedAt,
          };

          let savedOk = true;
          try {
            const saveRes = await store.save(verifiedCandidate);
            savedOk = saveRes !== false;
          } catch (error) {
            lastValidationErrorCode = error.code || "SESSION_STORE_WRITE_FAILED";
            return { success: false, errorCode: lastValidationErrorCode };
          }

          // If CAS rejected the write because a newer session already exists in Redis:
          if (!savedOk) {
            try {
              const latest = await store.load();
              if (latest?.session && isRecentlyVerified(latest.session, Date.now())) {
                activeSession = latest.session;
                activeSource = "stored";
                restoredSession = null;
                lastValidationErrorCode = null;
                return { success: true };
              }
            } catch (_) {}
          }

          if (candidateSource === "configured") {
            const configured = typeof getConfiguredSession === "function" ? getConfiguredSession() : null;
            activeSession = { ...configured, ...verifiedCandidate };
          } else {
            activeSession = verifiedCandidate;
          }
          activeSource = "stored";
          restoredSession = null;
          lastValidationErrorCode = null;
          return { success: true };
        }

        if (result?.rejected) {
          restoredSession = null;
          lastValidationErrorCode = "AUTH_REQUIRED";

          if (typeof store.setCooldown === "function") {
            try {
              await store.setCooldown(tokenHashKey, COOLDOWN_TTL_SECONDS);
            } catch (_) {}
          }

          try {
            if (typeof store.clearIfMatch === "function") {
              await store.clearIfMatch(candidate);
            } else {
              await store.clear();
            }
          } catch (error) {
            return {
              success: false,
              errorCode: "AUTH_REQUIRED",
              persistenceErrorCode: error.code || "SESSION_STORE_CLEAR_FAILED",
            };
          }

          // Fallback to configured session only if it is a DIFFERENT token and not in cooldown
          if (!hasLoggedOut && candidateSource === "stored" && typeof getConfiguredSession === "function") {
            const configured = getConfiguredSession();
            const confCandidate = normalizeSession(configured);
            if (confCandidate && !sameSession(confCandidate, candidate)) {
              const confHash = hashToken(confCandidate.authToken);
              const confCooldown = typeof store.isCooldown === "function" ? await store.isCooldown(confHash) : false;
              if (!confCooldown) {
                let confResult;
                try {
                  confResult = await verifySession(confCandidate);
                } catch (error) {
                  confResult = {
                    success: false,
                    errorCode: /^[A-Z0-9_:-]{1,64}$/i.test(error?.code || "")
                      ? error.code
                      : "SESSION_VALIDATION_FAILED",
                  };
                }
                if (confResult?.success) {
                  const verifiedConf = {
                    ...configured,
                    ...confCandidate,
                    verifiedAt: confResult.verifiedAt || Date.now(),
                  };
                  try {
                    await store.save(verifiedConf);
                  } catch (error) {
                    lastValidationErrorCode = error.code || "SESSION_STORE_WRITE_FAILED";
                    return { success: false, errorCode: lastValidationErrorCode };
                  }
                  activeSession = verifiedConf;
                  activeSource = "stored";
                  lastValidationErrorCode = null;
                  return { success: true };
                } else if (confResult?.rejected) {
                  if (typeof store.setCooldown === "function") {
                    try {
                      await store.setCooldown(confHash, COOLDOWN_TTL_SECONDS);
                    } catch (_) {}
                  }
                }
              }
            }
          }

          return { success: false, errorCode: "AUTH_REQUIRED" };
        }

        lastValidationErrorCode = result?.errorCode || "SESSION_VALIDATION_FAILED";
        return { success: false, errorCode: lastValidationErrorCode };
      } finally {
        if (lockId && typeof store.releaseLock === "function") {
          try {
            await store.releaseLock("jbl:jctsl:verify_lock", lockId);
          } catch (_) {}
        }
      }
    })().finally(() => {
      validationPromise = null;
    });

    return validationPromise;
  }

  function isStoreReachable() {
    return typeof store.isReachable === "function" ? store.isReachable() : true;
  }

  function getStoreState() {
    return typeof store.getStoreState === "function"
      ? store.getStoreState()
      : { reachable: true, lastCheckedAt: null, lastErrorCode: null };
  }

  return {
    ensureRestoredSession,
    getActiveSession,
    getActiveSource,
    getLastValidationErrorCode,
    getStoreState,
    hasActiveSession,
    hasRestoredSession,
    invalidate,
    invalidateIfCurrent,
    isStoreReachable,
    logout,
    reset,
    saveVerifiedSession,
    setConfiguredSession,
  };
}

module.exports = {
  createRedisSessionStore,
  createSessionManager,
  createSessionStore,
  createSessionStoreForRuntime,
  normalizeSession,
};
