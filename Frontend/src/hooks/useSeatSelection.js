import { useEffect, useRef, useState } from "react";
import { getScreeningSeats } from "../api/screenings.js";
import { findNewLonelySeats, isHallMoreThanHalfFull } from "../utils/lonelySeats.js";
import { bySeatPosition } from "../utils/seats.js";
import { fitTicketTypes } from "../utils/tickets.js";

// Seat map, selected seats, ticket types and wheelchair spaces of one screening, shared by
// the customer seat selection and the cashier sale.
export function useSeatSelection(initialData, initialLoadedAt) {
  const [data, setData] = useState({ ...initialData, loadedAt: initialLoadedAt });
  const [selection, setSelection] = useState({ ids: [], dropped: false });
  const [ticketTypes, setTicketTypes] = useState({ adult: 0, child: 0, seatCount: 0 });
  const [wheelchairSpaces, setWheelchairSpaces] = useState(0);
  const [refreshStatus, setRefreshStatus] = useState("idle");
  const refreshController = useRef(null);

  const { screening, seats } = data;
  const selectedSeats = seats
    .filter((seat) => selection.ids.includes(seat.id))
    .sort(bySeatPosition);
  // FR-011: only a hall that is more than half full warns about single empty seats.
  const lonelySeats = isHallMoreThanHalfFull(seats)
    ? findNewLonelySeats(seats, selection.ids).sort(bySeatPosition)
    : [];

  // Seats change in several places (clicks, refresh, taken seats); adjusting the
  // adult/child split during render keeps it in step with all of them.
  let types = ticketTypes;
  if (types.seatCount !== selectedSeats.length) {
    types = fitTicketTypes(types, selectedSeats.length);
    setTicketTypes(types);
  }

  useEffect(() => () => refreshController.current?.abort(), []);

  function toggleSeat(seatId) {
    setSelection(({ ids, dropped }) => {
      if (ids.includes(seatId)) return { ids: ids.filter((id) => id !== seatId), dropped };
      return { ids: [...ids, seatId], dropped };
    });
  }

  // The cashier's "Sell all tickets": every available seat, or none.
  function selectAllSeats(selectAll) {
    const ids = selectAll
      ? seats.filter((seat) => seat.state === "available").map((seat) => seat.id)
      : [];
    setSelection({ ids, dropped: false });
  }

  function changeTicketTypes(adult, child) {
    setTicketTypes({ adult, child, seatCount: selectedSeats.length });
  }

  // Seats someone else just took; the refresh that follows does not report them again.
  function dropSeats(takenIds) {
    setSelection(({ ids }) => ({ ids: ids.filter((id) => !takenIds.includes(id)), dropped: false }));
  }

  function limitWheelchairSpaces(available) {
    setWheelchairSpaces((count) => Math.min(count, available));
  }

  async function refreshSeats() {
    refreshController.current?.abort();
    const controller = new AbortController();
    refreshController.current = controller;
    setRefreshStatus("loading");

    try {
      const next = await getScreeningSeats(screening.id, { signal: controller.signal });
      const available = new Set(
        next.seats.filter((seat) => seat.state === "available").map((seat) => seat.id),
      );
      const wheelchairLeft = next.screening.wheelchairSpaces.available;
      const wheelchairDropped = wheelchairSpaces > wheelchairLeft;
      setData({ ...next, loadedAt: Date.now() });
      setWheelchairSpaces((count) => Math.min(count, wheelchairLeft));
      setSelection(({ ids }) => {
        const kept = ids.filter((id) => available.has(id));
        return { ids: kept, dropped: kept.length < ids.length || wheelchairDropped };
      });
      setRefreshStatus("idle");
    } catch {
      if (!controller.signal.aborted) setRefreshStatus("failed");
    }
  }

  let refreshMessage = "";
  if (refreshStatus === "loading") refreshMessage = "Refreshing seats…";
  else if (refreshStatus === "failed") refreshMessage = "We couldn’t refresh the seats. Please try again.";
  else if (selection.dropped) refreshMessage = "Some of your selected tickets are no longer available.";

  return {
    screening,
    seats,
    loadedAt: data.loadedAt,
    selectedIds: selection.ids,
    selectedSeats,
    lonelySeats,
    ticketTypes: types,
    changeTicketTypes,
    wheelchairSpaces,
    setWheelchairSpaces,
    limitWheelchairSpaces,
    toggleSeat,
    selectAllSeats,
    dropSeats,
    refreshSeats,
    refreshing: refreshStatus === "loading",
    refreshMessage,
  };
}
