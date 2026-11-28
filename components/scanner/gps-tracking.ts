import type { LocationSample } from "@/lib/contracts";

export function locationFrom(position: GeolocationPosition, sessionId: string): LocationSample {
  const { latitude, longitude, accuracy } = position.coords;
  return { sessionId, latitude, longitude, accuracyM: accuracy, timestamp: new Date(position.timestamp).toISOString() };
}

export function trackGps(
  geolocation: Geolocation,
  session: { id: string; startedAt: string } | null,
  signal: AbortSignal,
  onFix: (sample: LocationSample) => void,
  onError: (message: string) => void,
) {
  const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 };
  let latest = session ? Date.parse(session.startedAt) - 1 : -Infinity;
  const success = (position: GeolocationPosition) => {
    if (signal.aborted || position.timestamp <= latest) return;
    latest = position.timestamp;
    onFix(locationFrom(position, session?.id ?? "manual"));
  };
  const failure = (problem: GeolocationPositionError) => {
    if (!signal.aborted) onError(problem.code === 1 ? "permission denied" : "no fix");
  };
  if (signal.aborted) return;
  if (session) {
    const watch = geolocation.watchPosition(success, failure, options);
    signal.addEventListener("abort", () => geolocation.clearWatch(watch), { once: true });
  } else {
    geolocation.getCurrentPosition(success, failure, options);
  }
}
