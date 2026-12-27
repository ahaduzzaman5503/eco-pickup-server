import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import mongoose from "mongoose";

const JWKS = createRemoteJWKSet(new URL(process.env.AUTH_JWKS_URL));
const AUTH_ISSUER = process.env.AUTH_ISSUER;
const AUTH_AUDIENCE = process.env.AUTH_AUDIENCE || AUTH_ISSUER;
if (!AUTH_ISSUER || !AUTH_AUDIENCE) {
  throw new Error("AUTH_ISSUER and AUTH_AUDIENCE must be configured");
}

function sendError(res, status, message) {
  return res.status(status).json({ success: false, message });
}

export async function verifyToken(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const match = /^Bearer ([^\s]+)$/.exec(header);
    const token = match?.[1];

    if (!token) {
      return sendError(res, 401, "Authentication required");
    }

    let payload;
    try {
      const result = await jwtVerify(token, JWKS, {
        issuer: AUTH_ISSUER,
        audience: AUTH_AUDIENCE,
        algorithms: ["EdDSA"],
      });
      payload = result.payload;
    } catch (error) {
      if (error.code === "ERR_JWT_EXPIRED") {
        return sendError(res, 401, "Token has expired. Please log in again.");
      }
      return sendError(res, 401, "Invalid token");
    }

    if (!payload.sub || !ObjectId.isValid(payload.sub)) {
      return sendError(res, 401, "Invalid token");
    }

    const user = await mongoose.connection.db
      .collection("user")
      .findOne({ _id: new ObjectId(payload.sub) });

    if (!user) return sendError(res, 401, "User not found");
    if (user.active === false) {
      return sendError(res, 403, "Your account is inactive");
    }

    req.user = {
      id: user._id.toString(),
      _id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone || "",
      role: user.role || "customer",
      active: user.active !== false,
    };

    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return sendError(res, 401, "Authentication required");
    }
    if (!allowedRoles.includes(req.user.role)) {
      return sendError(res, 403, "You do not have permission to do this");
    }
    next();
  };
}
