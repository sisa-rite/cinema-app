import { useState } from "react";
import { addDays, todayKey } from "../utils/format.js";
import SaleResult from "./SaleResult.jsx";
import SaleScreeningList from "./SaleScreeningList.jsx";
import SaleSeatStep from "./SaleSeatStep.jsx";

// Today and the next 13 days, as in the programme.
const LAST_DAY_OFFSET = 13;

// FR-029: walk-in sales. Steps: screenings of a day → seats and tickets → result.
// view.load changes on "New sale", which remounts the seat step with a fresh seat map.
function SellTicketsPanel() {
  const today = todayKey();
  const [date, setDate] = useState(today);
  const [theatreName, setTheatreName] = useState("");
  const [view, setView] = useState({ name: "screenings", returned: false, notice: "" });
  // After midnight a page left open moves on to the new day.
  const shownDate = date < today ? today : date;

  function showScreenings(notice = "") {
    setView({ name: "screenings", returned: true, notice });
  }

  if (view.name === "seats") {
    return (
      <SaleSeatStep
        key={`${view.screening.id}#${view.load}`}
        screeningId={view.screening.id}
        onSold={(sale) => setView({ name: "done", screening: view.screening, sale, load: view.load })}
        onSalesClosed={() =>
          showScreenings("Sales for that screening have just closed. Choose another screening.")
        }
        onPrivate={() =>
          showScreenings(
            "That screening has just been reserved for a company and cannot be sold. Choose another screening.",
          )
        }
        onBack={() => showScreenings()}
      />
    );
  }

  if (view.name === "done") {
    return (
      <SaleResult
        sale={view.sale}
        screening={view.screening}
        onNewSale={() => setView({ name: "seats", screening: view.screening, load: view.load + 1 })}
        onBack={() => showScreenings()}
      />
    );
  }

  return (
    <SaleScreeningList
      date={shownDate}
      minDate={today}
      maxDate={addDays(today, LAST_DAY_OFFSET)}
      onDateChange={setDate}
      theatreName={theatreName}
      onTheatreName={setTheatreName}
      onSelect={(screening) => setView({ name: "seats", screening, load: 0 })}
      notice={view.notice}
      focusHeading={view.returned}
    />
  );
}

export default SellTicketsPanel;
