import { formatTime } from "../utils/format.js";
import { screeningTimes } from "../utils/screeningTimes.js";

// FR-005: when the doors open and the movie starts (BR-015). The ads start is left out
// because customers are not told how long the ads are.
function ScreeningTimes({ startsAt }) {
  const { doorsOpen, movieStart } = screeningTimes(startsAt);
  const items = [
    { id: "doors-open", label: "Doors open", date: doorsOpen },
    { id: "movie-start", label: "Movie", date: movieStart },
  ];

  return (
    <dl
      aria-label="Screening times"
      data-testid="screening-times"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/85"
    >
      {items.map(({ id, label, date }, index) => (
        <div key={id} className="flex items-center gap-x-2">
          {index > 0 && (
            <span aria-hidden="true" className="text-white/50">
              ·
            </span>
          )}
          <dt>{label}</dt>
          <dd className="font-semibold text-rio-gold-light tabular-nums">
            <time data-testid={`${id}-time`} dateTime={date.toISOString()}>
              {formatTime(date)}
            </time>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default ScreeningTimes;
