// functions/index.js
// FINAL — DEMO SAFE WATCHDOG (HUMAN-READABLE LOGS)

const { onSchedule } = require("firebase-functions/v2/scheduler");
const admin = require("firebase-admin");

admin.initializeApp();

exports.heartbeatWatchdog = onSchedule(
  {
    schedule: "every 1 minutes",
    timeZone: "Asia/Manila",
  },
  async () => {
    const db = admin.firestore();
    const now = Date.now();

    // ⏱ DEMO SAFE TIMEOUT
    // Must be GREATER than scheduler interval
    const HEARTBEAT_TIMEOUT_MS = 90 * 1000;

    console.log("=================================================");
    console.log("🕒 WATCHDOG TICK");
    console.log("   Time:", new Date(now).toLocaleString("en-PH"));
    console.log("   Timeout:", HEARTBEAT_TIMEOUT_MS / 1000, "seconds");
    console.log("=================================================");

    const snapshot = await db.collection("heartbeats").get();
    console.log(
      `📡 Found ${snapshot.size} heartbeat(s) in Firestore`
    );

    for (const hbSnap of snapshot.docs) {
      const hb = hbSnap.data();

      console.log("-------------------------------------------------");
      console.log("👤 Checking heartbeat:");
      console.log("   Doc ID :", hbSnap.id);

      if (!hb.lastPing || typeof hb.lastPing.toMillis !== "function") {
        console.log("   ❌ lastPing missing or invalid → SKIPPED");
        continue;
      }

      const lastPingMs = hb.lastPing.toMillis();
      const ageMs = now - lastPingMs;

      console.log("   User ID :", hb.userId);
      console.log("   Event ID:", hb.eventId);
      console.log(
        "   Last Ping:",
        new Date(lastPingMs).toLocaleString("en-PH")
      );
      console.log("   Age     :", Math.floor(ageMs / 1000), "seconds");

      // 🟢 Heartbeat still alive
      if (ageMs < HEARTBEAT_TIMEOUT_MS) {
        console.log("   ✅ Heartbeat is ALIVE → no action");
        continue;
      }

      // 🔴 Heartbeat DEAD → review needed
      console.log("   ⚠️ Heartbeat TIMEOUT");
      console.log("   📝 Action: CHECK / CREATE REVIEW");

      const { userId, eventId } = hb;

      if (!userId || !eventId) {
        console.log("   ❌ Missing userId or eventId → SKIPPED");
        continue;
      }

      const logId = `${userId}_${eventId}_last_seen`;
      const logRef = db.collection("attendanceLogs").doc(logId);

      const existing = await logRef.get();
      if (existing.exists) {
        console.log("   🟡 Review ALREADY EXISTS");
        console.log("      → No duplicate created");
        continue;
      }

      // ✍️ CREATE REVIEW
      await logRef.set({
        userId,
        eventId,
        status: "validated",     // 🔒 stays validated
        reason: "last_seen",     // 👀 FOR REVIEW
        lastSeenAt: hb.lastPing,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
      });

      console.log("   ✅ REVIEW CREATED SUCCESSFULLY");
      console.log("      Collection : attendanceLogs");
      console.log("      Document ID:", logId);
      console.log("      Status     : validated");
      console.log("      Reason     : last_seen");
    }

    console.log("=================================================");
    console.log("🏁 WATCHDOG RUN COMPLETE");
    console.log("=================================================");

    return null;
  }
);
