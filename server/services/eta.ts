/**
 * Haversine distance and ETA calculator + opening hours validator.
 * ETA = preparation minutes + distance-based travel time.
 */

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function calculateEtaMinutes(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): { etaMinutes: number; distanceKm: number; travelMinutes: number } {
  const distanceKm = haversineDistanceKm(restLat, restLng, userLat, userLng);
  // Urban average delivery speed ~18 km/h => ~3.33 min/km, clamped for cross-city views
  const effectiveKm = Math.min(distanceKm, 18);
  const travelMinutes = Math.max(6, Math.round(effectiveKm * 3.2 + 4));
  const etaMinutes = Math.max(10, Math.round(prepMinutes + travelMinutes));
  return {
    etaMinutes,
    distanceKm: Number(distanceKm.toFixed(2)),
    travelMinutes,
  };
}

function parseTimeToMinutes(timeStr: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((timeStr || '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

function getIstMinutes(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

/**
 * Validates both the `is_open` flag AND the opening hours window (`open_time` - `close_time`)
 * in Asia/Kolkata (IST), properly supporting overnight ranges such as `18:00-02:00`.
 */
export function isRestaurantCurrentlyOpen(
  isOpenFlag: boolean,
  openTime: string,
  closeTime: string,
  nowDate: Date = new Date()
): { open: boolean; reason?: string } {
  if (!isOpenFlag) {
    return { open: false, reason: 'Restaurant is currently marked closed and not accepting orders.' };
  }

  const openMins = parseTimeToMinutes(openTime);
  const closeMins = parseTimeToMinutes(closeTime);
  if (openMins === null || closeMins === null) {
    return { open: true };
  }

  // Treat 00:00–23:59 as 24x7 open
  if (openMins === 0 && closeMins >= 1439) {
    return { open: true };
  }

  const currentMins = getIstMinutes(nowDate);
  const isWithin =
    openMins <= closeMins
      ? currentMins >= openMins && currentMins <= closeMins
      : currentMins >= openMins || currentMins <= closeMins;

  if (!isWithin) {
    return {
      open: false,
      reason: `Restaurant is outside operating hours (${openTime}–${closeTime} IST).`,
    };
  }
  return { open: true };
}
