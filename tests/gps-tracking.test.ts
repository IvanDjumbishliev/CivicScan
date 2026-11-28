import { expect, it, vi } from "vitest";
import { trackGps } from "@/components/scanner/gps-tracking";

const startedAt = "2026-11-28T10:00:00.000Z";
const startMs = Date.parse(startedAt);
const position = (timestamp: number): GeolocationPosition => ({
  timestamp,
  coords: { latitude: 42.5, longitude: 27.47, accuracy: 3, altitude: null, altitudeAccuracy: null, heading: null, speed: null, toJSON: () => ({}) },
  toJSON: () => ({}),
});

function browserGps() {
  let nextWatch = 0;
  return {
    watchPosition: vi.fn<Geolocation["watchPosition"]>(() => ++nextWatch),
    getCurrentPosition: vi.fn<Geolocation["getCurrentPosition"]>(),
    clearWatch: vi.fn<Geolocation["clearWatch"]>(),
  };
}

it("starts a high-accuracy watcher for a restored session and preserves the GPS timestamp", () => {
  const gps = browserGps();
  const gotFix = vi.fn();
  trackGps(gps, { id: "restored", startedAt }, new AbortController().signal, gotFix, vi.fn());
  expect(gps.getCurrentPosition).not.toHaveBeenCalled();
  const [success, , options] = gps.watchPosition.mock.calls[0];
  expect(options).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
  success(position(startMs + 123));
  expect(gotFix).toHaveBeenCalledWith({
    sessionId: "restored", timestamp: "2026-11-28T10:00:00.123Z", latitude: 42.5, longitude: 27.47, accuracyM: 3,
  });
});

it("clears the old watch on retry and ignores queued success and permission callbacks", () => {
  const gps = browserGps();
  const first = new AbortController();
  const session = { id: "scan", startedAt };
  const gotFix = vi.fn();
  const onError = vi.fn();
  trackGps(gps, session, first.signal, gotFix, onError);
  first.abort();
  trackGps(gps, session, new AbortController().signal, gotFix, onError);
  const [oldSuccess, oldFailure] = gps.watchPosition.mock.calls[0];
  const [newSuccess, newFailure] = gps.watchPosition.mock.calls[1];
  expect(gps.clearWatch).toHaveBeenCalledExactlyOnceWith(1);
  oldSuccess(position(startMs + 900));
  oldFailure?.({ code: 1 } as GeolocationPositionError);
  newFailure?.({ code: 2 } as GeolocationPositionError);
  newSuccess(position(startMs + 500));
  expect(onError.mock.calls).toEqual([["no fix"]]);
  expect(gotFix).toHaveBeenCalledTimes(1);
});

it("ignores a delayed manual fix, pre-session fixes and out-of-order positions", () => {
  const gps = browserGps();
  const manual = new AbortController();
  const gotFix = vi.fn();
  trackGps(gps, null, manual.signal, gotFix, vi.fn());
  manual.abort();
  trackGps(gps, { id: "new-scan", startedAt }, new AbortController().signal, gotFix, vi.fn());
  gps.getCurrentPosition.mock.calls[0][0](position(startMs + 100));
  const success = gps.watchPosition.mock.calls[0][0];
  success(position(startMs - 1));
  success(position(startMs + 3));
  success(position(startMs + 2));
  expect(gotFix).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    sessionId: "new-scan", timestamp: "2026-11-28T10:00:00.003Z",
  }));
});
