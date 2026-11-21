import { Router } from "express";
import {
  createDescriptionImageController,
  getDescriptionImageController,
} from "../controllers/descriptionImage.controller.js";
import {
  uploadDescriptionImage,
} from "../middlewares/description-image-upload.middleware.js";
import {
  requireAuth,
  requirePasswordChangeComplete,
} from "../middlewares/require-auth.middleware.js";

const router = Router();

router.use(requireAuth, requirePasswordChangeComplete);

router.post("/project/:projectId", uploadDescriptionImage, createDescriptionImageController);
router.post("/task/:taskId", uploadDescriptionImage, createDescriptionImageController);
router.get("/:imageId", getDescriptionImageController);

export default router;
