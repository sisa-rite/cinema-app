import { Router } from "express";
import { requireRole } from "../../middleware/auth.js";
import {
  createCompanyRequest,
  getCompanyRequests,
  updateCompanyRequest,
} from "./companyRequests.service.js";

export const publicRouter = Router();
export const adminRouter = Router();

publicRouter.post("/", async (req, res) => {
  res.status(201).json(await createCompanyRequest(req.body));
});

adminRouter.use(requireRole("admin"));

adminRouter.get("/", async (_req, res) => {
  res.status(200).json(await getCompanyRequests());
});

adminRouter.patch("/:id", async (req, res) => {
  res
    .status(200)
    .json(await updateCompanyRequest(req.params.id, req.body, req.user.id));
});
