// BR-015: ads start 12 minutes before the movie; doors open 15 minutes before the ads,
// so 27 minutes before the movie.
export const DOORS_OPEN_MINUTES_BEFORE = 27;
export const ADS_MINUTES_BEFORE = 12;

function minutesBefore(date, minutes) {
  return new Date(date.getTime() - minutes * 60_000);
}

// Subtracts real minutes from the instant, so a DST change between doors and movie
// cannot shift the result; formatTime shows each time in Helsinki.
export function screeningTimes(startsAt) {
  const movieStart = new Date(startsAt);
  return {
    doorsOpen: minutesBefore(movieStart, DOORS_OPEN_MINUTES_BEFORE),
    adsStart: minutesBefore(movieStart, ADS_MINUTES_BEFORE),
    movieStart,
  };
}
