import { Router } from "express";
import { addClientNote, deleteClientNote, getClient, listClients } from "../controllers/Client.controller.js";
import { authenticate, requireRole } from "../middleware/auth.middleware.js";

export function clientRoutes(kind: "business" | "provider"): ReturnType<typeof Router> {
  const router: ReturnType<typeof Router> = Router();
  router.use(authenticate, requireRole(kind === "business" ? "BUSINESS_OWNER" : "SOLE_PROVIDER"));
  router.get("/clients", listClients(kind));
  router.get("/clients/:customerId", getClient(kind));
  router.post("/clients/:customerId/notes", addClientNote(kind));
  router.delete("/clients/:customerId/notes/:noteId", deleteClientNote(kind));
  return router;
}
