import { Router } from "express";
import { requireRole } from "../../middleware/auth.js";
import {
  listCashierScreenings,
  markCashierBookingPaid,
  searchCashierBookings,
  sellCashierBooking,
} from "./cashier.service.js";

const router = Router();

function requireCashierTheatre(req, res, next) {
  if (req.user.theatreId === null) {
    res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "You do not have permission to access this resource.",
      },
    });
    return;
  }
  next();
}

router.use(requireRole("cashier"), requireCashierTheatre);

router.get("/bookings", async (req, res) => {
  const result = await searchCashierBookings(req.query, req.user.theatreId);
  res.status(200).json(result);
});

router.post("/bookings/:reference/mark-paid", async (req, res) => {
  const booking = await markCashierBookingPaid(req.params.reference, req.user);
  res.status(200).json(booking);
});

router.get("/screenings", async (req, res) => {
  const result = await listCashierScreenings(req.query, req.user.theatreId);
  res.status(200).json(result);
});

router.post("/sales", async (req, res) => {
  const booking = await sellCashierBooking(req.body, req.user);
  res.status(201).json(booking);
});

export default router;
