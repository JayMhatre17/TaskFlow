import { NextFunction, Request, Response } from "express";
import { Temporal } from "@js-temporal/polyfill";
import {
  createProjectSchema,
  projectDateRangeSchema,
  projectOptionsQuerySchema,
  projectQuerySchema,
  UpdateProjectSchema,
} from "../schema/project.schema.js";
import {
  createProject,
  deleteProject,
  getProjectById,
  getDeletedProjects,
  getProjectOptions,
  getProjects,
  restoreProject,
  updateProject,
} from "../service/project.service.js";
import { ApiError } from "../errors/api.error.js";

export const getDeletedProjectsController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const projects = await getDeletedProjects(req.user!.id);
    return res.json({ projects });
  } catch (error) {
    return next(error);
  }
};

export const restoreProjectController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new ApiError(400, "Invalid project ID");
    }

    const project = await restoreProject(id, req.user!.id);
    if (!project) throw new ApiError(404, "Project not found");

    return res.status(200).json({
      message: "Project restored successfully",
      project,
    });
  } catch (error) {
    return next(error);
  }
};

export const getProjectsController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const result = projectQuerySchema.safeParse(req.query);
    if (!result.success) {
      return res.status(400).json({
        message: "Validation failed",
        errors: result.error.flatten().fieldErrors,
      });
    }

    const projects = await getProjects(result.data, req.user!.id);

    return res.json(projects);
  } catch (error) {
    return next(error);
  }
};

export const createProjectController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const result = createProjectSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        message: "Validation failed",
        errors: result.error.flatten().fieldErrors,
      });
    }

    const project = await createProject(result.data, req.user!.id);

    return res.status(201).json(project);
  } catch (error) {
    return next(error);
  }
};

export const getProjetByIdController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        message: "Invalid project ID",
      });
    }

    const project = await getProjectById(id, req.user!.id);

    if (!project) {
      return res.status(404).json({
        message: "Project not found",
      });
    }

    return res.json(project);
  } catch (error) {
    return next(error);
  }
};

export const updateProjectController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        message: "Invalid project ID",
      });
    }

    const result = UpdateProjectSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({
        message: "Validation failed",
        errors: result.error.flatten().fieldErrors,
      });
    }
    const existingProject = await getProjectById(id, req.user!.id);

    if (!existingProject) {
      return res.status(404).json({
        message: "Project not found",
      });
    }

    const effectiveDates = projectDateRangeSchema.safeParse({
      startDate:
        result.data.startDate ??
        Temporal.Instant.from(String(existingProject.startDate))
          .toString()
          .slice(0, 10),
      dueDate:
        result.data.dueDate ??
        Temporal.Instant.from(String(existingProject.dueDate))
          .toString()
          .slice(0, 10),
    });
    if (!effectiveDates.success) {
      return res.status(400).json({
        message: "Validation failed",
        errors: effectiveDates.error.flatten().fieldErrors,
      });
    }

    const project = await updateProject(id, result.data, req.user!.id);

    return res.json(project);
  } catch (error) {
    return next(error);
  }
};

export const deleteProjectController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        message: "Invalid project ID",
      });
    }
    const project = await getProjectById(id, req.user!.id);
    if (!project) {
      return res.status(404).json({
        message: "Project not found",
      });
    }
    await deleteProject(id, req.user!.id);

    return res.status(204).send();
  } catch (error) {
    return next(error);
  }
};

export const getProjectOptionsController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { scope } = projectOptionsQuerySchema.parse(req.query);
    const projects = await getProjectOptions(req.user!.id, scope);

    return res.json(projects);
  } catch (error) {
    return next(error);
  }
};
