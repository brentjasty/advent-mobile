// src/pages/EditEvent.js
import React, { useEffect, useState } from "react";
import { db } from "../firebase/firebaseConfig";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { useParams, useNavigate } from "react-router-dom";
import Sidebar from "../components/Sidebar";

// ⭐ Map imports
import {
  MapContainer,
  TileLayer,
  Marker,
  Circle,
  useMapEvents,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";

// Fix default marker icon issue in Leaflet + React
try {
  // guard so it doesn't crash if already deleted in another file
  // (React will import this module multiple times)
  // eslint-disable-next-line no-underscore-dangle
  if (L.Icon.Default.prototype._getIconUrl) {
    delete L.Icon.Default.prototype._getIconUrl;
  }
} catch (e) {}

L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
});

// ⭐ Default center (USTP CDO sample coords)
const DEFAULT_CENTER = {
  lat: 8.485844,
  lng: 124.656681,
};

/* -----------------------------------------
   Map click handler: lets user pick location
------------------------------------------ */
function LocationPicker({ onSelect }) {
  useMapEvents({
    click(e) {
      onSelect({
        lat: e.latlng.lat,
        lng: e.latlng.lng,
      });
    },
  });
  return null;
}

function EditEvent() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [radius, setRadius] = useState("50");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [description, setDescription] = useState("");

  // 🕒 Thresholds (minutes) – same as AddEvent
  const [lateThreshold, setLateThreshold] = useState("10");
  const [invalidationThreshold, setInvalidationThreshold] = useState("5");
  const [systemThreshold, setSystemThreshold] = useState("3");

  const [notification, setNotification] = useState(null);

  // Map marker position (for editing)
  const [mapPosition, setMapPosition] = useState(DEFAULT_CENTER);

  const showNotification = (message, type = "success") => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 3000);
  };

  // Whenever mapPosition changes → sync to lat/long text fields
  useEffect(() => {
    if (mapPosition?.lat && mapPosition?.lng) {
      setLatitude(mapPosition.lat.toFixed(6));
      setLongitude(mapPosition.lng.toFixed(6));
    }
  }, [mapPosition]);

  /* Fetch event data */
  useEffect(() => {
    const fetchEvent = async () => {
      try {
        const ref = doc(db, "events", id);
        const snap = await getDoc(ref);

        if (!snap.exists()) {
          showNotification("Event not found.", "error");
          navigate("/admin/manage-events");
          return;
        }

        const data = snap.data();

        setTitle(data.title || "");
        setLocation(data.location || "");
        setRadius(
          data.radius != null ? data.radius.toString() : "50"
        );
        setDate(data.date || "");
        setDescription(data.description || "");

        // ⚙️ Thresholds (if old events don't have them, use defaults)
        setLateThreshold(
          typeof data.lateThresholdMinutes === "number"
            ? data.lateThresholdMinutes.toString()
            : "10"
        );
        setInvalidationThreshold(
          typeof data.invalidationThresholdMinutes === "number"
            ? data.invalidationThresholdMinutes.toString()
            : "5"
        );
        setSystemThreshold(
          typeof data.systemThresholdMinutes === "number"
            ? data.systemThresholdMinutes.toString()
            : "3"
        );

        // Load map + lat/lng from existing event (fallback to default center)
        const lat =
          typeof data.latitude === "number"
            ? data.latitude
            : DEFAULT_CENTER.lat;
        const lng =
          typeof data.longitude === "number"
            ? data.longitude
            : DEFAULT_CENTER.lng;

        setMapPosition({ lat, lng });
        setLatitude(lat.toFixed(6));
        setLongitude(lng.toFixed(6));

        if (data.startAt) {
          const d = new Date(data.startAt);
          const hrs = d.getHours().toString().padStart(2, "0");
          const mins = d.getMinutes().toString().padStart(2, "0");
          setStartTime(`${hrs}:${mins}`);
        }

        if (data.endAt) {
          const d = new Date(data.endAt);
          const hrs = d.getHours().toString().padStart(2, "0");
          const mins = d.getMinutes().toString().padStart(2, "0");
          setEndTime(`${hrs}:${mins}`);
        }
      } catch (error) {
        console.error(error);
        showNotification("Failed to fetch event data.", "error");
      }
    };

    fetchEvent();
  }, [id, navigate]);

  /* Update event */
  const handleUpdateEvent = async (e) => {
    e.preventDefault();

    // Basic numeric validation for thresholds
    const lateNum = Number(lateThreshold);
    const invalidationNum = Number(invalidationThreshold);
    const systemNum = Number(systemThreshold);

    if (
      !title ||
      !location ||
      !latitude ||
      !longitude ||
      !radius ||
      !date ||
      !startTime ||
      !endTime ||
      !lateThreshold ||
      !invalidationThreshold ||
      !systemThreshold
    ) {
      showNotification(
        "Please fill in all required fields, thresholds, and set a location on the map.",
        "error"
      );
      return;
    }

    if (
      isNaN(lateNum) ||
      isNaN(invalidationNum) ||
      isNaN(systemNum) ||
      lateNum <= 0 ||
      invalidationNum <= 0 ||
      systemNum <= 0
    ) {
      showNotification(
        "Please enter valid positive numbers (minutes) for all thresholds.",
        "error"
      );
      return;
    }

    try {
      const startAt = new Date(`${date}T${startTime}:00`);
      const endAt = new Date(`${date}T${endTime}:00`);

      await updateDoc(doc(db, "events", id), {
        title,
        location,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        radius: parseFloat(radius),
        date,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        description,

        // 🕒 Thresholds in minutes (numbers) – same fields as AddEvent
        lateThresholdMinutes: lateNum,
        invalidationThresholdMinutes: invalidationNum,
        systemThresholdMinutes: systemNum,
      });

      showNotification("Event updated successfully!");

      setTimeout(() => navigate("/admin/manage-events"), 1200);
    } catch (error) {
      console.error(error);
      showNotification("Failed to update event.", "error");
    }
  };

  // Parsed radius for map circle
  const numericRadius = Number(radius) || 0;

  return (
    <div className="flex min-h-screen bg-gray-50 font-poppins">
      {/* Sidebar fixed on the left */}
      <Sidebar />

      {/* Right content scrolls */}
      <div className="flex-1 overflow-y-auto relative">
        {/* Toast notification */}
        {notification && (
          <div
            className={`fixed top-6 right-6 px-5 py-3 rounded-lg shadow-lg text-sm font-medium z-[9999]
            ${
              notification.type === "error"
                ? "bg-red-500 text-white"
                : "bg-gray-900 text-white"
            }`}
          >
            {notification.message}
          </div>
        )}

        <div className="max-w-6xl mx-auto px-4 md:px-6 lg:px-8 py-6 md:py-8">
          <div className="bg-white rounded-xl shadow-lg p-5 md:p-7 lg:p-8 border border-gray-200">
            <h2 className="text-2xl md:text-3xl font-semibold text-gray-800 mb-6 text-center">
              Edit Event
            </h2>

            <form onSubmit={handleUpdateEvent} className="space-y-6">
              {/* TITLE (full width) */}
              <div>
                <label className="block text-sm text-gray-600 mb-1">
                  Event Title
                </label>
                <input
                  type="text"
                  value={title}
                  placeholder="Enter event title"
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full p-3 border border-gray-300 rounded-md"
                  required
                />
              </div>

              {/* 2-column layout */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                {/* LEFT COLUMN */}
                <div className="space-y-4">
                  {/* LOCATION NAME */}
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">
                      Event Location (Name)
                    </label>
                    <input
                      type="text"
                      value={location}
                      placeholder="USTP SITE Building, Gym, etc."
                      onChange={(e) => setLocation(e.target.value)}
                      className="w-full p-3 border border-gray-300 rounded-md"
                      required
                    />
                  </div>

                  {/* MAP PICKER + RADIUS LEGEND */}
                  <div>
                    <label className="block text-sm text-gray-600 mb-2">
                      Pin Location on Map (click to update latitude & longitude)
                    </label>

                    <div className="relative rounded-lg border border-gray-300 overflow-hidden">
                      {/* Overlay badge showing radius value */}
                      <div className="absolute z-[500] top-2 left-2 bg-white/90 text-gray-800 text-xs md:text-sm px-3 py-1 rounded-md shadow">
                        Radius:{" "}
                        <span className="font-semibold">{numericRadius}</span>{" "}
                        m
                      </div>

                      <MapContainer
                        center={mapPosition}
                        zoom={17}
                        style={{
                          width: "100%",
                          height: "clamp(220px, 32vh, 340px)",
                        }}
                      >
                        <TileLayer
                          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                        />

                        {/* Click handler */}
                        <LocationPicker onSelect={setMapPosition} />

                        {/* Marker at selected position */}
                        <Marker position={mapPosition} />

                        {/* Blue circle = geofenced attendance area */}
                        {numericRadius > 0 && (
                          <Circle
                            center={mapPosition}
                            radius={numericRadius}
                            pathOptions={{
                              color: "#2563eb",
                              fillColor: "#3b82f6",
                              fillOpacity: 0.18,
                            }}
                          />
                        )}
                      </MapContainer>
                    </div>

                    <p className="text-xs text-gray-500 mt-2">
                      The blue circle shows the geofenced attendance area.
                      Students inside this circle (within the set radius in
                      meters) will be marked as <strong>present</strong> in
                      the mobile app.
                    </p>
                  </div>

                  {/* LAT + LONG (READONLY, AUTO-FILLED FROM MAP) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        Latitude
                      </label>
                      <input
                        type="text"
                        value={latitude}
                        readOnly
                        className="w-full p-3 border border-gray-300 rounded-md bg-gray-100 cursor-not-allowed"
                      />
                    </div>

                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        Longitude
                      </label>
                      <input
                        type="text"
                        value={longitude}
                        readOnly
                        className="w-full p-3 border border-gray-300 rounded-md bg-gray-100 cursor-not-allowed"
                      />
                    </div>
                  </div>

                  {/* RADIUS */}
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">
                      Validation Radius (meters)
                    </label>
                    <input
                      type="number"
                      value={radius}
                      placeholder="50"
                      min={5}
                      onChange={(e) => setRadius(e.target.value)}
                      className="w-full p-3 border border-gray-300 rounded-md"
                      required
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      This value controls the size of the blue circle above. It
                      is the maximum distance where attendance will be
                      considered <strong>present</strong> in the mobile app.
                    </p>
                  </div>
                </div>

                {/* RIGHT COLUMN */}
                <div className="space-y-4">
                  {/* DATE */}
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">
                      Date
                    </label>
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full p-3 border border-gray-300 rounded-md"
                      required
                    />
                  </div>

                  {/* START + END TIME */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        Start Time
                      </label>
                      <input
                        type="time"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className="w-full p-3 border border-gray-300 rounded-md"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        End Time
                      </label>
                      <input
                        type="time"
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className="w-full p-3 border border-gray-300 rounded-md"
                        required
                      />
                    </div>
                  </div>

                  {/* 🕒 TIME THRESHOLDS (same UI as AddEvent) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Late Threshold */}
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        Late Threshold (minutes)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={lateThreshold}
                        onChange={(e) => setLateThreshold(e.target.value)}
                        className="w-full p-3 border border-gray-300 rounded-md"
                        placeholder="e.g., 10"
                        required
                      />
                      <p className="text-xs text-gray-500 mt-1">
                        After this many minutes from{" "}
                        <strong>Start Time</strong>, new validations can be
                        flagged as <strong>late</strong>.
                      </p>
                    </div>

                    {/* Invalidation Threshold */}
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">
                        Invalidation Threshold (minutes)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={invalidationThreshold}
                        onChange={(e) => setInvalidationThreshold(e.target.value)}
                        className="w-full p-3 border border-gray-300 rounded-md"
                        placeholder="e.g., 5"
                        required
                      />
                      <p className="text-xs text-gray-500 mt-1">
                        After a student is validated, if they stay{" "}
                        <strong>outside</strong> the radius for this long, the
                        system can mark them as <strong>invalidated</strong>.
                      </p>
                    </div>
                  </div>

                  {/* System Threshold - full width */}
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">
                      System Threshold (offline minutes)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={systemThreshold}
                      onChange={(e) => setSystemThreshold(e.target.value)}
                      className="w-full p-3 border border-gray-300 rounded-md"
                      placeholder="e.g., 3"
                      required
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      If the app detects that the device has{" "}
                      <strong>no internet connection</strong> for more than
                      this many minutes while the event is open, the system can
                      flag their attendance as{" "}
                      <strong>system invalidated</strong>.
                    </p>
                  </div>

                  {/* DESCRIPTION */}
                  <div>
                    <label className="block text-sm text-gray-600 mb-1">
                      Description
                    </label>
                    <textarea
                      value={description}
                      placeholder="Enter event details..."
                      onChange={(e) => setDescription(e.target.value)}
                      className="w-full p-3 border border-gray-300 rounded-md min-h-[90px] resize-y"
                    />
                  </div>

                  {/* BUTTON right under description */}
                  <div>
                    <button
                      type="submit"
                      className="w-full bg-gray-700 text-white py-3 rounded-md font-semibold hover:bg-gray-600"
                    >
                      Update Event
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

export default EditEvent;
