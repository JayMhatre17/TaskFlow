import { NextFunction, Request, Response } from "express";
import {
  changePasswordSchema,
  loginSchema,
  updateProfileSchema,
} from "../schema/auth.schema.js";
import { changePassword, login, updateProfile } from "../service/auth.service.js";
import {
  createSession,
  deleteSession,
  getSessionById,
  isSessionExpired,
} from "../service/session.service.js";
import { ApiError } from "../errors/api.error.js";
import { db } from "../prisma/db.js";
import {
  createFirstMasterAdmin,
  isInitialSetupRequired,
} from "../service/initial-setup.service.js";
import { initialSetupSchema } from "../schema/auth.schema.js";
import {
  getSessionCookieOptions,
  getSessionCookieSecurityOptions,
} from "../config/session-cookie.js";

const SESSION_COOKIE_NAME = "taskflow_session";

export const loginController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const input = loginSchema.parse(req.body);

    const user = await login(input.email, input.password);

    const session = await createSession(user.id);

    res.cookie(SESSION_COOKIE_NAME, session.id, getSessionCookieOptions());

    res.status(200).json({
      message: "Login successful",
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isProtectedAdmin: user.isProtectedAdmin,
        mustChangePassword: user.mustChangePassword,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const initialSetupStatusController = async (
  _req: Request,
  res: Response,
  next: NextFunction,
) => {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");

  try {
    const setupRequired = await isInitialSetupRequired();
    return res.status(200).json({ setupRequired });
  } catch {
    // Do not turn a database failure into setupRequired=true or expose
    // database diagnostics through this unauthenticated endpoint.
    return res.status(503).json({
      message: "Setup status is temporarily unavailable",
    });
  }
};

export const initialSetupController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");

  try {
    const input = initialSetupSchema.parse(req.body);
    const bootstrapSecret = req.get("x-taskflow-initial-setup-secret");
    const { user, session } = await createFirstMasterAdmin(
      input,
      bootstrapSecret,
    );

    res.cookie(SESSION_COOKIE_NAME, session.id, getSessionCookieOptions());
    return res.status(201).json({
      message: "Initial setup complete",
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isProtectedAdmin: user.isProtectedAdmin,
        mustChangePassword: user.mustChangePassword,
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getCurrentUserController = (req: Request, res: Response) => {
  res.status(200).json({
    user: req.user!,
  });
};

export const updateCurrentUserController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const input = updateProfileSchema.parse(req.body);
    const user = await updateProfile(req.user!.id, input.name);
    return res.status(200).json({ user });
  } catch (error) {
    return next(error);
  }
};

export const changePasswordController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const input = changePasswordSchema.parse(req.body);
    const sessionId = req.cookies?.[SESSION_COOKIE_NAME];
    if (!sessionId) {
      throw new ApiError(401, "Authentication required");
    }

    await changePassword(
      req.user!.id,
      sessionId,
      input.currentPassword,
      input.newPassword,
    );
    return res.status(200).json({ message: "Password updated successfully" });
  } catch (error) {
    return next(error);
  }
};

export const logoutController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const sessionId = req.cookies?.taskflow_session;
    if (sessionId) {
      await deleteSession(sessionId);
    }

    res.clearCookie("taskflow_session", getSessionCookieSecurityOptions());

    return res.status(204).send();
  } catch (error) {
    return next(error);
  }
};
