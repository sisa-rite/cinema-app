import { formatTime } from "../utils/format.js";
import { screeningTimes } from "../utils/screeningTimes.js";

// FR-005: when the doors open (BR-015). The movie start is already in the line above and
// the ads start is left out because customers are not told how long the ads are.
function ScreeningTimes({ startsAt }) {
  const { doorsOpen } = screeningTimes(startsAt);

  return (
    <dl
      aria-label="Screening times"
      data-testid="screening-times"
      className="flex items-center gap-x-2 text-sm text-white/85"
    >
      <dt>Doors open</dt>
      <dd className="font-semibold text-rio-gold-light tabular-nums">
        <time data-testid="doors-open-time" dateTime={doorsOpen.toISOString()}>
          {formatTime(doorsOpen)}
        </time>
      </dd>
    </dl>
  );
}

export default ScreeningTimes;
