// src/pages/AttendanceLogs.js
import React, { useEffect, useMemo, useState } from "react";
import Sidebar from "../components/Sidebar";
import { db } from "../firebase/firebaseConfig";
import {
  collection,
  onSnapshot,
  query,
  doc,
  getDoc,
  getDocs,
  where,
  limit,
} from "firebase/firestore";

export default function AttendanceLogs() {
  const [logs, setLogs] = useState([]);
  const [filtered, setFiltered] = useState([]);

  const [events, setEvents] = useState([]);
  const [currentEvent, setCurrentEvent] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [ready, setReady] = useState(false);

  /* -----------------------------------------------------
     LOAD EVENTS + AUTO-SELECT CURRENT EVENT
  ----------------------------------------------------- */
  useEffect(() => {
    async function loadEvents() {
      const snap = await getDocs(collection(db, "events"));
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      setEvents(list);
    }
    loadEvents();

    const qRef = query(
      collection(db, "events"),
      where("isCurrent", "==", true),
      limit(1)
    );

    const unsub = onSnapshot(qRef, (snap) => {
      if (!snap.empty) {
        const d = snap.docs[0];
        const ce = { id: d.id, title: d.data().title };
        setCurrentEvent(ce);
        setSelectedEvent(ce.id);
      } else {
        setSelectedEvent("All");
      }

      setReady(true);
    });

    return () => unsub();
  }, []);

  /* -----------------------------------------------------
     LOAD ATTENDANCE LOGS (LIVE) + DEDUPLICATE
     - STAYS LIVE via onSnapshot
     - Sort by timestamp DESC
     - Keep up to 2 logs per (user, event, date):
       • 1 latest VALIDATED
       • 1 latest INVALIDATED / ABSENT
  ----------------------------------------------------- */
  useEffect(() => {
    if (!ready || selectedEvent == null) return;

    let qRef = null;

    if (selectedEvent === "All") {
      qRef = query(collection(db, "attendanceLogs"));
    } else {
      qRef = query(
        collection(db, "attendanceLogs"),
        where("eventId", "==", selectedEvent)
      );
    }

    const unsub = onSnapshot(qRef, async (snap) => {
      const list = await Promise.all(
        snap.docs.map(async (d) => {
          const data = d.data();

          let studentID = data.studentID || "—";
          let studentName = data.studentName || "—";

          if (data.userId) {
            try {
              const ref = doc(db, "users", data.userId);
              const userDoc = await getDoc(ref);
              if (userDoc.exists()) {
                const ud = userDoc.data();
                studentID = ud.idNumber || ud.studentID || studentID;
                studentName =
                  ud.displayName ??
                  `${ud.firstName ?? ""} ${ud.surname ?? ""}`.trim() ??
                  ud.fullName ??
                  "User";
              }
            } catch {
              // ignore user lookup errors
            }
          }

          return { id: d.id, ...data, studentID, studentName };
        })
      );

      // Sort newest → oldest
      const sorted = list.slice().sort((a, b) => {
        const ta = a.timestamp?.seconds
          ? a.timestamp.seconds
          : a.timestamp instanceof Date
          ? a.timestamp.getTime() / 1000
          : 0;
        const tb = b.timestamp?.seconds
          ? b.timestamp.seconds
          : b.timestamp instanceof Date
          ? b.timestamp.getTime() / 1000
          : 0;
        return tb - ta;
      });

      // 🔹 DEDUPLICATE:
      // keep at most 2 rows per (user, event, date):
      //   - one group "validated"
      //   - one group "invalidated"
      const seen = new Set();
      const unique = [];

      for (const log of sorted) {
        // build dateKey from timestamp (YYYY-MM-DD)
        let dateKey = "no_date";
        if (log.timestamp) {
          const dateObj = log.timestamp?.seconds
            ? new Date(log.timestamp.seconds * 1000)
            : log.timestamp instanceof Date
            ? log.timestamp
            : new Date(log.timestamp);
          if (!isNaN(dateObj.getTime())) {
            dateKey = dateObj.toISOString().split("T")[0];
          }
        }

        const userKey = log.userId || log.studentID || "no_user";
        const eventKey = log.eventId || "no_event";

        const statusRaw = (log.status || "").toLowerCase();
        const statusGroup =
          statusRaw === "validated" ? "validated" : "invalidated";

        // key is now per (user, event, date, statusGroup)
        const key = `${userKey}_${eventKey}_${dateKey}_${statusGroup}`;

        if (!seen.has(key)) {
          seen.add(key);
          unique.push(log); // first one is the latest because we sorted DESC
        }
      }

      setLogs(unique);
    });

    return () => unsub();
  }, [ready, selectedEvent]);

  /* -----------------------------------------------------
     FORMAT DATE (PH TIME)
  ----------------------------------------------------- */
  const fmtDate = (ts) => {
    if (!ts) return "—";
    const date = ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts);
    try {
      return new Intl.DateTimeFormat("en-PH", {
        month: "long",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Manila",
      }).format(date);
    } catch {
      return date.toLocaleString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      });
    }
  };

  /* -----------------------------------------------------
     ABSENT LOGIC (for COUNTS ONLY)
  ----------------------------------------------------- */
  const isAbsentForCounts = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    if (status === "late" || reason === "late") return true;
    if (status === "system_invalidated") return true;
    if (reason === "outside_timeout") return true;
    if (status === "absent") return true;
    if (!status && reason === "no_record") return true;

    return false;
  };

  /* -----------------------------------------------------
     STATUS & REASON LABEL HELPERS
  ----------------------------------------------------- */

  // STATUS badge (only "Validated" or "Invalidated")
  const getStatusLabel = (log) => {
    const status = (log.status || "").toLowerCase();
    if (status === "validated") return "Validated";
    return "Invalidated";
  };

  // ⭐ FINAL VERSION: reason-based mapping (more robust)
  const getReasonLabel = (log) => {
    const statusRaw = (log.status ?? "").toString().toLowerCase();
    const reasonRaw = (log.reason ?? "").toString().toLowerCase().trim();
    // Canonical: remove extra spaces, turn to snake-ish
    const reason = reasonRaw.replace(/\s+/g, "_");

    // VALIDATED → always inside
    if (statusRaw === "validated") return "Inside Event";

    // 🔹 MAINLY RELY ON `reason` (DON'T OVERRIDE)
    if (reason === "late") return "Late (ABSENT)";
    if (reason === "outside_venue") return "Outside Event";

    // 👉 SPECIAL CASE: AWAY FOR TOO LONG
    if (
      reason === "outside_timeout" ||
      reason.includes("outside_timeout") ||
      (reasonRaw.includes("away") && reasonRaw.includes("long"))
    ) {
      return "Away for too long (ABSENT)";
    }

    if (reason === "connection_lost_temp") return "Connection Lost";

    if (
      reason === "connection_lost" ||
      reason === "offline_timeout" ||
      reason.includes("connection_lost")
    ) {
      return "Connection Lost (ABSENT)";
    }

    if (reason === "no_record") {
      if (statusRaw === "absent") return "Did not join event";
      return "No attendance record";
    }

    // If reason is empty but status still says something important:
    if (statusRaw === "late") return "Late (ABSENT)";
    if (statusRaw === "system_invalidated")
      return "Connection Lost (ABSENT)";
    if (statusRaw === "absent") return "Absent";

    // 🛟 SAFETY: if it's INVALIDATED with no reason, still show something
    if (statusRaw === "invalidated" && !reasonRaw) {
      return "Away for too long (ABSENT)";
    }

    // If counts treat as absent but we don't know why:
    if (isAbsentForCounts(log)) return "Absent";

    // Fallback: no info
    return "—";
  };

  /* -----------------------------------------------------
     FILTERING (search + status)
  ----------------------------------------------------- */
  useEffect(() => {
    let results = logs;
    const term = search.toLowerCase();

    if (term) {
      results = results.filter(
        (l) =>
          (l.studentID || "—").toLowerCase().includes(term) ||
          (l.studentName || "—").toLowerCase().includes(term) ||
          (l.email || "—").toLowerCase().includes(term)
      );
    }

    if (statusFilter === "Validated") {
      results = results.filter(
        (l) => (l.status || "").toLowerCase() === "validated"
      );
    } else if (statusFilter === "Invalidated") {
      results = results.filter(
        (l) => (l.status || "").toLowerCase() !== "validated"
      );
    }

    setFiltered(results);
  }, [logs, search, statusFilter]);

  /* -----------------------------------------------------
     SUMMARY COUNTS
  ----------------------------------------------------- */
  const counts = useMemo(() => {
    const validatedCount = logs.filter(
      (l) => (l.status || "").toLowerCase() === "validated"
    ).length;

    const invalidOrAbsent = logs.length - validatedCount;

    return {
      total: logs.length,
      validated: validatedCount,
      invalid: invalidOrAbsent,
    };
  }, [logs]);

  /* -----------------------------------------------------
     CSV EXPORT (with Status Reason)
  ----------------------------------------------------- */
  const downloadCSV = () => {
    if (filtered.length === 0) return;

    const headers =
      selectedEvent === "All"
        ? [
            "Event",
            "Student ID",
            "Student Name",
            "Email",
            "Date",
            "Status",
            "Status Reason",
          ]
        : [
            "Student ID",
            "Student Name",
            "Email",
            "Date",
            "Status",
            "Status Reason",
          ];

    const rows = filtered.map((log) => {
      const eventTitle =
        events.find((e) => e.id === log.eventId)?.title || "—";

      const formatted = [
        log.studentID,
        log.studentName,
        log.email || "—",
        fmtDate(log.timestamp),
        getStatusLabel(log),
        getReasonLabel(log),
      ];

      return selectedEvent === "All" ? [eventTitle, ...formatted] : formatted;
    });

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

    const eventName =
      selectedEvent === "All"
        ? "All_Events"
        : events.find((e) => e.id === selectedEvent)?.title || "Event";

    const filename = `AttendanceReport_${eventName}_${new Date()
      .toISOString()
      .split("T")[0]}.csv`;

    const link = document.createElement("a");
    link.setAttribute("href", encodeURI(csvContent));
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  /* -----------------------------------------------------
     EVENT DROPDOWN OPTIONS
  ----------------------------------------------------- */
  const eventOptions = [];

  if (currentEvent) {
    eventOptions.push({
      id: currentEvent.id,
      title: `⭐・${currentEvent.title}`,
      isCurrent: true,
    });
  }

  eventOptions.push({ id: "All", title: "All Events" });

  events.forEach((ev) => {
    if (!currentEvent || ev.id !== currentEvent.id) {
      eventOptions.push({ id: ev.id, title: ev.title });
    }
  });

  /* -----------------------------------------------------
     UI
  ----------------------------------------------------- */
  if (!ready) {
    return (
      <div className="flex h-screen items-center justify-center text-gray-600">
        Loading attendance logs...
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-gray-100 font-poppins">
      <Sidebar />

      <div className="flex-1 p-10 overflow-y-auto">
        {/* HEADER */}
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-3xl font-semibold text-gray-800">
            Attendance Logs
          </h1>

          <div className="text-right text-sm text-gray-600">
            <div>
              Total: <span className="font-semibold">{counts.total}</span>
            </div>
            <div className="text-green-600">
              Validated: {counts.validated}
            </div>
            <div className="text-red-600">
              Invalidated / Absent: {counts.invalid}
            </div>
          </div>
        </div>

        {/* FILTERS + CSV BUTTON */}
        <div className="flex flex-col md:flex-row md:items-center gap-4 mb-6">
          <select
            value={selectedEvent}
            onChange={(e) => setSelectedEvent(e.target.value)}
            className="px-4 py-3 rounded-lg border bg-white shadow-sm"
          >
            {eventOptions.map((ev) => (
              <option
                key={ev.id}
                value={ev.id}
                style={ev.isCurrent ? { fontWeight: "bold" } : {}}
              >
                {ev.title}
              </option>
            ))}
          </select>

          <input
            type="text"
            placeholder="Search Student ID, Name, or Email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 px-4 py-3 rounded-lg border shadow-sm"
          />

          <button
            onClick={downloadCSV}
            className="px-5 py-3 bg-yellow-400 hover:bg-yellow-500 text-white rounded-lg shadow font-semibold transition"
          >
            ⬇ Download CSV
          </button>
        </div>

        {/* STATUS FILTER BUTTONS */}
        <div className="flex space-x-3 mb-6">
          {["All", "Validated", "Invalidated"].map((type) => (
            <button
              key={type}
              onClick={() => setStatusFilter(type)}
              className={`px-5 py-2 rounded-lg font-medium border transition ${
                statusFilter === type
                  ? "bg-yellow-400 text-white border-yellow-400"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
              }`}
            >
              {type}
            </button>
          ))}
        </div>

        {/* TABLE */}
        <div className="bg-white rounded-xl shadow overflow-hidden">
          <table className="min-w-full table-auto">
            <thead className="bg-gray-50 text-gray-700 text-sm font-semibold">
              <tr>
                {selectedEvent === "All" && (
                  <th className="px-6 py-3 text-left">Event</th>
                )}
                <th className="px-6 py-3 text-left">Student ID</th>
                <th className="px-6 py-3 text-left">Student Name</th>
                <th className="px-6 py-3 text-left">Email</th>
                <th className="px-6 py-3 text-left">Date</th>
                <th className="px-6 py-3 text-left">Status</th>
                <th className="px-6 py-3 text-left">Status Reason</th>
              </tr>
            </thead>

            <tbody>
              {filtered.length > 0 ? (
                filtered.map((log) => {
                  const statusLower = (log.status || "").toLowerCase();

                  const badgeClass =
                    statusLower === "validated"
                      ? "bg-green-100 text-green-700"
                      : "bg-red-100 text-red-700";

                  return (
                    <tr key={log.id} className="border-t hover:bg-gray-50">
                      {selectedEvent === "All" && (
                        <td className="px-6 py-3">
                          {events.find((e) => e.id === log.eventId)?.title ||
                            "—"}
                        </td>
                      )}

                      <td className="px-6 py-3">{log.studentID}</td>
                      <td className="px-6 py-3">{log.studentName}</td>
                      <td className="px-6 py-3">{log.email || "—"}</td>
                      <td className="px-6 py-3">
                        {fmtDate(log.timestamp)}
                      </td>

                      <td className="px-6 py-3">
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-semibold ${badgeClass}`}
                        >
                          {getStatusLabel(log)}
                        </span>
                      </td>

                      <td className="px-6 py-3 text-sm text-gray-700">
                        {getReasonLabel(log)}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td
                    colSpan={selectedEvent === "All" ? 7 : 6}
                    className="px-6 py-10 text-center text-gray-500 italic"
                  >
                    No attendance logs found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-gray-400 mt-4">
          * This table shows each student's latest validated and invalidated
          records per event and date. Detailed behavior like Late, Outside Event
          (Away for too long), or Connection Lost is explained under{" "}
          <span className="font-semibold">Status Reason</span>.
        </p>
      </div>
    </div>
  );
}
