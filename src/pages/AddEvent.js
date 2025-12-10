// src/pages/AddEvent.js
import React, { useState, useEffect } from "react";
import { db } from "../firebase/firebaseConfig";
import { collection, doc, setDoc, serverTimestamp } from "firebase/firestore";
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
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
});

// ⭐ Default center (USTP CDO – near USTP Gym)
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

function AddEvent() {
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [radius, setRadius] = useState("50"); // default 50m
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [description, setDescription] = useState("");

  // 🕒 NEW: time thresholds (in minutes)
  const [lateThreshold, setLateThreshold] = useState("10"); // ex: 10 minutes after start = late
  const [invalidationThreshold, setInvalidationThreshold] = useState("5"); // ex: 5 minutes outside radius
  const [systemThreshold, setSystemThreshold] = useState("3"); // ex: 3 minutes offline

  // For modal feedback
  const [modalType, setModalType] = useState(null);
  const [modalMessage, setModalMessage] = useState("");
  const [modalTitle, setModalTitle] = useState("");

  // Map marker position
  const [mapPosition, setMapPosition] = useState(DEFAULT_CENTER);

  // Whenever mapPosition changes → update text fields
  useEffect(() => {
    if (mapPosition?.lat && mapPosition?.lng) {
      setLatitude(mapPosition.lat.toFixed(6));
      setLongitude(mapPosition.lng.toFixed(6));
    }
  }, [mapPosition]);

  const closeModal = () => {
    setModalType(null);
    setModalMessage("");
    setModalTitle("");
  };

  const openModal = (type, title, message) => {
    setModalType(type);
    setModalTitle(title);
    setModalMessage(message);
  };

  const handleAddEvent = async (e) => {
    e.preventDefault();

    // Basic numeric validation (must be > 0)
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
      openModal(
        "error",
        "Missing Fields",
        "Please fill in all required fields, thresholds, and select a location on the map."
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
      openModal(
        "error",
        "Invalid Thresholds",
        "Please enter valid positive numbers (minutes) for all thresholds."
      );
      return;
    }

    try {
      const eventRef = doc(collection(db, "events"));

      const startAt = new Date(`${date}T${startTime}:00`);
      const endAt = new Date(`${date}T${endTime}:00`);

      await setDoc(eventRef, {
        title,
        location,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        radius: parseFloat(radius),
        date,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        description,
        feedbackOpen: false,
        isCurrent: false,
        createdAt: serverTimestamp(),

        // 🕒 NEW: thresholds in minutes (numbers)
        lateThresholdMinutes: lateNum,
        invalidationThresholdMinutes: invalidationNum,
        systemThresholdMinutes: systemNum,
      });

      // create empty questions doc
      await setDoc(doc(db, "event_questions", eventRef.id), {
        eventId: eventRef.id,
        questions: [],
        openEnded: [],
        createdAt: serverTimestamp(),
      });

      openModal(
        "success",
        "Event Added",
        `${title} has been added successfully!`
      );

      // Reset form
      setTitle("");
      setLocation("");
      setLatitude("");
      setLongitude("");
      setRadius("50");
      setDate("");
      setStartTime("");
      setEndTime("");
      setDescription("");
      setMapPosition(DEFAULT_CENTER);
      setLateThreshold("10");
      setInvalidationThreshold("5");
      setSystemThreshold("3");
    } catch (error) {
      openModal("error", "Failed to Add Event", error.message);
    }
  };

  // Parsed radius (number) for map use
  const numericRadius = Number(radius) || 0;

  return (
    <div className="flex min-h-screen bg-gray-50 font-poppins">
      {/* Sidebar fixed on the left */}
      <Sidebar />

      {/* Right content scrolls */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-4 md:px-6 lg:px-8 py-6 md:py-8">
          <div className="bg-white rounded-xl shadow-lg p-5 md:p-7 lg:p-8 border border-gray-200">
            <h2 className="text-2xl md:text-3xl font-semibold text-gray-800 mb-6 text-center">
              Add New Event
            </h2>

            <form onSubmit={handleAddEvent} className="space-y-6">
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
                      placeholder="USTP Gym, SITE Building, etc."
                      onChange={(e) => setLocation(e.target.value)}
                      className="w-full p-3 border border-gray-300 rounded-md"
                      required
                    />
                  </div>

                  {/* MAP PICKER + RADIUS LEGEND */}
                  <div>
                    <label className="block text-sm text-gray-600 mb-2">
                      Pin Location on Map (click to set latitude & longitude)
                    </label>

                    <div className="relative rounded-lg border border-gray-300 overflow-hidden">
                      {/* Overlay badge showing radius value */}
                      <div className="absolute z-[500] top-2 left-2 bg-white/90 text-gray-800 text-xs md:text-sm px-3 py-1 rounded-md shadow">
                        Radius:{" "}
                        <span className="font-semibold">{numericRadius}</span>{" "}
                        m
                      </div>

                      {/* ⬇️ hide map entirely when modal is open */}
                      {!modalType && (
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
                      )}
                    </div>

                    <p className="text-xs text-gray-500 mt-2">
                      The blue circle shows the geofenced attendance area.
                      Students inside this circle (within the set radius in
                      meters) will be marked as{" "}
                      <strong>validated</strong> in the mobile app.
                    </p>
                  </div>

                  {/* LAT + LONG (READONLY, AUTO-FILLED) */}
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

                  {/* 🕒 NEW: TIME THRESHOLDS */}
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
                      flag their attendance as <strong>system invalidated</strong>.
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
                      Add Event
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* MODAL */}
      {modalType && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60">
          <div className="bg-white w-80 md:w-96 p-6 rounded-2xl shadow-2xl text-center">
            <h3 className="text-xl font-semibold text-gray-800 mb-3">
              {modalTitle}
            </h3>
            <p className="text-gray-600 mb-6">{modalMessage}</p>

            <button
              onClick={closeModal}
              className={`px-4 py-2 rounded-md text-white ${
                modalType === "success"
                  ? "bg-gray-700 hover:bg-gray-800"
                  : "bg-red-500 hover:bg-red-600"
              }`}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default AddEvent;
